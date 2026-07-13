/**
 * 69-02 E2E — Undo no delete de contato (soft-delete 10s)
 *
 * Prova FUNCIONAL + VISUAL do useUndoableAction no delete de contato.
 * Regra de ouro: zero mensagem real; só contatos [E2E]; cleanup total no afterAll.
 *
 * Viewports: 390 (mobile), 768 (tablet), 1440 (desktop).
 */

import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SERVICE_ROLE_KEY) {
  throw new Error(
    "[contact-undo.spec] SUPABASE_SERVICE_ROLE_KEY não definida. " +
      "Carregue com: set -a; source tests/.env.test; set +a"
  );
}

// Org ativa no storageState (Leka)
const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const PREFIX = "[E2E]";

const svc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// Ids de todos os contatos criados nesta spec (para cleanup global)
const createdContactIds: string[] = [];

async function createE2EContact(suffix: string): Promise<{ id: string; name: string }> {
  // Nome UNICO (timestamp + random): o beforeEach roda por teste e a busca do
  // helper precisa isolar EXATAMENTE 1 contato pra o empty-state apos delete ser
  // confiavel. Nome nao-unico fazia a busca casar duplicatas de runs anteriores.
  const name = `${PREFIX} ${suffix} ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const { data, error } = await svc
    .from("contacts_crmecoup")
    .insert({ name, org_id: TEST_ORG_ID })
    .select("id")
    .single();
  if (error) throw error;
  createdContactIds.push(data.id);
  return { id: data.id, name };
}

async function contactExists(id: string): Promise<boolean> {
  const { data } = await svc
    .from("contacts_crmecoup")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  return data !== null;
}

async function deleteContactSafe(id: string): Promise<void> {
  try {
    await svc.from("contacts_crmecoup").delete().eq("id", id);
  } catch {
    // best-effort
  }
}

/**
 * Navega para /app/contacts, busca o contato e aciona o delete via menu dropdown.
 * O card tem 3 buttons: 0=MoreVertical (menu), 1=tag, 2=nova atividade.
 * O menu abre items: editar, iniciar conversa, ver detalhes, excluir.
 */
async function openContactDeleteDialog(page: Page, contactName: string): Promise<void> {
  await page.goto("/app/contacts");
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(2000);

  // Buscar o contato pela parte após [E2E]
  const searchTerm = contactName.replace(`${PREFIX} `, "");
  const searchInput = page.getByPlaceholder(/buscar|search|nome|contato/i).first();
  if (await searchInput.isVisible({ timeout: 5000 }).catch(() => false)) {
    await searchInput.fill(searchTerm);
    await page.waitForTimeout(1500);
  }

  // Verificar se contato apareceu
  const contactText = page.getByText(contactName).first();
  if (!(await contactText.isVisible({ timeout: 8000 }).catch(() => false))) {
    throw new Error(
      `[contact-undo] Contato '${contactName}' não encontrado. Org: ${TEST_ORG_ID}`
    );
  }

  // Localizar o card pai do contato
  const cardEl = contactText.locator(
    "xpath=ancestor::div[contains(@class,'card') or contains(@class,'Card')][1]"
  );

  // Clicar no PRIMEIRO botão do card (MoreVertical - três pontinhos)
  const moreBtn = cardEl.getByRole("button").first();
  await expect(moreBtn).toBeVisible({ timeout: 5000 });
  await moreBtn.click();
  await page.waitForTimeout(600);

  // Clicar em "excluir" no menu dropdown
  const excluirItem = page.getByRole("menuitem", { name: /excluir/i }).first();
  await expect(excluirItem).toBeVisible({ timeout: 5000 });
  await excluirItem.click();
  await page.waitForTimeout(1000);
}

/** Confirma o AlertDialog de delete digitando o nome exato do contato. */
async function confirmDeleteDialog(page: Page, contactName: string): Promise<void> {
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible({ timeout: 8000 });

  const confirmInput = dialog.locator("input#delete-contact-confirm");
  await expect(confirmInput).toBeVisible({ timeout: 5000 });

  // Digitar nome exato para habilitar o botão
  await confirmInput.fill(contactName);
  const deleteBtn = dialog.getByRole("button", { name: /excluir contato/i });
  await expect(deleteBtn).toBeEnabled({ timeout: 3000 });
  await deleteBtn.click();
}

// Cleanup global após todos os testes
test.afterAll(async () => {
  for (const id of createdContactIds) {
    await deleteContactSafe(id);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// SPEC 1: undo cancela o delete (banco intacto)
// ─────────────────────────────────────────────────────────────────────────────

test.describe("69-02 Spec 1: undo cancela o delete dentro de 10s", () => {
  test.setTimeout(90_000);

  let contactId: string;
  let contactName: string;

  test.beforeAll(async () => {
    const created = await createE2EContact("Undo69Main");
    contactId = created.id;
    contactName = created.name;
  });

  test("contato some da lista, toast Desfazer aparece, undo re-mostra e banco intacto", async ({
    page,
  }) => {
    await openContactDeleteDialog(page, contactName);
    await confirmDeleteDialog(page, contactName);

    // Aguardar a transição (dialog fecha, toast aparece)
    await page.waitForTimeout(1000);

    // Toast "Desfazer" deve aparecer
    const undoBtn = page.getByRole("button", { name: /desfazer/i }).first();
    await expect(undoBtn).toBeVisible({ timeout: 8000 });

    // O contato não deve estar visível na LISTA agora (filtro otimista pendingDeleteIds).
    // Importante: o texto pode aparecer no toast — verificamos especificamente a lista de cards.
    // Se a lista exibe "Nenhum contato encontrado", o filtro funcionou.
    const emptyState = page.getByText(/nenhum contato encontrado/i).first();
    await expect(emptyState).toBeVisible({ timeout: 5000 });

    // Clicar Desfazer dentro dos 10s
    await undoBtn.click();
    await page.waitForTimeout(1500);

    // Assert UI: toast de "Exclusão desfeita" aparece
    const undoneToast = page.getByText(/exclusão desfeita/i).first();
    await expect(undoneToast).toBeVisible({ timeout: 8000 });

    // Rebuscar o contato para confirmar que voltou
    const searchInput = page.getByPlaceholder(/buscar|search|nome|contato/i).first();
    if (await searchInput.isVisible({ timeout: 2000 }).catch(() => false)) {
      await searchInput.fill("");
      await searchInput.fill(contactName.replace(`${PREFIX} `, ""));
      await page.waitForTimeout(1500);
    }
    await expect(page.getByText(contactName).first()).toBeVisible({ timeout: 8000 });

    // Assert DB (prova do soft-delete): contato AINDA existe no banco
    const exists = await contactExists(contactId);
    expect(exists, "banco: contato deve existir após undo (soft-delete prova)").toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SPEC 2: capturas visuais em 3 viewports (toast Desfazer visível)
// ─────────────────────────────────────────────────────────────────────────────

const VIEWPORTS = [
  { width: 390, height: 844, name: "mobile" },
  { width: 768, height: 1024, name: "tablet" },
  { width: 1440, height: 900, name: "desktop" },
] as const;

test.describe("69-02 Spec 2: capturas visuais toast Desfazer (3 viewports)", () => {
  test.setTimeout(120_000);

  for (const vp of VIEWPORTS) {
    test(`captura toast Desfazer em ${vp.width}x${vp.height} (${vp.name})`, async ({
      browser,
    }) => {
      const created = await createE2EContact(`Undo69Cap${vp.name}`);

      // Criar contexto com viewport customizado
      const context = await browser.newContext({
        storageState: ".playwright/.auth/user.json",
        viewport: { width: vp.width, height: vp.height },
      });
      const page = await context.newPage();

      try {
        await openContactDeleteDialog(page, created.name);
        await confirmDeleteDialog(page, created.name);
        await page.waitForTimeout(800);

        // Esperar o toast Desfazer
        const undoBtn = page.getByRole("button", { name: /desfazer/i }).first();
        await expect(undoBtn).toBeVisible({ timeout: 8000 });

        // Mover mouse pro canto para evitar hover artifacts
        await page.mouse.move(vp.width - 5, vp.height - 5);
        await page.waitForTimeout(300);

        // Captura visual
        await page.screenshot({
          path: `tests/e2e/69-onda0/contact-undo-${vp.width}.png`,
          fullPage: false,
        });

        // Clicar Desfazer para manter o banco intacto
        await undoBtn.click();
        await page.waitForTimeout(500);

        // Assert DB: contato ainda existe após undo
        const exists = await contactExists(created.id);
        expect(exists, `${vp.name}: banco intacto após undo`).toBe(true);
      } finally {
        await context.close();
      }
    });
  }
});
