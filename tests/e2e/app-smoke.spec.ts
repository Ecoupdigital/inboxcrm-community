import { test, expect, type Page } from "@playwright/test";

const routes = [
  { name: "Dashboard", path: "/app/dashboard", heading: /dashboard|visão geral/i },
  { name: "CRM", path: "/app/crm", heading: /crm|pipeline/i },
  { name: "Contatos", path: "/app/contacts", heading: /contatos/i },
  { name: "Campanhas", path: "/app/campaigns", heading: /campanhas/i },
  { name: "Impulsos", path: "/app/boosts", heading: /impulsos|boosts/i },
  { name: "Automações", path: "/app/automations", heading: /automações|automations/i },
  { name: "AI Hub", path: "/app/ai-hub", heading: /ai hub/i },
  { name: "Configurações AI", path: "/app/ai-settings", heading: /configurações ai|ai/i },
  { name: "Base de Conhecimento", path: "/app/knowledge-base", heading: /base de conhecimento|knowledge/i },
  { name: "AI Tools", path: "/app/ai-tools", heading: /ai tools/i },
  { name: "Templates", path: "/app/message-templates", heading: /templates/i },
  { name: "Canais", path: "/app/channels", heading: /canais/i },
  { name: "Atividades", path: "/app/activities", heading: /atividades/i },
  { name: "Configurações", path: "/app/settings", heading: /configurações/i },
];

async function ensureAppShell(page: Page) {
  await expect(page.getByRole("link", { name: "Dashboard" }).first()).toBeVisible();
}

test("switches workspace when multiple organizations are available", async ({ page }) => {
  await page.goto("/app/dashboard");
  await ensureAppShell(page);

  const orgTrigger = page
    .locator("button")
    .filter({ hasText: /organização|organizações|sem organização/i })
    .first();

  await expect(orgTrigger).toBeVisible();
  await orgTrigger.click();

  const menu = page.locator('[role="menu"]').last();
  await expect(menu).toBeVisible();

  const items = menu.locator('[role="menuitem"]');
  const count = await items.count();
  expect(count).toBeGreaterThan(0);

  if (count > 1) {
    const label = (await items.nth(1).textContent())?.trim();
    await items.nth(1).click();
    await page.waitForTimeout(1500);
    await expect(orgTrigger).toContainText(label || "", { timeout: 10000 });
  } else {
    await page.keyboard.press("Escape");
  }
});

for (const route of routes) {
  test(`opens ${route.name}`, async ({ page }) => {
    await page.goto(route.path);
    await ensureAppShell(page);
    await expect(page.getByText(route.heading).first()).toBeVisible();
  });
}
