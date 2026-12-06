import test from 'node:test';
import assert from 'node:assert/strict';
import { createRelay } from '../src/relay.js';
import { createHandler } from '../src/consumer-handler.js';

const quiet = { info() {}, warn() {}, error() {} };
const row = (seq, topic = 'task-events') => ({
  seq, event_id: `00000000-0000-0000-0000-${String(seq).padStart(12, '0')}`, event_type: 'TASK_CREATED',
  topic, event_key: `key-${seq}-abcdefgh`, payload: { eventId: `e${seq}`, n: seq },
});

test('relay publishes in seq order and records partition/offset', async () => {
  const calls = [];
  const sent = [];
  const rpc = async (name, args) => {
    calls.push([name, args]);
    if (name === 'kafka_claim_outbox') return [row(3), row(1), row(2)];
    return 1;
  };
  let off = 10;
  const send = async (topic, m) => { sent.push(JSON.parse(m.value).n); return { partition: 2, offset: off++ }; };
  const r = await createRelay({ rpc, send, log: quiet }).tick();
  assert.deepEqual(sent, [1, 2, 3]);
  assert.deepEqual(r, { claimed: 3, published: 3 });
  const mark = calls.find(c => c[0] === 'kafka_mark_published')[1].p_results;
  assert.deepEqual(mark.map(m => m.koffset), [10, 11, 12]);
  assert.equal(mark[0].kpartition, 2);
});

test('relay does nothing when the outbox is empty', async () => {
  const rpc = async () => [];
  const r = await createRelay({ rpc, send: async () => { throw new Error('no'); }, log: quiet }).tick();
  assert.deepEqual(r, { claimed: 0, published: 0 });
});

test('relay failure: published rows are marked, the rest are marked failed, nothing is lost', async () => {
  const calls = [];
  const rpc = async (name, args) => { calls.push([name, args]); return name === 'kafka_claim_outbox' ? [row(1), row(2), row(3)] : 1; };
  let n = 0;
  const send = async () => { if (++n === 2) throw new Error('broker down'); return { partition: 0, offset: n }; };
  await assert.rejects(createRelay({ rpc, send, log: quiet }).tick(), /broker down/);
  const pub = calls.find(c => c[0] === 'kafka_mark_published')[1].p_results;
  const fail = calls.find(c => c[0] === 'kafka_mark_failed')[1];
  assert.equal(pub.length, 1);
  assert.deepEqual(fail.p_ids, [row(2).event_id, row(3).event_id]);
  assert.match(fail.p_error, /broker down/);
});

const msg = (v, offset = '5') => ({ topic: 'task-events', partition: 1, message: { offset, value: Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)) } });
const evt = { eventId: 'abc12345-0000', eventType: 'TASK_COMPLETED', projectId: 'p1', sprintId: 's1', taskId: 't1' };

test('consumer applies a valid event and passes Kafka coordinates', async () => {
  let got;
  const handle = createHandler({ rpc: async (n, a) => { got = [n, a]; return 'applied'; }, log: quiet });
  assert.equal(await handle(msg(evt)), 'applied');
  assert.equal(got[0], 'kafka_apply_event');
  assert.deepEqual(got[1].p_event.kafka, { topic: 'task-events', partition: 1, offset: '5' });
  assert.equal(got[1].p_consumer, 'nexus-analytics');
});

test('consumer reports duplicates and skips malformed or invalid messages', async () => {
  const handle = createHandler({ rpc: async () => 'duplicate', log: quiet });
  assert.equal(await handle(msg(evt)), 'duplicate');
  let called = false;
  const h2 = createHandler({ rpc: async () => { called = true; }, log: quiet });
  assert.equal(await h2(msg('not json {')), 'skipped');
  assert.equal(await h2(msg({ eventType: 'X' })), 'skipped');
  assert.equal(called, false);
});

test('consumer rethrows database errors so Kafka redelivers the message', async () => {
  const handle = createHandler({ rpc: async () => { throw new Error('db down'); }, log: quiet });
  await assert.rejects(handle(msg(evt)), /db down/);
});

import { keyProblem, cleanValue } from '../src/keycheck.js';
const jwt = role => `h.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.s`;

test('key check rejects publishable and anon keys, accepts secret and service_role keys', () => {
  assert.match(keyProblem('sb_publishable_abc'), /PUBLISHABLE/);
  assert.match(keyProblem(jwt('anon')), /anon/);
  assert.equal(keyProblem(jwt('service_role')), null);
  assert.equal(keyProblem('sb_secret_abc'), null);
  assert.equal(cleanValue('  "abc"  '), 'abc');
  assert.equal(cleanValue(undefined), '');
});
