-- NeuroForge Nexus - Milestone 3: rollback requests (safe to run more than once).
-- Admin, the project's manager or a DevOps member of the project asks for a rollback from the app;
-- the server-side devops-service (which has Docker access) carries it out and records the result.
-- The browser can only insert a request and read; it cannot change a request's status.

create table if not exists public.rollback_requests (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  target_version text not null check (char_length(target_version) between 1 and 60),
  environment   text not null default 'staging' check (char_length(environment) between 2 and 40),
  reason        text not null check (char_length(reason) between 3 and 500),
  status        text not null default 'requested' check (status in ('requested', 'in_progress', 'done', 'failed')),
  requested_by  uuid not null default auth.uid(),
  requested_at  timestamptz not null default now(),
  started_at    timestamptz,
  completed_at  timestamptz,
  result        jsonb not null default '{}'::jsonb
);
create index if not exists rollback_requests_project_idx on public.rollback_requests (project_id, requested_at desc);
-- Only one unfinished rollback per project and environment at a time.
create unique index if not exists rollback_requests_pending_idx on public.rollback_requests (project_id, environment)
  where status in ('requested', 'in_progress');

alter table public.rollback_requests enable row level security;
revoke all on public.rollback_requests from anon, authenticated;
grant select, insert on public.rollback_requests to authenticated;

drop policy if exists rollback_select on public.rollback_requests;
create policy rollback_select on public.rollback_requests for select to authenticated
  using (public.can_view_project(project_id));

drop policy if exists rollback_insert on public.rollback_requests;
create policy rollback_insert on public.rollback_requests for insert to authenticated
  with check (
    status = 'requested'
    and requested_by = (select auth.uid())
    and (public.can_manage_project(project_id)
         or (public.my_role() = 'devops' and exists (select 1 from public.project_members m where m.project_id = rollback_requests.project_id and m.user_id = (select auth.uid()))))
    -- the target must be a release that was deployed successfully
    and exists (select 1 from public.releases r where r.project_id = rollback_requests.project_id and r.version = rollback_requests.target_version and r.status = 'success'));

notify pgrst, 'reload schema';
