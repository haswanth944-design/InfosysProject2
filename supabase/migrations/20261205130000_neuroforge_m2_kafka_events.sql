-- NeuroForge Nexus - Milestone 2: Kafka event layer (safe to run more than once).
-- Requires 20261205120000_neuroforge_m2_stage1_core_fixes.sql to be applied first.
-- Run in the Supabase SQL editor.
--
-- Flow: task/sprint change -> trigger writes outbox_events row (same transaction)
--       -> kafka-service relay publishes it to Kafka -> kafka-service consumer calls
--       kafka_apply_event() -> processed_events, sprint_activity_log, sprint_analytics,
--       sprint_daily_snapshots are updated.

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sprints' and column_name = 'committed_points') then
    raise exception 'Run 20261205120000_neuroforge_m2_stage1_core_fixes.sql first';
  end if;
end $$;

-- ---------------------------------------------------------------- tables
create table if not exists public.outbox_events (
  seq             bigint generated always as identity,
  event_id        uuid primary key,
  event_type      text not null,
  topic           text not null,
  event_key       text not null,
  project_id      uuid,
  sprint_id       uuid,
  task_id         uuid,
  user_id         uuid,
  status          text,
  story_points    integer,
  payload         jsonb not null,
  created_at      timestamptz not null default now(),
  locked_at       timestamptz,
  published_at    timestamptz,
  attempts        integer not null default 0,
  last_error      text,
  kafka_partition integer,
  kafka_offset    bigint
);
create unique index if not exists outbox_events_seq_idx     on public.outbox_events (seq);
create index        if not exists outbox_events_pending_idx on public.outbox_events (seq) where published_at is null;
create index        if not exists outbox_events_project_idx on public.outbox_events (project_id, seq desc);

create table if not exists public.processed_events (
  consumer        text not null,
  event_id        uuid not null,
  project_id      uuid,
  event_type      text,
  kafka_topic     text,
  kafka_partition integer,
  kafka_offset    bigint,
  processed_at    timestamptz not null default now(),
  primary key (consumer, event_id)
);
create index if not exists processed_events_project_idx on public.processed_events (project_id, processed_at desc);

create table if not exists public.sprint_activity_log (
  event_id     uuid primary key,
  project_id   uuid not null,
  sprint_id    uuid,
  task_id      uuid,
  user_id      uuid,
  event_type   text not null,
  status       text,
  story_points integer,
  occurred_at  timestamptz not null,
  processed_at timestamptz not null default now()
);
create index if not exists sprint_activity_sprint_idx on public.sprint_activity_log (sprint_id, occurred_at);

create table if not exists public.sprint_analytics (
  sprint_id          uuid primary key,
  project_id         uuid not null,
  sprint_status      text not null,
  total_tasks        integer not null default 0,
  todo_tasks         integer not null default 0,
  in_progress_tasks  integer not null default 0,
  done_tasks         integer not null default 0,
  total_points       integer not null default 0,
  completed_points   integer not null default 0,
  progress_pct       numeric(5,1) not null default 0,
  carried_over_tasks integer not null default 0,
  updated_at         timestamptz not null default now()
);
create index if not exists sprint_analytics_project_idx on public.sprint_analytics (project_id);

create table if not exists public.sprint_daily_snapshots (
  sprint_id        uuid not null,
  snapshot_date    date not null,
  project_id       uuid not null,
  total_points     integer not null,
  completed_points integer not null,
  remaining_points integer not null,
  done_tasks       integer not null,
  total_tasks      integer not null,
  updated_at       timestamptz not null default now(),
  primary key (sprint_id, snapshot_date)
);

create table if not exists public.service_heartbeats (
  service   text primary key,
  last_seen timestamptz not null default now(),
  info      jsonb
);

-- ---------------------------------------------------------------- access (RLS)
alter table public.outbox_events          enable row level security;
alter table public.processed_events       enable row level security;
alter table public.sprint_activity_log    enable row level security;
alter table public.sprint_analytics       enable row level security;
alter table public.sprint_daily_snapshots enable row level security;
alter table public.service_heartbeats     enable row level security;

revoke all on public.outbox_events, public.processed_events, public.sprint_activity_log,
              public.sprint_analytics, public.sprint_daily_snapshots, public.service_heartbeats
  from anon, authenticated;
grant select on public.outbox_events, public.processed_events, public.sprint_activity_log,
                public.sprint_analytics, public.sprint_daily_snapshots, public.service_heartbeats
  to authenticated;

