import test from 'node:test';
import assert from 'node:assert/strict';
import { triggerJenkinsBuild } from '../src/jenkins.js';
import { processRunTrigger } from '../src/runTriggers.js';
import { processDeployApproval } from '../src/deployApproval.js';
import { ensureGithubWorkflow } from '../src/github.js';

// ---------------------------------------------------------------- triggerJenkinsBuild
function fakeHttp({ crumb = true, status = 201, location = 'http://j/queue/item/42/', queueSequence = [] } = {}) {
  const calls = []; let q = 0;
  return {
    calls,
    async json(url) {
      calls.push(['json', url]);
      if (url.includes('crumbIssuer')) { if (!crumb) throw new Error('no crumb issuer'); return { crumbRequestField: 'Jenkins-Crumb', crumb: 'abc123' }; }
      if (url.includes('queue/item')) { const r = queueSequence[Math.min(q, queueSequence.length - 1)]; q++; return r; }
      throw new Error('unexpected json url ' + url);
    },
    async raw(url, opts) {
      calls.push(['raw', url, opts.method, opts.extraHeaders]);
      return { ok: status < 300, status, headers: { get: h => (h === 'location' ? location : null) } };
    },
  };
}

test('triggerJenkinsBuild sends the crumb header and polls the queue item for the build number', async () => {
  const http = fakeHttp({ queueSequence: [{ executable: { number: 55 } }] });
  const r = await triggerJenkinsBuild({ http, jenkinsUrl: 'http://localhost:8082', job: 'nexus-ci' });
  assert.deepEqual(r, { queued: true, buildNumber: 55 });
  const build = http.calls.find(c => c[0] === 'raw');
  assert.equal(build[1], 'http://localhost:8082/job/nexus-ci/build');
  assert.deepEqual(build[3], { 'Jenkins-Crumb': 'abc123' });
});
test('triggerJenkinsBuild works without a crumb issuer (CSRF protection disabled)', async () => {
  const http = fakeHttp({ crumb: false, queueSequence: [{ executable: { number: 1 } }] });
  const r = await triggerJenkinsBuild({ http, jenkinsUrl: 'http://localhost:8082', job: 'nexus-ci' });
  assert.equal(r.buildNumber, 1);
});
test('triggerJenkinsBuild reports a queued-but-not-started build when the queue item has no number yet', async () => {
  const http = fakeHttp({ queueSequence: [{}, {}, {}] });
  const r = await triggerJenkinsBuild({ http, jenkinsUrl: 'http://localhost:8082', job: 'nexus-ci' });
  assert.deepEqual(r, { queued: true, buildNumber: null });
});
test('triggerJenkinsBuild throws if Jenkins rejects the trigger', async () => {
  const http = fakeHttp({ status: 403 });
  await assert.rejects(triggerJenkinsBuild({ http, jenkinsUrl: 'http://localhost:8082', job: 'nexus-ci' }), /HTTP 403/);
});
test('triggerJenkinsBuild throws if the queued build is cancelled', async () => {
  const http = fakeHttp({ queueSequence: [{ cancelled: true }] });
  await assert.rejects(triggerJenkinsBuild({ http, jenkinsUrl: 'http://localhost:8082', job: 'nexus-ci' }), /cancelled/);
});

