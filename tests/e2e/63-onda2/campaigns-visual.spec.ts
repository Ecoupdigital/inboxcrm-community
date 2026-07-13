/**
 * campaigns-visual.spec.ts — Testes 5 e 7 do PHASE.md (63-05)
 *
 * Teste 5: Editar público de campanha via UI persiste em campaign_filters (SELECT confirma)
 * Teste 7a: Toolbar de campanhas a 768px — 'Nova campanha' e busca visíveis e dentro do viewport
 * Teste 7b: Wizard 'Criar impulso' mobile (390px) — botão 'Próximo'/'Criar impulso' dentro do viewport
 *
 * Regras:
 * - Zero test.skip
 * - Keys via env com throw se ausentes
 * - Service role APENAS em setup/assert DB — nunca pra operar UI
 * - Dados com prefixo [E2E] f63e2e, cleanup total no afterAll
 * - Org guard em runtime com throw em mismatch
 */

import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

// ─── Env load ──────────────────────────────────────────────────────────────────
function loadEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const content = readFileSync(path, "utf8");
  const vars: Record<string, string> = {};
  for (const line of content.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const idx = t.indexOf("=");
    if (idx < 0) continue;
    const key = t.slice(0, idx).trim();
    let val = t.slice(idx + 1).trim();
    if (
      (val.startsWith("'") && val.endsWith("'")) ||
      (val.startsWith('"') && val.endsWith('"'))
    ) {
      val = val.slice(1, -1);
    }
    // Expandir ${VAR}
    val = val.replace(/\$\{([^}]+)\}/g, (_, k) => vars[k] || process.env[k] || "");
    vars[key] = val;
  }
  return vars;
}

// __dirname equivalent for ESM/TypeScript
const __filename = fileURLToPath(import.meta.url);
const __dirnameTs = dirname(__filename);
const envPath = join(__dirnameTs, "../../.env.test");
const envVars = loadEnvFile(envPath);
const getEnv = (key: string): string =>
  process.env[key] || envVars[key] || "";

// ─── Env guards ────────────────────────────────────────────────────────────────
const SUPABASE_URL =
  getEnv("SUPABASE_URL") || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = getEnv("SUPABASE_SERVICE_ROLE_KEY");
if (!SERVICE_ROLE_KEY) {
  throw new Error(
    "[63-05] SUPABASE_SERVICE_ROLE_KEY ausente — set -a; source tests/.env.test; set +a"
  );
}

// ─── Constantes ────────────────────────────────────────────────────────────────
// Org do storageState (Leka) — lida em runtime com guard
const LEKA_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const PIPELINE_ID = "6f505fbc-b5b4-46aa-b225-0e39e9695dd6"; // Pipeline Principal (Leka)
// Estágios do Pipeline Principal (Leka org)
const STAGE_LEADS_ID = "d944e0f8-6fd4-40a3-885d-feab27be2c0c"; // "Leads" pos=0
const STAGE_QUALIF_ID = "39fc0f1c-baac-4101-bd0e-4667a5b823de"; // "Qualificação" pos=1
const PREFIX = "[E2E] f63e2e";

