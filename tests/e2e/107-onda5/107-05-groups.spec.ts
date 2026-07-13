/**
 * 107-05-groups.spec.ts
 * Prova da lista agrupada de automações (Fase 107 Onda 5, planos 107-05/107-05b):
 * mover para grupo, seção com contador, colapso persistido via localStorage, filtro
 * por grupo e busca atravessando grupos. Padrão de tests/e2e/104-onda4/104-04-visual.spec.ts
 * e tests/e2e/107-onda4/107-04-wizard.spec.ts: sem assertion de pixel, screenshot de
 * evidência + asserts de comportamento/DOM contra dev server + banco reais (sem mocks).
 *
 * Skip honesto por coluna ausente (anti-mascaramento, duas camadas): a coluna
 * `group_name` foi CRIADA por 107-05 mas a migration ainda não foi aplicada em
 * nenhum banco (owner-gated). `detectGroupColumn` intercepta a PRIMEIRA resposta
 * GET de /rest/v1/automations_crmecoup com array não-vazio e checa se a chave
 * 'group_name' existe no 1º row (mesma técnica de `hasGroupColumn`, do lado do
 * PostgREST). Coluna ausente -> skip honesto com motivo explícito. Coluna presente
 * mas UI de grupo sumida -> os testes FALHAM de propósito (não é ambiente, é bug
 * do feature-detect).
 *
 * Pré-requisito: dev server em BASE_URL (padrão 127.0.0.1:8082) e sessão
 * autenticada em .playwright/.auth/user.json (auth.setup roda como project
 * dependency e exige E2E_EMAIL/E2E_PASSWORD no ambiente). Skip honesto abaixo
 * se o storageState não existir (ambiente sem credenciais).
 */
import { test, expect, type Page, type Browser, type Response } from '@playwright/test';
import fs from 'node:fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUT_DIR = path.resolve(__dirname, '../../../qa-run/107-onda5');
const AUTH_STATE = '.playwright/.auth/user.json';

test.use({ storageState: AUTH_STATE });
test.setTimeout(90_000);

test.skip(!fs.existsSync(AUTH_STATE), 'sem storageState de auth (.playwright/.auth/user.json) — ambiente sem E2E_EMAIL/E2E_PASSWORD');

const NAME_ALPHA = '[E2E] 107-05 alpha';
const NAME_BETA = '[E2E] 107-05 beta';
const GROUP_NAME = 'Grupo E2E 107';

// Duas camadas de anti-mascaramento: setado uma única vez no beforeAll, lido por
// cada teste via test.skip(!groupColumnPresent, ...) logo na 1ª linha.
let groupColumnPresent = false;

function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e?.message || e}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`CONSOLE ERROR: ${msg.text()}`);
  });
  return errors;
}

// Loop (não só .first()): sobras de execuções anteriores interrompidas podem deixar mais
// de uma automação com o mesmo nome dedicado (padrão de 107-04-wizard.spec.ts).
async function deleteAllByName(page: Page, name: string) {
  for (let i = 0; i < 5; i++) {
    const card = page.locator('.card-hud').filter({ hasText: name }).first();
    if (!(await card.isVisible().catch(() => false))) break;
    await card.getByRole('button', { name: /opções da automação/i }).click();
    await page.getByRole('menuitem', { name: /^excluir$/i }).click();
    await page.getByRole('button', { name: /^excluir$/i }).click();
    await page.waitForTimeout(800);
  }
}

