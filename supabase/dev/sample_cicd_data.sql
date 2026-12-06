-- OPTIONAL: sample CI/CD data so you can see the CI/CD screens before Jenkins / GitHub Actions report real runs.
-- Every row is tagged source = 'sample' and the app shows a "sample data" banner while any exists.
-- 1) Change 'NEXUS' below to your project key.  2) Run in the Supabase SQL editor.
-- To remove it again, run supabase/dev/remove_sample_cicd_data.sql.
do $$
declare
  v_key text := 'NEXUS';
  pid uuid; plid uuid; rid uuid; i integer; n integer := 21;
  t0 timestamptz; fin timestamptz; st text; failed_stage text; durs integer[]; names text[] := array['build','test','sonar','docker','deploy'];
  total integer; k integer; s text; cur timestamptz; dur integer; dep uuid; ver text;
begin
  select id into pid from public.projects where project_key = v_key;
  if pid is null then raise exception 'No project with key %', v_key; end if;
  if exists (select 1 from public.pipelines where project_id = pid and name = '[SAMPLE] Nexus CI') then
    raise exception 'Sample data already exists for this project';
  end if;
  insert into public.pipelines (project_id, name, provider, repo_url, branch, external_ref, description)
  values (pid, '[SAMPLE] Nexus CI', 'github_actions', 'https://github.com/example/neuroforge-nexus', 'main', 'ci.yml', 'Sample pipeline (safe to delete)')
  returning id into plid;

  for i in 1..n loop
    t0 := now() - ((n - i) * 8 + 1) * interval '1 hour' - (i * 7 % 50) * interval '1 minute';
    failed_stage := case when i % 7 = 3 then 'test' when i % 11 = 5 then 'sonar' else null end;
    durs := array[35 + i % 20, 28 + (i * 3) % 40, 55 + (i * 5) % 35, 48 + (i * 2) % 30, 150 + (i * 11) % 160];
    total := 0; cur := t0;
    insert into public.pipeline_runs (pipeline_id, project_id, run_number, status, trigger_type, branch, commit_sha, commit_message, author, started_at, source)
    values (plid, pid, i, 'running', case when i % 5 = 0 then 'manual' else 'push' end, 'main',
            substr(md5('sample' || i), 1, 7), 'Sample commit ' || i, case when i % 2 = 0 then 'dev-one' else 'dev-two' end, t0, 'sample')
    returning id into rid;
    for k in 1..5 loop
      s := names[k];
      if failed_stage is not null and array_position(names, failed_stage) < k then st := 'skipped';
      elsif s = failed_stage then st := 'failed';
      else st := 'success'; end if;
      dur := case when st = 'skipped' then null else durs[k] end;
      insert into public.pipeline_stage_runs (run_id, project_id, stage, status, started_at, finished_at, duration_seconds, details)
      values (rid, pid, s, st, case when dur is null then null else cur end, case when dur is null then null else cur + dur * interval '1 second' end, dur,
        case s
          when 'test'   then jsonb_build_object('passed', case when st = 'success' then 38 + i % 5 else 30 + i % 4 end, 'failed', case when st = 'failed' then 3 + i % 3 else 0 end, 'skipped', 2)
          when 'sonar'  then jsonb_build_object('quality_gate', case when st = 'failed' then 'ERROR' else 'OK' end, 'bugs', case when st = 'failed' then 4 else 0 end, 'code_smells', 5 + i % 9, 'coverage', 71 + i % 14)
          when 'docker' then jsonb_build_object('image', 'nexus/app:1.0.' || i)
          when 'deploy' then jsonb_build_object('environment', 'staging')
          else '{}'::jsonb end);
      if dur is not null then total := total + dur; cur := cur + dur * interval '1 second'; end if;
    end loop;
    update public.pipeline_runs set status = case when failed_stage is null then 'success' else 'failed' end,
           finished_at = t0 + total * interval '1 second', duration_seconds = total where id = rid;
    if failed_stage is null then
      ver := '1.0.' || i;
      insert into public.deployments (project_id, pipeline_id, run_id, environment, version, image_tag, status, started_at, finished_at, duration_seconds, deployed_by, source)
      values (pid, plid, rid, 'staging', ver, 'nexus/app:' || ver, 'success', cur - durs[5] * interval '1 second', cur, durs[5], 'github_actions', 'sample') returning id into dep;
      if i % 4 = 0 then
        insert into public.releases (project_id, version, status, deployment_id, released_at, notes, source)
        values (pid, ver, 'success', dep, cur, 'Sample release ' || ver, 'sample');
      end if;
    end if;
  end loop;
end $$;
