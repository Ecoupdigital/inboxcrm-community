import { test as setup, expect } from "@playwright/test";

const authFile = ".playwright/.auth/user.json";

setup("authenticate with env credentials", async ({ page }) => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;

  if (!email || !password) {
    throw new Error("Missing E2E_EMAIL or E2E_PASSWORD.");
  }

  await page.goto("/login");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();

  await page.waitForURL(/\/app(\/dashboard)?/, { timeout: 20000 });
  await expect(page.getByRole("link", { name: "Dashboard" }).first()).toBeVisible();

  await page.context().storageState({ path: authFile });
});
