/**
 * 107-04-wizard.spec.ts
 * Prova do wizard de criação de automação (Fase 107 Onda 4b, plano 107-04b):
 * 3 modos (Em branco / Modelo / Importar) + export JSON no menu do card da lista.
 * Padrão de tests/e2e/104-onda3/104-03-add-dialog.spec.ts: sem assertion de
 * pixel, apenas screenshot de evidência + asserts de comportamento/DOM contra
 * um dev server real + banco real (sem mocks).
 *
 * Pré-requisito: dev server em BASE_URL (padrão 127.0.0.1:8082) e sessão
 * autenticada em .playwright/.auth/user.json (auth.setup roda como project
 * dependency e exige E2E_EMAIL/E2E_PASSWORD no ambiente).
 */
import { test, expect, type Page, type Browser } from '@playwright/test';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUT_DIR = path.resolve(__dirname, '../../../qa-run/107-onda4');

test.use({ storageState: '.playwright/.auth/user.json' });
test.setTimeout(60_000);

function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e?.message || e}`));
  return errors;
}

// Nomes dedicados criados por este spec, limpos por nome exato no afterAll.
// "Roteador por palavra-chave" é o nome do seed hardcoded instalado no modo Modelo:
// a instalação preserva o nome do export, sem sufixo "- Cópia" (Fase 107-04b, task 3).
const NAME_BLANK = '[E2E] 107-04 blank';
const NAME_SEED = 'Roteador por palavra-chave';
const NAME_IMPORT = '[E2E] 107-04 import';

// Loop (não só .first()): sobras de execuções anteriores interrompidas podem deixar mais
// de uma automação com o mesmo nome dedicado.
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

// beforeAll: garante estado limpo antes do 1º teste (sobra de um run anterior que falhou
// no meio quebraria os asserts de contagem/strict-mode dos testes 2-4).
test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const page = await browser.newPage({ storageState: '.playwright/.auth/user.json' });
  await page.goto('/app/automations');
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  for (const name of [NAME_BLANK, NAME_SEED, NAME_IMPORT]) await deleteAllByName(page, name);
  await page.close();
});

test.afterAll(async ({ browser }: { browser: Browser }) => {
  const page = await browser.newPage({ storageState: '.playwright/.auth/user.json' });
  await page.goto('/app/automations');
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  for (const name of [NAME_BLANK, NAME_SEED, NAME_IMPORT]) await deleteAllByName(page, name);
  await page.close();
});

test('modo Em branco: 3 abas, sem botão Templates separado, gatilhos do catálogo, cria automação', async ({ page }) => {
  const errors = watch(page);
  await page.goto('/app/automations');
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  expect(page.url(), '107-04-wizard: redirecionou para login').not.toContain('/login');

  // Botão "Templates" separado (absorvido pelo wizard) não existe mais no header.
  await expect(page.getByRole('button', { name: /^templates$/i })).toHaveCount(0);

  await page.getByRole('button', { name: /nova automação/i }).click();
  await expect(page.getByRole('dialog')).toBeVisible();

  await expect(page.getByRole('tab', { name: /em branco/i })).toBeVisible();
  await expect(page.getByRole('tab', { name: /^modelo$/i })).toBeVisible();
  await expect(page.getByRole('tab', { name: /importar/i })).toBeVisible();

  // Prova de derivação do catálogo (TRIGGER_NODES): Webhook e Manual existem sem
  // terem sido hardcoded no wizard. Não assertamos "Negócio Ganho/Perdido" (deal_outcome,
  // O3) para não acoplar a esta onda ao merge dela. Sem âncora (^...$): o accessible name
  // da option concatena label + description (mesmo componente/limitação do 104-03).
  await page.locator('#trigger').click();
  await expect(page.getByRole('option', { name: /webhook/i })).toBeVisible();
  await expect(page.getByRole('option', { name: /manual/i })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.locator('#name').fill(NAME_BLANK);
  await page.getByRole('button', { name: /criar automação/i }).click();
  await page.waitForURL(/\/app\/automations\/[a-f0-9-]+/i, { timeout: 15_000 });
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(1500);

  expect(await page.locator('.react-flow__node').count()).toBeGreaterThanOrEqual(1);

  await page.screenshot({ path: path.join(OUT_DIR, '01-blank.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('modo Modelo: seeds + Meus templates, instala com nodes/edges preservados', async ({ page }) => {
  const errors = watch(page);
  await page.goto('/app/automations');
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});

  await page.getByRole('button', { name: /nova automação/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.getByRole('tab', { name: /^modelo$/i }).click();

  // Escopado ao dialog: o card recém-instalado por outro teste pode aparecer com o MESMO
  // nome na lista atrás do overlay (strict-mode violation sem o escopo).
  await expect(dialog.getByText('Roteador por palavra-chave')).toBeVisible();
  await expect(dialog.getByText('Follow-up pós-template')).toBeVisible();
  await expect(dialog.getByText('Meus templates')).toBeVisible();

  const seedCard = dialog.locator('div.rounded-lg.border', { hasText: 'Roteador por palavra-chave' });
  await seedCard.getByRole('button', { name: /instalar/i }).click();

  // .first(): Radix Toast duplica o título num VisuallyHidden "announce" (a11y).
  await expect(page.getByText('Automação criada').first()).toBeVisible({ timeout: 10_000 });
  await page.waitForURL(/\/app\/automations\/[a-f0-9-]+/i, { timeout: 15_000 });
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(1500);

  // Prova E2E do caminho de ids preservados: o bug antigo (onCreateFromTemplate,
  // matching por posição) derrubava as edges a 0 quando o template tinha handles
  // dinâmicos (switch com 4 branches neste seed).
  expect(await page.locator('.react-flow__node').count()).toBe(5);
  expect(await page.locator('.react-flow__edge').count()).toBe(4);

  await page.screenshot({ path: path.join(OUT_DIR, '02-modelo.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('modo Importar: cria automação NOVA a partir de JSON com nodes e edges', async ({ page }) => {
  const errors = watch(page);
  await page.goto('/app/automations');
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});

  const now = new Date().toISOString();
  // Fixture inline, shape AutomationExportData, SEM refs de pipeline/stage (o mapping
  // dialog não deve abrir neste caminho).
  const fixture = {
    automation: { name: NAME_IMPORT, trigger_type: 'new_contact' },
    nodes: [
      {
        id: 't1', automation_id: '', node_type: 'trigger', node_subtype: 'new_contact',
        label: 'Novo contato', config: { type: 'new_contact' },
        position_x: 0, position_y: 0, created_at: now, updated_at: now,
      },
      {
        id: 'a1', automation_id: '', node_type: 'action', node_subtype: 'send_message',
        label: 'Enviar mensagem', config: { message_template: 'oi' },
        position_x: 280, position_y: 0, created_at: now, updated_at: now,
      },
    ],
    edges: [
      {
        id: 'e1', automation_id: '', source_node_id: 't1', target_node_id: 'a1',
        source_handle: null, target_handle: null, created_at: now,
      },
    ],
    exported_at: now,
    version: '1.0.0',
  };

  await page.getByRole('button', { name: /nova automação/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.getByRole('tab', { name: /importar/i }).click();

  await page.locator('[data-testid="wizard-import-file"]').setInputFiles({
    name: 'automacao.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });

  await expect(dialog.getByText(NAME_IMPORT)).toBeVisible();
  await expect(dialog.getByText(/2 nó\(s\), 1 conexão/)).toBeVisible();

  await page.getByRole('button', { name: /importar automação/i }).click();
  await page.waitForURL(/\/app\/automations\/[a-f0-9-]+/i, { timeout: 15_000 });
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(1500);

  expect(await page.locator('.react-flow__node').count()).toBe(2);
  expect(await page.locator('.react-flow__edge').count()).toBe(1);

  await page.screenshot({ path: path.join(OUT_DIR, '03-import.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('export do card: menu "Exportar JSON" baixa o automation.json correto', async ({ page }) => {
  const errors = watch(page);
  await page.goto('/app/automations');
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});

  const card = page.locator('.card-hud').filter({ hasText: NAME_IMPORT }).first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.getByRole('button', { name: /opções da automação/i }).click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: /exportar json/i }).click(),
  ]);

  expect(download.suggestedFilename()).toMatch(/\.json$/);
  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const content = await fs.readFile(filePath as string, 'utf-8');
  const parsed = JSON.parse(content);
  expect(parsed.automation.name).toBe(NAME_IMPORT);
  expect(Array.isArray(parsed.edges)).toBe(true);

  await page.screenshot({ path: path.join(OUT_DIR, '04-export.png'), fullPage: false });
  expect(errors).toEqual([]);
});
