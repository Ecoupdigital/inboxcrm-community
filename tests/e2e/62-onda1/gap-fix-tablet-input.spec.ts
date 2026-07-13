/**
 * Prova do fix do gap 9 (tablet 768-885px): campo digitar e botao enviar dentro da viewport.
 *
 * Causa-raiz corrigida: spacer do sidebar.tsx usava seletores `group-data-[collapsible=icon]`
 * sem o nome do grupo, mas o wrapper e `group/sidebar` (nomeado). Os seletores nunca
 * casavam e o spacer reservava 224px mesmo com a sidebar colapsada.
 *
 * Fix: todos os seletores migrados para `group-data-[...]/sidebar`.
 *
 * Estrategia de assert: navegar para aba "Todas" (sempre tem conversas em PROD),
 * clicar na primeira, aguardar textarea ficar visivel, medir bounding box.
 * Zero soft-pass — qualquer falha de localizacao lanca erro explicito.
 */

import { test, expect } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CAPTURES_DIR = path.resolve(
  __dirname,
  "../../../.plano/fases/62-onda1-nucleo-inbox/captures"
);

// Seletor do textarea de mensagem (composer). Antes era 'textarea' generico, que
// com .first() casava um textarea STRAY off-screen (x=803 fixo: passava no
// desktop 1440 mas estourava o viewport em tablet/mobile) em vez do composer.
const TEXTAREA_SELECTOR = '[data-testid="chat-composer"]';

/**
 * Abre inbox, muda para aba "Todas" e clica na primeira conversa.
 * Aguarda o textarea aparecer — falha explicitamente se nao encontrar.
 */
async function openChatAndWaitTextarea(
  page: import("@playwright/test").Page,
  viewportLabel: string
) {
  await page.goto("/app/inbox", { waitUntil: "networkidle" });

  // Mudar para a aba "Todas" que sempre tem conversas em PROD
  const tabTodas = page.getByRole("tab", { name: /Todas/i });
  const tabTodasVisible = await tabTodas.isVisible({ timeout: 5000 }).catch(() => false);
  if (tabTodasVisible) {
    await tabTodas.click();
    await page.waitForTimeout(800);
  }

  // Itens de conversa: divs clicaveis com cursor-pointer na lista
  // (ConversationList.tsx usa className com cursor-pointer border-b)
  const convLocator = page.locator(
    '.cursor-pointer.border-b'
  );

  // Aguarda pelo menos 1 conversa; falha com mensagem clara se inbox vazio
  await expect(
    convLocator.first(),
    `[${viewportLabel}] nenhuma conversa na aba Todas — o teste requer ao menos 1 conversa em PROD`
  ).toBeVisible({ timeout: 10000 });

  await convLocator.first().click();

  // Aguarda textarea aparecer — assert central sem soft-pass
  await expect(
    page.locator(TEXTAREA_SELECTOR).first(),
    `[${viewportLabel}] textarea nao ficou visivel apos abrir conversa`
  ).toBeVisible({ timeout: 8000 });
}

/**
 * Mede o bounding box do textarea e asserta que right <= viewportWidth.
 */
async function assertTextareaInViewport(
  page: import("@playwright/test").Page,
  viewportW: number,
  label: string
) {
  const bbox = await page.locator(TEXTAREA_SELECTOR).first().boundingBox();
  expect(bbox, `[${label}] boundingBox retornou null`).not.toBeNull();
  const right = bbox!.x + bbox!.width;
  console.log(
    `[${label}] textarea: x=${bbox!.x.toFixed(1)}, w=${bbox!.width.toFixed(1)}, right=${right.toFixed(1)}, viewport=${viewportW}`
  );
  expect(
    right,
    `textarea.right (${right.toFixed(1)}px) ULTRAPASSA viewport de ${viewportW}px — input clipado`
  ).toBeLessThanOrEqual(viewportW);
  return right;
}

