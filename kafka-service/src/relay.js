// Pure relay logic (no Kafka / Supabase imports) so it can be unit tested.
// rpc(name, args) -> Promise<data>; send(topic, message) -> Promise<{partition, offset}>
export function createRelay({ rpc, send, log, batch = 50, leaseSeconds = 15 }) {
  async function tick() {
    const rows = await rpc('kafka_claim_outbox', { p_batch: batch, p_lease_seconds: leaseSeconds });
    if (!rows || rows.length === 0) return { claimed: 0, published: 0 };
    rows.sort((a, b) => Number(a.seq) - Number(b.seq));

    const done = [];
    let failedAt = -1;
    let failure = null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      try {
        const md = await send(r.topic, {
          key: r.event_key,
          value: JSON.stringify(r.payload),
          headers: { eventId: r.event_id, eventType: r.event_type },
        });
        done.push({ event_id: r.event_id, kpartition: md.partition, koffset: md.offset });
        log.info(`published ${r.event_type} -> ${r.topic}[${md.partition}]@${md.offset} key=${r.event_key.slice(0, 8)} event=${r.event_id.slice(0, 8)}`);
      } catch (e) {
        failedAt = i; failure = e; break; // stop here to keep ordering; retry the rest later
      }
    }
    if (done.length) await rpc('kafka_mark_published', { p_results: done });
    if (failedAt >= 0) {
      const ids = rows.slice(failedAt).map(r => r.event_id);
      await rpc('kafka_mark_failed', { p_ids: ids, p_error: String(failure.message) });
      throw failure;
    }
    return { claimed: rows.length, published: done.length };
  }
  return { tick };
}
