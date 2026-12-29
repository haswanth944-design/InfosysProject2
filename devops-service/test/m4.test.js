import test from 'node:test';
import assert from 'node:assert/strict';
import { jenkinsJobPath } from '../src/jenkins.js';
import { isFinal, persistRun } from '../src/persist.js';
import { processRollback } from '../src/rollback.js';
import { createBlueGreenState, deployBlueGreen, rollbackBlueGreen, renderNginxUpstream } from '../src/blueGreen.js';
import { createMetricsRegistry } from '../src/metrics.js';
import { deployStaging } from '../../scripts/lib/deploy.js';
import { keyProblem, cleanValue } from '../../kafka-service/src/keycheck.js';

test('keycheck cleans quotes and rejects publishable or placeholder keys', () => {
  assert.equal(cleanValue('  "abc"  '), 'abc');
  assert.match(keyProblem(''), /missing/);
  assert.match(keyProblem('sb_publishable_123456789012345'), /publishable/);
  assert.match(keyProblem('your-service-role-key-here'), /placeholder/);
  assert.equal(keyProblem('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid_server_key'), null);
});

test('jenkinsJobPath handles simple and nested folder job names', () => {
  assert.equal(jenkinsJobPath('nexus-ci'), 'job/nexus-ci');
  assert.equal(jenkinsJobPath('team/nexus-ci'), 'job/team/job/nexus-ci');
  assert.equal(jenkinsJobPath('my job'), 'job/my%20job');
});

test('isFinal and persistRun save run and stages cleanly', async () => {
  assert.equal(isFinal({ status: 'success', finished_at: '2026-01-01T00:00:00Z' }), true);
  assert.equal(isFinal({ status: 'running', finished_at: null }), false);
  let savedRun = null;
  let savedStages = null;
  const store = {
    async upsertRun(row) { savedRun = { id: 'r1', ...row }; return savedRun; },
    async upsertStages(rows) { savedStages = rows; },
  };
  const out = await persistRun({
    store,
    pipeline: { id: 'pl1', project_id: 'p1' },
    mapped: { run: { run_number: 1, status: 'success' }, stages: [{ stage: 'build', status: 'success' }] },
  });
  assert.equal(out.id, 'r1');
  assert.equal(savedRun.project_id, 'p1');
  assert.equal(savedStages[0].run_id, 'r1');
  assert.equal(savedStages[0].project_id, 'p1');
});

test('processRollback redeploys target version and marks previous release rolled_back', async () => {
  const db = {
    reqs: [{ id: 'rb1', project_id: 'p1', target_version: '1.0.1', environment: 'staging', reason: 'hotfix', status: 'requested' }],
    deps: [{ id: 'd2', project_id: 'p1', pipeline_id: 'pl1', run_id: 'r2', environment: 'staging', version: '1.0.2', status: 'success' }],
    rels: [],
  };
  const store = {
    async nextRollbackRequest() { return db.reqs.find(r => r.status === 'requested') || null; },
    async claimRollback(id) { const r = db.reqs.find(x => x.id === id); r.status = 'in_progress'; return r; },
    async latestSuccessfulDeployment() { return db.deps[0]; },
    async updateDeployment(id, patch) { Object.assign(db.deps.find(d => d.id === id), patch); },
    async updateRelease(pid, version, patch) { db.rels.push({ pid, version, ...patch }); },
    async createDeployment(row) { const d = { id: 'd3', ...row }; db.deps.push(d); return d; },
    async finishRollback(id, patch) { Object.assign(db.reqs.find(r => r.id === id), patch); },
  };
  const res = await processRollback({ store, deploy: async ({ version }) => ({ status: 'success', image: `neuroforge-nexus:${version}` }) });
  assert.equal(res.done, true);
  assert.equal(db.deps[0].status, 'rolled_back');
  assert.equal(db.reqs[0].status, 'done');
  assert.equal(db.rels.some(r => r.version === '1.0.2' && r.status === 'rolled_back'), true);
});

test('deployStaging restores previous image when health check fails', async () => {
  const cmds = [];
  const run = (cmd, args) => {
    cmds.push([cmd, ...args]);
    if (args[0] === 'inspect') return 'neuroforge-nexus:1.0.0\n';
    return '';
  };
  const res = await deployStaging({
    version: '1.0.1',
    run,
    fetchJson: async () => { throw new Error('boom'); },
    sleep: async () => {},
  });
  assert.equal(res.status, 'failed');
  assert.equal(res.restored, true);
  assert.ok(cmds.some(c => c.includes('neuroforge-nexus:1.0.0')));
});

test('Blue-Green deploys to idle slot, switches traffic, retains standby, and rolls back cleanly', async () => {
  const state = createBlueGreenState('blue');
  state.slots.blue = { version: '1.0.0', image: 'neuroforge-nexus:1.0.0', status: 'active', healthy: true, updatedAt: new Date().toISOString() };
  const switched = [];
  const run = () => '';
  const fetchJson = async url => {
    if (url.includes('8084')) return { version: '1.0.1' };
    if (url.includes('8083')) return { version: '1.0.0' };
    throw new Error('unexpected url');
  };
  const dep = await deployBlueGreen({
    state,
    version: '1.0.1',
    run,
    fetchJson,
    switchTraffic: async info => switched.push(info),
    sleep: async () => {},
  });
  assert.equal(dep.status, 'success');
  assert.equal(state.activeSlot, 'green');
  assert.equal(state.slots.blue.status, 'standby');
  assert.match(switched[0].config, /8084/);

  const rb = await rollbackBlueGreen({
    state,
    fetchJson,
    switchTraffic: async info => switched.push(info),
    sleep: async () => {},
  });
  assert.equal(rb.status, 'success');
  assert.equal(state.activeSlot, 'blue');
  assert.equal(state.slots.green.status, 'rolled_back');
  assert.match(renderNginxUpstream({ slot: 'blue', port: 8083 }), /X-NeuroForge-Slot "blue"/);
});

test('Prometheus metrics registry exposes real metrics and filters logs', () => {
  const reg = createMetricsRegistry();
  reg.recordRequest(12, 200);
  reg.recordRequest(5, 500);
  reg.recordLog({ level: 'error', message: 'Jenkins timeout' });
  const prom = reg.toPrometheus();
  assert.match(prom, /neuroforge_up\{service="devops-service"\} 1/);
  assert.match(prom, /neuroforge_http_requests_total\{service="devops-service"\} 2/);
  assert.match(prom, /neuroforge_http_errors_total\{service="devops-service"\} 1/);
  assert.match(prom, /neuroforge_active_slot\{slot="blue"\} 1/);
  assert.equal(reg.logs.length, 1);
  assert.equal(reg.logs[0].level, 'error');
});
