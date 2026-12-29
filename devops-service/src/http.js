export function createHttp({ headers = {}, timeoutMs = 15000, fetchImpl = fetch } = {}) {
  async function raw(url, { method = 'GET', extraHeaders = {}, body } = {}) {
    const r = await fetchImpl(url, { method, headers: { 'User-Agent': 'neuroforge-devops-service', ...headers, ...extraHeaders }, body, signal: AbortSignal.timeout(timeoutMs) });
    return { ok: r.ok, status: r.status, headers: r.headers, text: await r.text().catch(() => '') };
  }
  return {
    async json(url) {
      const r = await raw(url, { extraHeaders: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${url.split('?')[0]}`);
      return r.text ? JSON.parse(r.text) : null;
    },
    raw,
  };
}