// ---------------------------------------------------------------- processRunTrigger
function triggerStore(overrides = {}) {
  const db = { requests: [{ id: 'rq1', pipeline_id: 'pl1', status: 'requested' }], pipelines: { pl1: { id: 'pl1', provider: 'jenkins', external_ref: 'nexus-ci', name: 'Nexus CI' } } };
  return { db,
    async nextRunTriggerRequest() { return db.requests.find(r => r.status === 'requested') || null; },
    async claimRunTrigger(id) { const r = db.requests.find(x => x.id === id && x.status === 'requested'); if (r) r.status = 'in_progress'; return r || null; },
    async finishRunTrigger(id, patch) { Object.assign(db.requests.find(r => r.id === id), patch); },
    async getPipeline(id) { return db.pipelines[id] || null; },
    ...overrides };
}
test('processRunTrigger triggers Jenkins and records the result', async () => {
  const store = triggerStore();
  const http = fakeHttp({ queueSequence: [{ executable: { number: 9 } }] });
  const r = await processRunTrigger({ store, jenkinsHttp: http, jenkinsUrl: 'http://localhost:8082', log() {} });
  assert.deepEqual(r, { done: true, provider: 'jenkins' });
  assert.equal(store.db.requests[0].status, 'done'); assert.equal(store.db.requests[0].result.buildNumber, 9);
});
test('processRunTrigger fails cleanly when the pipeline has no Jenkins job configured', async () => {
  const store = triggerStore(); store.db.pipelines.pl1.external_ref = null;
  const r = await processRunTrigger({ store, jenkinsHttp: fakeHttp(), jenkinsUrl: 'http://localhost:8082', log() {} });
  assert.deepEqual(r, { failed: true });
  assert.equal(store.db.requests[0].status, 'failed'); assert.match(store.db.requests[0].result.error, /no Jenkins job/);
});
test('processRunTrigger is a no-op with no pending request', async () => {
  const store = triggerStore(); store.db.requests[0].status = 'done';
  assert.deepEqual(await processRunTrigger({ store, jenkinsHttp: fakeHttp(), jenkinsUrl: 'x', log() {} }), { idle: true });
});
test('processRunTrigger records the Jenkins error when triggering fails', async () => {
  const store = triggerStore();
  const r = await processRunTrigger({ store, jenkinsHttp: fakeHttp({ status: 500 }), jenkinsUrl: 'http://localhost:8082', log() {} });
  assert.deepEqual(r, { failed: true });
  assert.match(store.db.requests[0].result.error, /HTTP 500/);
});

// ---------------------------------------------------------------- processDeployApproval
function deployStore(overrides = {}) {
  const db = {
    requests: [{ id: 'dq1', run_id: 'r1', project_id: 'p1', status: 'requested' }],
    runs: { r1: { id: 'r1', run_number: 7, version: '1.0.7', pipeline_id: 'pl1', source: 'jenkins' } },
    stages: { r1: { id: 'st1', status: 'pending', details: { image: 'neuroforge-nexus:1.0.7', review: { verdict: 'passed' } } } },
    deployments: [], releases: [],
  };
  return { db,
    async nextDeployRequest() { return db.requests.find(r => r.status === 'requested') || null; },
    async claimDeployRequest(id) { const r = db.requests.find(x => x.id === id && x.status === 'requested'); if (r) r.status = 'in_progress'; return r || null; },
    async finishDeployRequest(id, patch) { Object.assign(db.requests.find(r => r.id === id), patch); },
    async getRun(id) { return db.runs[id] || null; },
    async getStage(runId) { return db.stages[runId] || null; },
    async updateStage(id, patch) { Object.assign(db.stages.r1, patch); },
    async createDeployment(row) { const d = { id: 'dep1', ...row }; db.deployments.push(d); return d; },
    async createRelease(row) { db.releases.push(row); },
    ...overrides };
}
test('a successful deploy approval updates the stage, creates a deployment and a release', async () => {
  const store = deployStore();
  const deploy = async ({ version, image }) => { assert.equal(version, '1.0.7'); assert.equal(image, 'neuroforge-nexus:1.0.7'); return { status: 'success', image }; };
  const r = await processDeployApproval({ store, deploy, log() {} });
  assert.deepEqual(r, { done: true, project_id: 'p1', version: '1.0.7', image: 'neuroforge-nexus:1.0.7' });
  assert.equal(store.db.stages.r1.status, 'success');
  assert.equal(store.db.deployments[0].version, '1.0.7'); assert.equal(store.db.deployments[0].status, 'success');
  assert.equal(store.db.releases[0].version, '1.0.7');
  assert.equal(store.db.requests[0].status, 'done');
});
test('a failed deploy approval marks the stage and request failed, creates no deployment', async () => {
  const store = deployStore();
  const r = await processDeployApproval({ store, deploy: async () => ({ status: 'failed', error: 'image not found' }), log() {} });
  assert.deepEqual(r, { failed: true });
  assert.equal(store.db.stages.r1.status, 'failed'); assert.equal(store.db.deployments.length, 0);
  assert.match(store.db.requests[0].result.error, /image not found/);
});
test('processDeployApproval is a no-op with no pending request', async () => {
  const store = deployStore(); store.db.requests[0].status = 'done';
  assert.deepEqual(await processDeployApproval({ store, deploy: async () => ({ status: 'success' }), log() {} }), { idle: true });
});
test('processDeployApproval fails cleanly if the run has no recorded version', async () => {
  const store = deployStore(); store.db.runs.r1.version = null;
  const r = await processDeployApproval({ store, deploy: async () => ({ status: 'success' }), log() {} });
  assert.deepEqual(r, { failed: true });
});


