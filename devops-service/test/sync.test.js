import test from 'node:test';
import assert from 'node:assert/strict';
import { syncJenkins } from '../src/jenkins.js';

// Fake Jenkins: one job whose build list we control; describe/artifact calls return minimal data.
function fakeJenkins(builds) {
  return { async json(url) {
    if (url.includes('/api/json?tree=builds')) return { builds };
    if (url.includes('/wfapi/describe')) return { stages: [] };
    throw new Error('not found'); // artifacts: none available
  } };
}
function memStore({ triggers = [], existingRuns = [] } = {}) {
  const db = { runs: [...existingRuns], stages: [], triggers };
  let n = 0;
  return { db,
    async listRuns() { return db.runs.map(r => ({ run_number: r.run_number, status: r.status, finished_at: r.finished_at })); },
    async upsertRun(row) { let r = db.runs.find(x => x.run_number === row.run_number); if (r) Object.assign(r, row); else { r = { id: 'run' + (++n), ...row }; db.runs.push(r); } return r; },
    async upsertStages() {},
    async findDeploymentByRun() { return null; },
    async createDeployment() { return { id: 'd' }; },
    async updateDeployment() {},
    async createRelease() {},
    async nextUnlinkedTrigger() { return db.triggers.find(t => t.status === 'done' && !t.linked_run_id) || null; },
    async linkTrigger(id, runId) { db.triggers.find(t => t.id === id).linked_run_id = runId; },
  };
}
const pipeline = { id: 'pl1', project_id: 'p1', external_ref: 'nexus-ci' };
const build = (number, result = 'SUCCESS', building = false) => ({ number, result: building ? null : result, building, timestamp: 1000000, duration: 60000, url: 'http://j/' + number });

test('a brand-new build is attributed to the Developer whose Run click triggered it, and the trigger is linked once', async () => {
  const store = memStore({ triggers: [{ id: 't1', status: 'done', requested_by: 'dev-1', linked_run_id: null }] });
  await syncJenkins({ store, pipeline, http: fakeJenkins([build(5)]), jenkinsUrl: 'http://j' });
  assert.equal(store.db.runs[0].triggered_by, 'dev-1');
  assert.equal(store.db.triggers[0].linked_run_id, store.db.runs[0].id);
});
test('a build with no pending trigger (started outside the app) has no attribution', async () => {
  const store = memStore();
  await syncJenkins({ store, pipeline, http: fakeJenkins([build(6)]), jenkinsUrl: 'http://j' });
  assert.equal(store.db.runs[0].triggered_by, undefined);
});
test('re-polling a build that is still running does not claim another trigger', async () => {
  const store = memStore({ triggers: [{ id: 't1', status: 'done', requested_by: 'dev-1', linked_run_id: null }, { id: 't2', status: 'done', requested_by: 'dev-2', linked_run_id: null }] });
  await syncJenkins({ store, pipeline, http: fakeJenkins([build(7, null, true)]), jenkinsUrl: 'http://j' }); // first sighting, still running
  await syncJenkins({ store, pipeline, http: fakeJenkins([build(7, null, true)]), jenkinsUrl: 'http://j' }); // second poll, same build
  assert.equal(store.db.triggers[0].linked_run_id, store.db.runs[0].id);
  assert.equal(store.db.triggers[1].linked_run_id, null); // t2 untouched, saved for the next new build
  assert.equal(store.db.runs[0].triggered_by, 'dev-1');
});
test('two new builds are matched to two triggers in order, not both to the first', async () => {
  const store = memStore({ triggers: [{ id: 't1', status: 'done', requested_by: 'dev-1', linked_run_id: null }, { id: 't2', status: 'done', requested_by: 'dev-2', linked_run_id: null }] });
  // Jenkins lists builds newest first, so build 9 comes before build 8 in the real API response
  await syncJenkins({ store, pipeline, http: fakeJenkins([build(9), build(8)]), jenkinsUrl: 'http://j' });
  const by = n => store.db.runs.find(r => r.run_number === n).triggered_by;
  assert.equal(by(8), 'dev-1'); assert.equal(by(9), 'dev-2');
});
test('builds already recorded as final are skipped entirely', async () => {
  const store = memStore({ existingRuns: [{ id: 'old', run_number: 4, status: 'success', finished_at: 'x' }] });
  const r = await syncJenkins({ store, pipeline, http: fakeJenkins([build(4)]), jenkinsUrl: 'http://j' });
  assert.equal(r.synced, 0);
});
