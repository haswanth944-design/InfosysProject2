// Real Prometheus metrics exporter and lightweight observability HTTP server for devops-service.
// Exposes:
//   GET /metrics     -> Prometheus text exposition format (real process + CI/CD metrics)
//   GET /healthz     -> Service health JSON
//   GET /api/status  -> Live resource, Blue-Green, and pipeline health snapshot
//   GET /api/logs    -> Recent structured logs (filterable by level and service)
import http from 'node:http';
import os from 'node:os';

export function createMetricsRegistry({ service = 'devops-service', maxLogs = 250 } = {}) {
  const startedAt = Date.now();
  let lastCpu = process.cpuUsage();
  let lastCpuAt = process.hrtime.bigint();
  let cpuPercent = 0;

  const counters = {
    requestsTotal: 0,
    errorsTotal: 0,
    syncRunsTotal: 0,
    syncErrorsTotal: 0,
    triggersDoneTotal: 0,
    triggersFailedTotal: 0,
    deploysDoneTotal: 0,
    deploysFailedTotal: 0,
    rollbacksDoneTotal: 0,
  };

  let latencySumMs = 0;
  let latencyCount = 0;
  const gauges = {
    jenkinsConfigured: 0,
    githubConfigured: 0,
    pipelinesActive: 0,
    activeSlot: 'blue',
  };
  const logs = [];

  function sampleCpu() {
    const now = process.hrtime.bigint();
    const diff = process.cpuUsage(lastCpu);
    const elapsedUs = Number(now - lastCpuAt) / 1000;
    if (elapsedUs > 0) {
      const usedUs = diff.user + diff.system;
      cpuPercent = Math.min(100, Math.round((usedUs / elapsedUs) * 1000) / 10);
    }
    lastCpu = process.cpuUsage();
    lastCpuAt = now;
    return cpuPercent;
  }

  function recordLog({ level = 'info', service: svc = service, message, meta = {} }) {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      service: svc,
      message: String(message || ''),
      meta,
    };
    logs.unshift(entry);
    if (logs.length > maxLogs) logs.length = maxLogs;
    return entry;
  }

  function recordRequest(durationMs, statusCode) {
    counters.requestsTotal++;
    latencySumMs += Math.max(0, durationMs);
    latencyCount++;
    if (statusCode >= 400) counters.errorsTotal++;
  }

  function snapshot() {
    const mem = process.memoryUsage();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const uptimeSeconds = Math.round((Date.now() - startedAt) / 1000);
    const avgLatencyMs = latencyCount ? Math.round((latencySumMs / latencyCount) * 100) / 100 : 0;
    const errorRate = counters.requestsTotal ? Math.round((counters.errorsTotal / counters.requestsTotal) * 10000) / 100 : 0;
    return {
      service,
      status: 'up',
      uptimeSeconds,
      cpuPercent: sampleCpu(),
      memory: {
        rssBytes: mem.rss,
        heapUsedBytes: mem.heapUsed,
        heapTotalBytes: mem.heapTotal,
        systemTotalBytes: totalMem,
        systemFreeBytes: freeMem,
        systemUsedPercent: totalMem ? Math.round(((totalMem - freeMem) / totalMem) * 1000) / 10 : 0,
      },
      http: {
        requestsTotal: counters.requestsTotal,
        errorsTotal: counters.errorsTotal,
        avgLatencyMs,
        errorRatePercent: errorRate,
      },
      counters: { ...counters },
      gauges: { ...gauges },
      timestamp: new Date().toISOString(),
    };
  }

  function toPrometheus() {
    const s = snapshot();
    const lines = [
      '# HELP neuroforge_up Whether the NeuroForge devops-service is up (1 = up).',
      '# TYPE neuroforge_up gauge',
      `neuroforge_up{service="${service}"} 1`,
      '# HELP neuroforge_uptime_seconds Process uptime in seconds.',
      '# TYPE neuroforge_uptime_seconds gauge',
      `neuroforge_uptime_seconds{service="${service}"} ${s.uptimeSeconds}`,
      '# HELP neuroforge_cpu_percent Process CPU utilization percentage.',
      '# TYPE neuroforge_cpu_percent gauge',
      `neuroforge_cpu_percent{service="${service}"} ${s.cpuPercent}`,
      '# HELP neuroforge_memory_rss_bytes Process resident set size in bytes.',
      '# TYPE neuroforge_memory_rss_bytes gauge',
      `neuroforge_memory_rss_bytes{service="${service}"} ${s.memory.rssBytes}`,
      '# HELP neuroforge_memory_heap_used_bytes Node.js heap used in bytes.',
      '# TYPE neuroforge_memory_heap_used_bytes gauge',
      `neuroforge_memory_heap_used_bytes{service="${service}"} ${s.memory.heapUsedBytes}`,
      '# HELP neuroforge_system_memory_used_percent Host memory utilization percentage.',
      '# TYPE neuroforge_system_memory_used_percent gauge',
      `neuroforge_system_memory_used_percent ${s.memory.systemUsedPercent}`,
      '# HELP neuroforge_http_requests_total Total HTTP requests served by devops-service.',
      '# TYPE neuroforge_http_requests_total counter',
      `neuroforge_http_requests_total{service="${service}"} ${s.http.requestsTotal}`,
      '# HELP neuroforge_http_errors_total Total HTTP error responses.',
      '# TYPE neuroforge_http_errors_total counter',
      `neuroforge_http_errors_total{service="${service}"} ${s.http.errorsTotal}`,
      '# HELP neuroforge_http_request_duration_ms_avg Average request latency in milliseconds.',
      '# TYPE neuroforge_http_request_duration_ms_avg gauge',
      `neuroforge_http_request_duration_ms_avg{service="${service}"} ${s.http.avgLatencyMs}`,
      '# HELP neuroforge_cicd_sync_runs_total Total CI/CD sync cycles executed.',
      '# TYPE neuroforge_cicd_sync_runs_total counter',
      `neuroforge_cicd_sync_runs_total ${s.counters.syncRunsTotal}`,
      '# HELP neuroforge_cicd_sync_errors_total Total CI/CD sync errors.',
      '# TYPE neuroforge_cicd_sync_errors_total counter',
      `neuroforge_cicd_sync_errors_total ${s.counters.syncErrorsTotal}`,
      '# HELP neuroforge_cicd_triggers_total Total Run button triggers processed.',
      '# TYPE neuroforge_cicd_triggers_total counter',
      `neuroforge_cicd_triggers_total{result="done"} ${s.counters.triggersDoneTotal}`,
      `neuroforge_cicd_triggers_total{result="failed"} ${s.counters.triggersFailedTotal}`,
      '# HELP neuroforge_deployments_total Total deployments processed.',
      '# TYPE neuroforge_deployments_total counter',
      `neuroforge_deployments_total{result="done"} ${s.counters.deploysDoneTotal}`,
      `neuroforge_deployments_total{result="failed"} ${s.counters.deploysFailedTotal}`,
      '# HELP neuroforge_rollbacks_total Total rollbacks completed.',
      '# TYPE neuroforge_rollbacks_total counter',
      `neuroforge_rollbacks_total ${s.counters.rollbacksDoneTotal}`,
      '# HELP neuroforge_integration_configured Whether an integration token is configured (1 = yes).',
      '# TYPE neuroforge_integration_configured gauge',
      `neuroforge_integration_configured{provider="jenkins"} ${s.gauges.jenkinsConfigured}`,
      `neuroforge_integration_configured{provider="github"} ${s.gauges.githubConfigured}`,
      '# HELP neuroforge_active_slot Active Blue-Green slot (1 = active).',
      '# TYPE neuroforge_active_slot gauge',
      `neuroforge_active_slot{slot="blue"} ${s.gauges.activeSlot === 'blue' ? 1 : 0}`,
      `neuroforge_active_slot{slot="green"} ${s.gauges.activeSlot === 'green' ? 1 : 0}`,
      '',
    ];
    return lines.join('\n');
  }

  return { counters, gauges, logs, recordLog, recordRequest, snapshot, toPrometheus };
}

export function startMetricsServer({ registry, port = 9100, getExtraStatus = () => ({}) }) {
  const server = http.createServer((req, res) => {
    const t0 = Date.now();
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    const url = new URL(req.url || '/', `http://localhost:${port}`);
    let status = 200;
    if (url.pathname === '/metrics') {
      res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(registry.toPrometheus());
    } else if (url.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ status: 'ok', service: 'devops-service', uptimeSeconds: registry.snapshot().uptimeSeconds }));
    } else if (url.pathname === '/api/status') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ...registry.snapshot(), ...getExtraStatus() }));
    } else if (url.pathname === '/api/logs') {
      const level = url.searchParams.get('level');
      const service = url.searchParams.get('service');
      const q = (url.searchParams.get('q') || '').toLowerCase();
      const filtered = registry.logs.filter(l =>
        (!level || l.level === level) &&
        (!service || l.service === service) &&
        (!q || l.message.toLowerCase().includes(q)));
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ count: filtered.length, logs: filtered.slice(0, 100) }));
    } else {
      status = 404;
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    }
    registry.recordRequest(Date.now() - t0, status);
  });
  server.listen(port);
  return server;
}
