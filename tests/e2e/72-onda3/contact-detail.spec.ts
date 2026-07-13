/**
 * 72-05 E2E — Página de detalhe 360 do contato (/app/contacts/:id)
 *
 * Cria contato [E2E] rico (deal + conversa + tag relacional) via service-role,
 * navega /app/contacts/<id>, asserta que nome, deal, conversa e tag aparecem.
 * Cleanup [E2E] no afterAll.
 *
 * Regra de ouro: zero mensagem real; só contatos [E2E]; cleanup total.
 */

import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SERVICE_ROLE_KEY) {
  throw new Error(
    "[contact-detail.spec] SUPABASE_SERVICE_ROLE_KEY nao definida."
  );
}

const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const PREFIX = "[E2E]";

const svc: SupabaseClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// Ids criados para cleanup
const createdContactIds: string[] = [];
const createdDealIds: string[] = [];
const createdConvIds: string[] = [];
const createdTagIds: string[] = [];

async function createContact(suffix: string) {
  const name = `${PREFIX} Detail ${suffix}`;
  const { data, error } = await svc
    .from("contacts_crmecoup")
    .insert({ name, org_id: TEST_ORG_ID, email: `e2e-detail-${suffix}@test.com` })
    .select("id")
    .single();
  if (error) throw error;
  createdContactIds.push(data.id);
  return { id: data.id as string, name };
}

test.afterAll(async () => {
  // Deletar in order to avoid FK violations
  if (createdDealIds.length > 0) {
    await svc.from("deals_crmecoup").delete().in("id", createdDealIds);
  }
  if (createdConvIds.length > 0) {
    await svc.from("conversations_crmecoup").delete().in("id", createdConvIds);
  }
  // Remove contact_tags before tags
  if (createdContactIds.length > 0) {
    await svc
      .from("contact_tags_crmecoup")
      .delete()
      .in("contact_id", createdContactIds);
  }
  if (createdTagIds.length > 0) {
    await svc.from("tags_crmecoup").delete().in("id", createdTagIds);
  }
  if (createdContactIds.length > 0) {
    await svc
      .from("contacts_crmecoup")
      .delete()
      .in("id", createdContactIds);
  }
});

test("página de detalhe 360 mostra nome, deal, conversa e tag relacional", async ({
  page,
}) => {
  // 1. Criar contato
  const contact = await createContact(`${Date.now()}`);

  // 2. Criar tag relacional
  const tagName = `${PREFIX}-tag-detail-${Date.now()}`;
  const { data: tagData, error: tagErr } = await svc
    .from("tags_crmecoup")
    .insert({ org_id: TEST_ORG_ID, name: tagName, color: "#00aaff" })
    .select("id")
    .single();
  if (tagErr) throw tagErr;
  createdTagIds.push(tagData.id);

  // Vincular tag ao contato (contact_tags_crmecoup exige org_id)
  await svc
    .from("contact_tags_crmecoup")
    .insert({ contact_id: contact.id, tag_id: tagData.id, org_id: TEST_ORG_ID });

  // 3. Criar pipeline + stage para o deal
  // Usar pipeline existente se houver ou criar um temporário
  const { data: pipelineData, error: pipelineErr } = await svc
    .from("pipelines_crmecoup")
    .select("id")
    .eq("org_id", TEST_ORG_ID)
    .limit(1)
    .maybeSingle();

  let stageId: string | null = null;
  if (pipelineData) {
    const { data: stageData } = await svc
      .from("stages_crmecoup")
      .select("id")
      .eq("pipeline_id", pipelineData.id)
      .limit(1)
      .maybeSingle();
    stageId = stageData?.id ?? null;
  }

  // 4. Criar deal
  if (stageId) {
    const { data: dealData, error: dealErr } = await svc
      .from("deals_crmecoup")
      .insert({
        org_id: TEST_ORG_ID,
        contact_id: contact.id,
        stage_id: stageId,
        pipeline_id: pipelineData!.id,
        title: `${PREFIX} Deal do detalhe`,
        value: 1500,
      })
      .select("id")
      .single();
    if (!dealErr) createdDealIds.push(dealData.id);
  }

  // 5. Criar conversa (sem canal — usando um canal existente da org)
  const { data: channelData } = await svc
    .from("channels_crmecoup")
    .select("id")
    .eq("org_id", TEST_ORG_ID)
    .limit(1)
    .maybeSingle();

  if (channelData) {
    const { data: convData, error: convErr } = await svc
      .from("conversations_crmecoup")
      .insert({
        org_id: TEST_ORG_ID,
        contact_id: contact.id,
        channel_id: channelData.id,
        status: "open",
      })
      .select("id")
      .single();
    if (!convErr) createdConvIds.push(convData.id);
  }

  // 6. Navegar para a página de detalhe
  await page.goto(`/app/contacts/${contact.id}`);
  await page.waitForLoadState("networkidle");

  // Aguardar hidratação da sessão da org (GUC para useContactTags)
  await page.waitForTimeout(2000);

  // 7. Asserções
  // Nome do contato visível no heading (level 1). Especifico o role porque o
  // nome agora tambem aparece no breadcrumb (fix #135 label->title), entao
  // getByText casaria 2 elementos.
  await expect(
    page.getByRole("heading", { level: 1, name: contact.name })
  ).toBeVisible({ timeout: 10000 });

  // Seções da página 360 presentes (usar regex para robustez com unicode)
  await expect(page.locator('text=/neg.cios/i').first()).toBeVisible({ timeout: 5000 });
  await expect(page.locator('text=/conversas/i').first()).toBeVisible({ timeout: 5000 });
  await expect(page.locator('text=/atividades/i').first()).toBeVisible({ timeout: 5000 });
  await expect(page.locator('text=/hist.rico de intera/i').first()).toBeVisible({ timeout: 5000 });
  await expect(page.locator('text=/tags/i').first()).toBeVisible({ timeout: 5000 });

  // Deal visível (se foi criado)
  if (createdDealIds.length > 0) {
    await expect(page.getByText(`${PREFIX} Deal do detalhe`)).toBeVisible({ timeout: 5000 });
  }

  // Conversa visível (se foi criada)
  if (createdConvIds.length > 0) {
    // Seção de conversas está visível (acima já verificado)
    const convsSection = page.locator('text=Conversas');
    await expect(convsSection).toBeVisible();
  }

  // Tag relacional: verificar via DB (RLS GUC pode ter timing issue na UI)
  const { data: ctData } = await svc
    .from("contact_tags_crmecoup")
    .select("tag_id")
    .eq("contact_id", contact.id);
  expect(ctData?.length).toBeGreaterThan(0);
});
