-- NeuroForge Nexus - Milestone 3, Stage 1: CI/CD data model (safe to run more than once).
-- Tables for pipelines, builds (pipeline runs), stage results, deployments and releases.
-- Real rows are written later by the server-side devops-service (Jenkins / GitHub Actions); the
-- browser can only read them, and DevOps / admin / project managers can manage pipeline definitions.
-- The five pipeline stages are fixed: build, test, sonar, docker, deploy.

create table if not exists public.pipelines (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 80),
  provider    text not null check (provider in ('jenkins', 'github_actions')),
  repo_url    text check (repo_url is null or (char_length(repo_url) <= 300 and repo_url ~* '^https?://')),
  branch      text not null default 'main' check (char_length(branch) between 1 and 100),
  external_ref text check (external_ref is null or char_length(external_ref) <= 200),
  description text check (description is null or char_length(description) <= 500),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (project_id, name)
);

create table if not exists public.pipeline_runs (
  id             uuid primary key default gen_random_uuid(),
  pipeline_id    uuid not null references public.pipelines(id) on delete cascade,
  project_id     uuid not null references public.projects(id) on delete cascade,
  run_number     integer not null check (run_number > 0),
  status         text not null default 'queued' check (status in ('queued', 'running', 'success', 'failed', 'cancelled')),
  trigger_type   text not null default 'push' check (trigger_type in ('push', 'manual', 'schedule', 'api')),
  branch         text,
  commit_sha     text,
  commit_message text,
  author         text,
  started_at     timestamptz,
  finished_at    timestamptz,
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  external_id    text,
  external_url   text,
  source         text not null default 'manual' check (source in ('jenkins', 'github_actions', 'manual', 'sample')),
  created_at     timestamptz not null default now(),
  unique (pipeline_id, run_number)
);
create index if not exists pipeline_runs_project_idx on public.pipeline_runs (project_id, started_at desc);

create table if not exists public.pipeline_stage_runs (
  id           uuid primary key default gen_random_uuid(),
  run_id       uuid not null references public.pipeline_runs(id) on delete cascade,
  project_id   uuid not null references public.projects(id) on delete cascade,
  stage        text not null check (stage in ('build', 'test', 'sonar', 'docker', 'deploy')),
  status       text not null default 'pending' check (status in ('pending', 'running', 'success', 'failed', 'skipped')),
  started_at   timestamptz,
  finished_at  timestamptz,
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  details      jsonb not null default '{}'::jsonb,
  log_url      text,
  unique (run_id, stage)
);
create index if not exists pipeline_stage_runs_project_idx on public.pipeline_stage_runs (project_id);

create table if not exists public.deployments (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  pipeline_id uuid references public.pipelines(id) on delete set null,
  run_id      uuid references public.pipeline_runs(id) on delete set null,
  environment text not null default 'staging' check (char_length(environment) between 2 and 40),
  version     text not null check (char_length(version) between 1 and 60),
  image_tag   text,
  status      text not null default 'pending' check (status in ('pending', 'in_progress', 'success', 'failed', 'rolled_back')),
  started_at  timestamptz,
  finished_at timestamptz,
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  deployed_by text,
  rollback_of uuid references public.deployments(id) on delete set null,
  notes       text,
  source      text not null default 'manual' check (source in ('jenkins', 'github_actions', 'manual', 'sample')),
  created_at  timestamptz not null default now()
);
create index if not exists deployments_project_idx on public.deployments (project_id, started_at desc);

create table if not exists public.releases (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  version       text not null check (char_length(version) between 1 and 60),
  status        text not null check (status in ('success', 'failed', 'rolled_back')),
  deployment_id uuid references public.deployments(id) on delete set null,
  released_at   timestamptz not null default now(),
  notes         text,
  source        text not null default 'manual' check (source in ('jenkins', 'github_actions', 'manual', 'sample')),
  created_at    timestamptz not null default now(),
  unique (project_id, version)
);

create or replace function public.cicd_touch()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  new.updated_at := now();
  return new;
end
$function$;

drop trigger if exists pipelines_touch_trg on public.pipelines;
create trigger pipelines_touch_trg before update on public.pipelines
  for each row execute function public.cicd_touch();

-- ---------------------------------------------------------------- access (RLS)
alter table public.pipelines           enable row level security;
alter table public.pipeline_runs       enable row level security;
alter table public.pipeline_stage_runs enable row level security;
alter table public.deployments         enable row level security;
alter table public.releases            enable row level security;

revoke all on public.pipelines, public.pipeline_runs, public.pipeline_stage_runs, public.deployments, public.releases
  from anon, authenticated;
grant select on public.pipelines, public.pipeline_runs, public.pipeline_stage_runs, public.deployments, public.releases
  to authenticated;
grant insert, update, delete on public.pipelines to authenticated;

drop policy if exists pipelines_select on public.pipelines;
create policy pipelines_select on public.pipelines for select to authenticated
  using (public.can_view_project(project_id));
drop policy if exists runs_select on public.pipeline_runs;
create policy runs_select on public.pipeline_runs for select to authenticated
  using (public.can_view_project(project_id));
drop policy if exists stage_runs_select on public.pipeline_stage_runs;
create policy stage_runs_select on public.pipeline_stage_runs for select to authenticated
  using (public.can_view_project(project_id));
drop policy if exists deployments_select on public.deployments;
create policy deployments_select on public.deployments for select to authenticated
  using (public.can_view_project(project_id));
drop policy if exists releases_select on public.releases;
create policy releases_select on public.releases for select to authenticated
  using (public.can_view_project(project_id));

-- Admin, the project's manager/owner, or a DevOps engineer who is a member of the project may manage pipelines.
drop policy if exists pipelines_insert on public.pipelines;
create policy pipelines_insert on public.pipelines for insert to authenticated
  with check (public.can_manage_project(project_id)
    or (public.my_role() = 'devops' and exists (select 1 from public.project_members m where m.project_id = pipelines.project_id and m.user_id = (select auth.uid()))));
drop policy if exists pipelines_update on public.pipelines;
create policy pipelines_update on public.pipelines for update to authenticated
  using (public.can_manage_project(project_id)
    or (public.my_role() = 'devops' and exists (select 1 from public.project_members m where m.project_id = pipelines.project_id and m.user_id = (select auth.uid()))))
  with check (public.can_manage_project(project_id)
    or (public.my_role() = 'devops' and exists (select 1 from public.project_members m where m.project_id = pipelines.project_id and m.user_id = (select auth.uid()))));
drop policy if exists pipelines_delete on public.pipelines;
create policy pipelines_delete on public.pipelines for delete to authenticated
  using (public.can_manage_project(project_id)
    or (public.my_role() = 'devops' and exists (select 1 from public.project_members m where m.project_id = pipelines.project_id and m.user_id = (select auth.uid()))));
-- Runs, stages, deployments and releases have no insert/update/delete policy: only the trusted
-- server-side service (service role) writes them, never the browser.

notify pgrst, 'reload schema';
