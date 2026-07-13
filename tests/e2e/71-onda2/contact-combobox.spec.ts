/* eslint-disable @typescript-eslint/no-explicit-any -- helpers/mocks de teste */
/**
 * 71-05 E2E — ContactCombobox busca server-side no DealForm
 *
 * Prova que:
 *  - O combobox de contato no DealForm faz busca server-side (não carrega todos)
 *  - Digitar parte do nome [E2E] ct- filtra resultados (máx 20)
 *  - Selecionar um contato e criar o deal persiste o contact_id correto no DB
 *
 * Setup: garantir >25 contatos [E2E] ct-NN para forçar o caso "muitos contatos".
 * Cleanup: deal [E2E] + contatos [E2E] criados.
 * Zero mensagem real (CRM puro).
 */

import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SERVICE_ROLE_KEY) {
  throw new Error(
    "[contact-combobox.spec] SUPABASE_SERVICE_ROLE_KEY não definida. " +
      "Carregue com: set -a; source tests/.env.test; set +a"
  );
}

const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const PREFIX = "[E2E]";
const CONTACT_PREFIX = `${PREFIX} ct-`;
const NUM_CONTACTS = 28; // > 25 para garantir que o Select normal falharia com cap

const svc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

test.describe("71-05 Spec C: ContactCombobox busca server-side", () => {
  test.setTimeout(180_000);

  let contactIds: string[] = [];
  let pipelineId: string;
  let stageId: string;
  let dealId: string | null = null;
  let selectedContactId: string | null = null;

  test.beforeAll(async () => {
    // Criar pipeline e stage para o Novo Deal
    const { data: pipeline, error: pErr } = await svc
      .from("pipelines_crmecoup")
      .insert({ name: `${PREFIX} P71-combo`, org_id: TEST_ORG_ID, is_default: false })
      .select("id")
      .single();
    if (pErr) throw pErr;
    pipelineId = pipeline.id;

    const { data: stage, error: sErr } = await svc
      .from("stages_crmecoup")
      .insert({
        name: `${PREFIX} S71-combo`,
        pipeline_id: pipelineId,
        org_id: TEST_ORG_ID,
        position: 0,
        count_in_metrics: true,
      })
      .select("id")
      .single();
    if (sErr) throw sErr;
    stageId = stage.id;

    // Criar >25 contatos [E2E] ct-NN para forçar limite do combobox
    const contacts = Array.from({ length: NUM_CONTACTS }, (_, i) => ({
      name: `${CONTACT_PREFIX}${String(i + 1).padStart(2, "0")}`,
      org_id: TEST_ORG_ID,
    }));

    const { data: created, error: cErr } = await svc
      .from("contacts_crmecoup")
      .insert(contacts)
      .select("id, name");
    if (cErr) throw cErr;

    contactIds = (created ?? []).map((c: any) => c.id);
    console.log(`[71-05] Criados ${contactIds.length} contatos [E2E]`);
  });

  test.afterAll(async () => {
    // Cleanup deal [E2E] se criado
    if (dealId) {
      await svc.from("deals_crmecoup").delete().eq("id", dealId);
    }

    // Cleanup contatos [E2E]
    if (contactIds.length > 0) {
      await svc.from("contacts_crmecoup").delete().in("id", contactIds);
    }

    // Cleanup pipeline/stage
    await svc.from("stages_crmecoup").delete().eq("pipeline_id", pipelineId);
    await svc.from("pipelines_crmecoup").delete().eq("id", pipelineId);
  });

  test("combobox de contato faz busca server-side e vincula contato no deal", async ({ page }) => {
    await page.goto("/app/crm");
    await page.waitForLoadState("networkidle");

    // Mudar para pipeline [E2E] P71-combo se houver múltiplos pipelines
    // (a UI pode mostrar tabs quando há vários pipelines)
    const pipelineTab = page.locator(`[role="tab"]:has-text("${PREFIX} P71-combo")`);
    if (await pipelineTab.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await pipelineTab.click();
      await page.waitForTimeout(500);
    }

    // Abrir "Novo Deal"
    const newDealBtn = page.locator('button:has-text("Novo Deal"), button:has-text("novo deal")').first();
    await expect(newDealBtn).toBeVisible({ timeout: 10_000 });
    await newDealBtn.click();

    // Aguardar o dialog de novo deal abrir
    const dialog = page.locator('[role="dialog"]').first();
    await expect(dialog).toBeVisible({ timeout: 10_000 });

    // Verificar que o combobox de contato está presente (não o Select antigo)
    const combobox = page.locator('[data-testid="contact-combobox"]');
    await expect(combobox).toBeVisible({ timeout: 5_000 });

    // Clicar para abrir o combobox
    await combobox.click();

    // Aguardar o popover abrir e mostrar o campo de busca
    const searchInput = page.locator('input[placeholder="Buscar contato..."]');
    await expect(searchInput).toBeVisible({ timeout: 5_000 });

    // Digitar parte do prefixo [E2E] ct-
    await searchInput.fill("[E2E] ct-");
    // Aguardar debounce + resposta do banco
    await page.waitForTimeout(600);

    // Deve aparecer resultados (máx 20)
    const items = page.locator('[role="option"], [cmdk-item]');
    const count = await items.count();
    console.log(`[71-05] Resultados do combobox: ${count}`);
    expect(count).toBeGreaterThanOrEqual(1);
    expect(count).toBeLessThanOrEqual(20); // range(0,19) = máx 20

    // Selecionar o primeiro resultado
    const firstItem = items.first();
    const selectedText = await firstItem.innerText();
    await firstItem.click();
    await page.waitForTimeout(300);

    // O combobox deve mostrar o contato selecionado (não "Selecione um contato")
    await expect(combobox).not.toContainText("Selecione um contato");

    // Preencher o título (obrigatório)
    const titleInput = page.locator('input[placeholder*="Empresa ABC"], input[id*="title"]').first();
    await titleInput.fill(`${PREFIX} deal-combo`);

    // Stage é obrigatório - selecionar o primeiro disponível
    const stageSelect = page.locator('[id*="stage_id"]').first();
    // Se já tem value (pre-selecionado), OK; se não, selecionar
    // O formulário já pre-seleciona stages[0] no reset

    // Submeter o form
    const submitBtn = page.locator('button[type="submit"]:has-text("criar deal"), button:has-text("criar deal")').first();
    await expect(submitBtn).toBeVisible({ timeout: 5_000 });
    await submitBtn.click();

    // Aguardar o dialog fechar (submit com sucesso)
    await expect(dialog).not.toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(500);

    // ASSERT DB: deal foi criado com o contact_id correto
    const { data: deals, error: dealErr } = await svc
      .from("deals_crmecoup")
      .select("id, contact_id, title")
      .eq("org_id", TEST_ORG_ID)
      .ilike("title", `${PREFIX} deal-combo`);

    expect(dealErr).toBeNull();
    expect(deals).not.toBeNull();
    expect(deals!.length).toBeGreaterThanOrEqual(1);

    const deal = deals![0];
    dealId = deal.id;

    // contact_id deve ser um dos nossos [E2E]
    expect(contactIds).toContain(deal.contact_id);
    selectedContactId = deal.contact_id;

    console.log(`[71-05] Deal criado: ${dealId}, contact_id: ${selectedContactId}`);
  });
});
