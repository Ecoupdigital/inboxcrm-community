/**
 * 69-01 E2E — Feature Flag Toggle (Onda 0 infra de feature-flag por org)
 *
 * Prova: toggle no Settings > Recursos persiste, org_feature_enabled reflete,
 * ON->OFF funciona, org limpa no afterAll.
 *
 * REGRA DE OURO: zero mensagem real. Só toca organizations_crmecoup.feature_flags.
 * Login via storageState do auth.setup.ts (e2e@example.com).
 */

import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import * as fs from "fs";
import * as path from "path";

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SERVICE_ROLE_KEY) {
  throw new Error(
    "[feature-flag.spec] SUPABASE_SERVICE_ROLE_KEY não definida. " +
      "Carregue com: set -a; source tests/.env.test; set +a"
  );
}

const svc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

/** Descobre o org_id ativo a partir do storageState (divergência D3: org é Leka) */
function getOrgIdFromStorageState(): string | null {
  const storageStatePath = path.join(
    process.cwd(),
    ".playwright",
    ".auth",
    "user.json"
  );
  try {
    const raw = fs.readFileSync(storageStatePath, "utf-8");
    const state = JSON.parse(raw);
    for (const origin of state.origins ?? []) {
      for (const entry of origin.localStorage ?? []) {
        if (entry.name === "currentOrganizationId") {
          return entry.value as string;
        }
      }
    }
  } catch {
    // storageState pode não existir na primeira corrida; será descoberto via UI
  }
  return null;
}

test.describe("69-01 Feature Flag Toggle", () => {
  test.setTimeout(90_000);

  let ORG_ID: string;

  test.beforeAll(async ({ browser }) => {
    // Descobrir org_id a partir do storageState ou via UI
    const fromStorage = getOrgIdFromStorageState();
    if (fromStorage) {
      ORG_ID = fromStorage;
    } else {
      // Fallback: abrir página e ler localStorage
      const ctx = await browser.newContext({
        storageState: ".playwright/.auth/user.json",
      });
      const page = await ctx.newPage();
      await page.goto("/app/settings");
      await page.waitForLoadState("networkidle");
      const orgId = await page.evaluate(() =>
        localStorage.getItem("currentOrganizationId")
      );
      await ctx.close();
      if (!orgId) {
        throw new Error(
          "[69-01] Não foi possível determinar o org_id ativo. " +
            "Verifique se o auth.setup.ts salvou o storageState corretamente."
        );
      }
      ORG_ID = orgId;
    }

    // Estado inicial limpo: garantir feature_flags = {} na org de teste
    const { error } = await svc
      .from("organizations_crmecoup")
      .update({ feature_flags: {} })
      .eq("id", ORG_ID);
    if (error) {
      throw new Error(
        `[69-01] Falha ao limpar feature_flags no beforeAll: ${error.message}`
      );
    }
  });

  test.afterAll(async () => {
    // Cleanup: garantir que feature_flags volta pra {} após os testes
    if (ORG_ID) {
      await svc
        .from("organizations_crmecoup")
        .update({ feature_flags: {} })
        .eq("id", ORG_ID);
    }
  });

  test("toggle persiste e org_feature_enabled reflete ON e OFF", async ({
    page,
  }: {
    page: Page;
  }) => {
    // 1. Navegar para Settings > Recursos
    await page.goto("/app/settings/feature_flags");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2000);

    // 2. Verificar que a seção renderizou com o switch de campaigns_unified_engine
    const switchLocator = page.locator(
      '[data-testid="feature-flag-switch-campaigns_unified_engine"]'
    );
    await expect(switchLocator).toBeVisible({ timeout: 10_000 });

    // 3. Assert: switch começa OFF (aria-checked="false")
    await expect(switchLocator).toHaveAttribute("aria-checked", "false", {
      timeout: 5_000,
    });

    // 4. Clicar para ligar
    await switchLocator.click();

    // 5. Esperar toast "Recurso ativado"
    const toastActivado = page.getByText(/Recurso ativado/i).first();
    await expect(toastActivado).toBeVisible({ timeout: 10_000 });

    // 6. Assert via DB: org_feature_enabled retorna true
    const { data: enabledResult, error: enabledErr } = await svc.rpc(
      "org_feature_enabled",
      {
        p_org_id: ORG_ID,
        p_key: "campaigns_unified_engine",
      }
    );
    if (enabledErr) {
      throw new Error(
        `[69-01] RPC org_feature_enabled falhou: ${enabledErr.message}`
      );
    }
    expect(enabledResult, "org_feature_enabled deve retornar true após ligar").toBe(
      true
    );

    // 7. Reload: switch deve voltar CHECADO
    await page.reload();
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2000);

    const switchAfterReload = page.locator(
      '[data-testid="feature-flag-switch-campaigns_unified_engine"]'
    );
    await expect(switchAfterReload).toBeVisible({ timeout: 10_000 });
    await expect(switchAfterReload).toHaveAttribute("aria-checked", "true", {
      timeout: 5_000,
    });

    // 8. Clicar para desligar
    await switchAfterReload.click();

    // 9. Esperar toast "Recurso desativado"
    const toastDesativado = page.getByText(/Recurso desativado/i).first();
    await expect(toastDesativado).toBeVisible({ timeout: 10_000 });

    // 10. Assert via DB: org_feature_enabled retorna false
    const { data: disabledResult, error: disabledErr } = await svc.rpc(
      "org_feature_enabled",
      {
        p_org_id: ORG_ID,
        p_key: "campaigns_unified_engine",
      }
    );
    if (disabledErr) {
      throw new Error(
        `[69-01] RPC org_feature_enabled falhou após desligar: ${disabledErr.message}`
      );
    }
    expect(
      disabledResult,
      "org_feature_enabled deve retornar false após desligar"
    ).toBe(false);

    // 11. Reload: switch deve voltar OFF
    await page.reload();
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2000);

    const switchFinal = page.locator(
      '[data-testid="feature-flag-switch-campaigns_unified_engine"]'
    );
    await expect(switchFinal).toBeVisible({ timeout: 10_000 });
    await expect(switchFinal).toHaveAttribute("aria-checked", "false", {
      timeout: 5_000,
    });
  });

  test("todas as 3 flags aparecem na UI", async ({ page }: { page: Page }) => {
    await page.goto("/app/settings/feature_flags");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2000);

    const flags = [
      "campaigns_unified_engine",
      "inapp_notifications",
      "interactive_messages",
    ];

    for (const flag of flags) {
      const rowLocator = page.locator(`[data-testid="feature-flag-row-${flag}"]`);
      await expect(rowLocator).toBeVisible({ timeout: 8_000 });
      const switchL = page.locator(
        `[data-testid="feature-flag-switch-${flag}"]`
      );
      await expect(switchL).toBeVisible({ timeout: 5_000 });
    }
  });
});