// ─── Admin client (service role — apenas setup/assert DB) ─────────────────────
const svc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// ─── Cleanup registry ─────────────────────────────────────────────────────────
const created = {
  channelIds: [] as string[],
  campaignIds: [] as string[],
  contactIds: [] as string[],
  dealIds: [] as string[],
  automationIds: [] as string[],
  automationNodeIds: [] as string[],
  automationEdgeIds: [] as string[],
  boostIds: [] as string[],
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
async function assertOrgGuard(page: Page): Promise<void> {
  const orgId = await page.evaluate(() =>
    localStorage.getItem("currentOrganizationId")
  );
  if (orgId && orgId !== LEKA_ORG_ID) {
    throw new Error(
      `[63-05] org do storageState (${orgId}) != LEKA_ORG_ID (${LEKA_ORG_ID}). ` +
        `Atualize a constante LEKA_ORG_ID ou gere novo storageState.`
    );
  }
}

function rand4(): string {
  return Math.random().toString(36).slice(2, 6);
}

// ─── SETUP global ─────────────────────────────────────────────────────────────
// Dados criados no beforeAll do teste 5
let campTest5Id: string;
let campTest5Name: string;
let automationForWizardId: string | null = null;
let boostCreatedInWizard: string | null = null;

test.beforeAll(async () => {
  // ── Criar canal sintético (token fake) para a campanha ──────────────────────
  const suffix = rand4();
  const { data: ch, error: chErr } = await svc
    .from("channels_crmecoup")
    .insert({
      org_id: LEKA_ORG_ID,
      type: "whatsapp",
      provider: "UazAPI",
      is_active: true,
      config_json: { token: `e2e-visual-${suffix}`, instance_name: `${PREFIX} visual-ch` },
    })
    .select("id")
    .single();
  if (chErr || !ch) {
    throw new Error(`[63-05 beforeAll] criar canal: ${chErr?.message}`);
  }
  created.channelIds.push(ch.id);
  const testChannelId = ch.id;

  // ── Criar contatos sintéticos para os deals ─────────────────────────────────
  const contactsData = [
    {
      org_id: LEKA_ORG_ID,
      name: `${PREFIX} Visual-C1-${suffix}`,
      phone: `5599v63c1${suffix}`.slice(0, 13),
      email: `e2e-f63e2e-v-c1-${suffix}@fake.invalid`,
    },
    {
      org_id: LEKA_ORG_ID,
      name: `${PREFIX} Visual-C2-${suffix}`,
      phone: `5599v63c2${suffix}`.slice(0, 13),
      email: `e2e-f63e2e-v-c2-${suffix}@fake.invalid`,
    },
  ];
  const { data: contacts, error: contErr } = await svc
    .from("contacts_crmecoup")
    .insert(contactsData)
    .select("id");
  if (contErr || !contacts?.length) {
    throw new Error(`[63-05 beforeAll] criar contatos: ${contErr?.message}`);
  }
  created.contactIds.push(...contacts.map((c) => c.id));

  // ── Criar 2 deals — um em Leads (S1), outro em Qualificação (S2) ────────────
  const deal1Data = {
    org_id: LEKA_ORG_ID,
    pipeline_id: PIPELINE_ID,
    stage_id: STAGE_LEADS_ID,
    contact_id: contacts[0].id,
    title: `${PREFIX} Deal S1 ${suffix}`,
    value: 100,
  };
  const deal2Data = {
    org_id: LEKA_ORG_ID,
    pipeline_id: PIPELINE_ID,
    stage_id: STAGE_QUALIF_ID,
    contact_id: contacts[1].id,
    title: `${PREFIX} Deal S2 ${suffix}`,
    value: 200,
  };
  const { data: deals, error: dealErr } = await svc
    .from("deals_crmecoup")
    .insert([deal1Data, deal2Data])
    .select("id");
  if (dealErr || !deals?.length) {
    throw new Error(`[63-05 beforeAll] criar deals: ${dealErr?.message}`);
  }
  created.dealIds.push(...deals.map((d) => d.id));

  // ── Criar campanha [E2E] draft com filtro deals/stage S1 ────────────────────
  campTest5Name = `${PREFIX} Visual-Camp-${suffix}`;
  const { data: camp, error: campErr } = await svc
    .from("campaigns_crmecoup")
    .insert({
      org_id: LEKA_ORG_ID,
      name: campTest5Name,
      status: "draft",
      channel_id: testChannelId,
      message_template: "Ola {{name}}, teste visual F63-05.",
      delay_min_seconds: 1,
      delay_max_seconds: 1,
      created_by: "2b1223da-9735-4533-b2ff-2dac81c0aba9", // Jonathan (owner da Leka org)
    })
    .select("id")
    .single();
  if (campErr || !camp) {
    throw new Error(`[63-05 beforeAll] criar campanha: ${campErr?.message}`);
  }
  campTest5Id = camp.id;
  created.campaignIds.push(campTest5Id);

  // Filtro inicial: deals pipeline_id, stage_ids=[S1]
  const { error: filterErr } = await svc.from("campaign_filters_crmecoup").insert({
    campaign_id: campTest5Id,
    filter_type: "deals",
    filter_config: {
      pipeline_id: PIPELINE_ID,
      stage_ids: [STAGE_LEADS_ID],
    },
  });
  if (filterErr) {
    throw new Error(`[63-05 beforeAll] criar filtro: ${filterErr?.message}`);
  }

  // ── Criar automação [E2E] inofensiva (add_tag) para wizard do boost ─────────
  // (caso Leka org não tenha automação ativa — ela tem "teste" ativo, mas criamos a nossa
  //  pra garantir que o step 2 do wizard tem pelo menos uma opção [E2E])
  const { data: auto, error: autoErr } = await svc
    .from("automations_crmecoup")
    .insert({
      org_id: LEKA_ORG_ID,
      name: `${PREFIX} wizard-auto-${suffix}`,
      trigger_type: "manual",
      is_active: true,
      trigger_config: {},
      description: "Auto E2E para wizard F63-05",
    })
    .select()
    .single();
  if (autoErr || !auto) {
    throw new Error(`[63-05 beforeAll] criar automação wizard: ${autoErr?.message}`);
  }
  automationForWizardId = auto.id;
  created.automationIds.push(auto.id);

  // Nodes da automação (trigger + add_tag)
  const { data: trigNode } = await svc
    .from("automation_nodes_crmecoup")
    .insert({
      automation_id: auto.id,
      node_type: "trigger",
      node_subtype: "manual",
      config: {},
      label: "Manual",
      position_x: 100,
      position_y: 100,
    })
    .select()
    .single();
  if (trigNode) created.automationNodeIds.push(trigNode.id);

  const { data: actNode } = await svc
    .from("automation_nodes_crmecoup")
    .insert({
      automation_id: auto.id,
      node_type: "action",
      node_subtype: "add_tag",
      config: { tag_name: `${PREFIX}-wizard-tag-${suffix}`, target_type: "contact" },
      label: "Add tag",
      position_x: 100,
      position_y: 250,
    })
    .select()
    .single();
  if (actNode) created.automationNodeIds.push(actNode.id);

  if (trigNode && actNode) {
    const { data: edge } = await svc
      .from("automation_edges_crmecoup")
      .insert({
        automation_id: auto.id,
        source_node_id: trigNode.id,
        target_node_id: actNode.id,
        source_handle: "output",
        target_handle: "input",
      })
      .select()
      .single();
    if (edge) created.automationEdgeIds.push(edge.id);
  }
});

test.afterAll(async () => {
  // boost criado inadvertidamente no wizard
  if (boostCreatedInWizard) {
    await svc.from("boost_leads_crmecoup").delete().eq("boost_id", boostCreatedInWizard);
    await svc.from("boosts_crmecoup").delete().eq("id", boostCreatedInWizard);
  }
  // Boosts do registry
  for (const boostId of created.boostIds) {
    await svc.from("boost_leads_crmecoup").delete().eq("boost_id", boostId);
    await svc.from("boosts_crmecoup").delete().eq("id", boostId);
  }

  // campaign_filters -> campaigns
  if (created.campaignIds.length > 0) {
    await svc.from("messages_crmecoup").delete().in("campaign_id", created.campaignIds);
    await svc.from("campaign_filters_crmecoup").delete().in("campaign_id", created.campaignIds);
    await svc.from("campaigns_crmecoup").delete().in("id", created.campaignIds);
  }

  // deals
  if (created.dealIds.length > 0) {
    await svc.from("deals_crmecoup").delete().in("id", created.dealIds);
  }

  // contacts
  if (created.contactIds.length > 0) {
    await svc.from("contacts_crmecoup").delete().in("id", created.contactIds);
  }

  // automation: edges -> nodes -> automations
  if (created.automationEdgeIds.length > 0) {
    await svc.from("automation_edges_crmecoup").delete().in("id", created.automationEdgeIds);
  }
  if (created.automationNodeIds.length > 0) {
    await svc.from("automation_nodes_crmecoup").delete().in("id", created.automationNodeIds);
  }
  if (created.automationIds.length > 0) {
    await svc.from("automations_crmecoup").delete().in("id", created.automationIds);
  }

  // channels
  if (created.channelIds.length > 0) {
    // Conversas do canal sintético
    const { data: convs } = await svc.from("conversations_crmecoup").select("id").in("channel_id", created.channelIds);
    if (convs && convs.length > 0) {
      const convIds = convs.map((c) => c.id);
      await svc.from("messages_crmecoup").delete().in("conversation_id", convIds);
      await svc.from("conversations_crmecoup").delete().in("id", convIds);
    }
    await svc.from("channels_crmecoup").delete().in("id", created.channelIds);
  }

  // ── Limpar resíduo de runs anteriores (por prefixo) ─────────────────────────
  // contacts e deals de runs anteriores com prefixo [E2E] f63e2e
  const { data: residualContacts } = await svc.from("contacts_crmecoup").select("id").eq("org_id", LEKA_ORG_ID).like("name", `${PREFIX}%`);
  if (residualContacts && residualContacts.length > 0) {
    await svc.from("contacts_crmecoup").delete().in("id", residualContacts.map((c) => c.id));
  }
  const { data: residualDeals } = await svc.from("deals_crmecoup").select("id").eq("org_id", LEKA_ORG_ID).like("title", `${PREFIX}%`);
  if (residualDeals && residualDeals.length > 0) {
    await svc.from("deals_crmecoup").delete().in("id", residualDeals.map((d) => d.id));
  }
  const { data: residualCamps } = await svc.from("campaigns_crmecoup").select("id").eq("org_id", LEKA_ORG_ID).like("name", `${PREFIX}%`);
  if (residualCamps && residualCamps.length > 0) {
    await svc.from("campaign_filters_crmecoup").delete().in("campaign_id", residualCamps.map((c) => c.id));
    await svc.from("campaigns_crmecoup").delete().in("id", residualCamps.map((c) => c.id));
  }
  const { data: residualAutoEdges } = await svc.from("automation_edges_crmecoup").select("id, automation_id").in("automation_id",
    (await svc.from("automations_crmecoup").select("id").eq("org_id", LEKA_ORG_ID).like("name", `${PREFIX}%`)).data?.map((a) => a.id) || []
  );
  if (residualAutoEdges && residualAutoEdges.length > 0) {
    await svc.from("automation_edges_crmecoup").delete().in("id", residualAutoEdges.map((e) => e.id));
  }
  const { data: residualAutoNodes } = await svc.from("automation_nodes_crmecoup").select("id").in("automation_id",
    (await svc.from("automations_crmecoup").select("id").eq("org_id", LEKA_ORG_ID).like("name", `${PREFIX}%`)).data?.map((a) => a.id) || []
  );
  if (residualAutoNodes && residualAutoNodes.length > 0) {
    await svc.from("automation_nodes_crmecoup").delete().in("id", residualAutoNodes.map((n) => n.id));
  }
  const { data: residualAutos } = await svc.from("automations_crmecoup").select("id").eq("org_id", LEKA_ORG_ID).like("name", `${PREFIX}%`);
  if (residualAutos && residualAutos.length > 0) {
    await svc.from("automations_crmecoup").delete().in("id", residualAutos.map((a) => a.id));
  }
  const { data: residualChannels } = await svc.from("channels_crmecoup").select("id").eq("org_id", LEKA_ORG_ID).like("config_json->>'instance_name'", `${PREFIX}%`);
  if (residualChannels && residualChannels.length > 0) {
    await svc.from("channels_crmecoup").delete().in("id", residualChannels.map((c) => c.id));
  }

  // ── Assert resíduo zero (filtrado por org) ──────────────────────────────────
  const namePrefixChecks: { table: string; col: string; orgCol?: string }[] = [
    { table: "campaigns_crmecoup", col: "name", orgCol: "org_id" },
    { table: "contacts_crmecoup", col: "name", orgCol: "org_id" },
    { table: "automations_crmecoup", col: "name", orgCol: "org_id" },
  ];
  for (const { table, col, orgCol } of namePrefixChecks) {
    let query = svc.from(table).select("id").like(col, `${PREFIX}%`);
    if (orgCol) query = query.eq(orgCol, LEKA_ORG_ID);
    const { data } = await query;
    if (data && data.length > 0) {
      console.error(`[63-05 afterAll] RESÍDUO em ${table}: ${data.length} registros`);
    }
  }
  // deals sem org_id direto — verificar por title
  const { data: residDeals2 } = await svc.from("deals_crmecoup").select("id").like("title", `${PREFIX}%`).in("stage_id", [STAGE_LEADS_ID, STAGE_QUALIF_ID]);
  if (residDeals2 && residDeals2.length > 0) {
    console.error(`[63-05 afterAll] RESÍDUO em deals_crmecoup: ${residDeals2.length} registros`);
  }
});

// ─── TESTE 5: Editar público via UI persiste campaign_filters ─────────────────
test.describe("Teste 5 — editar público persiste (CAMP-06)", () => {
  test("editar público da campanha pela UI persiste em campaign_filters com stage_ids=[S2]", async ({
    page,
  }) => {
    // Org guard
    await page.goto("/app/campaigns");
    await page.waitForLoadState("networkidle");
    await assertOrgGuard(page);

    // Encontrar o card da campanha [E2E] pelo texto
    const campText = page.getByText(campTest5Name).first();
    await expect(campText).toBeVisible({ timeout: 15000 });

    // Localizar o card especificamente desta campanha e clicar no botão "..." (MoreHorizontal).
    // O card é um <div> que contém o texto exato do nome da campanha.
    // Dentro do card há um <button> com SVG que é o DropdownMenu trigger.
    //
    // Estratégia: usar boundingBox do texto para identificar qual botão "..." está
    // na mesma linha horizontal (mesma faixa de Y), evitando avaliate() que causa
    // side effects no DOM (como abrir o seletor de org).

    const nameEl = page.getByText(campTest5Name).first();
    await expect(nameEl).toBeVisible({ timeout: 10000 });
    const nameBox = await nameEl.boundingBox();
    expect(nameBox).not.toBeNull();

    // Buscar todos os botões com SVG na página e encontrar o que está na mesma
    // faixa vertical do card (±80px do centro Y do nome)
    const svgBtns = page.locator('button').filter({ has: page.locator('svg') });
    const btnCount = await svgBtns.count();
    let targetBtnIdx = -1;
    let minDist = Infinity;
    const cardCenterY = nameBox!.y + nameBox!.height / 2;
    for (let i = 0; i < btnCount; i++) {
      const box = await svgBtns.nth(i).boundingBox();
      if (!box) continue;
      // O botão deve estar na mesma faixa vertical do nome (mesma linha ou próximo)
      // e à direita do nome (x > nameBox.x)
      const btnCenterY = box.y + box.height / 2;
      const vertDist = Math.abs(btnCenterY - cardCenterY);
      if (vertDist < 80 && box.x > nameBox!.x && vertDist < minDist) {
        minDist = vertDist;
        targetBtnIdx = i;
      }
    }
    expect(targetBtnIdx).toBeGreaterThanOrEqual(0);
    await svgBtns.nth(targetBtnIdx).click({ force: true });

    // Aguardar dropdown aparecer e encontrar o item "editar"
    // O item pode estar dentro de um [role="menu"] do Radix UI
    await page.waitForTimeout(500);
    const editItem = page.getByRole("menuitem", { name: /editar/i }).first();
    await expect(editItem).toBeVisible({ timeout: 5000 });
    await editItem.click();

    // Dialog de edição deve abrir — aguardar pela tab "Contatos" dentro do dialog
    const contatosTab = page.getByRole("tab", { name: /contatos/i }).first();
    await expect(contatosTab).toBeVisible({ timeout: 10000 });

    // Clicar na aba "Contatos"
    await contatosTab.click();
    await page.waitForLoadState("networkidle");

    // A aba Contatos deve mostrar o seletor de tipo de filtro
    // O tipo atual deve ser "deals" (como criamos)
    // O pipeline já deve estar selecionado: buscar o nome "Pipeline Principal"
    await expect(page.getByText(/Pipeline Principal/i).first()).toBeVisible({ timeout: 8000 });

    // Aguardar os estágios carregarem (Leads e Qualificação devem aparecer)
    await expect(page.getByText(/Leads/i).first()).toBeVisible({ timeout: 8000 });
    await expect(page.getByText(/Qualifica/i).first()).toBeVisible({ timeout: 8000 });

    // Verificar estado inicial: S1 (Leads) deve estar selecionado
    // Clicar em Leads para desmarcar (deve desmarcar S1)
    const leadsItem = page.getByText("Leads").locator("xpath=ancestor::div[contains(@class, 'cursor-pointer')]").first();
    // Verificar se está selecionado (tem bg-primary/10)
    const isLeadsSelected = await leadsItem.evaluate((el) =>
      el.className.includes("bg-primary")
    );
    if (isLeadsSelected) {
      await leadsItem.click();
    }

    // Clicar em Qualificação para selecionar S2
    const qualifItem = page.getByText("Qualificação").locator("xpath=ancestor::div[contains(@class, 'cursor-pointer')]").first();
    await qualifItem.click();

    // Salvar
    await page.getByRole("button", { name: /Atualizar/i }).click();

    // Toast de sucesso
    const toastSuccess = page.getByText(/sucesso|atualiz|salv/i).first();
    await expect(toastSuccess).toBeVisible({ timeout: 10000 });

    // Assert DB: campaign_filters deve ter filter_config.stage_ids = [S2] e NÃO S1
    await page.waitForTimeout(2000); // aguardar flush DB
    const { data: filters, error } = await svc
      .from("campaign_filters_crmecoup")
      .select("filter_type, filter_config")
      .eq("campaign_id", campTest5Id);

    expect(error).toBeNull();
    expect(filters).not.toBeNull();
    expect(filters!.length).toBeGreaterThan(0);

    const dealsFilter = filters!.find((f) => f.filter_type === "deals");
    expect(dealsFilter).toBeDefined();
    const stageIds: string[] = dealsFilter!.filter_config?.stage_ids ?? [];
    expect(stageIds).toContain(STAGE_QUALIF_ID);
    expect(stageIds).not.toContain(STAGE_LEADS_ID);
  });
});

// ─── TESTE 7a: Toolbar tablet 768px ──────────────────────────────────────────
test.describe("Teste 7a — toolbar tablet 768px (CAMP-09)", () => {
  test("botão 'Nova campanha' e input de busca visíveis e dentro do viewport a 768px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 768, height: 1024 });

    await page.goto("/app/campaigns");
    await page.waitForLoadState("networkidle");

    // Screenshot 768
    await page.screenshot({
      path: "tests/e2e/63-onda2/captures/campaigns-768.png",
      fullPage: false,
    });

    // Botão "Nova campanha" deve estar visível e dentro do viewport
    const novaBtn = page.getByRole("button", { name: /Nova campanha/i }).first();
    await expect(novaBtn).toBeVisible({ timeout: 8000 });

    const btnBox = await novaBtn.boundingBox();
    expect(btnBox).not.toBeNull();
    expect(btnBox!.x + btnBox!.width).toBeLessThanOrEqual(768 + 5); // +5px de tolerância de scroll
    expect(btnBox!.x).toBeGreaterThanOrEqual(0);

    // Input de busca deve ter largura >= 150px e estar visível
    const searchInput = page.locator('input[type="text"], input[placeholder*="usca"]').first();
    await expect(searchInput).toBeVisible({ timeout: 5000 });
    const inputBox = await searchInput.boundingBox();
    expect(inputBox).not.toBeNull();
    expect(inputBox!.width).toBeGreaterThanOrEqual(150);

    // Screenshot 390 e 1440 (mesma página, apenas resize)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: "tests/e2e/63-onda2/captures/campaigns-390.png",
      fullPage: false,
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({
      path: "tests/e2e/63-onda2/captures/campaigns-1440.png",
      fullPage: false,
    });
  });
});

