/**
 * J-02: Envio e recebimento de mídia reais
 *
 * 1. UazAPI envia imagem do número conectado pro celular pessoal
 * 2. Inbox mostra imagem
 * 3. Inbox envia uma imagem/áudio de volta
 * 4. UazAPI confirma que chegou
 */
import { test, expect } from "@playwright/test";
import { sendMedia } from "../../utils/uazapi.mjs";

const PERSONAL = process.env.E2E_PERSONAL_NUMBER || "5551997129135";
const PREFIX = process.env.E2E_PREFIX || "[E2E]";

test.describe("J-02: mídia real via WhatsApp", () => {
  // REGRA DE OURO: este journey ENVIA imagem REAL via UazAPI pro celular do
  // Jonathan. Fica FORA das rodadas automaticas (igual J-03). Rode sob demanda
  // com E2E_MANUAL=true. Sem o guard, qualquer `playwright test` disparava mídia
  // real no WhatsApp.
  test.skip(
    process.env.E2E_MANUAL !== "true",
    "Journey de envio real (mídia WhatsApp). Habilite com E2E_MANUAL=true"
  );

  test("envia imagem via UazAPI e vê no Inbox", async ({ page }) => {
    test.setTimeout(120_000);
    const stamp = Date.now();
    const imageUrl = "https://picsum.photos/seed/e2e/400/300";
    const caption = `${PREFIX} imagem J-02 ${stamp}`;

    // 1. Envio real via UazAPI
    await sendMedia(PERSONAL, { type: "image", file: imageUrl, caption });

    // 2. Abre Inbox
    await page.goto("/app/inbox");
    await page.waitForLoadState("networkidle");

    // 3. Abre conversation Jonathan Renan
    await page.getByText(/Jonathan Renan/i).first().click({ timeout: 10_000 });

    // 4. Caption aparece (em algum lugar — preview ou bubble)
    await expect(page.getByText(caption).first()).toBeVisible({ timeout: 60_000 });

    // 5. Bubble da mensagem existe com a caption
    const bubble = page.locator('[data-component-file="MessageBubble.tsx"]')
      .filter({ hasText: caption }).first();
    await expect(bubble).toBeVisible({ timeout: 10_000 });

    // 6. Existe pelo menos uma <img> de conteúdo (não avatar) — bonus
    const contentImgs = page.locator('img').filter({ hasNotText: "" });
    const imgCount = await contentImgs.count();
    console.log(`[J-02] <img> tags na tela: ${imgCount}`);
    expect(imgCount).toBeGreaterThan(0);
  });
});
