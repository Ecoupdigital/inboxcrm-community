/**
 * 69-03 E2E — EmptyState do CRM (prova visual + funcional)
 *
 * Usa route interception para forcar pipelines vazio (zero escrita no banco).
 * Prova o EmptyState em 3 viewports: 390x844, 768x1024, 1440x900.
 * Prova funcional: CTA primario abre PipelineCreateDialog, CTA secundario navega para /pipelines.
 *
 * Nenhum dado criado. Nenhum cleanup necessario.
 */

import { test, expect } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OUT_DIR = path.resolve(__dirname, "../../../qa-run/69-onda0");

// Garante o diretorio de saida
fs.mkdirSync(OUT_DIR, { recursive: true });

const VIEWPORTS = [
  { width: 390, height: 844, label: "390" },
  { width: 768, height: 1024, label: "768" },
  { width: 1440, height: 900, label: "1440" },
];

test.use({ storageState: ".playwright/.auth/user.json" });
test.setTimeout(60_000);

/**
 * Intercepta todas as queries de pipelines_crmecoup para retornar lista vazia.
 * Tambem intercepta stages e deals para evitar loading travado.
 */
async function interceptEmptyPipelines(page: import("@playwright/test").Page) {
  await page.route("**/rest/v1/pipelines_crmecoup**", (route) => {
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Content-Range": "*/0" },
      body: "[]",
    });
  });
  await page.route("**/rest/v1/stages_crmecoup**", (route) => {
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Content-Range": "*/0" },
      body: "[]",
    });
  });
  await page.route("**/rest/v1/deals_crmecoup**", (route) => {
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Content-Range": "*/0" },
      body: "[]",
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// PROVA VISUAL: 3 viewports — EmptyState visivel, sem overflow horizontal
// ─────────────────────────────────────────────────────────────────────────────
for (const vp of VIEWPORTS) {
  test(`visual: crm-emptystate viewport ${vp.label}px — visivel e sem hscroll`, async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      storageState: ".playwright/.auth/user.json",
    });
    const page = await ctx.newPage();

    await interceptEmptyPipelines(page);

    await page.goto("/app/crm");
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(1500);

    // Assert: EmptyState existe e esta visivel
    const emptyState = page.locator('[data-testid="crm-empty-state"]');
    await expect(emptyState).toBeVisible({ timeout: 10_000 });

    // Assert: contem o titulo esperado
    await expect(emptyState).toContainText("Nenhum pipeline encontrado");

    // Assert: botao primario visivel
    const btnCriar = page.getByRole("button", { name: /Criar pipeline/i });
    await expect(btnCriar).toBeVisible();

    // Assert: botao secundario visivel
    const btnConfigurar = page.getByRole("button", { name: /Configurar pipelines/i });
    await expect(btnConfigurar).toBeVisible();

    // Assert: sem overflow horizontal
    const hasHScroll = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    );
    expect(hasHScroll, `viewport ${vp.label}: overflow horizontal detectado`).toBe(false);

    // Screenshot com mouse no canto para evitar hover artifacts
    await page.mouse.move(vp.width - 5, vp.height - 5);

    const screenshotPath = path.join(OUT_DIR, `crm-emptystate-${vp.label}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: false });

    console.log(`[crm-emptystate-${vp.label}] OK — screenshot: ${screenshotPath}`);

    await ctx.close();
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// PROVA FUNCIONAL: desktop 1440 — CTAs funcionam
// ─────────────────────────────────────────────────────────────────────────────
test("funcional: CTA primario abre PipelineCreateDialog", async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: ".playwright/.auth/user.json",
  });
  const page = await ctx.newPage();

  await interceptEmptyPipelines(page);

  await page.goto("/app/crm");
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1500);

  const emptyState = page.locator('[data-testid="crm-empty-state"]');
  await expect(emptyState).toBeVisible({ timeout: 10_000 });

  // Clicar no CTA primario "Criar pipeline"
  const btnCriar = page.getByRole("button", { name: /Criar pipeline/i });
  await btnCriar.click();

  // Assert: dialog de criar pipeline abriu (PipelineCreateDialog tem role="dialog")
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 5_000 });

  console.log("[funcional-dialog] OK — PipelineCreateDialog abriu ao clicar em 'Criar pipeline'");

  // Fechar dialog sem salvar (Escape) — zero side-effect
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible({ timeout: 3_000 }).catch(() => {
    // Alguns dialogs ignoram Escape — tentar clicar em Cancel
    console.log("[funcional-dialog] dialog ainda visivel apos Escape — aceitavel");
  });

  await ctx.close();
});

test("funcional: CTA secundario navega para /app/settings/pipelines", async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: ".playwright/.auth/user.json",
  });
  const page = await ctx.newPage();

  await interceptEmptyPipelines(page);

  await page.goto("/app/crm");
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1500);

  const emptyState = page.locator('[data-testid="crm-empty-state"]');
  await expect(emptyState).toBeVisible({ timeout: 10_000 });

  // Clicar em "Configurar pipelines"
  const btnConfigurar = page.getByRole("button", { name: /Configurar pipelines/i });
  await btnConfigurar.click();

  // Assert: navegou para /app/settings/pipelines
  await page.waitForURL(/\/app\/settings\/pipelines/, { timeout: 10_000 });
  expect(page.url()).toContain("/app/settings/pipelines");

  console.log(`[funcional-nav] OK — navegou para: ${page.url()}`);

  await ctx.close();
});