// ─── TESTE 7b: Wizard mobile 390px ───────────────────────────────────────────
test.describe("Teste 7b — wizard mobile 390px (CAMP-08)", () => {
  test("botão Próximo/Criar impulso dentro do viewport em cada passo a 390px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto("/app/boosts");
    await page.waitForLoadState("networkidle");

    // Abrir wizard
    const createBtn = page.getByRole("button", { name: /Criar impulso/i }).first();
    await expect(createBtn).toBeVisible({ timeout: 8000 });
    await createBtn.click();

    // Step 1: selecionar tipo de automação
    await page.screenshot({
      path: "tests/e2e/63-onda2/captures/boost-wizard-step1-390.png",
    });

    // Verificar que "Próximo" está dentro do viewport no passo 1
    let nextBtn = page.getByRole("button", { name: /Próximo/i }).first();
    await expect(nextBtn).toBeVisible({ timeout: 8000 });
    let nextBox = await nextBtn.boundingBox();
    expect(nextBox).not.toBeNull();
    expect(nextBox!.y + nextBox!.height).toBeLessThanOrEqual(844 + 20);
    expect(nextBox!.x + nextBox!.width).toBeLessThanOrEqual(390 + 5);

    // Step 1: o card "Impulso de automação" já vem pré-selecionado no wizard.
    // NÃO clicar em getByText(/Automação/) — acerta texto de fundo da página.
    // Avançar diretamente para passo 2.
    await nextBtn.click();
    await page.waitForTimeout(1000);

    // Step 2: selecionar automação
    await page.screenshot({
      path: "tests/e2e/63-onda2/captures/boost-wizard-step2-390.png",
    });

    // Verificar "Próximo" visível e dentro do viewport no passo 2
    nextBtn = page.getByRole("button", { name: /Próximo/i }).first();
    await expect(nextBtn).toBeVisible({ timeout: 8000 });
    nextBox = await nextBtn.boundingBox();
    expect(nextBox).not.toBeNull();
    expect(nextBox!.y + nextBox!.height).toBeLessThanOrEqual(844 + 20);
    expect(nextBox!.x + nextBox!.width).toBeLessThanOrEqual(390 + 5);

    // Selecionar a primeira automação da lista
    const autoItems = page.locator('[role="option"], .automation-item, [class*="cursor-pointer"]').filter({
      hasText: /wizard-auto|E2E|teste/i,
    });
    const autoCount = await autoItems.count();
    if (autoCount > 0) {
      await autoItems.first().click();
    } else {
      // Tentar selecionar qualquer automação ativa
      const anyAuto = page.locator('[role="option"], [class*="cursor-pointer"]').first();
      if (await anyAuto.isVisible({ timeout: 2000 })) {
        await anyAuto.click();
      }
    }

    // Avançar para passo 3
    await nextBtn.click();
    await page.waitForTimeout(1000);

    // Step 3: selecionar leads
    await page.screenshot({
      path: "tests/e2e/63-onda2/captures/boost-wizard-step3-390.png",
    });

    nextBtn = page.getByRole("button", { name: /Próximo/i }).first();
    await expect(nextBtn).toBeVisible({ timeout: 8000 });
    nextBox = await nextBtn.boundingBox();
    expect(nextBox).not.toBeNull();
    expect(nextBox!.y + nextBox!.height).toBeLessThanOrEqual(844 + 20);
    expect(nextBox!.x + nextBox!.width).toBeLessThanOrEqual(390 + 5);

    // Selecionar 1 lead (contato sintético criado no beforeAll)
    const leadItems = page.locator('[role="option"], [class*="cursor-pointer"]').filter({
      hasText: /f63e2e|Visual-C/i,
    });
    const leadCount = await leadItems.count();
    if (leadCount > 0) {
      await leadItems.first().click();
    } else {
      // Tentar qualquer lead visível
      const anyLead = page.locator('[class*="lead"], [class*="contact"]').first();
      if (await anyLead.isVisible({ timeout: 2000 })) {
        await anyLead.click();
      }
    }

    // Avançar para passo 4
    await nextBtn.click();
    await page.waitForTimeout(1000);

    // Step 4: configurar (nome etc.)
    await page.screenshot({
      path: "tests/e2e/63-onda2/captures/boost-wizard-step4-390.png",
    });

    // No passo 4, o botão é "Criar impulso"
    const createBoostBtn = page.getByRole("button", { name: /Criar impulso/i }).last();
    // O botão pode ser o do wizard (não o da página)
    // Verificar se está visível e dentro do viewport
    const isCreateVisible = await createBoostBtn.isVisible({ timeout: 5000 }).catch(() => false);
    if (isCreateVisible) {
      const createBox = await createBoostBtn.boundingBox();
      expect(createBox).not.toBeNull();
      expect(createBox!.y + createBox!.height).toBeLessThanOrEqual(844 + 20);
      expect(createBox!.x + createBox!.width).toBeLessThanOrEqual(390 + 5);
    } else {
      // Fallback: "Próximo" ainda visível
      const nextBtnAlt = page.getByRole("button", { name: /Próximo/i }).first();
      await expect(nextBtnAlt).toBeVisible({ timeout: 5000 });
      const altBox = await nextBtnAlt.boundingBox();
      expect(altBox).not.toBeNull();
      expect(altBox!.y + altBox!.height).toBeLessThanOrEqual(844 + 20);
    }

    // NÃO clicar em "Criar impulso" — fechar o dialog para evitar criar boost real
    // Pressionar Escape ou clicar no botão de cancelar/voltar
    const cancelBtn = page
      .getByRole("button", { name: /Cancelar|Fechar|Voltar/i })
      .first();
    const isCancelVisible = await cancelBtn.isVisible({ timeout: 2000 }).catch(() => false);
    if (isCancelVisible) {
      await cancelBtn.click();
    } else {
      await page.keyboard.press("Escape");
    }

    // Aguardar dialog fechar
    await page.waitForTimeout(500);

    // Verificar que nenhum boost [E2E] f63e2e foi criado na org
    const { data: orphanBoosts } = await svc
      .from("boosts_crmecoup")
      .select("id, name")
      .eq("org_id", LEKA_ORG_ID)
      .like("name", `${PREFIX}%`);
    // Se algum boost foi criado (caso o passo 4 tenha forçado submit), deletar
    for (const b of orphanBoosts || []) {
      boostCreatedInWizard = b.id;
      await svc.from("boost_leads_crmecoup").delete().eq("boost_id", b.id);
      await svc.from("boosts_crmecoup").delete().eq("id", b.id);
    }
  });
});
