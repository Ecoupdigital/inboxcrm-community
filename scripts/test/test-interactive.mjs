import { chromium } from 'playwright';
import { BASE_URL, E2E_EMAIL, E2E_PASSWORD, assertAuthEnv } from './auth-env.mjs';

async function testInteractive() {
  assertAuthEnv();
  console.log('🚀 Iniciando teste interativo com Playwright Inspector...\n');

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    // 1. Navegar para a aplicação
    console.log(`📍 Navegando para ${BASE_URL}/app/automations...`);
    await page.goto(`${BASE_URL}/app/automations`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);

    // 2. Verificar se precisa fazer login
    const emailInput = page.locator('input[type="email"]');
    const isLoginPage = await emailInput.count() > 0;

    if (isLoginPage) {
      console.log('🔐 Fazendo login automático...');

      await emailInput.fill(E2E_EMAIL);
      await page.waitForTimeout(500);

      const passwordInput = page.locator('input[type="password"]');
      await passwordInput.fill(E2E_PASSWORD);
      await page.waitForTimeout(500);

      const loginButton = page.locator('button:has-text("Entrar"), button[type="submit"]').first();

      await loginButton.click();

      // Aguardar navegação (aceita qualquer URL com /app)
      await page.waitForURL(/\/app/, { timeout: 10000 });

      console.log('✅ Login realizado com sucesso!\n');

      // Navegar para automações após login
      await page.goto(`${BASE_URL}/app/automations`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(2000);
    }

    console.log('✅ Página de automações carregada!\n');
    console.log('🎮 ABRINDO PLAYWRIGHT INSPECTOR...\n');
    console.log('📖 Instruções:');
    console.log('  1. Use o Inspector para controlar o navegador');
    console.log('  2. Clique em "Resume" ou pressione F8 para continuar cada passo');
    console.log('  3. O Inspector gera código automaticamente');
    console.log('  4. Feche o Inspector para encerrar\n');

    // Tirar screenshot inicial
    await page.screenshot({ path: 'screenshots/step-1-automations-list.png', fullPage: true });
    console.log('📸 Screenshot inicial: screenshots/step-1-automations-list.png\n');

    // PAUSAR AQUI - Abre o Playwright Inspector
    await page.pause();

    // A partir daqui, você controla interativamente no Inspector
    // Quando clicar em "Resume", continua

    console.log('\n✅ Sessão interativa encerrada');

  } catch (error) {
    console.error('\n❌ Erro:', error.message);
    await page.screenshot({ path: 'screenshots/error.png', fullPage: true });
  } finally {
    console.log('\n👋 Fechando navegador...');
    await browser.close();
  }
}

testInteractive().catch(console.error);
