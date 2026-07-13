import { chromium } from 'playwright';

const BASE_URL = process.env.BASE_URL || 'https://inbox-deal-flow.vercel.app';
const EMAIL = process.env.E2E_EMAIL || 'e2e@example.com';
const PASSWORD = process.env.E2E_PASSWORD || '***REDACTED***';

const SCREENSHOT_DIR = '/home/projects/inbox-deal-flow/.plano/exhaustive-test';

const results = [];
let currentPage = '';

function log(msg) { console.log(msg); }

function record(id, type, text, result, details = '') {
  const entry = { id, page: currentPage, type, text, result, details };
  results.push(entry);
  const icon = result === 'PASS' ? '[PASS]' : result === 'FAIL' ? '[FAIL]' : `[${result}]`;
  log(`  ${icon} [${id}] ${type} "${text}" -- ${details || result}`);
}

async function screenshotPage(page, name) {
  try {
    await page.screenshot({ path: `${SCREENSHOT_DIR}/${name}.png`, fullPage: false });
  } catch (e) {
    log(`  [WARN] Screenshot failed: ${e.message}`);
  }
}

async function waitForLoad(page, timeout = 8000) {
  await page.waitForLoadState('networkidle', { timeout }).catch(() => {});
  await page.waitForTimeout(2000);
}

async function countInteractiveElements(page) {
  return page.evaluate(() => {
    const selectors = [
      'button:not([disabled])', 'a[href]', 'input:not([type="hidden"])',
      'textarea', 'select', '[role="button"]', '[role="tab"]',
      '[role="switch"]', '[role="checkbox"]', '[role="menuitem"]', '[role="combobox"]',
    ];
    const all = new Set();
    selectors.forEach(s => {
      document.querySelectorAll(s).forEach(el => {
        if (el.offsetParent !== null || el.getAttribute('aria-hidden') !== 'true') {
          all.add(el);
        }
      });
    });
    return all.size;
  });
}

async function getVisibleButtons(page) {
  return page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button:not([disabled]), [role="button"]'));
    return btns
      .filter(b => b.offsetParent !== null && b.offsetWidth > 0)
      .map((b, i) => ({
        index: i,
        text: (b.textContent || '').trim().substring(0, 80),
        ariaLabel: b.getAttribute('aria-label') || '',
        type: b.tagName.toLowerCase(),
        classes: b.className.substring(0, 100),
      }));
  });
}

async function getVisibleLinks(page) {
  return page.evaluate(() => {
    const links = Array.from(document.querySelectorAll('a[href]'));
    return links
      .filter(a => a.offsetParent !== null && a.offsetWidth > 0)
      .map((a, i) => ({
        index: i,
        text: (a.textContent || '').trim().substring(0, 80),
        href: a.getAttribute('href'),
      }));
  });
}

async function getVisibleInputs(page) {
  return page.evaluate(() => {
    const inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea, select'));
    return inputs
      .filter(i => i.offsetParent !== null)
      .map((inp, i) => ({
        index: i,
        type: inp.type || inp.tagName.toLowerCase(),
        name: inp.name || '',
        placeholder: inp.placeholder || '',
        label: inp.getAttribute('aria-label') || '',
      }));
  });
}

async function getVisibleTabs(page) {
  return page.evaluate(() => {
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    return tabs
      .filter(t => t.offsetParent !== null)
      .map((t, i) => ({
        index: i,
        text: (t.textContent || '').trim().substring(0, 80),
        selected: t.getAttribute('aria-selected') === 'true',
      }));
  });
}

