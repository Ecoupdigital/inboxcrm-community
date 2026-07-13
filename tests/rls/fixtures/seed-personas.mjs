#!/usr/bin/env node
/**
 * tests/rls/fixtures/seed-personas.mjs
 *
 * Provisiona 9 personas + 5 orgs no banco de prod via Supabase Admin API para
 * a matriz de pen test RLS (Fase 33).
 *
 * Personas (9):
 *   1. super_admin_1        - super_admin (sem org)
 *   2. reseller_A_owner     - reseller_admin de reseller_A
 *   3. reseller_B_owner     - reseller_admin de reseller_B
 *   4. orgA1_owner          - owner de end_customer_A1 (filha de reseller_A)
 *   5. orgA1_admin          - admin de end_customer_A1
 *   6. orgA1_member         - member de end_customer_A1
 *   7. orgA1_viewer         - viewer de end_customer_A1
 *   8. orgA2_owner          - owner de end_customer_A2 (filha de reseller_A)
 *   9. orgB1_owner          - owner de end_customer_B1 (filha de reseller_B)
 *
 * Orgs (5):
 *   - reseller_A            (org_type=reseller, parent=NULL)
 *   - reseller_B            (org_type=reseller, parent=NULL)
 *   - end_customer_A1       (org_type=end_customer, parent=reseller_A)
 *   - end_customer_A2       (org_type=end_customer, parent=reseller_A)
 *   - end_customer_B1       (org_type=end_customer, parent=reseller_B)
 *
 * Prefixo: pentest_matrix_<timestamp>   (cleanup garantido por teardown)
 * Output:  /tmp/rls-personas-ids.json
 *
 * Idempotente: se /tmp/rls-personas-ids.json existir e as orgs ainda
 * estiverem no banco, reutiliza tudo. Caso contrario, cria do zero.
 *
 * Uso:
 *   node tests/rls/fixtures/seed-personas.mjs           # padrao
 *   node tests/rls/fixtures/seed-personas.mjs --force   # ignora cache, recria
 *
 * Variaveis de ambiente:
 *   SUPABASE_URL              (ou em tests/.env.test)
 *   SUPABASE_SERVICE_ROLE_KEY (ou em tests/.env.test)
 */

import { createClient } from '@supabase/supabase-js';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '../../..');
const OUTPUT_PATH = '/tmp/rls-personas-ids.json';
const THROTTLE_MS = 200;

const FORCE = process.argv.includes('--force');

