/**
 * J-04: AI Hub — smoke test
 * Só valida que a página carrega com os elementos essenciais.
 */
import { test, expect } from "@playwright/test";

test.describe("J-04: AI Hub", () => {
  test("AI Hub carrega com agents e botão criar", async ({ page }) => {
    await page.goto("/app/ai-hub");
    await page.waitForLoadState("networkidle");

    // Heading da página (case-insensitive, qualquer tag)
    await expect(page.getByText(/^ai hub$/i).first()).toBeVisible({ timeout: 10_000 });

    // Botão "criar agent" visível
    await expect(page.getByRole("button", { name: /criar agent/i })).toBeVisible();

    // Métricas presentes
    await expect(page.getByText(/total de agents/i)).toBeVisible();

    // Ou tem agent listado, ou tem empty state
    const hasAgents = await page.getByText(/primary|secondary|inherits/i).first()
      .isVisible({ timeout: 3_000 }).catch(() => false);
    const hasEmpty = await page.getByText(/nenhum agent|crie seu primeiro/i)
      .isVisible({ timeout: 1_000 }).catch(() => false);
    expect(hasAgents || hasEmpty).toBe(true);
  });
});
