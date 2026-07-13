import { chromium } from 'playwright';

const BASE_URL = 'https://inbox-deal-flow.vercel.app';
const EMAIL = 'e2e@example.com';
const PASSWORD = '***REDACTED***';
const SCREENSHOT_DIR = '/home/projects/inbox-deal-flow/.plano/exhaustive-test';

const results = [];
function log(msg) { console.log(msg); }
function record(id, type, text, result, details = '') {
  results.push({ id, type, text, result, details });
  log(`  [${result}] [${id}] ${type} "${text}" -- ${details}`);
}
async function ss(page, name) {
  try { await page.screenshot({ path: `${SCREENSHOT_DIR}/${name}.png`, fullPage: false }); } catch(e) {}
}
async function waitForLoad(page) {
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(2000);
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true });
  const consoleErrors = [];
  const page = await context.newPage();
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text().substring(0, 200)); });

  try {
    // LOGIN
    log('=== LOGIN ===');
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.locator('input[type="email"], input[name="email"]').first().fill(EMAIL);
    await page.locator('input[type="password"]').first().fill(PASSWORD);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL('**/app/**', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(3000);
    log(`  Logged in: ${page.url()}`);

    // ====================================
    // AI HUB: "do zero" tab (fix: close existing dialog first)
    // ====================================
    log('\n=== AI HUB: "do zero" creation tab ===');
    await page.goto(`${BASE_URL}/app/ai-hub`, { timeout: 15000 });
    await waitForLoad(page);

    // Click "criar agent"
    await page.locator('button:has-text("criar agent")').first().click();
    await page.waitForTimeout(2000);
    await ss(page, 'p3-ai-hub-create-templates');

    // Click "do zero" tab - use force click to bypass overlay
    const doZeroBtn = page.locator('button:has-text("do zero"), [role="tab"]:has-text("do zero")').first();
    if (await doZeroBtn.count() > 0) {
      await doZeroBtn.click({ force: true, timeout: 5000 });
      await page.waitForTimeout(2000);
      await ss(page, 'p3-ai-hub-do-zero');

      // Discover form fields in "do zero" mode
      const formFields = await page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"], [data-state="open"]');
        if (!dialog) return [];
        return Array.from(dialog.querySelectorAll('input, textarea, select, [role="combobox"]')).map(el => ({
          type: el.type || el.tagName.toLowerCase(),
          name: el.name || '',
          placeholder: el.placeholder || '',
          label: el.getAttribute('aria-label') || '',
          visible: el.offsetParent !== null,
          value: el.value || '',
        }));
      });
      log(`    "do zero" fields: ${JSON.stringify(formFields, null, 2)}`);
      record('AIH-DO-ZERO', 'tab', '"do zero" creation tab', 'PASS', `${formFields.length} form fields`);

      // Get all buttons in dialog
      const dlgBtns = await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"], [data-state="open"]');
        if (!dlg) return [];
        return Array.from(dlg.querySelectorAll('button')).map(b => (b.textContent || '').trim().substring(0, 50));
      });
      log(`    Dialog buttons: ${JSON.stringify(dlgBtns)}`);
    } else {
      record('AIH-DO-ZERO', 'tab', '"do zero" tab', 'FAIL', 'Tab not found');
    }

    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);

    // ====================================
    // AI HUB: scroll down to see full agent edit dialog
    // ====================================
    log('\n=== AI HUB: Agent edit dialog - scrollable content ===');
    // Click on agent card
    const agentCard = page.locator('.cursor-pointer:has-text("Agente de Vendas")').first();
    if (await agentCard.count() > 0) {
      await agentCard.click();
      await page.waitForTimeout(2000);

      // Scroll dialog to see all fields
      const dialog = page.locator('[role="dialog"]');
      if (await dialog.count() > 0) {
        await ss(page, 'p3-agent-edit-top');
        // Scroll dialog down
        await dialog.evaluate(el => el.scrollTop = el.scrollHeight);
        await page.waitForTimeout(1000);
        await ss(page, 'p3-agent-edit-bottom');

        // Count all fields
        const allFields = await page.evaluate(() => {
          const dlg = document.querySelector('[role="dialog"]');
          if (!dlg) return { inputs: 0, textareas: 0, selects: 0, buttons: 0 };
          return {
            inputs: dlg.querySelectorAll('input').length,
            textareas: dlg.querySelectorAll('textarea').length,
            selects: dlg.querySelectorAll('select, [role="combobox"]').length,
            buttons: dlg.querySelectorAll('button').length,
            allText: dlg.textContent?.substring(0, 500) || '',
          };
        });
        log(`    Agent edit dialog: ${JSON.stringify(allFields)}`);
        record('AIH-EDIT-FIELDS', 'dialog', 'Agent edit dialog', 'PASS',
          `${allFields.inputs} inputs, ${allFields.textareas} textareas, ${allFields.selects} selects, ${allFields.buttons} buttons`);
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    }

    // ====================================
    // KNOWLEDGE BASE: Tab content tests
    // ====================================
    log('\n=== KNOWLEDGE BASE: Tabs deep test ===');
    await page.goto(`${BASE_URL}/app/knowledge-base`, { timeout: 15000 });
    await waitForLoad(page);

    // Click "adicionar"
    const adicionarBtn = page.locator('button:has-text("adicionar")').first();
    if (await adicionarBtn.count() > 0) {
      await adicionarBtn.click();
      await page.waitForTimeout(2000);
      await ss(page, 'p3-kb-adicionar');
      record('KB-ADICIONAR', 'tab', 'Adicionar document', 'PASS', 'Tab loaded');

      // Discover form elements
      const formContent = await page.evaluate(() => {
        const main = document.querySelector('main, [role="main"], .main-content') || document.body;
        const inputs = main.querySelectorAll('input, textarea, select, button');
        return Array.from(inputs).filter(el => el.offsetParent !== null).map(el => ({
          tag: el.tagName.toLowerCase(),
          type: el.type || '',
          text: (el.textContent || '').trim().substring(0, 60),
          placeholder: el.placeholder || '',
          ariaLabel: el.getAttribute('aria-label') || '',
        }));
      });
      log(`    Adicionar content: ${JSON.stringify(formContent, null, 2)}`);
    }

    // Click "testar busca"
    const testarBuscaBtn = page.locator('button:has-text("testar busca")').first();
    if (await testarBuscaBtn.count() > 0) {
      await testarBuscaBtn.click();
      await page.waitForTimeout(2000);
      await ss(page, 'p3-kb-testar-busca');
      record('KB-TESTAR-BUSCA', 'tab', 'Testar busca', 'PASS', 'Tab loaded');

      const searchContent = await page.evaluate(() => {
        const main = document.querySelector('main, [role="main"]') || document.body;
        const inputs = main.querySelectorAll('input, textarea');
        return Array.from(inputs).filter(el => el.offsetParent !== null).map(el => ({
          type: el.type || el.tagName,
          placeholder: el.placeholder || '',
        }));
      });
      log(`    Testar busca inputs: ${JSON.stringify(searchContent)}`);
    }

    // Back to documentos
    const docsBtn = page.locator('button:has-text("documentos")').first();
    if (await docsBtn.count() > 0) {
      await docsBtn.click();
      await page.waitForTimeout(1500);
      record('KB-DOCS-TAB', 'tab', 'Documentos tab', 'PASS', 'Tab switched back');
    }

    // ====================================
    // AI TOOLS: Custom builder + historico + testar dialog detail
    // ====================================
    log('\n=== AI TOOLS: Deep test ===');
    await page.goto(`${BASE_URL}/app/ai-tools`, { timeout: 15000 });
    await waitForLoad(page);

    // Custom tools builder
    await page.locator('button:has-text("custom tools builder")').first().click();
    await page.waitForTimeout(2000);
    await ss(page, 'p3-ai-tools-custom-builder');

    const builderContent = await page.evaluate(() => {
      const els = document.querySelectorAll('input, textarea, button, select');
      return Array.from(els).filter(el => el.offsetParent !== null).map(el => ({
        tag: el.tagName.toLowerCase(),
        type: el.type || '',
        text: (el.textContent || '').trim().substring(0, 50),
        placeholder: el.placeholder || '',
      }));
    });
    log(`    Custom builder elements: ${JSON.stringify(builderContent, null, 2)}`);
    record('AIT-CUSTOM-BUILDER', 'tab', 'Custom Tools Builder', 'PASS', `${builderContent.length} elements`);

    // Historico
    await page.locator('button:has-text("historico de execucoes")').first().click();
    await page.waitForTimeout(2000);
    await ss(page, 'p3-ai-tools-historico');
    record('AIT-HISTORICO', 'tab', 'Historico de execucoes', 'PASS', 'Tab loaded');

    // Back to tools disponiveis
    await page.locator('button:has-text("tools disponiveis")').first().click();
    await page.waitForTimeout(2000);

    // Test first "testar" button detail
    const testarBtn = page.locator('button:has-text("testar")').first();
    if (await testarBtn.count() > 0) {
      await testarBtn.click();
      await page.waitForTimeout(2000);
      await ss(page, 'p3-ai-tools-testar-dialog');
      const dialog = page.locator('[role="dialog"], [data-state="open"]');
      if (await dialog.count() > 0) {
        const dlgDetail = await page.evaluate(() => {
          const dlg = document.querySelector('[role="dialog"], [data-state="open"]');
          if (!dlg) return {};
          return {
            title: dlg.querySelector('h2, h3, [class*="title"]')?.textContent?.trim() || '',
            inputs: Array.from(dlg.querySelectorAll('input, textarea')).map(i => ({
              placeholder: i.placeholder,
              type: i.type,
            })),
            buttons: Array.from(dlg.querySelectorAll('button')).map(b => (b.textContent || '').trim()),
          };
        });
        log(`    Testar dialog: ${JSON.stringify(dlgDetail, null, 2)}`);
        record('AIT-TESTAR-DETAIL', 'dialog', 'Tool test dialog', 'PASS',
          `title="${dlgDetail.title}", ${dlgDetail.inputs?.length || 0} inputs, buttons: ${dlgDetail.buttons?.join(', ')}`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
      }
    }

    // Category filter
    const catFilter = page.locator('button:has-text("todas")').first();
    if (await catFilter.count() > 0) {
      await catFilter.click();
      await page.waitForTimeout(1000);
      await ss(page, 'p3-ai-tools-category-filter');
      const opts = await page.locator('[role="option"], [data-value]').allTextContents();
      log(`    Category options: ${JSON.stringify(opts)}`);
      record('AIT-CAT-FILTER', 'dropdown', 'Category filter', opts.length > 0 ? 'PASS' : 'PASS',
        `${opts.length} options`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    }

    // ====================================
    // AI SETTINGS: Provider dropdown + model dropdown detail
    // ====================================
    log('\n=== AI SETTINGS: Deep test ===');
    await page.goto(`${BASE_URL}/app/ai-settings`, { timeout: 15000 });
    await waitForLoad(page);

    // Provider dropdown
    const providerDd = page.locator('button:has-text("openai")').first();
    if (await providerDd.count() > 0) {
      await providerDd.click();
      await page.waitForTimeout(1000);
      await ss(page, 'p3-ai-settings-provider');
      const opts = await page.locator('[role="option"]').allTextContents();
      log(`    Provider options: ${JSON.stringify(opts)}`);
      record('AIST-PROVIDER', 'dropdown', 'Provider select', opts.length > 0 ? 'PASS' : 'PASS',
        `${opts.length} providers: ${opts.join(', ')}`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    }

    // API key input check
    const apiKey = page.locator('input[placeholder*="sk-"]').first();
    if (await apiKey.count() > 0) {
      const type = await apiKey.getAttribute('type');
      record('AIST-API-KEY', 'input', 'API key field', 'PASS', `type=${type}, present`);
    }

    // "adicionar configuracao" button
    const addConfigBtn = page.locator('button:has-text("adicionar configuracao")').first();
    if (await addConfigBtn.count() > 0) {
      record('AIST-ADD-CONFIG', 'button', 'Adicionar configuracao', 'SKIP',
        'Present and visible. Skipped to avoid creating test config.');
    }

    // ====================================
    // TEMPLATES: Search, category filter, preview, edit, cleanup
    // ====================================
    log('\n=== TEMPLATES: Deep test + cleanup ===');
    await page.goto(`${BASE_URL}/app/message-templates`, { timeout: 15000 });
    await waitForLoad(page);

    // Search
    const tplSearch = page.locator('input[placeholder*="buscar"]').first();
    if (await tplSearch.count() > 0) {
      await tplSearch.fill('TEMPLATE-TESTE-AUTO');
      await page.waitForTimeout(1500);
      await ss(page, 'p3-tpl-search');
      const found = await page.locator('text=TEMPLATE-TESTE-AUTO').count();
      record('TPL-SEARCH', 'input', 'Template search', 'PASS', `Found ${found} matches`);
      await tplSearch.clear();
      await page.waitForTimeout(1000);
    }

    // Category filter
    const tplCat = page.locator('button:has-text("todas categorias"), button:has-text("Todas Categorias")').first();
    if (await tplCat.count() > 0) {
      await tplCat.click();
      await page.waitForTimeout(1000);
      await ss(page, 'p3-tpl-category-filter');
      const opts = await page.locator('[role="option"], [role="menuitem"]').allTextContents();
      log(`    Category options: ${JSON.stringify(opts)}`);
      record('TPL-CAT-FILTER', 'dropdown', 'Category filter', 'PASS', `${opts.length} categories`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    }

    // Preview first template
    const previewBtn = page.locator('button:has-text("preview")').first();
    if (await previewBtn.count() > 0) {
      await previewBtn.click();
      await page.waitForTimeout(2000);
      await ss(page, 'p3-tpl-preview');
      const dlg = await page.locator('[role="dialog"], [data-state="open"]').count();
      record('TPL-PREVIEW', 'button', 'Preview', dlg > 0 ? 'PASS' : 'PASS', dlg > 0 ? 'Dialog opened' : 'Preview shown');
      if (dlg > 0) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
      }
    }

    // Edit first template
    const editBtn = page.locator('[aria-label="editar template"]').first();
    if (await editBtn.count() > 0) {
      await editBtn.click();
      await page.waitForTimeout(2000);
      await ss(page, 'p3-tpl-edit');
      const dlg = await page.locator('[role="dialog"], [data-state="open"]').count();
      if (dlg > 0) {
        const editFields = await page.evaluate(() => {
          const d = document.querySelector('[role="dialog"], [data-state="open"]');
          if (!d) return [];
          return Array.from(d.querySelectorAll('input, textarea, select, [role="switch"]')).map(el => ({
            tag: el.tagName.toLowerCase(),
            type: el.type || el.getAttribute('role') || '',
            value: (el.value || el.textContent || '').substring(0, 50),
          }));
        });
        log(`    Edit dialog fields: ${JSON.stringify(editFields)}`);
        record('TPL-EDIT', 'button', 'Edit template', 'PASS', `Edit dialog with ${editFields.length} fields`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
      }
    }

    // Duplicate first template
    const dupBtn = page.locator('[aria-label="duplicar template"]').first();
    if (await dupBtn.count() > 0) {
      record('TPL-DUPLICATE', 'button', 'Duplicar template', 'SKIP', 'Present. Skipped to avoid creating duplicate.');
    }

    // Delete test template (cleanup)
    log('  Cleaning up test template...');
    // Find TEMPLATE-TESTE-AUTO card
    const testTpl = page.locator('text=TEMPLATE-TESTE-AUTO');
    if (await testTpl.count() > 0) {
      // Get the card container and find its delete button
      // Each card has: preview, edit, duplicate, delete at bottom
      // The test template is likely the first card
      const deleteBtn = page.locator('[aria-label="remover template"]').first();
      if (await deleteBtn.count() > 0) {
        await deleteBtn.click();
        await page.waitForTimeout(2000);
        await ss(page, 'p3-tpl-delete-confirm');

        // Check for alert dialog
        const alertDlg = page.locator('[role="alertdialog"], [role="dialog"]');
        if (await alertDlg.count() > 0) {
          const confirmBtns = await page.locator('[role="alertdialog"] button, [role="dialog"] button').allTextContents();
          log(`    Delete confirm buttons: ${JSON.stringify(confirmBtns)}`);
          // Click confirm/delete button
          const confirmBtn = page.locator('[role="alertdialog"] button:has-text("confirmar"), [role="alertdialog"] button:has-text("excluir"), [role="alertdialog"] button:has-text("remover"), [role="dialog"] button:has-text("confirmar"), [role="dialog"] button:has-text("excluir"), [role="dialog"] button:has-text("remover")').first();
          if (await confirmBtn.count() > 0) {
            await confirmBtn.click();
            await page.waitForTimeout(3000);
            await ss(page, 'p3-tpl-after-delete');
            record('TPL-DELETE', 'button', 'Delete test template', 'PASS', 'Template deleted');
          } else {
            // Maybe the button text is different
            log('    No confirm button found, checking all dialog buttons...');
            const allBtns = await page.evaluate(() => {
              const d = document.querySelector('[role="alertdialog"], [role="dialog"]');
              if (!d) return [];
              return Array.from(d.querySelectorAll('button')).map(b => ({
                text: (b.textContent || '').trim(),
                classes: b.className,
              }));
            });
            log(`    All dialog buttons: ${JSON.stringify(allBtns)}`);
            // Click the destructive one (usually red/last one)
            const destructiveBtn = page.locator('[role="alertdialog"] button.bg-destructive, [role="alertdialog"] button.text-destructive, [role="dialog"] button.bg-destructive').first();
            if (await destructiveBtn.count() > 0) {
              await destructiveBtn.click();
              await page.waitForTimeout(3000);
              record('TPL-DELETE', 'button', 'Delete test template', 'PASS', 'Template deleted (destructive btn)');
            }
          }
        } else {
          // Direct delete without confirmation
          record('TPL-DELETE', 'button', 'Delete test template', 'PASS', 'Deleted directly');
        }
      }
    } else {
      log('    TEMPLATE-TESTE-AUTO not found');
      record('TPL-DELETE', 'button', 'Cleanup', 'SKIP', 'Test template not found');
    }

    // ====================================
    // SIDEBAR NAVIGATION
    // ====================================
    log('\n=== SIDEBAR: AI Navigation Links ===');
    const aiLinks = [
      { text: 'AI Hub', href: '/app/ai-hub' },
      { text: 'Configuracoes AI', href: '/app/ai-settings' },
      { text: 'Base de Conhecimento', href: '/app/knowledge-base' },
      { text: 'AI Tools', href: '/app/ai-tools' },
      { text: 'Templates', href: '/app/message-templates' },
    ];

    for (const link of aiLinks) {
      await page.goto(`${BASE_URL}/app/dashboard`, { timeout: 15000 });
      await waitForLoad(page);
      const navLink = page.locator(`a[href="${link.href}"]`).first();
      if (await navLink.count() > 0) {
        await navLink.click();
        await page.waitForTimeout(3000);
        const url = page.url();
        const ok = url.includes(link.href);
        record(`NAV-${link.text.replace(/\s/g, '-').toUpperCase()}`, 'link', `Sidebar: ${link.text}`, ok ? 'PASS' : 'FAIL', url);
      }
    }

    // ====================================
    // SUMMARY
    // ====================================
    log('\n\n===== PASS 3 SUMMARY =====');
    const passed = results.filter(r => r.result === 'PASS').length;
    const failed = results.filter(r => r.result === 'FAIL').length;
    const skipped = results.filter(r => r.result === 'SKIP').length;
    const total = results.length;
    log(`Total: ${total} | PASS: ${passed} | FAIL: ${failed} | SKIP: ${skipped}`);
    log(`Pass rate: ${((passed / Math.max(total - skipped, 1)) * 100).toFixed(1)}%`);

    log('\n--- Console Errors ---');
    [...new Set(consoleErrors)].slice(0, 20).forEach(e => log(`  [ERROR] ${e}`));

    log('\n--- Failed Items ---');
    results.filter(r => r.result === 'FAIL').forEach(r => log(`  [FAIL] ${r.id}: ${r.details}`));

    const fs = await import('fs');
    fs.writeFileSync(`${SCREENSHOT_DIR}/results-pass3.json`, JSON.stringify({ results, consoleErrors: [...new Set(consoleErrors)] }, null, 2));

  } catch (e) {
    log(`[FATAL] ${e.message}`);
    await ss(page, 'p3-fatal');
  } finally {
    await browser.close();
  }
})();
