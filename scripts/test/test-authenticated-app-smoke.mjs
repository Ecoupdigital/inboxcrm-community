import { chromium } from "playwright";

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:8082";
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;

if (!EMAIL || !PASSWORD) {
  console.error("Missing E2E_EMAIL or E2E_PASSWORD.");
  process.exit(1);
}

const routes = [
  { name: "Dashboard", path: "/app/dashboard", check: "text=Dashboard" },
  { name: "CRM", path: "/app/crm", check: "text=CRM" },
  { name: "Contatos", path: "/app/contacts", check: "text=Contatos" },
  { name: "Campanhas", path: "/app/campaigns", check: "text=Campanhas" },
  { name: "Impulsos", path: "/app/boosts", check: "text=Impulsos" },
  { name: "Automações", path: "/app/automations", check: "text=Automações" },
  { name: "AI Hub", path: "/app/ai-hub", check: "text=AI Hub" },
  { name: "Configurações AI", path: "/app/ai-settings", check: "text=Configurações AI" },
  { name: "Base de Conhecimento", path: "/app/knowledge-base", check: "text=Base de Conhecimento" },
  { name: "AI Tools", path: "/app/ai-tools", check: "text=AI Tools" },
  { name: "Templates", path: "/app/message-templates", check: "text=Templates" },
  { name: "Canais", path: "/app/channels", check: "text=Canais" },
  { name: "Atividades", path: "/app/activities", check: "text=Atividades" },
  { name: "Configurações", path: "/app/settings", check: "text=Configurações" },
];

async function ensureNotOnLogin(page) {
  await page.waitForLoadState("domcontentloaded");
  await page.waitForTimeout(1500);

  if (page.url().includes("/login")) {
    throw new Error("Unexpected redirect back to login.");
  }

  await page.getByRole("link", { name: "Dashboard" }).first().waitFor({ timeout: 15000 });
}

async function login(page) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.locator('input[type="email"]').fill(EMAIL);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/app(\/dashboard)?/, { timeout: 20000 });
  await ensureNotOnLogin(page);
}

async function checkOrganizations(page) {
  const orgTrigger = page
    .locator("button")
    .filter({ hasText: /organização|organizações|sem organização/i })
    .first();

  if ((await orgTrigger.count()) === 0) {
    console.log("SKIP Organization dropdown not found");
    return;
  }

  await orgTrigger.click();

  const menu = page.locator('[role="menu"]').last();
  await menu.waitFor({ timeout: 10000 });
  const count = await menu.locator('[role="menuitem"]').count();

  console.log(`Organizations dropdown items: ${count}`);

  if (count > 1) {
    const secondItem = menu.locator('[role="menuitem"]').nth(1);
    const label = await secondItem.textContent();
    await secondItem.click();
    await page.waitForTimeout(2500);
    console.log(`Switched organization using item: ${label?.trim() || "unknown"}`);
  } else {
    await page.keyboard.press("Escape");
  }
}

async function visitRoute(page, route) {
  const startedAt = Date.now();
  await page.goto(`${BASE_URL}${route.path}`, { waitUntil: "domcontentloaded" });
  await ensureNotOnLogin(page);
  await page.locator(route.check).first().waitFor({ timeout: 15000 });
  console.log(`PASS ${route.name} (${Date.now() - startedAt}ms)`);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  page.on("pageerror", (error) => {
    console.error(`PAGE ERROR: ${error.message}`);
  });

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      console.error(`CONSOLE ERROR: ${msg.text()}`);
    }
  });

  try {
    console.log(`Base URL: ${BASE_URL}`);
    await login(page);
    console.log("PASS Login");

    await checkOrganizations(page);

    for (const route of routes) {
      await visitRoute(page, route);
    }

    console.log(`PASS Completed ${routes.length} authenticated route checks`);
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error(`FAIL ${error.message}`);
  process.exit(1);
});
