import test from 'node:test';
import assert from 'node:assert/strict';
import { githubIntervalSeconds, isDue, createSyncStatus } from '../src/schedule.js';

test('GitHub is polled every 5 minutes without a token and every minute with one, unless overridden', () => {
  assert.equal(githubIntervalSeconds({}), 300);
  assert.equal(githubIntervalSeconds({ GITHUB_TOKEN: 'x' }), 60);
  assert.equal(githubIntervalSeconds({ GITHUB_POLL_SECONDS: '120' }), 120);
  assert.equal(githubIntervalSeconds({ GITHUB_POLL_SECONDS: 'abc', GITHUB_TOKEN: 'x' }), 60);
});
test('3 GitHub pipelines polled at the default tokenless interval stay under 60 requests per hour', () => {
  const perHour = 3 * (3600 / githubIntervalSeconds({}));
  assert.ok(perHour < 60, `${perHour} requests per hour`);
});
test('isDue is true on the first run and only after the interval has passed', () => {
  const now = 1_700_000_000_000;
  assert.equal(isDue(0, 300, now), true);                        // never polled yet
  assert.equal(isDue(now, 300, now + 299_000), false);           // 299 s later: not yet
  assert.equal(isDue(now, 300, now + 300_000), true);            // 300 s later: due
});
test('sync status only moves lastSyncedAt when new runs were actually picked up', () => {
  let t = 0; const s = createSyncStatus(() => new Date(1_700_000_000_000 + (t += 1000)));
  s.ok('p1', { synced: 0 });
  assert.equal(s.status.p1.lastSyncedAt, null);
  s.ok('p1', { synced: 2 });
  const first = s.status.p1.lastSyncedAt; assert.ok(first);
  s.ok('p1', { synced: 0 });
  assert.equal(s.status.p1.lastSyncedAt, first); // unchanged -> no needless redraw in the app
});
test('a failed sync records a short error and keeps the last successful time', () => {
  const s = createSyncStatus(() => new Date(1_700_000_000_000));
  s.ok('p1', { synced: 1 });
  s.failed('p1', new Error('HTTP 404 for https://api.github.com/x'));
  assert.equal(s.status.p1.ok, false); assert.match(s.status.p1.error, /HTTP 404/); assert.ok(s.status.p1.lastSyncedAt);
});
