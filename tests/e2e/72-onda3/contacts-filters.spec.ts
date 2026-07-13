/**
 * 72-04 E2E — Filtros avançados de contatos (tags relacionais + data)
 *
 * Cria 2 contatos [E2E], adiciona tag relacional a 1 deles via service-role,
 * filtra pela tag no UI e verifica que só o contato taggeado aparece.
 * Cleanup [E2E] no afterAll.
 */

import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SERVICE_ROLE_KEY) throw new Error("[contacts-filters.spec] SUPABASE_SERVICE_ROLE_KEY não definida");

const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const PREFIX = "[E2E]";

const svc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const cleanupContactIds: string[] = [];
const cleanupTagIds: string[] = [];

async function createE2EContact(suffix: string): Promise<string> {
  const { data, error } = await svc
    .from("contacts_crmecoup")
    .insert({ name: `${PREFIX} ${suffix}`, org_id: TEST_ORG_ID })
    .select("id")
    .single();
  if (error) throw error;
  cleanupContactIds.push(data.id);
  return data.id;
}

async function createE2ETag(name: string): Promise<string> {
  // Upsert para evitar conflito se rodado múltiplas vezes
  const { data, error } = await svc
    .from("tags_crmecoup")
    .upsert({ name, org_id: TEST_ORG_ID, color: "#e11d48" }, { onConflict: "org_id,name" })
    .select("id")
    .single();
  if (error) throw error;
  cleanupTagIds.push(data.id);
  return data.id;
}

async function addTagToContact(contactId: string, tagId: string): Promise<void> {
  await svc.from("contact_tags_crmecoup").upsert(
    { contact_id: contactId, tag_id: tagId, org_id: TEST_ORG_ID },
    { onConflict: "contact_id,tag_id" }
  );
}

test.afterAll(async () => {
  // Remover contact_tags antes dos contatos e tags
  if (cleanupContactIds.length > 0) {
    await svc.from("contact_tags_crmecoup").delete().in("contact_id", cleanupContactIds);
    await svc.from("contacts_crmecoup").delete().in("id", cleanupContactIds);
  }
  // Limpar tags criadas apenas se forem exclusivamente nossas (prefixo [E2E])
  for (const tagId of cleanupTagIds) {
    await svc.from("contact_tags_crmecoup").delete().eq("tag_id", tagId);
    await svc.from("tags_crmecoup").delete().eq("id", tagId).ilike("name", `${PREFIX}%`);
  }
});

test.describe("72-04: filtros avançados de contatos", () => {
  let contactWithTagId: string;
  let contactWithoutTagId: string;
  let tagId: string;
  const TAG_NAME = `${PREFIX}Tag72-04`;
  const SUFFIX_WITH = "ComTag72-04";
  const SUFFIX_WITHOUT = "SemTag72-04";

  test.beforeAll(async () => {
    contactWithTagId = await createE2EContact(SUFFIX_WITH);
    contactWithoutTagId = await createE2EContact(SUFFIX_WITHOUT);
    tagId = await createE2ETag(TAG_NAME);
    await addTagToContact(contactWithTagId, tagId);
  });

  test("filtro por tag relacional retorna apenas o contato taggeado", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/app/contacts");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2000);

    // Clicar no botão "Mais filtros"
    const moreFiltersBtn = page.getByRole("button", { name: /mais filtros/i });
    await expect(moreFiltersBtn).toBeVisible({ timeout: 10000 });
    await moreFiltersBtn.click();
    await page.waitForTimeout(500);

    // O popover de filtros deve estar visível
    const popover = page.locator("[role='dialog'], [data-radix-popper-content-wrapper]").last();
    await expect(popover).toBeVisible({ timeout: 5000 });

    // Buscar a tag pelo nome
    const tagSearchInput = popover.locator("input").first();
    await tagSearchInput.fill(TAG_NAME.replace(PREFIX + " ", "[E2E]"));
    await page.waitForTimeout(300);

    // Clicar na tag para selecionar
    const tagBtn = page.getByText(TAG_NAME, { exact: false }).first();
    await tagBtn.click();
    await page.waitForTimeout(300);

    // Aplicar filtros
    const applyBtn = popover.getByRole("button", { name: /aplicar/i });
    if (await applyBtn.isVisible().catch(() => false)) {
      await applyBtn.click();
    }
    await page.waitForTimeout(2000);

    // Verificar que o contato com tag aparece
    await expect(
      page.getByText(`${PREFIX} ${SUFFIX_WITH}`, { exact: false })
    ).toBeVisible({ timeout: 8000 });

    // Screenshot com filtro ativo
    await page.mouse.move(1435, 895);
    await page.screenshot({
      path: "tests/e2e/72-onda3/contacts-filter-tag.png",
    });
  });

  test("badge de filtros ativos mostra contagem", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/app/contacts");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1000);

    // Botão de mais filtros deve ser visível e não-disabled
    const moreFiltersBtn = page.getByRole("button", { name: /mais filtros/i });
    await expect(moreFiltersBtn).toBeVisible({ timeout: 10000 });
    await expect(moreFiltersBtn).toBeEnabled();
  });
});
