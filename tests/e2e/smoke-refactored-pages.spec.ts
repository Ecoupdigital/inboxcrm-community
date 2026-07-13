/**
 * Smoke runtime das paginas refatoradas no loop tsc-debt (PRs #134-144).
 * Pega bug de runtime que o type-check nao pega: exceptions nao capturadas
 * (pageerror) e prova os fixes visuais/de-hooks. NAO dispara envios (REGRA DE
 * OURO): so navega e abre dialogs/paineis read-only.
 */
import { test, expect, Page } from "@playwright/test";

const ROUTES = [
  "/app/dashboard", "/app/contacts", "/app/crm", "/app/campaigns",
  "/app/automations", "/app/channels", "/app/inbox", "/app/settings",
  "/app/activities",
];

const IGNORE = [/favicon/i, /ResizeObserver loop/i, /React DevTools/i, /\[vite\]/i, /web-vitals/i];
const ignored = (m: string) => IGNORE.some((re) => re.test(m));

function watch(page: Page) {
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(`PAGEERROR: ${e?.message || e}`));
  page.on("console", (m) => { if (m.type() === "error" && !ignored(m.text())) errs.push(`console.error: ${m.text()}`); });
  return errs;
}

test.describe("smoke runtime — paginas refatoradas", () => {
  for (const path of ROUTES) {
    test(`carrega ${path} sem exception`, async ({ page }) => {
      const errs = watch(page);
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(3000);
      if (errs.length) console.log(`\n=== ${path} ===\n  ${errs.join("\n  ")}`);
      expect(errs.filter((e) => e.startsWith("PAGEERROR")), `${path}`).toEqual([]);
    });
  }

  // Prova fix #135: breadcrumbs usavam key 'label' mas AppLayout espera 'title'
  // -> texto NAO renderizava. Activities tem breadcrumbs fixos "Gestao"/"Atividades".
  test("breadcrumb Activities renderiza texto (fix label->title)", async ({ page }) => {
    const errs = watch(page);
    await page.goto("/app/activities", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    await expect(page.getByText("Atividades", { exact: false }).first()).toBeVisible();
    expect(errs.filter((e) => e.startsWith("PAGEERROR"))).toEqual([]);
  });

  // Prova fix #143: NodeConfigPanel chamava hooks apos early return. Abrir/fechar/
  // reabrir um node (toggle node!=null) e exatamente o cenario que crashava.
  test("NodeConfigPanel abre/fecha/reabre sem crash (fix rules-of-hooks)", async ({ page }) => {
    const errs = watch(page);
    await page.goto("/app/automations", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);

    // entrar na primeira automacao da lista (se houver)
    const firstAuto = page.locator('[class*="cursor-pointer"], a[href*="/automations/"]').first();
    const hasAuto = await firstAuto.count();
    if (!hasAuto) {
      test.skip(true, "org de teste sem automacoes — pulando interacao do canvas");
      return;
    }
    await firstAuto.click();
    await page.waitForTimeout(2500);

    // clicar num node do React Flow para abrir o NodeConfigPanel
    const node = page.locator('.react-flow__node').first();
    if (await node.count()) {
      await node.click();
      await page.waitForTimeout(800);
      // fechar (Escape ou botao) e reabrir -> toggle node null<->set
      await page.keyboard.press("Escape").catch(() => {});
      await page.waitForTimeout(400);
      await node.click().catch(() => {});
      await page.waitForTimeout(800);
    }
    expect(errs.filter((e) => e.startsWith("PAGEERROR")), errs.join("\n")).toEqual([]);
  });
});
