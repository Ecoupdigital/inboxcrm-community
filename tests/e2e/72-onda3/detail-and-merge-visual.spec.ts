/**
 * 72-05 Visual — Prova VISUAL da página 360 e do dialog de merge.
 * Viewports: 390 (mobile), 768 (tablet), 1440 (desktop).
 *
 * Cria contato [E2E] rico via service-role, navega /app/contacts/<id>,
 * screenshot dos 3 viewports. Abre MergeContactsDialog e screenshot do comparativo.
 * Cleanup [E2E] no afterAll.
 */

import { test, expect, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SERVICE_ROLE_KEY) {
  throw new Error(
    "[detail-and-merge-visual.spec] SUPABASE_SERVICE_ROLE_KEY nao definida."
  );
}

const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const PREFIX = "[E2E]";

const svc: SupabaseClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const createdContactIds: string[] = [];
const createdDealIds: string[] = [];
const createdTagIds: string[] = [];

test.afterAll(async () => {
  if (createdDealIds.length > 0) {
    await svc.from("deals_crmecoup").delete().in("id", createdDealIds);
  }
  if (createdContactIds.length > 0) {
    await svc.from("contact_tags_crmecoup").delete().in("contact_id", createdContactIds);
  }
  if (createdTagIds.length > 0) {
    await svc.from("tags_crmecoup").delete().in("id", createdTagIds);
  }
  if (createdContactIds.length > 0) {
    await svc.from("contacts_crmecoup").delete().in("id", createdContactIds);
  }
});

const VIEWPORTS = [
  { width: 390, height: 844, name: "390-mobile" },
  { width: 768, height: 1024, name: "768-tablet" },
  { width: 1440, height: 900, name: "1440-desktop" },
];

test("prova visual da página 360 e dialog de merge — 3 viewports", async ({
  page,
}) => {
  const suffix = Date.now();

  // 1. Criar contato rico
  const { data: contactData } = await svc
    .from("contacts_crmecoup")
    .insert({
      name: `${PREFIX} Visual ${suffix}`,
      org_id: TEST_ORG_ID,
      email: `visual-${suffix}@test.com`,
      attributes_json: { company: "Empresa Visual Test", position: "Gerente" },
    })
    .select("id")
    .single();
  if (!contactData) throw new Error("Falha ao criar contato visual");
  createdContactIds.push(contactData.id);
  const contactId = contactData.id as string;

  // 2. Tag relacional
  const { data: tagData } = await svc
    .from("tags_crmecoup")
    .insert({ org_id: TEST_ORG_ID, name: `${PREFIX}-vis-${suffix}`, color: "#6366f1" })
    .select("id")
    .single();
  if (tagData) {
    createdTagIds.push(tagData.id);
    await svc.from("contact_tags_crmecoup").insert({
      contact_id: contactId,
      tag_id: tagData.id,
      org_id: TEST_ORG_ID,
    });
  }

  // 3. Deal
  const { data: pipelineData } = await svc
    .from("pipelines_crmecoup")
    .select("id")
    .eq("org_id", TEST_ORG_ID)
    .limit(1)
    .maybeSingle();
  if (pipelineData) {
    const { data: stageData } = await svc
      .from("stages_crmecoup")
      .select("id")
      .eq("pipeline_id", pipelineData.id)
      .limit(1)
      .maybeSingle();
    if (stageData) {
      const { data: dealData } = await svc
        .from("deals_crmecoup")
        .insert({
          org_id: TEST_ORG_ID,
          contact_id: contactId,
          stage_id: stageData.id,
          pipeline_id: pipelineData.id,
          title: `${PREFIX} Deal Visual ${suffix}`,
          value: 9900,
        })
        .select("id")
        .single();
      if (dealData) createdDealIds.push(dealData.id);
    }
  }

  // 4. Contato B para merge visual
  const { data: contactBData } = await svc
    .from("contacts_crmecoup")
    .insert({ name: `${PREFIX} VisualB ${suffix}`, org_id: TEST_ORG_ID })
    .select("id")
    .single();
  if (contactBData) createdContactIds.push(contactBData.id);

  // 5. Screenshots da página 360 em 3 viewports
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(`/app/contacts/${contactId}`);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1000);

    // Move mouse para evitar tooltip/hover artefatos
    await page.mouse.move(vp.width - 5, vp.height - 5);
    await page.screenshot({
      path: `tests/e2e/72-onda3/detail-360-${vp.name}.png`,
      fullPage: false,
    });

    // Asserções visuais básicas: nome do contato visível, sem hscroll
    // heading level 1 especifico: o nome tambem aparece no breadcrumb (fix #135 label->title)
    await expect(
      page.getByRole("heading", { level: 1, name: `${PREFIX} Visual ${suffix}` })
    ).toBeVisible({ timeout: 5000 });
    const body = await page.$("body");
    const scrollWidth = await body?.evaluate((el) => el.scrollWidth);
    const clientWidth = await body?.evaluate((el) => el.clientWidth);
    // scrollWidth pode ser ligeiramente maior em mobile — tolerância de 20px
    if (scrollWidth && clientWidth) {
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 20);
    }
  }

  // 6. Viewport desktop — abrir MergeContactsDialog
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/app/contacts/${contactId}`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1000);

  const mergeButton = page.getByRole("button", { name: /mesclar duplicado/i });
  await mergeButton.click();

  // Aguardar dialog e buscar B
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 5000 });

  const searchInput = dialog.getByPlaceholder(/buscar duplicado/i);
  await searchInput.fill(`VisualB ${suffix}`);
  await page.waitForTimeout(600);

  // Screenshot do step de busca
  await page.mouse.move(1435, 895);
  await page.screenshot({
    path: "tests/e2e/72-onda3/merge-dialog-search.png",
    fullPage: false,
  });

  // Selecionar B e ir para confirmação
  const candidateBtn = dialog.getByRole("button").filter({ hasText: `${PREFIX} VisualB ${suffix}` });
  if (await candidateBtn.isVisible({ timeout: 5000 })) {
    await candidateBtn.click();
    await expect(dialog.getByText(/A — Mantido/i)).toBeVisible({ timeout: 5000 });

    // Screenshot do comparativo
    await page.mouse.move(1435, 895);
    await page.screenshot({
      path: "tests/e2e/72-onda3/merge-dialog-confirm.png",
      fullPage: false,
    });
  }
});
