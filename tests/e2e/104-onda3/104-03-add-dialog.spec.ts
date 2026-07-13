/**
 * 104-03-add-dialog.spec.ts
 * Prova visual do AddElementDialog reescrito (modal central por categoria,
 * Fase 104 Onda 3) + paridade da busca na AutomationSidebar. Padrão de
 * tests/e2e/68-visual-spots.spec.ts: sem assertion de pixel, apenas
 * screenshot de evidência + asserts de comportamento/DOM.
 *
 * Pré-requisito: dev server em BASE_URL (padrão 127.0.0.1:8082) e sessão
 * autenticada em .playwright/.auth/user.json (auth.setup roda como project
 * dependency e exige E2E_EMAIL/E2E_PASSWORD no ambiente).
 */
import { test, expect, type Page, type Browser } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUT_DIR = path.resolve(__dirname, '../../../qa-run/104-onda3');

test.use({ storageState: '.playwright/.auth/user.json' });
test.setTimeout(60_000);

let automationId: string | null = null;
let automationCreatedByThisSpec = false;

function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e?.message || e}`));
  return errors;
}

const AUTOMATION_NAME = '[E2E] 104-03 dialog';

// Automação PRÓPRIA deste spec por NOME exato (mesmo padrão de 104-03c/104-04): reusar
// "a primeira automação qualquer" da org (comportamento anterior) pegava um automation
// real/antigo da conta de teste, cheio de nós acumulados de outras fases — canvas denso
// o bastante pra sobrepor cards e travar clique no botão "Adicionar X" (intercepted pointer
// events). Uma automação dedicada nasce só com o trigger, sem esse ruído.
test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const page = await browser.newPage({ storageState: '.playwright/.auth/user.json' });
  await page.goto('/app/automations');
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  expect(page.url(), '104-03 setup: redirecionou para login').not.toContain('/login');

  const existing = page.locator('.card-hud').filter({ hasText: AUTOMATION_NAME });
  if ((await existing.count()) > 0) {
    await existing.first().click();
  } else {
    await page.getByRole('button', { name: /nova automação/i }).click();
    await page.locator('#name').fill(AUTOMATION_NAME);
    await page.getByRole('button', { name: /criar automação/i }).click();
    automationCreatedByThisSpec = true;
  }
  await page.waitForURL(/\/app\/automations\/[a-f0-9-]+/i, { timeout: 15_000 });

  automationId = page.url().match(/\/app\/automations\/([a-f0-9-]+)/i)?.[1] ?? null;
  await page.close();
});

test.afterAll(async ({ browser }: { browser: Browser }) => {
  if (!automationCreatedByThisSpec || !automationId) return;
  const page = await browser.newPage({ storageState: '.playwright/.auth/user.json' });
  await page.goto('/app/automations');
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  const card = page.locator('.card-hud').filter({ hasText: AUTOMATION_NAME }).first();
  if (await card.isVisible().catch(() => false)) {
    await card.getByRole('button', { name: /opções da automação/i }).click();
    await page.getByRole('menuitem', { name: /excluir/i }).click();
    await page.getByRole('button', { name: /^excluir$/i }).click();
    await page.waitForTimeout(1000);
  }
  await page.close();
});

async function gotoAutomation(page: Page) {
  await page.goto(`/app/automations/${automationId}`);
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(1500);
}

async function openAddDialog(page: Page) {
  // Nome ANCORADO (^...$): o wrapper do nó React Flow (`.react-flow__node`) também é
  // role=button e seu accessible name CONTÉM "adicionar ação/condição/gatilho" (concatena
  // todo o texto descendente, sem aria-label próprio) — sem âncora, .first() casava o card
  // inteiro (abre NodeConfigPanel) em vez do botão interno real (accessible name EXATO).
  const addButton = page.getByRole('button', { name: /^adicionar (gatilho|condição|ação)$/i }).first();
  // dispatchEvent (não .click()): nós do canvas são posicionados com jitter aleatório
  // (Automations.tsx) e podem se sobrepor visualmente; um .click() real faz hit-test na
  // coordenada da tela e falha com "subtree intercepts pointer events" se outro nó cobrir
  // o botão. dispatchEvent dispara o evento direto no elemento (sem hit-test), o que o
  // listener sintético do React continua recebendo normalmente.
  await addButton.dispatchEvent('click');
  await expect(page.getByRole('dialog')).toBeVisible();
}

test('add-dialog-abre: modal central com nav de categorias e busca focada', async ({ page }) => {
  const errors = watch(page);
  await gotoAutomation(page);
  await openAddDialog(page);

  const nav = page.getByRole('navigation', { name: 'Categorias' });
  await expect(nav).toBeVisible();

  const searchInput = page.getByPlaceholder('> buscar bloco...');
  await expect(searchInput).toBeFocused();

  const categoryButtons = nav.getByRole('button');
  const count = await categoryButtons.count();
  expect(count).toBeGreaterThanOrEqual(6); // "Todos" + >=5 categorias reais do catálogo

  // Todo botão de categoria tem um contador numérico (mono) visível.
  for (let i = 0; i < count; i++) {
    const text = (await categoryButtons.nth(i).innerText()).trim();
    expect(text).toMatch(/\d+$/);
  }

  await page.screenshot({ path: path.join(OUT_DIR, '01-add-dialog.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('add-dialog-busca: filtra por "tag" e zera contador de categorias sem match', async ({ page }) => {
  const errors = watch(page);
  await gotoAutomation(page);
  await openAddDialog(page);

  const searchInput = page.getByPlaceholder('> buscar bloco...');
  await searchInput.fill('tag');
  await page.waitForTimeout(300);

  const cardTitles = page.locator('button').filter({ hasText: /tag/i });
  const titlesText = (await cardTitles.allInnerTexts()).join(' | ');
  expect(titlesText.toLowerCase()).toContain('tag');

  const nav = page.getByRole('navigation', { name: 'Categorias' });
  const zeroed = nav.getByRole('button').filter({ hasText: /\b0$/ });
  const zeroedCount = await zeroed.count();
  if (zeroedCount > 0) {
    await expect(zeroed.first()).toBeDisabled();
  }

  await page.screenshot({ path: path.join(OUT_DIR, '02-add-dialog-busca.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('add-dialog-confirm: seleciona um card de Ações e confirma criação do nó', async ({ page }) => {
  const errors = watch(page);
  await gotoAutomation(page);

  const nodesBefore = await page.locator('.react-flow__node').count();

  await openAddDialog(page);
  const searchInput = page.getByPlaceholder('> buscar bloco...');
  await searchInput.fill('');

  const messageCard = page.getByRole('button', { name: /enviar mensagem/i }).first();
  await messageCard.click();

  const confirmButton = page.getByRole('button', { name: /^adicionar$/i });
  await expect(confirmButton).toBeEnabled();
  await confirmButton.click();

  // .first(): Radix Toast duplica o título num VisuallyHidden "announce" (a11y,
  // some após 1s) — sem .first() é strict-mode violation (2 elementos com o mesmo texto).
  await expect(page.getByText('Elemento adicionado').first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('dialog')).not.toBeVisible();

  await page.waitForTimeout(1000);
  const nodesAfter = await page.locator('.react-flow__node').count();
  expect(nodesAfter).toBe(nodesBefore + 1);

  await page.screenshot({ path: path.join(OUT_DIR, '03-no-criado.png'), fullPage: false });

  // Cleanup: excluir o nó criado (o último a entrar no DOM do canvas).
  const newNode = page.locator('.react-flow__node').last();
  await newNode.getByRole('button').last().click();
  const deleteItem = page.getByRole('menuitem', { name: /excluir/i });
  if (await deleteItem.isVisible().catch(() => false)) {
    await deleteItem.click();
  }

  expect(errors).toEqual([]);
});

test('sidebar-paridade: busca "tag" na paleta lateral mantém subheaders e drag&drop', async ({ page }) => {
  const errors = watch(page);
  await gotoAutomation(page);

  const sidebarSearch = page.getByPlaceholder('> buscar...');
  await sidebarSearch.fill('tag');
  await page.waitForTimeout(300);

  const items = page.locator('[draggable="true"]').filter({ hasText: /tag/i });
  const itemCount = await items.count();
  expect(itemCount).toBeGreaterThan(0);
  await expect(items.first()).toHaveAttribute('draggable', 'true');

  await page.screenshot({ path: path.join(OUT_DIR, '04-sidebar-busca.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('flag-gate: nó "conversation" (flag conversation_node OFF) não aparece no dialog', async ({ page }) => {
  const errors = watch(page);
  await gotoAutomation(page);
  await openAddDialog(page);

  const searchInput = page.getByPlaceholder('> buscar bloco...');
  await searchInput.fill('conversa');
  await page.waitForTimeout(300);

  const conversationCard = page.getByRole('button', { name: /^conversa$/i });
  await expect(conversationCard).toHaveCount(0);

  await page.screenshot({ path: path.join(OUT_DIR, '05-flag-gate.png'), fullPage: false });
  expect(errors).toEqual([]);
});
