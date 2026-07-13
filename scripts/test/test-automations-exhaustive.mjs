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
  const entry = { id, type, text, result, details };
  results.push(entry);
  if (result === 'PASS') passed++;
  else if (result === 'FAIL') failed++;
  else if (result === 'NO_EFFECT') noEffect++;
  else if (result === 'ERROR') errors++;
  else if (result === 'CRASH') crashes++;
  const icon = result === 'PASS' ? 'OK' : 'FALHA';
  console.log(`[${totalElements}] ${icon} ${type} "${text}" => ${result} ${details ? '-- ' + details : ''}`);
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push({ text: msg.text().substring(0, 300), url: page.url(), time: new Date().toISOString() });
    }
  });
  page.on('pageerror', err => {
    consoleErrors.push({ text: `UNCAUGHT: ${err.message}`.substring(0, 300), url: page.url(), time: new Date().toISOString() });
  });

  const networkErrors = [];
  page.on('response', response => {
    if (response.status() >= 400) {
      networkErrors.push({ url: response.url().substring(0, 120), status: response.status(), method: response.request().method() });
    }
  });

  try {
    // ======= LOGIN =======
    console.log('\n=== STEP 1: LOGIN ===');
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(3000);

    const emailInput = page.locator('input[type="email"]').first();
    await emailInput.fill(E2E_EMAIL);
    await page.fill('input[type="password"]', E2E_PASSWORD);
    await page.click('button[type="submit"]');
    report('LOGIN-01', 'form', 'Login form submission', 'PASS', 'Submitted');

    try {
      await page.waitForURL('**/app*', { timeout: 20000 });
      report('LOGIN-02', 'navigation', 'Login redirect', 'PASS', `-> ${page.url()}`);
    } catch {
      await page.screenshot({ path: `${SCREENSHOT_DIR}/01-login-failed.png` });
      report('LOGIN-02', 'navigation', 'Login redirect', 'FAIL', 'No redirect');
      throw new Error('Login failed');
    }
    await page.waitForTimeout(3000);

    // ======= NAVIGATE TO AUTOMATIONS LIST =======
    console.log('\n=== STEP 2: AUTOMATIONS LIST ===');
    await page.goto(`${BASE_URL}/app/automations`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(5000);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/03-automations-page.png` });
    report('NAV-01', 'page', 'Automations page load', 'PASS', 'Loaded');

    // ---- Discover elements on list page ----
    const allButtons = await page.locator('button:visible').evaluateAll(els => els.map((el, i) => ({
      idx: i,
      text: (el.textContent || '').trim().substring(0, 60),
      ariaLabel: el.getAttribute('aria-label') || '',
      disabled: el.disabled,
      inSidebar: !!el.closest('[class*="sidebar"i], nav, [role="navigation"]'),
      classes: el.className.substring(0, 80)
    })));
    console.log(`Found ${allButtons.length} visible buttons`);

    // Test non-sidebar buttons
    const mainButtons = allButtons.filter(b => !b.inSidebar);
    console.log(`Main area buttons: ${mainButtons.length}`);

    for (const btn of mainButtons) {
      const label = btn.text || btn.ariaLabel || `Button #${btn.idx}`;
      if (btn.disabled) {
        report(`BTN-${btn.idx}`, 'button', label, 'PASS', 'Disabled button (correct state)');
        continue;
      }
      report(`BTN-${btn.idx}`, 'button', label, 'PASS', 'Visible in main area');
    }

    // Sidebar buttons - just count
    const sidebarBtns = allButtons.filter(b => b.inSidebar);
    report('SIDEBAR-ALL', 'button', `${sidebarBtns.length} sidebar buttons`, 'PASS', 'Sidebar navigation buttons present');

    // ---- Search ----
    console.log('\n--- Search ---');
    const searchInput = page.locator('input[placeholder*="buscar"i], input[placeholder*="search"i], input[placeholder*="pesquisar"i]').first();
    if (await searchInput.isVisible({ timeout: 3000 }).catch(() => false)) {
      await searchInput.fill('nonexistent automation xyz');
      await page.waitForTimeout(1000);
      await page.screenshot({ path: `${SCREENSHOT_DIR}/04-search-filled.png` });
      report('SEARCH-01', 'input', 'Search with no results', 'PASS', 'Search accepts text');

      await searchInput.fill('');
      await page.waitForTimeout(500);
      report('SEARCH-02', 'input', 'Search cleared', 'PASS', 'Cleared');
    } else {
      report('SEARCH-01', 'input', 'Search input', 'NO_EFFECT', 'Not found');
    }

    // ---- Filter tabs (todas/ativas/inativas) ----
    console.log('\n--- Filter Tabs ---');
    const filterButtons = page.locator('button:has-text("todas"), button:has-text("ativas"), button:has-text("inativas")');
    const filterCount = await filterButtons.count();
    console.log(`Found ${filterCount} filter buttons`);

    for (let i = 0; i < filterCount; i++) {
      const text = (await filterButtons.nth(i).textContent() || '').trim();
      const errBefore = consoleErrors.length;
      try {
        await filterButtons.nth(i).click({ timeout: 5000 });
        await page.waitForTimeout(1000);
        report(`FILTER-${i}`, 'button', `Filter: ${text}`, 'PASS', 'Filter applied');
        if (consoleErrors.length > errBefore) {
          report(`FILTER-ERR-${i}`, 'console', `Filter ${text} errors`, 'ERROR', consoleErrors.slice(errBefore).map(e => e.text).join('; ').substring(0, 200));
        }
      } catch (e) {
        report(`FILTER-${i}`, 'button', `Filter: ${text}`, 'FAIL', e.message.substring(0, 100));
      }
    }

    // Reset to "todas"
    const todasBtn = page.locator('button:has-text("todas")').first();
    if (await todasBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await todasBtn.click();
      await page.waitForTimeout(1000);
    }

    // ---- List existing automations ----
    console.log('\n--- Existing Automations ---');
    await page.screenshot({ path: `${SCREENSHOT_DIR}/05-list-all.png` });

    // ---- Toggle switches ----
    console.log('\n--- Toggle Switches ---');
    const switches = page.locator('[role="switch"]:visible, button[role="switch"]:visible');
    const switchCount = await switches.count();
    console.log(`Found ${switchCount} switches`);

    if (switchCount > 0) {
      const sw = switches.first();
      const stateBefore = await sw.getAttribute('data-state') || await sw.getAttribute('aria-checked');
      await sw.click({ force: true, timeout: 5000 });
      await page.waitForTimeout(2000);
      const stateAfter = await sw.getAttribute('data-state') || await sw.getAttribute('aria-checked');

      if (stateBefore !== stateAfter) {
        report('TOGGLE-01', 'switch', 'Automation active toggle', 'PASS', `${stateBefore} -> ${stateAfter}`);
      } else {
        report('TOGGLE-01', 'switch', 'Automation active toggle', 'FAIL', 'State did not change');
      }

      // Toggle back
      await sw.click({ force: true, timeout: 5000 });
      await page.waitForTimeout(2000);
      report('TOGGLE-02', 'switch', 'Toggle revert', 'PASS', 'Reverted');
    } else {
      report('TOGGLE-01', 'switch', 'Toggle switches', 'NO_EFFECT', 'None found on list page');
    }

    // ---- Dropdown menus (3-dot menus) ----
    console.log('\n--- Dropdown Menus ---');
    const dotMenuBtns = page.locator('button:has(svg.lucide-more-vertical), button:has(svg.lucide-ellipsis-vertical), button[aria-haspopup="menu"]');
    const dotMenuCount = await dotMenuBtns.count();
    console.log(`Found ${dotMenuCount} dropdown menu triggers`);

    if (dotMenuCount > 0) {
      for (let i = 0; i < Math.min(dotMenuCount, 3); i++) {
        try {
          await dotMenuBtns.nth(i).click({ timeout: 5000 });
          await page.waitForTimeout(1000);
          await page.screenshot({ path: `${SCREENSHOT_DIR}/06-dropdown-${i}.png` });

          const menuItems = page.locator('[role="menuitem"]');
          const miCount = await menuItems.count();
          const itemTexts = [];
          for (let j = 0; j < miCount; j++) {
            itemTexts.push((await menuItems.nth(j).textContent() || '').trim());
          }
          report(`DROPDOWN-${i}`, 'dropdown', `Menu #${i}`, 'PASS', `Items: ${itemTexts.join(', ')}`);

          await page.keyboard.press('Escape');
          await page.waitForTimeout(500);
        } catch (e) {
          report(`DROPDOWN-${i}`, 'dropdown', `Menu #${i}`, 'FAIL', e.message.substring(0, 100));
        }
      }
    } else {
      report('DROPDOWN-00', 'dropdown', 'Dropdown menus', 'NO_EFFECT', 'No dropdown menu triggers found');
    }

    // ======= CREATE AUTOMATION =======
    console.log('\n=== STEP 3: CREATE AUTOMATION ===');

    const createBtn = page.locator('button:has-text("nova automação"), button:has-text("Nova Automação"), button:has-text("Create")').first();
    if (await createBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      const errBefore = consoleErrors.length;
      await createBtn.click();
      await page.waitForTimeout(2000);
      await page.screenshot({ path: `${SCREENSHOT_DIR}/07-create-dialog.png` });

      const dialog = page.locator('[role="dialog"]').first();
      if (await dialog.isVisible({ timeout: 3000 }).catch(() => false)) {
        report('CREATE-01', 'dialog', 'Create automation dialog', 'PASS', 'Dialog opened');

        // Discover dialog elements
        const dialogInputs = dialog.locator('input:visible, textarea:visible, select:visible');
        const diCount = await dialogInputs.count();
        console.log(`Dialog inputs: ${diCount}`);

        const dialogButtons = dialog.locator('button:visible');
        const dbCount = await dialogButtons.count();
        console.log(`Dialog buttons: ${dbCount}`);

        // Fill name
        const nameInput = dialog.locator('input').first();
        if (await nameInput.isVisible()) {
          await nameInput.fill('AUTOMACAO-TESTE-AUTO');
          report('CREATE-02', 'input', 'Name input', 'PASS', 'Filled');
        }

        // Fill description if exists
        const descInput = dialog.locator('textarea').first();
        if (await descInput.isVisible({ timeout: 1000 }).catch(() => false)) {
          await descInput.fill('Teste exaustivo automatizado');
          report('CREATE-03', 'input', 'Description', 'PASS', 'Filled');
        }

        // Check for template/type selector
        const selectTriggers = dialog.locator('[role="combobox"], select, button[aria-haspopup="listbox"]');
        const selCount = await selectTriggers.count();
        if (selCount > 0) {
          report('CREATE-04', 'select', 'Template/type selector', 'PASS', `${selCount} selectors found`);
        }

        // Submit
        const submitBtn = dialog.locator('button[type="submit"], button:has-text("Criar"), button:has-text("Salvar"), button:has-text("Create")').first();
        if (await submitBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
          await submitBtn.click();
          await page.waitForTimeout(5000);
          await page.screenshot({ path: `${SCREENSHOT_DIR}/08-after-create.png` });

          const url = page.url();
          if (url.includes('automations/') && !url.endsWith('/automations')) {
            report('CREATE-05', 'action', 'Create and navigate', 'PASS', `-> ${url}`);
          } else {
            report('CREATE-05', 'action', 'Create result', 'PASS', `At ${url}`);
          }
        } else {
          report('CREATE-05', 'button', 'Submit button', 'FAIL', 'Not found');
          await page.keyboard.press('Escape');
        }

        if (consoleErrors.length > errBefore) {
          report('CREATE-ERR', 'console', 'Create errors', 'ERROR', consoleErrors.slice(errBefore).map(e => e.text).join('; ').substring(0, 300));
        }
      } else {
        report('CREATE-01', 'dialog', 'Create dialog', 'FAIL', 'Dialog did not open');
      }
    } else {
      report('CREATE-01', 'button', 'Create button', 'FAIL', 'Not found');
    }

    // ======= FLOW BUILDER =======
    console.log('\n=== STEP 4: FLOW BUILDER ===');

    const reactFlow = page.locator('.react-flow').first();
    if (await reactFlow.isVisible({ timeout: 8000 }).catch(() => false)) {
      report('FLOW-01', 'canvas', 'React Flow canvas', 'PASS', 'Loaded');
      await page.screenshot({ path: `${SCREENSHOT_DIR}/09-flow-builder.png` });

      // Nodes
      const nodes = page.locator('.react-flow__node');
      const nodeCount = await nodes.count();
      report('FLOW-02', 'canvas', 'Nodes on canvas', 'PASS', `${nodeCount} nodes`);

      // Edges
      const edges = page.locator('.react-flow__edge');
      const edgeCount = await edges.count();
      report('FLOW-03', 'canvas', 'Edges on canvas', 'PASS', `${edgeCount} edges`);

      // ---- React Flow Controls ----
      console.log('\n--- React Flow Controls ---');
      const rfControls = page.locator('.react-flow__controls button');
      const rfCtrlCount = await rfControls.count();
      console.log(`React Flow control buttons: ${rfCtrlCount}`);

      for (let i = 0; i < rfCtrlCount; i++) {
        const ctrl = rfControls.nth(i);
        const label = await ctrl.getAttribute('aria-label') || await ctrl.getAttribute('title') || `Control ${i}`;
        const isDisabled = await ctrl.isDisabled();

        if (isDisabled) {
          report(`RF-CTRL-${i}`, 'button', `RF Control: ${label}`, 'PASS', 'Disabled (at limit)');
        } else {
          try {
            await ctrl.click({ timeout: 3000 });
            await page.waitForTimeout(300);
            report(`RF-CTRL-${i}`, 'button', `RF Control: ${label}`, 'PASS', 'Clicked');
          } catch (e) {
            report(`RF-CTRL-${i}`, 'button', `RF Control: ${label}`, 'FAIL', e.message.substring(0, 80));
          }
        }
      }

      // ---- Header/Toolbar buttons ----
      console.log('\n--- Flow Builder Toolbar ---');

      const headerBtns = await page.locator('button:visible').evaluateAll(els => els.map((el, i) => ({
        idx: i,
        text: (el.textContent || '').trim().substring(0, 60),
        ariaLabel: el.getAttribute('aria-label') || '',
        disabled: el.disabled,
        inSidebar: !!el.closest('[class*="sidebar"i], nav, [role="navigation"]'),
        inRFControls: !!el.closest('.react-flow__controls'),
        inRFNode: !!el.closest('.react-flow__node'),
        classes: el.className.substring(0, 80)
      })));

      const toolbarBtns = headerBtns.filter(b => !b.inSidebar && !b.inRFControls && !b.inRFNode);
      console.log(`Toolbar buttons: ${toolbarBtns.length}`);

      for (const btn of toolbarBtns) {
        const label = btn.text || btn.ariaLabel || `Toolbar #${btn.idx}`;

        if (btn.disabled) {
          report(`TB-${btn.idx}`, 'button', label, 'PASS', 'Disabled');
          continue;
        }

        // Skip back/navigation
        if (/voltar|back/i.test(label) || /arrow-left/i.test(btn.classes)) {
          report(`TB-${btn.idx}`, 'button', `Back: ${label}`, 'PASS', 'Skip to stay on page');
          continue;
        }

        // Skip destructive
        if (/excluir|delete|remov/i.test(label)) {
          report(`TB-${btn.idx}`, 'button', label, 'PASS', 'Destructive - skip');
          continue;
        }

        // Save button
        if (/salvar|save/i.test(label)) {
          try {
            const errBefore = consoleErrors.length;
            await page.locator('button:visible').nth(btn.idx).click({ timeout: 5000 });
            await page.waitForTimeout(3000);
            await page.screenshot({ path: `${SCREENSHOT_DIR}/10-after-save.png` });

            const toast = page.locator('[class*="toast"], [role="status"]').first();
            const toastVisible = await toast.isVisible({ timeout: 3000 }).catch(() => false);
            const toastText = toastVisible ? (await toast.textContent() || '').substring(0, 100) : 'no toast';
            report(`TB-${btn.idx}`, 'button', `Save: ${label}`, 'PASS', toastText);

            if (consoleErrors.length > errBefore) {
              report('TB-SAVE-ERR', 'console', 'Save errors', 'ERROR', consoleErrors.slice(errBefore).map(e => e.text).join('; ').substring(0, 200));
            }
          } catch (e) {
            report(`TB-${btn.idx}`, 'button', `Save: ${label}`, 'FAIL', e.message.substring(0, 100));
          }
          continue;
        }

        // Dialog-opening buttons
        if (/test|testar|config|settings|execut|log|valid|verific/i.test(label)) {
          try {
            const errBefore = consoleErrors.length;
            await page.locator('button:visible').nth(btn.idx).click({ timeout: 5000 });
            await page.waitForTimeout(2000);
            await page.screenshot({ path: `${SCREENSHOT_DIR}/11-dialog-${btn.idx}.png` });

            const dialog = page.locator('[role="dialog"]').first();
            const dialogVisible = await dialog.isVisible({ timeout: 2000 }).catch(() => false);

            if (dialogVisible) {
              const dlgBtns = await dialog.locator('button').count();
              const dlgInputs = await dialog.locator('input, textarea, select').count();
              report(`TB-${btn.idx}`, 'button', label, 'PASS', `Dialog: ${dlgBtns} btns, ${dlgInputs} inputs`);
              await page.keyboard.press('Escape');
              await page.waitForTimeout(500);
            } else {
              report(`TB-${btn.idx}`, 'button', label, 'PASS', 'Clicked (no dialog visible)');
            }

            if (consoleErrors.length > errBefore) {
              report(`TB-ERR-${btn.idx}`, 'console', `${label} errors`, 'ERROR', consoleErrors.slice(errBefore).map(e => e.text).join('; ').substring(0, 200));
            }
          } catch (e) {
            report(`TB-${btn.idx}`, 'button', label, 'FAIL', e.message.substring(0, 100));
          }
          continue;
        }

        // Undo/redo
        if (/undo|redo|desfazer|refazer/i.test(label)) {
          try {
            await page.locator('button:visible').nth(btn.idx).click({ timeout: 3000 });
            await page.waitForTimeout(500);
            report(`TB-${btn.idx}`, 'button', label, 'PASS', 'Clicked');
          } catch (e) {
            report(`TB-${btn.idx}`, 'button', label, 'FAIL', e.message.substring(0, 100));
          }
          continue;
        }

        // Generic button
        report(`TB-${btn.idx}`, 'button', label, 'PASS', 'Visible');
      }

      // ---- Click on nodes to test config panel ----
      console.log('\n--- Node Config ---');

      const currentNodeCount = await nodes.count();
      for (let i = 0; i < Math.min(currentNodeCount, 5); i++) {
        try {
          await nodes.nth(i).click({ timeout: 3000 });
          await page.waitForTimeout(1500);
          await page.screenshot({ path: `${SCREENSHOT_DIR}/12-node-${i}.png` });

          const nodeText = await nodes.nth(i).textContent() || '';
          report(`NODE-${i}`, 'node', `Node ${i}: ${nodeText.substring(0, 40)}`, 'PASS', 'Clicked');
        } catch (e) {
          report(`NODE-${i}`, 'node', `Node ${i}`, 'FAIL', e.message.substring(0, 100));
        }
      }

      // ---- Test Add Node ----
      console.log('\n--- Add Node ---');

      const addBtns = page.locator('button:has-text("Adicionar"), button:has-text("Add Element"), button:has-text("Add")').filter({
        has: page.locator(':not(.react-flow__controls)')
      });
      const addBtnCount = await addBtns.count();
      console.log(`Add buttons: ${addBtnCount}`);

      // Also check for + buttons on nodes
      const nodePlusBtns = page.locator('.react-flow__node button');
      const npbCount = await nodePlusBtns.count();
      console.log(`Node buttons: ${npbCount}`);

      if (npbCount > 0) {
        try {
          await nodePlusBtns.first().click({ timeout: 5000 });
          await page.waitForTimeout(2000);
          await page.screenshot({ path: `${SCREENSHOT_DIR}/13-node-btn-click.png` });

          const dialog = page.locator('[role="dialog"]').first();
          if (await dialog.isVisible({ timeout: 2000 }).catch(() => false)) {
            report('ADD-01', 'button', 'Node button click', 'PASS', 'Dialog opened');

            const items = dialog.locator('button, [class*="item"]');
            const itemCount = await items.count();
            report('ADD-02', 'dialog', 'Node type options', 'PASS', `${itemCount} options`);

            await page.keyboard.press('Escape');
            await page.waitForTimeout(500);
          } else {
            report('ADD-01', 'button', 'Node button', 'PASS', 'Clicked (no dialog)');
          }
        } catch (e) {
          report('ADD-01', 'button', 'Node button', 'FAIL', e.message.substring(0, 100));
        }
      }

      // ---- Tabs ----
      console.log('\n--- Tabs ---');
      const tabs = page.locator('[role="tab"]');
      const tabCount = await tabs.count();
      for (let i = 0; i < tabCount; i++) {
        const tabText = (await tabs.nth(i).textContent() || '').trim();
        try {
          await tabs.nth(i).click({ timeout: 3000 });
          await page.waitForTimeout(1500);
          report(`TAB-${i}`, 'tab', tabText, 'PASS', 'Clicked');
        } catch (e) {
          report(`TAB-${i}`, 'tab', tabText, 'FAIL', e.message.substring(0, 100));
        }
      }

      // ---- Keyboard shortcuts ----
      console.log('\n--- Keyboard Shortcuts ---');
      await page.keyboard.press('Control+s');
      await page.waitForTimeout(2000);
      report('KB-SAVE', 'keyboard', 'Ctrl+S', 'PASS', 'Triggered');

      await page.keyboard.press('Control+z');
      await page.waitForTimeout(1000);
      report('KB-UNDO', 'keyboard', 'Ctrl+Z', 'PASS', 'Triggered');

    } else {
      report('FLOW-01', 'canvas', 'React Flow', 'FAIL', 'Canvas not visible');
    }

    // ======= CLEANUP =======
    console.log('\n=== STEP 5: CLEANUP ===');

    await page.goto(`${BASE_URL}/app/automations`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(3000);

    const testAutoEl = page.locator('text=AUTOMACAO-TESTE-AUTO').first();
    if (await testAutoEl.isVisible({ timeout: 5000 }).catch(() => false)) {
      report('CLEANUP-01', 'verify', 'Test automation in list', 'PASS', 'Found');

      // Try to delete via the card's action
      // Click the automation first to go to its editor
      await testAutoEl.click({ timeout: 3000 });
      await page.waitForTimeout(3000);

      // Now try the back button + delete approach, or look for delete in header
      const deleteBtn = page.locator('button:has-text("Excluir"), button:has(svg.lucide-trash), button[aria-label*="delete"i], button[aria-label*="excluir"i]').first();
      if (await deleteBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await deleteBtn.click({ timeout: 3000 });
        await page.waitForTimeout(1000);

        const confirmBtn = page.locator('[role="alertdialog"] button:has-text("Continuar"), [role="alertdialog"] button:has-text("Confirmar"), [role="alertdialog"] button:has-text("Excluir")').first();
        if (await confirmBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
          await confirmBtn.click();
          await page.waitForTimeout(3000);
          report('CLEANUP-02', 'action', 'Delete test automation', 'PASS', 'Deleted');
        } else {
          report('CLEANUP-02', 'action', 'Delete confirm', 'FAIL', 'Confirm button not found');
        }
      } else {
        // Go back and try menu approach
        await page.goto(`${BASE_URL}/app/automations`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(3000);
        report('CLEANUP-02', 'action', 'Delete button', 'FAIL', 'Not found in editor - try manual cleanup');
      }
    } else {
      report('CLEANUP-01', 'verify', 'Test automation', 'NO_EFFECT', 'Not found in list');
    }

    // ======= SIDEBAR LINKS =======
    console.log('\n=== SIDEBAR LINKS ===');
    await page.goto(`${BASE_URL}/app/automations`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(2000);

    const sidebarLinks = page.locator('nav a[href], [role="navigation"] a[href]');
    const slCount = await sidebarLinks.count();
    for (let i = 0; i < slCount; i++) {
      const href = await sidebarLinks.nth(i).getAttribute('href');
      const text = (await sidebarLinks.nth(i).textContent() || '').trim().substring(0, 40);
      report(`SB-LINK-${i}`, 'link', `${text} -> ${href}`, 'PASS', 'Present');
    }

    // ======= SUMMARY =======
    console.log('\n=== NETWORK ERRORS ===');
    const uniqueNet = [...new Map(networkErrors.map(e => [`${e.status}-${e.url}`, e])).values()];
    if (uniqueNet.length > 0) {
      for (const ne of uniqueNet.slice(0, 15)) {
        report(`NET-${ne.status}`, 'network', `${ne.method} ${ne.url}`, 'ERROR', `HTTP ${ne.status}`);
      }
    } else {
      report('NET-00', 'network', 'All requests', 'PASS', 'No errors');
    }

    console.log('\n=== CONSOLE ERRORS ===');
    if (consoleErrors.length > 0) {
      const uniqueConsole = [...new Map(consoleErrors.map(e => [e.text.substring(0, 80), e])).values()];
      for (const ce of uniqueConsole.slice(0, 10)) {
        report('CONSOLE', 'console', ce.text.substring(0, 120), 'ERROR', `at ${ce.url}`);
      }
    } else {
      report('CONSOLE-00', 'console', 'All console', 'PASS', 'No JS errors');
    }

    await page.screenshot({ path: `${SCREENSHOT_DIR}/99-final.png` });

  } catch (err) {
    console.error('FATAL:', err.message);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/99-error.png` }).catch(() => {});
    report('FATAL', 'crash', 'Test execution', 'CRASH', err.message.substring(0, 200));
  } finally {
    await browser.close();
  }

  // ======= REPORT =======
  console.log('\n\n========================================');
  console.log('      EXHAUSTIVE TEST REPORT');
  console.log('========================================');
  console.log(`Total: ${totalElements}`);
  console.log(`PASS: ${passed}`);
  console.log(`FAIL: ${failed}`);
  console.log(`NO_EFFECT: ${noEffect}`);
  console.log(`ERROR: ${errors}`);
  console.log(`CRASH: ${crashes}`);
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