// ---------------------------------------------------------------------------
// Carregar env de tests/.env.test se vars nao estiverem no ambiente
// ---------------------------------------------------------------------------
async function loadEnvFile() {
  const envPath = resolve(PROJECT_ROOT, 'tests/.env.test');
  if (!existsSync(envPath)) return;
  const raw = await readFile(envPath, 'utf8');
  for (const line of raw.split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const [, key, rawVal] = m;
    if (process.env[key]) continue;
    let val = rawVal.trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

await loadEnvFile();

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SERVICE_KEY || !ANON_KEY) {
  console.error('FATAL: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e SUPABASE_ANON_KEY sao obrigatorias.');
  console.error('       Defina no ambiente ou em tests/.env.test.');
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function genPassword() {
  // 24 chars alfanum, garante simbolo + numero + maiuscula
  const base = Array.from({ length: 22 }, () =>
    'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[Math.floor(Math.random() * 56)]
  ).join('');
  return `Pt${base}!9`;
}

async function createAuthUser(email, password) {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw new Error(`createUser(${email}): ${error.message}`);
  await sleep(THROTTLE_MS);
  return data.user.id;
}

async function signInForJWT(email, password) {
  // Cliente NAO-admin para fazer signin (admin client usa service_role JWT,
  // que mascara um signin verdadeiro)
  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`signIn(${email}): ${error.message}`);
  return data.session.access_token;
}

async function execSQL(sql, params = []) {
  // Usa execute_sql RPC? Nao existe por padrao. Vamos usar via PostgREST direto
  // para INSERT/UPDATE diretos. Para INSERTs simples, usamos .from().insert().
  // Esta funcao fica reservada caso seja necessario; preferimos APIs especificas.
  throw new Error('execSQL nao implementado; use APIs especificas');
}

// ---------------------------------------------------------------------------
// Cache / idempotencia
// ---------------------------------------------------------------------------
async function loadCachedState() {
  if (!existsSync(OUTPUT_PATH)) return null;
  try {
    const raw = await readFile(OUTPUT_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function cachedStateIsValid(state) {
  if (!state?.orgs || !state?.personas) return false;
  const orgIds = Object.values(state.orgs);
  if (orgIds.length !== 5) return false;
  const { data, error } = await admin
    .from('organizations_crmecoup')
    .select('id')
    .in('id', orgIds);
  if (error) return false;
  return data.length === orgIds.length;
}

// ---------------------------------------------------------------------------
// Rollback parcial em caso de erro durante criacao
// ---------------------------------------------------------------------------
async function rollback(state) {
  console.error('  -> Rollback parcial iniciado...');
  const orgIds = Object.values(state.orgs || {}).filter(Boolean);
  const userIds = Object.values(state.personas || {})
    .map((p) => p.user_id)
    .filter(Boolean);

  // Memberships (FK em both)
  if (orgIds.length) {
    await admin.from('memberships_crmecoup').delete().in('org_id', orgIds);
  }
  // Super admins
  if (userIds.length) {
    await admin.from('super_admins_crmecoup').delete().in('user_id', userIds);
  }
  // user_context
  if (userIds.length) {
    await admin.from('user_context_crmecoup').delete().in('user_id', userIds);
  }
  // Orgs (cascade limpa tudo dependente)
  if (orgIds.length) {
    // Filhas primeiro (parent FK)
    await admin.from('organizations_crmecoup').delete().not('parent_org_id', 'is', null).in('id', orgIds);
    await admin.from('organizations_crmecoup').delete().in('id', orgIds);
  }
  // Auth users
  for (const uid of userIds) {
    await admin.auth.admin.deleteUser(uid).catch(() => {});
  }
  console.error('  -> Rollback concluido.');
}

// ---------------------------------------------------------------------------
// Pipeline principal de criacao
// ---------------------------------------------------------------------------
async function createPersonasFresh() {
  const TS = Date.now();
  const PREFIX = `pentest_matrix_${TS}`;
  console.log(`Criando personas com prefixo ${PREFIX}...`);

  // Estrutura de saida (vai sendo populada incrementalmente p/ rollback)
  const state = {
    prefix: PREFIX,
    created_at: new Date().toISOString(),
    orgs: {},
    personas: {},
  };

  // Definicao das 9 personas (sem org/role resolvido ainda)
  const personaDefs = [
    { id: 'super_admin_1',    role: 'super_admin',    org: null,                emailSuffix: 'super_admin' },
    { id: 'reseller_A_owner', role: 'reseller_admin', org: 'reseller_A',        emailSuffix: 'resA_owner' },
    { id: 'reseller_B_owner', role: 'reseller_admin', org: 'reseller_B',        emailSuffix: 'resB_owner' },
    { id: 'orgA1_owner',      role: 'owner',          org: 'end_customer_A1',   emailSuffix: 'orgA1_owner' },
    { id: 'orgA1_admin',      role: 'admin',          org: 'end_customer_A1',   emailSuffix: 'orgA1_admin' },
    { id: 'orgA1_member',     role: 'member',         org: 'end_customer_A1',   emailSuffix: 'orgA1_member' },
    { id: 'orgA1_viewer',     role: 'viewer',         org: 'end_customer_A1',   emailSuffix: 'orgA1_viewer' },
    { id: 'orgA2_owner',      role: 'owner',          org: 'end_customer_A2',   emailSuffix: 'orgA2_owner' },
    { id: 'orgB1_owner',      role: 'owner',          org: 'end_customer_B1',   emailSuffix: 'orgB1_owner' },
  ];

  try {
    // -----------------------------------------------------------------------
    // 1. Criar 9 auth.users
    // -----------------------------------------------------------------------
    console.log('  [1/6] Criando 9 auth.users...');
    for (const def of personaDefs) {
      const email = `${PREFIX}_${def.emailSuffix}@test.local`;
      const password = genPassword();
      const userId = await createAuthUser(email, password);
      state.personas[def.id] = {
        user_id: userId,
        email,
        password,
        role: def.role,
        org_id: null, // preenchido depois
        jwt: null,    // preenchido na ultima etapa
      };
    }

    // -----------------------------------------------------------------------
    // 2. Criar 2 resellers (INSERT direto)
    // -----------------------------------------------------------------------
    console.log('  [2/6] Criando 2 resellers...');
    for (const resKey of ['reseller_A', 'reseller_B']) {
      const { data, error } = await admin
        .from('organizations_crmecoup')
        .insert({
          name: `${PREFIX}_${resKey}`,
          org_type: 'reseller',
          billing_status: 'active',
          parent_org_id: null,
        })
        .select('id')
        .single();
      if (error) throw new Error(`create org ${resKey}: ${error.message}`);
      state.orgs[resKey] = data.id;
    }

    // -----------------------------------------------------------------------
    // 3. Criar 3 end_customers via RPC + UPDATE parent_org_id
    //    RPC cria com defaults (org_type=end_customer implicito).
    // -----------------------------------------------------------------------
    console.log('  [3/6] Criando 3 end_customers via RPC...');
    const endCustomerMap = {
      end_customer_A1: { owner: 'orgA1_owner', parent: 'reseller_A' },
      end_customer_A2: { owner: 'orgA2_owner', parent: 'reseller_A' },
      end_customer_B1: { owner: 'orgB1_owner', parent: 'reseller_B' },
    };

    for (const [ecKey, cfg] of Object.entries(endCustomerMap)) {
      const ownerUserId = state.personas[cfg.owner].user_id;
      const { data, error } = await admin.rpc('create_organization_with_owner_id', {
        org_name: `${PREFIX}_${ecKey}`,
        p_owner_id: ownerUserId,
        org_timezone: 'America/Sao_Paulo',
        org_industry: null,
      });
      if (error) throw new Error(`rpc create_org ${ecKey}: ${error.message}`);
      const orgId = data.id;
      state.orgs[ecKey] = orgId;

      // UPDATE parent + org_type explicito (RPC nao define org_type, default e end_customer
      // mas billing_status pode ser 'trial' por default; vamos garantir 'active' p/ testes)
      const { error: upErr } = await admin
        .from('organizations_crmecoup')
        .update({
          parent_org_id: state.orgs[cfg.parent],
          org_type: 'end_customer',
          billing_status: 'active',
        })
        .eq('id', orgId);
      if (upErr) throw new Error(`update parent ${ecKey}: ${upErr.message}`);

      // owner ja foi inserido como membership pela RPC; salvar org_id no persona
      state.personas[cfg.owner].org_id = orgId;
    }

    // -----------------------------------------------------------------------
    // 4. Memberships extras (reseller_admin nos resellers + admin/member/viewer
    //    em end_customer_A1). Owners de end_customers ja tem membership via RPC.
    // -----------------------------------------------------------------------
    console.log('  [4/6] Criando memberships restantes...');

    // 4a. reseller_A_owner -> reseller_A (role=reseller_admin)
    const resellerMemberships = [
      { persona: 'reseller_A_owner', org: 'reseller_A' },
      { persona: 'reseller_B_owner', org: 'reseller_B' },
    ];
    for (const m of resellerMemberships) {
      const orgId = state.orgs[m.org];
      const userId = state.personas[m.persona].user_id;
      const { error } = await admin.from('memberships_crmecoup').insert({
        org_id: orgId,
        user_id: userId,
        role: 'reseller_admin',
        expires_at: null,
      });
      if (error) throw new Error(`membership ${m.persona}: ${error.message}`);
      state.personas[m.persona].org_id = orgId;
    }

    // 4b. admin / member / viewer em end_customer_A1
    const extraA1 = [
      { persona: 'orgA1_admin',  role: 'admin' },
      { persona: 'orgA1_member', role: 'member' },
      { persona: 'orgA1_viewer', role: 'viewer' },
    ];
    const a1Id = state.orgs.end_customer_A1;
    for (const m of extraA1) {
      const userId = state.personas[m.persona].user_id;
      const { error } = await admin.from('memberships_crmecoup').insert({
        org_id: a1Id,
        user_id: userId,
        role: m.role,
        expires_at: null,
      });
      if (error) throw new Error(`membership ${m.persona}: ${error.message}`);
      state.personas[m.persona].org_id = a1Id;
    }

    // -----------------------------------------------------------------------
    // 5. Super admin row para super_admin_1
    // -----------------------------------------------------------------------
    console.log('  [5/6] Inserindo super_admin row...');
    {
      const userId = state.personas.super_admin_1.user_id;
      const { error } = await admin.from('super_admins_crmecoup').insert({
        user_id: userId,
        is_active: true,
      });
      if (error) throw new Error(`super_admins insert: ${error.message}`);
      // super_admin nao tem org_id (ja eh null por default no persona)
    }

    // -----------------------------------------------------------------------
    // 6. Sign-in de cada persona para obter JWT
    // -----------------------------------------------------------------------
    console.log('  [6/6] Sign-in p/ JWTs (9 personas)...');
    for (const [pid, p] of Object.entries(state.personas)) {
      const jwt = await signInForJWT(p.email, p.password);
      p.jwt = jwt;
      await sleep(THROTTLE_MS);
    }

    return state;
  } catch (err) {
    console.error(`ERRO durante criacao: ${err.message}`);
    await rollback(state).catch((e) => console.error(`  -> rollback falhou: ${e.message}`));
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Entrypoint
// ---------------------------------------------------------------------------
async function main() {
  const t0 = Date.now();

  // Idempotencia: reusar cache se valido
  if (!FORCE) {
    const cached = await loadCachedState();
    if (cached && (await cachedStateIsValid(cached))) {
      console.log('Cache valido em /tmp/rls-personas-ids.json -- reutilizando.');
      console.log(`  prefix=${cached.prefix}`);
      console.log(`  personas=${Object.keys(cached.personas).length} orgs=${Object.keys(cached.orgs).length}`);
      console.log(`Tempo total: ${Date.now() - t0}ms`);
      return;
    }
    if (cached) {
      console.log('Cache existe mas invalido (orgs sumiram). Recriando...');
    }
  } else {
    console.log('--force: ignorando cache, recriando do zero.');
  }

  const state = await createPersonasFresh();

  // Escrever output
  await writeFile(OUTPUT_PATH, JSON.stringify(state, null, 2));
  console.log(`\nOK. ${Object.keys(state.personas).length} personas + ${Object.keys(state.orgs).length} orgs.`);
  console.log(`Output: ${OUTPUT_PATH}`);
  console.log(`Tempo total: ${Date.now() - t0}ms`);
}

main().catch((err) => {
  console.error(`FATAL: ${err.message}`);
  if (err.stack) console.error(err.stack);
  process.exit(1);
});
