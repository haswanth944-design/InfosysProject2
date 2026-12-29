// Processes one pending rollback request: redeploys the target version, validates health,
// marks the previous live deployment and release as rolled_back, and updates the request row.

export async function processRollback({ store, deploy, log = () => {} }) {
  const req = await store.nextRollbackRequest();
  if (!req) return { idle: true };
  const claimed = await store.claimRollback(req.id);
  if (!claimed) return { idle: true };

  const env = req.environment || 'staging';
  const target = req.target_version;
  if (!target) {
    await store.finishRollback(req.id, {
      status: 'failed',
      completed_at: new Date().toISOString(),
      result: { error: 'Rollback request has no target_version.' },
    });
    return { failed: true };
  }

  log(`Rollback requested: ${env} -> version ${target} (${req.reason || 'no reason given'})`);
  const prev = await store.latestSuccessfulDeployment(req.project_id, env);
  const t0 = Date.now();
  let res;
  try {
    res = await deploy({ version: target, image: `neuroforge-nexus:${target}`, environment: env });
  } catch (e) {
    res = { status: 'failed', error: String(e.message || e).slice(0, 300) };
  }
  const finishedAt = new Date().toISOString();
  const seconds = Math.round((Date.now() - t0) / 1000);

  if (res && res.status === 'success') {
    if (prev && prev.id && prev.version !== target) {
      await store.updateDeployment(prev.id, { status: 'rolled_back' });
      await store.updateRelease(req.project_id, prev.version, { status: 'rolled_back' });
    }
    const dep = await store.createDeployment({
      project_id: req.project_id,
      pipeline_id: prev ? prev.pipeline_id : null,
      run_id: prev ? prev.run_id : null,
      environment: env,
      version: target,
      image_tag: res.image || `neuroforge-nexus:${target}`,
      status: 'success',
      started_at: new Date(t0).toISOString(),
      finished_at: finishedAt,
      duration_seconds: seconds,
      deployed_by: 'rollback',
      source: 'rollback',
    });
    await store.updateRelease(req.project_id, target, { status: 'success', deployment_id: dep.id });
    await store.finishRollback(req.id, {
      status: 'done',
      completed_at: finishedAt,
      result: { seconds, previous_version: prev ? prev.version : null, target_version: target, deployment_id: dep.id },
    });
    log(`Rollback done: ${env} is now running version ${target}`);
    return { done: true, project_id: req.project_id, target_version: target, previous_version: prev ? prev.version : null };
  }

  await store.finishRollback(req.id, {
    status: 'failed',
    completed_at: finishedAt,
    result: { error: (res && res.error) || 'Rollback deployment failed', target_version: target },
  });
  log(`Rollback FAILED: ${(res && res.error) || 'unknown error'}`);
  return { failed: true };
}
