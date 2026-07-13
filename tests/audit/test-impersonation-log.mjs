// tests/audit/test-impersonation-log.mjs
// ============================================================================
// Fase 23 Plano 23-08: E2E da tabela reseller_impersonation_log_crmecoup +
// RLS policies (rimp_actor_insert WITH CHECK actor_user_id=auth.uid(),
// rimp_actor_select, rimp_actor_update, rimp_super_admin_all).
// ============================================================================
// Cria user ephemeral (nao-super-admin) via admin.auth.admin.createUser para
// testar RLS policies isoladas sem o override do super_admin. Cleanup no fim.
//
// Run:
//   node --env-file=tests/.env.test tests/audit/test-impersonation-log.mjs
//
// Env necessario: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
// ============================================================================
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

const BASE = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SRK = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!BASE || !ANON || !SRK) {
  console.error(
    'Missing env: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY',
  );
  process.exit(1);
}

const admin = createClient(BASE, SRK, { auth: { persistSession: false } });

const ok = (cond, msg) => {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
};

// ----------------------------------------------------------------------------
// Setup: cria 2 orgs + 1 user ephemeral (nao super_admin). User tem membership
// na orgA (actor). orgB e o alvo da impersonacao.
// ----------------------------------------------------------------------------
const ts = Date.now();
const tag = `[E2E] imp_log_${ts}`;
const testEmail = `imp_log_e2e_${ts}@e2e.test`;
const testPassword = `E2E_pwd_${ts}_${randomUUID()}`;

const actorOrgId = randomUUID();
const targetOrgId = randomUUID();
let userId = null;
let eventId = null;

async function cleanup() {
  if (eventId) {
    await admin.from('reseller_impersonation_log_crmecoup').delete().eq('id', eventId);
  }
  await admin.from('reseller_impersonation_log_crmecoup').delete().eq('reason', `${tag} insert`);
  await admin.from('memberships_crmecoup').delete().eq('org_id', actorOrgId);
  await admin.from('organizations_crmecoup').delete().in('id', [actorOrgId, targetOrgId]);
  if (userId) {
    await admin.auth.admin.deleteUser(userId);
  }
}

try {
  console.log(`> setup: create 2 orgs + ephemeral user`);
  const { error: orgAErr } = await admin.from('organizations_crmecoup').insert({
    id: actorOrgId,
    name: `${tag} actor org`,
    org_type: 'reseller',
    billing_status: 'active',
  });
  if (orgAErr) throw new Error(`orgA insert: ${orgAErr.message}`);

  const { error: orgBErr } = await admin.from('organizations_crmecoup').insert({
    id: targetOrgId,
    name: `${tag} target org`,
    org_type: 'end_customer',
    billing_status: 'active',
    parent_org_id: actorOrgId,
  });
  if (orgBErr) throw new Error(`orgB insert: ${orgBErr.message}`);

  const { data: created, error: userErr } = await admin.auth.admin.createUser({
    email: testEmail,
    password: testPassword,
    email_confirm: true,
  });
  if (userErr || !created?.user?.id) {
    throw new Error(`createUser failed: ${userErr?.message}`);
  }
  userId = created.user.id;

  const { error: membErr } = await admin.from('memberships_crmecoup').insert({
    org_id: actorOrgId,
    user_id: userId,
    role: 'reseller_admin',
  });
  if (membErr) throw new Error(`membership: ${membErr.message}`);

  // Login to obtain JWT
  const userClient = createClient(BASE, ANON, { auth: { persistSession: false } });
  const { data: sess, error: signInErr } = await userClient.auth.signInWithPassword({
    email: testEmail,
    password: testPassword,
  });
  if (signInErr || !sess?.session?.access_token) {
    throw new Error(`signIn: ${signInErr?.message}`);
  }

  const authClient = createClient(BASE, ANON, {
    global: {
      headers: { Authorization: `Bearer ${sess.session.access_token}` },
    },
    auth: { persistSession: false },
  });

  // --------------------------------------------------------------------------
  // Assertions
  // --------------------------------------------------------------------------

  // 1. INSERT autenticado com actor_user_id correto -> OK (rimp_actor_insert)
  const { data: inserted, error: insErr } = await authClient
    .from('reseller_impersonation_log_crmecoup')
    .insert({
      actor_user_id: userId,
      actor_org_id: actorOrgId,
      impersonated_org_id: targetOrgId,
      reason: `${tag} insert`,
    })
    .select('id')
    .single();
  ok(!insErr && inserted?.id, `actor INSERT (${insErr?.message || 'ok'})`);
  eventId = inserted.id;

  // 2. SELECT via authClient ve proprio row (rimp_actor_select)
  const { data: own, error: selErr } = await authClient
    .from('reseller_impersonation_log_crmecoup')
    .select('id, actor_user_id')
    .eq('id', eventId);
  ok(!selErr && own?.length === 1, `actor SELECT own (${selErr?.message || 'ok'})`);

  // 3. UPDATE ended_at (rimp_actor_update)
  const { error: updErr } = await authClient
    .from('reseller_impersonation_log_crmecoup')
    .update({ ended_at: new Date().toISOString() })
    .eq('id', eventId);
  ok(!updErr, `actor UPDATE ended_at (${updErr?.message || 'ok'})`);

  // 4. INSERT com actor_user_id FORJADO (user ephemeral nao e super_admin
  //    -> so rimp_actor_insert aplica -> WITH CHECK actor_user_id=auth.uid()
  //    falha quando value != userId)
  const forgedActorId = '00000000-0000-0000-0000-000000000001';
  const { data: forgedData, error: forgeErr } = await authClient
    .from('reseller_impersonation_log_crmecoup')
    .insert({
      actor_user_id: forgedActorId,
      impersonated_org_id: targetOrgId,
      reason: `${tag} forge attempt`,
    })
    .select('id')
    .maybeSingle();
  ok(
    !!forgeErr || !forgedData,
    `forged actor_user_id blocked by RLS (err=${forgeErr?.message || 'none'}, data=${JSON.stringify(forgedData)})`,
  );

  // 5. Anon client (no session) NAO pode INSERT (policy TO authenticated only)
  const anonClient = createClient(BASE, ANON, { auth: { persistSession: false } });
  const { data: anonData, error: anonErr } = await anonClient
    .from('reseller_impersonation_log_crmecoup')
    .insert({
      actor_user_id: userId,
      impersonated_org_id: targetOrgId,
      reason: `${tag} anon attempt`,
    })
    .select('id')
    .maybeSingle();
  ok(
    !!anonErr || !anonData,
    `anon (no session) INSERT rejected (err=${anonErr?.message || 'none'})`,
  );

  console.log('\nAll assertions PASSED');
} catch (e) {
  console.error('Test threw:', e?.message || e);
  process.exit(1);
} finally {
  await cleanup();
  console.log('> cleanup done');
}
