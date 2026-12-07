import test from 'node:test';
import assert from 'node:assert/strict';
import { deployStaging } from '../scripts/lib/deploy.js';

// A fake Docker: records every command and lets each test decide what is running and what the site serves.
function fake({ running = null, missingImage = false, servesVersion = null, composeFails = false } = {}) {
  const calls = []; let current = running;
  const run = (cmd, args, env = {}) => {
    calls.push([cmd, ...args, env.NEXUS_IMAGE ? `NEXUS_IMAGE=${env.NEXUS_IMAGE}` : ''].filter(Boolean).join(' '));
    if (args[0] === 'image') { if (missingImage) throw new Error('no such image'); return ''; }
    if (args[0] === 'inspect') { if (!current) throw new Error('no such container'); return current + '\n'; }
    if (args[0] === 'compose') { if (composeFails) throw new Error('compose error'); current = env.NEXUS_IMAGE; return ''; }
    return '';
  };
  const fetchJson = async () => { if (!servesVersion) throw new Error('down'); return { version: servesVersion(current) }; };
  return { run, fetchJson, calls, sleep: async () => {} };
}
const imgVersion = img => (img || '').split(':')[1];

test('successful deploy verifies the served version and reports the previous image', async () => {
  const f = fake({ running: 'neuroforge-nexus:1.0.1', servesVersion: imgVersion });
  const r = await deployStaging({ version: '1.0.2', ...f, tries: 3 });
  assert.equal(r.status, 'success'); assert.equal(r.previous, 'neuroforge-nexus:1.0.1'); assert.equal(r.image, 'neuroforge-nexus:1.0.2');
  assert.ok(f.calls.some(c => c.includes('compose -f docker-compose.staging.yml up -d NEXUS_IMAGE=neuroforge-nexus:1.0.2')));
});
test('a missing image fails before touching the running container', async () => {
  const f = fake({ running: 'neuroforge-nexus:1.0.1', missingImage: true });
  const r = await deployStaging({ version: '1.0.2', ...f });
  assert.equal(r.status, 'failed'); assert.match(r.error, /not found locally/);
  assert.ok(!f.calls.some(c => c.includes('compose')));
});
test('an unhealthy new version is replaced by the previous one automatically', async () => {
  const f = fake({ running: 'neuroforge-nexus:1.0.1', servesVersion: img => (img.endsWith('1.0.2') ? null : '1.0.1') });
  f.fetchJson = async () => { throw new Error('not healthy'); };
  const r = await deployStaging({ version: '1.0.2', ...f, tries: 2 });
  assert.equal(r.status, 'failed'); assert.equal(r.restoredTo, 'neuroforge-nexus:1.0.1');
  assert.ok(f.calls.at(-1).includes('NEXUS_IMAGE=neuroforge-nexus:1.0.1'));
});
test('a version mismatch counts as a failed deploy', async () => {
  const f = fake({ running: 'neuroforge-nexus:1.0.1', servesVersion: () => '9.9.9' });
  const r = await deployStaging({ version: '1.0.2', ...f, tries: 2 });
  assert.equal(r.status, 'failed');
});
test('rollback is a deploy of an older tag', async () => {
  const f = fake({ running: 'neuroforge-nexus:1.0.3', servesVersion: imgVersion });
  const r = await deployStaging({ version: '1.0.1', ...f, tries: 2 });
  assert.equal(r.status, 'success'); assert.equal(r.previous, 'neuroforge-nexus:1.0.3');
});
test('compose errors are reported', async () => {
  const f = fake({ running: null, composeFails: true });
  const r = await deployStaging({ version: '1.0.2', ...f });
  assert.equal(r.status, 'failed'); assert.match(r.error, /compose/);
});
