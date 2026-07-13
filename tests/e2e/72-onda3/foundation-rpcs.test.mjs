/**
 * 72-01 — Smoke de RPCs de fundacao via node --test (sem Playwright UI)
 * Usa service-role diretamente. Nao precisa de dev server.
 *
 * Uso: node --test tests/e2e/72-onda3/foundation-rpcs.test.mjs
 */

import { createClient } from "@supabase/supabase-js";
import { test, after, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dir = dirname(fileURLToPath(import.meta.url));

// Carregar .env.test manualmente
function loadEnv() {
  try {
    const envPath = resolve(__dir, "../../.env.test");
    const lines = readFileSync(envPath, "utf8").split("\n");
    for (const line of lines) {
      const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    // ignora se nao encontrar
  }
}
loadEnv();

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SERVICE_ROLE_KEY) {
  throw new Error(
    "[72-onda3] SUPABASE_SERVICE_ROLE_KEY nao definida. " +
      "Execute: set -a; source tests/.env.test; set +a; node --test ..."
  );
}

const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const PREFIX = "[E2E]";

const svc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const cleanupContactIds = [];
const cleanupDealIds = [];
const cleanupConvIds = [];
const cleanupTagIds = [];

async function createContact(suffix, extra = {}) {
  const name = `${PREFIX} ${suffix}`;
  const { data, error } = await svc
    .from("contacts_crmecoup")
    .insert({ name, org_id: TEST_ORG_ID, ...extra })
    .select("id")
    .single();
  if (error) throw new Error(`createContact: ${error.message}`);
  cleanupContactIds.push(data.id);
  return data.id;
}

after(async () => {
  if (cleanupConvIds.length > 0) {
    await svc.from("conversations_crmecoup").delete().in("id", cleanupConvIds);
  }
  if (cleanupDealIds.length > 0) {
    await svc.from("deals_crmecoup").delete().in("id", cleanupDealIds);
  }
  if (cleanupTagIds.length > 0) {
    await svc.from("tags_crmecoup").delete().in("id", cleanupTagIds);
  }
  if (cleanupContactIds.length > 0) {
    await svc
      .from("contacts_crmecoup")
      .delete()
      .in("id", cleanupContactIds);
  }
});

// ---------------------------------------------------------------------------
// 1. normalize_phone_e164
// ---------------------------------------------------------------------------

describe("normalize_phone_e164", () => {
  test("(51) 99999-9999 retorna 5551999999999", async () => {
    const { data, error } = await svc.rpc("normalize_phone_e164", {
      p_raw: "(51) 99999-9999",
    });
    assert.ifError(error);
    assert.equal(data, "5551999999999");
  });

  test("ja-E164 sem '+' passa intacto", async () => {
    const { data, error } = await svc.rpc("normalize_phone_e164", {
      p_raw: "5551999999999",
    });
    assert.ifError(error);
    assert.equal(data, "5551999999999");
  });

  test("+55 51 99999-9999 com '+' retorna 5551999999999", async () => {
    const { data, error } = await svc.rpc("normalize_phone_e164", {
      p_raw: "+55 51 99999-9999",
    });
    assert.ifError(error);
    assert.equal(data, "5551999999999");
  });

  test("idempotente: normalize(normalize(x)) === normalize(x)", async () => {
    const { data: d1 } = await svc.rpc("normalize_phone_e164", {
      p_raw: "(51) 99999-9999",
    });
    const { data: d2 } = await svc.rpc("normalize_phone_e164", { p_raw: d1 });
    assert.equal(d1, d2);
  });
});

// ---------------------------------------------------------------------------
// 2. search_contacts
// ---------------------------------------------------------------------------

describe("search_contacts", () => {
  test("retorna {total, rows} e pagina", async () => {
    const id1 = await createContact("SearchA-72Fundacao");
    const id2 = await createContact("SearchB-72Fundacao");

    const { data: res, error } = await svc.rpc("search_contacts", {
      p_org_id: TEST_ORG_ID,
      p_search: null,
      p_limit: 5,
      p_offset: 0,
    });
    assert.ifError(error);
    assert.ok(typeof res.total === "number", "total deve ser number");
    assert.ok(res.total >= 2, "total deve ser >= 2");
    assert.ok(Array.isArray(res.rows), "rows deve ser array");

    void id1; void id2;
  });

  test("busca por substring retorna contatos correspondentes", async () => {
    const uniqueSuffix = `72Fund-${Date.now()}`;
    const id = await createContact(`SearchExact-${uniqueSuffix}`);

    const { data: res, error } = await svc.rpc("search_contacts", {
      p_org_id: TEST_ORG_ID,
      p_search: uniqueSuffix,
      p_limit: 10,
      p_offset: 0,
    });
    assert.ifError(error);
    assert.ok(
      res.rows.some((r) => r.id === id),
      `contato ${id} deveria estar em rows`
    );

    void id;
  });

  test("paginacao limit=1 retorna exatamente 1 linha", async () => {
    await createContact("SearchPag1-72Fundacao");
    await createContact("SearchPag2-72Fundacao");

    const { data: res, error } = await svc.rpc("search_contacts", {
      p_org_id: TEST_ORG_ID,
      p_search: "SearchPag",
      p_limit: 1,
      p_offset: 0,
    });
    assert.ifError(error);
    assert.equal(res.rows.length, 1);
  });
});

// ---------------------------------------------------------------------------
// 3. merge_contacts
// ---------------------------------------------------------------------------

describe("merge_contacts", () => {
  test("reaponta deal e conversation de B para A e deleta B", async () => {
    const keepId = await createContact("MergeKeep-72Fund", {
      phone: "5599000000011",
    });
    const removeId = await createContact("MergeRemove-72Fund", {
      phone: "5599000000012",
    });

    // Buscar pipeline e stage reais
    const { data: pipeline, error: pErr } = await svc
      .from("pipelines_crmecoup")
      .select("id")
      .eq("org_id", TEST_ORG_ID)
      .limit(1)
      .single();
    assert.ifError(pErr);

    const { data: stage, error: sErr } = await svc
      .from("stages_crmecoup")
      .select("id")
      .eq("pipeline_id", pipeline.id)
      .limit(1)
      .single();
    assert.ifError(sErr);

    // Deal em removeId (coluna e 'title', nao 'name')
    const { data: deal, error: dErr } = await svc
      .from("deals_crmecoup")
      .insert({
        org_id: TEST_ORG_ID,
        contact_id: removeId,
        pipeline_id: pipeline.id,
        stage_id: stage.id,
        title: `${PREFIX} merge-deal-72`,
      })
      .select("id")
      .single();
    assert.ifError(dErr);
    cleanupDealIds.push(deal.id);

    // Conversa em removeId
    const { data: conv, error: cErr } = await svc
      .from("conversations_crmecoup")
      .insert({
        org_id: TEST_ORG_ID,
        contact_id: removeId,
        status: "open",
      })
      .select("id")
      .single();
    assert.ifError(cErr);
    cleanupConvIds.push(conv.id);

    // Executar merge
    const { data: merged, error: mErr } = await svc.rpc("merge_contacts", {
      p_org_id: TEST_ORG_ID,
      p_keep_id: keepId,
      p_remove_id: removeId,
    });
    assert.ifError(mErr);
    assert.equal(merged.merged_into, keepId);
    assert.equal(merged.removed, removeId);

    // Deal reaponta para keepId
    const { data: dealAfter } = await svc
      .from("deals_crmecoup")
      .select("contact_id")
      .eq("id", deal.id)
      .single();
    assert.equal(dealAfter.contact_id, keepId);

    // Conversa reaponta para keepId
    const { data: convAfter } = await svc
      .from("conversations_crmecoup")
      .select("contact_id")
      .eq("id", conv.id)
      .single();
    assert.equal(convAfter.contact_id, keepId);

    // removeId nao existe mais
    const { data: gone } = await svc
      .from("contacts_crmecoup")
      .select("id")
      .eq("id", removeId)
      .maybeSingle();
    assert.equal(gone, null, "contato B deveria ter sido deletado");

    // Remover removeId do cleanup (ja deletado pelo merge)
    const idx = cleanupContactIds.indexOf(removeId);
    if (idx > -1) cleanupContactIds.splice(idx, 1);
  });
});

// ---------------------------------------------------------------------------
// 4. import_contacts_batch_v2
// ---------------------------------------------------------------------------

describe("import_contacts_batch_v2", () => {
  test("strategy=skip com phone duplicado retorna skipped=1", async () => {
    const phone = `5551900001${Date.now().toString().slice(-4)}`;
    await createContact("ImportV2-Dup-72", { phone });

    // Supabase-js serializa automaticamente arrays/objetos para jsonb
    const { data: r, error } = await svc.rpc("import_contacts_batch_v2", {
      rows: [{ org_id: TEST_ORG_ID, name: `${PREFIX} Skipped`, phone }],
      p_strategy: "skip",
      p_dedup_key: "phone",
    });
    assert.ifError(error);
    assert.equal(r.skipped, 1);
    assert.equal(r.updated, 0);
    assert.equal(r.inserted, 0);
  });

  test("strategy=replace atualiza o contato existente", async () => {
    const phone = `5551900002${Date.now().toString().slice(-4)}`;
    const existId = await createContact("ImportV2-ToReplace-72", { phone });

    const { data: r, error } = await svc.rpc("import_contacts_batch_v2", {
      rows: [{ org_id: TEST_ORG_ID, name: `${PREFIX} Replaced-72`, phone }],
      p_strategy: "replace",
      p_dedup_key: "phone",
    });
    assert.ifError(error);
    assert.equal(r.updated, 1);

    const { data: c } = await svc
      .from("contacts_crmecoup")
      .select("name")
      .eq("id", existId)
      .single();
    assert.ok(c.name.includes("Replaced"), "nome deveria ter sido substituido");
  });

  test("linha sem nome/email/phone retorna rejected com reason legivel", async () => {
    const { data: r, error } = await svc.rpc("import_contacts_batch_v2", {
      rows: [{ org_id: TEST_ORG_ID }],
      p_strategy: "update",
      p_dedup_key: "phone",
    });
    assert.ifError(error);
    assert.equal(r.errors, 1);
    assert.equal(r.rejected.length, 1);
    assert.equal(r.rejected[0].row_index, 0);
    assert.ok(
      r.rejected[0].reason.includes("sem nome"),
      `reason deveria conter 'sem nome', recebeu: ${r.rejected[0].reason}`
    );
  });

  test("dedup_key=email com contato novo insere", async () => {
    const email = `e2e-72-${Date.now()}@test.invalid`;

    const { data: r, error } = await svc.rpc("import_contacts_batch_v2", {
      rows: [{ org_id: TEST_ORG_ID, name: `${PREFIX} EmailDedup-72`, email }],
      p_strategy: "update",
      p_dedup_key: "email",
    });
    assert.ifError(error);
    assert.equal(r.inserted, 1);

    // Registrar para cleanup
    const { data: nc } = await svc
      .from("contacts_crmecoup")
      .select("id")
      .eq("org_id", TEST_ORG_ID)
      .eq("email", email)
      .single();
    if (nc) cleanupContactIds.push(nc.id);
  });
});
