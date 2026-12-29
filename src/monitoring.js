// NeuroForge Nexus - Milestone 4: Monitoring, Observability, Local/Global Success Status,
// and the Six Mandatory Monitoring Screens (Service Health, Resource Monitoring, Deployment
// Tracking, Alert Management, Log Analysis, Rollback Validation).
// Reuses existing glassmorphism CSS classes (.tile.glass, .stats, .stat, .chip2, .tbl, .fb, .pri, .sec).

import { DEVOPS_METRICS_URL } from './config.js';

export const MONITORING_TABS = [
  ['health', 'Service Health'],
  ['resources', 'Resource Monitoring'],
  ['deployments', 'Deployment Tracking'],
  ['alerts', 'Alert Management'],
  ['logs', 'Log Analysis'],
  ['rollback', 'Rollback Validation'],
];

export const OFFICIAL_TARGETS = {
  releasesPerMonth: 47,
  uptimePercent: 99.99,
  mttrMinutes: 12,
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = t => (t ? new Date(t).toLocaleString() : '-');
const fmtBytes = b => (b == null ? '-' : b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : (b / 1e6).toFixed(1) + ' MB');
const fmtDur = s => (s == null ? '-' : s < 60 ? Math.round(s) + 's' : Math.floor(s / 60) + 'm ' + String(Math.round(s % 60)).padStart(2, '0') + 's');
const chip = (label, tone = '') => `<span class="chip2 ${tone}">${esc(label)}</span>`;
const toneFor = st => ({ healthy: 'ok', up: 'ok', success: 'ok', done: 'ok', resolved: 'ok', degraded: 'warn', warning: 'warn', warn: 'warn', pending: 'warn', acknowledged: 'info', info: 'info', running: 'info', down: 'bad', critical: 'bad', error: 'bad', failed: 'bad', rolled_back: 'warn' }[st] || '');

/**
 * Computes success rate strictly from completed executions (excluding pending, queued, running, cancelled).
 */
export function calcSuccessStatus(runs = [], deps = [], scope = 'Global (all recorded runs)') {
  const completedRuns = runs.filter(r => r.status === 'success' || r.status === 'failed');
  const okRuns = completedRuns.filter(r => r.status === 'success').length;
  const badRuns = completedRuns.length - okRuns;
  const completedDeps = deps.filter(d => d.status === 'success' || d.status === 'failed' || d.status === 'rolled_back');
  const okDeps = completedDeps.filter(d => d.status === 'success').length;
  const badDeps = completedDeps.filter(d => d.status === 'failed').length;
  return {
    scope,
    buildsCompleted: completedRuns.length,
    buildsSucceeded: okRuns,
    buildsFailed: badRuns,
    pipelineSuccessRate: completedRuns.length ? Math.round((okRuns / completedRuns.length) * 1000) / 10 : null,
    deploysTotal: deps.length,
    deploysSucceeded: okDeps,
    deploysFailed: badDeps,
    deploySuccessRate: completedDeps.length ? Math.round((okDeps / completedDeps.length) * 1000) / 10 : null,
  };
}

/**
 * Calculates actual release/uptime/MTTR metrics separately from the official Milestone 4 targets.
 */
export function calcOfficialTargets(releases = [], healthChecks = [], rollbacks = [], now = new Date()) {
  const monthAgo = now.getTime() - 30 * 24 * 3600e3;
  const releases30d = releases.filter(r => r.released_at && Date.parse(r.released_at) >= monthAgo && r.status === 'success').length;
  const checks = healthChecks.filter(h => h.status === 'healthy' || h.status === 'down' || h.status === 'degraded');
  const healthyChecks = checks.filter(h => h.status === 'healthy').length;
  const uptimeActual = checks.length ? Math.round((healthyChecks / checks.length) * 10000) / 100 : null;
  const rbTimes = rollbacks
    .filter(r => r.status === 'done' && r.requested_at && r.completed_at)
    .map(r => (Date.parse(r.completed_at) - Date.parse(r.requested_at)) / 60000)
    .filter(m => Number.isFinite(m) && m >= 0);
  const mttrActual = rbTimes.length ? Math.round((rbTimes.reduce((a, b) => a + b, 0) / rbTimes.length) * 10) / 10 : null;
  return { releases30d, uptimeActual, mttrActual, targets: OFFICIAL_TARGETS };
}

export function sparkSvg(values = [], { color = '#8b5cf6', label = 'trend', unit = '', height = 110 } = {}) {
  const W = 560, H = height, P = 16;
  if (!values.length) return `<div class="mut" style="padding:18px 0">No data points collected yet for ${esc(label)}.</div>`;
  const max = Math.max(1, ...values.map(v => Number(v) || 0));
  const step = values.length > 1 ? (W - 2 * P) / (values.length - 1) : 0;
  const pts = values.map((v, i) => `${P + i * step},${H - P - ((Number(v) || 0) / max) * (H - 2 * P)}`).join(' ');
  const dots = values.map((v, i) => {
    const x = P + i * step;
    const y = H - P - ((Number(v) || 0) / max) * (H - 2 * P);
    return `<circle cx="${x}" cy="${y}" r="3" fill="${color}"><title>${esc(v)}${esc(unit)}</title></circle>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:${height}px" role="img" aria-label="${esc(label)}">
    <polyline fill="none" stroke="${color}" stroke-width="2.5" points="${pts}" stroke-linecap="round" stroke-linejoin="round"/>
    ${dots}
  </svg>`;
}

const statTile = (label, value, sub = '') =>
  `<div class="stat"><span class="mut">${esc(label)}</span><b>${value}</b>${sub ? `<span class="mut" style="font-size:11px">${esc(sub)}</span>` : ''}</div>`;

export function createMonitoringState() {
  return {
    tab: 'health',
    loading: false,
    live: null,
    liveError: null,
    healthChecks: [],
    alerts: [],
    logs: [],
    logLevel: '',
    logService: '',
    logQuery: '',
    blueGreen: null,
    historyCpu: [],
    historyMem: [],
    historyLat: [],
    historyErr: [],
  };
}

export async function loadMonitoringData({ sb, projectId, state, metricsUrl = DEVOPS_METRICS_URL }) {
  state.loading = true;
  try {
    // 1. Live devops-service Prometheus/observability API (if reachable from this browser)
    try {
      const r = await fetch(`${metricsUrl.replace(/\/+$/, '')}/api/status`, { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      state.live = await r.json();
      state.liveError = null;
      state.historyCpu.push(state.live.cpuPercent ?? 0);
      state.historyMem.push(state.live.memory?.systemUsedPercent ?? 0);
      state.historyLat.push(state.live.http?.avgLatencyMs ?? 0);
      state.historyErr.push(state.live.http?.errorRatePercent ?? 0);
      if (state.historyCpu.length > 20) state.historyCpu.shift();
      if (state.historyMem.length > 20) state.historyMem.shift();
      if (state.historyLat.length > 20) state.historyLat.shift();
      if (state.historyErr.length > 20) state.historyErr.shift();
      if (state.live.blueGreen) state.blueGreen = state.live.blueGreen;
    } catch (e) {
      state.live = null;
      state.liveError = `Metrics endpoint unreachable (${metricsUrl}/api/status). Start devops-service to view live Prometheus metrics.`;
    }

    // 2. Live logs API (optional)
    let apiLogs = [];
    if (state.live) {
      try {
        const lr = await fetch(`${metricsUrl.replace(/\/+$/, '')}/api/logs`, { cache: 'no-store' });
        if (lr.ok) apiLogs = ((await lr.json()).logs || []).map(x => ({ service_name: x.service || 'devops-service', level: x.level || 'info', message: x.message, logged_at: x.timestamp, metadata: x.meta || {} }));
      } catch { /* ignore */ }
    }

    // 3. Supabase Milestone 4 tables (gracefully handle if migration not yet applied)
    const [hc, al, lg, bg] = await Promise.all([
      sb.from('service_health_checks').select('*').order('checked_at', { ascending: false }).limit(50),
      sb.from('monitoring_alerts').select('*').order('created_at', { ascending: false }).limit(50),
      sb.from('monitoring_logs').select('*').order('logged_at', { ascending: false }).limit(100),
      projectId ? sb.from('blue_green_state').select('*').eq('project_id', projectId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    ]);
    state.healthChecks = hc.error ? [] : (hc.data || []);
    state.alerts = al.error ? [] : (al.data || []);
    const dbLogs = lg.error ? [] : (lg.data || []);
    state.logs = [...apiLogs, ...dbLogs].sort((a, b) => Date.parse(b.logged_at || 0) - Date.parse(a.logged_at || 0));
    if (!state.blueGreen && bg && !bg.error && bg.data) state.blueGreen = bg.data;
  } finally {
    state.loading = false;
  }
}

export function renderMonitoringScreen({ state, runs = [], deps = [], rels = [], rbs = [], canManage = false }) {
  const localStatus = calcSuccessStatus(runs, deps, 'Local project scope (all completed executions)');
  const globalTargets = calcOfficialTargets(rels, state.healthChecks, rbs);
  const live = state.live;

  const statusHeader = `
    <div class="tiles" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));margin-bottom:12px">
      <section class="tile glass" style="min-height:0">
        <h4>Local Success Status</h4>
        <div class="stats">
          ${statTile('Pipeline rate', localStatus.pipelineSuccessRate == null ? '-' : localStatus.pipelineSuccessRate + '%', `${localStatus.buildsSucceeded}/${localStatus.buildsCompleted} completed`)}
          ${statTile('devops-service', live ? chip('UP', 'ok') : chip('OFFLINE', 'warn'), live ? `uptime ${fmtDur(live.uptimeSeconds)}` : 'not reachable')}
          ${statTile('Deploy success', localStatus.deploySuccessRate == null ? '-' : localStatus.deploySuccessRate + '%', `${localStatus.deploysSucceeded}/${localStatus.deploysTotal} deployments`)}
        </div>
        <p class="mut" style="margin:6px 0 0;font-size:11px">Scope: ${esc(localStatus.scope)} · excludes pending/running</p>
      </section>
      <section class="tile glass" style="min-height:0">
        <h4>Global Targets vs Actual</h4>
        <div class="stats">
          ${statTile('Releases (30d)', `${globalTargets.releases30d}`, `target ${OFFICIAL_TARGETS.releasesPerMonth}/mo`)}
          ${statTile('Uptime', globalTargets.uptimeActual == null ? '-' : globalTargets.uptimeActual + '%', `target ${OFFICIAL_TARGETS.uptimePercent}%`)}
          ${statTile('MTTR', globalTargets.mttrActual == null ? '-' : globalTargets.mttrActual + 'm', `target ${OFFICIAL_TARGETS.mttrMinutes}m`)}
        </div>
        <p class="mut" style="margin:6px 0 0;font-size:11px">Official M4 targets shown separately from live measured records.</p>
      </section>
    </div>`;

  let body = '';
  if (state.tab === 'health') {
    const services = [
      { name: 'devops-service', status: live ? 'healthy' : 'unknown', detail: live ? `CPU ${live.cpuPercent}% · Uptime ${fmtDur(live.uptimeSeconds)}` : (state.liveError || 'Not reachable') },
      { name: 'Jenkins CI', status: live?.integrations?.jenkins ? 'healthy' : 'unknown', detail: live?.integrations?.jenkins ? 'JENKINS_TOKEN configured' : 'Token not configured / offline' },
      { name: 'GitHub Actions', status: live?.integrations?.github ? 'healthy' : 'unknown', detail: live?.integrations?.github ? 'GITHUB_TOKEN configured' : 'Unauthenticated / offline' },
      { name: 'Prometheus Exporter', status: live ? 'healthy' : 'unknown', detail: live ? `${DEVOPS_METRICS_URL}/metrics` : 'Unavailable' },
    ];
    body = `<section class="tile glass" style="min-height:0"><h4>1. Service Health</h4>
      <div style="overflow-x:auto"><table class="tbl" style="width:100%;text-align:left"><thead><tr><th>Service</th><th>Status</th><th>Details</th></tr></thead><tbody>
      ${services.map(s => `<tr><td><b>${esc(s.name)}</b></td><td>${chip(s.status, toneFor(s.status))}</td><td class="mut">${esc(s.detail)}</td></tr>`).join('')}
      </tbody></table></div>
      ${state.healthChecks.length ? `<h4 style="margin-top:14px">Recorded health checks</h4><div style="overflow-x:auto"><table class="tbl" style="width:100%;text-align:left"><thead><tr><th>Service</th><th>Status</th><th>Latency</th><th>Checked</th></tr></thead><tbody>${state.healthChecks.slice(0, 12).map(h => `<tr><td>${esc(h.service_name)}</td><td>${chip(h.status, toneFor(h.status))}</td><td>${h.latency_ms ?? '-'} ms</td><td class="mut">${fmtTime(h.checked_at)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="mut" style="margin-top:10px">No persisted health checks yet. Apply the Milestone 4 migration and start devops-service to record checks.</p>`}
    </section>`;
  } else if (state.tab === 'resources') {
    body = `<section class="tile glass" style="min-height:0"><h4>2. Resource Monitoring (Prometheus)</h4>
      ${live ? `<div class="stats">
        ${statTile('CPU Usage', `${live.cpuPercent}%`, 'devops-service process')}
        ${statTile('Memory (RSS)', fmtBytes(live.memory?.rssBytes), `Heap ${fmtBytes(live.memory?.heapUsedBytes)}`)}
        ${statTile('Host RAM Used', `${live.memory?.systemUsedPercent ?? '-'}%`, fmtBytes(live.memory?.systemTotalBytes))}
        ${statTile('Avg Latency', `${live.http?.avgLatencyMs ?? 0} ms`, `${live.http?.requestsTotal ?? 0} requests`)}
        ${statTile('Error Rate', `${live.http?.errorRatePercent ?? 0}%`, `${live.http?.errorsTotal ?? 0} errors`)}
      </div>
      <div class="tiles" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr));margin-top:12px">
        <div class="stat"><span class="mut">CPU trend (%)</span>${sparkSvg(state.historyCpu, { color: '#8b5cf6', label: 'CPU trend', unit: '%' })}</div>
        <div class="stat"><span class="mut">Host Memory trend (%)</span>${sparkSvg(state.historyMem, { color: '#06b6d4', label: 'Memory trend', unit: '%' })}</div>
        <div class="stat"><span class="mut">Latency trend (ms)</span>${sparkSvg(state.historyLat, { color: '#f59e0b', label: 'Latency trend', unit: 'ms' })}</div>
        <div class="stat"><span class="mut">Error rate trend (%)</span>${sparkSvg(state.historyErr, { color: '#ef4444', label: 'Error rate trend', unit: '%' })}</div>
      </div>` : `<div class="empty">${esc(state.liveError || 'No live resource metrics available yet.')}<br><span class="mut">Prometheus scrape endpoint: <code>${esc(DEVOPS_METRICS_URL)}/metrics</code></span></div>`}
    </section>`;
  } else if (state.tab === 'deployments') {
    const envs = ['development', 'staging', 'production'];
    const bg = state.blueGreen;
    const activeSlot = bg?.activeSlot || bg?.active_slot || 'blue';
    body = `<section class="tile glass" style="min-height:0"><h4>3. Deployment Tracking &amp; Blue-Green Slots</h4>
      <div class="stats">
        ${envs.map(e => {
          const list = deps.filter(d => (d.environment || '').toLowerCase() === e);
          const latest = list[0];
          return statTile(e.toUpperCase(), latest ? esc(latest.version) : '-', latest ? `${latest.status} · ${list.length} total` : 'no deployments');
        }).join('')}
        ${statTile('Active Slot', chip(activeSlot.toUpperCase(), activeSlot === 'blue' ? 'info' : 'ok'), `standby: ${activeSlot === 'blue' ? 'green' : 'blue'}`)}
      </div>
      ${deps.length ? `<div style="overflow-x:auto;margin-top:12px"><table class="tbl" style="width:100%;text-align:left"><thead><tr><th>Version</th><th>Environment</th><th>Status</th><th>Deployed by</th><th>Time</th><th>Started</th></tr></thead><tbody>${deps.slice(0, 20).map(d => `<tr><td><b>${esc(d.version)}</b></td><td>${esc(d.environment)}</td><td>${chip(d.status, toneFor(d.status))}</td><td>${esc(d.deployed_by || '-')}</td><td>${fmtDur(d.duration_seconds)}</td><td class="mut">${fmtTime(d.started_at || d.created_at)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut" style="margin-top:12px">No deployments recorded yet.</p>'}
    </section>`;
  } else if (state.tab === 'alerts') {
    const openCount = state.alerts.filter(a => a.status === 'open').length;
    body = `<section class="tile glass" style="min-height:0"><h4>4. Alert Management ${chip(`${openCount} open`, openCount ? 'bad' : 'ok')}</h4>
      ${state.alerts.length ? `<div style="overflow-x:auto"><table class="tbl" style="width:100%;text-align:left"><thead><tr><th>Severity</th><th>Service</th><th>Title</th><th>Status</th><th>Created</th>${canManage ? '<th>Action</th>' : ''}</tr></thead><tbody>
      ${state.alerts.map(a => `<tr><td>${chip(a.severity, toneFor(a.severity))}</td><td>${esc(a.service_name)}</td><td><b>${esc(a.title)}</b><div class="mut" style="font-size:12px">${esc(a.message || '')}</div></td><td>${chip(a.status, toneFor(a.status))}</td><td class="mut">${fmtTime(a.created_at)}</td>${canManage ? `<td style="display:flex;gap:6px">${a.status === 'open' ? `<button class="sec" data-ack="${esc(a.id)}">Acknowledge</button>` : ''}${a.status !== 'resolved' ? `<button class="sec" data-resolve="${esc(a.id)}">Resolve</button>` : '-'}</td>` : ''}</tr>`).join('')}
      </tbody></table></div>` : `<div class="empty">No alerts triggered. Configured Prometheus alert rules are defined in <code>monitoring/prometheus/alerts.yml</code>.</div>`}
    </section>`;
  } else if (state.tab === 'logs') {
    const q = (state.logQuery || '').toLowerCase();
    const filtered = state.logs.filter(l =>
      (!state.logLevel || l.level === state.logLevel) &&
      (!state.logService || l.service_name === state.logService) &&
      (!q || String(l.message || '').toLowerCase().includes(q)));
    const services = [...new Set(state.logs.map(l => l.service_name))];
    body = `<section class="tile glass" style="min-height:0"><h4>5. Log Analysis (ELK &amp; Service Logs)</h4>
      <div class="fb" style="margin-bottom:10px">
        <input id="mlog-q" type="text" placeholder="Search logs..." value="${esc(state.logQuery)}" style="min-width:180px">
        <select id="mlog-lvl" class="sel"><option value="">All severities</option>${['debug', 'info', 'warn', 'error'].map(l => `<option value="${l}" ${state.logLevel === l ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select id="mlog-svc" class="sel"><option value="">All services</option>${services.map(s => `<option value="${esc(s)}" ${state.logService === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
      </div>
      ${filtered.length ? `<div style="overflow-x:auto"><table class="tbl" style="width:100%;text-align:left"><thead><tr><th>Timestamp</th><th>Level</th><th>Service</th><th>Message</th></tr></thead><tbody>${filtered.slice(0, 80).map(l => `<tr><td class="mut" style="white-space:nowrap">${fmtTime(l.logged_at)}</td><td>${chip(l.level, toneFor(l.level))}</td><td>${esc(l.service_name)}</td><td><code>${esc(l.message)}</code></td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">No logs match the current filters. Start devops-service or the ELK stack (<code>docker-compose.monitoring.yml</code>) to collect centralized logs.</div>`}
    </section>`;
  } else if (state.tab === 'rollback') {
    const doneCount = rbs.filter(r => r.status === 'done').length;
    const failCount = rbs.filter(r => r.status === 'failed').length;
    body = `<section class="tile glass" style="min-height:0"><h4>6. Rollback Validation</h4>
      <div class="stats">
        ${statTile('Total rollbacks', rbs.length)}
        ${statTile('Completed', doneCount, 'validated healthy')}
        ${statTile('Failed', failCount)}
        ${statTile('MTTR (actual)', globalTargets.mttrActual == null ? '-' : globalTargets.mttrActual + ' min', `target ${OFFICIAL_TARGETS.mttrMinutes} min`)}
      </div>
      ${rbs.length ? `<div style="overflow-x:auto;margin-top:12px"><table class="tbl" style="width:100%;text-align:left"><thead><tr><th>Target Version</th><th>Environment</th><th>Status</th><th>Reason</th><th>Requested</th><th>Completed</th></tr></thead><tbody>${rbs.map(r => `<tr><td><b>${esc(r.target_version)}</b></td><td>${esc(r.environment)}</td><td>${chip(r.status, toneFor(r.status))}</td><td>${esc(r.reason || '-')}</td><td class="mut">${fmtTime(r.requested_at)}</td><td class="mut">${fmtTime(r.completed_at)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut" style="margin-top:12px">No rollback events recorded yet. Use CI/CD → Releases → Roll back to this to execute a validated rollback.</p>'}
    </section>`;
  }

  const nav = `<div class="fb" id="mnav" style="margin-bottom:10px">${MONITORING_TABS.map(([id, label]) => `<button class="${state.tab === id ? 'pri' : 'sec'}" data-mt="${id}">${esc(label)}</button>`).join('')}</div>`;
  return `<div id="mon-root" style="display:grid;gap:12px">${nav}${statusHeader}${body}</div>`;
}
