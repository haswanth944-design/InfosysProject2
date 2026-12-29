-- NeuroForge Nexus - Milestone 4: Release Management, Blue-Green Deployment, and Monitoring.
-- Additive migration: preserves all Milestone 1-3 tables and RLS policies.

create table if not exists public.service_health_checks (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid references public.projects(id) on delete cascade,
  service_name    text not null,
  status          text not null check (status in ('healthy', 'degraded', 'down', 'unknown')),
  latency_ms      numeric,
  uptime_percent  numeric,
  details         jsonb not null default '{}'::jsonb,
  checked_at      timestamptz not null default now()
);
create index if not exists service_health_checks_idx on public.service_health_checks (service_name, checked_at desc);

create table if not exists public.monitoring_alerts (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid references public.projects(id) on delete cascade,
  severity        text not null check (severity in ('info', 'warning', 'critical')),
  service_name    text not null,
  title           text not null,
  message         text,
  status          text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  acknowledged_by uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  resolved_at     timestamptz
);
create index if not exists monitoring_alerts_idx on public.monitoring_alerts (status, severity, created_at desc);

create table if not exists public.blue_green_state (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects(id) on delete cascade,
  environment     text not null default 'staging',
  active_slot     text not null default 'blue' check (active_slot in ('blue', 'green')),
  blue_version    text,
  green_version   text,
  blue_healthy    boolean not null default false,
  green_healthy   boolean not null default false,
  switched_at     timestamptz not null default now(),
  unique (project_id, environment)
);

create table if not exists public.monitoring_logs (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid references public.projects(id) on delete cascade,
  service_name    text not null,
  level           text not null check (level in ('debug', 'info', 'warn', 'error')),
  message         text not null,
  metadata        jsonb not null default '{}'::jsonb,
  logged_at       timestamptz not null default now()
);
create index if not exists monitoring_logs_idx on public.monitoring_logs (service_name, level, logged_at desc);

alter table public.service_health_checks enable row level security;
alter table public.monitoring_alerts enable row level security;
alter table public.blue_green_state enable row level security;
alter table public.monitoring_logs enable row level security;

revoke all on public.service_health_checks, public.monitoring_alerts, public.blue_green_state, public.monitoring_logs from anon, authenticated;
grant select on public.service_health_checks, public.monitoring_alerts, public.blue_green_state, public.monitoring_logs to authenticated;
grant update on public.monitoring_alerts to authenticated;

drop policy if exists health_checks_select on public.service_health_checks;
create policy health_checks_select on public.service_health_checks for select to authenticated
  using (project_id is null or public.can_view_project(project_id));

drop policy if exists alerts_select on public.monitoring_alerts;
create policy alerts_select on public.monitoring_alerts for select to authenticated
  using (project_id is null or public.can_view_project(project_id));

drop policy if exists alerts_ack on public.monitoring_alerts;
create policy alerts_ack on public.monitoring_alerts for update to authenticated
  using (project_id is null or public.can_manage_project(project_id) or public.my_role() = 'devops')
  with check (status in ('acknowledged', 'resolved'));

drop policy if exists bg_state_select on public.blue_green_state;
create policy bg_state_select on public.blue_green_state for select to authenticated
  using (public.can_view_project(project_id));

drop policy if exists logs_select on public.monitoring_logs;
create policy logs_select on public.monitoring_logs for select to authenticated
  using (project_id is null or public.can_view_project(project_id));

notify pgrst, 'reload schema';
