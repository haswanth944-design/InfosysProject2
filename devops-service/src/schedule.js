// How often each integration is polled. GitHub's API allows only 60 requests per hour without a token,
// so without GITHUB_TOKEN we poll every 5 minutes instead of every minute.
export const githubIntervalSeconds = env => {
  const n = Number(env.GITHUB_POLL_SECONDS);
  if (Number.isFinite(n) && n > 0) return n;
  return env.GITHUB_TOKEN ? 60 : 300;
};
export const isDue = (lastMs, intervalSeconds, nowMs = Date.now()) => nowMs - lastMs >= intervalSeconds * 1000;

// Remembers, per pipeline, whether the last sync worked and when a new run was last picked up.
// Only changes when something real changes, so the app does not redraw on every poll.
export function createSyncStatus(now = () => new Date()) {
  const status = {};
  return {
    status,
    ok(id, result = {}) {
      const prev = status[id] || {};
      status[id] = { ok: true, note: result.note || null, lastSyncedAt: result.synced ? now().toISOString() : (prev.lastSyncedAt || null) };
    },
    failed(id, err) {
      const prev = status[id] || {};
      status[id] = { ok: false, error: String((err && err.message) || err).slice(0, 200), lastSyncedAt: prev.lastSyncedAt || null };
    },
  };
}
