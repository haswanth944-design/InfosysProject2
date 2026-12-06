import { kafka, cfg, rpc, ensureTopics, connectWithRetry } from './shared.js';
import { createHandler } from './consumer-handler.js';
import { makeLog } from './log.js';

const log = makeLog('consumer');
const consumer = kafka.consumer({
  groupId: cfg.groupId,
  sessionTimeout: 30000,
  heartbeatInterval: 3000,
  retry: { initialRetryTime: 500, maxRetryTime: 15000, retries: 20 },
});
consumer.on(consumer.events.CRASH, e => log.error(`consumer crashed: ${e.payload.error.message} (restarting)`));

const stop = async () => { try { await consumer.disconnect(); } catch {} process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

const handle = createHandler({ rpc, log, consumerName: cfg.groupId });

await connectWithRetry('Kafka connection', async () => {
  await ensureTopics();
  await consumer.connect();
  await consumer.subscribe({ topics: [cfg.topics.task, cfg.topics.sprint], fromBeginning: true });
}, log);
log.info(`listening on ${cfg.topics.task}, ${cfg.topics.sprint} as group "${cfg.groupId}"`);

const beat = () => rpc('service_heartbeat', { p_service: 'consumer', p_info: { group: cfg.groupId } }).catch(e => log.warn(`heartbeat: ${e.message}`));
beat();
setInterval(beat, 5000);

await consumer.run({ eachMessage: handle });
