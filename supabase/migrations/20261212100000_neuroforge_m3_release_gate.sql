-- NeuroForge Nexus - Milestone 3: human-gated release flow.
-- Requires 20261206100000 (CI/CD foundation) and 20261206200000 (rollback) first.
--
-- New flow: Developer clicks Run -> devops-service triggers the real Jenkins job (Build, Test,
-- Sonar - now a real gate, Docker). Jenkins no longer deploys. Once CI succeeds, a Tester reviews
-- and marks Passed / Not Passed. Not Passed fails the run and shows the Tester's comment back on
-- the build (what the Developer sees as "Errors"). Passed clears it for a DevOps Engineer to click
-- Deploy, which a server-side service (devops-service) carries out against the real staging
-- container - the same pattern already used for rollback.

alter table public.pipeline_runs add column if not exists version text;

-- ---------------------------------------------------------------- Run trigger requests
create table if not exists public.run_trigger_requests (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  pipeline_id   uuid not null references public.pipelines(id) on delete cascade,
  status        text not null default 'requested' check (status in ('requested', 'in_progress', 'done', 'failed')),
  requested_by  uuid not null default auth.uid(),
  requested_at  timestamptz not null default now(),
  started_at    timestamptz,
  completed_at  timestamptz,
  result        jsonb not null default '{}'::jsonb
);
create index if not exists run_trigger_requests_project_idx on public.run_trigger_requests (project_id, requested_at desc);
-- one pending (not yet picked up) trigger per pipeline at a time
create unique index if not exists run_trigger_requests_pending_idx on public.run_trigger_requests (pipeline_id) where status = 'requested';

alter table public.run_trigger_requests enable row level security;
revoke all on public.run_trigger_requests from anon, authenticated;
grant select, insert on public.run_trigger_requests to authenticated;

drop policy if exists run_trigger_select on public.run_trigger_requests;
create policy run_trigger_select on public.run_trigger_requests for select to authenticated
  using (public.can_view_project(project_id));

drop policy if exists run_trigger_insert on public.run_trigger_requests;
create policy run_trigger_insert on public.run_trigger_requests for insert to authenticated
  with check (
    status = 'requested' and requested_by = (select auth.uid())
    and exists (select 1 from public.pipelines p where p.id = run_trigger_requests.pipeline_id and p.project_id = run_trigger_requests.project_id and p.provider = 'jenkins')
    and (public.can_manage_project(project_id)
         or (public.my_role() = 'developer' and exists (select 1 from public.project_members m where m.project_id = run_trigger_requests.project_id and m.user_id = (select auth.uid())))));

-- ---------------------------------------------------------------- Tester review (Passed / Not Passed)
create table if not exists public.run_reviews (
  id            uuid primary key default gen_random_uuid(),
  run_id        uuid not null unique references public.pipeline_runs(id) on delete cascade,
  project_id    uuid not null references public.projects(id) on delete cascade,
  verdict       text not null check (verdict in ('passed', 'not_passed')),
  comment       text check (comment is null or char_length(comment) <= 1000),
  reviewed_by   uuid not null default auth.uid(),
  reviewed_at   timestamptz not null default now(),
  constraint run_reviews_comment_required_on_fail check (verdict = 'passed' or (comment is not null and char_length(comment) >= 3))
);
create index if not exists run_reviews_project_idx on public.run_reviews (project_id, reviewed_at desc);

alter table public.run_reviews enable row level security;
revoke all on public.run_reviews from anon, authenticated;
grant select, insert on public.run_reviews to authenticated;

drop policy if exists run_reviews_select on public.run_reviews;
create policy run_reviews_select on public.run_reviews for select to authenticated
  using (public.can_view_project(project_id));

drop policy if exists run_reviews_insert on public.run_reviews;
create policy run_reviews_insert on public.run_reviews for insert to authenticated
  with check (
    reviewed_by = (select auth.uid())
    and exists (
      select 1 from public.pipeline_runs r
      join public.pipeline_stage_runs d on d.run_id = r.id and d.stage = 'deploy'
      where r.id = run_reviews.run_id and r.project_id = run_reviews.project_id
        and r.status = 'success' and d.status = 'pending')
    and (public.can_manage_project(project_id)
         or (public.my_role() = 'tester' and exists (select 1 from public.project_members m where m.project_id = run_reviews.project_id and m.user_id = (select auth.uid())))));

-- A rejection fails the run and the deploy stage, carrying the Tester's comment (what the Developer
-- sees as the error). An approval is recorded on the deploy stage so DevOps can see it is cleared,
-- but deploys nothing by itself - that is a separate, explicit DevOps action below.
create or replace function public.apply_run_review()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if new.verdict = 'not_passed' then
    update public.pipeline_stage_runs
       set status = 'failed', finished_at = now(),
           details = coalesce(details, '{}'::jsonb) || jsonb_build_object('review', jsonb_build_object(
             'verdict', 'not_passed', 'comment', new.comment, 'reviewed_by', new.reviewed_by, 'reviewed_at', new.reviewed_at))
     where run_id = new.run_id and stage = 'deploy';
    update public.pipeline_runs set status = 'failed' where id = new.run_id;
  else
    update public.pipeline_stage_runs
       set details = coalesce(details, '{}'::jsonb) || jsonb_build_object('review', jsonb_build_object(
             'verdict', 'passed', 'comment', new.comment, 'reviewed_by', new.reviewed_by, 'reviewed_at', new.reviewed_at))
     where run_id = new.run_id and stage = 'deploy';
  end if;
  return new;
end
$function$;

drop trigger if exists run_reviews_apply_trg on public.run_reviews;
create trigger run_reviews_apply_trg after insert on public.run_reviews
  for each row execute function public.apply_run_review();

-- ---------------------------------------------------------------- Deploy requests (DevOps, after a Passed review)
create table if not exists public.deploy_requests (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  run_id        uuid not null references public.pipeline_runs(id) on delete cascade,
  status        text not null default 'requested' check (status in ('requested', 'in_progress', 'done', 'failed')),
  requested_by  uuid not null default auth.uid(),
  requested_at  timestamptz not null default now(),
  started_at    timestamptz,
  completed_at  timestamptz,
  result        jsonb not null default '{}'::jsonb
);
create index if not exists deploy_requests_project_idx on public.deploy_requests (project_id, requested_at desc);
create unique index if not exists deploy_requests_pending_idx on public.deploy_requests (run_id) where status in ('requested', 'in_progress');

alter table public.deploy_requests enable row level security;
revoke all on public.deploy_requests from anon, authenticated;
grant select, insert on public.deploy_requests to authenticated;

drop policy if exists deploy_requests_select on public.deploy_requests;
create policy deploy_requests_select on public.deploy_requests for select to authenticated
  using (public.can_view_project(project_id));

drop policy if exists deploy_requests_insert on public.deploy_requests;
create policy deploy_requests_insert on public.deploy_requests for insert to authenticated
  with check (
    status = 'requested' and requested_by = (select auth.uid())
    and exists (
      select 1 from public.pipeline_runs r
      join public.pipeline_stage_runs d on d.run_id = r.id and d.stage = 'deploy'
      where r.id = deploy_requests.run_id and r.project_id = deploy_requests.project_id
        and r.status = 'success' and d.status = 'pending' and d.details #>> '{review,verdict}' = 'passed')
    and (public.can_manage_project(project_id)
         or (public.my_role() = 'devops' and exists (select 1 from public.project_members m where m.project_id = deploy_requests.project_id and m.user_id = (select auth.uid())))));

notify pgrst, 'reload schema';
