// Logic tests for the browser app: the real functions are cut out of src/main.js and run with small stubs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slice = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to); assert.ok(a >= 0 && b > a, `markers not found: ${from} .. ${to}`); return src.slice(a, b); };

// ---- sprint / board logic
function sprintCode() {
  const block = slice('const pts=', '\nasync function refresh()');
  const visLine = src.split('\n').find(l => l.startsWith('const vis='));
  assert.ok(visLine, 'vis() not found');
  return { block, visLine };
}
function makeBoard(B, cur, out) {
  const { block, visLine } = sprintCode();
  const $ = sel => ({ set innerHTML(v) { out[sel] = v; } });
  return new Function('B', 'cur', '$', block + '\n' + visLine + '\nreturn {pts,locked,sprintStats,tstat,vis}')(B, cur, $);
}
const board = () => ({
  sel: 'all', pr: '', q: '', asg: '',
  sprints: [
    { id: 's1', status: 'completed', committed_points: 13, completed_points: 5, committed_tasks: 4, completed_tasks: 2, carried_over_tasks: 2 },
    { id: 's2', status: 'active' }, { id: 's0', status: 'completed' }],
  tasks: [
    { id: 'a', sprint_id: 's1', status: 'done', story_points: 3, priority: 'low', title: 'a', description: '', assignee_id: 'u1' },
    { id: 'b', sprint_id: 's1', status: 'done', story_points: 2, priority: 'low', title: 'b', description: '', assignee_id: 'u2' },
    { id: 'c', sprint_id: 's2', status: 'todo', story_points: 5, priority: 'high', title: 'c', description: '', assignee_id: null },
    { id: 'd', sprint_id: 's2', status: 'in_progress', story_points: 3, priority: 'high', title: 'd', description: '', assignee_id: 'u1' },
    { id: 'e', sprint_id: 's2', status: 'done', story_points: 2, priority: 'low', title: 'e', description: '', assignee_id: 'u2' },
    { id: 'f', sprint_id: null, status: 'todo', story_points: 1, priority: 'low', title: 'f', description: '', assignee_id: null },
    { id: 'g', sprint_id: 's0', status: 'done', story_points: 8, priority: 'low', title: 'g', description: '', assignee_id: 'u2' }],
});

test('completed sprint uses its stored scope (13 committed, 5 done is 38%, not 100%)', () => {
  const B = board(), f = makeBoard(B, { me: { id: 'u1' } }, {});
  const s = f.sprintStats(B.sprints[0]);
  assert.deepEqual([s.tot, s.dn, s.n, s.dnn, s.co, s.pc], [13, 5, 4, 2, 2, 38]);
});
test('active sprint and snapshot-less completed sprint use live task data', () => {
  const B = board(), f = makeBoard(B, { me: { id: 'u1' } }, {});
  const a = f.sprintStats(B.sprints[1]);
  assert.deepEqual([a.tot, a.dn, a.n, a.dnn, a.pc], [10, 2, 3, 1, 20]);
  const z = f.sprintStats(B.sprints[2]);
  assert.deepEqual([z.tot, z.dn, z.n], [8, 8, 1]);
});
test('tasks in completed sprints are locked, others are not', () => {
  const B = board(), f = makeBoard(B, { me: { id: 'u1' } }, {});
  assert.deepEqual([f.locked(B.tasks[0]), f.locked(B.tasks[2]), f.locked(B.tasks[5])], [true, false, false]);
});
test('task count tiles for a sprint', () => {
  const B = board(), out = {}, f = makeBoard(B, { me: { id: 'u1' } }, out);
  B.sel = 's2'; f.tstat();
  const g = l => +(out['#tstat'].match(new RegExp(l + '</span><b>(\\d+)')) || [])[1];
  assert.deepEqual([g('Total tasks'), g('Pending'), g('To Do'), g('In Progress'), g('Completed')], [3, 2, 1, 1, 1]);
  assert.match(out['#tstat'], /Progress \(points\)<\/span><b>20%/);
});
test('assignee and backlog filters', () => {
  const B = board(), f = makeBoard(B, { me: { id: 'u1' } }, {});
  B.asg = 'me'; assert.deepEqual(f.vis().map(t => t.id), ['a', 'd']);
  B.asg = 'none'; assert.deepEqual(f.vis().map(t => t.id), ['c', 'f']);
  B.asg = 'u2'; assert.deepEqual(f.vis().map(t => t.id), ['b', 'e', 'g']);
  B.asg = ''; B.sel = 'backlog'; assert.deepEqual(f.vis().map(t => t.id), ['f']);
});

