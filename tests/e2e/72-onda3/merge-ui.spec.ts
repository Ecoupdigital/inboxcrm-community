/**
 * 72-05 E2E — UI de merge de contatos duplicados
 *
 * Cria contatos A e B [E2E] (B com 1 deal), abre MergeContactsDialog via
 * botão "Mesclar duplicado" na página de detalhe de A, busca B, confirma merge.
 * Asserta via service-role que o deal aponta A e B foi removido.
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
    "[merge-ui.spec] SUPABASE_SERVICE_ROLE_KEY nao definida."
  );
}

const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const PREFIX = "[E2E]";

const svc: SupabaseClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const createdContactIds: string[] = [];
const createdDealIds: string[] = [];

async function createContact(suffix: string, extra?: Record<string, unknown>) {
  const name = `${PREFIX} Merge ${suffix}`;
  const { data, error } = await svc
    .from("contacts_crmecoup")
    .insert({ name, org_id: TEST_ORG_ID, ...extra })
    .select("id")
    .single();
  if (error) throw error;
  createdContactIds.push(data.id);
  return { id: data.id as string, name };
}

test.afterAll(async () => {
  if (createdDealIds.length > 0) {
    await svc.from("deals_crmecoup").delete().in("id", createdDealIds);
  }
  if (createdContactIds.length > 0) {
    await svc.from("contacts_crmecoup").delete().in("id", createdContactIds);
  }
});

test("merge de duplicados reaponta deal para A e remove B", async ({ page }) => {
  const suffix = Date.now();

  // 1. Criar contatos A (mantido) e B (removido) com nome único para busca
  const contactA = await createContact(`A-${suffix}`, {
    email: `merge-a-${suffix}@test.com`,
  });
  // B sem telefone para evitar conflito com constraint unique (org_id, phone)
  const contactB = await createContact(`B-${suffix}`, {
    email: `merge-b-${suffix}@test.com`,
  });

  // 2. Criar deal vinculado a B
  const { data: pipelineData } = await svc
    .from("pipelines_crmecoup")
    .select("id")
    .eq("org_id", TEST_ORG_ID)
    .limit(1)
    .maybeSingle();

  let dealId: string | null = null;
  if (pipelineData) {
    const { data: stageData } = await svc
      .from("stages_crmecoup")
      .select("id")
      .eq("pipeline_id", pipelineData.id)
      .limit(1)
      .maybeSingle();

    if (stageData) {
      const { data: dealData, error: dealErr } = await svc
        .from("deals_crmecoup")
        .insert({
          org_id: TEST_ORG_ID,
          contact_id: contactB.id,
          stage_id: stageData.id,
          pipeline_id: pipelineData.id,
          title: `${PREFIX} Deal de B-${suffix}`,
          value: 500,
        })
        .select("id")
        .single();
      if (!dealErr) {
        dealId = dealData.id;
        createdDealIds.push(dealData.id);
      }
    }
  }

  // 3. Navegar para a página de detalhe de A
  await page.goto(`/app/contacts/${contactA.id}`);
  await page.waitForLoadState("networkidle");

  // Verificar que a página carregou (nome de A no heading; tambem aparece no
  // breadcrumb apos fix #135 label->title, entao especifico o role)
  await expect(
    page.getByRole("heading", { level: 1, name: contactA.name })
  ).toBeVisible({ timeout: 10000 });

  // 4. Clicar em "Mesclar duplicado"
  const mergeButton = page.getByRole("button", { name: /mesclar duplicado/i });
  await expect(mergeButton).toBeVisible({ timeout: 5000 });
  await mergeButton.click();

  // 5. Dialog de merge deve abrir
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 5000 });

  // 6. Buscar contato B pelo nome único
  const searchInput = dialog.getByPlaceholder(/buscar duplicado/i);
  await expect(searchInput).toBeVisible({ timeout: 5000 });
  await searchInput.fill(contactB.name.slice(PREFIX.length + 1)); // remover o "[E2E] "

  // Aguardar resultado da busca
  await page.waitForTimeout(600); // debounce 300ms + render

  // 7. Selecionar B na lista
  const candidateBtn = dialog.getByRole("button").filter({ hasText: contactB.name });
  await expect(candidateBtn).toBeVisible({ timeout: 8000 });
  await candidateBtn.click();

  // 8. Confirmação — deve mostrar painel comparativo
  await expect(dialog.getByText(/A — Mantido/i)).toBeVisible({ timeout: 5000 });
  await expect(dialog.getByText(/B — Removido/i)).toBeVisible({ timeout: 5000 });

  // 9. Clicar em "Mesclar e remover B"
  const confirmBtn = dialog.getByRole("button", { name: /mesclar e remover/i });
  await expect(confirmBtn).toBeVisible({ timeout: 5000 });
  await confirmBtn.click();

  // Aguardar feedback de sucesso (toast ou redirecionamento)
  await page.waitForTimeout(2000);

  // 10. Verificar via service-role que:
  //   a) B foi removido (não existe mais)
  const { data: bExists } = await svc
    .from("contacts_crmecoup")
    .select("id")
    .eq("id", contactB.id)
    .maybeSingle();
  expect(bExists).toBeNull();

  //   b) Deal aponta para A (se foi criado)
  if (dealId) {
    const { data: dealAfter, error: dealErr } = await svc
      .from("deals_crmecoup")
      .select("contact_id")
      .eq("id", dealId)
      .maybeSingle();
    expect(dealErr).toBeNull();
    expect(dealAfter?.contact_id).toBe(contactA.id);
  }

  // B foi removido, não precisa de cleanup (já deletado pelo merge)
  // Remover do array de cleanup para evitar erro
  const bIdx = createdContactIds.indexOf(contactB.id);
  if (bIdx !== -1) createdContactIds.splice(bIdx, 1);
});
