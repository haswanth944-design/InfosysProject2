// Runs the five pipeline stages in order and records every step in the CI/CD tables through a "store".
// Stages after a failure are marked skipped. Nothing is simulated: each executor runs a real command.
export const STAGES = ['build', 'test', 'sonar', 'docker', 'deploy'];

export async function runPipeline({ store, executors, project, pipeline, version, sha, branch, commit = {}, now = () => new Date(), log = () => {} }) {
  const started = now();
  const p = await store.ensurePipeline(project.id, pipeline);
  const runNumber = await store.nextRunNumber(p.id);
  const ver = version || `1.0.${runNumber}`;
  const run = await store.createRun({
    pipeline_id: p.id, project_id: project.id, run_number: runNumber, status: 'running', trigger_type: 'manual',
    branch: branch || null, commit_sha: sha || null, commit_message: commit.message || null, author: commit.author || null,
    started_at: started.toISOString(), source: 'manual',
  });
  const rows = await store.createStages(STAGES.map(stage => ({ run_id: run.id, project_id: project.id, stage, status: 'pending' })));
  const rowFor = s => rows.find(r => r.stage === s);

  log(`build #${runNumber} of "${p.name}" (version ${ver})`);
  let failed = false;
  const stages = [];
  for (const stage of STAGES) {
    const row = rowFor(stage);
    if (failed) {
      await store.updateStage(row.id, { status: 'skipped' });
      stages.push({ stage, status: 'skipped', seconds: null });
      log(`${stage}: skipped`);
      continue;
    }
    const t0 = now();
    await store.updateStage(row.id, { status: 'running', started_at: t0.toISOString() });
    let res;
    try { res = await executors[stage]({ version: ver, sha, run, project, pipeline: p }); }
    catch (e) { res = { status: 'failed', details: { error: String(e.message || e).slice(0, 500) } }; }
    const t1 = now();
    const seconds = Math.max(0, Math.round((t1 - t0) / 1000));
    await store.updateStage(row.id, { status: res.status, finished_at: t1.toISOString(), duration_seconds: seconds, details: res.details || {} });
    stages.push({ stage, status: res.status, seconds });
    log(`${stage}: ${res.status} (${seconds}s)`);

    if (res.deployment) {
      const d = res.deployment;
      const dep = await store.createDeployment({
        project_id: project.id, pipeline_id: p.id, run_id: run.id, environment: d.environment, version: ver,
        image_tag: d.image_tag || null, status: d.status, started_at: t0.toISOString(), finished_at: t1.toISOString(),
        duration_seconds: seconds, deployed_by: 'local-runner', notes: d.notes || null, source: 'manual',
      });
      if (d.status === 'success') {
        await store.createRelease({ project_id: project.id, version: ver, status: 'success', deployment_id: dep.id, released_at: t1.toISOString(), notes: `Build #${runNumber}`, source: 'manual' });
      }
    }
    if (res.status === 'failed') failed = true;
  }

  const finished = now();
  const status = failed ? 'failed' : 'success';
  await store.finishRun(run.id, { status, finished_at: finished.toISOString(), duration_seconds: Math.max(0, Math.round((finished - started) / 1000)) });
  return { runId: run.id, runNumber, version: ver, status, stages };
}
