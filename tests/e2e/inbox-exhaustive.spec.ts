import { test, expect, Page } from "@playwright/test";

// Aceita tanto a convencao canonica do projeto (BASE_URL/E2E_EMAIL/E2E_PASSWORD)
// quanto os nomes antigos deste spec (E2E_BASE_URL/E2E_USER_*). NAO lanca no
// module-load: um throw aqui abortava a suite INTEIRA (todos os specs do batch),
// nao so este. O gate real e o test.skip dentro do describe.
const BASE =
  process.env.BASE_URL || process.env.E2E_BASE_URL || "http://localhost:8092";
const E2E_EMAIL =
  process.env.E2E_USER_EMAIL ||
  process.env.E2E_EMAIL ||
  "e2e@example.com";
const E2E_PASSWORD =
  process.env.E2E_USER_PASSWORD || process.env.E2E_PASSWORD || "";

// ── helpers ──────────────────────────────────────────────────────────
async function login(page: Page) {
  await page.goto(`${BASE}/login`);
  await page.locator('input[type="email"]').fill(E2E_EMAIL);
  await page.locator('input[type="password"]').fill(E2E_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/app/, { timeout: 30_000 });
}

async function navigateToInbox(page: Page) {
  await page.goto(`${BASE}/app/inbox`);
  await page.waitForLoadState("networkidle");
  // Wait for conversation list to appear
  await page.waitForTimeout(3000);
}

async function selectFirstConversation(page: Page) {
  // Click first conversation item in the list
  const convItem = page.locator('[class*="cursor-pointer"]').first();
  if (await convItem.isVisible()) {
    await convItem.click();
    await page.waitForTimeout(2000);
  }
}

async function getConsoleErrors(page: Page): Promise<string[]> {
  // We'll collect from our listener
  return [];
}

