import { test, expect, type Page } from "@playwright/test";

async function openSettingsSection(page: Page, sectionName: string, headingPattern: RegExp) {
  await page.goto("/app/settings");
  await expect(page.getByRole("link", { name: "Dashboard" }).first()).toBeVisible();
  await page.getByRole("button", { name: new RegExp(sectionName, "i") }).click();
  await expect(page.getByText(headingPattern).first()).toBeVisible();
}

function uniqueSuffix() {
  return `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

test("settings tags supports create, update and delete", async ({ page }) => {
  const suffix = uniqueSuffix();
  const initialName = `E2E Tag ${suffix}`;
  const updatedName = `E2E Tag Editada ${suffix}`;
  const description = `descricao ${suffix}`;
  const updatedDescription = `descricao editada ${suffix}`;

  await openSettingsSection(page, "tags", /^Tags$/i);

  await page.getByRole("button", { name: /nova tag|criar primeira tag/i }).first().click();
  await page.locator("#tag-name").fill(initialName);
  await page.getByRole("button", { name: /cor verde/i }).click();
  await page.locator("#tag-description").fill(description);
  await page.getByRole("button", { name: /^Criar$/ }).click();

  const createdRow = page.getByRole("row").filter({ hasText: initialName });
  await expect(createdRow).toBeVisible();
  await expect(createdRow).toContainText(description);

  await createdRow.getByRole("button", { name: new RegExp(`Editar tag ${initialName}`, "i") }).click();
  await page.locator("#tag-name").fill(updatedName);
  await page.getByRole("button", { name: /cor laranja/i }).click();
  await page.locator("#tag-description").fill(updatedDescription);
  await page.getByRole("button", { name: /^Salvar$/ }).click();

  const updatedRow = page.getByRole("row").filter({ hasText: updatedName });
  await expect(updatedRow).toBeVisible();
  await expect(updatedRow).toContainText(updatedDescription);

  await updatedRow.getByRole("button", { name: new RegExp(`Remover tag ${updatedName}`, "i") }).click();
  await page.getByRole("button", { name: /^Remover$/ }).click();
  await expect(page.getByRole("row").filter({ hasText: updatedName })).toHaveCount(0);
});

test("settings lists supports create, update and delete", async ({ page }) => {
  const suffix = uniqueSuffix();
  const initialName = `E2E Lista ${suffix}`;
  const updatedName = `E2E Lista Editada ${suffix}`;
  const description = `lista ${suffix}`;
  const updatedDescription = `lista editada ${suffix}`;

  await openSettingsSection(page, "listas", /^Listas$/i);

  await page.getByRole("button", { name: /nova lista|criar primeira lista/i }).first().click();
  await page.locator("#list-name").fill(initialName);
  await page.locator("#list-desc").fill(description);
  await page.getByRole("button", { name: /^Criar$/ }).click();

  const createdRow = page.getByRole("row").filter({ hasText: initialName });
  await expect(createdRow).toBeVisible();
  await expect(createdRow).toContainText(description);

  await createdRow.getByRole("button", { name: new RegExp(`Editar ${initialName}`, "i") }).click();
  await page.locator("#list-name").fill(updatedName);
  await page.locator("#list-desc").fill(updatedDescription);
  await page.getByRole("button", { name: /^Salvar$/ }).click();

  const updatedRow = page.getByRole("row").filter({ hasText: updatedName });
  await expect(updatedRow).toBeVisible();
  await expect(updatedRow).toContainText(updatedDescription);

  await updatedRow.getByRole("button", { name: new RegExp(`Remover ${updatedName}`, "i") }).click();
  await page.getByRole("button", { name: /^Remover$/ }).click();
  await expect(page.getByRole("row").filter({ hasText: updatedName })).toHaveCount(0);
});

test("settings departments supports create, update and delete", async ({ page }) => {
  const suffix = uniqueSuffix();
  const initialName = `E2E Departamento ${suffix}`;
  const updatedName = `E2E Departamento Editado ${suffix}`;

  await openSettingsSection(page, "departamentos", /^Departamentos$/i);

  await page.getByRole("button", { name: /novo departamento|criar departamento/i }).first().click();
  await page.locator("#dept-name").fill(initialName);
  await page.getByRole("button", { name: /^Criar$/ }).click();

  const createdRow = page.getByRole("row").filter({ hasText: initialName });
  await expect(createdRow).toBeVisible();

  await createdRow.getByRole("button", { name: new RegExp(`Editar ${initialName}`, "i") }).click();
  await page.locator("#dept-name").fill(updatedName);
  await page.getByRole("button", { name: /^Salvar$/ }).click();

  const updatedRow = page.getByRole("row").filter({ hasText: updatedName });
  await expect(updatedRow).toBeVisible();

  await updatedRow.getByRole("button", { name: new RegExp(`Remover ${updatedName}`, "i") }).click();
  await page.getByRole("button", { name: /^Remover$/ }).click();
  await expect(page.getByRole("row").filter({ hasText: updatedName })).toHaveCount(0);
});
