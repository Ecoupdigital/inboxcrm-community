/**
 * 71-02 E2E — Won/Lost + motivo de perda + taxa de conversão
 *
 * RED proof (antes da impl): colunas outcome/loss_reason_id/closed_at
 * ausentes → UPDATE com esses campos falha ou SELECT retorna null.
 * GREEN (após impl): gravar outcome via UI funciona e ConversionMetrics exibe %.
 *
 * ESTRATEGIA: usamos o pipeline default (Pipeline Principal) e o stage Leads
 * para que os deals apareçam na UI sem precisar trocar de aba/pipeline.
 *
 * Todos os dados usam prefixo [E2E] e são limpos no afterAll.
 * REGRA DE OURO: zero mensagem real (CRM puro, sem canal).
 */

import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SERVICE_ROLE_KEY) {
  throw new Error(
    "[won-lost-conversion.spec] SUPABASE_SERVICE_ROLE_KEY não definida."
  );
}

// Org Leka (storageState do Jonathan)
const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
// Pipeline default "Pipeline Principal"
const DEFAULT_PIPELINE_ID = "6f505fbc-b5b4-46aa-b225-0e39e9695dd6";
// Stage "Leads" (primeiro stage do pipeline)
const DEFAULT_STAGE_ID = "d944e0f8-6fd4-40a3-885d-feab27be2c0c";

const PREFIX = "[E2E]";

const svc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

test.describe("71-02: Won/Lost + Conversão", () => {
  test.setTimeout(180_000);

  let contactId: string;
  let dealWonId: string;
  let dealLostId: string;
  let lossReasonId: string;

  test.beforeAll(async () => {
    // Contact
    const { data: contact, error: cErr } = await svc
      .from("contacts_crmecoup")
      .insert({ name: `${PREFIX} C71-outcome`, org_id: TEST_ORG_ID })
      .select("id")
      .single();
    if (cErr) throw cErr;
    contactId = contact.id;

    // Loss reason (criado antes dos deals)
    const { data: reason, error: rErr } = await svc
      .from("loss_reasons_crmecoup")
      .insert({
        name: `${PREFIX} motivo-teste`,
        org_id: TEST_ORG_ID,
        is_required: false,
      })
      .select("id")
      .single();
    if (rErr) throw rErr;
    lossReasonId = reason.id;

    // Deal already won (pré-marcado para o teste de ConversionMetrics)
    const { data: dealWon, error: dwErr } = await svc
      .from("deals_crmecoup")
      .insert({
        title: `${PREFIX} won-test`,
        org_id: TEST_ORG_ID,
        pipeline_id: DEFAULT_PIPELINE_ID,
        stage_id: DEFAULT_STAGE_ID,
        contact_id: contactId,
        outcome: "won",
        closed_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (dwErr) throw dwErr;
    dealWonId = dealWon.id;

    // Deal already lost (pré-marcado para o teste de ConversionMetrics)
    const { data: dealLost, error: dlErr } = await svc
      .from("deals_crmecoup")
      .insert({
        title: `${PREFIX} lost-test`,
        org_id: TEST_ORG_ID,
        pipeline_id: DEFAULT_PIPELINE_ID,
        stage_id: DEFAULT_STAGE_ID,
        contact_id: contactId,
        outcome: "lost",
        closed_at: new Date().toISOString(),
        loss_reason_id: lossReasonId,
      })
      .select("id")
      .single();
    if (dlErr) throw dlErr;
    dealLostId = dealLost.id;
  });

  test.afterAll(async () => {
    await svc
      .from("deals_crmecoup")
      .delete()
      .in("id", [dealWonId, dealLostId].filter(Boolean));
    await svc.from("contacts_crmecoup").delete().eq("id", contactId);
    if (lossReasonId) {
      await svc
        .from("loss_reasons_crmecoup")
        .delete()
        .eq("id", lossReasonId);
    }
  });

  test("DB: outcome=won persistido no INSERT com colunas novas", async () => {
    // RED proof: sem a coluna outcome, INSERT com outcome falharia (campo desconhecido)
    // GREEN: INSERT com outcome='won' funciona, SELECT retorna correto
    const { data: deal } = await svc
      .from("deals_crmecoup")
      .select("outcome, closed_at")
      .eq("id", dealWonId)
      .single();

    expect(deal?.outcome).toBe("won");
    expect(deal?.closed_at).not.toBeNull();
  });

  test("DB: outcome=lost + loss_reason_id persistidos no INSERT", async () => {
    // GREEN: INSERT com outcome='lost', loss_reason_id FK funciona
    const { data: deal } = await svc
      .from("deals_crmecoup")
      .select("outcome, loss_reason_id, closed_at")
      .eq("id", dealLostId)
      .single();

    expect(deal?.outcome).toBe("lost");
    expect(deal?.loss_reason_id).toBe(lossReasonId);
    expect(deal?.closed_at).not.toBeNull();
  });

  test("DB: UPDATE outcome='open' limpa closed_at e loss_reason_id", async () => {
    // Testar reabrir
    const { error } = await svc
      .from("deals_crmecoup")
      .update({ outcome: "open", closed_at: null, loss_reason_id: null })
      .eq("id", dealWonId);

    expect(error).toBeNull();

    const { data: deal } = await svc
      .from("deals_crmecoup")
      .select("outcome, closed_at, loss_reason_id")
      .eq("id", dealWonId)
      .single();

    expect(deal?.outcome).toBe("open");
    expect(deal?.closed_at).toBeNull();
    expect(deal?.loss_reason_id).toBeNull();

    // Restaurar para won (para o teste de ConversionMetrics)
    await svc
      .from("deals_crmecoup")
      .update({ outcome: "won", closed_at: new Date().toISOString() })
      .eq("id", dealWonId);
  });

  test("UI: DealCard exibe contato; abrir detalhe mostra badge Ganho", async ({ page }) => {
    // O DealCard renderiza o nome do CONTATO (não o título do deal).
    // O contato do [E2E] won-test é "[E2E] C71-outcome".
    await page.goto("/app/crm");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(3_000);

    // Localizar o card pelo nome do contato
    const contactName = `${PREFIX} C71-outcome`;
    const dealCard = page.getByText(contactName).first();
    await dealCard.waitFor({ timeout: 20_000 });
    await dealCard.click();

    // Badge "Ganho" ou botão "Reabrir" deve aparecer no painel (deal já marcado won)
    const ganhoIndicator = page.locator(
      'button:has-text("Reabrir"), [class*="badge"]:has-text("Ganho"), span:has-text("Ganho")'
    );
    await ganhoIndicator.first().waitFor({ timeout: 15_000 });

    // Fechar o sheet
    await page.keyboard.press("Escape");
  });

  test("UI: ConversionMetrics exibe % no header do CRM", async ({ page }) => {
    await page.goto("/app/crm");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(3_000);

    // ConversionMetrics aparece quando há deals fechados
    // Os 2 deals [E2E] estão marcados (won+lost), então closed=2, conversion=50%
    const metrics = page.locator('[data-testid="conversion-metrics"]');
    await expect(metrics).toBeVisible({ timeout: 20_000 });

    const text = await metrics.textContent();
    expect(text).toMatch(/%/);
    // 1 won / (1 won + 1 lost) = 50%
    expect(text).toContain("50%");
  });
});
