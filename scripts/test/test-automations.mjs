import { chromium } from 'playwright';
import { BASE_URL, E2E_EMAIL, E2E_PASSWORD, assertAuthEnv } from './auth-env.mjs';

async function testAutomations() {
  assertAuthEnv();
  console.log('🚀 Iniciando testes das automações...\n');

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    // 1. Navegar diretamente para a página de automações (vai redirecionar para login se necessário)
    console.log(`📍 Navegando para ${BASE_URL}/app/automations...`);
    await page.goto(`${BASE_URL}/app/automations`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);

    // 2. Verificar se está na página de login
    const emailInput = page.locator('input[type="email"]');
    const isLoginPage = await emailInput.count() > 0;

    if (isLoginPage) {
      console.log('🔐 Página de login detectada - fazendo login automático...');

      // Preencher email
      await emailInput.fill(E2E_EMAIL);
      await page.waitForTimeout(500);
      console.log('  ✓ Email preenchido');

      // Preencher senha
      const passwordInput = page.locator('input[type="password"]');
      await passwordInput.fill(E2E_PASSWORD);
      await page.waitForTimeout(500);
      console.log('  ✓ Senha preenchida');

      // Clicar no botão de login
      const loginButton = page.locator('button:has-text("Entrar"), button[type="submit"]').first();
      console.log('  ✓ Clicando no botão de login...');

      // Aguardar navegação após login
      try {
        await Promise.all([
          page.waitForURL('**/app/**', { timeout: 10000 }),
          loginButton.click()
        ]);
        console.log('✅ Login realizado com sucesso!\n');
      } catch (error) {
        console.log('⚠️  Tentando aguardar mais tempo para login...');
        await page.waitForTimeout(3000);

        // Verificar se realmente logou
        const currentUrl = page.url();
        if (currentUrl.includes('/app')) {
          console.log('✅ Login realizado com sucesso!\n');
        } else {
          console.error('❌ Login parece ter falhado - URL atual:', currentUrl);
          await page.screenshot({ path: 'screenshots/login-error.png', fullPage: true });
          throw new Error('Falha no login');
        }
      }

      // Aguardar página carregar após login
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(2000);

      // Navegar para automações após login
      console.log('📍 Navegando para /app/automations...');
      await page.goto(`${BASE_URL}/app/automations`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(2000);
    }

    console.log('✅ Página de automações carregada\n');

    // 4. Tirar screenshot da lista de automações
    await page.screenshot({ path: 'screenshots/automations-list.png', fullPage: true });
    console.log('📸 Screenshot salvo: screenshots/automations-list.png\n');

    // 5. Verificar se existem automações
    const automationCards = await page.locator('[class*="border"][class*="rounded"]').count();
    console.log(`📊 Automações encontradas: ${automationCards}\n`);

    // 6. Se existir automação, clicar nela para abrir o editor
    if (automationCards > 0) {
      console.log('📝 Clicando na automação existente para abrir o editor...');
      const firstAutomation = page.locator('[class*="border"][class*="rounded"]').first();
      await firstAutomation.click();
      await page.waitForTimeout(2000);

    } else {
      console.log('⚠️  Nenhuma automação encontrada para testar\n');
    }

    // 7. Verificar se está no editor de automação
    const isEditorPage = await page.url().includes('/app/automations/');
    if (isEditorPage) {
      console.log('📐 Editor de automação carregado');

      // Screenshot do editor
      await page.screenshot({ path: 'screenshots/automation-editor.png', fullPage: true });
      console.log('📸 Screenshot salvo: screenshots/automation-editor.png\n');

      // 8. Testar drag and drop de nós
      console.log('🎯 Testando drag & drop de nós...');

      // Localizar um nó na sidebar (ex: "Enviar Mensagem")
      const sidebarNode = page.locator('.automation-sidebar .node-catalog-item, [draggable="true"]').first();
      if (await sidebarNode.count() > 0) {
        const canvas = page.locator('.react-flow, .automation-canvas').first();
        if (await canvas.count() > 0) {
          console.log('  → Arrastando nó para o canvas...');

          const nodeBox = await sidebarNode.boundingBox();
          const canvasBox = await canvas.boundingBox();

          if (nodeBox && canvasBox) {
            await page.mouse.move(nodeBox.x + nodeBox.width / 2, nodeBox.y + nodeBox.height / 2);
            await page.mouse.down();
            await page.mouse.move(canvasBox.x + 400, canvasBox.y + 200, { steps: 10 });
            await page.mouse.up();
            await page.waitForTimeout(1000);
            console.log('  ✅ Nó arrastado\n');
          }
        }
      }

      // 9. Tentar clicar em um nó para abrir configurações
      console.log('⚙️  Testando clique em nó para abrir configurações...');
      const canvasNode = page.locator('.react-flow__node').first();
      if (await canvasNode.count() > 0) {
        await canvasNode.click();
        await page.waitForTimeout(1000);

        // Verificar se painel de configuração abriu
        const configPanel = page.locator('.node-config-panel, text=Configurações');
        if (await configPanel.count() > 0) {
          console.log('  ✅ Painel de configuração aberto\n');
          await page.screenshot({ path: 'screenshots/node-config-panel.png', fullPage: true });
          console.log('📸 Screenshot salvo: screenshots/node-config-panel.png\n');
        }
      }

      // 10. Testar botão de "Testar"
      console.log('🧪 Testando botão "Testar"...');
      const testButton = page.locator('button:has-text("Testar")').first();
      if (await testButton.count() > 0) {
        await testButton.click();
        await page.waitForTimeout(1500);

        // Verificar se dialog de teste abriu
        const testDialog = page.locator('text=Testar Automação, text=Executar Teste').first();
        if (await testDialog.count() > 0) {
          console.log('  ✅ Dialog de teste aberto\n');
          await page.screenshot({ path: 'screenshots/test-dialog.png' });
          console.log('📸 Screenshot salvo: screenshots/test-dialog.png\n');

          // Fechar dialog
          const closeButton = page.locator('button:has-text("Fechar"), button:has-text("Cancelar")').first();
          if (await closeButton.count() > 0) {
            await closeButton.click();
            await page.waitForTimeout(500);
          }
        }
      }

      // 11. Testar menu de configurações
      console.log('⚙️  Testando menu de configurações...');
      const moreButton = page.locator('button:has-text("⋮"), button svg.lucide-more-vertical').first();
      if (await moreButton.count() > 0) {
        await moreButton.click();
        await page.waitForTimeout(500);

        const settingsOption = page.locator('text=Configurações').first();
        if (await settingsOption.count() > 0) {
          await settingsOption.click();
          await page.waitForTimeout(1500);

          const settingsDialog = page.locator('text=Configurações da Automação').first();
          if (await settingsDialog.count() > 0) {
            console.log('  ✅ Dialog de configurações aberto\n');
            await page.screenshot({ path: 'screenshots/settings-dialog.png' });
            console.log('📸 Screenshot salvo: screenshots/settings-dialog.png\n');
          }
        }
      }
    }

    console.log('\n✅ Testes concluídos com sucesso!');
    console.log('📁 Screenshots salvos na pasta screenshots/\n');
    console.log('⏳ Mantendo navegador aberto por 10 segundos para você visualizar...');
    await page.waitForTimeout(10000);

  } catch (error) {
    console.error('\n❌ Erro durante os testes:', error.message);
    await page.screenshot({ path: 'screenshots/error.png', fullPage: true });
    console.log('📸 Screenshot do erro salvo: screenshots/error.png\n');
  } finally {
    await browser.close();
    console.log('🔚 Navegador fechado');
  }
}

// Executar
testAutomations().catch(console.error);
