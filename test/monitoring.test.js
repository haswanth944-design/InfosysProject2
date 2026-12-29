import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MONITORING_TABS,
  OFFICIAL_TARGETS,
  calcSuccessStatus,
  calcOfficialTargets,
  createMonitoringState,
  renderMonitoringScreen,
} from '../src/monitoring.js';

test('calcSuccessStatus excludes pending, running, and cancelled runs', () => {
  const runs = [
    { status: 'success' },
    { status: 'success' },
    { status: 'failed' },
    { status: 'running' },
    { status: 'queued' },
    { status: 'cancelled' },
  ];
  const deps = [
    { status: 'success' },
    { status: 'failed' },
    { status: 'pending' },
  ];
  const s = calcSuccessStatus(runs, deps, 'Test scope');
  assert.equal(s.buildsCompleted, 3);
  assert.equal(s.buildsSucceeded, 2);
  assert.equal(s.buildsFailed, 1);
  assert.equal(s.pipelineSuccessRate, 66.7);
  assert.equal(s.deploySuccessRate, 50);
  assert.equal(s.scope, 'Test scope');
});

test('calcOfficialTargets compares actual records to official M4 targets without fabricating data', () => {
  assert.deepEqual(OFFICIAL_TARGETS, { releasesPerMonth: 47, uptimePercent: 99.99, mttrMinutes: 12 });
  const now = new Date();
  const rels = [{ status: 'success', released_at: now.toISOString() }, { status: 'rolled_back', released_at: now.toISOString() }];
  const checks = [{ status: 'healthy' }, { status: 'healthy' }, { status: 'down' }];
  const rbs = [{ status: 'done', requested_at: new Date(now - 6 * 60000).toISOString(), completed_at: now.toISOString() }];
  const t = calcOfficialTargets(rels, checks, rbs, now);
  assert.equal(t.releases30d, 1);
  assert.equal(t.uptimeActual, 66.67);
  assert.equal(t.mttrActual, 6);
  const empty = calcOfficialTargets([], [], [], now);
  assert.equal(empty.uptimeActual, null);
  assert.equal(empty.mttrActual, null);
});

test('all six mandatory monitoring screens render cleanly with data and when empty', () => {
  assert.equal(MONITORING_TABS.length, 6);
  const state = createMonitoringState();
  state.live = {
    uptimeSeconds: 120,
    cpuPercent: 12.5,
    memory: { rssBytes: 50e6, heapUsedBytes: 25e6, systemTotalBytes: 8e9, systemUsedPercent: 45 },
    http: { requestsTotal: 10, errorsTotal: 0, avgLatencyMs: 2.3, errorRatePercent: 0 },
    integrations: { jenkins: true, github: false },
    blueGreen: { activeSlot: 'blue' },
  };
  state.historyCpu = [10, 12.5];
  state.historyMem = [44, 45];
  state.historyLat = [2.0, 2.3];
  state.historyErr = [0, 0];
  state.alerts = [{ id: 'a1', severity: 'warning', service_name: 'jenkins', title: 'Slow build', message: 'check logs', status: 'open', created_at: new Date().toISOString() }];
  state.logs = [{ service_name: 'devops-service', level: 'info', message: 'Synced 1 build', logged_at: new Date().toISOString() }];
  const runs = [{ id: 'r1', status: 'success' }];
  const deps = [{ id: 'd1', version: '1.0.1', environment: 'staging', status: 'success', duration_seconds: 12 }];
  const rels = [{ version: '1.0.1', status: 'success', released_at: new Date().toISOString() }];
  const rbs = [{ target_version: '1.0.0', environment: 'staging', status: 'done', reason: 'test', requested_at: new Date().toISOString(), completed_at: new Date().toISOString() }];

  for (const [id] of MONITORING_TABS) {
    state.tab = id;
    const html = renderMonitoringScreen({ state, runs, deps, rels, rbs, canManage: true });
    assert.doesNotMatch(html, /undefined|NaN|\[object/);
  }
  state.tab = 'alerts';
  const alertHtml = renderMonitoringScreen({ state, runs, deps, rels, rbs, canManage: true });
  assert.match(alertHtml, /data-ack="a1"/);
  assert.match(alertHtml, /data-resolve="a1"/);

  const emptyState = createMonitoringState();
  emptyState.liveError = 'Metrics offline';
  for (const [id] of MONITORING_TABS) {
    emptyState.tab = id;
    const html = renderMonitoringScreen({ state: emptyState, runs: [], deps: [], rels: [], rbs: [], canManage: false });
    assert.doesNotMatch(html, /undefined|NaN|\[object/);
  }
});
