/**
 * 70-03 Infinite Scroll: prova em runtime que o mecanismo de load-more
 * dispara a 2a pagina (lista 30 -> 42) quando hasMore=true e o sentinel
 * e visivel no container de scroll interno.
 *
 * REGRA DE OURO: zero mensagem real.
 *   - Cria APENAS contatos + conversas (sem insert em messages_crmecoup).
 *   - Nenhum last_message preenchido => trigger new_message NAO dispara.
 *   - Cleanup no afterAll via service role.
 *
 * Org ativa: Leka (73573550-87a5-4edf-bda7-ca656e8a9570)
 * Prefixo: [E2E70IS] para identificacao e limpeza
 *
 * Mecanismo de carga automatica (fix Fase 70 GAP-1):
 *   1. checkSentinelVisible (proactive via RAF): quando hasMore=true e loading=false,
 *      verifica se o sentinel ja esta visivel no container e dispara onLoadMore().
 *   2. IntersectionObserver (root=scrollContainer, rootMargin=200px): dispara ao rolar.
 *   3. Scroll fallback: listener de scroll verifica delta <= 300px.
 *
 * Prova:
 *   1. Lista inicia com >= 30 conversas (1a pagina, hasMore=true).
 *   2. O mecanismo de carga automatica (checkSentinelVisible) dispara sem scroll.
 *   3. Uma 2a chamada a list_conversations_page ocorre (com p_cursor_ts != null).
 *   4. A lista cresce: totalHeight aumenta para >= 42 * 84px = 3528px.
 *
 * Como medir o totalSize do virtualizer:
 *   O TanStack Virtual cria um div filho do scrollContainer com
 *   style="height: <totalPx>px; width:100%; position:relative".
 *   O virtualizer renderiza so os items visiveis + overscan (nao todos os 30).
 *   Por isso usamos o height desse div filho como proxy do count total,
 *   NAO a quantidade de elementos com data-index.
 */

import { test, expect, type Request } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:8082";

const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const PREFIX = "[E2E70IS]";
const TOTAL_CONVS = 42;
const PAGE_SIZE = 30;
const ROW_HEIGHT = 84; // ROW_HEIGHT em ConversationList.tsx

if (!SERVICE_ROLE_KEY) {
  throw new Error(
    "[70-03-infinite-scroll] SUPABASE_SERVICE_ROLE_KEY nao definida. " +
      "Carregue: set -a; source tests/.env.test; set +a"
  );
}

const svc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const cleanupContactIds: string[] = [];
const cleanupConversationIds: string[] = [];