test.describe("Gap fix bug 9 - tablet input dentro da viewport", () => {
  // TABLET 768x1024 - viewport critica onde o bug ocorria
  test("tablet 768x1024: textarea e botao enviar 100% dentro da viewport", async ({
    browser,
  }) => {
    const VIEWPORT_W = 768;
    const context = await browser.newContext({
      viewport: { width: VIEWPORT_W, height: 1024 },
      storageState: ".playwright/.auth/user.json",
    });
    const page = await context.newPage();

    await openChatAndWaitTextarea(page, "TABLET 768");

    await page.screenshot({
      path: path.join(CAPTURES_DIR, "after-gap-fix-tablet-768.png"),
      fullPage: false,
    });

    await assertTextareaInViewport(page, VIEWPORT_W, "TABLET 768");

    // Assert botao enviar — varios seletores possiveis
    const sendBtnSelectors = [
      '[data-testid="send-button"]',
      'button[aria-label*="Enviar"]',
      'button[aria-label*="Send"]',
    ].join(", ");
    const sendBtn = page.locator(sendBtnSelectors).first();
    await expect(
      sendBtn,
      "botao enviar nao localizado (data-testid/aria-label) — assert obrigatorio, sem fallback"
    ).toBeVisible({ timeout: 5000 });
    const bbbox = await sendBtn.boundingBox();
    expect(bbbox, "boundingBox do botao enviar retornou null").not.toBeNull();
    const btnRight = bbbox!.x + bbbox!.width;
    console.log(
      `[TABLET 768] send-btn: x=${bbbox!.x.toFixed(1)}, right=${btnRight.toFixed(1)}, viewport=${VIEWPORT_W}`
    );
    expect(
      btnRight,
      `botao enviar right (${btnRight.toFixed(1)}px) ULTRAPASSA viewport de ${VIEWPORT_W}px`
    ).toBeLessThanOrEqual(VIEWPORT_W);

    await context.close();
  });

  // TABLET 885x1024 - limite superior da faixa que estava quebrada
  test("tablet 885x1024: textarea dentro da viewport (limite superior da faixa do bug)", async ({
    browser,
  }) => {
    const VIEWPORT_W = 885;
    const context = await browser.newContext({
      viewport: { width: VIEWPORT_W, height: 1024 },
      storageState: ".playwright/.auth/user.json",
    });
    const page = await context.newPage();

    await openChatAndWaitTextarea(page, "TABLET 885");

    await page.screenshot({
      path: path.join(CAPTURES_DIR, "after-gap-fix-tablet-885.png"),
      fullPage: false,
    });

    await assertTextareaInViewport(page, VIEWPORT_W, "TABLET 885");

    await context.close();
  });

  // MOBILE 390x844 - nao deve regredir
  test("mobile 390x844: textarea dentro da viewport", async ({ browser }) => {
    const VIEWPORT_W = 390;
    const context = await browser.newContext({
      viewport: { width: VIEWPORT_W, height: 844 },
      storageState: ".playwright/.auth/user.json",
    });
    const page = await context.newPage();

    await openChatAndWaitTextarea(page, "MOBILE 390");

    await page.screenshot({
      path: path.join(CAPTURES_DIR, "after-gap-fix-mobile-390.png"),
      fullPage: false,
    });

    await assertTextareaInViewport(page, VIEWPORT_W, "MOBILE 390");

    await context.close();
  });

  // DESKTOP 1440x900 - sanidade sem regressao
  test("desktop 1440x900: textarea dentro da viewport e sidebar visivel", async ({
    browser,
  }) => {
    const VIEWPORT_W = 1440;
    const context = await browser.newContext({
      viewport: { width: VIEWPORT_W, height: 900 },
      storageState: ".playwright/.auth/user.json",
    });
    const page = await context.newPage();

    await openChatAndWaitTextarea(page, "DESKTOP 1440");

    await page.screenshot({
      path: path.join(CAPTURES_DIR, "after-gap-fix-desktop-1440.png"),
      fullPage: false,
    });

    // Sidebar visivel em desktop
    await expect(
      page.locator('[data-sidebar="sidebar"]').first()
    ).toBeVisible({ timeout: 3000 });

    await assertTextareaInViewport(page, VIEWPORT_W, "DESKTOP 1440");

    await context.close();
  });
});
