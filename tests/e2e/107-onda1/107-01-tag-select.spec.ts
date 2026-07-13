/**
 * 107-01-tag-select.spec.ts
 * Prova visual do seletor de tags reais (Fase 107 Onda 1): picker single
 * (add_tag) com valor livre preservado + variável não-regredida, e o
 * multi-select (has_tag) com valor livre. Padrão de
 * tests/e2e/104-onda3/104-03b-variable-picker.spec.ts (openAddDialog com
 * regex ancorada + dispatchEvent, .card-hud, .first() em toast Radix).
 *
 * Pré-requisito: dev server em BASE_URL (padrão 127.0.0.1:8082) e sessão
 * autenticada em .playwright/.auth/user.json (auth.setup roda como project
 * dependency e exige E2E_EMAIL/E2E_PASSWORD no ambiente); em worktree, o
 * .env é copiado da main (CONTEXT §4).
 */
import { test, expect, type Page, type Browser } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUT_DIR = path.resolve(__dirname, '../../../qa-run/107-onda1');

test.use({ storageState: '.playwright/.auth/user.json' });
test.setTimeout(60_000);

let automationId: string | null = null;
let automationCreatedByThisSpec = false;

function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e?.message || e}`));
  return errors;
}

const AUTOMATION_NAME = '[E2E] 107-01 tags';

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const page = await browser.newPage({ storageState: '.playwright/.auth/user.json' });
  await page.goto('/app/automations');
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  expect(page.url(), '107-01 setup: redirecionou para login').not.toContain('/login');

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
  const addButton = page.getByRole('button', { name: /^adicionar (gatilho|condição|ação)$/i }).first();
  await addButton.dispatchEvent('click');
  await expect(page.getByRole('dialog')).toBeVisible();
}

// Idempotente (padrão ensureSendMessageNodeOpen da 104-03b): reusa o nó "Adicionar
// Tag" se já existir no canvas, senão cria. Cada teste chama isto (não confia em
// estado deixado por um teste anterior) — mais resiliente a reordenação/retry.
async function ensureAddTagNodeOpen(page: Page) {
  const existing = page.locator('.react-flow__node').filter({ hasText: /Adicionar Tag/i }).first();
  if (await existing.isVisible().catch(() => false)) {
    await existing.locator('.card-hud').dispatchEvent('click');
    return;
  }
  const nodesBefore = await page.locator('.react-flow__node').count();
  await openAddDialog(page);
  const searchInput = page.getByPlaceholder('> buscar bloco...');
  await searchInput.fill('adicionar tag');
  await page.getByRole('button', { name: /adicionar tag/i }).first().click();
  const confirmButton = page.getByRole('button', { name: /^adicionar$/i });
  await expect(confirmButton).toBeEnabled();
  await confirmButton.click();
  // .first(): Radix Toast duplica o título num VisuallyHidden "announce" (a11y,
  // some após 1s) — sem .first() é strict-mode violation.
  await expect(page.getByText('Elemento adicionado').first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1000);
  const nodesAfter = await page.locator('.react-flow__node').count();
  expect(nodesAfter).toBe(nodesBefore + 1);
  await page.locator('.react-flow__node').last().locator('.card-hud').dispatchEvent('click');
}

test('add_tag: picker de tag single com valor livre preservado', async ({ page }) => {
  const errors = watch(page);
  await gotoAutomation(page);
  await ensureAddTagNodeOpen(page);

  const tagField = page.getByLabel(/nome da tag \*/i);
  await expect(tagField).toBeVisible();

  await page.getByRole('button', { name: /escolher tag existente/i }).click();
  await expect(page.getByPlaceholder('Buscar tag...')).toBeVisible();

  await page.getByPlaceholder('Buscar tag...').fill('e2e-livre-107');
  await page.getByText('Usar "e2e-livre-107"').click();
  await expect(tagField).toHaveValue('e2e-livre-107');

  await page.screenshot({ path: path.join(OUT_DIR, '01-add-tag-livre.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('has_tag: multi-select de tag com valor livre', async ({ page }) => {
  const errors = watch(page);
  await gotoAutomation(page);

  const existing = page.locator('.react-flow__node').filter({ hasText: /Tem Tag/i }).first();
  if (await existing.isVisible().catch(() => false)) {
    await existing.locator('.card-hud').dispatchEvent('click');
  } else {
    const nodesBefore = await page.locator('.react-flow__node').count();
    await openAddDialog(page);
    const searchInput = page.getByPlaceholder('> buscar bloco...');
    await searchInput.fill('tem tag');
    await page.getByRole('button', { name: /tem tag/i }).first().click();
    const confirmButton = page.getByRole('button', { name: /^adicionar$/i });
    await expect(confirmButton).toBeEnabled();
    await confirmButton.click();
    await expect(page.getByText('Elemento adicionado').first()).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(1000);
    const nodesAfter = await page.locator('.react-flow__node').count();
    expect(nodesAfter).toBe(nodesBefore + 1);
    await page.locator('.react-flow__node').last().locator('.card-hud').dispatchEvent('click');
  }

  // name ancorado: NodeConfigPanel/ConditionConfigForm têm outros combobox (Select
  // do tipo de bloco, "modo", "escopo") — sem o name, strict-mode violation.
  await page.getByRole('combobox', { name: 'Tags (por nome) *' }).click();
  await page.getByPlaceholder('Buscar tag...').fill('e2e-multi-107');
  await page.getByText('Adicionar "e2e-multi-107"').click();
  await expect(page.getByRole('button', { name: 'Remover tag e2e-multi-107' })).toBeVisible();

  await page.screenshot({ path: path.join(OUT_DIR, '02-has-tag-multi.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('add_tag: não-regressão — inserir variável continua funcionando (composição preservada)', async ({ page }) => {
  const errors = watch(page);
  await gotoAutomation(page);
  await ensureAddTagNodeOpen(page);

  const tagField = page.getByLabel(/nome da tag \*/i);
  await expect(tagField).toBeVisible();

  await page.getByRole('button', { name: /inserir variável/i }).first().click();
  await page.getByText('Nome do Contato').click();
  await expect(tagField).toHaveValue(/\{\{contact\.name\}\}/);

  await page.screenshot({ path: path.join(OUT_DIR, '03-add-tag-variavel.png'), fullPage: false });
  expect(errors).toEqual([]);
});
