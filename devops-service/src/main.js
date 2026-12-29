// Polls Jenkins and GitHub Actions for pipeline runs, writes them into the CI/CD tables, and carries out
// rollback requests the app records. The browser never talks to Jenkins, GitHub, Docker or the service key.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRestStore, loadEnv } from '../../scripts/lib/rest-store.js';
import { createHttp } from './http.js';
import { syncJenkins } from './jenkins.js';
import { syncGithub } from './github.js';
import { processRollback } from './rollback.js';
import { processRunTrigger } from './runTriggers.js';
import { processDeployApproval } from './deployApproval.js';
import { deployStaging } from '../../scripts/lib/deploy.js';
import { githubIntervalSeconds, isDue, createSyncStatus } from './schedule.js';
import { createMetricsRegistry, startMetricsServer } from './metrics.js';
import { createBlueGreenState, deployBlueGreen, rollbackBlueGreen, idleSlotOf } from './blueGreen.js';

const here = p => fileURLToPath(new URL(p, import.meta.url));
let env = loadEnv(here('../.env'));
env = loadEnv(here('../../kafka-service/.env'), env); // SUPABASE_* can be shared with the Kafka service
const need = k => { if (!env[k]) { console.error(`Missing ${k}. Copy devops-service/.env.example to devops-service/.env and fill it in.`); process.exit(1); } return env[k]; };
const store = createRestStore({ url: need('SUPABASE_URL'), key: need('SUPABASE_SERVICE_ROLE_KEY') });

const jenkinsUrl = env.JENKINS_URL || 'http://localhost:8082';
const jenkinsHttp = env.JENKINS_TOKEN ? createHttp({ headers: { Authorization: 'Basic ' + Buffer.from(`${env.JENKINS_USER || 'admin'}:${env.JENKINS_TOKEN}`).toString('base64') } }) : null;
const githubHttp = createHttp({ headers: env.GITHUB_TOKEN ? { Authorization: `Bearer ${env.GITHUB_TOKEN}` } : {} });
const pollSec = Number(env.POLL_SECONDS || 10), githubPollSec = githubIntervalSeconds(env);
const sync = createSyncStatus();
const metrics = createMetricsRegistry({ service: 'devops-service' });
const blueGreen = createBlueGreenState(env.INITIAL_SLOT || 'blue');
metrics.gauges.jenkinsConfigured = jenkinsHttp ? 1 : 0;
metrics.gauges.githubConfigured = env.GITHUB_TOKEN ? 1 : 0;
metrics.gauges.activeSlot = blueGreen.activeSlot;
let lastGithub = 0, githubBoostUntil = 0;

const log = (m, level = 'info') => {
  console.log(`${new Date().toISOString().slice(11, 19)} ${m}`);
  metrics.recordLog({ level, message: m });
  if (level === 'error' || level === 'warn') {
    store.recordMonitoringLog({ service_name: 'devops-service', level, message: m }).catch(() => {});
  }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const stagingUrl = (env.STAGING_URL || 'http://localhost:8081').replace(/\/+$/, '');
const useBlueGreenContainers = String(env.BLUE_GREEN_MODE || '').toLowerCase() === 'true';

async function syncBlueGreenSlot({ projectId, version, image, isRollback = false }) {
  if (!projectId || !version) return;
  const prevSlot = blueGreen.activeSlot;
  const nextSlot = idleSlotOf(prevSlot);
  const now = new Date().toISOString();
  blueGreen.slots[nextSlot] = { version, image: image || `neuroforge-nexus:${version}`, status: 'active', healthy: true, updatedAt: now };
  if (blueGreen.slots[prevSlot]?.version) {
    blueGreen.slots[prevSlot].status = isRollback ? 'rolled_back' : 'standby';
  }
  blueGreen.activeSlot = nextSlot;
  metrics.gauges.activeSlot = nextSlot;
  await store.upsertBlueGreenState({
    project_id: projectId,
    environment: 'staging',
    active_slot: nextSlot,
    blue_version: blueGreen.slots.blue.version,
    green_version: blueGreen.slots.green.version,
    blue_healthy: !!blueGreen.slots.blue.healthy,
    green_healthy: !!blueGreen.slots.green.healthy,
    switched_at: now,
  }).catch(() => {});
}

let lastHealthCheckAt = 0;
const lastAlertAt = {};
async function emitAlert(key, row) {
  if (Date.now() - (lastAlertAt[key] || 0) < 300000) return;
  lastAlertAt[key] = Date.now();
  await store.createAlert(row).catch(() => {});
}

async function probeService(name, url) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    const latency = Date.now() - t0;
    const status = r.ok ? 'healthy' : 'degraded';
    await store.recordHealthCheck({ service_name: name, status, latency_ms: latency }).catch(() => {});
    return status;
  } catch {
    await store.recordHealthCheck({ service_name: name, status: 'down', latency_ms: null }).catch(() => {});
    return 'down';
  }
}

