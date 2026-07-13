import { chromium } from 'playwright';

const BASE_URL = 'https://inbox-deal-flow.vercel.app';
const SCREENSHOT_DIR = '/home/projects/inbox-deal-flow/.plano/exhaustive-test';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true });

  try {
    // Login
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.locator('input[type="email"]').first().fill('e2e@example.com');
    await page.locator('input[type="password"]').first().fill('***REDACTED***');
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL('**/app/**', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(3000);
    console.log('Logged in:', page.url());

    // Go to templates
    await page.goto(`${BASE_URL}/app/message-templates`, { timeout: 15000 });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(2000);

    // Check if TEMPLATE-TESTE-AUTO exists
    const testTpl = await page.locator('text=TEMPLATE-TESTE-AUTO').count();
    console.log(`TEMPLATE-TESTE-AUTO found: ${testTpl}`);

    if (testTpl > 0) {
      // Find the first delete button (test template should be first card)
      const deleteBtn = page.locator('[aria-label="remover template"]').first();
      await deleteBtn.click();
      await page.waitForTimeout(2000);
      await page.screenshot({ path: `${SCREENSHOT_DIR}/cleanup-delete-confirm.png` });

      // Check all buttons in any dialog
      const dialogBtns = await page.evaluate(() => {
        const dlg = document.querySelector('[role="alertdialog"], [role="dialog"], [data-state="open"]');
        if (!dlg) return [];
        return Array.from(dlg.querySelectorAll('button')).map(b => ({
          text: (b.textContent || '').trim(),
          class: b.className.substring(0, 100),
        }));
      });
      console.log('Dialog buttons:', JSON.stringify(dialogBtns));

      // Click the destructive/confirm button
      for (const text of ['confirmar', 'excluir', 'remover', 'sim', 'delete', 'yes']) {
        const btn = page.locator(`[role="alertdialog"] button:has-text("${text}"), [role="dialog"] button:has-text("${text}")`).first();
        if (await btn.count() > 0) {
          console.log(`Clicking "${text}" button...`);
          await btn.click();
          await page.waitForTimeout(3000);
          console.log('Deleted!');
          break;
        }
      }

      await page.screenshot({ path: `${SCREENSHOT_DIR}/cleanup-after-delete.png` });

      // Verify
      const remaining = await page.locator('text=TEMPLATE-TESTE-AUTO').count();
      console.log(`After delete, TEMPLATE-TESTE-AUTO count: ${remaining}`);
    }

    console.log('Cleanup complete.');
  } catch (e) {
    console.log('Error:', e.message);
  } finally {
    await browser.close();
  }
})();
