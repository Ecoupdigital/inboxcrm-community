import { chromium } from 'playwright';
const BASE_URL = 'https://inbox-deal-flow.vercel.app';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true });

  try {
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.locator('input[type="email"]').first().fill('e2e@example.com');
    await page.locator('input[type="password"]').first().fill('***REDACTED***');
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL('**/app/**', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(3000);

    // Delete all test/copy templates
    for (let i = 0; i < 10; i++) {
      await page.goto(`${BASE_URL}/app/message-templates`, { timeout: 15000 });
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(2000);

      // Check for test or copy templates
      const hasCopy = await page.locator('text=copia, text=TESTE-AUTO').count();
      const hasTestOrCopy = await page.evaluate(() => {
        const cards = document.querySelectorAll('[class*="card"], [class*="border"]');
        for (const card of cards) {
          const text = card.textContent || '';
          if (text.includes('TESTE-AUTO') || text.includes('(copia)') || text.includes('(Copia)') || text.includes('(cópia)')) {
            return true;
          }
        }
        return false;
      });

      if (!hasTestOrCopy) {
        console.log(`  No more test/copy templates found. Done.`);
        break;
      }

      // Find first test/copy template's delete button
      // Strategy: find the card with test data and click its delete
      const result = await page.evaluate(() => {
        const allText = document.body.innerText;
        const lines = allText.split('\n');
        const testLines = lines.filter(l => l.includes('TESTE-AUTO') || l.includes('(copia)') || l.includes('(Copia)') || l.includes('(cópia)'));
        return testLines.slice(0, 3);
      });
      console.log(`  Round ${i + 1}: Found test items: ${JSON.stringify(result)}`);

      // Click first delete button
      const deleteBtn = page.locator('[aria-label="remover template"]').first();
      if (await deleteBtn.count() === 0) break;
      await deleteBtn.click();
      await page.waitForTimeout(1500);

      // Confirm
      const simBtn = page.locator('button:has-text("sim, excluir")').first();
      if (await simBtn.count() > 0) {
        await simBtn.click();
        await page.waitForTimeout(2000);
        console.log(`  Deleted a template.`);
      } else {
        await page.keyboard.press('Escape');
        break;
      }
    }

    // Final count
    await page.goto(`${BASE_URL}/app/message-templates`, { timeout: 15000 });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(2000);
    const totalCount = await page.evaluate(() => {
      const header = document.querySelector('[class*="TOTAL"]') || document.body;
      return document.body.innerText.match(/TOTAL DE TEMPLATES\s*(\d+)/)?.[1] || 'unknown';
    });
    console.log(`Final template count: ${totalCount}`);
    await page.screenshot({ path: '/home/projects/inbox-deal-flow/.plano/exhaustive-test/cleanup-final.png' });

  } catch (e) {
    console.log('Error:', e.message);
  } finally {
    await browser.close();
  }
})();
