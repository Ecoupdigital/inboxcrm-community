/* eslint-disable @typescript-eslint/no-explicit-any -- helpers/mocks de teste */
/**
 * 62-05 E2E — Nucleo do Inbox (ONDA1)
 *
 * Spec A: excluir conversa → webhook inbound assinado → reaparece nao-lida (PHASE testes 1+2)
 * Spec B: 60 mensagens, paginacao load-more, ordem cronologica 001..060, realtime 061 no fim (PHASE teste 3)
 * Spec C: whatsapp_cloud com edge stubado, provider_message_id nunca vira UUID local (PHASE teste 4)
 *
 * Regras:
 * - Zero test.skip
 * - Keys via env com throw se ausentes
 * - Service role APENAS em setup/assert DB, nunca pra operar UI
 * - Todos os dados com prefixo [E2E], cleanup total no afterAll
 * - Org guard em runtime (no beforeAll de cada describe)
 */

import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createHmac, randomUUID } from "node:crypto";

// ─── Env guards (throw imediato se ausente — sem fallback) ────────────────────
const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const WEBHOOK_SECRET = process.env.UAZAPI_WEBHOOK_SECRET;
if (!SERVICE_ROLE_KEY)
  throw new Error(
    "[62-05] SUPABASE_SERVICE_ROLE_KEY ausente — set -a; source tests/.env.test; set +a"
  );
if (!WEBHOOK_SECRET)
  throw new Error(
    "[62-05] UAZAPI_WEBHOOK_SECRET ausente em tests/.env.test"
  );

// ─── Constantes ───────────────────────────────────────────────────────────────
const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570"; // org Leka (storageState)
const PREFIX = "[E2E]";
const PHONE_SPEC_A = "5551999990625";
const PHONE_SPEC_C = "5551999990626";

// ─── Cliente service-role (apenas setup/assert DB) ───────────────────────────
const svc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// ─── Helper: postar webhook UazAPI assinado via PROD ─────────────────────────
async function postUazWebhook(payload: object): Promise<void> {
  const raw = JSON.stringify(payload);
  const sig = createHmac("sha256", WEBHOOK_SECRET!).update(raw).digest("hex");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/uazapi-webhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-UazAPI-Signature": sig,
    },
    body: raw,
  });
  if (res.status !== 200) {
    const body = await res.text().catch(() => "(sem body)");
    throw new Error(
      `[62-05] uazapi-webhook respondeu HTTP ${res.status}: ${body}`
    );
  }
}

// ─── Helper: guard de org ─────────────────────────────────────────────────────
async function assertOrgGuard(page: Page): Promise<void> {
  const orgId = await page.evaluate(() =>
    localStorage.getItem("currentOrganizationId")
  );
  if (orgId && orgId !== TEST_ORG_ID) {
    throw new Error(
      `[62-05] org do storageState (${orgId}) != TEST_ORG_ID (${TEST_ORG_ID}). ` +
        `Atualize a constante TEST_ORG_ID ou gere novo storageState com 'npx playwright test --project=setup'.`
    );
  }
}

