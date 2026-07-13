#!/usr/bin/env node
/**
 * tests/utils/cleanup.mjs
 *
 * Lista (e opcionalmente apaga) tudo criado pelos testes E2E.
 * Busca por prefixo `[E2E]` em todos os campos `name`/`title` de:
 *   - deals, contacts, campaigns, automations, message_templates,
 *     knowledge_base, tags, canned_responses, custom_fields, ai_agents
 *
 * Por padrão é DRY-RUN: só lista. Use --delete pra apagar de verdade.
 * Sempre pede confirmação (Y/n) antes de apagar.
 */
import { createClient } from "@supabase/supabase-js";
import readline from "node:readline/promises";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const __dir = dirname(fileURLToPath(import.meta.url));
const envPath = join(__dir, "..", ".env.test");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      let v = m[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      process.env[m[1]] = v;
    }
  }
}

const {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  E2E_PREFIX = "[E2E]",
} = process.env;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("❌ Falta SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY em tests/.env.test");
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const TABLES = [
  { name: "deals_crmecoup",             field: "title" },
  { name: "contacts_crmecoup",          field: "name" },
  { name: "campaigns_crmecoup",         field: "name" },
  { name: "automations_crmecoup",       field: "name" },
  { name: "message_templates_crmecoup", field: "name" },
  { name: "knowledge_base_crmecoup",    field: "title" },
  { name: "tags_crmecoup",              field: "name" },
  { name: "canned_responses_crmecoup",  field: "shortcut" },
  { name: "custom_fields_crmecoup",     field: "name" },
  { name: "ai_agents_crmecoup",         field: "name" },
  { name: "lists_crmecoup",             field: "name" },
];

async function scan() {
  const found = [];
  for (const t of TABLES) {
    const { data, error } = await admin
      .from(t.name)
      .select(`id, ${t.field}, created_at, org_id`)
      .like(t.field, `${E2E_PREFIX}%`);
    if (error) {
      console.error(`  ⚠️  ${t.name}: ${error.message}`);
      continue;
    }
    if (data?.length) {
      found.push({ table: t.name, field: t.field, rows: data });
    }
  }
  return found;
}

async function confirm(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ans = (await rl.question(`${q} (y/N) `)).trim().toLowerCase();
  rl.close();
  return ans === "y" || ans === "yes";
}

async function main() {
  const shouldDelete = process.argv.includes("--delete");
  console.log(`🔍 Procurando objetos com prefixo "${E2E_PREFIX}"...\n`);

  const found = await scan();
  if (!found.length) {
    console.log("✅ Nada encontrado. Sistema limpo.");
    return;
  }

  let total = 0;
  for (const f of found) {
    console.log(`📋 ${f.table} (${f.rows.length}):`);
    for (const r of f.rows) {
      console.log(`    ${r.id}  ${r[f.field]}  (${r.created_at})`);
    }
    total += f.rows.length;
  }
  console.log(`\nTotal: ${total} objetos.`);

  if (!shouldDelete) {
    console.log('\nℹ️  Dry-run. Pra apagar: node tests/utils/cleanup.mjs --delete');
    return;
  }

  if (!(await confirm(`\n⚠️  Apagar TODOS os ${total} objetos acima?`))) {
    console.log("Cancelado.");
    return;
  }

  for (const f of found) {
    const ids = f.rows.map((r) => r.id);
    const { error } = await admin.from(f.table).delete().in("id", ids);
    if (error) console.error(`  ✗ ${f.table}: ${error.message}`);
    else console.log(`  ✓ ${f.table}: ${ids.length} apagados`);
  }
  console.log("\n✅ Cleanup concluído.");
}

main().catch((e) => {
  console.error("❌", e);
  process.exit(1);
});
