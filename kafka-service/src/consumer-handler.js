// Pure message handler for the analytics consumer (unit tested without Kafka / Supabase).
export function createHandler({ rpc, log, consumerName = 'nexus-analytics' }) {
  const short = id => String(id).slice(0, 8);
  return async function handle({ topic, partition, message }) {
    let evt;
    try { evt = JSON.parse(message.value.toString()); }
    catch { log.warn(`skipped malformed message ${topic}[${partition}]@${message.offset}`); return 'skipped'; }
    if (!evt || !evt.eventId || !evt.eventType || !evt.projectId) {
      log.warn(`skipped message without a valid envelope ${topic}[${partition}]@${message.offset}`);
      return 'skipped';
    }
    log.info(`received ${evt.eventType} ${topic}[${partition}]@${message.offset} event=${short(evt.eventId)}`);
    // Throws on failure: Kafka then redelivers the message, and the database function is idempotent.
    const result = await rpc('kafka_apply_event', {
      p_event: { ...evt, kafka: { topic, partition, offset: message.offset } },
      p_consumer: consumerName,
    });
    log.info(result === 'duplicate'
      ? `duplicate ignored event=${short(evt.eventId)}`
      : `analytics updated by ${evt.eventType} event=${short(evt.eventId)}`);
    return result;
  };
}
