// Writes pipeline data to Supabase over its REST API using the SERVICE key (server side only, never in the browser).
import { readFileSync } from 'node:fs';
import { keyProblem, cleanValue } from '../../kafka-service/src/keycheck.js';

export function loadEnv(file, base = process.env) {
  const env = { ...base };
  try {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && env[m[1]] === undefined) env[m[1]] = cleanValue(m[2]);
    }
  } catch { /* file is optional: environment variables can be used instead */ }
  return env;
}

export function createRestStore({ url, key, fetchImpl = fetch }) {
  const problem = keyProblem(key);
  if (problem) throw new Error(`SUPABASE_SERVICE_ROLE_KEY is wrong: ${problem}`);
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (!key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`; // new-style sb_ keys go in apikey only
  const base = url.replace(/\/+$/, '') + '/rest/v1/';

  async function api(method, path, body, prefer = 'return=representation') {
    const r = await fetchImpl(base + path, { method, headers: { ...headers, Prefer: prefer }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    if (!r.ok) throw new Error(`${method} ${path.split('?')[0]} failed: HTTP ${r.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
  const enc = encodeURIComponent;
  return {
    listProjects: () => api('GET', 'projects?select=id,project_key,name&order=project_key'),
    async findProject(projectKey) { return (await api('GET', `projects?project_key=eq.${enc(projectKey)}&select=id,project_key,name`))[0] || null; },
    async ensurePipeline(projectId, { name, provider }) {
      const found = await api('GET', `pipelines?project_id=eq.${enc(projectId)}&name=eq.${enc(name)}&select=*`);
      if (found.length) return found[0];
      return (await api('POST', 'pipelines', { project_id: projectId, name, provider, branch: 'main', external_ref: 'local-runner', description: 'Created by scripts/run-pipeline.js' }))[0];
    },
    async nextRunNumber(pipelineId) {
      const r = await api('GET', `pipeline_runs?pipeline_id=eq.${enc(pipelineId)}&select=run_number&order=run_number.desc&limit=1`);
      return (r[0] ? r[0].run_number : 0) + 1;
    },
    async createRun(row) { return (await api('POST', 'pipeline_runs', row))[0]; },
    createStages: rows => api('POST', 'pipeline_stage_runs', rows),
    updateStage: (id, patch) => api('PATCH', `pipeline_stage_runs?id=eq.${enc(id)}`, patch, 'return=minimal'),
    finishRun: (id, patch) => api('PATCH', `pipeline_runs?id=eq.${enc(id)}`, patch, 'return=minimal'),
    async createDeployment(row) { return (await api('POST', 'deployments', row))[0]; },
    createRelease: row => api('POST', 'releases?on_conflict=project_id,version', row, 'resolution=ignore-duplicates,return=minimal'),

    // ---- used by the devops-service (syncing Jenkins / GitHub Actions and carrying out rollbacks)
    listPipelines: provider => api('GET', `pipelines?provider=eq.${enc(provider)}&select=*`),
    updatePipeline: (id, patch) => api('PATCH', `pipelines?id=eq.${enc(id)}`, patch, 'return=minimal'),
    async upsertRun(row) { return (await api('POST', 'pipeline_runs?on_conflict=pipeline_id,run_number', row, 'resolution=merge-duplicates,return=representation'))[0]; },
    upsertStages: rows => api('POST', 'pipeline_stage_runs?on_conflict=run_id,stage', rows, 'resolution=merge-duplicates,return=minimal'),
    listRuns: (pipelineId, limit = 50) => api('GET', `pipeline_runs?pipeline_id=eq.${enc(pipelineId)}&select=id,run_number,status,finished_at&order=run_number.desc&limit=${Number(limit)}`),
    async findDeploymentByRun(runId) { return (await api('GET', `deployments?run_id=eq.${enc(runId)}&select=*&limit=1`))[0] || null; },
    updateDeployment: (id, patch) => api('PATCH', `deployments?id=eq.${enc(id)}`, patch, 'return=minimal'),
    async latestSuccessfulDeployment(projectId, environment) {
      return (await api('GET', `deployments?project_id=eq.${enc(projectId)}&environment=eq.${enc(environment)}&status=eq.success&select=*&order=created_at.desc&limit=1`))[0] || null;
    },
    updateRelease: (projectId, version, patch) => api('PATCH', `releases?project_id=eq.${enc(projectId)}&version=eq.${enc(version)}`, patch, 'return=minimal'),
    async nextRollbackRequest() { return (await api('GET', 'rollback_requests?status=eq.requested&select=*&order=requested_at.asc&limit=1'))[0] || null; },
    async claimRollback(id) { return (await api('PATCH', `rollback_requests?id=eq.${enc(id)}&status=eq.requested`, { status: 'in_progress', started_at: new Date().toISOString() }))[0] || null; },
    finishRollback: (id, patch) => api('PATCH', `rollback_requests?id=eq.${enc(id)}`, patch, 'return=minimal'),
    heartbeat: (service, info) => api('POST', 'rpc/service_heartbeat', { p_service: service, p_info: info }, 'return=minimal'),

    // ---- attributing a build to the Developer whose "Run" click triggered it
    async nextUnlinkedTrigger(pipelineId) { return (await api('GET', `run_trigger_requests?pipeline_id=eq.${enc(pipelineId)}&status=eq.done&linked_run_id=is.null&select=*&order=completed_at.asc&limit=1`))[0] || null; },
    linkTrigger: (id, runId) => api('PATCH', `run_trigger_requests?id=eq.${enc(id)}`, { linked_run_id: runId }, 'return=minimal'),

    // ---- single-row lookups used by the release-gate flow (run trigger / tester review / deploy approval)
    async getPipeline(id) { return (await api('GET', `pipelines?id=eq.${enc(id)}&select=*`))[0] || null; },
    async getRun(id) { return (await api('GET', `pipeline_runs?id=eq.${enc(id)}&select=*`))[0] || null; },
    async getStage(runId, stage) { return (await api('GET', `pipeline_stage_runs?run_id=eq.${enc(runId)}&stage=eq.${enc(stage)}&select=*`))[0] || null; },

    async nextRunTriggerRequest() { return (await api('GET', 'run_trigger_requests?status=eq.requested&select=*&order=requested_at.asc&limit=1'))[0] || null; },
    async claimRunTrigger(id) { return (await api('PATCH', `run_trigger_requests?id=eq.${enc(id)}&status=eq.requested`, { status: 'in_progress', started_at: new Date().toISOString() }))[0] || null; },
    finishRunTrigger: (id, patch) => api('PATCH', `run_trigger_requests?id=eq.${enc(id)}`, patch, 'return=minimal'),

    async nextDeployRequest() { return (await api('GET', 'deploy_requests?status=eq.requested&select=*&order=requested_at.asc&limit=1'))[0] || null; },
    async claimDeployRequest(id) { return (await api('PATCH', `deploy_requests?id=eq.${enc(id)}&status=eq.requested`, { status: 'in_progress', started_at: new Date().toISOString() }))[0] || null; },
    finishDeployRequest: (id, patch) => api('PATCH', `deploy_requests?id=eq.${enc(id)}`, patch, 'return=minimal'),

    // ---- Milestone 4: release monitoring, health checks, alerts, logs & Blue-Green state
    recordHealthCheck: row => api('POST', 'service_health_checks', row, 'return=minimal'),
    createAlert: row => api('POST', 'monitoring_alerts', row, 'return=minimal'),
    recordMonitoringLog: row => api('POST', 'monitoring_logs', row, 'return=minimal'),
    upsertBlueGreenState: row => api('POST', 'blue_green_state?on_conflict=project_id,environment', row, 'resolution=merge-duplicates,return=minimal'),
  };
}
