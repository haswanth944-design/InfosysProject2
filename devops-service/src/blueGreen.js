// Blue-Green deployment workflow controller for NeuroForge Nexus (Milestone 4).
// Keeps the active slot running while deploying and validating the candidate on the idle slot,
// switches traffic only after health checks pass, and retains the previous slot for instant rollback.

import { waitForVersion } from '../../scripts/lib/deploy.js';

export const SLOTS = {
  blue: { name: 'blue', container: 'nexus-blue', port: 8083 },
  green: { name: 'green', container: 'nexus-green', port: 8084 },
};

export function createBlueGreenState(initialSlot = 'blue') {
  return {
    activeSlot: initialSlot === 'green' ? 'green' : 'blue',
    slots: {
      blue: { version: null, image: null, status: 'idle', healthy: false, updatedAt: null },
      green: { version: null, image: null, status: 'idle', healthy: false, updatedAt: null },
    },
    history: [],
  };
}

export const idleSlotOf = activeSlot => (activeSlot === 'blue' ? 'green' : 'blue');

export function renderNginxUpstream({ slot, port, host = '127.0.0.1' }) {
  return `# Managed by NeuroForge Nexus Blue-Green controller
upstream neuroforge_active {
  server ${host}:${port} max_fails=2 fail_timeout=5s;
}

server {
  listen 80;
  server_name _;

  add_header X-NeuroForge-Slot "${slot}" always;

  location / {
    proxy_pass http://neuroforge_active;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_connect_timeout 5s;
    proxy_read_timeout 30s;
  }
}
`;
}

export async function deployBlueGreen({
  state,
  version,
  image,
  run,
  fetchJson,
  switchTraffic,
  sleep = ms => new Promise(r => setTimeout(r, ms)),
  log = () => {},
}) {
  if (!version) throw new Error('deployBlueGreen requires version');
  const prevSlot = state.activeSlot;
  const targetSlot = idleSlotOf(prevSlot);
  const cfg = SLOTS[targetSlot];
  const tag = image || `neuroforge-nexus:${version}`;
  const t0 = Date.now();
  const startedAt = new Date(t0).toISOString();

  log(`Blue-Green: active=${prevSlot}, deploying ${version} to idle slot=${targetSlot} (port ${cfg.port})`);
  try {
    try { run('docker', ['rm', '-f', cfg.container]); } catch { /* absent */ }
    run('docker', ['run', '-d', '--name', cfg.container, '-p', `${cfg.port}:80`, '--restart', 'unless-stopped', tag]);

    const check = await waitForVersion({
      url: `http://localhost:${cfg.port}`,
      version,
      fetchJson,
      sleep,
    });
    if (!check.ok) {
      throw new Error(check.error);
    }

    if (switchTraffic) {
      await switchTraffic({
        slot: targetSlot,
        port: cfg.port,
        config: renderNginxUpstream({ slot: targetSlot, port: cfg.port }),
      });
    }

    const finishedAt = new Date().toISOString();
    const seconds = Math.round((Date.now() - t0) / 1000);
    state.slots[targetSlot] = { version, image: tag, status: 'active', healthy: true, updatedAt: finishedAt };
    if (state.slots[prevSlot].version) {
      state.slots[prevSlot].status = 'standby';
    }
    state.activeSlot = targetSlot;

    const record = {
      action: 'deploy',
      slot: targetSlot,
      previousSlot: prevSlot,
      version,
      previousVersion: state.slots[prevSlot].version,
      image: tag,
      status: 'success',
      startedAt,
      finishedAt,
      seconds,
    };
    state.history.unshift(record);
    state.history = state.history.slice(0, 50);
    log(`Blue-Green switched traffic to ${targetSlot} (${version}) in ${seconds}s; ${prevSlot} retained for rollback`);
    return record;
  } catch (err) {
    const finishedAt = new Date().toISOString();
    const seconds = Math.round((Date.now() - t0) / 1000);
    const error = String(err.message || err).slice(0, 300);
    state.slots[targetSlot] = {
      ...state.slots[targetSlot],
      version,
      image: tag,
      status: 'failed',
      healthy: false,
      updatedAt: finishedAt,
      error,
    };
    const record = {
      action: 'deploy',
      slot: targetSlot,
      previousSlot: prevSlot,
      version,
      previousVersion: state.slots[prevSlot].version,
      image: tag,
      status: 'failed',
      error,
      startedAt,
      finishedAt,
      seconds,
    };
    state.history.unshift(record);
    state.history = state.history.slice(0, 50);
    log(`Blue-Green FAILED on ${targetSlot} (${error}); traffic remains on ${prevSlot}`);
    return record;
  }
}

export async function rollbackBlueGreen({
  state,
  fetchJson,
  switchTraffic,
  sleep = ms => new Promise(r => setTimeout(r, ms)),
  log = () => {},
}) {
  const fromSlot = state.activeSlot;
  const toSlot = idleSlotOf(fromSlot);
  const target = state.slots[toSlot];
  const cfg = SLOTS[toSlot];
  const t0 = Date.now();
  const startedAt = new Date(t0).toISOString();

  if (!target || !target.version) {
    return { status: 'failed', error: `No standby version available in ${toSlot} slot to roll back to.` };
  }

  const check = await waitForVersion({
    url: `http://localhost:${cfg.port}`,
    version: target.version,
    fetchJson,
    sleep,
    attempts: 5,
    delayMs: 500,
  });
  if (!check.ok) {
    return { status: 'failed', error: `Standby slot ${toSlot} (${target.version}) failed health validation: ${check.error}` };
  }

  if (switchTraffic) {
    await switchTraffic({
      slot: toSlot,
      port: cfg.port,
      config: renderNginxUpstream({ slot: toSlot, port: cfg.port }),
    });
  }

  const finishedAt = new Date().toISOString();
  const seconds = Math.round((Date.now() - t0) / 1000);
  state.slots[fromSlot].status = 'rolled_back';
  state.slots[toSlot].status = 'active';
  state.slots[toSlot].healthy = true;
  state.slots[toSlot].updatedAt = finishedAt;
  state.activeSlot = toSlot;

  const record = {
    action: 'rollback',
    slot: toSlot,
    previousSlot: fromSlot,
    version: target.version,
    previousVersion: state.slots[fromSlot].version,
    status: 'success',
    startedAt,
    finishedAt,
    seconds,
  };
  state.history.unshift(record);
  state.history = state.history.slice(0, 50);
  log(`Blue-Green rollback complete: traffic back on ${toSlot} (${target.version})`);
  return record;
}
