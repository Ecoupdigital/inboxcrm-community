/**
 * J-05: Cria campanha [E2E] em DRAFT (não dispara)
 *
 * O dialog "Nova Campanha" tem 4 abas: Básico, Mensagem, Contatos, Agendamento.
 * Criar exige (zod): nome + canal + mensagem; e a audiência (filter_type) precisa
 * estar completa. Fluxo VÁLIDO mínimo dirigido aqui:
 *   Básico  → nome + canal (criado no beforeAll, pois a org de teste não tem)
 *   Mensagem→ template
 *   Contatos→ "Números Customizados" + 1 número fake (audiência sem dispatch)
 * createCampaign apenas INSERE (status draft) — não invoca campaigns-process,
 * então NENHUMA mensagem real é enviada (REGRA DE OURO).
 *
 * A org de teste (storageState) é 73573550 e NÃO tem canal WhatsApp por padrão,
 * então o teste cria um canal UazAPI próprio (igual inbox-core) e limpa depois.
 */
import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

const PREFIX = process.env.E2E_PREFIX || "[E2E]";
const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const svc = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } }
);

test.describe("J-05: campanha draft", () => {
  let channelId: string | null = null;
  let createdName: string | null = null;

  test.beforeAll(async () => {
    const { data, error } = await svc
      .from("channels_crmecoup")
      .insert({
        org_id: TEST_ORG_ID,
        type: "whatsapp",
        provider: "UazAPI",
        is_active: true,
        config_json: {
          token: `e2e-j05-${randomUUID().slice(0, 8)}`,
          instance_name: `${PREFIX} J05 Canal`,
        },
      })
      .select("id")
      .single();
    if (error) throw new Error(`[J-05 beforeAll] canal: ${error.message}`);
    channelId = data.id;
  });

  test.afterAll(async () => {
    if (createdName)
      await svc.from("campaigns_crmecoup").delete().eq("name", createdName);
    if (channelId)
      await svc.from("channels_crmecoup").delete().eq("id", channelId);
  });

  test("cria campanha rascunho — NÃO dispara", async ({ page }) => {
    test.setTimeout(90_000);
    const name = `${PREFIX} campanha ${Date.now()}`;

    await page.goto("/app/campaigns");
    await page.waitForLoadState("networkidle");

    await page
      .getByRole("button", { name: /nova campanha|criar campanha|\+ campanha/i })
      .first()
      .click();

    // Tudo escopado ao dialog (a lista atrás tem comboboxes que poluiriam os
    // locators globais — ex.: filtro de status).
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({ timeout: 8_000 });

    // ── Aba Básico: nome + canal ──────────────────────────────────────────
    await dialog.getByLabel(/nome da campanha/i).fill(name);

    // Abrir o Select de canal (único combobox da aba Básico) e pegar o 1º item.
    await dialog.getByRole("combobox").first().click();
    const firstChannel = page.getByRole("option").first();
    await expect(firstChannel).toBeVisible({ timeout: 8_000 });
    await firstChannel.click();

    // ── Aba Mensagem: template ────────────────────────────────────────────
    await dialog.getByRole("tab", { name: "Mensagem" }).click();
    await dialog
      .getByPlaceholder(/Digite sua mensagem aqui/i)
      .fill(`${PREFIX} mensagem de teste J-05`);

    // ── Aba Contatos: audiência "Números Customizados" + número fake ──────
    await dialog.getByRole("tab", { name: "Contatos" }).click();
    // O trigger do filtro mostra "Por Deals" (default). Abre e troca pra custom.
    await dialog.getByText("Por Deals").first().click();
    await page.getByRole("option", { name: /Números Customizados/i }).click();
    await dialog.getByPlaceholder(/55519999999999/).fill("5551988887777");
    // Aguarda o effect de validação de números marcar 1 válido.
    await page.waitForTimeout(800);

    // ── Criar ─────────────────────────────────────────────────────────────
    await dialog.getByRole("button", { name: /^criar$/i }).click();
    createdName = name; // marca pra cleanup mesmo se um assert falhar

    // Feedback de sucesso na UI (toast) + dialog fecha.
    await expect(page.getByText(/campanha criada/i).first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(dialog).toBeHidden({ timeout: 8_000 });

    // Persistência + REGRA DE OURO: a campanha existe e nasce em DRAFT (não
    // running/sending — createCampaign só insere, não invoca campaigns-process).
    const { data: row, error: rowErr } = await svc
      .from("campaigns_crmecoup")
      .select("id, status")
      .eq("name", name)
      .single();
    expect(rowErr).toBeNull();
    expect(row?.id).toBeTruthy();
    expect(["draft", "scheduled"]).toContain(row?.status ?? "draft");
  });
});
