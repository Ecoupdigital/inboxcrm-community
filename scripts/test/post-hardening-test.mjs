import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE_URL = 'http://localhost:5174';
const EVIDENCE_DIR = '/home/projects/inbox-deal-flow/.plano/exhaustive/post-hardening';
const EMAIL = 'e2e@example.com';
const PASSWORD = '***REDACTED***';

fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

const results = [];
const allConsoleErrors = {};

function log(msg) {
  console.log(`[TEST] ${msg}`);
}

async function collectConsoleErrors(page, pageName) {
  // We collect errors via the listener set up per-page
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
  });
  const page = await context.newPage();

  // Global console error collector
  let currentPage = 'unknown';
  const consoleErrors = [];

  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push({
        page: currentPage,
        text: msg.text(),
        timestamp: new Date().toISOString(),
      });
    }
  });

  // Track failed network requests
  const networkErrors = [];
  page.on('response', response => {
    if (response.status() >= 400) {
      networkErrors.push({
        page: currentPage,
        url: response.url(),
        status: response.status(),
        method: response.request().method(),
        timestamp: new Date().toISOString(),
      });
    }
  });

  // ==================== 1. LOGIN ====================
  log('=== TEST 1: LOGIN ===');
  currentPage = 'login';
  try {
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle', timeout: 15000 });
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-login-page.png'), fullPage: true });

    // Find email input
    const emailInput = await page.$('input[type="email"], input[name="email"], input[placeholder*="email" i], input[placeholder*="Email" i]');
    if (!emailInput) {
      // Try broader selectors
      const inputs = await page.$$('input');
      log(`Found ${inputs.length} input fields on login page`);
      for (const inp of inputs) {
        const type = await inp.getAttribute('type');
        const name = await inp.getAttribute('name');
        const placeholder = await inp.getAttribute('placeholder');
        log(`  Input: type=${type}, name=${name}, placeholder=${placeholder}`);
      }
    }

    await page.fill('input[type="email"], input[name="email"]', EMAIL);
    await page.fill('input[type="password"], input[name="password"]', PASSWORD);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-login-filled.png'), fullPage: true });

    // Click login button
    const loginBtn = await page.$('button[type="submit"], button:has-text("Entrar"), button:has-text("Login"), button:has-text("Sign in")');
    if (loginBtn) {
      await loginBtn.click();
    } else {
      await page.click('button[type="submit"]');
    }

    // Wait for navigation after login
    await page.waitForURL('**/app**', { timeout: 15000 });
    await page.waitForTimeout(2000);

    const afterLoginUrl = page.url();
    log(`After login URL: ${afterLoginUrl}`);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-after-login.png'), fullPage: true });

    results.push({
      test: '1. Login',
      status: 'OK',
      details: `Login successful, redirected to ${afterLoginUrl}`,
      dataLoaded: true,
    });
  } catch (err) {
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-login-error.png'), fullPage: true });
    results.push({
      test: '1. Login',
      status: 'BROKEN',
      details: `Login failed: ${err.message}`,
      dataLoaded: false,
    });
    // Can't continue without login
    log('Login failed, aborting tests');
    await browser.close();
    printResults(results, consoleErrors, networkErrors);
    return;
  }

  // ==================== 2. INBOX ====================
  log('=== TEST 2: INBOX ===');
  currentPage = 'inbox';
  try {
    await page.goto(`${BASE_URL}/app/inbox`, { waitUntil: 'networkidle', timeout: 15000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-inbox-list.png'), fullPage: true });

    // Check if conversation list loaded
    const conversationItems = await page.$$('[class*="conversation"], [class*="chat-list"], [data-testid*="conversation"], li, [role="listitem"]');
    const hasConversations = conversationItems.length > 0;

    // Try to get text content to see if data loaded
    const bodyText = await page.textContent('body');
    const hasInboxContent = bodyText.includes('Inbox') || bodyText.includes('inbox') || bodyText.includes('conversa');

    log(`Inbox: ${conversationItems.length} potential conversation items found`);

    // Click on first conversation if available
    let conversationClicked = false;
    if (conversationItems.length > 2) {
      try {
        // Try clicking a conversation item
        const clickableItems = await page.$$('[class*="cursor-pointer"], [role="button"], [class*="hover"]');
        for (const item of clickableItems.slice(0, 10)) {
          const text = await item.textContent();
          if (text && text.length > 5 && !text.includes('Inbox') && !text.includes('menu')) {
            await item.click();
            await page.waitForTimeout(2000);
            conversationClicked = true;
            break;
          }
        }
      } catch (e) {
        log(`Could not click conversation: ${e.message}`);
      }
    }

    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-inbox-conversation.png'), fullPage: true });

    results.push({
      test: '2. Inbox',
      status: hasInboxContent ? 'OK' : 'PARTIAL',
      details: `Page loaded. ${conversationItems.length} list items. Conversation clicked: ${conversationClicked}`,
      dataLoaded: hasInboxContent,
    });
  } catch (err) {
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-inbox-error.png'), fullPage: true });
    results.push({
      test: '2. Inbox',
      status: 'BROKEN',
      details: `Inbox failed: ${err.message}`,
      dataLoaded: false,
    });
  }

  // ==================== 3. CRM ====================
  log('=== TEST 3: CRM ===');
  currentPage = 'crm';
  try {
    await page.goto(`${BASE_URL}/app/crm`, { waitUntil: 'networkidle', timeout: 15000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-crm.png'), fullPage: true });

    const bodyText = await page.textContent('body');
    const hasCrmContent = bodyText.includes('Pipeline') || bodyText.includes('pipeline') ||
                          bodyText.includes('Deal') || bodyText.includes('deal') ||
                          bodyText.includes('Kanban') || bodyText.includes('CRM');

    // Check for kanban columns
    const columns = await page.$$('[class*="column"], [class*="stage"], [data-testid*="column"]');
    log(`CRM: ${columns.length} potential kanban columns`);

    results.push({
      test: '3. CRM',
      status: hasCrmContent ? 'OK' : 'PARTIAL',
      details: `Page loaded. ${columns.length} potential columns. Content present: ${hasCrmContent}`,
      dataLoaded: hasCrmContent,
    });
  } catch (err) {
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-crm-error.png'), fullPage: true });
    results.push({
      test: '3. CRM',
      status: 'BROKEN',
      details: `CRM failed: ${err.message}`,
      dataLoaded: false,
    });
  }

  // ==================== 4. CONTACTS ====================
  log('=== TEST 4: CONTACTS ===');
  currentPage = 'contacts';
  try {
    await page.goto(`${BASE_URL}/app/contacts`, { waitUntil: 'networkidle', timeout: 15000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '04-contacts.png'), fullPage: true });

    const bodyText = await page.textContent('body');
    const hasContactsContent = bodyText.includes('Contato') || bodyText.includes('contato') ||
                               bodyText.includes('Contact') || bodyText.includes('contact') ||
                               bodyText.includes('Nome') || bodyText.includes('Telefone');

    // Check for table rows or contact cards
    const rows = await page.$$('tr, [class*="contact-card"], [class*="contact-item"]');
    log(`Contacts: ${rows.length} potential rows/items`);

    results.push({
      test: '4. Contacts',
      status: hasContactsContent ? 'OK' : 'PARTIAL',
      details: `Page loaded. ${rows.length} rows/items. Content present: ${hasContactsContent}`,
      dataLoaded: hasContactsContent,
    });
  } catch (err) {
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '04-contacts-error.png'), fullPage: true });
    results.push({
      test: '4. Contacts',
      status: 'BROKEN',
      details: `Contacts failed: ${err.message}`,
      dataLoaded: false,
    });
  }

  // ==================== 5. DASHBOARD ====================
  log('=== TEST 5: DASHBOARD ===');
  currentPage = 'dashboard';
  try {
    await page.goto(`${BASE_URL}/app/dashboard`, { waitUntil: 'networkidle', timeout: 15000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '05-dashboard.png'), fullPage: true });

    const bodyText = await page.textContent('body');
    const hasDashboardContent = bodyText.includes('Dashboard') || bodyText.includes('dashboard') ||
                                bodyText.includes('Total') || bodyText.includes('Deals') ||
                                bodyText.includes('Conversas') || bodyText.includes('Contatos');

    results.push({
      test: '5. Dashboard',
      status: hasDashboardContent ? 'OK' : 'PARTIAL',
      details: `Page loaded. Content present: ${hasDashboardContent}`,
      dataLoaded: hasDashboardContent,
    });
  } catch (err) {
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '05-dashboard-error.png'), fullPage: true });
    results.push({
      test: '5. Dashboard',
      status: 'BROKEN',
      details: `Dashboard failed: ${err.message}`,
      dataLoaded: false,
    });
  }

  // ==================== 6. SETTINGS ====================
  log('=== TEST 6: SETTINGS ===');
  currentPage = 'settings';
  try {
    await page.goto(`${BASE_URL}/app/settings`, { waitUntil: 'networkidle', timeout: 15000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '06-settings.png'), fullPage: true });

    const currentUrl = page.url();
    const bodyText = await page.textContent('body');
    const hasSettingsContent = bodyText.includes('Settings') || bodyText.includes('settings') ||
                               bodyText.includes('Configurac') || bodyText.includes('Equipe') ||
                               bodyText.includes('Pipeline') || bodyText.includes('Usuarios');

    // Check if redirected away (would mean auth/admin issue)
    const wasRedirected = !currentUrl.includes('/settings');

    results.push({
      test: '6. Settings (AdminRoute)',
      status: wasRedirected ? 'BROKEN' : (hasSettingsContent ? 'OK' : 'PARTIAL'),
      details: wasRedirected
        ? `Redirected away to ${currentUrl} - AdminRoute may be blocking owner`
        : `Page loaded. Content present: ${hasSettingsContent}`,
      dataLoaded: hasSettingsContent && !wasRedirected,
    });
  } catch (err) {
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '06-settings-error.png'), fullPage: true });
    results.push({
      test: '6. Settings (AdminRoute)',
      status: 'BROKEN',
      details: `Settings failed: ${err.message}`,
      dataLoaded: false,
    });
  }

  // ==================== 7. AUTOMATIONS ====================
  log('=== TEST 7: AUTOMATIONS ===');
  currentPage = 'automations';
  try {
    await page.goto(`${BASE_URL}/app/automations`, { waitUntil: 'networkidle', timeout: 15000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '07-automations.png'), fullPage: true });

    const bodyText = await page.textContent('body');
    const hasAutomationsContent = bodyText.includes('Automa') || bodyText.includes('automa') ||
                                  bodyText.includes('Workflow') || bodyText.includes('Flow');

    results.push({
      test: '7. Automations',
      status: hasAutomationsContent ? 'OK' : 'PARTIAL',
      details: `Page loaded. Content present: ${hasAutomationsContent}`,
      dataLoaded: hasAutomationsContent,
    });
  } catch (err) {
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '07-automations-error.png'), fullPage: true });
    results.push({
      test: '7. Automations',
      status: 'BROKEN',
      details: `Automations failed: ${err.message}`,
      dataLoaded: false,
    });
  }

  // ==================== 8. AI HUB ====================
  log('=== TEST 8: AI HUB ===');
  currentPage = 'ai-hub';
  try {
    await page.goto(`${BASE_URL}/app/ai-hub`, { waitUntil: 'networkidle', timeout: 15000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '08-ai-hub.png'), fullPage: true });

    const bodyText = await page.textContent('body');
    const hasAIContent = bodyText.includes('AI') || bodyText.includes('Agent') ||
                         bodyText.includes('Agente') || bodyText.includes('Intelligence') ||
                         bodyText.includes('Hub');

    results.push({
      test: '8. AI Hub',
      status: hasAIContent ? 'OK' : 'PARTIAL',
      details: `Page loaded. Content present: ${hasAIContent}`,
      dataLoaded: hasAIContent,
    });
  } catch (err) {
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '08-ai-hub-error.png'), fullPage: true });
    results.push({
      test: '8. AI Hub',
      status: 'BROKEN',
      details: `AI Hub failed: ${err.message}`,
      dataLoaded: false,
    });
  }

  // ==================== 9. CAMPAIGNS ====================
  log('=== TEST 9: CAMPAIGNS ===');
  currentPage = 'campaigns';
  try {
    await page.goto(`${BASE_URL}/app/campaigns`, { waitUntil: 'networkidle', timeout: 15000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '09-campaigns.png'), fullPage: true });

    const bodyText = await page.textContent('body');
    const hasCampaignsContent = bodyText.includes('Campanha') || bodyText.includes('campanha') ||
                                bodyText.includes('Campaign') || bodyText.includes('campaign');

    results.push({
      test: '9. Campaigns',
      status: hasCampaignsContent ? 'OK' : 'PARTIAL',
      details: `Page loaded. Content present: ${hasCampaignsContent}`,
      dataLoaded: hasCampaignsContent,
    });
  } catch (err) {
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '09-campaigns-error.png'), fullPage: true });
    results.push({
      test: '9. Campaigns',
      status: 'BROKEN',
      details: `Campaigns failed: ${err.message}`,
      dataLoaded: false,
    });
  }

  // ==================== 10. CHANNELS ====================
  log('=== TEST 10: CHANNELS ===');
  currentPage = 'channels';
  try {
    await page.goto(`${BASE_URL}/app/channels`, { waitUntil: 'networkidle', timeout: 15000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '10-channels.png'), fullPage: true });

    const bodyText = await page.textContent('body');
    const hasChannelsContent = bodyText.includes('Canal') || bodyText.includes('canal') ||
                               bodyText.includes('Channel') || bodyText.includes('channel') ||
                               bodyText.includes('WhatsApp') || bodyText.includes('Instagram');

    results.push({
      test: '10. Channels',
      status: hasChannelsContent ? 'OK' : 'PARTIAL',
      details: `Page loaded. Content present: ${hasChannelsContent}`,
      dataLoaded: hasChannelsContent,
    });
  } catch (err) {
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '10-channels-error.png'), fullPage: true });
    results.push({
      test: '10. Channels',
      status: 'BROKEN',
      details: `Channels failed: ${err.message}`,
      dataLoaded: false,
    });
  }

  await browser.close();

  // ==================== PRINT RESULTS ====================
  printResults(results, consoleErrors, networkErrors);
}

