/**
 * J-03: Recebimento manual — peça pra enviar e espere
 *
 * Usado quando você quer validar o fluxo de ENTRADA real
 * (webhook UazAPI → Supabase → Inbox) sem simular nada.
 *
 * Antes de rodar: tenha o celular em mãos.
 * O teste vai imprimir "envie X do celular AGORA" e aguardar.
 *
 * Pular automaticamente se E2E_MANUAL=false
 */
import { test, expect } from "@playwright/test";
import { waitForIncoming } from "../../utils/uazapi.mjs";

const PERSONAL = process.env.E2E_PERSONAL_NUMBER || "5551997129135";
const PREFIX = process.env.E2E_PREFIX || "[E2E]";

test.describe("J-03: recebimento manual", () => {
  test.skip(process.env.E2E_MANUAL !== "true", "defina E2E_MANUAL=true pra rodar");

  test("confirma que msg do celular aparece no Inbox", async ({ page }) => {
    const codeWord = `e2e${Date.now().toString(36)}`;
    console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log(`  📱 ENVIE AGORA do celular ${PERSONAL}`);
    console.log(`     pro número conectado, contendo a palavra:`);
    console.log(`     >>> ${codeWord} <<<`);
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");

    // Aguarda receber na UazAPI
    const res = await waitForIncoming(PERSONAL, { timeout: 90_000, contains: codeWord });
    expect(res.received, `timeout: mensagem com "${codeWord}" não chegou em 90s`).toBe(true);
    console.log(`✓ UazAPI recebeu em ${res.ms}ms`);

    // Abre Inbox e confirma que a mensagem chegou lá também
    await page.goto("/app/inbox");
    await page.waitForLoadState("networkidle");

    const conv = page.getByText(/Jonathan Renan/i).first()
      .or(page.getByText(new RegExp(PERSONAL.slice(-8))).first());
    await conv.click({ timeout: 10000 });

    await expect(page.getByText(codeWord)).toBeVisible({ timeout: 30_000 });
  });
});