// ---------------------------------------------------------------- Run for GitHub Actions pipelines
function ghStore(provider = 'github_actions', extra = {}) {
  const st = triggerStore();
  st.db.pipelines.pl1 = { id: 'pl1', provider, name: 'infosys', repo_url: 'https://github.com/haswanth944-design/snake-and-ladder.git', branch: 'main', external_ref: 'ci.yml', ...extra };
  return st;
}
const ghHttp = status => ({ calls: [], async raw(url, opts) { this.calls.push([url, opts]); return { ok: status === 204, status, headers: { get: () => null }, text: '' }; } });

test('missing GitHub workflows can be created automatically with a workflow_dispatch trigger', async () => {
  const http = { calls: [], async raw(url, opts) {
    this.calls.push([url, opts]);
    if (opts.method === undefined) return { ok: true, status: 404, text: '' };
    return { ok: true, status: 201, text: '' };
  } };
  const r = await ensureGithubWorkflow({ http, pipeline: { repo_url: 'https://github.com/a/b.git', branch: 'main', external_ref: 'ci.yml' }, token: 'tok' });
  assert.deepEqual(r, { created: true, branch: 'main', workflow: 'ci.yml' });
  const [url, opts] = http.calls.find(call => call[1] && call[1].method === 'PUT');
  assert.equal(url, 'https://api.github.com/repos/a/b/contents/.github/workflows/ci.yml');
  const body = JSON.parse(opts.body);
  assert.match(Buffer.from(body.content, 'base64').toString('utf8'), /workflow_dispatch:/);
});

test('Run on a GitHub Actions pipeline starts the workflow with the token, on the right repo, file and branch', async () => {
  const store = ghStore(); const http = ghHttp(204);
  const r = await processRunTrigger({ store, githubHttp: http, githubToken: 'tok', log() {} });
  assert.deepEqual(r, { done: true, provider: 'github_actions' });
  const [url, opts] = http.calls[0];
  assert.equal(url, 'https://api.github.com/repos/haswanth944-design/snake-and-ladder/actions/workflows/ci.yml/dispatches');
  assert.equal(opts.method, 'POST'); assert.deepEqual(JSON.parse(opts.body), { ref: 'main' });
  assert.equal(store.db.requests[0].status, 'done');
});
test('Run on GitHub without a token fails with an instruction instead of hanging', async () => {
  const store = ghStore();
  const r = await processRunTrigger({ store, githubHttp: ghHttp(204), githubToken: '', log() {} });
  assert.deepEqual(r, { failed: true });
  assert.match(store.db.requests[0].result.error, /GITHUB_TOKEN/);
});
test('GitHub errors become plain-language reasons (404 file missing, 422 no workflow_dispatch, 403 token)', async () => {
  for (const [status, re] of [[404, /could not find workflow "ci\.yml"/], [422, /workflow_dispatch/], [403, /token/]]) {
    const store = ghStore();
    await processRunTrigger({ store, githubHttp: ghHttp(status), githubToken: 'tok', log() {} });
    assert.equal(store.db.requests[0].status, 'failed'); assert.match(store.db.requests[0].result.error, re);
  }
});
test('Run on a pipeline with a bad repository URL fails clearly', async () => {
  const store = ghStore('github_actions', { repo_url: 'not a url' });
  await processRunTrigger({ store, githubHttp: ghHttp(204), githubToken: 'tok', log() {} });
  assert.match(store.db.requests[0].result.error, /valid GitHub repository URL/);
});
test('Run on a Jenkins pipeline without JENKINS_TOKEN fails with an instruction instead of waiting forever', async () => {
  const store = triggerStore();
  const r = await processRunTrigger({ store, log() {} });
  assert.deepEqual(r, { failed: true });
  assert.match(store.db.requests[0].result.error, /JENKINS_TOKEN/);
});
