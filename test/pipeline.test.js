import test from 'node:test';
import assert from 'node:assert/strict';
import { runPipeline, STAGES } from '../scripts/lib/pipeline.js';
import { createRestStore, loadEnv } from '../scripts/lib/rest-store.js';

function memoryStore() {
  const db = { pipelines: [], runs: [], stages: [], deployments: [], releases: [] }; let n = 0; const id = () => 'id' + (++n);
  return {
    db,
    async ensurePipeline(project_id, { name, provider }) { let p = db.pipelines.find(x => x.name === name); if (!p) { p = { id: id(), project_id, name, provider }; db.pipelines.push(p); } return p; },
    async nextRunNumber(pid) { return db.runs.filter(r => r.pipeline_id === pid).length + 1; },
    async createRun(row) { const r = { id: id(), ...row }; db.runs.push(r); return r; },
    async createStages(rows) { const r = rows.map(x => ({ id: id(), ...x })); db.stages.push(...r); return r; },
    async updateStage(i, patch) { Object.assign(db.stages.find(s => s.id === i), patch); },
    async finishRun(i, patch) { Object.assign(db.runs.find(r => r.id === i), patch); },
    async createDeployment(row) { const d = { id: id(), ...row }; db.deployments.push(d); return d; },
    async createRelease(row) { if (!db.releases.some(r => r.version === row.version)) db.releases.push(row); },
  };
}
const ok = details => async () => ({ status: 'success', details });
const clock = () => { let t = Date.parse('2026-12-06T10:00:00Z'); return () => new Date((t += 4000)); };
const executors = over => ({
  build: ok({}), test: ok({ passed: 23, failed: 0, skipped: 0 }), sonar: async () => ({ status: 'skipped', details: { note: 'not connected' } }),
  docker: ok({ image: 'neuroforge-nexus:1.0.1' }),
  deploy: async () => ({ status: 'success', details: { environment: 'staging' }, deployment: { environment: 'staging', image_tag: 'neuroforge-nexus:1.0.1', status: 'success' } }),
  ...over,
});
const base = { project: { id: 'p1' }, pipeline: { name: 'Local pipeline', provider: 'jenkins' }, sha: 'abc1234', branch: 'main', commit: { message: 'm', author: 'a' } };

test('a successful run records the run, five stages, a deployment and a release', async () => {
  const store = memoryStore();
  const r = await runPipeline({ ...base, store, executors: executors(), now: clock() });
  assert.equal(r.status, 'success'); assert.equal(r.version, '1.0.1'); assert.equal(r.runNumber, 1);
  assert.deepEqual(store.db.stages.map(s => s.stage), STAGES);
  assert.deepEqual(store.db.stages.map(s => s.status), ['success', 'success', 'skipped', 'success', 'success']);
  assert.equal(store.db.runs[0].status, 'success'); assert.equal(store.db.runs[0].source, 'manual'); assert.ok(store.db.runs[0].duration_seconds > 0);
  assert.equal(store.db.stages[1].details.passed, 23);
  assert.equal(store.db.deployments.length, 1); assert.equal(store.db.deployments[0].status, 'success'); assert.equal(store.db.deployments[0].version, '1.0.1');
  assert.equal(store.db.releases.length, 1); assert.equal(store.db.releases[0].deployment_id, store.db.deployments[0].id);
});
test('a failing test stage fails the run, skips the rest and never deploys', async () => {
  const store = memoryStore(); let deployed = false;
  const r = await runPipeline({ ...base, store, now: clock(), executors: executors({
    test: async () => ({ status: 'failed', details: { passed: 20, failed: 3 } }),
    deploy: async () => { deployed = true; return { status: 'success' }; } }) });
  assert.equal(r.status, 'failed');
  assert.deepEqual(store.db.stages.map(s => s.status), ['success', 'failed', 'skipped', 'skipped', 'skipped']);
  assert.equal(deployed, false); assert.equal(store.db.deployments.length, 0); assert.equal(store.db.releases.length, 0);
  assert.equal(store.db.runs[0].status, 'failed');
});
test('an executor that throws is recorded as a failed stage with the error', async () => {
  const store = memoryStore();
  const r = await runPipeline({ ...base, store, now: clock(), executors: executors({ docker: async () => { throw new Error('docker daemon not running'); } }) });
  assert.equal(r.status, 'failed');
  assert.equal(store.db.stages[3].status, 'failed'); assert.match(store.db.stages[3].details.error, /docker daemon/);
  assert.equal(store.db.stages[4].status, 'skipped');
});
test('a failed deployment is recorded and creates no release', async () => {
  const store = memoryStore();
  const r = await runPipeline({ ...base, store, now: clock(), executors: executors({
    deploy: async () => ({ status: 'failed', details: {}, deployment: { environment: 'staging', image_tag: 'x', status: 'failed', notes: 'unhealthy' } }) }) });
  assert.equal(r.status, 'failed');
  assert.equal(store.db.deployments[0].status, 'failed'); assert.equal(store.db.releases.length, 0);
});
test('run numbers and default versions increase; an explicit version is used', async () => {
  const store = memoryStore();
  await runPipeline({ ...base, store, executors: executors(), now: clock() });
  const second = await runPipeline({ ...base, store, executors: executors(), now: clock() });
  assert.equal(second.runNumber, 2); assert.equal(second.version, '1.0.2');
  const third = await runPipeline({ ...base, store, executors: executors(), now: clock(), version: '2.0.0' });
  assert.equal(third.version, '2.0.0');
});

test('REST store: request shapes and key handling', async () => {
  const calls = [];
  const serviceKey = 'sb_secret_pipeline_test_key';
  const fetchImpl = async (url, init) => { calls.push({ url, init }); return { ok: true, text: async () => '[{"id":"x","run_number":4}]' }; };
  const secret = createRestStore({ url: 'https://x.supabase.co/', key: serviceKey, fetchImpl });
  assert.equal(await secret.nextRunNumber('pl 1'), 5);
  assert.equal(calls[0].init.headers.apikey, serviceKey); assert.equal(calls[0].init.headers.Authorization, undefined);
  assert.match(calls[0].url, /^https:\/\/x\.supabase\.co\/rest\/v1\/pipeline_runs\?pipeline_id=eq\.pl%201&/);
  await secret.createRelease({ version: '1.0.1' });
  assert.match(calls[1].url, /releases\?on_conflict=project_id,version$/); assert.match(calls[1].init.headers.Prefer, /ignore-duplicates/);
  const jwt = 'h.' + Buffer.from('{"role":"service_role"}').toString('base64url') + '.s';
  const legacy = createRestStore({ url: 'https://x.supabase.co', key: jwt, fetchImpl });
  await legacy.listProjects(); assert.equal(calls[2].init.headers.Authorization, 'Bearer ' + jwt);
  assert.throws(() => createRestStore({ url: 'https://x.supabase.co', key: 'sb_publishable_abc', fetchImpl }), /publishable/i);
  const failing = createRestStore({ url: 'https://x.supabase.co', key: serviceKey, fetchImpl: async () => ({ ok: false, status: 404, text: async () => 'relation does not exist' }) });
  await assert.rejects(failing.listProjects(), /HTTP 404/);
});
test('loadEnv reads KEY=VALUE lines, strips quotes, keeps real environment first', () => {
  const env = loadEnv(new URL('../kafka-service/.env.example', import.meta.url), { SUPABASE_URL: 'from-env' });
  assert.equal(env.SUPABASE_URL, 'from-env'); assert.equal(env.TASK_TOPIC, 'task-events');
});
