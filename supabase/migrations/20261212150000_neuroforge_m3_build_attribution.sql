-- NeuroForge Nexus - Milestone 3: attribute each build to the Developer who clicked Run, so a
-- developer's own pass/fail build history can be shown (safe to run more than once).

alter table public.pipeline_runs add column if not exists triggered_by uuid references public.profiles(id) on delete set null;
alter table public.run_trigger_requests add column if not exists linked_run_id uuid references public.pipeline_runs(id) on delete set null;
create index if not exists pipeline_runs_triggered_by_idx on public.pipeline_runs (triggered_by);

notify pgrst, 'reload schema';
