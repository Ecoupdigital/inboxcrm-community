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

test("settings products supports create, update and delete", async ({ page }) => {
  const suffix = uniqueSuffix();
  const initialName = `E2E Produto ${suffix}`;
  const updatedName = `E2E Produto Editado ${suffix}`;
  const sku = `SKU-${suffix}`;
  const updatedSku = `SKU-EDIT-${suffix}`;
  const description = `produto ${suffix}`;
  const updatedDescription = `produto editado ${suffix}`;

  await openSettingsSection(page, "produtos", /^Produtos$/i);

  await page.getByRole("button", { name: /novo produto|criar primeiro produto/i }).first().click();
  await page.locator("#product-name").fill(initialName);
  await page.locator("#product-sku").fill(sku);
  await page.locator("#product-price").fill("123.45");
  await page.locator("#product-desc").fill(description);
  await page.getByRole("button", { name: /^Criar$/ }).click();

  const createdRow = page.getByRole("row").filter({ hasText: initialName });
  await expect(createdRow).toBeVisible();
  await expect(createdRow).toContainText(sku);
  await expect(createdRow).toContainText(description);

  await createdRow.getByRole("button", { name: new RegExp(`Editar ${initialName}`, "i") }).click();
  await page.locator("#product-name").fill(updatedName);
  await page.locator("#product-sku").fill(updatedSku);
  await page.locator("#product-price").fill("321.99");
  await page.locator("#product-desc").fill(updatedDescription);
  await page.getByRole("button", { name: /^Salvar$/ }).click();

  const updatedRow = page.getByRole("row").filter({ hasText: updatedName });
  await expect(updatedRow).toBeVisible();
  await expect(updatedRow).toContainText(updatedSku);
  await expect(updatedRow).toContainText(updatedDescription);

  await updatedRow.getByRole("button", { name: new RegExp(`Remover ${updatedName}`, "i") }).click();
  await page.getByRole("button", { name: /^Remover$/ }).click();
  await expect(page.getByRole("row").filter({ hasText: updatedName })).toHaveCount(0);
});

test("settings loss reasons supports create, update and delete", async ({ page }) => {
  const suffix = uniqueSuffix();
  const initialName = `E2E Motivo ${suffix}`;
  const updatedName = `E2E Motivo Editado ${suffix}`;

  await openSettingsSection(page, "motivos de perda", /^Motivos de Perda$/i);

  await page.getByRole("button", { name: /novo motivo|criar primeiro motivo/i }).first().click();
  await page.locator("#loss-name").fill(initialName);
  await page.locator("#loss-required").click();
  await page.getByRole("button", { name: /^Criar$/ }).click();

  const createdRow = page.getByRole("row").filter({ hasText: initialName });
  await expect(createdRow).toBeVisible();

  await createdRow.getByRole("button", { name: new RegExp(`Editar ${initialName}`, "i") }).click();
  await page.locator("#loss-name").fill(updatedName);
  await page.locator("#loss-required").click();
  await page.getByRole("button", { name: /^Salvar$/ }).click();

  const updatedRow = page.getByRole("row").filter({ hasText: updatedName });
  await expect(updatedRow).toBeVisible();

  await updatedRow.getByRole("button", { name: new RegExp(`Remover ${updatedName}`, "i") }).click();
  await page.getByRole("button", { name: /^Remover$/ }).click();
  await expect(page.getByRole("row").filter({ hasText: updatedName })).toHaveCount(0);
});

test("settings custom fields supports create, update and delete for lead fields", async ({ page }) => {
  const suffix = uniqueSuffix();
  const initialName = `E2E Campo ${suffix}`;
  const updatedName = `E2E Campo Editado ${suffix}`;
  const description = `campo ${suffix}`;
  const updatedDescription = `campo editado ${suffix}`;

  await openSettingsSection(page, "campos personalizados", /^Campos Personalizados$/i);

  await page.getByRole("button", { name: /novo campo|criar campo/i }).first().click();
  await page.locator("#cf-name").fill(initialName);
  await page.locator("#cf-desc").fill(description);
  await page.locator("#cf-private").click();
  await page.locator("#cf-visible").click();
  await page.getByRole("button", { name: /^Criar$/ }).click();

  const createdName = page.locator("span.font-medium.text-sm", { hasText: initialName }).first();
  await expect(createdName).toBeVisible();
  await expect(page.locator("p.text-xs.text-muted-foreground.truncate", { hasText: description }).first()).toBeVisible();
  const createdRow = createdName.locator("xpath=ancestor::div[contains(@class,'group')][1]");
  await createdRow.hover();

  await createdRow.getByRole("button", { name: new RegExp(`Editar ${initialName}`, "i") }).click();
  await page.locator("#cf-name").fill(updatedName);
  await page.locator("#cf-desc").fill(updatedDescription);
  await page.getByRole("button", { name: /^Salvar$/ }).click();

  const updatedText = page.locator("span.font-medium.text-sm", { hasText: updatedName }).first();
  await expect(updatedText).toBeVisible();
  await expect(page.locator("p.text-xs.text-muted-foreground.truncate", { hasText: updatedDescription }).first()).toBeVisible();

  const updatedRow = updatedText.locator("xpath=ancestor::div[contains(@class,'group')][1]");
  await updatedRow.hover();
  await updatedRow.getByRole("button", { name: new RegExp(`Remover ${updatedName}`, "i") }).click();
  await page.getByRole("button", { name: /^Remover$/ }).click();
  await expect(page.locator("span.font-medium.text-sm", { hasText: updatedName })).toHaveCount(0);
});

test("settings activity types supports create, update and delete", async ({ page }) => {
  const suffix = uniqueSuffix();
  const initialName = `E2E Atividade ${suffix}`;
  const updatedName = `E2E Atividade Editada ${suffix}`;

  await openSettingsSection(page, "tipos de atividade", /^Tipos de Atividade$/i);

  await page.getByRole("button", { name: /novo tipo|criar tipo/i }).first().click();
  await page.locator("#at-name").fill(initialName);
  await page.locator("#at-icon").click();
  await page.getByRole("option", { name: /telefone/i }).click();
  await page.getByRole("button", { name: /cor green/i }).click();
  await page.getByRole("button", { name: /^Criar$/ }).click();

  const createdRow = page.getByRole("row").filter({ hasText: initialName });
  await expect(createdRow).toBeVisible();

  await createdRow.getByRole("button", { name: new RegExp(`Editar ${initialName}`, "i") }).click();
  await page.locator("#at-name").fill(updatedName);
  await page.locator("#at-icon").click();
  await page.getByRole("option", { name: /email/i }).click();
  await page.getByRole("button", { name: /cor orange/i }).click();
  await page.getByRole("button", { name: /^Salvar$/ }).click();

  const updatedRow = page.getByRole("row").filter({ hasText: updatedName });
  await expect(updatedRow).toBeVisible();

  await updatedRow.getByRole("button", { name: new RegExp(`Remover ${updatedName}`, "i") }).click();
  await page.getByRole("button", { name: /^Remover$/ }).click();
  await expect(page.getByRole("row").filter({ hasText: updatedName })).toHaveCount(0);
});
