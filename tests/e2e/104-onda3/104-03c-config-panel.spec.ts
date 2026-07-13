/**
 * 104-03c-config-panel.spec.ts
 * Prova visual do NodeConfigPanel progressivo (Fase 104 Onda 3): roteamento por
 * resolver único, navegação em pilha (breadcrumb + voltar) e troca de sub-tipo
 * sem deletar o nó. Padrão de tests/e2e/104-onda3/104-03-add-dialog.spec.ts e
 * tests/e2e/68-visual-spots.spec.ts: sem assertion de pixel, screenshot de
 * evidência + asserts de comportamento/DOM.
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

const AUTOMATION_NAME = '[E2E] 104-03c painel';
let automationId: string | null = null;
let automationCreatedByThisSpec = false;

function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e?.message || e}`));
  return errors;
}

// Automação PRÓPRIA deste spec (não reusa uma automação qualquer, como
// 104-03/104-03b fazem): scenario 3 precisa saber com certeza o label do
// trigger ("Nova Mensagem", default de CreateAutomationDialog), então cria a
// sua ou reusa só se já existir uma com este nome exato de uma run anterior.
test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const page = await browser.newPage({ storageState: '.playwright/.auth/user.json' });
  await page.goto('/app/automations');
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
  expect(page.url(), '104-03c setup: redirecionou para login').not.toContain('/login');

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
  // Dá tempo pro efeito que cria o nó trigger inicial (setTimeout 500ms + fetch).
  await page.waitForTimeout(2000);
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

// Cria o nó "Se/Senão" (condition/if_else) usado pelos cenários 1 e 2, se ainda
// não existir no canvas (idempotente entre os 2 testes, que rodam em sequência
// — fullyParallel:false no playwright.config.ts garante ordem dentro do arquivo).
async function ensureIfElseNode(page: Page) {
  const existing = page.locator('.react-flow__node').filter({ hasText: 'Se/Senão' });
  if ((await existing.count()) > 0) return;

  await openAddDialog(page);
  const searchInput = page.getByPlaceholder('> buscar bloco...');
  await searchInput.fill('se/senão');
  const card = page.getByRole('button', { name: /se\/senão/i }).first();
  await card.click();
  const confirmButton = page.getByRole('button', { name: /^adicionar$/i });
  await expect(confirmButton).toBeEnabled();
  await confirmButton.click();
  // .first(): Radix Toast duplica o título num VisuallyHidden "announce" (a11y,
  // some após 1s) — sem .first() é strict-mode violation (2 elementos com o mesmo texto).
  await expect(page.getByText('Elemento adicionado').first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1000);
}

test('painel-raiz: nó condição abre painel com header editável e Select "Tipo do bloco"', async ({ page }) => {
  const errors = watch(page);
  await gotoAutomation(page);
  await ensureIfElseNode(page);

  const node = page.locator('.react-flow__node').filter({ hasText: 'Se/Senão' }).first();
  await node.click();
  await page.waitForTimeout(500);

  await expect(page.getByPlaceholder('Nome do nó')).toBeVisible();
  await expect(page.getByTestId('node-subtype-select')).toBeVisible();
  await expect(page.getByText('condition • if_else')).toBeVisible();

  await page.screenshot({ path: path.join(OUT_DIR, '05-painel-raiz.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('subtype-switch: trocar pra "Texto Contém" pede confirmação e re-renderiza o form', async ({ page }) => {
  const errors = watch(page);
  await gotoAutomation(page);
  await ensureIfElseNode(page);

  const node = page.locator('.react-flow__node').filter({ hasText: 'Se/Senão' }).first();
  await node.click();
  await page.waitForTimeout(500);

  await page.getByTestId('node-subtype-select').click();
  await page.getByRole('option', { name: 'Texto Contém' }).click();

  // AlertDialog de confirmação com aviso de descarte + reconexão.
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Trocar tipo do bloco?');
  await expect(dialog).toContainText('handles órfãos');

  await dialog.getByRole('button', { name: 'Trocar' }).click();

  // .first(): Radix Toast duplica o título num elemento role=status aria-live (a11y,
  // some após 1s) — sem .first() é strict-mode violation (2 elementos com o mesmo texto).
  await expect(page.getByText('Tipo do bloco alterado').first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('condition • text_contains')).toBeVisible();

  await page.screenshot({ path: path.join(OUT_DIR, '06-subtype-switch.png'), fullPage: false });
  expect(errors).toEqual([]);

  // Cleanup: o nó (agora text_contains) não interessa aos próximos testes —
  // exclui aqui pra não sujar o canvas em re-runs.
  const nodeAfter = page.locator('.react-flow__node').filter({ hasText: 'Texto Contém' }).first();
  if (await nodeAfter.isVisible().catch(() => false)) {
    await nodeAfter.getByRole('button').last().click();
    const deleteItem = page.getByRole('menuitem', { name: /excluir/i });
    if (await deleteItem.isVisible().catch(() => false)) await deleteItem.click();
  }
});

test('trigger-sem-switch: nó de gatilho abre painel sem a seção "Tipo do bloco"', async ({ page }) => {
  const errors = watch(page);
  await gotoAutomation(page);

  const triggerNode = page.locator('.react-flow__node').filter({ hasText: 'Nova Mensagem' }).first();
  await expect(triggerNode).toBeVisible();
  await triggerNode.click();
  await page.waitForTimeout(500);

  await expect(page.getByPlaceholder('Nome do nó')).toBeVisible();
  await expect(page.getByText('trigger • new_message')).toBeVisible();
  await expect(page.getByTestId('node-subtype-select')).toHaveCount(0);
  await expect(page.getByText('Tipo do bloco')).toHaveCount(0);

  await page.screenshot({ path: path.join(OUT_DIR, '07-trigger-sem-switch.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('breadcrumb: sub-tela do conversation mostra voltar+breadcrumb (skip honesto se a flag estiver OFF)', async ({ page }) => {
  const errors = watch(page);
  await gotoAutomation(page);

  await openAddDialog(page);
  const searchInput = page.getByPlaceholder('> buscar bloco...');
  await searchInput.fill('conversa');
  const conversationCard = page.getByRole('button', { name: /^conversa$/i });

  if ((await conversationCard.count()) === 0) {
    await page.keyboard.press('Escape').catch(() => {});
    test.skip(true, 'nó "conversation" não aparece no catálogo — flag conversation_node OFF nesta organização de teste');
    return;
  }

  await conversationCard.click();
  const confirmButton = page.getByRole('button', { name: /^adicionar$/i });
  await expect(confirmButton).toBeEnabled();
  await confirmButton.click();
  // .first(): Radix Toast duplica o título num VisuallyHidden "announce" (a11y,
  // some após 1s) — sem .first() é strict-mode violation (2 elementos com o mesmo texto).
  await expect(page.getByText('Elemento adicionado').first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1000);

  const node = page.locator('.react-flow__node').filter({ hasText: 'Conversa' }).first();
  await node.click();
  await page.waitForTimeout(500);

  await page.getByTestId('conversation-add-step').click();
  await page.waitForTimeout(300);

  await expect(page.getByRole('button', { name: 'voltar' })).toBeVisible();
  const breadcrumb = page.locator('p.text-sm.truncate').filter({ hasText: '/' });
  await expect(breadcrumb).toBeVisible();

  await page.screenshot({ path: path.join(OUT_DIR, '08-breadcrumb.png'), fullPage: false });

  // Voltar restaura a raiz (lista de passos) sem fechar o painel.
  await page.getByRole('button', { name: 'voltar' }).click();
  await expect(page.getByTestId('conversation-add-step')).toBeVisible();
  await expect(page.getByTestId('node-subtype-select')).toBeVisible();

  // Cleanup: excluir o nó conversation criado.
  await node.getByRole('button').last().click();
  const deleteItem = page.getByRole('menuitem', { name: /excluir/i });
  if (await deleteItem.isVisible().catch(() => false)) await deleteItem.click();

  expect(errors).toEqual([]);
});
