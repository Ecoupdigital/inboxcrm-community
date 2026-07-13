// Supabase client — credentials loaded from environment variables.
// See `.env.example` for required vars.
import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ??
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error(
    '[supabase/client] Missing required env vars: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. ' +
      'Copy .env.example to .env and fill in the values.'
  );
}

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: localStorage,
    persistSession: true,
    autoRefreshToken: true,
  }
});
