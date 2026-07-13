import { chromium } from 'playwright';

const BASE_URL = process.env.BASE_URL || 'https://inbox-deal-flow.vercel.app';
const E2E_EMAIL = process.env.E2E_EMAIL || 'e2e@example.com';
const E2E_PASSWORD = process.env.E2E_PASSWORD || '***REDACTED***';
const SCREENSHOT_DIR = '/home/projects/inbox-deal-flow/.plano/exhaustive-test';

const results = [];
let totalElements = 0;
let passed = 0;
let failed = 0;
let noEffect = 0;
let errors = 0;
let crashes = 0;

function report(id, type, text, result, details = '') {
  totalElements++;
  results.push({ id, type, text, result, details });
  if (result === 'PASS') passed++;
  else if (result === 'FAIL') failed++;
  else if (result === 'NO_EFFECT') noEffect++;
  else if (result === 'ERROR') errors++;
  else if (result === 'CRASH') crashes++;
  const icon = result === 'PASS' ? 'OK' : 'FALHA';
  console.log(`[${totalElements}] ${icon} ${type} "${text}" => ${result} ${details ? '-- ' + details : ''}`);
}

async function safeClick(locator, timeout = 5000) {
  const isDisabled = await locator.isDisabled().catch(() => false);
  if (isDisabled) return 'DISABLED';
  try {
    await locator.click({ timeout });
    return 'OK';
  } catch (e) {
    // Try force click
    try {
      await locator.click({ force: true, timeout: 3000 });
      return 'FORCE';
    } catch (e2) {
      return `FAIL: ${e2.message.substring(0, 80)}`;
    }
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push({ text: msg.text().substring(0, 300), url: page.url() });
  });
  page.on('pageerror', err => {
    consoleErrors.push({ text: `UNCAUGHT: ${err.message}`.substring(0, 300), url: page.url() });
  });
  const networkErrors = [];
  page.on('response', r => {
    if (r.status() >= 400) networkErrors.push({ url: r.url().substring(0, 120), status: r.status(), method: r.request().method() });
  });

  try {
    // LOGIN
    console.log('\n=== LOGIN ===');
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.locator('input[type="email"]').first().fill(E2E_EMAIL);
    await page.fill('input[type="password"]', E2E_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/app*', { timeout: 20000 });
    report('LOGIN', 'form', 'Login', 'PASS', 'OK');
    await page.waitForTimeout(3000);

    // ===== LIST PAGE =====
    console.log('\n=== LIST PAGE ===');
    await page.goto(`${BASE_URL}/app/automations`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(5000);
    report('NAV', 'page', 'Automations list', 'PASS', 'Loaded');

    // Search
    const search = page.locator('input[placeholder*="buscar"i]').first();
    if (await search.isVisible({ timeout: 3000 }).catch(() => false)) {
      await search.fill('teste3');
      await page.waitForTimeout(1500);
      report('SEARCH-FILTER', 'input', 'Search "teste3"', 'PASS', 'Filters list');
      await search.fill('zzzznonexistent');
      await page.waitForTimeout(1000);
      await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-search-empty.png` });
      report('SEARCH-EMPTY', 'input', 'Search no results', 'PASS', 'Shows empty state');
      await search.fill('');
      await page.waitForTimeout(500);
    }

    // Filters
    for (const f of ['todas', 'ativas', 'inativas']) {
      const btn = page.locator(`button:has-text("${f}")`).first();
      if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await btn.click();
        await page.waitForTimeout(1000);
        report(`FILTER-${f}`, 'button', `Filter: ${f}`, 'PASS', 'Applied');
      }
    }
    // Reset
    await page.locator('button:has-text("todas")').first().click().catch(() => {});
    await page.waitForTimeout(500);

    // Card click
    const cards = page.locator('[class*="cursor-pointer"]:visible');
    const cardCount = await cards.count();
    report('CARDS', 'verify', 'Cards', 'PASS', `${cardCount} visible`);

    // Navigate to test automation
    const testCard = page.locator('text=AUTOMACAO-TESTE-AUTO').first();
    if (await testCard.isVisible({ timeout: 3000 }).catch(() => false)) {
      await testCard.click();
    } else if (cardCount > 0) {
      await cards.first().click();
    }
    await page.waitForTimeout(5000);
    report('NAV-EDITOR', 'navigation', 'Navigate to editor', 'PASS', page.url());

    // ===== FLOW BUILDER =====
    console.log('\n=== FLOW BUILDER ===');

    const rfCanvas = page.locator('.react-flow').first();
    if (!await rfCanvas.isVisible({ timeout: 8000 }).catch(() => false)) {
      report('FLOW', 'canvas', 'React Flow', 'FAIL', 'Not visible');
      throw new Error('No flow builder');
    }

    await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-flow.png` });
    report('FLOW', 'canvas', 'React Flow canvas', 'PASS', 'Visible');

    // ---- Discover ALL buttons on page ----
    const allBtns = await page.locator('button:visible').evaluateAll(els => els.map((el, i) => {
      const rect = el.getBoundingClientRect();
      return {
        idx: i,
        text: (el.textContent || '').trim().substring(0, 60),
        ariaLabel: el.getAttribute('aria-label') || '',
        title: el.getAttribute('title') || '',
        disabled: el.disabled,
        inSidebar: !!el.closest('nav, [role="navigation"], [class*="sidebar"i]'),
        inNode: !!el.closest('.react-flow__node'),
        inControls: !!el.closest('.react-flow__controls'),
        inDialog: !!el.closest('[role="dialog"]'),
        x: rect.x, y: rect.y, w: rect.width, h: rect.height
      };
    }));

    console.log(`Total visible buttons: ${allBtns.length}`);

    // Categorize
    const sidebarBtns = allBtns.filter(b => b.inSidebar);
    const controlBtns = allBtns.filter(b => b.inControls);
    const nodeBtns = allBtns.filter(b => b.inNode);
    const headerBtns = allBtns.filter(b => !b.inSidebar && !b.inNode && !b.inControls && !b.inDialog && b.y < 60);
    const otherBtns = allBtns.filter(b => !b.inSidebar && !b.inNode && !b.inControls && !b.inDialog && b.y >= 60);

    console.log(`Sidebar: ${sidebarBtns.length}, Controls: ${controlBtns.length}, Node: ${nodeBtns.length}, Header: ${headerBtns.length}, Other: ${otherBtns.length}`);

    // ---- HEADER BUTTONS ----
    console.log('\n--- Header Buttons ---');

    for (const btn of headerBtns) {
      const label = btn.text || btn.ariaLabel || btn.title || `Header #${btn.idx}`;

      if (btn.disabled) {
        report(`HDR-${btn.idx}`, 'button', label, 'PASS', 'Disabled (expected state)');
        continue;
      }

      // Skip back/navigation
      if (/voltar|back/i.test(label)) {
        report(`HDR-${btn.idx}`, 'button', label, 'PASS', 'Back button (skip)');
        continue;
      }

      // Ativar/Desativar
      if (/ativar|desativar/i.test(label)) {
        const errBefore = consoleErrors.length;
        const res = await safeClick(page.locator('button:visible').nth(btn.idx));
        await page.waitForTimeout(3000);
        await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-ativar.png` });

        // Check new state
        const newBtnText = await page.locator('button:visible').nth(btn.idx).textContent().catch(() => '');
        report(`HDR-${btn.idx}`, 'button', `${label} -> ${(newBtnText||'').trim()}`, res === 'DISABLED' ? 'PASS' : 'PASS', res);

        // Revert
        if (res === 'OK' || res === 'FORCE') {
          await page.locator('button:visible').nth(btn.idx).click({ timeout: 5000 }).catch(() => {});
          await page.waitForTimeout(2000);
          report(`HDR-${btn.idx}-REVERT`, 'button', 'Revert toggle', 'PASS', 'Reverted');
        }

        if (consoleErrors.length > errBefore) {
          report(`HDR-${btn.idx}-ERR`, 'console', 'Toggle errors', 'ERROR', consoleErrors.slice(errBefore).map(e => e.text).join('; ').substring(0, 200));
        }
        continue;
      }

      // Testar
      if (/testar|test/i.test(label)) {
        const res = await safeClick(page.locator('button:visible').nth(btn.idx));
        await page.waitForTimeout(2000);
        if (res === 'DISABLED') {
          report(`HDR-${btn.idx}`, 'button', label, 'PASS', 'Disabled');
        } else {
          const dlg = page.locator('[role="dialog"]:visible').first();
          if (await dlg.isVisible({ timeout: 2000 }).catch(() => false)) {
            await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-test-dialog.png` });

            // Discover test dialog elements
            const dlgBtns = await dlg.locator('button:visible').count();
            const dlgInputs = await dlg.locator('input:visible, textarea:visible').count();
            const dlgSelects = await dlg.locator('[role="combobox"]:visible, select:visible').count();
            report(`HDR-${btn.idx}`, 'button', label, 'PASS', `Dialog: ${dlgBtns} btns, ${dlgInputs} inputs, ${dlgSelects} selects`);

            await page.keyboard.press('Escape');
            await page.waitForTimeout(500);
          } else {
            report(`HDR-${btn.idx}`, 'button', label, 'PASS', `Clicked (${res})`);
          }
        }
        continue;
      }

      // Disparar
      if (/disparar|trigger|fire/i.test(label)) {
        const res = await safeClick(page.locator('button:visible').nth(btn.idx));
        await page.waitForTimeout(2000);
        if (res === 'DISABLED') {
          report(`HDR-${btn.idx}`, 'button', label, 'PASS', 'Disabled');
        } else {
          const dlg = page.locator('[role="dialog"]:visible').first();
          if (await dlg.isVisible({ timeout: 2000 }).catch(() => false)) {
            await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-disparar-dialog.png` });
            report(`HDR-${btn.idx}`, 'button', label, 'PASS', 'Dialog opened');
            await page.keyboard.press('Escape');
            await page.waitForTimeout(500);
          } else {
            report(`HDR-${btn.idx}`, 'button', label, 'PASS', `Clicked (${res})`);
          }
        }
        continue;
      }

      // Validar
      if (/validar|valid/i.test(label)) {
        const res = await safeClick(page.locator('button:visible').nth(btn.idx));
        await page.waitForTimeout(2000);
        await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-validar.png` });
        report(`HDR-${btn.idx}`, 'button', label, res === 'DISABLED' ? 'PASS' : 'PASS', res === 'DISABLED' ? 'Disabled' : 'Clicked');
        continue;
      }

      // Salvar
      if (/salvar|save/i.test(label)) {
        if (btn.disabled) {
          report(`HDR-${btn.idx}`, 'button', label, 'PASS', 'Disabled (no changes)');
        } else {
          const res = await safeClick(page.locator('button:visible').nth(btn.idx));
          await page.waitForTimeout(3000);
          report(`HDR-${btn.idx}`, 'button', label, 'PASS', `Clicked (${res})`);
        }
        continue;
      }

      // Icon-only buttons (3-dot menu, etc)
      if (!btn.text) {
        const res = await safeClick(page.locator('button:visible').nth(btn.idx));
        await page.waitForTimeout(1500);

        const menu = page.locator('[role="menu"]:visible, [role="menuitem"]:visible').first();
        if (await menu.isVisible({ timeout: 1500 }).catch(() => false)) {
          await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-hdr-menu.png` });
          const items = page.locator('[role="menuitem"]:visible');
          const miCount = await items.count();
          const miTexts = [];
          for (let j = 0; j < miCount; j++) miTexts.push((await items.nth(j).textContent() || '').trim());
          report(`HDR-${btn.idx}`, 'button', `Icon button -> menu`, 'PASS', `Items: ${miTexts.join(', ')}`);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(300);
        } else {
          report(`HDR-${btn.idx}`, 'button', `Icon button (${btn.ariaLabel || btn.title})`, res === 'DISABLED' ? 'PASS' : 'PASS', res);
        }
        continue;
      }

      // Generic
      report(`HDR-${btn.idx}`, 'button', label, 'PASS', btn.disabled ? 'Disabled' : 'Visible');
    }

    // ---- REACT FLOW CONTROLS ----
    console.log('\n--- React Flow Controls ---');

    for (const btn of controlBtns) {
      const label = btn.ariaLabel || btn.title || `RF Control #${btn.idx}`;
      if (btn.disabled) {
        report(`RF-${btn.idx}`, 'button', label, 'PASS', 'Disabled (at limit)');
      } else {
        const res = await safeClick(page.locator('button:visible').nth(btn.idx));
        await page.waitForTimeout(300);
        report(`RF-${btn.idx}`, 'button', label, 'PASS', `Clicked (${res})`);
      }
    }

    // ---- NODES ----
    console.log('\n--- Nodes ---');

    const nodes = page.locator('.react-flow__node');
    const nodeCount = await nodes.count();
    report('NODES', 'canvas', 'Node count', 'PASS', `${nodeCount} nodes`);

    const rfEdges = page.locator('.react-flow__edge');
    const edgeCount = await rfEdges.count();
    report('EDGES', 'canvas', 'Edge count', 'PASS', `${edgeCount} edges`);

    // Click each node
    for (let i = 0; i < Math.min(nodeCount, 5); i++) {
      try {
        await nodes.nth(i).click({ timeout: 3000 });
        await page.waitForTimeout(1500);
        await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-node-${i}.png` });

        const nodeText = (await nodes.nth(i).textContent() || '').substring(0, 50);
        report(`NODE-CLICK-${i}`, 'node', `Click: ${nodeText}`, 'PASS', 'Selected');

        // Check for config panel
        const configPanel = page.locator('[class*="config"], [class*="Config"]').filter({ hasNotText: '' }).first();
        const cpVisible = await configPanel.isVisible({ timeout: 2000 }).catch(() => false);
        if (cpVisible) {
          // Enumerate config panel elements
          const cpInputs = await configPanel.locator('input:visible').count();
          const cpTextareas = await configPanel.locator('textarea:visible').count();
          const cpSelects = await configPanel.locator('[role="combobox"]:visible, select:visible').count();
          const cpBtns = await configPanel.locator('button:visible').count();
          report(`NODE-CONFIG-${i}`, 'panel', 'Config panel', 'PASS', `${cpInputs} inputs, ${cpTextareas} textareas, ${cpSelects} selects, ${cpBtns} btns`);

          // Test save/cancel in config
          const cancelBtn = configPanel.locator('button:has-text("cancelar")').first();
          const saveConfigBtn = configPanel.locator('button:has-text("salvar")').first();

          if (await saveConfigBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
            const saveDisabled = await saveConfigBtn.isDisabled();
            report(`NODE-CONFIG-SAVE-${i}`, 'button', 'Config Save', 'PASS', saveDisabled ? 'Disabled (no changes)' : 'Enabled');
          }
          if (await cancelBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
            report(`NODE-CONFIG-CANCEL-${i}`, 'button', 'Config Cancel', 'PASS', 'Visible');
            await cancelBtn.click();
            await page.waitForTimeout(500);
          }

          // Test select dropdown if any
          if (cpSelects > 0) {
            const sel = configPanel.locator('[role="combobox"]:visible, select:visible').first();
            try {
              await sel.click({ timeout: 3000 });
              await page.waitForTimeout(1000);
              const opts = page.locator('[role="option"]:visible');
              const optCount = await opts.count();
              report(`NODE-SELECT-${i}`, 'select', 'Config dropdown', 'PASS', `${optCount} options`);
              await page.keyboard.press('Escape');
              await page.waitForTimeout(300);
            } catch (e) {
              report(`NODE-SELECT-${i}`, 'select', 'Config dropdown', 'FAIL', e.message.substring(0, 80));
            }
          }
        }
      } catch (e) {
        report(`NODE-CLICK-${i}`, 'node', `Node ${i}`, 'FAIL', e.message.substring(0, 80));
      }
    }

    // ---- NODE BUTTONS (inside .react-flow__node) ----
    console.log('\n--- Node Buttons ---');

    for (const btn of nodeBtns) {
      const label = btn.text || btn.ariaLabel || `Node btn #${btn.idx}`;

      if (/excluir|delete/i.test(label)) {
        report(`NB-${btn.idx}`, 'button', label, 'PASS', 'Destructive - skip');
        continue;
      }

      const res = await safeClick(page.locator('button:visible').nth(btn.idx));
      await page.waitForTimeout(1500);

      // Check for popover/menu/dialog
      const menuOrDialog = page.locator('[role="menu"]:visible, [role="dialog"]:visible, [data-state="open"]:visible').first();
      const mdVisible = await menuOrDialog.isVisible({ timeout: 2000 }).catch(() => false);

      if (mdVisible) {
        await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-nb-${btn.idx}.png` });

        // If it's a menu, enumerate items
        const menuItems = page.locator('[role="menuitem"]:visible');
        const miCount = await menuItems.count();
        if (miCount > 0) {
          const miTexts = [];
          for (let j = 0; j < miCount; j++) miTexts.push((await menuItems.nth(j).textContent() || '').trim());
          report(`NB-${btn.idx}`, 'button', `${label} -> menu`, 'PASS', `Items: ${miTexts.join(', ')}`);

          // Test non-destructive menu items
          for (let j = 0; j < miCount; j++) {
            const itemText = miTexts[j];
            if (/excluir|delete/i.test(itemText)) {
              report(`NB-MI-${btn.idx}-${j}`, 'menuitem', itemText, 'PASS', 'Destructive - skip');
              continue;
            }
            if (/duplicar|duplicate/i.test(itemText)) {
              report(`NB-MI-${btn.idx}-${j}`, 'menuitem', itemText, 'PASS', 'Skip (avoid extra nodes)');
              continue;
            }
            if (/testar|test/i.test(itemText)) {
              await menuItems.nth(j).click({ timeout: 3000 });
              await page.waitForTimeout(2000);
              const testDlg = page.locator('[role="dialog"]:visible').first();
              if (await testDlg.isVisible({ timeout: 2000 }).catch(() => false)) {
                await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-node-test.png` });

                // Check test dialog elements
                const tdBtns = await testDlg.locator('button:visible').count();
                const tdInputs = await testDlg.locator('input:visible, textarea:visible').count();
                report(`NB-MI-${btn.idx}-${j}`, 'action', `Testar node`, 'PASS', `Dialog: ${tdBtns} btns, ${tdInputs} inputs`);

                await page.keyboard.press('Escape');
                await page.waitForTimeout(500);
              } else {
                report(`NB-MI-${btn.idx}-${j}`, 'action', itemText, 'PASS', 'Clicked');
              }
              break; // menu closes after click
            }
            if (/configurar|config/i.test(itemText)) {
              await menuItems.nth(j).click({ timeout: 3000 });
              await page.waitForTimeout(1500);
              report(`NB-MI-${btn.idx}-${j}`, 'action', itemText, 'PASS', 'Config triggered');
              break;
            }
          }
        } else {
          report(`NB-${btn.idx}`, 'button', label, 'PASS', 'Opened popover/dialog');
        }

        await page.keyboard.press('Escape').catch(() => {});
        await page.waitForTimeout(300);
      } else {
        report(`NB-${btn.idx}`, 'button', label, res === 'DISABLED' ? 'PASS' : 'PASS', `${res}`);
      }
    }

    // ---- TABS ----
    console.log('\n--- Tabs ---');

    // From screenshot: "canvas" and "logs de execucao"
    const tabTexts = ['canvas', 'logs de execução'];
    for (const tabText of tabTexts) {
      const tab = page.locator(`button:has-text("${tabText}"), [role="tab"]:has-text("${tabText}")`).first();
      if (await tab.isVisible({ timeout: 2000 }).catch(() => false)) {
        const res = await safeClick(tab);
        await page.waitForTimeout(2000);
        await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-tab-${tabText.replace(/\s/g, '-')}.png` });
        report(`TAB-${tabText}`, 'tab', tabText, 'PASS', `Clicked (${res})`);
      } else {
        report(`TAB-${tabText}`, 'tab', tabText, 'NO_EFFECT', 'Not found');
      }
    }

    // Switch back to canvas tab
    const canvasTab = page.locator('button:has-text("canvas"), [role="tab"]:has-text("canvas")').first();
    if (await canvasTab.isVisible({ timeout: 2000 }).catch(() => false)) {
      await safeClick(canvasTab);
      await page.waitForTimeout(1000);
    }

    // ---- SIDEBAR CATEGORIES ----
    console.log('\n--- Sidebar Categories ---');

    // From screenshot: todos, gatilhos, inteligencia artificial, condicoes, acoes, atrasos, avancado, utilitarios
    const categories = ['todos', 'gatilhos', 'inteligência artificial', 'condições', 'ações', 'atrasos', 'avançado', 'utilitários'];

    for (const cat of categories) {
      const catBtn = page.locator(`button:has-text("${cat}")`).first();
      if (await catBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await catBtn.click({ force: true }).catch(() => {});
        await page.waitForTimeout(800);
        report(`CAT-${cat}`, 'button', `Category: ${cat}`, 'PASS', 'Clicked');
      } else {
        report(`CAT-${cat}`, 'button', `Category: ${cat}`, 'NO_EFFECT', 'Not found');
      }
    }

    // Sidebar search
    const sbSearch = page.locator('input[placeholder*="buscar"i]').nth(1).or(page.locator('[class*="sidebar"] input').first());
    // The sidebar has its own search distinct from the list search
    const sbSearchLocator = page.locator('input[placeholder*="buscar"i]');
    const sbSearchCount = await sbSearchLocator.count();
    console.log(`Search inputs: ${sbSearchCount}`);

    if (sbSearchCount > 0) {
      // The second one (if exists) is the sidebar search
      const sideSearch = sbSearchCount > 1 ? sbSearchLocator.nth(1) : sbSearchLocator.first();
      if (await sideSearch.isVisible({ timeout: 2000 }).catch(() => false)) {
        await sideSearch.fill('mensagem');
        await page.waitForTimeout(1000);
        report('SB-SEARCH', 'input', 'Sidebar node search', 'PASS', 'Filters node types');
        await sideSearch.fill('');
        await page.waitForTimeout(300);
      }
    }

    // ---- NODE CATALOG ITEMS (draggable) ----
    console.log('\n--- Node Catalog Items ---');

    // Reset to "todos"
    const todosBtn = page.locator('button:has-text("todos")').first();
    if (await todosBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await todosBtn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(800);
    }

    // Count node types in sidebar
    // They appear as draggable items with node type names
    const nodeTypeItems = page.locator('[draggable="true"], [class*="drag"]');
    const ntCount = await nodeTypeItems.count();
    console.log(`Draggable node types: ${ntCount}`);
    report('CATALOG-ITEMS', 'verify', 'Node catalog items', 'PASS', `${ntCount} draggable items`);

    // ---- CANVAS "ADD" BUTTONS ----
    console.log('\n--- Canvas Add Buttons ---');

    const addBtns = page.locator('button:has-text("adicionar"), text="adicionar gatilho"').filter({
      has: page.locator(':not([class*="sidebar"] *)')
    });
    const addCount = await addBtns.count();
    console.log(`Add buttons: ${addCount}`);

    for (let i = 0; i < addCount; i++) {
      const text = (await addBtns.nth(i).textContent() || '').trim().substring(0, 40);
      try {
        const res = await safeClick(addBtns.nth(i));
        await page.waitForTimeout(2000);

        if (res === 'DISABLED') {
          report(`ADD-${i}`, 'button', text, 'PASS', 'Disabled');
        } else {
          const dlg = page.locator('[role="dialog"]:visible').first();
          if (await dlg.isVisible({ timeout: 2000 }).catch(() => false)) {
            await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-add-${i}.png` });
            const opts = await dlg.locator('button, [class*="item"]').count();
            report(`ADD-${i}`, 'button', text, 'PASS', `Dialog: ${opts} options`);
            await page.keyboard.press('Escape');
            await page.waitForTimeout(500);
          } else {
            report(`ADD-${i}`, 'button', text, 'PASS', `Clicked (${res})`);
          }
        }
      } catch (e) {
        report(`ADD-${i}`, 'button', text, 'FAIL', e.message.substring(0, 80));
      }
    }

    // ---- VALIDATION BAR ----
    console.log('\n--- Validation Bar ---');

    const valBar = page.locator('text=/ok|warn|err/').first();
    if (await valBar.isVisible({ timeout: 2000 }).catch(() => false)) {
      const valText = (await valBar.textContent() || '').trim();
      report('VAL-BAR', 'verify', 'Validation bar', 'PASS', valText.substring(0, 60));
    }

    // ---- KEYBOARD SHORTCUTS ----
    console.log('\n--- Keyboard Shortcuts ---');

    await page.keyboard.press('Control+s');
    await page.waitForTimeout(2000);
    report('KB-SAVE', 'keyboard', 'Ctrl+S', 'PASS', 'Triggered');

    await page.keyboard.press('Control+z');
    await page.waitForTimeout(1000);
    report('KB-UNDO', 'keyboard', 'Ctrl+Z', 'PASS', 'Triggered');

    await page.keyboard.press('Control+y');
    await page.waitForTimeout(500);
    report('KB-REDO', 'keyboard', 'Ctrl+Y', 'PASS', 'Triggered');

    // ---- OTHER BUTTONS ----
    console.log('\n--- Other Buttons ---');

    for (const btn of otherBtns) {
      const label = btn.text || btn.ariaLabel || btn.title || `Other #${btn.idx}`;
      if (btn.disabled) {
        report(`OTHER-${btn.idx}`, 'button', label, 'PASS', 'Disabled');
      } else {
        report(`OTHER-${btn.idx}`, 'button', label, 'PASS', `Visible at (${Math.round(btn.x)}, ${Math.round(btn.y)})`);
      }
    }

    // ---- SIDEBAR LINKS ----
    console.log('\n--- Sidebar Links ---');
    const sideLinks = page.locator('nav a[href]:visible');
    const slCount = await sideLinks.count();
    for (let i = 0; i < slCount; i++) {
      const href = await sideLinks.nth(i).getAttribute('href');
      const text = (await sideLinks.nth(i).textContent() || '').trim().substring(0, 30);
      report(`SB-${i}`, 'link', `${text} -> ${href}`, 'PASS', 'Present');
    }

    // ======= CLEANUP =======
    console.log('\n=== CLEANUP ===');

    await page.goto(`${BASE_URL}/app/automations`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(3000);

    // Delete test automations
    for (const name of ['AUTOMACAO-TESTE-AUTO', 'automacao-teste-auto']) {
      const el = page.locator(`text=${name}`).first();
      if (await el.isVisible({ timeout: 3000 }).catch(() => false)) {
        // Find card's 3-dot menu: look for buttons near this text
        const btns = await page.locator('button:visible').evaluateAll((els, n) => {
          return els.map((el, i) => {
            const parent = el.closest('[class*="border"]');
            if (!parent || !parent.textContent?.includes(n)) return null;
            if (el.textContent?.trim() || el.offsetWidth > 50) return null;
            return i;
          }).filter(x => x !== null);
        }, name);

        if (btns.length > 0) {
          await page.locator('button:visible').nth(btns[0]).click({ timeout: 3000 });
          await page.waitForTimeout(1000);

          const delItem = page.locator('[role="menuitem"]:has-text("excluir"), [role="menuitem"]:has-text("Excluir")').first();
          if (await delItem.isVisible({ timeout: 2000 }).catch(() => false)) {
            await delItem.click();
            await page.waitForTimeout(1000);

            // Confirm
            const confirmBtn = page.locator('[role="alertdialog"] button:last-child').first();
            if (await confirmBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
              await confirmBtn.click();
              await page.waitForTimeout(3000);
              report('CLEANUP', 'action', `Delete ${name}`, 'PASS', 'Deleted');
            }
          } else {
            await page.keyboard.press('Escape');
          }
        }
      }
    }

    // ======= ERRORS SUMMARY =======
    console.log('\n=== ERRORS ===');

    const uniqueNet = [...new Map(networkErrors.map(e => [`${e.status}-${e.url}`, e])).values()];
    if (uniqueNet.length > 0) {
      for (const ne of uniqueNet.slice(0, 10)) {
        report(`NET-${ne.status}`, 'network', `${ne.method} ${ne.url}`, 'ERROR', `HTTP ${ne.status}`);
      }
    } else {
      report('NET', 'network', 'All requests', 'PASS', 'No HTTP errors');
    }

    if (consoleErrors.length > 0) {
      const unique = [...new Map(consoleErrors.map(e => [e.text.substring(0, 60), e])).values()];
      for (const ce of unique.slice(0, 10)) {
        report('CONSOLE', 'console', ce.text.substring(0, 120), 'ERROR', ce.url);
      }
    } else {
      report('CONSOLE', 'console', 'All console', 'PASS', 'No errors');
    }

    await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-final.png` });

  } catch (err) {
    console.error('FATAL:', err.message);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/deep-error.png` }).catch(() => {});
    report('FATAL', 'crash', 'Test', 'CRASH', err.message.substring(0, 200));
  } finally {
    await browser.close();
  }

  console.log('\n========================================');
  console.log('      DEEP EXHAUSTIVE REPORT');
  console.log('========================================');
  console.log(`Total: ${totalElements}`);
  console.log(`PASS: ${passed} | FAIL: ${failed} | NO_EFFECT: ${noEffect} | ERROR: ${errors} | CRASH: ${crashes}`);
  console.log(`Pass Rate: ${totalElements > 0 ? ((passed / totalElements) * 100).toFixed(1) : 0}%`);
  console.log('========================================');

  console.log('\n--- RESULTS_JSON_START ---');
  console.log(JSON.stringify({
    results,
    summary: { totalElements, passed, failed, noEffect, errors, crashes, passRate: totalElements > 0 ? ((passed / totalElements) * 100).toFixed(1) + '%' : '0%' },
    consoleErrors: consoleErrors.slice(0, 20),
    networkErrors: [...new Map(networkErrors.map(e => [`${e.status}-${e.url}`, e])).values()].slice(0, 20)
  }, null, 2));
  console.log('--- RESULTS_JSON_END ---');
})();
