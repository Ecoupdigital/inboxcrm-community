#!/usr/bin/env node
/**
 * tests/rls/fixtures/teardown-personas.mjs
 *
 * Limpa fixtures de pen test RLS criadas por seed-personas.mjs.
 *
 * Estrategia (em ordem):
 *   1. Le /tmp/rls-personas-ids.json (modo default, rapido)
 *      OU lista por prefixo `pentest_matrix_%` (modo --all, fallback)
 *   2. Para cada org:
 *       a. DELETE memberships_crmecoup WHERE org_id = ?
 *       b. DELETE super_admins_crmecoup WHERE user_id = ? (somente personas envolvidas)
 *       c. DELETE user_context_crmecoup WHERE user_id = ?
 *       d. DELETE organizations_crmecoup WHERE id = ? (cascade limpa pipelines, contacts, etc)
 *   3. Para cada auth.user: auth.admin.deleteUser(uid)
 *   4. Em modo default, remove /tmp/rls-personas-ids.json no final
 *
 * Idempotente:
 *   - Erros de "not found" sao ignorados (proxima run encontra zero)
 *   - Rodar 2x consecutivas e seguro
 *
 * Filtros estritos: SO deleta rows com nome/email comecando com `pentest_matrix_`.
 * Nunca toca dados de producao.
 *
 * Uso:
 *   node tests/rls/fixtures/teardown-personas.mjs              # usa JSON
 *   node tests/rls/fixtures/teardown-personas.mjs --all        # fallback prefix
 *   node tests/rls/fixtures/teardown-personas.mjs --dry-run    # so detecta, nao deleta
 *
 * Variaveis de ambiente:
 *   SUPABASE_URL              (ou em tests/.env.test)
 *   SUPABASE_SERVICE_ROLE_KEY (ou em tests/.env.test)
 */

import { createClient } from '@supabase/supabase-js';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '../../..');
const JSON_PATH = '/tmp/rls-personas-ids.json';
const PREFIX_PATTERN = 'pentest_matrix_%';
const EMAIL_PREFIX = 'pentest_matrix_';

const DRY_RUN = process.argv.includes('--dry-run');
const ALL = process.argv.includes('--all');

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

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('FATAL: SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY sao obrigatorias.');
  console.error('       Defina no ambiente ou em tests/.env.test.');
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function log(msg) {
  const prefix = DRY_RUN ? '[DRY-RUN] ' : '';
  console.log(`${prefix}${msg}`);
}

function warn(msg) {
  const prefix = DRY_RUN ? '[DRY-RUN] ' : '';
  console.warn(`${prefix}WARN: ${msg}`);
}

/**
 * Carrega ids do JSON (modo default).
 * Retorna { orgIds: string[], userIds: string[], prefix: string } ou null se invalido.
 */
async function loadIdsFromJson() {
  if (!existsSync(JSON_PATH)) return null;
  try {
    const raw = await readFile(JSON_PATH, 'utf8');
    const data = JSON.parse(raw);
    if (!data.orgs || !data.personas) return null;
    const orgIds = Object.values(data.orgs).filter(Boolean);
    const userIds = Object.values(data.personas).map((p) => p.user_id).filter(Boolean);
    return { orgIds, userIds, prefix: data.prefix || 'unknown' };
  } catch (e) {
    warn(`falha ao ler ${JSON_PATH}: ${e.message}`);
    return null;
  }
}

/**
 * Discovery via prefix LIKE (modo --all / fallback).
 * Retorna { orgIds, userIds }.
 */
async function discoverByPrefix() {
  log(`Discovery via prefix '${PREFIX_PATTERN}'...`);

  // 1. Orgs com nome LIKE pentest_matrix_%
  const { data: orgs, error: orgErr } = await admin
    .from('organizations_crmecoup')
    .select('id, name')
    .like('name', PREFIX_PATTERN);
  if (orgErr) {
    throw new Error(`list orgs by prefix: ${orgErr.message}`);
  }
  const orgIds = (orgs || []).map((o) => o.id);
  log(`  Encontradas ${orgIds.length} orgs com prefix.`);

  // 2. Auth users com email LIKE pentest_matrix_%
  //    listUsers e paginado; iteramos ate exaurir
  const userIds = [];
  let page = 1;
  const perPage = 200;
  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(`listUsers page ${page}: ${error.message}`);
    const users = data?.users || [];
    if (users.length === 0) break;
    for (const u of users) {
      if (u.email && u.email.startsWith(EMAIL_PREFIX)) {
        userIds.push(u.id);
      }
    }
    if (users.length < perPage) break;
    page += 1;
    if (page > 50) {
      warn('listUsers ultrapassou 50 paginas; abortando paginacao defensiva.');
      break;
    }
  }
  log(`  Encontrados ${userIds.length} auth.users com prefix.`);

  return { orgIds, userIds };
}

/**
 * Deleta memberships, super_admins, user_context, orgs, auth.users.
 * Ignora erros "not found" individuais (idempotencia).
 */
