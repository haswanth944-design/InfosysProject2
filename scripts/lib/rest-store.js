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
  };
}
