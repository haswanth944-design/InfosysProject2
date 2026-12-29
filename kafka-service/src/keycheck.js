// Server-side validation helpers for environment values and Supabase service keys.

export function cleanValue(value) {
  let s = String(value ?? '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

export function keyProblem(key) {
  const k = cleanValue(key);
  if (!k) return 'missing (set SUPABASE_SERVICE_ROLE_KEY in .env or environment)';
  if (k.startsWith('sb_publishable_')) {
    return 'publishable/anon key provided; a server-side service role key is required';
  }
  if (/^(your|replace|changeme|example)/i.test(k) || k.includes('<')) {
    return 'placeholder value detected; supply a real service role key';
  }
  if (k.length < 20) {
    return 'key looks too short to be a valid Supabase service role key';
  }
  return null;
}