async function performTeardown({ orgIds, userIds }) {
  const counts = {
    memberships: 0,
    super_admins: 0,
    user_context: 0,
    orgs: 0,
    auth_users: 0,
  };

  // 1. Memberships (FK em orgs E users; deletar primeiro evita FK violation)
  if (orgIds.length > 0) {
    if (DRY_RUN) {
      const { count } = await admin
        .from('memberships_crmecoup')
        .select('id', { count: 'exact', head: true })
        .in('org_id', orgIds);
      counts.memberships = count || 0;
    } else {
      const { error, count } = await admin
        .from('memberships_crmecoup')
        .delete({ count: 'exact' })
        .in('org_id', orgIds);
      if (error) warn(`memberships delete: ${error.message}`);
      else counts.memberships = count || 0;
    }
  }

  // 2. Super admins (filtra pelos user_ids envolvidos)
  if (userIds.length > 0) {
    if (DRY_RUN) {
      const { count } = await admin
        .from('super_admins_crmecoup')
        .select('user_id', { count: 'exact', head: true })
        .in('user_id', userIds);
      counts.super_admins = count || 0;
    } else {
      const { error, count } = await admin
        .from('super_admins_crmecoup')
        .delete({ count: 'exact' })
        .in('user_id', userIds);
      if (error) warn(`super_admins delete: ${error.message}`);
      else counts.super_admins = count || 0;
    }
  }

  // 3. user_context (se existir; nao critico)
  if (userIds.length > 0) {
    if (DRY_RUN) {
      const { count } = await admin
        .from('user_context_crmecoup')
        .select('user_id', { count: 'exact', head: true })
        .in('user_id', userIds);
      counts.user_context = count || 0;
    } else {
      const { error, count } = await admin
        .from('user_context_crmecoup')
        .delete({ count: 'exact' })
        .in('user_id', userIds);
      // Tabela pode nao existir / nao ter dado; sem warn
      if (!error) counts.user_context = count || 0;
    }
  }

  // 4. Orgs (cascade limpa pipelines, contacts, deals, etc)
  //    Deletar FILHAS primeiro (parent_org_id FK); 2 passes resolvem hierarquia 2-niveis.
  if (orgIds.length > 0) {
    if (DRY_RUN) {
      const { count } = await admin
        .from('organizations_crmecoup')
        .select('id', { count: 'exact', head: true })
        .in('id', orgIds);
      counts.orgs = count || 0;
    } else {
      // Pass 1: deletar orgs com parent_org_id NOT NULL (end_customers)
      const { error: childErr, count: childCount } = await admin
        .from('organizations_crmecoup')
        .delete({ count: 'exact' })
        .in('id', orgIds)
        .not('parent_org_id', 'is', null);
      if (childErr) warn(`orgs (children) delete: ${childErr.message}`);
      else counts.orgs += childCount || 0;

      // Pass 2: deletar orgs restantes (resellers)
      const { error: parentErr, count: parentCount } = await admin
        .from('organizations_crmecoup')
        .delete({ count: 'exact' })
        .in('id', orgIds);
      if (parentErr) warn(`orgs (parents) delete: ${parentErr.message}`);
      else counts.orgs += parentCount || 0;
    }
  }

  // 5. Auth users (deleteUser e individual; sem batch API)
  for (const uid of userIds) {
    if (DRY_RUN) {
      counts.auth_users += 1;
      continue;
    }
    const { error } = await admin.auth.admin.deleteUser(uid);
    if (error) {
      // Idempotencia: "User not found" e ok
      if (!/not found|does not exist/i.test(error.message)) {
        warn(`deleteUser(${uid}): ${error.message}`);
      }
    } else {
      counts.auth_users += 1;
    }
  }

  return counts;
}

// ---------------------------------------------------------------------------
// Entrypoint
// ---------------------------------------------------------------------------
async function main() {
  const t0 = Date.now();
  log(`Teardown personas (modo=${ALL ? '--all (prefix)' : 'json'}${DRY_RUN ? ', --dry-run' : ''})`);

  let ids;
  if (ALL) {
    ids = await discoverByPrefix();
  } else {
    ids = await loadIdsFromJson();
    if (!ids) {
      log(`JSON ausente ou invalido em ${JSON_PATH} -- fallback para discovery por prefix.`);
      ids = await discoverByPrefix();
    } else {
      log(`Carregado JSON: prefix=${ids.prefix}, ${ids.orgIds.length} orgs, ${ids.userIds.length} users.`);
    }
  }

  if (ids.orgIds.length === 0 && ids.userIds.length === 0) {
    log('Nada a limpar. Banco ja esta limpo de fixtures pentest_matrix_.');
    log(`Tempo total: ${Date.now() - t0}ms`);
    return;
  }

  const counts = await performTeardown(ids);

  log('Resultado:');
  log(`  memberships : ${counts.memberships}`);
  log(`  super_admins: ${counts.super_admins}`);
  log(`  user_context: ${counts.user_context}`);
  log(`  orgs        : ${counts.orgs}`);
  log(`  auth_users  : ${counts.auth_users}`);

  // Remover JSON cache em modo default (nao em --all, nao em --dry-run)
  if (!DRY_RUN && !ALL && existsSync(JSON_PATH)) {
    try {
      await unlink(JSON_PATH);
      log(`Removido ${JSON_PATH}`);
    } catch (e) {
      warn(`falha ao remover ${JSON_PATH}: ${e.message}`);
    }
  }

  log(`Tempo total: ${Date.now() - t0}ms`);
}

main().catch((err) => {
  console.error(`FATAL: ${err.message}`);
  if (err.stack) console.error(err.stack);
  process.exit(1);
});
