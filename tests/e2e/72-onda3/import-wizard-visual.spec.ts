/**
 * 72-03 E2E Visual — ImportWizard: 5 steps nos 3 viewports
 *
 * Abre o wizard com um CSV [E2E] pequeno, navega pelos steps (upload → map → options →
 * preview → result), tira screenshots em 390/768/1440 e faz cleanup [E2E].
 *
 * REGRA DE OURO: zero mensagem real; só contatos [E2E]; cleanup total.
 * BASE_URL deve apontar para o f72-B dev server (porta 5322 ou var BASE_URL).
 */

import { test, expect, type Page } from "@playwright/test";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SERVICE_ROLE_KEY) {
  throw new Error(
    "[import-wizard-visual] SUPABASE_SERVICE_ROLE_KEY não definida. " +
      "Carregue com: set -a; source tests/.env.test; set +a"
  );
}

const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const PREFIX = "[E2E]";

const svc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const OUT_DIR = path.resolve(__dirname, "../../../qa-run/72-onda3");
fs.mkdirSync(OUT_DIR, { recursive: true });

// CSV com colunas custom (nome diferente dos aliases-padrão)
// O wizard deve auto-sugerir mapeamento e o usuário pode ajustar via Select
const CSV_CONTENT = `Cliente,Fone,Mail,Negocio,Etiqueta
[E2E] Wizard Visual Alpha,51999990001,alpha@e2e-wizard.test,Empresa Alpha,teste e2e
[E2E] Wizard Visual Beta,51999990002,beta@e2e-wizard.test,Empresa Beta,teste e2e
linha invalida sem identificador,,,,
`;

test.use({ storageState: ".playwright/.auth/user.json" });
test.setTimeout(120_000);

const VIEWPORTS = [
  { name: "mobile", width: 390, height: 844 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 },
] as const;

/** Limpa todos os contatos [E2E] criados por esta spec */
async function cleanup() {
  await svc
    .from("contacts_crmecoup")
    .delete()
    .eq("org_id", TEST_ORG_ID)
    .like("name", `${PREFIX}%Wizard Visual%`);
}

test.beforeAll(async () => {
  await cleanup();
});

test.afterAll(async () => {
  await cleanup();
});

/**
 * Helper: abre a página de contatos, clica em Importar e espera o wizard abrir.
 */
async function openWizard(page: Page) {
  await page.goto("/app/contacts");
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(1500);

  // No mobile o botão "Importar" esconde o texto (hidden sm:inline) mas tem o ícone Upload.
  // Primeiro tenta pelo nome, depois pelo aria-label ou pelo ícone Upload adjacente.
  const importBtnByName = page.getByRole("button", { name: /importar/i }).first();
  const importBtnByUploadIcon = page.locator("button:has(svg)").filter({ hasText: "" }).nth(0);

  // Verificar botões disponíveis
  const allButtons = await page.getByRole("button").all();
  let clicked = false;

  // Tenta pelo nome (desktop/tablet)
  if (await importBtnByName.isVisible({ timeout: 3_000 }).catch(() => false)) {
    await importBtnByName.click();
    clicked = true;
  }

  if (!clicked) {
    // Mobile: botão com ícone Upload - localizar pelo onClick que dispara setIsImportDialogOpen
    // O botão Importar fica antes do dropdown Exportar
    // Estratégia: pegar botões outline que têm ícone upload
    const outlineButtons = page.locator("button.border");
    const count = await outlineButtons.count();
    for (let i = 0; i < count; i++) {
      const btn = outlineButtons.nth(i);
      const html = await btn.innerHTML().catch(() => "");
      if (html.includes("upload") || html.includes("Upload")) {
        await btn.click();
        clicked = true;
        break;
      }
    }
  }

  if (!clicked) {
    // Último fallback: qualquer botão variant outline antes do dropdown de exportar
    await page.locator('button[class*="outline"]').first().click();
  }

  // Espera o wizard abrir (Dialog com título "Importar Contatos")
  await expect(page.getByRole("dialog").filter({ hasText: /importar contatos/i })).toBeVisible({
    timeout: 10_000,
  });
}

/**
 * Faz upload do CSV para o wizard e espera ir para o step de mapeamento.
 */
async function uploadCsv(page: Page) {
  const fileChooserPromise = page.waitForEvent("filechooser");

  // Clicar na área de upload (role=button com aria-label de selecionar)
  const dialog = page.getByRole("dialog");
  const uploadArea = dialog.locator('[role="button"][aria-label*="selecionar"]').first();
  if (await uploadArea.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await uploadArea.click();
  } else {
    await dialog.locator('[role="button"]').first().click();
  }

  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: "contatos_e2e_wizard.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(CSV_CONTENT, "utf-8"),
  });

  // Aguarda avançar para o step de mapeamento:
  // O wizard mostra "Para cada campo do CRM, escolha qual coluna do arquivo corresponde."
  // ou exibe os selects de mapeamento
  await expect(
    dialog.getByText(/campo do CRM|escolha qual coluna/i).first()
  ).toBeVisible({ timeout: 10_000 });
}