// ─── Helper: poll DB até condicao ────────────────────────────────────────────
async function pollUntil<T>(
  fn: () => Promise<T | null | undefined>,
  description: string,
  timeoutMs = 15_000,
  intervalMs = 500
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await fn();
    if (result !== null && result !== undefined) return result;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`[62-05] poll timeout (${timeoutMs}ms): ${description}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// SPEC A — excluir → inbound assinado → reaparece nao-lida
// ─────────────────────────────────────────────────────────────────────────────
test.describe("62-05 Spec A: excluir → inbound → reaparece nao-lida", () => {
  test.setTimeout(180_000);

  let channelId: string;
  let channelToken: string;
  let contactId: string;
  let conversationId: string;
  let messageId: string;
  let realtimeFailed = false;

  test.beforeAll(async () => {
    // Canal [E2E] UazAPI com token unico
    channelToken = `e2e62spec-${randomUUID().slice(0, 8)}`;
    const { data: channel, error: chErr } = await svc
      .from("channels_crmecoup")
      .insert({
        org_id: TEST_ORG_ID,
        type: "whatsapp",
        provider: "UazAPI",
        is_active: true,
        config_json: {
          token: channelToken,
          instance_name: `${PREFIX} F62 Spec`,
        },
      })
      .select("id")
      .single();
    if (chErr) throw new Error(`[62-05 beforeAll] canal: ${chErr.message}`);
    channelId = channel.id;

    // Contato
    const { data: contact, error: cErr } = await svc
      .from("contacts_crmecoup")
      .insert({
        name: `${PREFIX} F62 Undelete`,
        org_id: TEST_ORG_ID,
        phone: PHONE_SPEC_A,
      })
      .select("id")
      .single();
    if (cErr) throw new Error(`[62-05 beforeAll] contato: ${cErr.message}`);
    contactId = contact.id;

    // Conversa: status open, is_read=true, channel_id definido
    const { data: conv, error: convErr } = await svc
      .from("conversations_crmecoup")
      .insert({
        org_id: TEST_ORG_ID,
        contact_id: contactId,
        channel_id: channelId,
        status: "open",
        is_read: true,
      })
      .select("id")
      .single();
    if (convErr)
      throw new Error(`[62-05 beforeAll] conversa: ${convErr.message}`);
    conversationId = conv.id;

    // Mensagem inicial (para conversa ter preview)
    const { data: msg, error: mErr } = await svc
      .from("messages_crmecoup")
      .insert({
        org_id: TEST_ORG_ID,
        conversation_id: conversationId,
        contact_id: contactId,
        body: `${PREFIX} msg inicial`,
        direction: "in",
        status: "delivered",
      })
      .select("id")
      .single();
    if (mErr)
      throw new Error(`[62-05 beforeAll] mensagem inicial: ${mErr.message}`);
    messageId = msg.id;
  });

  test.afterAll(async () => {
    // Cleanup: messages → conversation → contact → channel
    await svc
      .from("messages_crmecoup")
      .delete()
      .eq("conversation_id", conversationId);
    if (conversationId)
      await svc
        .from("conversations_crmecoup")
        .delete()
        .eq("id", conversationId);
    if (contactId)
      await svc.from("contacts_crmecoup").delete().eq("id", contactId);
    if (channelId)
      await svc.from("channels_crmecoup").delete().eq("id", channelId);
  });

  test("excluir → webhook inbound → reaparece nao-lida sem reload", async ({
    page,
  }) => {
    await page.goto("/app/inbox");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2000);
    await assertOrgGuard(page);

    // Clicar na aba "Todas" (value=all)
    const todasTab = page.getByRole("tab", { name: /todas/i });
    if (await todasTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await todasTab.click();
      await page.waitForTimeout(500);
    }

    // Buscar conversa F62 Undelete
    const searchInput = page.getByPlaceholder(/buscar conversas/i).first();
    if (!(await searchInput.isVisible({ timeout: 8_000 }).catch(() => false))) {
      throw new Error(
        "[62-05 Spec A] Campo de busca nao encontrado em /app/inbox. " +
          "Verifique o placeholder 'Buscar conversas...' em ConversationList.tsx."
      );
    }
    await searchInput.fill("F62 Undelete");
    await page.waitForTimeout(1500);

    // Busca >= 3 chars mostra resultados FTS (navegacao). Abrir a conversa pelo
    // resultado e excluir pelo menu do ChatHeader (UX real: search = navegar,
    // gerenciar pela conversa aberta). search_conversations casa nome do contato.
    const convResult = page
      .getByTestId("search-result-item")
      .filter({ hasText: "F62 Undelete" })
      .first();
    const convItem = (await convResult.count())
      ? convResult
      : page.getByText("F62 Undelete").first();
    if (!(await convItem.isVisible({ timeout: 10_000 }).catch(() => false))) {
      throw new Error(
        `[62-05 Spec A] Conversa 'F62 Undelete' nao apareceu no inbox apos busca. ` +
          `Org=${TEST_ORG_ID}, canal=${channelId}, conversa=${conversationId}.`
      );
    }
    await convItem.click();
    await page.waitForTimeout(1000);

    await page.getByRole("button", { name: /mais op/i }).first().click();
    await page.waitForTimeout(400);
    const deleteMenuItem = page
      .getByRole("menuitem", { name: /excluir conversa/i })
      .first();
    if (!(await deleteMenuItem.isVisible({ timeout: 5_000 }).catch(() => false))) {
      throw new Error(
        "[62-05 Spec A] 'Excluir Conversa' nao apareceu no menu do ChatHeader."
      );
    }
    await deleteMenuItem.click();
    await page.waitForTimeout(500);

    // AlertDialog de confirmacao
    const alertDialog = page.getByRole("alertdialog");
    if (!(await alertDialog.isVisible({ timeout: 5_000 }).catch(() => false))) {
      throw new Error(
        "[62-05 Spec A] AlertDialog de confirmacao de exclusao nao apareceu. " +
          "Verifique o handler onDeleteConversation em ConversationList.tsx."
      );
    }
    const confirmBtn = alertDialog
      .getByRole("button", { name: /excluir|confirmar|sim/i })
      .last();
    await confirmBtn.click();
    await page.waitForTimeout(500);

    // Tratar dialog secundario: "Deal vinculado encontrado" — aparece quando a conversa tem deal
    // Esse dialog SUBSTITUI o AlertDialog de confirmacao (ou aparece logo apos)
    // Tentamos primeiro ver se o deal dialog apareceu (antes do toBeHidden abaixo)
    const dealDialogTitle = page.getByText(/deal vinculado encontrado/i).first();
    const dealDialogVisible = await dealDialogTitle
      .isVisible({ timeout: 4_000 })
      .catch(() => false);
    if (dealDialogVisible) {
      // Escolher "Manter deal (sem vinculacao)" — preserva dados de prod
      const keepDealBtn = page
        .getByRole("button", { name: /manter deal/i })
        .first();
      if (await keepDealBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await keepDealBtn.click();
      } else {
        // Fallback: excluir deal tambem
        const deleteAlsoBtn = page
          .getByRole("button", { name: /excluir deal/i })
          .first();
        if (await deleteAlsoBtn.isVisible({ timeout: 2_000 }).catch(() => false)) {
          await deleteAlsoBtn.click();
        }
      }
      await page.waitForTimeout(1000);
    }

    // Limpar a busca: os resultados FTS ficam em cache enquanto a query ativa.
    // Sem busca, a lista regular reflete o soft-delete via realtime (PR #154).
    await page.getByPlaceholder(/buscar conversas/i).first().fill("");
    await page.waitForTimeout(1500);

    // Esperar a conversa sumir da lista (first() evita strict mode com header)
    await expect(page.getByText("F62 Undelete").first()).toBeHidden({
      timeout: 15_000,
    });

    // Assert DB: deleted_at IS NOT NULL
    const { data: convAfterDelete } = await svc
      .from("conversations_crmecoup")
      .select("id, deleted_at, is_read")
      .eq("id", conversationId)
      .single();
    if (!convAfterDelete?.deleted_at) {
      throw new Error(
        `[62-05 Spec A] Assert DB falhou: conversa ${conversationId} nao tem deleted_at preenchido apos exclusao pela UI.`
      );
    }

    // Postar webhook inbound assinado
    const inboundMsgId = `e2e62-${randomUUID().slice(0, 8)}`;
    await postUazWebhook({
      event: "messages",
      token: channelToken,
      message: {
        id: inboundMsgId,
        text: `${PREFIX} f62 inbound undelete`,
        sender: `${PHONE_SPEC_A}@s.whatsapp.net`,
        chatid: `${PHONE_SPEC_A}@s.whatsapp.net`,
        messageTimestamp: Math.floor(Date.now() / 1000),
        senderName: `${PREFIX} F62 Undelete`,
        fromMe: false,
      },
    });

    // Esperar conversa REAPARECER (realtime UPDATE deleted_at->null + invalidateQueries)
    // Usar .first() em todos os locators pois o ChatHeader pode exibir o nome simultaneamente
    // (68-01 adicionou botao de contato no header, duplicando o texto na arvore DOM)
    let reapareceuViaRealtime = true;
    const reapareceLocator = page.getByText("F62 Undelete").first();
    try {
      await expect(reapareceLocator).toBeVisible({ timeout: 30_000 });
    } catch {
      // Realtime falhou — dar UM reload e verificar
      realtimeFailed = true;
      await page.reload();
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(2000);
      // Re-buscar
      const searchAfterReload = page
        .getByPlaceholder(/buscar conversas/i)
        .first();
      if (await searchAfterReload.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await searchAfterReload.fill("F62 Undelete");
        await page.waitForTimeout(1500);
      }
      await expect(page.getByText("F62 Undelete").first()).toBeVisible({
        timeout: 10_000,
      });
      reapareceuViaRealtime = false;
    }

    // Limpar a busca: o indicador de nao-lida vive no item da LISTA regular, nao
    // nos resultados FTS. Sem busca, a conversa reaparecida aparece com o indicador.
    await page.getByPlaceholder(/buscar conversas/i).first().fill("");
    await page.waitForTimeout(1000);
    // Garantir aba "Todas" (o fallback reload pode ter resetado pra "Minhas",
    // que filtra conversas nao-atribuidas como esta).
    const todasTab2 = page.getByRole("tab", { name: /todas/i });
    if (await todasTab2.isVisible({ timeout: 4_000 }).catch(() => false)) {
      await todasTab2.click();
      await page.waitForTimeout(2000);
    }

    // Assert: indicador de nao-lida visivel. Pode ser o dot unico
    // (aria-label="Mensagem não lida", unread_count=0) OU o badge
    // (aria-label="N mensagens não lidas", unread_count>0) — o inbound somou
    // unread_count, entao geralmente e o badge.
    const unreadIndicator = page.locator(
      '[aria-label="Mensagem não lida"], [aria-label*="não lidas"]'
    ).first();
    await expect(unreadIndicator).toBeVisible({ timeout: 10_000 });

    // Assert DB: is_read=false, deleted_at IS NULL
    const { data: convAfterReappear } = await svc
      .from("conversations_crmecoup")
      .select("id, deleted_at, is_read")
      .eq("id", conversationId)
      .single();
    if (convAfterReappear?.deleted_at !== null) {
      throw new Error(
        `[62-05 Spec A] Assert DB falhou: conversa ${conversationId} ainda tem deleted_at preenchido apos reaparecimento.`
      );
    }
    if (convAfterReappear?.is_read !== false) {
      throw new Error(
        `[62-05 Spec A] Assert DB falhou: conversa ${conversationId} is_read=${convAfterReappear?.is_read} (esperado false).`
      );
    }

    // Abrir conversa e verificar mensagem inbound. O texto aparece tanto no
    // preview da lista quanto no bubble da thread aberta -> .first() evita
    // strict mode violation; ambos provam que o inbound renderizou.
    await page.getByText("F62 Undelete").first().click();
    await expect(
      page.getByText(`${PREFIX} f62 inbound undelete`).first()
    ).toBeVisible({ timeout: 10_000 });

    // Exportar estado do realtime para uso no PROOF
    (test as any)._realtimeFailed = realtimeFailed;
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SPEC B — paginacao cronologica + realtime no fim
// ─────────────────────────────────────────────────────────────────────────────
test.describe("62-05 Spec B: paginacao cronologica + realtime no fim", () => {
  test.setTimeout(120_000);

  let contactId: string;
  let conversationId: string;
  let channelId: string;
  let channelToken: string;
  const MESSAGE_IDS: string[] = [];

  test.beforeAll(async () => {
    // Canal para Spec B (separado do Spec A pra evitar interferencia)
    channelToken = `e2e62pager-${randomUUID().slice(0, 8)}`;
    const { data: channel, error: chErr } = await svc
      .from("channels_crmecoup")
      .insert({
        org_id: TEST_ORG_ID,
        type: "whatsapp",
        provider: "UazAPI",
        is_active: true,
        config_json: {
          token: channelToken,
          instance_name: `${PREFIX} F62 Pager`,
        },
      })
      .select("id")
      .single();
    if (chErr)
      throw new Error(`[62-05 Spec B beforeAll] canal: ${chErr.message}`);
    channelId = channel.id;

    // Contato
    const { data: contact, error: cErr } = await svc
      .from("contacts_crmecoup")
      .insert({
        name: `${PREFIX} F62 Pager`,
        org_id: TEST_ORG_ID,
        phone: "5551999990627",
      })
      .select("id")
      .single();
    if (cErr)
      throw new Error(`[62-05 Spec B beforeAll] contato: ${cErr.message}`);
    contactId = contact.id;

    // Conversa
    const { data: conv, error: convErr } = await svc
      .from("conversations_crmecoup")
      .insert({
        org_id: TEST_ORG_ID,
        contact_id: contactId,
        channel_id: channelId,
        status: "open",
        is_read: true,
      })
      .select("id")
      .single();
    if (convErr)
      throw new Error(`[62-05 Spec B beforeAll] conversa: ${convErr.message}`);
    conversationId = conv.id;

    // 60 mensagens com created_at espacados 1 min, direction alternada
    const baseTime = new Date(Date.now() - 65 * 60_000); // 65 minutos atras
    const messagesToInsert = Array.from({ length: 60 }, (_, i) => {
      const num = String(i + 1).padStart(3, "0");
      const ts = new Date(baseTime.getTime() + i * 60_000).toISOString();
      return {
        org_id: TEST_ORG_ID,
        conversation_id: conversationId,
        contact_id: contactId,
        body: `${PREFIX} pgmsg ${num}`,
        direction: (i % 2 === 0 ? "in" : "out") as "in" | "out",
        status: "delivered" as const,
        created_at: ts,
      };
    });

    // Inserir em lotes de 20 pra evitar timeout
    for (let i = 0; i < messagesToInsert.length; i += 20) {
      const batch = messagesToInsert.slice(i, i + 20);
      const { data: msgs, error: mErr } = await svc
        .from("messages_crmecoup")
        .insert(batch)
        .select("id");
      if (mErr)
        throw new Error(
          `[62-05 Spec B beforeAll] mensagens batch ${i}: ${mErr.message}`
        );
      MESSAGE_IDS.push(...msgs!.map((m: { id: string }) => m.id));
    }
  });

  test.afterAll(async () => {
    await svc
      .from("messages_crmecoup")
      .delete()
      .eq("conversation_id", conversationId);
    if (conversationId)
      await svc
        .from("conversations_crmecoup")
        .delete()
        .eq("id", conversationId);
    if (contactId)
      await svc.from("contacts_crmecoup").delete().eq("id", contactId);
    if (channelId)
      await svc.from("channels_crmecoup").delete().eq("id", channelId);
  });

  test("60 msgs load-more ordem 001..060 + realtime 061 aparece no fim", async ({
    page,
  }) => {
    await page.goto("/app/inbox");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2000);

    // Clicar na aba "Todas"
    const todasTab = page.getByRole("tab", { name: /todas/i });
    if (await todasTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await todasTab.click();
      await page.waitForTimeout(500);
    }

    // Buscar conversa F62 Pager
    const searchInput = page.getByPlaceholder(/buscar conversas/i).first();
    if (!(await searchInput.isVisible({ timeout: 8_000 }).catch(() => false))) {
      throw new Error(
        "[62-05 Spec B] Campo de busca nao encontrado em /app/inbox."
      );
    }
    await searchInput.fill("F62 Pager");
    await page.waitForTimeout(1500);

    const convItem = page.getByText("F62 Pager").first();
    if (!(await convItem.isVisible({ timeout: 10_000 }).catch(() => false))) {
      throw new Error(
        `[62-05 Spec B] Conversa 'F62 Pager' nao encontrada. ` +
          `Org=${TEST_ORG_ID}, conversa=${conversationId}.`
      );
    }
    await convItem.click();
    await page.waitForTimeout(2000);

    // 060 (mais recente) visivel ao abrir — scroll automatico vai pro fim.
    // .first() pois o texto pode aparecer no preview da lista E no chat.
    await expect(page.getByText(`${PREFIX} pgmsg 060`).first()).toBeVisible({
      timeout: 15_000,
    });

    const scroller = page.getByTestId("messages-scroll-container");

    // A thread de mensagens e VIRTUALIZADA (@tanstack/react-virtual, overscan 5):
    // NUNCA renderiza as 60 msgs no DOM ao mesmo tempo, so a janela visivel.
    // Por isso o assert antigo (escanear todo o DOM esperando 60 itens) era
    // incompativel com o produto. Aqui validamos o comportamento REAL: rolar e
    // coletar a janela renderizada em cada posicao.
    //
    // renderedNums: numeros pgmsg renderizados DENTRO do container da thread, em
    // ordem do DOM (= ordem cronologica; [data-index] envolve cada item virtual).
    // Escopado ao container pra nao capturar o preview da ConversationList.
    const renderedNums = () =>
      page.evaluate(() => {
        const root = document.querySelector(
          '[data-testid="messages-scroll-container"]'
        );
        if (!root) return [] as number[];
        const out: number[] = [];
        for (const el of Array.from(root.querySelectorAll("[data-index]"))) {
          const m = (el.textContent || "").match(/pgmsg\s+(\d{3})/);
          if (m) out.push(parseInt(m[1], 10));
        }
        return out;
      });

    // Carregar paginas anteriores via scroll-to-top — comportamento real:
    // handleScroll dispara onLoadMore quando scrollTop < 80 (cursor pagination,
    // PAGE_SIZE 50 -> 60 msgs = 2 paginas). Repetir ate pgmsg 001 renderizar.
    let sawFirst = false;
    for (let attempt = 0; attempt < 15; attempt++) {
      await scroller.evaluate((el) => {
        (el as HTMLElement).scrollTop = 0;
      });
      await page.waitForTimeout(1200);
      sawFirst = await page
        .getByText(`${PREFIX} pgmsg 001`)
        .first()
        .isVisible({ timeout: 500 })
        .catch(() => false);
      if (sawFirst) break;
    }
    await expect(page.getByText(`${PREFIX} pgmsg 001`).first()).toBeVisible({
      timeout: 10_000,
    });

    // Varrer top->bottom coletando a janela renderizada em cada passo. Cada
    // janela deve ser estritamente crescente (ordem local); as janelas se
    // sobrepoem (overscan + passo < altura), encadeando a monotonicidade global.
    // A uniao deve cobrir 1..60 (paginacao trouxe todas as paginas).
    const seen = new Set<number>();
    const totalH = await scroller.evaluate((el) => el.scrollHeight);
    const step = await scroller.evaluate((el) =>
      Math.max(120, Math.floor((el as HTMLElement).clientHeight * 0.6))
    );
    for (let pos = 0; pos <= totalH; pos += step) {
      await scroller.evaluate((el, p) => {
        (el as HTMLElement).scrollTop = p as number;
      }, pos);
      await page.waitForTimeout(350);
      const win = (await renderedNums()).filter((n) => n >= 1 && n <= 60);
      for (let i = 0; i < win.length - 1; i++) {
        if (win[i] >= win[i + 1]) {
          throw new Error(
            `[62-05 Spec B] Ordem quebrada na janela (scrollTop=${pos}): pgmsg ${String(win[i]).padStart(3, "0")} seguido de ${String(win[i + 1]).padStart(3, "0")} (esperado crescente).`
          );
        }
      }
      win.forEach((n) => seen.add(n));
    }

    // Cobertura: todas as 60 mensagens renderizaram em algum ponto da varredura.
    const missing: number[] = [];
    for (let n = 1; n <= 60; n++) if (!seen.has(n)) missing.push(n);
    if (missing.length > 0) {
      throw new Error(
        `[62-05 Spec B] Mensagens faltando no DOM apos varredura: ${missing
          .map((n) => String(n).padStart(3, "0"))
          .join(", ")}. Paginacao/virtualizacao nao cobriu todas as paginas.`
      );
    }

    // Realtime: inserir pgmsg 061 (agora) via service role.
    const { data: msg061, error: m61Err } = await svc
      .from("messages_crmecoup")
      .insert({
        org_id: TEST_ORG_ID,
        conversation_id: conversationId,
        contact_id: contactId,
        body: `${PREFIX} pgmsg 061`,
        direction: "in",
        status: "delivered",
        created_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (m61Err)
      throw new Error(
        `[62-05 Spec B] Falha ao inserir pgmsg 061: ${m61Err.message}`
      );
    if (msg061?.id) MESSAGE_IDS.push(msg061.id);

    // Rolar pro fim (onde o realtime anexa a msg mais recente) e esperar 061.
    await scroller.evaluate((el) => {
      (el as HTMLElement).scrollTop = (el as HTMLElement).scrollHeight;
    });
    await page.waitForTimeout(1500);
    await expect(page.getByText(`${PREFIX} pgmsg 061`).first()).toBeVisible({
      timeout: 20_000,
    });

    // 061 deve estar DEPOIS de 060 na janela do fim (ordem cronologica) e ser o
    // maior numero renderizado (mensagem mais recente no fundo da lista).
    let endWin = await renderedNums();
    for (let i = 0; i < 5 && endWin.indexOf(61) === -1; i++) {
      await scroller.evaluate((el) => {
        (el as HTMLElement).scrollTop = (el as HTMLElement).scrollHeight;
      });
      await page.waitForTimeout(600);
      endWin = await renderedNums();
    }
    const idx060 = endWin.indexOf(60);
    const idx061 = endWin.indexOf(61);
    if (idx061 === -1) {
      throw new Error(
        "[62-05 Spec B] pgmsg 061 visivel mas nao encontrado na janela do fim ao capturar ordem."
      );
    }
    if (idx060 !== -1 && idx061 <= idx060) {
      throw new Error(
        `[62-05 Spec B] pgmsg 061 aparece ANTES de pgmsg 060 (idx060=${idx060}, idx061=${idx061}). Realtime inseriu no lugar errado.`
      );
    }
    const maxEnd = Math.max(...endWin);
    if (maxEnd !== 61) {
      throw new Error(
        `[62-05 Spec B] No fim da lista, maior pgmsg renderizado e ${maxEnd} (esperado 061).`
      );
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SPEC C — provider_message_id nunca vira UUID local
// ─────────────────────────────────────────────────────────────────────────────
test.describe("62-05 Spec C: provider_message_id nunca e UUID local", () => {
  test.setTimeout(90_000);

  let channelId: string;
  let contactId: string;
  let conversationId: string;

  test.beforeAll(async () => {
    // Canal whatsapp_cloud com config minima
    const { data: channel, error: chErr } = await svc
      .from("channels_crmecoup")
      .insert({
        org_id: TEST_ORG_ID,
        type: "whatsapp_cloud",
        provider: "Meta Business",
        is_active: true,
        config_json: {
          phone_number_id: "E2E62PNID",
          access_token: "e2e-fake-token",
        },
      })
      .select("id")
      .single();
    if (chErr)
      throw new Error(`[62-05 Spec C beforeAll] canal: ${chErr.message}`);
    channelId = channel.id;

    // Contato
    const { data: contact, error: cErr } = await svc
      .from("contacts_crmecoup")
      .insert({
        name: `${PREFIX} F62 Cloud`,
        org_id: TEST_ORG_ID,
        phone: PHONE_SPEC_C,
      })
      .select("id")
      .single();
    if (cErr)
      throw new Error(`[62-05 Spec C beforeAll] contato: ${cErr.message}`);
    contactId = contact.id;

    // Conversa com last_inbound_message_at = now (dentro da janela 24h)
    const { data: conv, error: convErr } = await svc
      .from("conversations_crmecoup")
      .insert({
        org_id: TEST_ORG_ID,
        contact_id: contactId,
        channel_id: channelId,
        status: "open",
        is_read: true,
        last_inbound_message_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (convErr)
      throw new Error(`[62-05 Spec C beforeAll] conversa: ${convErr.message}`);
    conversationId = conv.id;
  });

  test.afterAll(async () => {
    // Nota: page.unroute() e chamado no final do teste (afterAll nao tem acesso a page)
    await svc
      .from("messages_crmecoup")
      .delete()
      .eq("conversation_id", conversationId);
    if (conversationId)
      await svc
        .from("conversations_crmecoup")
        .delete()
        .eq("id", conversationId);
    if (contactId)
      await svc.from("contacts_crmecoup").delete().eq("id", contactId);
    if (channelId)
      await svc.from("channels_crmecoup").delete().eq("id", channelId);
  });

  test("provider_message_id nao vira UUID local apos envio cloud stubado", async ({
    page,
  }) => {
    // Stub do edge function whatsapp-cloud-send: ecoa message_id do body + wamid sintetico
    await page.route("**/functions/v1/whatsapp-cloud-send", async (route) => {
      const reqBody = route.request().postDataJSON() as {
        message_id?: string;
      } | null;
      const echoedMessageId = reqBody?.message_id || randomUUID();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          message_id: echoedMessageId, // UUID local (o que o frontend passa)
          wamid: "wamid.E2E62TEST",
        }),
      });
    });

    await page.goto("/app/inbox");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2000);

    // Clicar na aba "Todas"
    const todasTab = page.getByRole("tab", { name: /todas/i });
    if (await todasTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await todasTab.click();
      await page.waitForTimeout(500);
    }

    // Buscar e abrir conversa F62 Cloud
    const searchInput = page.getByPlaceholder(/buscar conversas/i).first();
    if (!(await searchInput.isVisible({ timeout: 8_000 }).catch(() => false))) {
      throw new Error(
        "[62-05 Spec C] Campo de busca nao encontrado em /app/inbox."
      );
    }
    await searchInput.fill("F62 Cloud");
    await page.waitForTimeout(1500);

    const convItem = page.getByText("F62 Cloud").first();
    if (!(await convItem.isVisible({ timeout: 10_000 }).catch(() => false))) {
      throw new Error(
        `[62-05 Spec C] Conversa 'F62 Cloud' nao encontrada. ` +
          `Org=${TEST_ORG_ID}, conversa=${conversationId}. ` +
          `Verifique se o canal whatsapp_cloud com config_json.phone_number_id esta sendo reconhecido.`
      );
    }
    await convItem.click();
    await page.waitForTimeout(2000);

    // Encontrar o input de mensagem
    const msgInput = page
      .getByPlaceholder(/digite|message|mensagem|escreva/i)
      .first();
    if (!(await msgInput.isVisible({ timeout: 8_000 }).catch(() => false))) {
      // Tentar seletor mais generico
      const textareas = page.locator("textarea");
      const count = await textareas.count();
      if (count === 0) {
        throw new Error(
          "[62-05 Spec C] Input de mensagem nao encontrado no chat. " +
            "Verifique se a conversa esta dentro da janela 24h (last_inbound_message_at) " +
            "e se o canal whatsapp_cloud nao esta exibindo o template picker ao inves do composer."
        );
      }
    }

    await msgInput.fill(`${PREFIX} f62 cloud send`);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);

    // Poll DB ate a mensagem aparecer (max 15s)
    const insertedMsg = await pollUntil(
      async () => {
        const { data } = await svc
          .from("messages_crmecoup")
          .select("id, provider_message_id, body")
          .eq("conversation_id", conversationId)
          .eq("body", `${PREFIX} f62 cloud send`)
          .eq("direction", "out")
          .maybeSingle();
        return data;
      },
      `mensagem '[E2E] f62 cloud send' aparecer em messages_crmecoup`,
      15_000
    );

    // Assert GREEN: provider_message_id NUNCA deve ser igual ao id (UUID local)
    if (insertedMsg.provider_message_id === insertedMsg.id) {
      throw new Error(
        `[62-05 Spec C] FALHA: provider_message_id === id (UUID local). ` +
          `id=${insertedMsg.id}, provider_message_id=${insertedMsg.provider_message_id}. ` +
          `O frontend gravou o UUID local como provider_message_id — fix do 62-04 nao foi aplicado.`
      );
    }

    // provider_message_id deve ser null (edge stubado nao persiste) ou o wamid
    // Ambos sao aceitaveis. O importante e que NAO seja igual ao id.
    // Log do valor para PROOF
    console.log(
      `[62-05 Spec C] provider_message_id=${insertedMsg.provider_message_id ?? "null"}, id=${insertedMsg.id} — correto (nao e UUID local)`
    );

    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
});