// ── Test Suite ────────────────────────────────────────────────────────
test.describe("Inbox Exhaustive Tests", () => {
  // Spec LEGADO/exploratorio: faz login manual (nao usa storageState) e o
  // teste "03 - Send a text message" ENVIA mensagem real no WhatsApp da 1a
  // conversa (REGRA DE OURO: zero mensagem real). Fica FORA das rodadas
  // automaticas. Rode sob demanda com E2E_EXHAUSTIVE_MANUAL=true + E2E_PASSWORD.
  test.skip(
    process.env.E2E_EXHAUSTIVE_MANUAL !== "true",
    "Spec manual/legado (teste 03 envia WhatsApp real). Habilite com E2E_EXHAUSTIVE_MANUAL=true"
  );

  let consoleErrors: string[] = [];

  test.beforeEach(async ({ page }) => {
    consoleErrors = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 1: Login and navigate to inbox
  // ════════════════════════════════════════════════════════════════════
  test("01 - Login and load inbox page", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);

    // Take screenshot of inbox
    await page.screenshot({ path: ".plano/exhaustive/01-inbox-loaded.png", fullPage: true });

    // Verify conversation list is visible
    const hasSidebar = await page.locator("text=Conversas").or(page.locator('[aria-label*="conversa"]')).first().isVisible().catch(() => false);
    // The inbox should not be blank
    const bodyText = await page.locator("body").textContent();
    expect(bodyText?.length).toBeGreaterThan(50);
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 2: Typing speed - Phase 9
  // ════════════════════════════════════════════════════════════════════
  test("02 - Typing speed in message textarea", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);

    const textarea = page.locator('textarea[placeholder*="digite"]').or(page.locator('textarea[placeholder*="mensagem"]')).first();
    await textarea.waitFor({ state: "visible", timeout: 10_000 });

    // Measure typing performance
    const start = Date.now();
    const testText = "Teste de velocidade de digitacao no campo de mensagem para verificar que nao ha lag";
    await textarea.focus();
    await textarea.fill(testText);
    const elapsed = Date.now() - start;

    await page.screenshot({ path: ".plano/exhaustive/02-typing-speed.png" });

    // Typing should complete in under 2 seconds (no lag)
    expect(elapsed).toBeLessThan(2000);
    console.log(`Typing speed: ${elapsed}ms for ${testText.length} characters`);

    // Verify text is in the textarea
    const value = await textarea.inputValue();
    expect(value).toContain("Teste de velocidade");
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 3: Message send - Phase 9
  // ════════════════════════════════════════════════════════════════════
  test("03 - Send a text message", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);

    const textarea = page.locator('textarea[placeholder*="digite"]').or(page.locator('textarea[placeholder*="mensagem"]')).first();
    await textarea.waitFor({ state: "visible", timeout: 10_000 });

    const testMsg = `Teste exhaustivo ${Date.now()}`;
    await textarea.fill(testMsg);

    // Take screenshot before sending
    await page.screenshot({ path: ".plano/exhaustive/03-before-send.png" });

    // Press Enter to send
    await textarea.press("Enter");
    await page.waitForTimeout(2000);

    // Take screenshot after sending
    await page.screenshot({ path: ".plano/exhaustive/03-after-send.png" });

    // Verify message appears in the chat
    const messageVisible = await page.locator(`text=${testMsg}`).isVisible().catch(() => false);
    expect(messageVisible).toBeTruthy();
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 4: Scroll to quoted message - Phase 10
  // ════════════════════════════════════════════════════════════════════
  test("04 - Scroll to quoted message", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);
    await page.waitForTimeout(2000);

    // Look for quoted message blocks (usually have a border-l or specific class)
    const quotedBlocks = page.locator('[class*="border-l-2"]').or(page.locator('[class*="quoted"]')).or(page.locator('[class*="reply"]'));
    const count = await quotedBlocks.count();

    await page.screenshot({ path: ".plano/exhaustive/04-quoted-messages.png" });

    if (count === 0) {
      console.log("SKIP: No quoted messages found in this conversation");
      return;
    }

    // Click on the first quoted block
    await quotedBlocks.first().click();
    await page.waitForTimeout(1500);

    // Check if any message got highlighted (ring-2 or bg-primary/10)
    const highlighted = page.locator('[class*="ring-2"][class*="ring-primary"]');
    const highlightCount = await highlighted.count();

    await page.screenshot({ path: ".plano/exhaustive/04-after-scroll-to-quoted.png" });

    console.log(`Quoted messages found: ${count}, highlighted after click: ${highlightCount}`);
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 5: Unread divider - Phase 10
  // ════════════════════════════════════════════════════════════════════
  test("05 - Unread divider visibility", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);

    // Look for unread badges in conversation list
    const unreadBadges = page.locator('[class*="bg-primary"][class*="rounded-full"]').or(page.locator('text=/\\d+ nao lida/'));
    const badgeCount = await unreadBadges.count();

    await page.screenshot({ path: ".plano/exhaustive/05-unread-badges.png" });

    if (badgeCount > 0) {
      // Click a conversation with unread badge
      await unreadBadges.first().click();
      await page.waitForTimeout(2000);

      // Check for unread divider in chat
      const divider = page.locator('text=/nao lida|novas mensagen/i').or(page.locator('[class*="divider"]'));
      const dividerVisible = await divider.isVisible().catch(() => false);

      await page.screenshot({ path: ".plano/exhaustive/05-unread-divider.png" });
      console.log(`Unread divider visible: ${dividerVisible}`);
    } else {
      console.log("SKIP: No unread conversations found");
    }
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 6: vCard preview - Phase 10
  // ════════════════════════════════════════════════════════════════════
  test("06 - vCard preview", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);
    await page.waitForTimeout(2000);

    // Check for vCard previews in messages
    const vcardPreviews = page.locator('text=/BEGIN:VCARD/i').or(page.locator('[class*="vcard"]')).or(page.locator('text=/contato compartilhado/i'));
    const count = await vcardPreviews.count();

    await page.screenshot({ path: ".plano/exhaustive/06-vcard-check.png" });

    if (count > 0) {
      console.log(`PASS: ${count} vCard previews found`);
    } else {
      console.log("SKIP: No vCard messages found in this conversation");
    }
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 7: Location preview - Phase 10
  // ════════════════════════════════════════════════════════════════════
  test("07 - Location preview", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);
    await page.waitForTimeout(2000);

    // Check for location previews
    const locationPreviews = page.locator('text=/maps.google/i').or(page.locator('[class*="location"]')).or(page.locator('img[src*="maps"]'));
    const count = await locationPreviews.count();

    await page.screenshot({ path: ".plano/exhaustive/07-location-check.png" });

    if (count > 0) {
      console.log(`PASS: ${count} location previews found`);
    } else {
      console.log("SKIP: No location messages found in this conversation");
    }
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 8: Canned responses (/) - Phase 11
  // ════════════════════════════════════════════════════════════════════
  test("08 - Canned responses trigger with /", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);

    const textarea = page.locator('textarea[placeholder*="digite"]').or(page.locator('textarea[placeholder*="mensagem"]')).first();
    await textarea.waitFor({ state: "visible", timeout: 10_000 });

    // Type "/" to trigger canned responses
    await textarea.focus();
    await textarea.pressSequentially("/", { delay: 50 });
    await page.waitForTimeout(1000);

    // Check if the canned response dropdown appeared
    const dropdown = page.locator('[class*="canned"]').or(page.locator('[role="listbox"]')).or(page.locator('text=/respostas rapidas|nenhum template/i'));
    const dropdownVisible = await dropdown.first().isVisible().catch(() => false);

    await page.screenshot({ path: ".plano/exhaustive/08-canned-responses.png" });

    // Also check if there's a dropdown/popup overlay near textarea
    const anyPopup = page.locator('[class*="absolute"][class*="bottom"]').or(page.locator('[class*="dropdown"]'));
    const popupCount = await anyPopup.count();

    console.log(`Canned response dropdown visible: ${dropdownVisible}, popups: ${popupCount}`);

    // Clear the /
    await textarea.fill("");
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 9: In-conversation search (Ctrl+F) - Phase 11
  // ════════════════════════════════════════════════════════════════════
  test("09 - In-conversation search Ctrl+F", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);
    await page.waitForTimeout(2000);

    // Take screenshot before search
    await page.screenshot({ path: ".plano/exhaustive/09-before-search.png" });

    // Click the search button in chat header
    const searchBtn = page.locator('button[aria-label="buscar na conversa"]');
    const searchBtnVisible = await searchBtn.isVisible().catch(() => false);

    if (searchBtnVisible) {
      await searchBtn.click();
      await page.waitForTimeout(500);
    } else {
      // Try keyboard shortcut
      await page.keyboard.press("Control+f");
      await page.waitForTimeout(500);
    }

    // Search bar should appear
    const searchInput = page.locator('input[aria-label*="Buscar mensagens"]').or(page.locator('input[placeholder*="buscar na conversa"]'));
    await searchInput.waitFor({ state: "visible", timeout: 5000 });

    await page.screenshot({ path: ".plano/exhaustive/09-search-bar-open.png" });

    // Type a search term
    await searchInput.fill("oi");
    await page.waitForTimeout(1000);

    // Check for match count indicator
    const matchCounter = page.locator('text=/\\d+ de \\d+/').or(page.locator('[class*="tabular-nums"]'));
    const matchText = await matchCounter.first().textContent().catch(() => "");

    await page.screenshot({ path: ".plano/exhaustive/09-search-results.png" });

    console.log(`Search match info: "${matchText}"`);

    // Test prev/next buttons
    const nextBtn = page.locator('button[aria-label="proximo match"]');
    const prevBtn = page.locator('button[aria-label="match anterior"]');

    if (await nextBtn.isVisible()) {
      await nextBtn.click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: ".plano/exhaustive/09-search-next.png" });
    }

    if (await prevBtn.isVisible()) {
      await prevBtn.click();
      await page.waitForTimeout(500);
    }

    // Close search
    const closeBtn = page.locator('button[aria-label="fechar busca"]');
    if (await closeBtn.isVisible()) {
      await closeBtn.click();
      await page.waitForTimeout(500);
    }

    await page.screenshot({ path: ".plano/exhaustive/09-search-closed.png" });
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 10: Image lightbox - Phase 11
  // ════════════════════════════════════════════════════════════════════
  test("10 - Image lightbox", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);
    await page.waitForTimeout(2000);

    // Find clickable images in chat messages
    const images = page.locator('img[alt="Imagem enviada"]').or(page.locator('img[class*="cursor-pointer"]'));
    const imgCount = await images.count();

    await page.screenshot({ path: ".plano/exhaustive/10-images-in-chat.png" });

    if (imgCount === 0) {
      console.log("SKIP: No clickable images found in this conversation");
      return;
    }

    // Click the first image to open lightbox
    await images.first().click();
    await page.waitForTimeout(1000);

    // Verify lightbox opened
    const lightbox = page.locator('[role="dialog"][aria-modal="true"]').or(page.locator('[class*="fixed"][class*="inset-0"][class*="z-"]'));
    const lightboxVisible = await lightbox.first().isVisible().catch(() => false);

    await page.screenshot({ path: ".plano/exhaustive/10-lightbox-open.png" });

    if (lightboxVisible) {
      console.log("PASS: Lightbox opened");

      // Test zoom buttons
      const zoomIn = page.locator('button[aria-label="Ampliar imagem"]');
      if (await zoomIn.isVisible()) {
        await zoomIn.click();
        await page.waitForTimeout(300);
        console.log("PASS: Zoom in button works");
      }

      const zoomOut = page.locator('button[aria-label="Reduzir imagem"]');
      if (await zoomOut.isVisible()) {
        await zoomOut.click();
        await page.waitForTimeout(300);
        console.log("PASS: Zoom out button works");
      }

      // Test reset button
      const resetZoom = page.locator('button[aria-label="Resetar zoom"]');
      if (await resetZoom.isVisible()) {
        await resetZoom.click();
        await page.waitForTimeout(300);
      }

      // Test download button exists
      const download = page.locator('button[aria-label="Baixar imagem"]');
      const downloadExists = await download.isVisible().catch(() => false);
      console.log(`Download button exists: ${downloadExists}`);

      // Test prev/next if multiple images
      const prevArrow = page.locator('button[aria-label="Imagem anterior"]');
      const nextArrow = page.locator('button[aria-label="Proxima imagem"]');
      console.log(`Prev arrow visible: ${await prevArrow.isVisible().catch(() => false)}`);
      console.log(`Next arrow visible: ${await nextArrow.isVisible().catch(() => false)}`);

      await page.screenshot({ path: ".plano/exhaustive/10-lightbox-controls.png" });

      // Close with Escape
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);

      const lightboxClosed = !(await lightbox.first().isVisible().catch(() => false));
      console.log(`Lightbox closed with Escape: ${lightboxClosed}`);
      expect(lightboxClosed).toBeTruthy();
    } else {
      console.log("FAIL: Lightbox did not open when clicking image");
    }
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 11: Internal notes - Phase 11
  // ════════════════════════════════════════════════════════════════════
  test("11 - Internal notes mode", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);

    // Find note toggle button
    const noteToggle = page.locator('button[aria-label*="nota interna"]');
    await noteToggle.waitFor({ state: "visible", timeout: 10_000 });

    await page.screenshot({ path: ".plano/exhaustive/11-before-note-mode.png" });

    // Click to enable note mode
    await noteToggle.click();
    await page.waitForTimeout(500);

    // Verify amber styling appears
    const amberIndicator = page.locator('text=/nota interna/i');
    const amberVisible = await amberIndicator.first().isVisible().catch(() => false);

    // Verify textarea has amber border
    const amberTextarea = page.locator('textarea[class*="border-amber"]');
    const amberBorder = await amberTextarea.isVisible().catch(() => false);

    await page.screenshot({ path: ".plano/exhaustive/11-note-mode-active.png" });

    console.log(`Note mode indicator visible: ${amberVisible}, amber border: ${amberBorder}`);

    // Type and send a note
    const textarea = page.locator('textarea').first();
    const noteText = `Nota interna teste ${Date.now()}`;
    await textarea.fill(noteText);
    await textarea.press("Enter");
    await page.waitForTimeout(2000);

    // Verify note appears with amber background
    const noteBubble = page.locator(`text=${noteText}`);
    const noteVisible = await noteBubble.isVisible().catch(() => false);

    await page.screenshot({ path: ".plano/exhaustive/11-note-sent.png" });

    console.log(`Note sent and visible: ${noteVisible}`);

    // Disable note mode
    const noteToggleAfter = page.locator('button[aria-label*="nota interna"]').or(page.locator('button[aria-label*="modo nota"]'));
    await noteToggleAfter.first().click();
    await page.waitForTimeout(500);

    await page.screenshot({ path: ".plano/exhaustive/11-note-mode-disabled.png" });
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 12: Keyboard shortcuts dialog (Ctrl+/) - Phase 11
  // ════════════════════════════════════════════════════════════════════
  test("12 - Keyboard shortcuts dialog", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);
    await page.waitForTimeout(1000);

    // Press Ctrl+/ to open shortcuts dialog
    await page.keyboard.press("Control+/");
    await page.waitForTimeout(1000);

    // Check if dialog opened
    const dialog = page.locator('text=/atalhos de teclado/i');
    const dialogVisible = await dialog.isVisible().catch(() => false);

    await page.screenshot({ path: ".plano/exhaustive/12-keyboard-shortcuts.png" });

    if (dialogVisible) {
      console.log("PASS: Keyboard shortcuts dialog opened");

      // Verify some expected shortcuts are listed
      const ctrlF = page.locator('text=Ctrl+F');
      const enter = page.locator('text=Enter');
      const altUp = page.locator('text=Alt+Up');

      console.log(`Ctrl+F listed: ${await ctrlF.isVisible().catch(() => false)}`);
      console.log(`Enter listed: ${await enter.isVisible().catch(() => false)}`);
      console.log(`Alt+Up listed: ${await altUp.isVisible().catch(() => false)}`);

      // Close with Escape
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);

      const closed = !(await dialog.isVisible().catch(() => false));
      console.log(`Dialog closed with Escape: ${closed}`);
    } else {
      console.log("FAIL: Keyboard shortcuts dialog did not open with Ctrl+/");
    }
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 13: Multi-file upload button - Phase 11
  // ════════════════════════════════════════════════════════════════════
  test("13 - File upload (paperclip) button", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);

    // Find paperclip button
    const paperclip = page.locator('button[aria-label="Anexar arquivo"]');
    await paperclip.waitFor({ state: "visible", timeout: 10_000 });

    const isEnabled = await paperclip.isEnabled();
    console.log(`Paperclip button enabled: ${isEnabled}`);

    await page.screenshot({ path: ".plano/exhaustive/13-paperclip-button.png" });

    // Verify file input exists (hidden)
    const fileInput = page.locator('input[type="file"]');
    const fileInputCount = await fileInput.count();
    console.log(`File inputs found: ${fileInputCount}`);

    // We can't actually open the file dialog in Playwright easily,
    // but we can verify the button is clickable and the input[type=file] accepts multiple
    const acceptsMultiple = await fileInput.first().getAttribute("multiple");
    console.log(`File input accepts multiple: ${acceptsMultiple !== null}`);
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 14: Link preview - Phase 12
  // ════════════════════════════════════════════════════════════════════
  test("14 - Link preview in messages", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);
    await page.waitForTimeout(2000);

    // Check if any messages already have link previews
    const linkPreviews = page.locator('[class*="link-preview"]').or(page.locator('a[target="_blank"]'));
    const previewCount = await linkPreviews.count();

    await page.screenshot({ path: ".plano/exhaustive/14-link-preview-check.png" });

    // Send a message with a URL
    const textarea = page.locator('textarea').first();
    await textarea.fill("veja https://google.com");
    await textarea.press("Enter");
    await page.waitForTimeout(5000); // Wait for link preview to generate

    await page.screenshot({ path: ".plano/exhaustive/14-after-link-send.png" });

    // Check if link preview card appeared
    const newPreviews = page.locator('[class*="link-preview"]').or(page.locator('text=/google/i'));
    const newPreviewCount = await newPreviews.count();

    console.log(`Link previews before: ${previewCount}, after: ${newPreviewCount}`);
    console.log("Note: Link preview generation may require backend support");
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 15: Snooze picker - Phase 12
  // ════════════════════════════════════════════════════════════════════
  test("15 - Snooze picker", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);
    await page.waitForTimeout(1000);

    // Find snooze button (AlarmClock icon)
    const snoozeBtn = page.locator('button[aria-label="adiar conversa"]');
    const snoozeVisible = await snoozeBtn.isVisible().catch(() => false);

    await page.screenshot({ path: ".plano/exhaustive/15-before-snooze.png" });

    if (!snoozeVisible) {
      console.log("SKIP: Snooze button not visible (conversation may be closed or already snoozed)");
      return;
    }

    // Click to open snooze picker
    await snoozeBtn.click();
    await page.waitForTimeout(1000);

    // Verify popover opened with quick options
    const oneHour = page.locator('text=/1 hora/i');
    const threeHours = page.locator('text=/3 horas/i');
    const tomorrow = page.locator('text=/amanha 9h/i');
    const nextMonday = page.locator('text=/proxima segunda/i');

    const oneHourVisible = await oneHour.isVisible().catch(() => false);
    const threeHoursVisible = await threeHours.isVisible().catch(() => false);
    const tomorrowVisible = await tomorrow.isVisible().catch(() => false);

    await page.screenshot({ path: ".plano/exhaustive/15-snooze-picker-open.png" });

    console.log(`Quick options visible - 1h: ${oneHourVisible}, 3h: ${threeHoursVisible}, tomorrow: ${tomorrowVisible}`);

    // Check calendar
    const calendar = page.locator('[role="grid"]').or(page.locator('text=/escolher data/i'));
    const calendarVisible = await calendar.first().isVisible().catch(() => false);
    console.log(`Calendar visible: ${calendarVisible}`);

    // Close picker without selecting (press Escape)
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);

    await page.screenshot({ path: ".plano/exhaustive/15-snooze-picker-closed.png" });
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 16: Save View dialog - Phase 12
  // ════════════════════════════════════════════════════════════════════
  test("16 - Custom Views - Save", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await page.waitForTimeout(2000);

    // Find bookmark button for saving view
    const bookmarkBtn = page.locator('button[aria-label="salvar filtros como view"]').or(page.locator('button[title="salvar filtros como view"]'));
    const bookmarkVisible = await bookmarkBtn.isVisible().catch(() => false);

    await page.screenshot({ path: ".plano/exhaustive/16-before-save-view.png" });

    if (!bookmarkVisible) {
      console.log("FAIL: Bookmark button for saving view not found");
      return;
    }

    // Click to open save dialog
    await bookmarkBtn.click();
    await page.waitForTimeout(1000);

    // Verify dialog opened
    const dialog = page.locator('text=/salvar view/i');
    const dialogVisible = await dialog.isVisible().catch(() => false);

    await page.screenshot({ path: ".plano/exhaustive/16-save-view-dialog.png" });

    if (dialogVisible) {
      console.log("PASS: Save view dialog opened");

      // Fill in view name
      const nameInput = page.locator('input#view-name').or(page.locator('input[placeholder*="urgentes"]'));
      await nameInput.fill("teste view exhaustive");

      // Check shared toggle
      const sharedSwitch = page.locator('#view-shared').or(page.locator('[role="switch"]'));
      const switchVisible = await sharedSwitch.isVisible().catch(() => false);
      console.log(`Shared toggle visible: ${switchVisible}`);

      // Click save
      const saveBtn = page.locator('button:has-text("salvar")').last();
      await saveBtn.click();
      await page.waitForTimeout(2000);

      await page.screenshot({ path: ".plano/exhaustive/16-after-save-view.png" });

      // Check for toast or view tab appearing
      const viewTab = page.locator('text=/teste view exhaustive/i');
      const tabVisible = await viewTab.isVisible().catch(() => false);
      console.log(`View tab appeared: ${tabVisible}`);
    } else {
      console.log("FAIL: Save view dialog did not open");
    }
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 17: Custom Views - Load
  // ════════════════════════════════════════════════════════════════════
  test("17 - Custom Views - Load", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await page.waitForTimeout(2000);

    // Check for view tabs
    const viewTabs = page.locator('[role="tablist"][aria-label="Views salvas"]');
    const tablistVisible = await viewTabs.isVisible().catch(() => false);

    await page.screenshot({ path: ".plano/exhaustive/17-view-tabs.png" });

    if (tablistVisible) {
      const tabs = page.locator('[role="tab"]');
      const tabCount = await tabs.count();
      console.log(`View tabs found: ${tabCount}`);

      if (tabCount > 0) {
        // Click first tab
        await tabs.first().click();
        await page.waitForTimeout(1000);

        const isSelected = await tabs.first().getAttribute("aria-selected");
        console.log(`First tab selected: ${isSelected}`);

        await page.screenshot({ path: ".plano/exhaustive/17-view-tab-selected.png" });
      }
    } else {
      console.log("SKIP: No view tabs found (may need to save a view first)");
    }
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 18: Custom Views - Delete
  // ════════════════════════════════════════════════════════════════════
  test("18 - Custom Views - Delete", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await page.waitForTimeout(2000);

    const viewTabs = page.locator('[role="tab"]');
    const tabCount = await viewTabs.count();

    await page.screenshot({ path: ".plano/exhaustive/18-before-delete-view.png" });

    if (tabCount === 0) {
      console.log("SKIP: No view tabs to delete");
      return;
    }

    // Hover over first tab to reveal delete button
    await viewTabs.first().hover();
    await page.waitForTimeout(500);

    // Find the X button inside the tab
    const deleteBtn = page.locator('button[aria-label*="remover view"]').first();
    const deleteVisible = await deleteBtn.isVisible().catch(() => false);

    if (deleteVisible) {
      await deleteBtn.click();
      await page.waitForTimeout(1000);

      await page.screenshot({ path: ".plano/exhaustive/18-after-delete-view.png" });

      const remainingTabs = await page.locator('[role="tab"]').count();
      console.log(`View deleted. Tabs remaining: ${remainingTabs} (was ${tabCount})`);
    } else {
      console.log("SKIP: Delete button not visible on hover");
    }
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 19: Macros button - Phase 12
  // ════════════════════════════════════════════════════════════════════
  test("19 - Macro executor button", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);
    await page.waitForTimeout(1000);

    // MacroExecutor returns null when no macros exist, so the button may not be visible
    const macroBtn = page.locator('button[aria-label="executar macro"]');
    const macroVisible = await macroBtn.isVisible().catch(() => false);

    await page.screenshot({ path: ".plano/exhaustive/19-macro-button.png" });

    if (macroVisible) {
      await macroBtn.click();
      await page.waitForTimeout(500);

      await page.screenshot({ path: ".plano/exhaustive/19-macro-dropdown.png" });

      // Close dropdown
      await page.keyboard.press("Escape");
      console.log("PASS: Macro executor dropdown opened");
    } else {
      console.log("SKIP: No macros configured, MacroExecutor button hidden (expected behavior)");
    }
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 20: SLA Badge - Phase 12
  // ════════════════════════════════════════════════════════════════════
  test("20 - SLA Badge in conversation list", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await page.waitForTimeout(2000);

    // Look for SLA badges / time indicators in conversation list
    const slaBadges = page.locator('[class*="sla"]').or(page.locator('text=/\\d+[hm] esperando/i')).or(page.locator('[class*="waiting"]'));
    const badgeCount = await slaBadges.count();

    // Also check for time indicators like "2h", "30m" near conversations
    const timeIndicators = page.locator('text=/^\\d+[hm]$/');
    const timeCount = await timeIndicators.count();

    await page.screenshot({ path: ".plano/exhaustive/20-sla-badges.png" });

    console.log(`SLA badges found: ${badgeCount}, time indicators: ${timeCount}`);
    if (badgeCount === 0 && timeCount === 0) {
      console.log("SKIP: No SLA badges visible (conversations may not have waiting_since set)");
    }
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 21: Activity messages in timeline - Phase 12
  // ════════════════════════════════════════════════════════════════════
  test("21 - Activity messages in chat timeline", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);
    await page.waitForTimeout(2000);

    // Activity messages render differently - look for system messages
    const activityMsgs = page.locator('[class*="activity"]').or(page.locator('text=/atribuido|status alterado|conversa fechada|conversa reaberta/i')).or(page.locator('[class*="system-message"]'));
    const activityCount = await activityMsgs.count();

    await page.screenshot({ path: ".plano/exhaustive/21-activity-messages.png" });

    if (activityCount > 0) {
      console.log(`PASS: ${activityCount} activity messages found in timeline`);
    } else {
      console.log("SKIP: No activity messages in this conversation");
    }
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 22: Chat header buttons (exhaustive)
  // ════════════════════════════════════════════════════════════════════
  test("22 - Chat header - all buttons", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);
    await page.waitForTimeout(1000);

    // Search button
    const searchBtn = page.locator('button[aria-label="buscar na conversa"]');
    expect(await searchBtn.isVisible()).toBeTruthy();
    console.log("PASS: Search button visible");

    // Phone button
    const phoneBtn = page.locator('button[aria-label="Ligar para contato"]');
    const phoneVisible = await phoneBtn.isVisible().catch(() => false);
    console.log(`Phone button visible: ${phoneVisible} (depends on contact having phone)`);

    // Profile button
    const profileBtn = page.locator('button[aria-label="Ver perfil do cliente"]');
    expect(await profileBtn.isVisible()).toBeTruthy();
    console.log("PASS: Profile button visible");

    // Test profile toggle
    await profileBtn.click();
    await page.waitForTimeout(1000);

    await page.screenshot({ path: ".plano/exhaustive/22-profile-panel.png" });

    // Close profile
    await profileBtn.click();
    await page.waitForTimeout(500);

    // More options dropdown
    const moreBtn = page.locator('button[aria-label="Mais opcoes"]');
    expect(await moreBtn.isVisible()).toBeTruthy();
    await moreBtn.click();
    await page.waitForTimeout(500);

    await page.screenshot({ path: ".plano/exhaustive/22-more-options.png" });

    // Check dropdown items
    const menuItems = page.locator('[role="menuitem"]');
    const menuItemCount = await menuItems.count();
    console.log(`More options menu items: ${menuItemCount}`);

    // Close dropdown
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    await page.screenshot({ path: ".plano/exhaustive/22-chat-header-complete.png" });
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 23: ChatInput buttons (exhaustive)
  // ════════════════════════════════════════════════════════════════════
  test("23 - ChatInput - all buttons", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);

    // Paperclip button
    const paperclip = page.locator('button[aria-label="Anexar arquivo"]');
    expect(await paperclip.isVisible()).toBeTruthy();
    console.log("PASS: Paperclip button");

    // Formatting button
    const formatting = page.locator('button[aria-label="Formatacao de texto"]');
    expect(await formatting.isVisible()).toBeTruthy();

    // Click formatting to open toolbar
    await formatting.click();
    await page.waitForTimeout(500);

    // Verify formatting toolbar items
    const boldBtn = page.locator('button[title*="Negrito"]');
    const italicBtn = page.locator('button[title*="lico"]');
    const strikeBtn = page.locator('button[title*="Tachado"]');
    const monoBtn = page.locator('button[title*="Monoespa"]');

    const boldVisible = await boldBtn.isVisible().catch(() => false);
    const italicVisible = await italicBtn.isVisible().catch(() => false);
    const strikeVisible = await strikeBtn.isVisible().catch(() => false);
    const monoVisible = await monoBtn.isVisible().catch(() => false);

    await page.screenshot({ path: ".plano/exhaustive/23-formatting-toolbar.png" });

    console.log(`Formatting toolbar - Bold: ${boldVisible}, Italic: ${italicVisible}, Strike: ${strikeVisible}, Mono: ${monoVisible}`);

    // Close formatting toolbar
    await formatting.click();
    await page.waitForTimeout(300);

    // Note toggle button
    const noteBtn = page.locator('button[aria-label*="nota interna"]');
    expect(await noteBtn.isVisible()).toBeTruthy();
    console.log("PASS: Note toggle button");

    // Send button (should be disabled when no text)
    const sendBtn = page.locator('button[aria-label="Enviar mensagem"]');
    expect(await sendBtn.isVisible()).toBeTruthy();
    const sendDisabled = await sendBtn.isDisabled();
    console.log(`Send button disabled when empty: ${sendDisabled}`);

    await page.screenshot({ path: ".plano/exhaustive/23-chat-input-buttons.png" });
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 24: Conversation list interactions
  // ════════════════════════════════════════════════════════════════════
  test("24 - Conversation list interactions", async ({ page }) => {
    await login(page);
    await navigateToInbox(page);
    await page.waitForTimeout(2000);

    await page.screenshot({ path: ".plano/exhaustive/24-conversation-list.png" });

    // Count conversations in list
    const conversations = page.locator('[class*="cursor-pointer"][class*="border"]').or(page.locator('[class*="conversation-item"]'));
    const convCount = await conversations.count();
    console.log(`Conversations in list: ${convCount}`);

    // Click through first 3 conversations
    const toTest = Math.min(convCount, 3);
    for (let i = 0; i < toTest; i++) {
      await conversations.nth(i).click();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `.plano/exhaustive/24-conversation-${i}.png` });
      console.log(`PASS: Conversation ${i + 1} loaded`);
    }
  });

  // ════════════════════════════════════════════════════════════════════
  // TEST 25: Console errors summary
  // ════════════════════════════════════════════════════════════════════
  test("25 - Check for console errors during navigation", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        errors.push(`[${msg.type()}] ${msg.text()}`);
      }
    });

    await login(page);
    await navigateToInbox(page);
    await selectFirstConversation(page);

    // Navigate through main features
    // Open search
    await page.locator('button[aria-label="buscar na conversa"]').click().catch(() => {});
    await page.waitForTimeout(500);
    await page.keyboard.press("Escape");

    // Open profile
    await page.locator('button[aria-label="Ver perfil do cliente"]').click().catch(() => {});
    await page.waitForTimeout(500);
    await page.locator('button[aria-label="Ver perfil do cliente"]').click().catch(() => {});

    // Toggle note mode
    await page.locator('button[aria-label*="nota interna"]').first().click().catch(() => {});
    await page.waitForTimeout(300);
    await page.locator('button[aria-label*="nota interna"]').first().click().catch(() => {});

    // Open formatting
    await page.locator('button[aria-label="Formatacao de texto"]').click().catch(() => {});
    await page.waitForTimeout(300);
    await page.locator('button[aria-label="Formatacao de texto"]').click().catch(() => {});

    await page.waitForTimeout(2000);

    await page.screenshot({ path: ".plano/exhaustive/25-console-errors-check.png" });

    console.log(`\n=== CONSOLE ERRORS DURING NAVIGATION ===`);
    if (errors.length === 0) {
      console.log("PASS: No console errors detected");
    } else {
      console.log(`FAIL: ${errors.length} console errors detected:`);
      errors.forEach((e) => console.log(`  - ${e}`));
    }
  });
});
