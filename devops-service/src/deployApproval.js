// Carries out one DevOps-approved deploy: redeploys the run's own version to staging, same
// deployStaging() used for rollback, and records the deployment and release only on success.
export async function processDeployApproval({ store, deploy, log = () => {} }) {
  const req = await store.nextDeployRequest();
  if (!req) return { idle: true };
  const claimed = await store.claimDeployRequest(req.id);
  if (!claimed) return { idle: true };

  const run = await store.getRun(req.run_id);
  const stage = await store.getStage(req.run_id, 'deploy');
  if (!run || !run.version || !stage) {
    await store.finishDeployRequest(req.id, { status: 'failed', completed_at: new Date().toISOString(), result: { error: 'The build has no recorded version to deploy.' } });
    return { failed: true };
  }
  const image = stage.details && stage.details.image;
  log(`Deploying build #${run.run_number} (version ${run.version}), approved by Tester review`);
  const t0 = Date.now();
  let res;
  try { res = await deploy({ version: run.version, image }); }
  catch (e) { res = { status: 'failed', error: String(e.message || e).slice(0, 300) }; }
  const finishedAt = new Date().toISOString();
  const seconds = Math.round((Date.now() - t0) / 1000);

  if (res.status === 'success') {
    await store.updateStage(stage.id, {
      status: 'success', started_at: new Date(t0).toISOString(), finished_at: finishedAt, duration_seconds: seconds,
      details: { ...(stage.details || {}), environment: 'staging', image_tag: res.image || image || null },
    });
    const dep = await store.createDeployment({
      project_id: req.project_id, pipeline_id: run.pipeline_id, run_id: run.id, environment: 'staging', version: run.version,
      image_tag: res.image || image || null, status: 'success', started_at: new Date(t0).toISOString(), finished_at: finishedAt,
      duration_seconds: seconds, deployed_by: 'devops-approval', source: run.source,
    });
    await store.createRelease({ project_id: req.project_id, version: run.version, status: 'success', deployment_id: dep.id, released_at: finishedAt, notes: `Build #${run.run_number} (tester-approved)`, source: run.source });
    await store.finishDeployRequest(req.id, { status: 'done', completed_at: finishedAt, result: { seconds, deployment_id: dep.id } });
    log(`Deploy done: version ${run.version} is live on staging`);
    return { done: true, project_id: req.project_id, version: run.version, image: res.image || image || null };
  }
  await store.updateStage(stage.id, { status: 'failed', finished_at: finishedAt, duration_seconds: seconds, details: { ...(stage.details || {}), error: res.error } });
  await store.finishDeployRequest(req.id, { status: 'failed', completed_at: finishedAt, result: { error: res.error || 'Deploy failed' } });
  log(`Deploy FAILED: ${res.error}`);
  return { failed: true };
}