// ---- CI/CD logic and screens
function makeCicd(role = 'devops', manager = false) {
  const code = slice('/* ===== Milestone 3', '\nfunction navTo') + '\nreturn {C,cicdMetrics,cOverview,cPipes,cBuilds,cDeps,cRels,CM,fdur}';
  const I = n => `<i ${n}></i>`, opt = (v, l, s) => `<option value="${v}" ${s ? 'selected' : ''}>${esc(l)}</option>`;
  const B = { p: { id: 'p1' }, team: [{ user_id: 'u1' }], cv: 'overview', cp: '' }, cur = { me: { id: 'u1', role } };
  return new Function('esc', 'I', 'opt', 'FS', 'B', 'cur', 'MG', 'sb', 'modal', 'toast', 'ico', '$', code)(esc, I, opt, '', B, cur, () => manager, {}, () => ({ o: {}, close() {} }), () => {}, () => {}, () => null);
}
const hoursAgo = (h, now) => new Date(now - h * 3600e3).toISOString();

test('CI/CD metrics are calculated from real rows', () => {
  const f = makeCicd(), now = new Date();
  const runs = [
    { id: 'r1', status: 'success', started_at: hoursAgo(1, now) }, { id: 'r2', status: 'failed', started_at: hoursAgo(2, now) },
    { id: 'r3', status: 'success', started_at: hoursAgo(30 * 24 + 5, now) }, { id: 'r4', status: 'running', started_at: hoursAgo(0.1, now) }];
  const deps = [{ status: 'success', duration_seconds: 240 }, { status: 'success', duration_seconds: 360 }, { status: 'failed', duration_seconds: 10 }];
  const m = f.cicdMetrics(runs, deps, now);
  assert.equal(m.successRate, 50);
  assert.equal(m.avgDeploySec, 300);
  assert.equal(m.stages, 5);
  assert.equal(m.builds7d, 3);
  assert.equal(f.fdur(300), '5m 00s');
});
test('no finished builds gives a null success rate, not 0%', () => {
  assert.equal(makeCicd().cicdMetrics([], [], new Date()).successRate, null);
});
test('every CI/CD view renders with data and when empty, without undefined or NaN', () => {
  const f = makeCicd(), now = new Date();
  const views = () => [f.cOverview, f.cPipes, f.cBuilds, f.cDeps, f.cRels].map(fn => fn());
  f.C.pipes = [{ id: 'pl', name: 'Nexus CI', provider: 'jenkins', repo_url: 'https://github.com/o/r', branch: 'main', external_ref: 'job', description: 'd' }];
  f.C.runs = [{ id: 'r1', pipeline_id: 'pl', run_number: 1, status: 'success', started_at: hoursAgo(1, now), duration_seconds: 300, trigger_type: 'push', commit_sha: 'abcdef1234', author: 'a' },
    { id: 'r4', pipeline_id: 'pl', run_number: 4, status: 'running', started_at: hoursAgo(0.1, now), trigger_type: 'push' }];
  f.C.deps = [{ id: 'd1', status: 'success', duration_seconds: 240, version: '1.0.1', environment: 'staging', run_id: 'r1' }];
  f.C.rels = [{ version: '1.0.1', status: 'success', released_at: hoursAgo(3, now) }];
  f.C.stages = [{ run_id: 'r1', stage: 'build', status: 'success' }];
  for (const h of views()) assert.doesNotMatch(h, /undefined|NaN|\[object/);
  f.C.pipes = []; f.C.runs = []; f.C.deps = []; f.C.rels = []; f.C.stages = [];
  for (const h of views()) assert.doesNotMatch(h, /undefined|NaN|\[object/);
});
test('only managers and DevOps project members can create pipelines', () => {
  assert.match(makeCicd('devops').cPipes(), /id="np"/);
  assert.doesNotMatch(makeCicd('developer', false).cPipes(), /id="np"/);
});
test('New pipeline uses the immediate delegated click path', () => {
  assert.match(src.slice(src.indexOf('function wireCicd()'), src.indexOf('function pipeForm()')), /const np=\$\('#np'\);/);
  assert.match(src.slice(src.indexOf('function wireCicd()'), src.indexOf('function pipeForm()')), /b\.onclick=function\(ev\)/);
});

// ---- Kafka tab chart
test('Kafka burndown chart builder', () => {
  const kbd = new Function('esc', slice('function kbd(', 'async function kafkaRefresh') + '\nreturn kbd')(esc);
  const pad = n => String(n).padStart(2, '0'), k = x => x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
  const d = new Date(), st = new Date(d), en = new Date(d); st.setDate(st.getDate() - 2); en.setDate(en.getDate() + 4);
  const html = kbd({ start_date: k(st), end_date: k(en) }, [{ snapshot_date: k(st), remaining_points: 13, total_points: 13 }, { snapshot_date: k(d), remaining_points: 8, total_points: 13 }]);
  assert.match(html, /<svg/);
  assert.equal((html.match(/<circle/g) || []).length, 3);
  assert.match(kbd({}, []), /No daily snapshots/);
});

test('a successful release gets a Roll back button for managers, but not for others', () => {
  const f = makeCicd('devops', true);
  f.C.rels = [{ version: '1.0.1', status: 'success', released_at: new Date().toISOString() }, { version: '1.0.2', status: 'rolled_back', released_at: new Date().toISOString() }];
  f.C.rbs = [];
  const html = f.cRels();
  assert.match(html, /data-rb="1\.0\.1"/);
  assert.doesNotMatch(html, /data-rb="1\.0\.2"/); // only successful releases are offered
  const noMgr = makeCicd('developer', false); noMgr.C.rels = f.C.rels; noMgr.C.rbs = [];
  assert.doesNotMatch(noMgr.cRels(), /data-rb=/);
});
test('rollback requests table renders cleanly empty and with rows', () => {
  const f = makeCicd();
  assert.doesNotMatch(f.cRels(), /undefined|NaN/);
  f.C.rbs = [{ target_version: '1.0.1', environment: 'staging', status: 'in_progress', reason: 'bad build', requested_at: new Date().toISOString() }];
  assert.match(f.cRels(), /in progress/);
});

function makeGate(role, manager) {
  const code = slice('/* ===== Milestone 3', '\nfunction navTo') + '\nreturn {C,releaseGate,canRun,canReview,canDeploy}';
  const I = n => `<i ${n}></i>`, opt = (v, l, s) => `<option value="${v}" ${s ? 'selected' : ''}>${esc(l)}</option>`;
  const B = { p: { id: 'p1' }, team: [{ user_id: 'u1' }], cv: 'overview', cp: '' }, cur = { me: { id: 'u1', role } };
  return new Function('esc', 'I', 'opt', 'FS', 'B', 'cur', 'MG', 'sb', 'modal', 'toast', 'ico', '$', code)(esc, I, opt, '', B, cur, () => manager, {}, () => ({ o: {}, close() {} }), () => {}, () => {}, () => null);
}
const run = (status = 'success') => ({ id: 'r1', run_number: 3, status });

test('role gates: canRun/canReview/canDeploy match developer/tester/devops membership or manager', () => {
  assert.equal(makeGate('developer', false).canRun(), true);
  assert.equal(makeGate('tester', false).canRun(), false);
  assert.equal(makeGate('tester', false).canReview(), true);
  assert.equal(makeGate('devops', false).canDeploy(), true);
  assert.equal(makeGate('developer', false).canDeploy(), false);
  const mgr = makeGate('project_manager', true); // CM() true regardless of role when manager
  assert.equal(mgr.canRun(), true); assert.equal(mgr.canReview(), true); assert.equal(mgr.canDeploy(), true);
});
test('release gate: no review yet - Tester sees review buttons, others see "awaiting review"', () => {
  const dp = { status: 'pending', details: {} };
  const tester = makeGate('tester', false);
  assert.match(tester.releaseGate(run(), dp), /data-gate="passed"/);
  const dev = makeGate('developer', false);
  const html = dev.releaseGate(run(), dp);
  assert.doesNotMatch(html, /data-gate=/);
  assert.match(html, /Awaiting Tester review/);
});
test('release gate: Not Passed shows the comment to everyone, no further action available', () => {
  const dp = { status: 'pending', details: { review: { verdict: 'not_passed', comment: 'broke login' } } };
  for (const role of ['developer', 'tester', 'devops']) {
    const html = makeGate(role, false).releaseGate(run(), dp);
    assert.match(html, /Not passed/); assert.match(html, /broke login/); assert.doesNotMatch(html, /data-gate=/);
  }
});
test('release gate: Passed shows a Deploy button only to DevOps/manager, a waiting message to others', () => {
  const dp = { status: 'pending', details: { review: { verdict: 'passed' } } };
  assert.match(makeGate('devops', false).releaseGate(run(), dp), /data-gate="deploy"/);
  const devHtml = makeGate('developer', false).releaseGate(run(), dp);
  assert.doesNotMatch(devHtml, /data-gate=/); assert.match(devHtml, /Awaiting a DevOps engineer/);
});
test('release gate: nothing shown once deployed, or when the run itself is not a success', () => {
  assert.equal(makeGate('tester', false).releaseGate(run(), { status: 'success', details: {} }), '');
  assert.equal(makeGate('tester', false).releaseGate(run('failed'), { status: 'skipped', details: {} }), '');
  assert.equal(makeGate('tester', false).releaseGate(run(), null), '');
});

// ---- Developer build history (attributed through the Run button)
function makeBuilds(B0 = {}) {
  const code = slice('/* ===== Milestone 3', '\nfunction navTo') + '\nreturn {C,B,cBuilds,myBuildStats}';
  const I = n => `<i ${n}></i>`, opt = (v, l, s) => `<option value="${v}" ${s ? 'selected' : ''}>${esc(l)}</option>`;
  const B = { p: { id: 'p1' }, team: [{ user_id: 'dev1', full_name: 'Dev One' }, { user_id: 'dev2', full_name: 'Dev Two' }], cv: 'builds', cp: '', bd: '', ...B0 };
  return new Function('esc', 'I', 'opt', 'FS', 'B', 'cur', 'MG', 'sb', 'modal', 'toast', 'ico', '$', code)(esc, I, opt, '', B, { me: { id: 'u', role: 'project_manager' } }, () => true, {}, () => ({ o: {}, close() {} }), () => {}, () => {}, () => null);
}
const rn = (n, status, by) => ({ id: 'r' + n, pipeline_id: 'pl', run_number: n, status, triggered_by: by, started_at: new Date().toISOString(), duration_seconds: 60 });

test('myBuildStats counts only one user\'s finished builds toward the rate', () => {
  const f = makeBuilds();
  const runs = [rn(1, 'success', 'dev1'), rn(2, 'failed', 'dev1'), rn(3, 'success', 'dev1'), rn(4, 'running', 'dev1'), rn(5, 'failed', 'dev2'), rn(6, 'success', null)];
  const m = f.myBuildStats(runs, 'dev1');
  assert.deepEqual([m.total, m.passed, m.failed, m.rate], [4, 2, 1, 66.7]);
  assert.deepEqual(f.myBuildStats(runs, 'nobody'), { total: 0, passed: 0, failed: 0, rate: null });
});
test('Builds screen: filtering by developer narrows both the tiles and the table', () => {
  const f = makeBuilds({ bd: 'dev1' });
  f.C.pipes = [{ id: 'pl', name: 'Nexus CI' }];
  f.C.runs = [rn(1, 'success', 'dev1'), rn(2, 'failed', 'dev1'), rn(3, 'failed', 'dev2'), rn(4, 'success', null)];
  const html = f.cBuilds();
  assert.match(html, /Total builds<\/span><b>2</);
  assert.match(html, /#1/); assert.match(html, /#2/); assert.doesNotMatch(html, /#3/); assert.doesNotMatch(html, /#4/);
});
test('Builds screen: "not started from the app" shows only unattributed builds; default shows everything', () => {
  const f = makeBuilds({ bd: 'none' });
  f.C.pipes = [{ id: 'pl', name: 'Nexus CI' }];
  f.C.runs = [rn(1, 'success', 'dev1'), rn(4, 'success', null)];
  assert.match(f.cBuilds(), /Total builds<\/span><b>1</);
  f.B.bd = '';
  assert.match(f.cBuilds(), /Total builds<\/span><b>2</);
});
test('Builds screen: filter dropdown lists every team member and the unattributed option, with no undefined/NaN', () => {
  const f = makeBuilds();
  f.C.pipes = []; f.C.runs = [];
  const html = f.cBuilds();
  assert.match(html, /Dev One/); assert.match(html, /Dev Two/); assert.match(html, /Not started from the app/);
  assert.doesNotMatch(html, /undefined|NaN/);
});

// ---- stability of the CI/CD page (the "dancing" bug)
function makePipes(role = 'project_manager', manager = true) {
  const code = slice('/* ===== Milestone 3', '\nfunction navTo') + '\nreturn {C,B,cPipes,cicdSig,svcOnline,syncHint,runStatus}';
  const I = n => `<i ${n}></i>`, opt = (v, l, s) => `<option value="${v}" ${s ? 'selected' : ''}>${esc(l)}</option>`;
  const B = { p: { id: 'p1' }, team: [{ user_id: 'u1' }], cv: 'pipelines', cp: '', bd: '' };
  return new Function('esc', 'I', 'opt', 'FS', 'B', 'cur', 'MG', 'sb', 'modal', 'toast', 'ico', '$', code)(esc, I, opt, '', B, { me: { id: 'u1', role } }, () => manager, {}, () => ({ o: {}, close() {} }), () => {}, () => {}, () => null);
}
const pipeA = { id: 'pa', name: 'infosys', provider: 'github_actions', repo_url: 'https://github.com/o/r.git', branch: 'main', external_ref: 'ci.yml' };

test('signature ignores the heartbeat clock, so a plain poll does not trigger a redraw', () => {
  const f = makePipes(); f.C.pipes = [pipeA]; f.C.runs = [];
  f.C.hb = { last_seen: new Date().toISOString(), info: { pipelines: {} } };
  const a = f.cicdSig();
  f.C.hb = { last_seen: new Date(Date.now() + 5000).toISOString(), info: { pipelines: {} } };
  assert.equal(f.cicdSig(), a);
});
test('signature changes when a run, the sub-tab, or the sync state changes', () => {
  const f = makePipes(); f.C.pipes = [pipeA]; f.C.runs = []; f.C.hb = { last_seen: new Date().toISOString(), info: { pipelines: {} } };
  const base = f.cicdSig();
  f.C.runs = [{ id: 'r1', status: 'success' }]; assert.notEqual(f.cicdSig(), base);
  f.C.runs = []; f.B.cv = 'builds'; assert.notEqual(f.cicdSig(), base);
  f.B.cv = 'pipelines'; f.C.hb = { last_seen: new Date().toISOString(), info: { pipelines: { pa: { ok: false, error: 'HTTP 404' } } } }; assert.notEqual(f.cicdSig(), base);
});
test('pipelines page: warns when devops-service is not running, says nothing misleading about sync', () => {
  const f = makePipes(); f.C.pipes = [pipeA]; f.C.runs = []; f.C.hb = null;
  const html = f.cPipes();
  assert.match(html, /not running/); assert.match(html, /npm start/); assert.doesNotMatch(html, /Sync problem|Connected/);
});
test('pipelines page: shows a helpful sync problem for a missing workflow file', () => {
  const f = makePipes(); f.C.pipes = [pipeA]; f.C.runs = [];
  f.C.hb = { last_seen: new Date().toISOString(), info: { pipelines: { pa: { ok: false, error: 'HTTP 404 for https://api.github.com/repos/o/r/actions/workflows/ci.yml/runs' } } } };
  const html = f.cPipes();
  assert.match(html, /online/); assert.match(html, /Sync problem/); assert.match(html, /workflow file (&quot;|")ci\.yml(&quot;|") was not found/);
});
test('pipelines page: connected pipeline with no runs yet says so; a synced one shows the time', () => {
  const f = makePipes(); f.C.pipes = [pipeA]; f.C.runs = [];
  f.C.hb = { last_seen: new Date().toISOString(), info: { pipelines: { pa: { ok: true, lastSyncedAt: null } } } };
  assert.match(f.cPipes(), /Connected · no runs found yet/);
  f.C.hb.info.pipelines.pa.lastSyncedAt = new Date().toISOString();
  assert.match(f.cPipes(), /last new run synced/);
});
test('Runs button opens the history right under that pipeline and toggles closed', () => {
  const f = makePipes(); f.C.pipes = [pipeA, { ...pipeA, id: 'pb', name: 'other' }]; f.C.runs = [{ id: 'r1', pipeline_id: 'pa', run_number: 1, status: 'success', trigger_type: 'push' }]; f.C.hb = null;
  assert.doesNotMatch(f.cPipes(), /Run history/);
  f.B.cp = 'pa';
  const html = f.cPipes();
  assert.match(html, /Run history/); assert.match(html, /Hide runs/);
  const afterA = html.indexOf('Run history'), startB = html.indexOf('data-card="pb"');
  assert.ok(afterA > -1 && afterA < startB, 'history must sit inside the first card, before the second card starts');
  f.B.cp = ''; assert.doesNotMatch(f.cPipes(), /Run history/);
});
test('syncHint explains the common GitHub / Jenkins failures', () => {
  const f = makePipes();
  assert.match(f.syncHint({ provider: 'github_actions', external_ref: 'ci.yml' }, 'HTTP 404 x'), /not found/);
  assert.match(f.syncHint({ provider: 'github_actions' }, 'HTTP 403 x'), /GITHUB_TOKEN/);
  assert.match(f.syncHint({ provider: 'jenkins' }, 'HTTP 401 x'), /JENKINS_TOKEN/);
  assert.equal(f.syncHint({ provider: 'jenkins' }, 'boom'), 'boom');
});


// ---- the Run button
const gh = { id: 'pa', name: 'infosys', provider: 'github_actions', repo_url: 'https://github.com/o/r', branch: 'main', external_ref: 'ci.yml' };
const jk = { id: 'pj', name: 'nexus', provider: 'jenkins', branch: 'main', external_ref: 'nexus-ci' };
const rq = (pipe, status, extra = {}) => ({ id: 'q' + Math.random(), pipeline_id: pipe, status, requested_at: new Date().toISOString(), ...extra });
const online = () => ({ last_seen: new Date().toISOString(), info: { pipelines: {} } });

test('Run button appears on GitHub Actions pipelines too, for people allowed to run', () => {
  const f = makePipes('developer', false); f.C.pipes = [gh, jk]; f.C.runs = []; f.C.rtr = []; f.C.hb = online();
  f.C.team = undefined;
  const html = f.cPipes();
  assert.equal((html.match(/data-pa="run"/g) || []).length, 2);
});
test('Run is disabled with a reason while devops-service is not running', () => {
  const f = makePipes('project_manager', true); f.C.pipes = [gh]; f.C.runs = []; f.C.rtr = []; f.C.hb = null;
  const html = f.cPipes();
  assert.match(html, /data-pa="run"[^>]*disabled/); assert.match(html, /Run needs devops-service/);
});
test('Run is enabled when the service is online and nothing is pending', () => {
  const f = makePipes('project_manager', true); f.C.pipes = [gh]; f.C.runs = []; f.C.rtr = []; f.C.hb = online();
  assert.doesNotMatch(f.cPipes(), /data-pa="run"[^>]*disabled/);
});
test('runStatus: requested, starting, started, failed - each says what is happening', () => {
  const f = makePipes();
  assert.match(f.runStatus(gh, [rq('pa', 'requested')], true).text, /starting/);
  assert.match(f.runStatus(gh, [rq('pa', 'requested')], false).text, /not running/);
  assert.match(f.runStatus(gh, [rq('pa', 'in_progress')], true).text, /Starting the GitHub workflow/);
  assert.equal(f.runStatus(gh, [rq('pa', 'requested')], true).pending, true);
  assert.match(f.runStatus(jk, [rq('pj', 'done', { completed_at: new Date().toISOString(), result: { buildNumber: 12 } })], true).text, /Jenkins build #12 started/);
  assert.match(f.runStatus(gh, [rq('pa', 'done', { completed_at: new Date().toISOString() })], true).text, /GitHub workflow started/);
  const failed = f.runStatus(gh, [rq('pa', 'failed', { completed_at: new Date().toISOString(), result: { error: 'GITHUB_TOKEN is not set' } })], true);
  assert.equal(failed.tone, 'bad'); assert.match(failed.text, /GITHUB_TOKEN is not set/);
});
test('runStatus only reports the newest request for that pipeline, and old results fade away', () => {
  const f = makePipes();
  const old = rq('pa', 'failed', { requested_at: new Date(Date.now() - 3600e3).toISOString(), completed_at: new Date(Date.now() - 3600e3).toISOString(), result: { error: 'old' } });
  assert.equal(f.runStatus(gh, [old], true).text, ''); // an hour-old failure is no longer shown
  assert.equal(f.runStatus(gh, [rq('other', 'failed', { result: { error: 'x' } })], true).text, ''); // other pipeline's request
});
test('the pipeline card shows the status line and a "Running..." button while a request is pending', () => {
  const f = makePipes('project_manager', true); f.C.pipes = [gh]; f.C.runs = []; f.C.hb = online(); f.C.rtr = [rq('pa', 'in_progress')];
  const html = f.cPipes();
  assert.match(html, /Running\.\.\./); assert.match(html, /Starting the GitHub workflow/); assert.match(html, /data-pa="run"[^>]*disabled/);
});
