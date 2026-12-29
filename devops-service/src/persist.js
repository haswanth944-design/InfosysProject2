// Persists mapped CI/CD pipeline runs and stage rows into Supabase via rest-store.

const FINAL_STATUSES = new Set(['success', 'failed', 'cancelled']);

export function isFinal(run) {
  return !!(run && FINAL_STATUSES.has(run.status) && run.finished_at);
}

export async function persistRun({ store, pipeline, mapped }) {
  if (!mapped || !mapped.run) {
    throw new Error('persistRun requires mapped.run');
  }
  const runRow = {
    project_id: pipeline.project_id,
    pipeline_id: pipeline.id,
    ...mapped.run,
  };
  const saved = await store.upsertRun(runRow);
  const stageRows = (mapped.stages || []).map(st => ({
    run_id: saved.id,
    project_id: pipeline.project_id,
    stage: st.stage,
    status: st.status,
    started_at: st.started_at ?? null,
    finished_at: st.finished_at ?? null,
    duration_seconds: st.duration_seconds ?? null,
    details: st.details && typeof st.details === 'object' ? st.details : {},
  }));
  if (stageRows.length) {
    await store.upsertStages(stageRows);
  }
  return saved;
}