async function recordHealthAndAlerts() {
  if (Date.now() - lastHealthCheckAt < 30000) return;
  lastHealthCheckAt = Date.now();
  const snap = metrics.snapshot();
  await store.recordHealthCheck({
    service_name: 'devops-service',
    status: 'healthy',
    latency_ms: snap.http.avgLatencyMs,
    details: { cpuPercent: snap.cpuPercent, systemMemoryPercent: snap.memory.systemUsedPercent, activeSlot: blueGreen.activeSlot },
  }).catch(() => {});
  if (snap.cpuPercent > 80) {
    await emitAlert('high-cpu', { severity: 'warning', service_name: 'devops-service', title: 'High CPU utilization', message: `CPU usage at ${snap.cpuPercent}% (> 80%)` });
  }
  if (snap.memory.systemUsedPercent > 85) {
    await emitAlert('high-mem', { severity: 'warning', service_name: 'devops-service', title: 'High host memory usage', message: `Memory usage at ${snap.memory.systemUsedPercent}% (> 85%)` });
  }
  const stg = await probeService('staging', `${stagingUrl}/healthz`);
  if (stg === 'down' && (blueGreen.slots.blue.version || blueGreen.slots.green.version)) {
    await emitAlert('staging-down', { severity: 'critical', service_name: 'staging', title: 'Staging container unreachable', message: `No response from ${stagingUrl}/healthz` });
  }
  if (jenkinsHttp) {
    const jk = await probeService('jenkins', `${jenkinsUrl.replace(/\/+$/, '')}/login`);
    if (jk === 'down') {
      await emitAlert('jenkins-down', { severity: 'warning', service_name: 'jenkins', title: 'Jenkins CI unreachable', message: `No response from ${jenkinsUrl}` });
    }
  }
}

const metricsPort = Number(env.METRICS_PORT || 9100);
const metricsServer = startMetricsServer({
  registry: metrics,
  port: metricsPort,
  getExtraStatus: () => ({
    integrations: { jenkins: !!jenkinsHttp, github: !!env.GITHUB_TOKEN },
    pipelines: sync.status,
    blueGreen,
  }),
});