// Fluxo real pós-Onda4 (wizard 3 modos): "Nova automação" abre o wizard já na aba
// "Em branco" (default), preenche #name e confirma em "Criar automação".
async function createBlankAutomation(page: Page, name: string) {
  await page.goto('/app/automations');
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  await page.getByRole('button', { name: /nova automação/i }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.locator('#name').fill(name);
  await page.getByRole('button', { name: /criar automação/i }).click();
  await page.waitForURL(/\/app\/automations\/[a-f0-9-]+/i, { timeout: 15_000 });
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
}

// Feature-detect do lado do PostgREST: primeira resposta GET de automations_crmecoup
// com array não-vazio decide se 'group_name' existe no 1º row. Nunca captura array
// não-vazio (RLS/ambiente estranho) -> trata como ausente, nunca falso-positivo.
async function detectGroupColumn(page: Page): Promise<boolean> {
  let detected: boolean | null = null;
  const handler = async (response: Response) => {
    if (detected !== null) return;
    if (response.request().method() !== 'GET') return;
    if (!response.url().includes('/rest/v1/automations_crmecoup')) return;
    try {
      const json = await response.json();
      if (Array.isArray(json) && json.length > 0) {
        detected = Object.prototype.hasOwnProperty.call(json[0], 'group_name');
      }
    } catch {
      // resposta não-JSON (ex: 204) — ignora, segue tentando a próxima
    }
  };
  page.on('response', handler);
  await page.goto('/app/automations');
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(500);
  page.off('response', handler);
  return detected === true;
}

test.describe.serial('107-05 grupos de automações', () => {
  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    const page = await browser.newPage({ storageState: AUTH_STATE });

    // Estado limpo antes do 1º teste (sobra de um run anterior interrompido quebraria
    // os asserts de contagem/strict-mode dos testes 1-3).
    await page.goto('/app/automations');
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
    for (const name of [NAME_ALPHA, NAME_BETA]) await deleteAllByName(page, name);

    await createBlankAutomation(page, NAME_ALPHA);
    await createBlankAutomation(page, NAME_BETA);

    groupColumnPresent = await detectGroupColumn(page);

    await page.close();
  });

  test.afterAll(async ({ browser }: { browser: Browser }) => {
    const page = await browser.newPage({ storageState: AUTH_STATE });
    await page.goto('/app/automations');
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
    for (const name of [NAME_ALPHA, NAME_BETA]) await deleteAllByName(page, name);
    await page.close();
  });

  test('mover para grupo cria seção com contador', async ({ page }) => {
    test.skip(!groupColumnPresent, 'coluna group_name ausente no banco do ambiente (migration fase107_automation_groups não aplicada) - skip honesto');
    const errors = watch(page);
    fs.mkdirSync(OUT_DIR, { recursive: true });

    await page.goto('/app/automations');
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
    expect(page.url(), '107-05: redirecionou para login').not.toContain('/login');

    const alphaCard = page.locator('.card-hud').filter({ hasText: NAME_ALPHA }).first();
    await expect(alphaCard).toBeVisible({ timeout: 15_000 });
    await alphaCard.getByRole('button', { name: /opções da automação/i }).click();
    await page.getByRole('menuitem', { name: /mover para grupo/i }).click();

    const dialog = page.getByRole('dialog', { name: /mover para grupo/i });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox', { name: 'Grupo' }).click();
    await page.getByRole('option', { name: 'Novo grupo...' }).click();
    await dialog.getByPlaceholder('Nome do novo grupo').fill(GROUP_NAME);
    await dialog.getByRole('button', { name: /^mover$/i }).click();

    // .first(): Radix Toast duplica o título num VisuallyHidden "announce" (a11y,
    // some após 1s) — sem .first() é strict-mode violation.
    await expect(page.getByText('Automação atualizada').first()).toBeVisible({ timeout: 10_000 });

    const groupHeader = page.getByTestId('automation-group-header').filter({ hasText: GROUP_NAME });
    await expect(groupHeader).toBeVisible();
    await expect(groupHeader).toContainText('1');

    const ungroupedHeader = page.getByTestId('automation-group-header').filter({ hasText: 'Sem grupo' });
    await expect(ungroupedHeader).toBeVisible();
    await expect(page.locator('.card-hud').filter({ hasText: NAME_BETA })).toBeVisible();

    await page.screenshot({ path: path.join(OUT_DIR, 'grouped-list.png'), fullPage: false });
    expect(errors.filter((e) => !e.includes('favicon'))).toEqual([]);
  });

  test('colapso persiste por org via localStorage', async ({ page }) => {
    test.skip(!groupColumnPresent, 'coluna group_name ausente no banco do ambiente (migration fase107_automation_groups não aplicada) - skip honesto');
    const errors = watch(page);

    await page.goto('/app/automations');
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});

    const groupHeader = page.getByTestId('automation-group-header').filter({ hasText: GROUP_NAME });
    await expect(groupHeader).toBeVisible({ timeout: 15_000 });
    const cardAlpha = page.locator('.card-hud').filter({ hasText: NAME_ALPHA });

    await groupHeader.click();
    await expect(cardAlpha).toBeHidden();
    await expect(groupHeader).toHaveAttribute('aria-expanded', 'false');

    await page.reload();
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
    await expect(groupHeader).toHaveAttribute('aria-expanded', 'false');
    await expect(cardAlpha).toBeHidden();

    // Reexpande — deixa o estado limpo para o teste seguinte (que abre um page novo,
    // mas evita depender de ordem/estado residual dentro deste mesmo teste).
    await groupHeader.click();
    await expect(cardAlpha).toBeVisible();
    await expect(groupHeader).toHaveAttribute('aria-expanded', 'true');

    expect(errors.filter((e) => !e.includes('favicon'))).toEqual([]);
  });

  test('filtro por grupo e busca atravessam grupos', async ({ page }) => {
    test.skip(!groupColumnPresent, 'coluna group_name ausente no banco do ambiente (migration fase107_automation_groups não aplicada) - skip honesto');
    const errors = watch(page);
    fs.mkdirSync(OUT_DIR, { recursive: true });

    await page.goto('/app/automations');
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});

    const cardAlpha = page.locator('.card-hud').filter({ hasText: NAME_ALPHA });
    const cardBeta = page.locator('.card-hud').filter({ hasText: NAME_BETA });

    const groupFilter = page.getByRole('combobox', { name: 'Filtrar por grupo' });
    await expect(groupFilter).toBeVisible({ timeout: 15_000 });
    await groupFilter.click();
    await page.getByRole('option', { name: GROUP_NAME }).click();

    await expect(cardAlpha).toBeVisible();
    await expect(cardBeta).toBeHidden();
    await page.screenshot({ path: path.join(OUT_DIR, 'group-filter.png'), fullPage: false });

    await groupFilter.click();
    await page.getByRole('option', { name: 'Todos os grupos' }).click();
    await expect(cardBeta).toBeVisible();

    const searchInput = page.getByPlaceholder(/buscar automa/i);
    await searchInput.fill('107-05 beta');
    await page.waitForTimeout(400); // debounce de 200ms da busca

    await expect(cardBeta).toBeVisible();
    await expect(cardAlpha).toBeHidden();
    const ungroupedHeader = page.getByTestId('automation-group-header').filter({ hasText: 'Sem grupo' });
    await expect(ungroupedHeader).toBeVisible();

    await searchInput.fill('');
    await page.waitForTimeout(400);

    expect(errors.filter((e) => !e.includes('favicon'))).toEqual([]);
  });
});
