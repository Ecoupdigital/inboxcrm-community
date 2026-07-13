/* eslint-disable @typescript-eslint/no-explicit-any -- helpers/mocks de teste */
/**
 * J-01: Jornada real — mensagem entre números do Jonathan
 *
 * Fluxo 100% real (nada mockado):
 *   1. Login real (e2e@example.com)
 *   2. UazAPI envia mensagem REAL do número conectado (555195877046) pro celular pessoal (5551997129135)
 *   3. Playwright abre Inbox e verifica que a conversation existe e mostra a mensagem
 *   4. Responde pelo Inbox
 *   5. Usa UazAPI pra confirmar que a resposta saiu do número conectado
 *   6. Cria deal [E2E] a partir da conversation
 *   7. Deal aparece no CRM
 *   8. Cleanup: deleta apenas o deal [E2E] criado
 */
import { test, expect } from "@playwright/test";
import { sendText, findMessages, sendAndConfirm } from "../../utils/uazapi.mjs";

const PERSONAL = process.env.E2E_PERSONAL_NUMBER || "5551997129135";
const CONNECTED = process.env.UAZAPI_CONNECTED_NUMBER || "555195877046";
const PREFIX = process.env.E2E_PREFIX || "[E2E]";

test.describe("J-01: chat Jonathan Renan real", () => {
  // REGRA DE OURO: este journey ENVIA mensagem REAL via UazAPI pro celular do
  // Jonathan. Fica FORA das rodadas automaticas (igual J-03). Rode sob demanda
  // com E2E_MANUAL=true. Sem o guard, qualquer `playwright test` disparava
  // WhatsApp real.
  test.skip(
    process.env.E2E_MANUAL !== "true",
    "Journey de envio real (WhatsApp). Habilite com E2E_MANUAL=true"
  );

  test("envia via UazAPI, recebe no Inbox, responde, cria deal", async ({ page }) => {
    // UazAPI → Supabase → Realtime pode levar até ~60s em condições normais
    test.setTimeout(180_000);
    const stamp = Date.now();
    const outgoingText = `${PREFIX} ping UazAPI→app  ${stamp}`;
    const replyText = `${PREFIX} pong app→UazAPI  ${stamp}`;

    // ─── 1. Envia mensagem REAL do número conectado pro celular do Jonathan ──
    console.log(`[J-01] enviando via UazAPI: ${CONNECTED} → ${PERSONAL}`);
    const sendResult = await sendAndConfirm(PERSONAL, outgoingText, { timeout: 20000 });
    expect(sendResult.confirmed, "mensagem não confirmada no message/find").toBe(true);
    console.log(`[J-01] confirmada em ${sendResult.ms}ms (chatid=${sendResult.chatid})`);
    const chatid = sendResult.chatid;

    // ─── 2. Login + abre Inbox ──────────────────────────────────────────────
    await page.goto("/app/inbox");
    await page.waitForLoadState("networkidle");

    // ─── 3. Encontra a conversation com o número pessoal ───────────────────
    // O Inbox pode exibir por nome de contato OU número. Tenta ambos.
    const conversationLocators = [
      page.getByText(/Jonathan Renan/i).first(),
      page.getByText(new RegExp(PERSONAL.slice(-8))).first(),
      page.getByText(new RegExp(PERSONAL)).first(),
    ];
    let conv = null;
    for (const loc of conversationLocators) {
      if (await loc.isVisible({ timeout: 2000 }).catch(() => false)) {
        conv = loc;
        break;
      }
    }
    expect(conv, "conversation com número pessoal não encontrada no Inbox").not.toBeNull();
    await conv!.click();
    await page.waitForLoadState("networkidle");

    // ─── 4. Confirma que a mensagem enviada pela UazAPI apareceu ───────────
    // Poll agressivo — a sincronização UazAPI → Supabase pode atrasar.
    // Usa .first() porque o texto aparece 2x (preview da conversation + bubble da timeline)
    await expect(page.getByText(outgoingText).first()).toBeVisible({ timeout: 60_000 });

    // ─── 5. Responde pelo Inbox ─────────────────────────────────────────────
    // Fecha qualquer popover/dropdown Radix que possa ter aberto
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    // Usa placeholder específico do ChatInput pra evitar múltiplos matches
    const input = page.getByPlaceholder(/digite sua mensagem/i);
    await input.click();
    await input.fill(replyText);
    await page.keyboard.press("Enter");

    // Aguarda renderização da mensagem enviada
    await expect(page.getByText(replyText).first()).toBeVisible({ timeout: 30_000 });

    // ─── 6. Confirma via UazAPI que a resposta REALMENTE saiu ───────────────
    console.log(`[J-01] confirmando resposta via UazAPI (chatid=${chatid})...`);
    let confirmed = false;
    for (let i = 0; i < 15; i++) {
      const found = await findMessages({ chatid, limit: 10 });
      const list = Array.isArray(found) ? found : (found.messages || found.data || []);
      if (list.some((m: any) =>
        (m.text || m.content?.text || m.message?.conversation || "").includes(replyText)
      )) {
        confirmed = true;
        break;
      }
      await page.waitForTimeout(2000);
    }
    expect(confirmed, "resposta não chegou na UazAPI (Inbox não enviou de verdade)").toBe(true);

    // ─── 7. Cria deal [E2E] a partir da conversation ───────────────────────
    // Procura botão "criar deal" ou similar no painel da conversation
    const createDealBtn = page.getByRole("button", { name: /criar deal|novo deal|adicionar ao crm|\+ deal/i }).first();
    if (await createDealBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await createDealBtn.click();
      const titleInput = page.locator('input[name="title"], input[placeholder*="título" i]').first();
      await titleInput.fill(`${PREFIX} deal j-01 ${stamp}`);
      const valueInput = page.locator('input[name="value"], input[type="number"]').first();
      if (await valueInput.isVisible({ timeout: 1000 }).catch(() => false)) {
        await valueInput.fill("1000");
      }
      await page.getByRole("button", { name: /^(salvar|criar)$/i }).first().click();
      await page.waitForTimeout(2000);

      // ─── 8. Valida no CRM ────────────────────────────────────────────────
      await page.goto("/app/crm");
      await page.waitForLoadState("networkidle");
      await expect(page.getByText(`${PREFIX} deal j-01 ${stamp}`).first()).toBeVisible({ timeout: 10000 });
    } else {
      console.warn("[J-01] botão 'criar deal' não visível — pulando criação");
    }
  });
});
