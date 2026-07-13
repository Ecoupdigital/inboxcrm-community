/* eslint-disable @typescript-eslint/no-explicit-any -- helpers/mocks de teste */
/**
 * 71-05 E2E — Produtos e Anexos do Deal (PERSISTÊNCIA)
 *
 * Prova que:
 *  - Produtos adicionados ao deal persistem em deal_products_crmecoup (reload mantém)
 *  - Anexos sobem ao bucket privado deal-attachments + metadata em deal_attachments_crmecoup
 *  - Reload mantém o anexo listado; remover apaga storage + row
 *
 * Todos os dados usam prefixo [E2E] e são limpos no próprio teste.
 * Login via storageState. Zero mensagem real (CRM puro).
 */

import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SERVICE_ROLE_KEY) {
  throw new Error(
    "[deal-products-attachments.spec] SUPABASE_SERVICE_ROLE_KEY não definida. " +
      "Carregue com: set -a; source tests/.env.test; set +a"
  );
}

// Org ativa no storageState: Leka (73573550-...)
const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const PREFIX = "[E2E]";

const svc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// ─────────────────────────────────────────────────────────────────────────────
// SPEC: Produtos persistem no deal
// ─────────────────────────────────────────────────────────────────────────────
test.describe("71-05 Spec A: produtos do deal persistem", () => {
  test.setTimeout(120_000);

  let pipelineId: string;
  let stageId: string;
  let contactId: string;
  let dealId: string;

  test.beforeAll(async () => {
    // Criar pipeline + stage + contato + deal [E2E]
    const { data: pipeline, error: pErr } = await svc
      .from("pipelines_crmecoup")
      .insert({ name: `${PREFIX} P71-prod`, org_id: TEST_ORG_ID, is_default: false })
      .select("id")
      .single();
    if (pErr) throw pErr;
    pipelineId = pipeline.id;

    const { data: stage, error: sErr } = await svc
      .from("stages_crmecoup")
      .insert({
        name: `${PREFIX} S71-prod`,
        pipeline_id: pipelineId,
        org_id: TEST_ORG_ID,
        position: 0,
        count_in_metrics: true,
      })
      .select("id")
      .single();
    if (sErr) throw sErr;
    stageId = stage.id;

    const { data: contact, error: cErr } = await svc
      .from("contacts_crmecoup")
      .insert({ name: `${PREFIX} C71-prod`, org_id: TEST_ORG_ID })
      .select("id")
      .single();
    if (cErr) throw cErr;
    contactId = contact.id;

    const { data: deal, error: dErr } = await svc
      .from("deals_crmecoup")
      .insert({
        title: `${PREFIX} prod-test`,
        org_id: TEST_ORG_ID,
        pipeline_id: pipelineId,
        stage_id: stageId,
        contact_id: contactId,
      })
      .select("id")
      .single();
    if (dErr) throw dErr;
    dealId = deal.id;
  });

  test.afterAll(async () => {
    // Cleanup completo (ordem: dependentes primeiro)
    await svc.from("deal_products_crmecoup").delete().eq("deal_id", dealId);
    await svc.from("deals_crmecoup").delete().eq("id", dealId);
    await svc.from("contacts_crmecoup").delete().eq("id", contactId);
    await svc.from("stages_crmecoup").delete().eq("pipeline_id", pipelineId);
    await svc.from("pipelines_crmecoup").delete().eq("id", pipelineId);
  });

  test("adicionar produto no deal e verificar persistência após reload", async ({ page }) => {
    // Navegar ao CRM
    await page.goto("/app/crm");
    await page.waitForLoadState("networkidle");

    // Navegar para o pipeline [E2E] P71-prod (aba de pipeline)
    const pipelineTab = page.locator(`[role="tab"]:has-text("P71-prod"), button:has-text("P71-prod")`).first();
    if (await pipelineTab.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await pipelineTab.click();
      await page.waitForTimeout(800);
    }

    // Mudar para vista lista se disponível
    await page.waitForTimeout(1_000);
    const listBtn = page.locator('button:has-text("Lista")').first();
    if (await listBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await listBtn.click();
      await page.waitForTimeout(800);
    }

    // Clicar na linha do deal
    const dealRow = page.locator(`tr:has-text("${PREFIX} prod-test")`).first();
    await expect(dealRow).toBeVisible({ timeout: 15_000 });
    await dealRow.click();

    // Aguardar o sheet/panel de detalhe abrir
    const sheet = page.locator('[role="dialog"], [data-testid="deal-detail-sheet"]').first();
    await expect(sheet).toBeVisible({ timeout: 10_000 });

    // Clicar na aba Produtos
    await page.click('button[role="tab"]:has-text("Produtos"), [role="tab"]:has-text("Produtos")');
    await page.waitForTimeout(300);

    // Clicar em "Adicionar produto"
    await page.click('button:has-text("Adicionar produto")');
    await page.waitForTimeout(500);

    // Preencher o nome do produto e aguardar a linha aparecer
    const nameInputs = page.locator('input[placeholder="Nome do produto"]');
    const nameInput = nameInputs.last();
    await expect(nameInput).toBeVisible({ timeout: 5_000 });
    await nameInput.fill(`${PREFIX} item`);
    await nameInput.press("Tab"); // dispara onBlur -> persiste no banco

    // Quantidade = 2
    const qtyInputs = page.locator('input[type="number"][id*="product-qty"]');
    const qtyInput = qtyInputs.last();
    if (await qtyInput.isVisible()) {
      await qtyInput.fill("2");
      await qtyInput.press("Tab");
    }

    // Valor = 10
    const priceInputs = page.locator('input[type="number"][id*="product-price"]');
    const priceInput = priceInputs.last();
    if (await priceInput.isVisible()) {
      await priceInput.fill("10");
      await priceInput.press("Tab");
    }

    // Aguardar o onBlur persistir
    await page.waitForTimeout(1_000);

    // ASSERT DB: row em deal_products_crmecoup
    const { data: products, error: dbErr } = await svc
      .from("deal_products_crmecoup")
      .select("*")
      .eq("deal_id", dealId)
      .ilike("name", `${PREFIX}%`);

    expect(dbErr).toBeNull();
    expect(products).not.toBeNull();
    expect(products!.length).toBeGreaterThanOrEqual(1);

    const product = products![0];
    expect(product.quantity).toBe(2);
    expect(Number(product.unit_price)).toBe(10);

    // RELOAD e verificar que o produto ainda aparece (persistiu)
    await page.reload();
    await page.waitForLoadState("networkidle");

    // Navegar para o pipeline [E2E] P71-prod novamente
    const pipelineTab2 = page.locator(`[role="tab"]:has-text("P71-prod"), button:has-text("P71-prod")`).first();
    if (await pipelineTab2.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await pipelineTab2.click();
      await page.waitForTimeout(800);
    }

    // Garantir vista lista (pode ter voltado ao kanban no reload)
    // Esperar o CRM carregar completamente antes de mudar a vista
    await page.waitForTimeout(1_000);
    const listBtn2 = page.locator('button:has-text("Lista")').first();
    if (await listBtn2.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await listBtn2.click();
      await page.waitForTimeout(1_000);
    }

    // Reabrir o deal
    const dealRow2 = page.locator(`tr:has-text("${PREFIX} prod-test")`).first();
    await expect(dealRow2).toBeVisible({ timeout: 15_000 });
    await dealRow2.click();

    const sheet2 = page.locator('[role="dialog"], [data-testid="deal-detail-sheet"]').first();
    await expect(sheet2).toBeVisible({ timeout: 10_000 });

    await page.click('button[role="tab"]:has-text("Produtos"), [role="tab"]:has-text("Produtos")');
    await page.waitForTimeout(500);

    // O produto deve estar visível após o reload
    await expect(page.locator(`input[value="${PREFIX} item"], input[placeholder="Nome do produto"]`).first()).toBeVisible({ timeout: 5_000 });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SPEC: Anexos sobem ao bucket Storage e persistem
// ─────────────────────────────────────────────────────────────────────────────
test.describe("71-05 Spec B: anexos do deal sobem ao Storage e persistem", () => {
  test.setTimeout(180_000);

  let pipelineId: string;
  let stageId: string;
  let contactId: string;
  let dealId: string;
  let tmpFilePath: string;

  test.beforeAll(async () => {
    // Criar fixtures
    const { data: pipeline, error: pErr } = await svc
      .from("pipelines_crmecoup")
      .insert({ name: `${PREFIX} P71-att`, org_id: TEST_ORG_ID, is_default: false })
      .select("id")
      .single();
    if (pErr) throw pErr;
    pipelineId = pipeline.id;

    const { data: stage, error: sErr } = await svc
      .from("stages_crmecoup")
      .insert({
        name: `${PREFIX} S71-att`,
        pipeline_id: pipelineId,
        org_id: TEST_ORG_ID,
        position: 0,
        count_in_metrics: true,
      })
      .select("id")
      .single();
    if (sErr) throw sErr;
    stageId = stage.id;

    const { data: contact, error: cErr } = await svc
      .from("contacts_crmecoup")
      .insert({ name: `${PREFIX} C71-att`, org_id: TEST_ORG_ID })
      .select("id")
      .single();
    if (cErr) throw cErr;
    contactId = contact.id;

    const { data: deal, error: dErr } = await svc
      .from("deals_crmecoup")
      .insert({
        title: `${PREFIX} att-test`,
        org_id: TEST_ORG_ID,
        pipeline_id: pipelineId,
        stage_id: stageId,
        contact_id: contactId,
      })
      .select("id")
      .single();
    if (dErr) throw dErr;
    dealId = deal.id;

    // Criar arquivo temporário para upload
    tmpFilePath = path.join(os.tmpdir(), `[E2E].txt`);
    fs.writeFileSync(tmpFilePath, "[E2E] arquivo de teste — fase 71-05");
  });

  test.afterAll(async () => {
    // Limpar arquivo temp
    try { fs.unlinkSync(tmpFilePath); } catch { /* ignore */ }

    // Limpar objetos do Storage na pasta da org/deal
    try {
      const { data: storageList } = await svc.storage
        .from("deal-attachments")
        .list(`${TEST_ORG_ID}/${dealId}`);
      if (storageList && storageList.length > 0) {
        const paths = storageList.map((f: any) => `${TEST_ORG_ID}/${dealId}/${f.name}`);
        await svc.storage.from("deal-attachments").remove(paths);
      }
    } catch { /* ignore */ }

    // Limpar metadata
    await svc.from("deal_attachments_crmecoup").delete().eq("deal_id", dealId);
    await svc.from("deals_crmecoup").delete().eq("id", dealId);
    await svc.from("contacts_crmecoup").delete().eq("id", contactId);
    await svc.from("stages_crmecoup").delete().eq("pipeline_id", pipelineId);
    await svc.from("pipelines_crmecoup").delete().eq("id", pipelineId);
  });

  test("upload de anexo ao deal — persiste no Storage e na DB após reload", async ({ page }) => {
    // Navegar ao CRM
    await page.goto("/app/crm");
    await page.waitForLoadState("networkidle");

    // Navegar para o pipeline [E2E] P71-att (aba de pipeline)
    const pipelineTab = page.locator(`[role="tab"]:has-text("P71-att"), button:has-text("P71-att")`).first();
    if (await pipelineTab.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await pipelineTab.click();
      await page.waitForTimeout(800);
    }

    // Vista lista para facilitar encontrar o deal
    await page.waitForTimeout(1_000);
    const listBtn = page.locator('button:has-text("Lista")').first();
    if (await listBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await listBtn.click();
      await page.waitForTimeout(800);
    }

    // Clicar no deal
    const dealRow = page.locator(`tr:has-text("${PREFIX} att-test")`).first();
    await expect(dealRow).toBeVisible({ timeout: 15_000 });
    await dealRow.click();

    const sheet = page.locator('[role="dialog"]').first();
    await expect(sheet).toBeVisible({ timeout: 10_000 });

    // Aba Anexos
    await page.click('[role="tab"]:has-text("Anexos")');
    await page.waitForTimeout(300);

    // Upload do arquivo via input hidden
    const fileInput = page.locator('input[type="file"]#file-upload');
    await expect(fileInput).toBeAttached({ timeout: 5_000 });
    await fileInput.setInputFiles(tmpFilePath);

    // Aguardar upload completar (loading spinner desaparece)
    await expect(page.locator('text=Enviando...')).toBeVisible({ timeout: 10_000 }).catch(() => {});
    await expect(page.locator('text=Enviando...')).not.toBeVisible({ timeout: 30_000 });

    // Toast de confirmação
    await page.waitForTimeout(1_000);

    // ASSERT DB: row em deal_attachments_crmecoup
    const { data: dbAtts, error: dbErr } = await svc
      .from("deal_attachments_crmecoup")
      .select("*")
      .eq("deal_id", dealId);

    expect(dbErr).toBeNull();
    expect(dbAtts).not.toBeNull();
    expect(dbAtts!.length).toBeGreaterThanOrEqual(1);

    const att = dbAtts![0];
    expect(att.file_name).toContain("[E2E]");
    expect(att.storage_path).toContain(TEST_ORG_ID);
    expect(att.storage_path).toContain(dealId);

    // ASSERT Storage: objeto existe no bucket
    const { data: storageList, error: storageErr } = await svc.storage
      .from("deal-attachments")
      .list(`${TEST_ORG_ID}/${dealId}`);

    expect(storageErr).toBeNull();
    expect(storageList).not.toBeNull();
    expect(storageList!.length).toBeGreaterThanOrEqual(1);

    const storagePath = att.storage_path;
    console.log(`[71-05] Objeto no Storage: ${storagePath}`);

    // RELOAD e verificar que o anexo ainda está listado
    await page.reload();
    await page.waitForLoadState("networkidle");

    // Navegar para o pipeline [E2E] P71-att novamente
    const pipelineTab2 = page.locator(`[role="tab"]:has-text("P71-att"), button:has-text("P71-att")`).first();
    if (await pipelineTab2.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await pipelineTab2.click();
      await page.waitForTimeout(800);
    }

    // Vista lista (garantir modo lista no reload)
    await page.waitForTimeout(1_000);
    const listBtn2 = page.locator('button:has-text("Lista")').first();
    if (await listBtn2.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await listBtn2.click();
      await page.waitForTimeout(1_000);
    }

    // Reabrir o deal
    const dealRow2 = page.locator(`tr:has-text("${PREFIX} att-test")`).first();
    await expect(dealRow2).toBeVisible({ timeout: 15_000 });
    await dealRow2.click();

    const sheet2 = page.locator('[role="dialog"]').first();
    await expect(sheet2).toBeVisible({ timeout: 10_000 });

    await page.click('[role="tab"]:has-text("Anexos")');
    await page.waitForTimeout(500);

    // O arquivo deve aparecer listado após reload
    await expect(page.locator('text=[E2E]').first()).toBeVisible({ timeout: 10_000 });

    // REMOVER o anexo pela UI
    const removeBtn = page.locator(`[aria-label*="Remover arquivo"]`).first();
    await expect(removeBtn).toBeVisible({ timeout: 5_000 });
    await removeBtn.click();
    await page.waitForTimeout(1_500);

    // ASSERT: row e objeto foram removidos
    const { data: afterDelete } = await svc
      .from("deal_attachments_crmecoup")
      .select("id")
      .eq("id", att.id);

    expect(afterDelete).toHaveLength(0);

    // Assert Storage: objeto deve ter sido removido
    const { data: afterStorageList } = await svc.storage
      .from("deal-attachments")
      .list(`${TEST_ORG_ID}/${dealId}`);

    const stillExists = (afterStorageList ?? []).some((f: any) =>
      att.storage_path.endsWith(f.name)
    );
    expect(stillExists).toBe(false);
  });
});