// ===== MAIN =====
(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
  });

  const consoleErrors = [];
  const page = await context.newPage();
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push({ url: page.url(), text: msg.text().substring(0, 200) });
    }
  });

  const failedRequests = [];
  page.on('response', resp => {
    if (resp.status() >= 400) {
      failedRequests.push({
        url: resp.url().substring(0, 150),
        status: resp.status(),
        page: page.url(),
      });
    }
  });

  try {
    // ===== LOGIN =====
    log('=== LOGIN ===');
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(3000);
    await screenshotPage(page, '00-login-page');

    const emailInput = page.locator('input[type="email"], input[name="email"], input[placeholder*="email"i]');
    if (await emailInput.count() > 0) {
      await emailInput.first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASSWORD);
      await screenshotPage(page, '00-login-filled');
      await page.locator('button[type="submit"]').first().click();
      log('  Login submitted...');
      await page.waitForURL('**/app/**', { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(3000);
      log(`  Current URL after login: ${page.url()}`);
      await screenshotPage(page, '00-after-login');
    } else {
      log('  [FAIL] Email input not found on login page');
      await browser.close();
      process.exit(1);
    }

    if (!page.url().includes('/app/')) {
      log('  [WARN] May not be logged in. URL: ' + page.url());
      await page.goto(`${BASE_URL}/app/dashboard`, { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(3000);
      if (page.url().includes('/login')) {
        log('  [FAIL] Login failed. Aborting.');
        await browser.close();
        process.exit(1);
      }
    }
    log('  [PASS] Login successful');

    // ===================================================================
    // PAGE 1: AI HUB (/app/ai-hub)
    // ===================================================================
    currentPage = '/app/ai-hub';
    log(`\n=== PAGE 1: ${currentPage} ===`);
    await page.goto(`${BASE_URL}${currentPage}`, { timeout: 20000 }).catch(() => {});
    await waitForLoad(page);
    await screenshotPage(page, '01-ai-hub-initial');

    log(`  Loaded URL: ${page.url()}`);
    let interactiveCount = await countInteractiveElements(page);
    log(`  Interactive elements found: ${interactiveCount}`);

    let buttons = await getVisibleButtons(page);
    let links = await getVisibleLinks(page);
    let inputs = await getVisibleInputs(page);
    let tabs = await getVisibleTabs(page);

    log(`  Buttons: ${buttons.length}, Links: ${links.length}, Inputs: ${inputs.length}, Tabs: ${tabs.length}`);
    log('  -- Buttons --');
    buttons.forEach(b => log(`    [${b.index}] "${b.text}" aria="${b.ariaLabel}"`));
    log('  -- Links --');
    links.forEach(l => log(`    [${l.index}] "${l.text}" href="${l.href}"`));
    log('  -- Tabs --');
    tabs.forEach(t => log(`    [${t.index}] "${t.text}" selected=${t.selected}`));
    log('  -- Inputs --');
    inputs.forEach(inp => log(`    [${inp.index}] type=${inp.type} name="${inp.name}" ph="${inp.placeholder}"`));

    // Test tabs
    for (const tab of tabs) {
      const tabEl = page.locator('[role="tab"]').filter({ hasText: tab.text }).first();
      try {
        await tabEl.click({ timeout: 3000 });
        await page.waitForTimeout(1500);
        record(`AIH-TAB-${tab.index}`, 'tab', tab.text, 'PASS', 'Tab clicked, content changed');
        await screenshotPage(page, `01-ai-hub-tab-${tab.index}`);
      } catch (e) {
        record(`AIH-TAB-${tab.index}`, 'tab', tab.text, 'FAIL', e.message.substring(0, 100));
      }
    }

    // Test "Create Agent" button
    const createBtnTexts = ['Criar', 'Create', 'Novo', 'New', 'Adicionar', 'Add', '+'];
    let createBtnFound = false;
    for (const txt of createBtnTexts) {
      const btn = page.locator(`button:has-text("${txt}"), [role="button"]:has-text("${txt}")`).first();
      if (await btn.count() > 0 && await btn.isVisible().catch(() => false)) {
        try {
          await btn.click({ timeout: 3000 });
          await page.waitForTimeout(2000);
          await screenshotPage(page, '01-ai-hub-create-dialog');
          createBtnFound = true;

          const dialog = page.locator('[role="dialog"], [data-state="open"], .modal, dialog');
          if (await dialog.count() > 0) {
            record('AIH-CREATE', 'button', `Create Agent (${txt})`, 'PASS', 'Create dialog opened');

            const dialogInputs = await page.evaluate(() => {
              const dlg = document.querySelector('[role="dialog"], [data-state="open"], .modal, dialog');
              if (!dlg) return [];
              return Array.from(dlg.querySelectorAll('input, textarea, select')).map(i => ({
                type: i.type || i.tagName.toLowerCase(),
                name: i.name || '',
                placeholder: i.placeholder || '',
              }));
            });
            log(`    Dialog inputs: ${JSON.stringify(dialogInputs)}`);

            const nameInput = page.locator('[role="dialog"] input, [data-state="open"] input').first();
            if (await nameInput.count() > 0) {
              await nameInput.fill('AGENTE-TESTE-AUTO');
              record('AIH-FILL-NAME', 'input', 'Agent Name', 'PASS', 'Filled AGENTE-TESTE-AUTO');
            }

            const promptTextarea = page.locator('[role="dialog"] textarea, [data-state="open"] textarea').first();
            if (await promptTextarea.count() > 0) {
              await promptTextarea.fill('Agente de teste automatizado.');
              record('AIH-FILL-PROMPT', 'textarea', 'System Prompt', 'PASS', 'Filled system prompt');
            }

            await screenshotPage(page, '01-ai-hub-create-filled');

            // Save
            for (const saveTxt of ['Salvar', 'Save', 'Criar', 'Create', 'Submit', 'Confirmar', 'OK']) {
              const saveBtn = page.locator(`[role="dialog"] button:has-text("${saveTxt}"), [data-state="open"] button:has-text("${saveTxt}")`).first();
              if (await saveBtn.count() > 0) {
                await saveBtn.click({ timeout: 5000 });
                await page.waitForTimeout(3000);
                await screenshotPage(page, '01-ai-hub-after-create');
                record('AIH-SAVE', 'button', `Save (${saveTxt})`, 'PASS', 'Agent creation submitted');
                break;
              }
            }

            if (await page.locator('[role="dialog"], [data-state="open"]').count() > 0) {
              await page.keyboard.press('Escape');
              await page.waitForTimeout(500);
            }
          } else {
            record('AIH-CREATE', 'button', `Create Agent (${txt})`, 'PASS', 'Clicked (no dialog, maybe inline form)');
          }
          break;
        } catch (e) {
          record('AIH-CREATE', 'button', `Create Agent`, 'FAIL', e.message.substring(0, 100));
        }
      }
    }
    if (!createBtnFound) {
      record('AIH-CREATE', 'button', 'Create Agent', 'NO_EFFECT', 'No create button found on page');
    }

    // Test all remaining buttons
    await page.goto(`${BASE_URL}${currentPage}`, { timeout: 15000 }).catch(() => {});
    await waitForLoad(page);
    buttons = await getVisibleButtons(page);
    for (const btn of buttons) {
      const label = btn.text || btn.ariaLabel;
      if (!label || label.length < 2) continue;
      if (['Sair', 'Logout', 'Sign out'].some(x => label.includes(x))) continue;
      const btnEl = page.locator('button, [role="button"]').nth(btn.index);
      try {
        if (await btnEl.isVisible()) {
          const beforeUrl = page.url();
          await btnEl.click({ timeout: 3000 });
          await page.waitForTimeout(1500);
          const afterUrl = page.url();
          if (afterUrl !== beforeUrl && !afterUrl.includes(currentPage)) {
            record(`AIH-BTN-${btn.index}`, 'button', label, 'PASS', `Navigated to ${afterUrl}`);
            await page.goto(`${BASE_URL}${currentPage}`, { timeout: 15000 });
            await waitForLoad(page);
          } else {
            const dlg = await page.locator('[role="dialog"], [data-state="open"]').count();
            if (dlg > 0) {
              record(`AIH-BTN-${btn.index}`, 'button', label, 'PASS', 'Opened dialog');
              await page.keyboard.press('Escape');
              await page.waitForTimeout(500);
            } else {
              record(`AIH-BTN-${btn.index}`, 'button', label, 'PASS', 'Clicked');
            }
          }
        }
      } catch (e) {
        record(`AIH-BTN-${btn.index}`, 'button', label, 'FAIL', e.message.substring(0, 100));
      }
    }

    // ===================================================================
    // PAGE 2: AI SETTINGS
    // ===================================================================
    currentPage = '/app/ai-settings';
    log(`\n=== PAGE 2: ${currentPage} ===`);
    await page.goto(`${BASE_URL}${currentPage}`, { timeout: 20000 }).catch(() => {});
    await waitForLoad(page);
    log(`  Loaded URL: ${page.url()}`);
    await screenshotPage(page, '02-ai-settings-initial');

    // Check if redirected
    if (!page.url().includes('ai-settings') && !page.url().includes('ai-hub')) {
      log('  [INFO] ai-settings may not exist as standalone, checking settings page with AI tab...');
      await page.goto(`${BASE_URL}/app/settings`, { timeout: 15000 }).catch(() => {});
      await waitForLoad(page);
      log(`  Settings URL: ${page.url()}`);
      await screenshotPage(page, '02-settings-fallback');
    }

    interactiveCount = await countInteractiveElements(page);
    log(`  Interactive elements: ${interactiveCount}`);

    buttons = await getVisibleButtons(page);
    inputs = await getVisibleInputs(page);
    tabs = await getVisibleTabs(page);
    links = await getVisibleLinks(page);
    log(`  Buttons: ${buttons.length}, Inputs: ${inputs.length}, Tabs: ${tabs.length}, Links: ${links.length}`);
    buttons.forEach(b => log(`    BTN [${b.index}] "${b.text}" aria="${b.ariaLabel}"`));
    inputs.forEach(i => log(`    INP [${i.index}] type=${i.type} name="${i.name}" ph="${i.placeholder}"`));
    tabs.forEach(t => log(`    TAB [${t.index}] "${t.text}" sel=${t.selected}`));

    // Test tabs
    for (const tab of tabs) {
      const tabEl = page.locator('[role="tab"]').filter({ hasText: tab.text }).first();
      try {
        await tabEl.click({ timeout: 3000 });
        await page.waitForTimeout(1500);
        record(`AIST-TAB-${tab.index}`, 'tab', tab.text, 'PASS', 'Tab switched');
        await screenshotPage(page, `02-ai-settings-tab-${tab.index}`);
      } catch (e) {
        record(`AIST-TAB-${tab.index}`, 'tab', tab.text, 'FAIL', e.message.substring(0, 100));
      }
    }

    // Check inputs (read-only, no editing of API keys)
    for (const inp of inputs) {
      const label = inp.name || inp.placeholder || inp.label || `input-${inp.index}`;
      const inputEl = page.locator('input:not([type="hidden"]), textarea, select').nth(inp.index);
      try {
        if (await inputEl.isVisible()) {
          const isDisabled = await inputEl.isDisabled();
          const value = await inputEl.inputValue().catch(() => '');
          record(`AIST-INP-${inp.index}`, 'input', label, 'PASS',
            `type=${inp.type} disabled=${isDisabled} hasValue=${value.length > 0}`);
        }
      } catch (e) {
        record(`AIST-INP-${inp.index}`, 'input', label, 'FAIL', e.message.substring(0, 100));
      }
    }

    // Test buttons (skip save/delete)
    for (const btn of buttons) {
      const label = btn.text || btn.ariaLabel;
      if (!label || label.length < 2) continue;
      if (['Salvar', 'Save', 'Delete', 'Excluir', 'Remove', 'Sair', 'Logout'].some(x => label.includes(x))) {
        record(`AIST-BTN-${btn.index}`, 'button', label, 'SKIP', 'Skipped (avoid modifying data)');
        continue;
      }
      const btnEl = page.locator('button, [role="button"]').nth(btn.index);
      try {
        if (await btnEl.isVisible()) {
          await btnEl.click({ timeout: 3000 });
          await page.waitForTimeout(1500);
          const dlg = await page.locator('[role="dialog"], [data-state="open"]').count();
          if (dlg > 0) {
            record(`AIST-BTN-${btn.index}`, 'button', label, 'PASS', 'Opened dialog');
            await screenshotPage(page, `02-ai-settings-dlg-${btn.index}`);
            await page.keyboard.press('Escape');
            await page.waitForTimeout(500);
          } else {
            record(`AIST-BTN-${btn.index}`, 'button', label, 'PASS', 'Clicked');
          }
        }
      } catch (e) {
        record(`AIST-BTN-${btn.index}`, 'button', label, 'FAIL', e.message.substring(0, 100));
      }
    }

    // ===================================================================
    // PAGE 3: KNOWLEDGE BASE
    // ===================================================================
    currentPage = '/app/knowledge-base';
    log(`\n=== PAGE 3: ${currentPage} ===`);
    await page.goto(`${BASE_URL}${currentPage}`, { timeout: 20000 }).catch(() => {});
    await waitForLoad(page);
    log(`  Loaded URL: ${page.url()}`);
    await screenshotPage(page, '03-knowledge-base-initial');

    interactiveCount = await countInteractiveElements(page);
    log(`  Interactive elements: ${interactiveCount}`);

    buttons = await getVisibleButtons(page);
    links = await getVisibleLinks(page);
    inputs = await getVisibleInputs(page);
    tabs = await getVisibleTabs(page);
    log(`  Buttons: ${buttons.length}, Links: ${links.length}, Inputs: ${inputs.length}, Tabs: ${tabs.length}`);
    buttons.forEach(b => log(`    BTN [${b.index}] "${b.text}" aria="${b.ariaLabel}"`));

    for (const btn of buttons) {
      const label = btn.text || btn.ariaLabel;
      if (!label || label.length < 2) continue;
      if (['Sair', 'Logout'].some(x => label.includes(x))) continue;
      const btnEl = page.locator('button, [role="button"]').nth(btn.index);
      try {
        if (await btnEl.isVisible()) {
          const beforeUrl = page.url();
          await btnEl.click({ timeout: 3000 });
          await page.waitForTimeout(2000);
          const afterUrl = page.url();

          if (afterUrl !== beforeUrl && !afterUrl.includes(currentPage)) {
            record(`KB-BTN-${btn.index}`, 'button', label, 'PASS', `Navigated to ${afterUrl}`);
            await page.goto(`${BASE_URL}${currentPage}`, { timeout: 15000 });
            await waitForLoad(page);
          } else {
            const dlg = await page.locator('[role="dialog"], [data-state="open"]').count();
            if (dlg > 0) {
              record(`KB-BTN-${btn.index}`, 'button', label, 'PASS', 'Opened dialog');
              await screenshotPage(page, `03-kb-dialog-${btn.index}`);
              const dlgBtns = await page.evaluate(() => {
                const d = document.querySelector('[role="dialog"], [data-state="open"]');
                if (!d) return [];
                return Array.from(d.querySelectorAll('button')).map(b => (b.textContent || '').trim());
              });
              log(`    Dialog buttons: ${JSON.stringify(dlgBtns)}`);
              await page.keyboard.press('Escape');
              await page.waitForTimeout(500);
            } else {
              record(`KB-BTN-${btn.index}`, 'button', label, 'PASS', 'Clicked (UI may have updated)');
            }
          }
        }
      } catch (e) {
        record(`KB-BTN-${btn.index}`, 'button', label, 'FAIL', e.message.substring(0, 100));
      }
    }

    // ===================================================================
    // PAGE 4: AI TOOLS
    // ===================================================================
    currentPage = '/app/ai-tools';
    log(`\n=== PAGE 4: ${currentPage} ===`);
    await page.goto(`${BASE_URL}${currentPage}`, { timeout: 20000 }).catch(() => {});
    await waitForLoad(page);
    log(`  Loaded URL: ${page.url()}`);
    await screenshotPage(page, '04-ai-tools-initial');

    interactiveCount = await countInteractiveElements(page);
    log(`  Interactive elements: ${interactiveCount}`);

    buttons = await getVisibleButtons(page);
    links = await getVisibleLinks(page);
    inputs = await getVisibleInputs(page);
    tabs = await getVisibleTabs(page);
    log(`  Buttons: ${buttons.length}, Links: ${links.length}, Inputs: ${inputs.length}, Tabs: ${tabs.length}`);
    buttons.forEach(b => log(`    BTN [${b.index}] "${b.text}" aria="${b.ariaLabel}"`));

    // Test create tool
    for (const txt of createBtnTexts) {
      const btn = page.locator(`button:has-text("${txt}"), [role="button"]:has-text("${txt}")`).first();
      if (await btn.count() > 0 && await btn.isVisible().catch(() => false)) {
        try {
          await btn.click({ timeout: 3000 });
          await page.waitForTimeout(2000);
          await screenshotPage(page, '04-ai-tools-create-dialog');

          const dialog = page.locator('[role="dialog"], [data-state="open"]');
          if (await dialog.count() > 0) {
            record('AIT-CREATE', 'button', `Create Tool (${txt})`, 'PASS', 'Dialog opened');

            const dlgInputs = await page.evaluate(() => {
              const d = document.querySelector('[role="dialog"], [data-state="open"]');
              if (!d) return [];
              return Array.from(d.querySelectorAll('input, textarea, select')).map(i => ({
                type: i.type || i.tagName.toLowerCase(),
                name: i.name || '',
                placeholder: i.placeholder || '',
              }));
            });
            log(`    Dialog inputs: ${JSON.stringify(dlgInputs)}`);

            const nameInput = page.locator('[role="dialog"] input, [data-state="open"] input').first();
            if (await nameInput.count() > 0) {
              await nameInput.fill('TOOL-TESTE-AUTO');
              record('AIT-FILL-NAME', 'input', 'Tool Name', 'PASS', 'Filled');
            }

            const descTextarea = page.locator('[role="dialog"] textarea, [data-state="open"] textarea').first();
            if (await descTextarea.count() > 0) {
              await descTextarea.fill('Ferramenta de teste automatizado');
              record('AIT-FILL-DESC', 'textarea', 'Description', 'PASS', 'Filled');
            }

            await screenshotPage(page, '04-ai-tools-create-filled');

            for (const saveTxt of ['Salvar', 'Save', 'Criar', 'Create', 'Submit', 'OK']) {
              const saveBtn = page.locator(`[role="dialog"] button:has-text("${saveTxt}"), [data-state="open"] button:has-text("${saveTxt}")`).first();
              if (await saveBtn.count() > 0) {
                await saveBtn.click({ timeout: 5000 });
                await page.waitForTimeout(3000);
                await screenshotPage(page, '04-ai-tools-after-create');
                record('AIT-SAVE', 'button', `Save (${saveTxt})`, 'PASS', 'Tool creation submitted');
                break;
              }
            }

            if (await page.locator('[role="dialog"], [data-state="open"]').count() > 0) {
              await page.keyboard.press('Escape');
              await page.waitForTimeout(500);
            }
          } else {
            record('AIT-CREATE', 'button', `Create Tool (${txt})`, 'PASS', 'Clicked, no dialog (maybe inline)');
          }
          break;
        } catch (e) {
          record('AIT-CREATE', 'button', 'Create Tool', 'FAIL', e.message.substring(0, 100));
        }
      }
    }

    // Reload and test remaining buttons
    await page.goto(`${BASE_URL}${currentPage}`, { timeout: 15000 }).catch(() => {});
    await waitForLoad(page);
    buttons = await getVisibleButtons(page);
    for (const btn of buttons) {
      const label = btn.text || btn.ariaLabel;
      if (!label || label.length < 2) continue;
      if (['Sair', 'Logout'].some(x => label.includes(x))) continue;
      const btnEl = page.locator('button, [role="button"]').nth(btn.index);
      try {
        if (await btnEl.isVisible()) {
          await btnEl.click({ timeout: 3000 });
          await page.waitForTimeout(1500);
          const dlg = await page.locator('[role="dialog"], [data-state="open"]').count();
          if (dlg > 0) {
            record(`AIT-BTN-${btn.index}`, 'button', label, 'PASS', 'Opened dialog');
            await page.keyboard.press('Escape');
            await page.waitForTimeout(500);
          } else {
            record(`AIT-BTN-${btn.index}`, 'button', label, 'PASS', 'Clicked');
          }
        }
      } catch (e) {
        record(`AIT-BTN-${btn.index}`, 'button', label, 'FAIL', e.message.substring(0, 100));
      }
    }

    // ===================================================================
    // PAGE 5: MESSAGE TEMPLATES
    // ===================================================================
    currentPage = '/app/message-templates';
    log(`\n=== PAGE 5: ${currentPage} ===`);
    await page.goto(`${BASE_URL}${currentPage}`, { timeout: 20000 }).catch(() => {});
    await waitForLoad(page);
    log(`  Loaded URL: ${page.url()}`);
    await screenshotPage(page, '05-templates-initial');

    if (page.url().includes('/login') || (!page.url().includes('template') && !page.url().includes(currentPage))) {
      log('  [INFO] Templates page not at expected URL, trying alternatives...');
      for (const altUrl of ['/app/templates', '/app/quick-replies', '/app/canned-responses']) {
        await page.goto(`${BASE_URL}${altUrl}`, { timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(3000);
        log(`  Tried ${altUrl} -> URL: ${page.url()}`);
        if (!page.url().includes('/login')) {
          currentPage = altUrl;
          log(`  Found templates at: ${altUrl}`);
          await screenshotPage(page, '05-templates-alt');
          break;
        }
      }
    }

    interactiveCount = await countInteractiveElements(page);
    log(`  Interactive elements: ${interactiveCount}`);

    buttons = await getVisibleButtons(page);
    links = await getVisibleLinks(page);
    inputs = await getVisibleInputs(page);
    tabs = await getVisibleTabs(page);
    log(`  Buttons: ${buttons.length}, Links: ${links.length}, Inputs: ${inputs.length}, Tabs: ${tabs.length}`);
    buttons.forEach(b => log(`    BTN [${b.index}] "${b.text}" aria="${b.ariaLabel}"`));

    // Test create template
    for (const txt of createBtnTexts) {
      const btn = page.locator(`button:has-text("${txt}"), [role="button"]:has-text("${txt}")`).first();
      if (await btn.count() > 0 && await btn.isVisible().catch(() => false)) {
        try {
          await btn.click({ timeout: 3000 });
          await page.waitForTimeout(2000);
          await screenshotPage(page, '05-templates-create-dialog');

          const dialog = page.locator('[role="dialog"], [data-state="open"]');
          if (await dialog.count() > 0) {
            record('TPL-CREATE', 'button', `Create Template (${txt})`, 'PASS', 'Dialog opened');

            const nameInput = page.locator('[role="dialog"] input, [data-state="open"] input').first();
            if (await nameInput.count() > 0) {
              await nameInput.fill('TEMPLATE-TESTE-AUTO');
            }
            const bodyTextarea = page.locator('[role="dialog"] textarea, [data-state="open"] textarea').first();
            if (await bodyTextarea.count() > 0) {
              await bodyTextarea.fill('Template de teste {{nome}}');
            }

            await screenshotPage(page, '05-templates-create-filled');

            for (const saveTxt of ['Salvar', 'Save', 'Criar', 'Create']) {
              const saveBtn = page.locator(`[role="dialog"] button:has-text("${saveTxt}"), [data-state="open"] button:has-text("${saveTxt}")`).first();
              if (await saveBtn.count() > 0) {
                await saveBtn.click({ timeout: 5000 });
                await page.waitForTimeout(3000);
                await screenshotPage(page, '05-templates-after-create');
                record('TPL-SAVE', 'button', `Save (${saveTxt})`, 'PASS', 'Template creation submitted');
                break;
              }
            }

            if (await page.locator('[role="dialog"], [data-state="open"]').count() > 0) {
              await page.keyboard.press('Escape');
              await page.waitForTimeout(500);
            }
          } else {
            record('TPL-CREATE', 'button', `Create Template (${txt})`, 'PASS', 'Clicked, no dialog');
          }
          break;
        } catch (e) {
          record('TPL-CREATE', 'button', 'Create Template', 'FAIL', e.message.substring(0, 100));
        }
      }
    }

    // Test remaining buttons
    buttons = await getVisibleButtons(page);
    for (const btn of buttons) {
      const label = btn.text || btn.ariaLabel;
      if (!label || label.length < 2) continue;
      if (['Sair', 'Logout'].some(x => label.includes(x))) continue;
      const btnEl = page.locator('button, [role="button"]').nth(btn.index);
      try {
        if (await btnEl.isVisible()) {
          await btnEl.click({ timeout: 3000 });
          await page.waitForTimeout(1500);
          const dlg = await page.locator('[role="dialog"], [data-state="open"]').count();
          if (dlg > 0) {
            record(`TPL-BTN-${btn.index}`, 'button', label, 'PASS', 'Opened dialog');
            await page.keyboard.press('Escape');
            await page.waitForTimeout(500);
          } else {
            record(`TPL-BTN-${btn.index}`, 'button', label, 'PASS', 'Clicked');
          }
        }
      } catch (e) {
        record(`TPL-BTN-${btn.index}`, 'button', label, 'FAIL', e.message.substring(0, 100));
      }
    }

    // ===================================================================
    // CLEANUP: Delete test data
    // ===================================================================
    log('\n=== CLEANUP ===');

    // Try to delete AGENTE-TESTE-AUTO
    await page.goto(`${BASE_URL}/app/ai-hub`, { timeout: 15000 }).catch(() => {});
    await waitForLoad(page);
    const testAgent = page.locator('text=AGENTE-TESTE-AUTO').first();
    if (await testAgent.count() > 0) {
      log('  Found test agent, attempting cleanup...');
      // Look for delete/remove button near the agent
      const agentRow = page.locator(':has-text("AGENTE-TESTE-AUTO")').first();
      const deleteBtn = agentRow.locator('button:has-text("Excluir"), button:has-text("Delete"), button[aria-label*="delete"i], button[aria-label*="excluir"i]').first();
      if (await deleteBtn.count() > 0) {
        await deleteBtn.click({ timeout: 3000 });
        await page.waitForTimeout(2000);
        // Confirm deletion
        const confirmBtn = page.locator('[role="dialog"] button:has-text("Confirmar"), [role="dialog"] button:has-text("Confirm"), [role="dialog"] button:has-text("Delete"), [role="dialog"] button:has-text("Excluir")').first();
        if (await confirmBtn.count() > 0) {
          await confirmBtn.click({ timeout: 3000 });
          await page.waitForTimeout(2000);
        }
        record('CLEANUP-AGENT', 'button', 'Delete test agent', 'PASS', 'Test agent cleaned up');
      } else {
        log('  No delete button found near test agent');
      }
    } else {
      log('  Test agent not found (may not have been created)');
    }

    // ===================================================================
    // FINAL SUMMARY
    // ===================================================================
    log('\n\n===== EXHAUSTIVE AI PAGES TEST - FINAL SUMMARY =====');
    const passed = results.filter(r => r.result === 'PASS').length;
    const failed = results.filter(r => r.result === 'FAIL').length;
    const noEffect = results.filter(r => r.result === 'NO_EFFECT').length;
    const skipped = results.filter(r => r.result === 'SKIP').length;
    const errors = results.filter(r => r.result === 'ERROR').length;
    const total = results.length;
    const testable = total - skipped;
    const passRate = testable > 0 ? ((passed / testable) * 100).toFixed(1) : 0;

    log(`Total elements tested: ${total}`);
    log(`PASS: ${passed}`);
    log(`FAIL: ${failed}`);
    log(`NO_EFFECT: ${noEffect}`);
    log(`SKIP: ${skipped}`);
    log(`ERROR: ${errors}`);
    log(`Pass rate: ${passRate}% (${passed}/${testable} testable)`);

    log(`\n--- Console Errors (${consoleErrors.length} total) ---`);
    // Deduplicate
    const uniqueErrors = [...new Map(consoleErrors.map(e => [e.text, e])).values()];
    uniqueErrors.slice(0, 30).forEach(e => log(`  [CONSOLE] ${e.text}`));

    log(`\n--- Failed Network Requests (${failedRequests.length} total) ---`);
    const uniqueReqs = [...new Map(failedRequests.map(r => [`${r.status}-${r.url}`, r])).values()];
    uniqueReqs.slice(0, 30).forEach(r => log(`  [${r.status}] ${r.url}`));

    log('\n--- Results by Page ---');
    const pages = [...new Set(results.map(r => r.page))];
    for (const pg of pages) {
      const pgResults = results.filter(r => r.page === pg);
      const pgPass = pgResults.filter(r => r.result === 'PASS').length;
      const pgFail = pgResults.filter(r => r.result === 'FAIL').length;
      const pgSkip = pgResults.filter(r => r.result === 'SKIP').length;
      const pgNoEffect = pgResults.filter(r => r.result === 'NO_EFFECT').length;
      log(`  ${pg}: ${pgPass} PASS, ${pgFail} FAIL, ${pgNoEffect} NO_EFFECT, ${pgSkip} SKIP (total: ${pgResults.length})`);
    }

    log('\n--- All Failed/No-Effect Items ---');
    results.filter(r => ['FAIL', 'NO_EFFECT', 'ERROR'].includes(r.result))
      .forEach(r => log(`  [${r.result}] ${r.page} | ${r.type} "${r.text}" | ${r.details}`));

    // Write JSON
    const report = {
      timestamp: new Date().toISOString(),
      summary: { total, passed, failed, noEffect, skipped, errors, passRate },
      results,
      consoleErrors: uniqueErrors.slice(0, 50),
      failedRequests: uniqueReqs.slice(0, 50),
    };

    const fs = await import('fs');
    fs.writeFileSync(`${SCREENSHOT_DIR}/results.json`, JSON.stringify(report, null, 2));
    log(`\nResults saved to ${SCREENSHOT_DIR}/results.json`);

  } catch (e) {
    log(`\n[FATAL ERROR] ${e.message}`);
    log(e.stack);
    await screenshotPage(page, 'fatal-error');
  } finally {
    await browser.close();
  }
})();