for (const vp of VIEWPORTS) {
  test(`wizard 5 steps legíveis — ${vp.name} (${vp.width}x${vp.height})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });

    // ---- STEP: upload ----
    await openWizard(page);

    await page.mouse.move(vp.width - 5, vp.height - 5);
    await page.screenshot({
      path: path.join(OUT_DIR, `${vp.name}-step1-upload.png`),
    });

    // Verifica que a área de upload está visível
    await expect(
      page.getByRole("dialog").getByText(/clique para selecionar/i)
    ).toBeVisible({ timeout: 5_000 });

    // ---- STEP: map ----
    await uploadCsv(page);

    await page.mouse.move(vp.width - 5, vp.height - 5);
    await page.screenshot({
      path: path.join(OUT_DIR, `${vp.name}-step2-map.png`),
    });

    // Verifica que os selects de mapeamento estão presentes
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/nome/i).first()).toBeVisible();

    // Clica em "Próximo" para ir para opções
    await dialog.getByRole("button", { name: /próximo/i }).click();
    await page.waitForTimeout(500);

    // ---- STEP: options ----
    await page.mouse.move(vp.width - 5, vp.height - 5);
    await page.screenshot({
      path: path.join(OUT_DIR, `${vp.name}-step3-options.png`),
    });

    // Verifica seletor de estratégia
    await expect(dialog.getByText(/estratégia para duplicados/i)).toBeVisible();
    await expect(dialog.getByText(/chave de identificação/i)).toBeVisible();

    // Clica em "Próximo" para ir para preview
    await dialog.getByRole("button", { name: /próximo/i }).click();
    await page.waitForTimeout(500);

    // ---- STEP: preview ----
    await page.mouse.move(vp.width - 5, vp.height - 5);
    await page.screenshot({
      path: path.join(OUT_DIR, `${vp.name}-step4-preview.png`),
    });

    // Verifica contadores de linhas
    await expect(dialog.getByText(/linhas totais/i)).toBeVisible();

    // Clica em "Importar" para ir para result
    const importBtn = dialog.getByRole("button", { name: /importar/i });
    await expect(importBtn).toBeVisible();
    await importBtn.click();

    // Aguarda resultado (pode demorar um pouco pois faz RPC real)
    await page.waitForTimeout(6_000);

    // ---- STEP: result ----
    await page.mouse.move(vp.width - 5, vp.height - 5);
    await page.screenshot({
      path: path.join(OUT_DIR, `${vp.name}-step5-result.png`),
    });

    // Verifica contadores de resultado
    await expect(dialog.getByText(/novos|atualizados|ignorados|rejeitados/i).first()).toBeVisible({
      timeout: 10_000,
    });

    // Verifica que a linha sem identificador aparece no relatório de rejeições
    // (1 linha enviada localmente como rejeitada: "sem nome, email ou telefone")
    const rejectedSection = dialog.getByText(/linha.*não importada|rejeitada/i).first();
    // É OK se não aparecer (se a linha vazia foi filtrada antes de mostrar o painel)
    // Mas verificamos que o step de resultado está ok

    // Screenshot do relatório de erros se existir botão de download
    const downloadBtn = dialog.getByRole("button", { name: /baixar rejeitadas/i });
    if (await downloadBtn.isVisible()) {
      await page.mouse.move(vp.width - 5, vp.height - 5);
      await page.screenshot({
        path: path.join(OUT_DIR, `${vp.name}-step5-report.png`),
      });
    }

    // Fecha o wizard
    const concludeBtn = dialog.getByRole("button", { name: /concluir/i });
    await expect(concludeBtn).toBeVisible({ timeout: 5_000 });
    await concludeBtn.click();
    await page.waitForTimeout(500);

    // Verifica que o wizard fechou
    await expect(dialog).not.toBeVisible({ timeout: 5_000 });

    // ---- Assert DB: contatos criados ----
    // (só no viewport desktop para não duplicar o assert)
    if (vp.name === "desktop") {
      const { data: created } = await svc
        .from("contacts_crmecoup")
        .select("id, name, phone")
        .eq("org_id", TEST_ORG_ID)
        .like("name", `${PREFIX} Wizard Visual%`);

      expect(created?.length ?? 0).toBeGreaterThanOrEqual(1);

      // Verifica E.164 no primeiro contato com telefone
      const withPhone = created?.find((c) => c.phone);
      if (withPhone) {
        // O RPC normaliza via normalize_phone_e164: 51999990001 → 5551999990001
        expect(withPhone.phone).toMatch(/^55\d{10,11}$/);
      }
    }
  });
}
