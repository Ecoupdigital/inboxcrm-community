#!/usr/bin/env node
// scripts/standalone/bootstrap-instance.mjs
//
// Bootstrap de uma instância standalone: cria (ou reaproveita) o usuário
// admin via Supabase Admin API e roda scripts/standalone/bootstrap-org.sql
// (org + membership owner + pipeline default) via psql.
//
// Uso:
//   node scripts/standalone/bootstrap-instance.mjs --dry-run   # so imprime o plano, nao toca em nada
//   node scripts/standalone/bootstrap-instance.mjs             # roda de verdade
//
// Env vars obrigatórias (nenhum default; nenhuma sensível é logada):
//   BOOTSTRAP_SUPABASE_URL      URL do projeto Supabase (ex: https://xxxx.supabase.co)
//   BOOTSTRAP_SERVICE_ROLE_KEY  service_role key do projeto (Admin API)
//   BOOTSTRAP_DB_URL            connection string do Postgres (psql -f bootstrap-org.sql)
//   BOOTSTRAP_ADMIN_EMAIL       email do usuário admin a criar/reaproveitar
//   BOOTSTRAP_ADMIN_PASSWORD    senha do usuário admin (só usada na criação)
//   BOOTSTRAP_ORG_NAME          nome da organização a criar/reaproveitar

import { createClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const REQUIRED_ENVS = [
  'BOOTSTRAP_SUPABASE_URL',
  'BOOTSTRAP_SERVICE_ROLE_KEY',
  'BOOTSTRAP_DB_URL',
  'BOOTSTRAP_ADMIN_EMAIL',
  'BOOTSTRAP_ADMIN_PASSWORD',
  'BOOTSTRAP_ORG_NAME',
];

const isDryRun = process.argv.includes('--dry-run');

if (isDryRun) {
  console.log('[dry-run] Plano de execução (nenhuma chamada real será feita, nenhuma env de credencial é lida neste modo):');
  console.log('[dry-run] 1. Validar envs obrigatórias:', REQUIRED_ENVS.join(', '));
  console.log('[dry-run] 2. supabase.auth.admin.createUser({ email: BOOTSTRAP_ADMIN_EMAIL, password: BOOTSTRAP_ADMIN_PASSWORD, email_confirm: true })');
  console.log('[dry-run]    -> se já existir (422 / "already been registered"), auth.admin.listUsers() paginado e filtra por email');
  console.log('[dry-run] 3. psql "$BOOTSTRAP_DB_URL" -v ON_ERROR_STOP=1 -v org_name=<BOOTSTRAP_ORG_NAME> -v admin_user_id=<id do passo 2> -f scripts/standalone/bootstrap-org.sql');
  console.log('[dry-run] 4. Verificação final via supabase-js (service role): SELECT org / membership owner / pipeline default');
  console.log('[dry-run] 5. Print de resumo com IDs (nunca com service key/senha/db url)');
  process.exit(0);
}

const missing = REQUIRED_ENVS.filter((k) => !process.env[k]);
if (missing.length > 0) {
  console.error('Erro: variáveis de ambiente obrigatórias faltando:');
  for (const k of missing) console.error(`  - ${k}`);
  console.error('\nDefina todas antes de rodar (sem --dry-run). Veja o cabeçalho deste arquivo para o que cada uma significa.');
  process.exit(1);
}

const {
  BOOTSTRAP_SUPABASE_URL: supabaseUrl,
  BOOTSTRAP_SERVICE_ROLE_KEY: serviceKey,
  BOOTSTRAP_DB_URL: dbUrl,
  BOOTSTRAP_ADMIN_EMAIL: adminEmail,
  BOOTSTRAP_ADMIN_PASSWORD: adminPassword,
  BOOTSTRAP_ORG_NAME: orgName,
} = process.env;

const admin = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function getOrCreateAdminUser() {
  const { data, error } = await admin.auth.admin.createUser({
    email: adminEmail,
    password: adminPassword,
    email_confirm: true,
  });

  if (!error) {
    console.log(`Usuário admin criado: ${data.user.email} (${data.user.id})`);
    return data.user.id;
  }

  const alreadyExists =
    error.status === 422 || /already been registered|already exists/i.test(error.message ?? '');
  if (!alreadyExists) {
    console.error(`Erro ao criar usuário admin: ${error.message}`);
    process.exit(1);
  }

  console.log('Usuário admin já existe, buscando id por email em listUsers()...');
  let page = 1;
  const perPage = 200;
  for (;;) {
    const { data: listData, error: listError } = await admin.auth.admin.listUsers({ page, perPage });
    if (listError) {
      console.error(`Erro ao listar usuários: ${listError.message}`);
      process.exit(1);
    }
    const found = listData.users.find((u) => u.email?.toLowerCase() === adminEmail.toLowerCase());
    if (found) return found.id;
    if (listData.users.length < perPage) break;
    page += 1;
  }

  console.error(`Erro: usuário ${adminEmail} indicado como já-existente pela Admin API, mas não encontrado em listUsers().`);
  process.exit(1);
}

function runBootstrapSql(adminUserId) {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const sqlPath = path.join(scriptDir, 'bootstrap-org.sql');
  const escapedOrgName = orgName.replaceAll("'", "''");

  console.log('Rodando bootstrap-org.sql via psql...');
  execFileSync(
    'psql',
    [
      dbUrl,
      '-v', 'ON_ERROR_STOP=1',
      '-v', `org_name='${escapedOrgName}'`,
      '-v', `admin_user_id='${adminUserId}'`,
      '-f', sqlPath,
    ],
    { stdio: 'inherit' }
  );
}

async function verifyResult(adminUserId) {
  const { data: org, error: orgError } = await admin
    .from('organizations_crmecoup')
    .select('id, name')
    .eq('name', orgName)
    .maybeSingle();
  if (orgError || !org) {
    console.error(`Erro na verificação final: organização não encontrada (${orgError?.message ?? 'sem dados'})`);
    process.exit(1);
  }

  const { data: membership, error: membershipError } = await admin
    .from('memberships_crmecoup')
    .select('id, role')
    .eq('org_id', org.id)
    .eq('user_id', adminUserId)
    .maybeSingle();
  if (membershipError || !membership || membership.role !== 'owner') {
    console.error(`Erro na verificação final: membership owner não encontrada (${membershipError?.message ?? 'sem dados'})`);
    process.exit(1);
  }

  const { data: pipeline, error: pipelineError } = await admin
    .from('pipelines_crmecoup')
    .select('id, name')
    .eq('org_id', org.id)
    .eq('is_default', true)
    .maybeSingle();
  if (pipelineError || !pipeline) {
    console.error(`Erro na verificação final: pipeline default não encontrada (${pipelineError?.message ?? 'sem dados'})`);
    process.exit(1);
  }

  console.log('\nResumo:');
  console.log(`  org_id: ${org.id} (${org.name})`);
  console.log(`  membership: ${membership.id} (role=owner)`);
  console.log(`  pipeline_id: ${pipeline.id} (${pipeline.name})`);
}

const adminUserId = await getOrCreateAdminUser();
runBootstrapSql(adminUserId);
await verifyResult(adminUserId);

console.log(`\nBootstrap OK. Login: ${adminEmail} no frontend desta instância.`);
