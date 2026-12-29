// Initializes the Supabase browser client using public configuration only.
// If credentials are not configured yet, exports a safe stub that surfaces clear errors instead of crashing module load.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

function missingClient() {
  const err = { message: 'Supabase is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in .env and rebuild.' };
  const chain = {
    select: () => chain,
    insert: () => chain,
    update: () => chain,
    delete: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => ({ data: null, error: err }),
    single: async () => ({ data: null, error: err }),
    then: (res) => Promise.resolve({ data: [], error: err, count: 0 }).then(res),
  };
  return {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      signInWithPassword: async () => ({ data: null, error: err }),
      signInWithOtp: async () => ({ data: null, error: err }),
      signUp: async () => ({ data: null, error: err }),
      resend: async () => ({ data: null, error: err }),
      verifyOtp: async () => ({ data: null, error: err }),
      resetPasswordForEmail: async () => ({ data: null, error: err }),
      updateUser: async () => ({ data: null, error: err }),
      signOut: async () => ({ error: null }),
    },
    from: () => chain,
    rpc: async () => ({ data: null, error: err }),
  };
}

let client;
if (SUPABASE_URL && SUPABASE_ANON_KEY && typeof window !== 'undefined' && window.supabase?.createClient) {
  client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
} else {
  client = missingClient();
}

export const sb = client;
