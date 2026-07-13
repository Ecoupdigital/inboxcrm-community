import { chromium } from 'playwright';
import repl from 'repl';
import { BASE_URL, E2E_EMAIL, E2E_PASSWORD, assertAuthEnv } from './auth-env.mjs';

assertAuthEnv();

console.log('🚀 Iniciando Playwright REPL...\n');

// Lançar navegador
const browser = await chromium.launch({ headless: false });
const context = await browser.newContext();
const page = await context.newPage();

console.log('✅ Navegador aberto!\n');
console.log(`📍 Navegando para ${BASE_URL}/app/automations...\n`);

// Navegar para a aplicação
await page.goto(`${BASE_URL}/app/automations`);
await page.waitForLoadState('networkidle');
await page.waitForTimeout(2000);

// Verificar se precisa fazer login
const emailInput = page.locator('input[type="email"]');
const isLoginPage = await emailInput.count() > 0;

if (isLoginPage) {
  console.log('🔐 Fazendo login...');
  await emailInput.fill(E2E_EMAIL);
  const passwordInput = page.locator('input[type="password"]');
  await passwordInput.fill(E2E_PASSWORD);
  const loginButton = page.locator('button:has-text("Entrar"), button[type="submit"]').first();

  await Promise.all([
    page.waitForURL('**/app/**', { timeout: 10000 }),
    loginButton.click()
  ]);

  console.log('✅ Login realizado!\n');

  // Navegar para automações
  await page.goto(`${BASE_URL}/app/automations`);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);
}

console.log('✅ Pronto! Você pode usar os seguintes objetos:');
console.log('  - page: controle da página');
console.log('  - browser: instância do navegador');
console.log('  - context: contexto do navegador\n');
console.log('Exemplos de comandos:');
console.log('  await page.screenshot({ path: "test.png" })');
console.log('  await page.locator("button").count()');
console.log('  await page.click("button:has-text(\\"Nova Automação\\")")');
console.log('\nDigite .exit para sair\n');

// Iniciar REPL
const replServer = repl.start({
  prompt: 'playwright> ',
  useColors: true,
  ignoreUndefined: true
});

// Disponibilizar objetos no contexto do REPL
replServer.context.page = page;
replServer.context.browser = browser;
replServer.context.context = context;

// Cleanup ao sair
replServer.on('exit', async () => {
  console.log('\n👋 Fechando navegador...');
  await browser.close();
  process.exit(0);
});
