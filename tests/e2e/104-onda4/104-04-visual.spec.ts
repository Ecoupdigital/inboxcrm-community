/**
 * 104-04-visual.spec.ts
 * Prova visual da Onda 4 inteira (Fase 104, 104-04 + 104-04b): canvas com 1 nó de
 * cada categoria (chip/acento por categoryColor), nó selecionado (ring primary +
 * labels "Sim"/"Não" dos handles via handleVisuals) e minimap/edges theme-aware
 * em dark e light. Padrão de tests/e2e/68-visual-spots.spec.ts e
 * tests/e2e/104-onda3/104-03-add-dialog.spec.ts: sem assertion de pixel, apenas
 * screenshot de evidência + asserts de comportamento/DOM.
 *
 * Pré-requisito: dev server em BASE_URL (padrão 127.0.0.1:8082) e sessão
 * autenticada em .playwright/.auth/user.json (auth.setup roda como project
 * dependency e exige E2E_EMAIL/E2E_PASSWORD no ambiente). Skip honesto abaixo
 * se o storageState não existir (ambiente sem credenciais).
 */
import { test, expect, type Page, type Browser } from '@playwright/test';
import fs from 'node:fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUT_DIR = path.resolve(__dirname, '../../../qa-run/104-onda4');
const AUTH_STATE = '.playwright/.auth/user.json';

test.use({ storageState: AUTH_STATE });
test.setTimeout(120_000);

test.skip(!fs.existsSync(AUTH_STATE), 'sem storageState de auth (.playwright/.auth/user.json) — ambiente sem E2E_EMAIL/E2E_PASSWORD');

const AUTOMATION_NAME = '[E2E] 104-04 visual';
let automationId: string | null = null;

// Blocos: 1 por categoria (trigger nasce sozinho com a automação; conversation
// da Onda 1 é condicional à flag conversation_node, verificado dentro do teste).
const BLOCKS = [
  { label: 'Se/Senão', category: 'condition' },
  { label: 'Enviar Mensagem', category: 'action' },
  { label: 'Esperar Tempo', category: 'delay' },
  { label: 'AI Response', category: 'ai' },
  { label: 'Randomizador', category: 'advanced' },
  { label: 'Nota', category: 'utility' },
] as const;

function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e?.message || e}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`CONSOLE ERROR: ${msg.text()}`);
  });
  return errors;
}

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const page = await browser.newPage({ storageState: AUTH_STATE });
  await page.goto('/app/automations');
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  expect(page.url(), '104-04 setup: redirecionou para login').not.toContain('/login');

  const existing = page.locator('.card-hud').filter({ hasText: AUTOMATION_NAME });
  if ((await existing.count()) > 0) {
    await existing.first().click();
  } else {
    await page.getByRole('button', { name: /nova automação/i }).click();
    await page.locator('#name').fill(AUTOMATION_NAME);
    await page.getByRole('button', { name: /criar automação/i }).click();
  }
  await page.waitForURL(/\/app\/automations\/[a-f0-9-]+/i, { timeout: 15_000 });

  automationId = page.url().match(/\/app\/automations\/([a-f0-9-]+)/i)?.[1] ?? null;
  // Dá tempo pro efeito que cria o nó trigger inicial (setTimeout 500ms + fetch).
  await page.waitForTimeout(2000);
  await page.close();
});

test.afterAll(async ({ browser }: { browser: Browser }) => {
  if (!automationId) return;
  const page = await browser.newPage({ storageState: AUTH_STATE });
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

test('canvas com 1 nó por categoria: dark, selecionado e light', async ({ page }) => {
  const errors = watch(page);

  // 1-2. Abrir o canvas e adicionar 1 bloco de cada categoria via sidebar click-to-add.
  await page.goto(`/app/automations/${automationId}`);
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  expect(page.url()).not.toContain('/login');

  // Trigger nasce sozinho com a automação (trigger_type default 'new_message').
  await expect(page.locator('.react-flow__node').filter({ hasText: 'Nova Mensagem' })).toBeVisible({ timeout: 10_000 });

  for (const block of BLOCKS) {
    const already = page.locator('.react-flow__node').filter({ hasText: block.label });
    if ((await already.count()) > 0) continue;

    // Item da paleta lateral (classe cursor-move é exclusiva da sidebar — o card
    // do canvas com o MESMO label não tem essa classe, evita ambiguidade).
    const sidebarItem = page.locator('.cursor-move').filter({ hasText: block.label }).first();
    await expect(sidebarItem, `bloco "${block.label}" (${block.category}) não encontrado na paleta`).toBeVisible();
    await sidebarItem.click();
    // .first(): Radix Toast duplica o título num VisuallyHidden "announce" (a11y,
    // some após 1s) — sem .first() é strict-mode violation (2 elementos com o mesmo texto).
    await expect(page.getByText('Nó adicionado').first()).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(500);
  }

  // O nó `conversation` (Onda 1) só existe na paleta com a flag conversation_node
  // ON. Nesta organização de teste ela é OFF por padrão — pular com registro
  // honesto (documentado no SUMMARY, mesmo padrão do 104-03c "breadcrumb").
  const conversationItem = page.locator('.cursor-move').filter({ hasText: 'Conversa' });
  if ((await conversationItem.count()) > 0) {
    const already = page.locator('.react-flow__node').filter({ hasText: 'Conversa' });
    if ((await already.count()) === 0) {
      await conversationItem.first().click();
      // .first(): Radix Toast duplica o título num VisuallyHidden "announce" (a11y,
    // some após 1s) — sem .first() é strict-mode violation (2 elementos com o mesmo texto).
    await expect(page.getByText('Nó adicionado').first()).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(500);
    }
  }

  // 3. Fit view + screenshot dark: todos os nós com acento/chip da própria cor.
  await page.getByRole('button', { name: 'fit view' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT_DIR, 'canvas-dark.png'), fullPage: false });

  // 4. Selecionar o nó if_else: ring primary + labels "Sim"/"Não" dos handles.
  const ifElseNode = page.locator('.react-flow__node').filter({ hasText: 'Se/Senão' }).first();
  // dispatchEvent no Card (não .click() no wrapper .react-flow__node): este cenário empilha
  // 1 nó por categoria de propósito (jitter aleatório de posição em Automations.tsx), então
  // overlap visual entre cards é esperado — um .click() real faz hit-test na coordenada da
  // tela e falha com "subtree intercepts pointer events" se outro nó cobrir o alvo.
  // dispatchEvent no card ".card-hud" dispara direto ali e ainda borbulha pro wrapper
  // (seleção do nó no React Flow), sem depender de estar realmente "por cima".
  await ifElseNode.locator('.card-hud').dispatchEvent('click');
  await page.waitForTimeout(500);
  await expect(page.getByText('Sim', { exact: true })).toBeVisible();
  await expect(page.getByText('Não', { exact: true })).toBeVisible();
  await page.screenshot({ path: path.join(OUT_DIR, 'canvas-selected-dark.png'), fullPage: false });

  // 5. Tema light (next-themes attribute="class", storageKey default 'theme').
  await page.evaluate(() => localStorage.setItem('theme', 'light'));
  await page.reload();
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  await page.goto(`/app/automations/${automationId}`);
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'fit view' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT_DIR, 'canvas-light.png'), fullPage: false });

  // 6. Assertions anti-crash.
  expect(page.url()).not.toContain('/login');
  await expect(page.locator('body')).not.toBeEmpty();
  expect(errors.filter((e) => !e.includes('favicon'))).toEqual([]);
});