function printResults(results, consoleErrors, networkErrors) {
  console.log('\n' + '='.repeat(80));
  console.log('POST-HARDENING TEST RESULTS');
  console.log('='.repeat(80));

  let okCount = 0, brokenCount = 0, partialCount = 0;

  for (const r of results) {
    const icon = r.status === 'OK' ? 'PASS' : r.status === 'BROKEN' ? 'FAIL' : 'WARN';
    console.log(`\n[${icon}] ${r.test}`);
    console.log(`  Status: ${r.status}`);
    console.log(`  Details: ${r.details}`);
    console.log(`  Data Loaded: ${r.dataLoaded ? 'Yes' : 'No'}`);

    if (r.status === 'OK') okCount++;
    else if (r.status === 'BROKEN') brokenCount++;
    else partialCount++;
  }

  console.log('\n' + '='.repeat(80));
  console.log('CONSOLE ERRORS COLLECTED');
  console.log('='.repeat(80));

  if (consoleErrors.length === 0) {
    console.log('No console errors detected.');
  } else {
    // Group by page
    const byPage = {};
    for (const err of consoleErrors) {
      if (!byPage[err.page]) byPage[err.page] = [];
      byPage[err.page].push(err.text);
    }
    for (const [pg, errs] of Object.entries(byPage)) {
      console.log(`\n  Page: ${pg} (${errs.length} errors)`);
      // Deduplicate and show unique
      const unique = [...new Set(errs)];
      for (const e of unique.slice(0, 10)) {
        console.log(`    - ${e.substring(0, 200)}`);
      }
      if (unique.length > 10) console.log(`    ... and ${unique.length - 10} more`);
    }
  }

  console.log('\n' + '='.repeat(80));
  console.log('NETWORK ERRORS (status >= 400)');
  console.log('='.repeat(80));

  if (networkErrors.length === 0) {
    console.log('No network errors detected.');
  } else {
    const byPage = {};
    for (const err of networkErrors) {
      if (!byPage[err.page]) byPage[err.page] = [];
      byPage[err.page].push(err);
    }
    for (const [pg, errs] of Object.entries(byPage)) {
      console.log(`\n  Page: ${pg} (${errs.length} errors)`);
      const unique = new Map();
      for (const e of errs) {
        const key = `${e.method} ${e.status} ${e.url}`;
        if (!unique.has(key)) unique.set(key, e);
      }
      for (const [key, e] of [...unique.entries()].slice(0, 15)) {
        // Truncate URL for readability
        const shortUrl = e.url.length > 120 ? e.url.substring(0, 120) + '...' : e.url;
        console.log(`    [${e.status}] ${e.method} ${shortUrl}`);
      }
      if (unique.size > 15) console.log(`    ... and ${unique.size - 15} more`);
    }
  }

  console.log('\n' + '='.repeat(80));
  console.log('SUMMARY');
  console.log('='.repeat(80));
  console.log(`Total tests: ${results.length}`);
  console.log(`OK: ${okCount} | BROKEN: ${brokenCount} | PARTIAL: ${partialCount}`);
  console.log(`Console errors: ${consoleErrors.length}`);
  console.log(`Network errors (>=400): ${networkErrors.length}`);
  console.log(`Evidence directory: ${EVIDENCE_DIR}`);
  console.log('='.repeat(80));
}

run().catch(err => {
  console.error('FATAL ERROR:', err);
  process.exit(1);
});
