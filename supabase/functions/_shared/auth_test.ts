/**
 * Basic tests for auth module.
 * Run: cd supabase/functions && deno test _shared/auth_test.ts --allow-env
 */

import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { requireCronSecret } from './auth.ts';

// Test 1: requireCronSecret denies when CRON_SECRET not set
Deno.test('requireCronSecret: denies when CRON_SECRET env not set', () => {
  // Ensure CRON_SECRET is not set
  const original = Deno.env.get('CRON_SECRET');
  if (original) Deno.env.delete('CRON_SECRET');

  const req = new Request('http://localhost', {
    headers: { 'x-cron-secret': 'anything' },
  });

  const result = requireCronSecret(req);
  assertEquals(result.error !== null, true, 'Should deny when CRON_SECRET not configured');
  assertEquals(result.supabaseAdmin, null);

  // Restore
  if (original) Deno.env.set('CRON_SECRET', original);
});

// Test 2: requireCronSecret denies when secret doesn't match
Deno.test('requireCronSecret: denies when secret mismatch', () => {
  Deno.env.set('CRON_SECRET', 'correct-secret');
  Deno.env.set('SUPABASE_URL', 'http://localhost:54321');
  Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'fake-key');

  const req = new Request('http://localhost', {
    headers: { 'x-cron-secret': 'wrong-secret' },
  });

  const result = requireCronSecret(req);
  assertEquals(result.error !== null, true, 'Should deny when secret mismatch');
  assertEquals(result.supabaseAdmin, null);

  Deno.env.delete('CRON_SECRET');
});

// Test 3: requireCronSecret allows when secret matches
// Note: sanitize* disabled because Supabase client starts internal timers/intervals
Deno.test({ name: 'requireCronSecret: allows when secret matches', sanitizeResources: false, sanitizeOps: false, fn: () => {
  Deno.env.set('CRON_SECRET', 'correct-secret');
  Deno.env.set('SUPABASE_URL', 'http://localhost:54321');
  Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'fake-key');

  const req = new Request('http://localhost', {
    headers: { 'x-cron-secret': 'correct-secret' },
  });

  const result = requireCronSecret(req);
  assertEquals(result.error, null, 'Should allow when secret matches');
  assertEquals(result.supabaseAdmin !== null, true);

  Deno.env.delete('CRON_SECRET');
}});

// Test 4: requireCronSecret denies when no header provided
Deno.test('requireCronSecret: denies when no header', () => {
  Deno.env.set('CRON_SECRET', 'correct-secret');

  const req = new Request('http://localhost');

  const result = requireCronSecret(req);
  assertEquals(result.error !== null, true, 'Should deny when no header');

  Deno.env.delete('CRON_SECRET');
});