drop policy if exists outbox_select on public.outbox_events;
create policy outbox_select on public.outbox_events for select to authenticated
  using (project_id is not null and public.can_view_project(project_id));
drop policy if exists processed_select on public.processed_events;
create policy processed_select on public.processed_events for select to authenticated
  using (project_id is not null and public.can_view_project(project_id));
drop policy if exists activity_select on public.sprint_activity_log;
create policy activity_select on public.sprint_activity_log for select to authenticated
  using (public.can_view_project(project_id));
drop policy if exists analytics_select on public.sprint_analytics;
create policy analytics_select on public.sprint_analytics for select to authenticated
  using (public.can_view_project(project_id));
drop policy if exists snapshots_select on public.sprint_daily_snapshots;
create policy snapshots_select on public.sprint_daily_snapshots for select to authenticated
  using (public.can_view_project(project_id));
drop policy if exists heartbeats_select on public.service_heartbeats;
create policy heartbeats_select on public.service_heartbeats for select to authenticated using (true);
-- No insert/update/delete policies: only the triggers below (security definer) and the
-- server-side kafka-service (service role) can write. The browser can never publish events.

-- ---------------------------------------------------------------- event emitter + triggers
create or replace function public.outbox_emit(
  p_type text, p_topic text, p_key text, p_project uuid, p_sprint uuid, p_task uuid,
  p_status text, p_points integer, p_extra jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  eid uuid := gen_random_uuid();
  uid uuid := (select auth.uid());
  ts  timestamptz := clock_timestamp();
begin
  insert into public.outbox_events
    (event_id, event_type, topic, event_key, project_id, sprint_id, task_id, user_id, status, story_points, payload, created_at)
  values
    (eid, p_type, p_topic, p_key, p_project, p_sprint, p_task, uid, p_status, p_points,
     jsonb_build_object(
       'eventId', eid, 'eventType', p_type, 'schemaVersion', 1,
       'projectId', p_project, 'sprintId', p_sprint, 'taskId', p_task, 'userId', uid,
       'status', upper(p_status), 'storyPoints', p_points,
       'timestamp', to_char(ts at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
     ) || coalesce(p_extra, '{}'::jsonb),
     ts);
end
$function$;

create or replace function public.outbox_task_trigger()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare extra jsonb;
begin
  if tg_op = 'INSERT' then
    perform public.outbox_emit('TASK_CREATED', 'task-events', new.id::text, new.project_id, new.sprint_id, new.id,
      new.status, new.story_points,
      jsonb_build_object('taskTitle', new.title, 'taskNumber', new.task_number, 'assigneeId', new.assignee_id, 'priority', new.priority));
  elsif tg_op = 'UPDATE' then
    extra := jsonb_build_object('taskTitle', new.title, 'taskNumber', new.task_number, 'assigneeId', new.assignee_id,
      'priority', new.priority, 'previousStatus', upper(old.status), 'previousSprintId', old.sprint_id);
    if new.status is distinct from old.status then
      perform public.outbox_emit(case when new.status = 'done' then 'TASK_COMPLETED' else 'TASK_STATUS_CHANGED' end,
        'task-events', new.id::text, new.project_id, new.sprint_id, new.id, new.status, new.story_points, extra);
    end if;
    if (new.title, new.description, new.assignee_id, new.sprint_id, new.priority, new.story_points, new.due_date)
       is distinct from (old.title, old.description, old.assignee_id, old.sprint_id, old.priority, old.story_points, old.due_date) then
      perform public.outbox_emit('TASK_UPDATED', 'task-events', new.id::text, new.project_id, new.sprint_id, new.id,
        new.status, new.story_points, extra);
    end if;
  else
    perform public.outbox_emit('TASK_DELETED', 'task-events', old.id::text, old.project_id, old.sprint_id, old.id,
      old.status, old.story_points,
      jsonb_build_object('taskTitle', old.title, 'taskNumber', old.task_number));
  end if;
  return null;
end
$function$;

create or replace function public.outbox_sprint_trigger()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare extra jsonb;
begin
  if tg_op = 'INSERT' then
    perform public.outbox_emit('SPRINT_CREATED', 'sprint-events', new.id::text, new.project_id, new.id, null, null, null,
      jsonb_build_object('sprintName', new.name, 'goal', new.goal, 'startDate', new.start_date, 'endDate', new.end_date, 'sprintStatus', new.status));
  elsif tg_op = 'UPDATE' then
    extra := jsonb_build_object('sprintName', new.name, 'goal', new.goal, 'startDate', new.start_date, 'endDate', new.end_date,
      'sprintStatus', new.status, 'committedPoints', new.committed_points, 'completedPoints', new.completed_points,
      'carriedOverTasks', new.carried_over_tasks);
    if new.status is distinct from old.status then
      perform public.outbox_emit(case new.status when 'active' then 'SPRINT_STARTED' when 'completed' then 'SPRINT_COMPLETED' else 'SPRINT_UPDATED' end,
        'sprint-events', new.id::text, new.project_id, new.id, null, null, new.completed_points, extra);
    end if;
    if (new.name, new.goal, new.start_date, new.end_date) is distinct from (old.name, old.goal, old.start_date, old.end_date) then
      perform public.outbox_emit('SPRINT_UPDATED', 'sprint-events', new.id::text, new.project_id, new.id, null, null, null, extra);
    end if;
  else
    perform public.outbox_emit('SPRINT_DELETED', 'sprint-events', old.id::text, old.project_id, old.id, null, null, null,
      jsonb_build_object('sprintName', old.name));
  end if;
  return null;
end
$function$;

drop trigger if exists tasks_outbox_trg on public.tasks;
create trigger tasks_outbox_trg after insert or update or delete on public.tasks
  for each row execute function public.outbox_task_trigger();

drop trigger if exists sprints_outbox_trg on public.sprints;
create trigger sprints_outbox_trg after insert or update or delete on public.sprints
  for each row execute function public.outbox_sprint_trigger();

-- ---------------------------------------------------------------- analytics (consumer side)
create or replace function public.kafka_refresh_sprint_analytics(p_sprint uuid, p_at timestamptz)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  sp public.sprints%rowtype;
  tt integer; td integer; ti integer; dn integer; tp integer; cp integer; co integer := 0;
  pct numeric(5,1);
begin
  select * into sp from public.sprints where id = p_sprint;
  if not found then
    delete from public.sprint_analytics where sprint_id = p_sprint;
    delete from public.sprint_daily_snapshots where sprint_id = p_sprint;
    return;
  end if;

  select count(*),
         count(*) filter (where status = 'todo'),
         count(*) filter (where status = 'in_progress'),
         count(*) filter (where status = 'done'),
         coalesce(sum(story_points), 0),
         coalesce(sum(story_points) filter (where status = 'done'), 0)
    into tt, td, ti, dn, tp, cp
    from public.tasks where sprint_id = p_sprint;

  -- A completed sprint keeps the scope it committed to (unfinished tasks returned to the backlog).
  if sp.status = 'completed' and sp.committed_points is not null then
    tt := sp.committed_tasks; td := 0; ti := 0; dn := sp.completed_tasks;
    tp := sp.committed_points; cp := sp.completed_points; co := coalesce(sp.carried_over_tasks, 0);
  end if;

  pct := case when tp > 0 then round(cp::numeric * 100 / tp, 1) else 0 end;

  insert into public.sprint_analytics
    (sprint_id, project_id, sprint_status, total_tasks, todo_tasks, in_progress_tasks, done_tasks,
     total_points, completed_points, progress_pct, carried_over_tasks, updated_at)
  values (p_sprint, sp.project_id, sp.status, tt, td, ti, dn, tp, cp, pct, co, now())
  on conflict (sprint_id) do update set
    project_id = excluded.project_id, sprint_status = excluded.sprint_status,
    total_tasks = excluded.total_tasks, todo_tasks = excluded.todo_tasks,
    in_progress_tasks = excluded.in_progress_tasks, done_tasks = excluded.done_tasks,
    total_points = excluded.total_points, completed_points = excluded.completed_points,
    progress_pct = excluded.progress_pct, carried_over_tasks = excluded.carried_over_tasks,
    updated_at = now();

  insert into public.sprint_daily_snapshots
    (sprint_id, snapshot_date, project_id, total_points, completed_points, remaining_points, done_tasks, total_tasks, updated_at)
  values (p_sprint, (p_at at time zone 'utc')::date, sp.project_id, tp, cp, tp - cp, dn, tt, now())
  on conflict (sprint_id, snapshot_date) do update set
    total_points = excluded.total_points, completed_points = excluded.completed_points,
    remaining_points = excluded.remaining_points, done_tasks = excluded.done_tasks,
    total_tasks = excluded.total_tasks, updated_at = now();
end
$function$;

-- Idempotent: the processed_events insert and every aggregate update happen in ONE transaction,
-- so a duplicate delivery is ignored and a failure leaves nothing half-applied (Kafka will retry).
create or replace function public.kafka_apply_event(p_event jsonb, p_consumer text default 'nexus-analytics')
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  eid  uuid := nullif(p_event->>'eventId', '')::uuid;
  pid  uuid := nullif(p_event->>'projectId', '')::uuid;
  sid  uuid := nullif(p_event->>'sprintId', '')::uuid;
  psid uuid := nullif(p_event->>'previousSprintId', '')::uuid;
  typ  text := p_event->>'eventType';
  occ  timestamptz := coalesce(nullif(p_event->>'timestamp', '')::timestamptz, now());
  ins  integer;
begin
  if eid is null or pid is null or typ is null then
    raise exception 'Invalid event envelope (eventId, eventType and projectId are required)';
  end if;

  insert into public.processed_events (consumer, event_id, project_id, event_type, kafka_topic, kafka_partition, kafka_offset)
  values (p_consumer, eid, pid, typ, p_event#>>'{kafka,topic}', (p_event#>>'{kafka,partition}')::integer, (p_event#>>'{kafka,offset}')::bigint)
  on conflict (consumer, event_id) do nothing;
  get diagnostics ins = row_count;
  if ins = 0 then return 'duplicate'; end if;

  insert into public.sprint_activity_log (event_id, project_id, sprint_id, task_id, user_id, event_type, status, story_points, occurred_at)
  values (eid, pid, sid, nullif(p_event->>'taskId', '')::uuid, nullif(p_event->>'userId', '')::uuid, typ,
          p_event->>'status', nullif(p_event->>'storyPoints', '')::integer, occ)
  on conflict (event_id) do nothing;

  if sid is not null then perform public.kafka_refresh_sprint_analytics(sid, occ); end if;
  if psid is not null and psid is distinct from sid then perform public.kafka_refresh_sprint_analytics(psid, occ); end if;
  return 'applied';
end
$function$;

-- ---------------------------------------------------------------- producer side (relay) helpers
create or replace function public.kafka_claim_outbox(p_batch integer default 50, p_lease_seconds integer default 15)
returns setof public.outbox_events
language plpgsql
security definer
set search_path to ''
as $function$
begin
  return query
  with c as (
    select event_id from public.outbox_events
     where published_at is null
       and (locked_at is null or locked_at < now() - make_interval(secs => p_lease_seconds))
     order by seq
     limit p_batch
     for update skip locked)
  update public.outbox_events o
     set locked_at = now(), attempts = o.attempts + 1
    from c where o.event_id = c.event_id
  returning o.*;
end
$function$;

create or replace function public.kafka_mark_published(p_results jsonb)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare n integer;
begin
  update public.outbox_events o
     set published_at = now(), locked_at = null, last_error = null,
         kafka_partition = r.kpartition, kafka_offset = r.koffset
    from jsonb_to_recordset(p_results) as r(event_id uuid, kpartition integer, koffset bigint)
   where o.event_id = r.event_id;
  get diagnostics n = row_count;
  return n;
end
$function$;

create or replace function public.kafka_mark_failed(p_ids uuid[], p_error text)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare n integer;
begin
  update public.outbox_events set locked_at = null, last_error = left(p_error, 500)
   where event_id = any(p_ids) and published_at is null;
  get diagnostics n = row_count;
  return n;
end
$function$;

create or replace function public.service_heartbeat(p_service text, p_info jsonb default null)
returns void
language sql
security definer
set search_path to ''
as $function$
  insert into public.service_heartbeats (service, last_seen, info) values (p_service, now(), p_info)
  on conflict (service) do update set last_seen = now(), info = excluded.info;
$function$;

-- Only the server-side service (service role) may call these. Browsers cannot.
revoke execute on function public.outbox_emit(text, text, text, uuid, uuid, uuid, text, integer, jsonb) from public, anon, authenticated;
revoke execute on function public.kafka_refresh_sprint_analytics(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.kafka_apply_event(jsonb, text) from public, anon, authenticated;
revoke execute on function public.kafka_claim_outbox(integer, integer) from public, anon, authenticated;
revoke execute on function public.kafka_mark_published(jsonb) from public, anon, authenticated;
revoke execute on function public.kafka_mark_failed(uuid[], text) from public, anon, authenticated;
revoke execute on function public.service_heartbeat(text, jsonb) from public, anon, authenticated;
grant execute on function public.kafka_apply_event(jsonb, text) to service_role;
grant execute on function public.kafka_claim_outbox(integer, integer) to service_role;
grant execute on function public.kafka_mark_published(jsonb) to service_role;
grant execute on function public.kafka_mark_failed(uuid[], text) to service_role;
grant execute on function public.service_heartbeat(text, jsonb) to service_role;