async function syncAll() {
  metrics.counters.syncRunsTotal++;
  const pipelines = [...await store.listPipelines('jenkins'), ...await store.listPipelines('github_actions')];
  metrics.gauges.pipelinesActive = pipelines.length;
  const githubDue = isDue(lastGithub, Date.now() < githubBoostUntil ? pollSec : githubPollSec);
  if (githubDue) lastGithub = Date.now();
  for (const p of pipelines) {
    try {
      if (p.provider === 'jenkins') {
        if (!jenkinsHttp) { sync.ok(p.id, { note: 'Jenkins is not configured (no JENKINS_TOKEN)' }); continue; }
        const r = await syncJenkins({ store, pipeline: p, http: jenkinsHttp, jenkinsUrl });
        if (r.synced) log(`jenkins "${p.name}": synced ${r.synced} build(s)`);
        sync.ok(p.id, r);
      } else if (githubDue) {
        const r = await syncGithub({ store, pipeline: p, http: githubHttp, token: env.GITHUB_TOKEN });
        if (r.synced) log(`github "${p.name}": synced ${r.synced} run(s)`);
        sync.ok(p.id, r);
      }
    } catch (e) { metrics.counters.syncErrorsTotal++; log(`sync failed for "${p.name}": ${e.message}`, 'error'); sync.failed(p.id, e); }
  }
}
const dockerRun = (cmd, a, extra = {}) => execFileSync(cmd, a, { encoding: 'utf8', env: { ...process.env, ...extra } });
const fetchJson = async url => { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
const deploy = ({ version, image }) => useBlueGreenContainers
  ? deployBlueGreen({ state: blueGreen, version, image, run: dockerRun, fetchJson, sleep, log })
  : deployStaging({ version, image, run: dockerRun, fetchJson, sleep, log });

async function rollbackOnce() {
  try {
    const rbDeploy = useBlueGreenContainers
      ? () => rollbackBlueGreen({ state: blueGreen, fetchJson, sleep, log })
      : deploy;
    const r = await processRollback({ store, deploy: rbDeploy, log });
    if (r && r.done) {
      metrics.counters.rollbacksDoneTotal++;
      if (!useBlueGreenContainers && r.project_id) {
        await syncBlueGreenSlot({ projectId: r.project_id, version: r.target_version, isRollback: true });
      }
    } else if (r && r.failed) {
      await emitAlert('rollback-fail', { severity: 'critical', service_name: 'devops-service', title: 'Rollback failed', message: 'A rollback request failed during execution.' });
    }
  } catch (e) { log(`rollback check failed: ${e.message}`, 'error'); }
}
async function runTriggerOnce() {
  try {
    const r = await processRunTrigger({ store, jenkinsHttp, jenkinsUrl, githubHttp, githubToken: env.GITHUB_TOKEN, log });
    if (r && r.done) {
      metrics.counters.triggersDoneTotal++;
      if (r.provider === 'github_actions') githubBoostUntil = Date.now() + 180000; // look for the new run every 10 s for the next 3 minutes
      if (r.provider === 'jenkins') setTimeout(() => slowTick(), 3000);
    } else if (r && r.failed) {
      metrics.counters.triggersFailedTotal++;
    }
  } catch (e) { metrics.counters.triggersFailedTotal++; log(`run-trigger check failed: ${e.message}`, 'error'); }
}
async function deployApprovalOnce() {
  try {
    const r = await processDeployApproval({ store, deploy, log });
    if (r && r.done) {
      metrics.counters.deploysDoneTotal++;
      if (!useBlueGreenContainers && r.project_id && r.version) {
        await syncBlueGreenSlot({ projectId: r.project_id, version: r.version, image: r.image });
      }
    } else if (r && r.failed) {
      metrics.counters.deploysFailedTotal++;
      await emitAlert('deploy-fail', { severity: 'critical', service_name: 'staging', title: 'Deployment failed', message: 'A deployment failed health validation.' });
    }
  } catch (e) { metrics.counters.deploysFailedTotal++; log(`deploy-approval check failed: ${e.message}`, 'error'); }
}

log(`devops-service starting. Jenkins ${jenkinsHttp ? jenkinsUrl : '(no JENKINS_TOKEN set - skipped)'}, metrics http://localhost:${metricsPort}/metrics, polling every ${pollSec}s; GitHub every ${githubPollSec}s${env.GITHUB_TOKEN ? '' : ' (no GITHUB_TOKEN: GitHub allows 60 requests/hour)'}`);
const fastSec = Number(env.ACTION_POLL_SECONDS || 2);
let slowBusy = false, fastBusy = false, lastBeat = 0;
async function slowTick() {            // reading Jenkins / GitHub: every POLL_SECONDS
  if (slowBusy) return; slowBusy = true;
  try { await syncAll(); await recordHealthAndAlerts(); } catch (e) { log(`sync failed: ${e.message}`, 'error'); } finally { slowBusy = false; }
}
async function fastTick() {            // doing what people clicked (Run, Deploy, Rollback): every ACTION_POLL_SECONDS
  if (fastBusy) return; fastBusy = true;
  try {
    await runTriggerOnce(); await deployApprovalOnce(); await rollbackOnce();
    if (Date.now() - lastBeat >= pollSec * 1000) { lastBeat = Date.now(); await store.heartbeat('devops-service', { jenkins: !!jenkinsHttp, github: !!env.GITHUB_TOKEN, metricsPort, activeSlot: blueGreen.activeSlot, pipelines: sync.status }).catch(() => {}); }
  } finally { fastBusy = false; }
}
const slowTimer = setInterval(slowTick, pollSec * 1000), fastTimer = setInterval(fastTick, fastSec * 1000);
slowTick(); fastTick();
const shutdown = () => { clearInterval(slowTimer); clearInterval(fastTimer); metricsServer.close(() => process.exit(0)); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
