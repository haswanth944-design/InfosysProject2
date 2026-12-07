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
