import { Partitioners } from 'kafkajs';
import { kafka, cfg, rpc, ensureTopics, sleep, connectWithRetry } from './shared.js';
import { createRelay } from './relay.js';
import { makeLog } from './log.js';

const log = makeLog('relay');
const producer = kafka.producer({ idempotent: true, maxInFlightRequests: 1, createPartitioner: Partitioners.DefaultPartitioner });
producer.on(producer.events.DISCONNECT, () => log.warn('Kafka producer disconnected (will reconnect on next send)'));

let stopping = false;
const stop = async () => { stopping = true; try { await producer.disconnect(); } catch {} process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

await connectWithRetry('Kafka connection', async () => { await ensureTopics(); await producer.connect(); }, log);
log.info(`connected to Kafka ${cfg.brokers.join(',')} - relaying outbox events to ${cfg.topics.task}, ${cfg.topics.sprint}`);

const send = async (topic, message) => {
  const [md] = await producer.send({ topic, messages: [message], acks: -1 });
  return { partition: md.partition, offset: Number(md.baseOffset) };
};
const relay = createRelay({ rpc, send, log, batch: cfg.batch, leaseSeconds: cfg.leaseSeconds });

const beat = () => rpc('service_heartbeat', { p_service: 'relay', p_info: { brokers: cfg.brokers } }).catch(e => log.warn(`heartbeat: ${e.message}`));
beat();
setInterval(beat, 5000);

let backoff = 0;
while (!stopping) {
  try {
    const r = await relay.tick();
    backoff = 0;
    if (!r.claimed) await sleep(cfg.pollMs);
  } catch (e) {
    backoff = Math.min(backoff ? backoff * 2 : 1000, 15000);
    log.error(`${e.message} - retrying in ${backoff} ms (unpublished events stay safe in the outbox)`);
    await sleep(backoff);
  }
}
