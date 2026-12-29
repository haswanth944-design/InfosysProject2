-- NeuroForge Nexus - Milestone 3: the Run button now works for GitHub Actions pipelines as well as Jenkins
-- (safe to run more than once). Only the provider restriction on who may insert a run request is removed;
-- everything else (Developer / manager only, project member, one pending request per pipeline) is unchanged.

drop policy if exists run_trigger_insert on public.run_trigger_requests;
create policy run_trigger_insert on public.run_trigger_requests for insert to authenticated
  with check (
    status = 'requested' and requested_by = (select auth.uid())
    and exists (select 1 from public.pipelines p where p.id = run_trigger_requests.pipeline_id and p.project_id = run_trigger_requests.project_id)
    and (public.can_manage_project(project_id)
         or (public.my_role() = 'developer' and exists (select 1 from public.project_members m where m.project_id = run_trigger_requests.project_id and m.user_id = (select auth.uid())))));

notify pgrst, 'reload schema';
