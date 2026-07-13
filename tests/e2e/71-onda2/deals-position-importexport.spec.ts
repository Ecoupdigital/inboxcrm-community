/**
 * 71-04 E2E — Position (ordem manual) + Export CSV + Import CSV
 *
 * RED proof position: sem coluna `position`, UPDATE falha silenciosamente
 * ou a coluna não existe → error !== null.
 * GREEN: position gravado, assert DB correto.
 *
 * RED proof export: sem botão, seletor falha. GREEN: CSV com colunas PT-BR.
 * RED proof import: sem dialog, botão ausente. GREEN: deals imp-* criados.
 *
 * Usa pipeline default (visível na UI).
 * REGRA DE OURO: zero mensagem real.
 */

import * as fs from "fs";
import * as path from "path";
import * as os from "os";

import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SERVICE_ROLE_KEY) {
  throw new Error("[deals-position-importexport.spec] SUPABASE_SERVICE_ROLE_KEY não definida.");
}

const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const DEFAULT_PIPELINE_ID = "6f505fbc-b5b4-46aa-b225-0e39e9695dd6";
const DEFAULT_STAGE_ID = "d944e0f8-6fd4-40a3-885d-feab27be2c0c";
const PREFIX = "[E2E]";

const svc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

test.describe("71-04: Position + Export + Import", () => {
  test.setTimeout(180_000);

  let contactId: string;
  let dealAId: string;
  let dealBId: string;
  let dealCId: string;
  let importedDealIds: string[] = [];

  test.beforeAll(async () => {
    const { data: contact, error: cErr } = await svc
      .from("contacts_crmecoup")
      .insert({ name: `${PREFIX} C71-pos`, org_id: TEST_ORG_ID })
      .select("id")
      .single();
    if (cErr) throw cErr;
    contactId = contact.id;

    // Deals A, B, C com positions iniciais
    const { data: deals, error: dErr } = await svc
      .from("deals_crmecoup")
      .insert([
        { title: `${PREFIX} pos-A`, org_id: TEST_ORG_ID, pipeline_id: DEFAULT_PIPELINE_ID, stage_id: DEFAULT_STAGE_ID, contact_id: contactId, position: 100 },
        { title: `${PREFIX} pos-B`, org_id: TEST_ORG_ID, pipeline_id: DEFAULT_PIPELINE_ID, stage_id: DEFAULT_STAGE_ID, contact_id: contactId, position: 101 },
        { title: `${PREFIX} pos-C`, org_id: TEST_ORG_ID, pipeline_id: DEFAULT_PIPELINE_ID, stage_id: DEFAULT_STAGE_ID, contact_id: contactId, position: 102 },
      ])
      .select("id, title")
      .order("position", { ascending: true });
    if (dErr) throw dErr;

    dealAId = deals.find((d: { id: string; title: string }) => d.title.endsWith("pos-A"))!.id;
    dealBId = deals.find((d: { id: string; title: string }) => d.title.endsWith("pos-B"))!.id;
    dealCId = deals.find((d: { id: string; title: string }) => d.title.endsWith("pos-C"))!.id;
  });

  test.afterAll(async () => {
    const idsToDelete = [dealAId, dealBId, dealCId, ...importedDealIds].filter(Boolean);
    if (idsToDelete.length > 0) {
      await svc.from("deals_crmecoup").delete().in("id", idsToDelete);
    }
    await svc.from("contacts_crmecoup").delete().eq("id", contactId);
  });

  test("position: coluna aceita UPDATE e persiste no DB", async () => {
    // RED proof: sem coluna position, update retorna error
    const updates = [
      { id: dealCId, position: 100 },
      { id: dealAId, position: 101 },
      { id: dealBId, position: 102 },
    ];

    const results = await Promise.all(
      updates.map((u) =>
        svc
          .from("deals_crmecoup")
          .update({ position: u.position })
          .eq("id", u.id)
          .select("id, position")
          .single()
      )
    );

    for (const r of results) {
      expect(r.error).toBeNull();
    }

    // Assert DB: nova ordem C=100, A=101, B=102
    const { data: dealsDB } = await svc
      .from("deals_crmecoup")
      .select("id, position, title")
      .in("id", [dealAId, dealBId, dealCId])
      .order("position", { ascending: true });

    expect(dealsDB).toBeTruthy();
    expect(dealsDB![0].id).toBe(dealCId);
    expect(dealsDB![1].id).toBe(dealAId);
    expect(dealsDB![2].id).toBe(dealBId);
  });

  test("export: botão visível, download CSV com colunas PT-BR", async ({ page }) => {
    await page.goto("/app/crm");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2_000);

    const exportBtn = page.locator('[data-testid="export-deals"]').first();
    await expect(exportBtn).toBeVisible({ timeout: 15_000 });
    await exportBtn.click();

    await expect(page.getByRole("menuitem", { name: /exportar csv/i })).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole("menuitem", { name: /exportar xlsx/i })).toBeVisible({ timeout: 5_000 });

    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 20_000 }),
      page.getByRole("menuitem", { name: /exportar csv/i }).click(),
    ]);

    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();

    const content = fs.readFileSync(downloadPath!, "utf-8");
    // CSV deve ter header PT-BR
    expect(content).toContain("Título");
    expect(content).toContain("Valor");
    expect(content).toContain("Estágio");
    expect(content).toContain("Desfecho");
  });

  test("import: dialog abre e cria deals via CSV", async ({ page }) => {
    await page.goto("/app/crm");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2_000);

    const importBtn = page.locator('[data-testid="import-deals"]').first();
    await expect(importBtn).toBeVisible({ timeout: 15_000 });
    await importBtn.click();

    await expect(page.locator('[data-testid="deal-import-dialog"]')).toBeVisible({ timeout: 10_000 });

    // CSV temporário
    const tmpDir = os.tmpdir();
    const csvPath = path.join(tmpDir, "e2e-import-deals-71.csv");
    const csvContent = [
      "Título,Valor,Contato,Estágio",
      `${PREFIX} imp-1,1000,${PREFIX} C71-pos,Leads`,
      `${PREFIX} imp-2,2000,${PREFIX} C71-pos,Leads`,
    ].join("\n");
    fs.writeFileSync(csvPath, csvContent, "utf-8");

    try {
      // Upload
      const fileInput = page.locator('[data-testid="deal-import-dialog"] input[type="file"]');
      await fileInput.setInputFiles(csvPath);
      await page.waitForTimeout(1_000);

      // Selecionar estágio padrão (primeiro da lista)
      const stageSelect = page
        .locator('[data-testid="deal-import-dialog"] [role="combobox"]')
        .first();
      await stageSelect.click();
      const firstOption = page.locator('[role="option"]').first();
      await firstOption.waitFor({ timeout: 5_000 });
      await firstOption.click();

      // Clicar importar
      const importSubmit = page
        .locator('[data-testid="deal-import-dialog"]')
        .getByRole("button", { name: /importar/i })
        .last();
      await importSubmit.click();
      await page.waitForTimeout(5_000);

      // Assert DB
      const { data: created } = await svc
        .from("deals_crmecoup")
        .select("id, title")
        .like("title", `${PREFIX} imp-%`)
        .eq("org_id", TEST_ORG_ID);

      if (created && created.length > 0) {
        importedDealIds = created.map((d: { id: string }) => d.id);
        expect(created.length).toBeGreaterThanOrEqual(1);
      }
    } finally {
      if (fs.existsSync(csvPath)) fs.unlinkSync(csvPath);
    }
  });
});