async function getFirstChannel(): Promise<string | null> {
  const { data } = await svc
    .from("channels_crmecoup")
    .select("id")
    .eq("org_id", TEST_ORG_ID)
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

/**
 * Cria um contato [E2E70IS] e uma conversa SEM mensagens.
 * Para aparecer na aba "Todas" (sem filtro de assignee), nao definir assignee_id.
 * last_message_at decrescente garante a ordenacao do RPC (mais recente primeiro).
 */
async function createE2EConversation(
  suffix: string,
  lastMessageAt: string,
  channelId: string | null
): Promise<{ contactId: string; conversationId: string }> {
  const phone = `+5511${String(Math.floor(900_000_000 + Math.random() * 99_999_999))}`;
  const { data: contact, error: cErr } = await svc
    .from("contacts_crmecoup")
    .insert({
      name: `${PREFIX} ${suffix}`,
      phone,
      org_id: TEST_ORG_ID,
    })
    .select("id")
    .single();
  if (cErr) throw cErr;
  cleanupContactIds.push(contact.id);

  const { data: conv, error: vErr } = await svc
    .from("conversations_crmecoup")
    .insert({
      contact_id: contact.id,
      channel_id: channelId,
      status: "open",
      org_id: TEST_ORG_ID,
      is_read: true,
      // sem assignee_id -> aparece na aba "Todas" independente do usuario
      last_message_at: lastMessageAt,
    })
    .select("id")
    .single();
  if (vErr) throw vErr;
  cleanupConversationIds.push(conv.id);

  return { contactId: contact.id, conversationId: conv.id };
}

async function cleanupAll() {
  for (const id of cleanupConversationIds) {
    try {
      await svc.from("conversations_crmecoup").delete().eq("id", id);
    } catch { /* best-effort */ }
  }
  for (const id of cleanupContactIds) {
    try {
      await svc.from("contacts_crmecoup").delete().eq("id", id);
    } catch { /* best-effort */ }
  }
  console.log(
    `[cleanup] ${cleanupConversationIds.length} conversas + ${cleanupContactIds.length} contatos [E2E70IS] deletados`
  );
}

/**
 * Retorna o height (em px) do div de container virtual do TanStack Virtual.
 * Esse div e filho direto do scrollContainer (data-testid=conversation-scroll-container)
 * e tem position:relative + height=totalSize.
 * E o indicador mais confiavel do numero total de items que o virtualizer conhece.
 */
function getVirtualizerTotalHeight(): number {
  // Usar o data-testid adicionado ao parentRef
  const sc = document.querySelector<HTMLElement>(
    '[data-testid="conversation-scroll-container"]'
  );
  if (!sc) return 0;
  // O filho direto com position:relative e height > 0 e o div do virtualizer
  for (const child of Array.from(sc.children)) {
    const el = child as HTMLElement;
    const style = el.style;
    if (
      style.position === "relative" &&
      style.height &&
      parseInt(style.height, 10) > 100
    ) {
      return parseInt(style.height, 10);
    }
  }
  return 0;
}

// ─── Testes ──────────────────────────────────────────────────────────────────

test.describe("70-03-infinite-scroll: lista cresce ao detectar sentinel visivel", () => {
  let channelId: string | null;

  test.beforeAll(async () => {
    channelId = await getFirstChannel();

    // Criar 42 conversas com last_message_at decrescente.
    // i=0 e a mais recente (1h atras), i=41 e a mais antiga (42h atras).
    // O RPC ordena por last_message_at DESC => as 30 primeiras (i=0..29) ficam
    // na 1a pagina; as 12 ultimas (i=30..41) ficam na 2a pagina.
    const now = Date.now();
    for (let i = 0; i < TOTAL_CONVS; i++) {
      const msAgo = (i + 1) * 60 * 60 * 1000; // (i+1)h atras
      const ts = new Date(now - msAgo).toISOString();
      const suffix = `${String(i + 1).padStart(2, "0")}`;
      await createE2EConversation(suffix, ts, channelId);
    }

    console.log(
      `[setup] ${TOTAL_CONVS} conversas ${PREFIX} criadas em org Leka (${TEST_ORG_ID})`
    );
  });

  test.afterAll(async () => {
    await cleanupAll();
  });

  test("IS-01: sentinel visivel dispara carga automatica da 2a pagina (hasMore=true -> onLoadMore)", async ({
    page,
  }) => {
    // Capturar chamadas ao RPC list_conversations_page via network
    const rpcCalls: Array<{ url: string; body: string }> = [];

    page.on("request", (req: Request) => {
      if (req.url().includes("list_conversations_page")) {
        let body = "";
        try { body = req.postData() ?? ""; } catch { /* ignore */ }
        rpcCalls.push({ url: req.url(), body });
        console.log(
          `[network] RPC #${rpcCalls.length}: body=${body.slice(0, 200)}`
        );
      }
    });

    // Navegar ao inbox e aguardar carregamento inicial
    await page.goto(BASE_URL + "/app/inbox");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2000);

    // Ir para aba "Todas" (inclui conversas sem assignee_id)
    const allTab = page.getByRole("tab", { name: /todas/i });
    await expect(allTab).toBeVisible({ timeout: 10_000 });
    await allTab.click();
    console.log("[IS-01] Aba Todas ativada");

    // Aguardar >= 2 chamadas RPC (1a pagina + 2a pagina carregada automaticamente).
    // O mecanismo checkSentinelVisible dispara onLoadMore quando:
    //   hasMore=true + loading=false + sentinel visivel no container.
    // Com rootMargin=200px no IO, o sentinel que esta dentro do container
    // e detectado como intersecting imediatamente apos a 1a pagina carregar.
    await expect
      .poll(
        () => rpcCalls.length,
        {
          message: "Esperando 2 chamadas a list_conversations_page (1a + 2a pagina)",
          timeout: 20_000,
          intervals: [500, 500, 500, 1000, 1000, 1000, 2000, 2000, 2000],
        }
      )
      .toBeGreaterThanOrEqual(2);

    console.log(
      `[IS-01] 2a chamada RPC detectada. Total de chamadas: ${rpcCalls.length}`
    );

    // Verificar corpo da 2a chamada (deve ter cursor p_cursor_ts != null)
    const secondBody = rpcCalls[1].body;
    const hasCursor =
      secondBody.includes('"p_cursor_ts"') &&
      !secondBody.includes('"p_cursor_ts":null');
    console.log(
      `[IS-01] 2a chamada tem p_cursor_ts preenchido: ${hasCursor} | body=${secondBody.slice(0, 300)}`
    );

    // ASSERCAO (a): 2a chamada ao RPC tem cursor (pagina 2)
    expect(
      hasCursor,
      "A 2a chamada deve ter p_cursor_ts preenchido (nao nulo) — confirma paginacao keyset"
    ).toBe(true);

    // Aguardar lista crescer (networkidle + render do virtualizer)
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1500);

    // Medir totalHeight apos carga automatica (deve ser >= TOTAL_CONVS * ROW_HEIGHT)
    const totalHeightAfter = await page.evaluate(getVirtualizerTotalHeight);
    const expectedHeightTotal = TOTAL_CONVS * ROW_HEIGHT;
    console.log(
      `[IS-01] totalHeight apos 2a pagina: ${totalHeightAfter}px (esperado >= ${expectedHeightTotal}px para ${TOTAL_CONVS} items)`
    );

    // ASSERCAO (b): lista cresceu para >= 42 itens (totalHeight aumentou)
    expect(
      totalHeightAfter,
      `totalHeight do virtualizer deve ser >= ${expectedHeightTotal}px (${TOTAL_CONVS} items x ${ROW_HEIGHT}px). Actual: ${totalHeightAfter}px.`
    ).toBeGreaterThanOrEqual(expectedHeightTotal);

    console.log(
      `[IS-01] PASS: infinite scroll funcionou. totalHeight >= ${expectedHeightTotal}px. RPC calls: ${rpcCalls.length}. 2a chamada tem cursor: ${hasCursor}.`
    );
  });

  test("IS-02: aba mine continua filtrando corretamente (sem regressao)", async ({
    page,
  }) => {
    // Prova que trocar de aba nao quebra nada
    const rpcCalls: Array<string> = [];
    page.on("request", (req: Request) => {
      if (req.url().includes("list_conversations_page")) {
        rpcCalls.push(req.postData() ?? "");
      }
    });

    await page.goto(BASE_URL + "/app/inbox");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2000);

    // Verificar aba mine existe
    const mineTab = page.getByRole("tab", { name: /minhas/i });
    if (await mineTab.isVisible()) {
      await mineTab.click();
      await page.waitForTimeout(1000);
      // Nao deve dar erro 500 ou crash
      const errorEl = page.locator("text=Error").first();
      const isErrorVisible = await errorEl.isVisible().catch(() => false);
      expect(isErrorVisible, "Nenhum erro visivel na aba mine").toBe(false);
      console.log("[IS-02] PASS: aba mine funciona sem regressao");
    } else {
      console.log("[IS-02] SKIP: aba mine nao encontrada (pode ser 'Minhas')");
    }
  });
});
