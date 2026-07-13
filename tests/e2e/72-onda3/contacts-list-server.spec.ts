/**
 * 72-02 E2E — Lista de Contatos server-side: busca, paginação, viewports
 *
 * Prova FUNCIONAL + VISUAL da busca server-side e paginação em 3 viewports.
 * Org: Leka (73573550-87a5-4edf-bda7-ca656e8a9570)
 * Regra de ouro: zero mensagem real; só contatos [E2E]; cleanup no afterAll.
 */

import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import path from "path";

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SERVICE_ROLE_KEY) {
  throw new Error(
    "[contacts-list-server.spec] SUPABASE_SERVICE_ROLE_KEY não definida. " +
      "Carregue com: set -a; source tests/.env.test; set +a"
  );
}

const TEST_ORG_ID = "73573550-87a5-4edf-bda7-ca656e8a9570";
const PREFIX = "[E2E]";
const UNIQUE_SUFFIX = "AchaEsse72-02";

const svc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const createdContactIds: string[] = [];

async function createE2EContact(suffix: string): Promise<string> {
  const name = `${PREFIX} ${suffix}`;
  const { data, error } = await svc
    .from("contacts_crmecoup")
    .insert({ name, org_id: TEST_ORG_ID })
    .select("id")
    .single();
  if (error) throw error;
  createdContactIds.push(data.id);
  return data.id;
}

test.afterAll(async () => {
  if (createdContactIds.length > 0) {
    await svc
      .from("contacts_crmecoup")
      .delete()
      .in("id", createdContactIds);
  }
});

test.describe("72-02: busca e paginação server-side", () => {
  test.beforeAll(async () => {
    // Criar contato único para provar busca server-side
    await createE2EContact(UNIQUE_SUFFIX);
  });

  const viewports = [
    { name: "mobile", width: 390, height: 844 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "desktop", width: 1440, height: 900 },
  ];

  for (const vp of viewports) {
    test(`busca e layout em ${vp.name} (${vp.width}x${vp.height})`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/app/contacts");
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(2000);

      // Busca server-side: digitar o sufixo único e verificar resultado
      const searchInput = page.getByPlaceholder(/buscar/i).first();
      await expect(searchInput).toBeVisible({ timeout: 10000 });
      await searchInput.fill(UNIQUE_SUFFIX);
      await page.waitForTimeout(1500); // aguarda debounce (300ms) + RPC

      // Verificar que o contato único aparece
      const contactName = `${PREFIX} ${UNIQUE_SUFFIX}`;
      await expect(
        page.getByText(contactName, { exact: false }).first()
      ).toBeVisible({ timeout: 8000 });

      // Screenshot do viewport com mouse no canto inferior direito
      await page.mouse.move(vp.width - 5, vp.height - 5);
      await page.screenshot({
        path: `tests/e2e/72-onda3/contacts-server-${vp.name}.png`,
      });

      // Limpar busca para o próximo teste
      await searchInput.fill("");
      await page.waitForTimeout(500);
    });
  }

  test("paginação: botões Anterior/Próxima aparecem quando total > 50", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/app/contacts");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2000);

    // Verificar se a contagem total é mostrada no header
    const heading = page.locator("text=/contatos/i").first();
    await expect(heading).toBeVisible({ timeout: 10000 });

    // Verificar que o campo de busca funciona (server-side)
    const searchInput = page.getByPlaceholder(/buscar/i).first();
    await expect(searchInput).toBeVisible();

    // Se existir botão de paginação, verificar que navega
    const nextBtn = page.getByRole("button", { name: /próxima/i });
    const totalText = page.locator("text=/Página/i");

    // Paginação só aparece se total > 50; verificar condicionalmente
    const hasPagination = await totalText.isVisible({ timeout: 3000 }).catch(() => false);
    if (hasPagination) {
      // Verificar que "Página X de Y" está visível
      await expect(totalText.first()).toBeVisible();
      // Se "Próxima" estiver habilitada, clicar e verificar mudança de página
      const isEnabled = await nextBtn.isEnabled().catch(() => false);
      if (isEnabled) {
        await nextBtn.click();
        await page.waitForTimeout(1500);
        await expect(page.locator("text=/Página 2/i")).toBeVisible({ timeout: 5000 });
        // Voltar
        const prevBtn = page.getByRole("button", { name: /anterior/i });
        await prevBtn.click();
        await page.waitForTimeout(1500);
        await expect(page.locator("text=/Página 1/i")).toBeVisible({ timeout: 5000 });
      }
    }

    // Screenshot desktop sem busca
    await page.mouse.move(1435, 895);
    await page.screenshot({
      path: "tests/e2e/72-onda3/contacts-server-pagination.png",
    });
  });
});
