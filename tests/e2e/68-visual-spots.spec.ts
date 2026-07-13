/**
 * 68-visual-spots.spec.ts
 * Task 5: Visual spot-checks das 7 páginas após onda 7 lote 1.
 * Tira screenshot de cada página; não faz assertions de pixel (evitar flakiness),
 * apenas verifica que a página carregou sem crash.
 */
import { test, expect } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OUT_DIR = path.resolve(
  __dirname,
  "../../qa-run/68-onda7"
);

test.use({ storageState: ".playwright/.auth/user.json" });
test.setTimeout(60_000);

const pages = [
  { name: "inbox", url: "/app/inbox", check: /inbox|conversa|Todas/i },
  { name: "pipelines", url: "/app/settings/pipelines", check: /pipeline|estágio|Etapas/i },
  { name: "campaigns", url: "/app/campaigns", check: /campanha|Campanhas|impulso/i },
  { name: "automations", url: "/app/automations", check: /automação|Automações|fluxo/i },
  { name: "contacts-mobile", url: "/app/contacts", check: /contato|Contatos/i },
  { name: "settings-users", url: "/app/settings/members", check: /membro|Membros|Equipe|usuário/i },
  { name: "ai-tools", url: "/app/ai-tools", check: /ferramenta|AI|Tool|Ferramenta/i },
];

for (const pg of pages) {
  test(`visual: ${pg.name} renderiza sem crash`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto(pg.url);
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(2000);

    // Mouse para canto para não bloquear UI
    const vp = page.viewportSize();
    if (vp) await page.mouse.move(vp.width - 5, vp.height - 5);

    await page.screenshot({
      path: path.join(OUT_DIR, `${pg.name}.png`),
      fullPage: false,
    });

    // Verificar que não redirecionou para /login
    const url = page.url();
    expect(url, `${pg.name}: redirecionou para login`).not.toContain("/login");

    // Verificar que não é página em branco total
    const bodyText = await page.locator("body").innerText().catch(() => "");
    expect(bodyText.length, `${pg.name}: página em branco`).toBeGreaterThan(10);

    // Log de erros críticos (mas não bloqueia o teste — apenas captura)
    const jsErrors = errors.filter(
      (e) =>
        !e.includes("punycode") &&
        !e.includes("favicon") &&
        !e.includes("cross-origin") &&
        !e.includes("ResizeObserver")
    );
    if (jsErrors.length > 0) {
      console.warn(`[${pg.name}] JS errors: ${jsErrors.join("; ")}`);
    }

    console.log(`[${pg.name}] OK — url=${url}, bodyLen=${bodyText.length}`);
  });
}

// Mobile check for contacts
test("visual: contacts em mobile 390px", async ({ browser }) => {
  const ctx = await browser.newContext({
    storageState: ".playwright/.auth/user.json",
    viewport: { width: 390, height: 844 },
  });
  const page = await ctx.newPage();

  await page.goto("/app/contacts");
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(2000);

  await page.mouse.move(380, 834);

  await page.screenshot({
    path: path.join(OUT_DIR, "contacts-mobile-390.png"),
    fullPage: false,
  });

  const url = page.url();
  expect(url).not.toContain("/login");

  const bodyText = await page.locator("body").innerText().catch(() => "");
  expect(bodyText.length).toBeGreaterThan(10);

  console.log(`[contacts-mobile-390] OK — url=${url}`);
  await ctx.close();
});
