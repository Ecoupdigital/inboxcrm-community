# Deno Import Versions (pinned)

All Edge Functions MUST use these exact versions.
Do NOT use unpinned versions (e.g., `@2` without minor).

| Package | Version | URL |
|---------|---------|-----|
| @supabase/supabase-js | 2.45.0 | `https://esm.sh/@supabase/supabase-js@2.45.0` |
| deno std (http/server) | 0.168.0 | `https://deno.land/std@0.168.0/http/server.ts` |
| deno_dom | v0.1.38 | `https://deno.land/x/deno_dom@v0.1.38/deno-dom-wasm.ts` |
| pdf-lib | 1.17.1 | `https://esm.sh/pdf-lib@1.17.1` |

## Updating versions

1. Update this file
2. Find/replace the old version across all functions
3. Test each function after update
4. Deploy all functions together
