// supabase/functions/_shared/encrypt-existing-keys.ts
// ONE-SHOT script: Run manually to encrypt existing plaintext API keys.
// Usage: Deploy as temp edge function, call once, then remove.
//
// 1. Create supabase/functions/encrypt-existing-keys/index.ts that re-exports this
// 2. Deploy: supabase functions deploy encrypt-existing-keys
// 3. Run:
//    curl -X POST https://PROJECT.supabase.co/functions/v1/encrypt-existing-keys \
//      -H "Authorization: Bearer SERVICE_ROLE_KEY" \
//      -H "Content-Type: application/json"
// 4. Remove the function after use

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { encryptApiKey } from './crypto.ts';

serve(async (req) => {
  // Only allow service-role calls
  const authHeader = req.headers.get('authorization');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey || !authHeader?.includes(serviceKey)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    serviceKey
  );

  // Fetch all configs where key is NOT already encrypted
  const { data: configs, error } = await supabase
    .from('ai_configurations_crmecoup')
    .select('id, api_key_encrypted')
    .or('is_key_encrypted.is.null,is_key_encrypted.eq.false');

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let encrypted = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const config of configs || []) {
    // Skip if already in enc:v1: format
    if (config.api_key_encrypted?.startsWith('enc:v1:')) {
      skipped++;
      continue;
    }
    if (!config.api_key_encrypted) {
      skipped++;
      continue;
    }
    try {
      const encryptedKey = await encryptApiKey(config.api_key_encrypted);
      const { error: updateError } = await supabase
        .from('ai_configurations_crmecoup')
        .update({
          api_key_encrypted: encryptedKey,
          is_key_encrypted: true,
        })
        .eq('id', config.id);
      if (updateError) throw updateError;
      encrypted++;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(`Config ${config.id}: ${msg}`);
    }
  }

  return new Response(JSON.stringify({
    success: true,
    encrypted,
    skipped,
    errors,
    total: (configs || []).length,
  }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
