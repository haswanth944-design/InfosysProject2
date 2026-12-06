// Pure helpers (no dependencies) so they can be unit tested.
export const cleanValue = v => String(v ?? '').trim().replace(/^['"]|['"]$/g, '').trim();

// Returns a human-readable problem if the key cannot be the server-side secret key, otherwise null.
export function keyProblem(key) {
  if (key.startsWith('sb_publishable_'))
    return 'this is the PUBLISHABLE key (the one used by the browser app). Use the secret key (sb_secret_...) or the legacy service_role key from Supabase -> Project Settings -> API Keys.';
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const role = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role;
      if (role && role !== 'service_role')
        return `this key has the role "${role}", not "service_role". Use the service_role (or sb_secret_...) key, not the anon key.`;
    } catch { /* not a decodable JWT: let Supabase decide */ }
  }
  return null;
}
