-- NeuroForge Nexus - Milestone 2, Stage 1: core fixes (safe to run more than once).
-- Run in the Supabase SQL editor. The app works without it, but completed-sprint
-- history and locked completed-sprint tasks only take effect after it runs.
-- (The end_date > start_date rule already exists in the database as sprints_check.)

-- 1) Sprint snapshot columns (written by complete_sprint, read by the UI for velocity/progress).
alter table public.sprints
  add column if not exists committed_points    integer,
  add column if not exists committed_tasks     integer,
  add column if not exists completed_points    integer,
  add column if not exists completed_tasks     integer,
  add column if not exists carried_over_tasks  integer;

-- 2) complete_sprint: snapshot the committed scope BEFORE unfinished tasks return to the backlog.
create or replace function public.complete_sprint(sid uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  pid uuid; st text;
  c_pts integer; c_n integer; d_pts integer; d_n integer;
begin
  select project_id, status into pid, st from public.sprints where id = sid for update;
  if pid is null or not public.can_manage_project(pid) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if st is distinct from 'active' then
    raise exception 'Only active sprints can be completed';
  end if;

  select coalesce(sum(story_points), 0), count(*),
         coalesce(sum(story_points) filter (where status = 'done'), 0),
         count(*) filter (where status = 'done')
    into c_pts, c_n, d_pts, d_n
    from public.tasks where sprint_id = sid;

  -- Unfinished tasks go back to the backlog (done tasks stay in the sprint, so history is kept).
  update public.tasks set sprint_id = null where sprint_id = sid and status <> 'done';

  update public.sprints
     set status = 'completed', completed_at = now(),
         committed_points = c_pts, committed_tasks = c_n,
         completed_points = d_pts, completed_tasks = d_n,
         carried_over_tasks = c_n - d_n
   where id = sid;
end
$function$;

-- 3) tasks_guard: same rules as before, plus tasks in a completed sprint are locked
--    (status, story points and sprint cannot change), so velocity and burndown history stay true.
create or replace function public.tasks_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare uid uuid := (select auth.uid());
begin
  if new.sprint_id is not null and not exists (select 1 from public.sprints where id = new.sprint_id and project_id = new.project_id) then
    raise exception 'Sprint does not belong to this project'; end if;
  if new.assignee_id is not null and not exists (select 1 from public.projects p where p.id = new.project_id and (p.owner_id = new.assignee_id or exists (select 1 from public.project_members m where m.project_id = p.id and m.user_id = new.assignee_id))) then
    raise exception 'Assignee must be a member of the project'; end if;
  if tg_op = 'UPDATE' then
    if old.sprint_id is not null
       and exists (select 1 from public.sprints s where s.id = old.sprint_id and s.status = 'completed')
       and (new.status, new.story_points, new.sprint_id) is distinct from (old.status, old.story_points, old.sprint_id) then
      raise exception 'Tasks in a completed sprint are locked' using errcode = '42501'; end if;
    if not public.can_manage_project(old.project_id) then
      if old.assignee_id is distinct from uid then raise exception 'Not allowed' using errcode = '42501'; end if;
      if (new.title,new.description,new.assignee_id,new.sprint_id,new.priority,new.story_points,new.due_date,new.project_id)
         is distinct from (old.title,old.description,old.assignee_id,old.sprint_id,old.priority,old.story_points,old.due_date,old.project_id) then
        raise exception 'Only the status can be changed' using errcode = '42501'; end if;
    end if;
    new.updated_at := now();
    if new.status = 'done' and old.status <> 'done' then new.completed_at := now();
    elsif new.status <> 'done' then new.completed_at := null; end if;
  end if;
  return new;
end
$function$;
