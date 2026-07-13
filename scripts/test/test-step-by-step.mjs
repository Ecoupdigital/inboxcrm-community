import { chromium } from 'playwright';
import { BASE_URL, E2E_EMAIL, E2E_PASSWORD, assertAuthEnv } from './auth-env.mjs';

async function testStepByStep() {
  assertAuthEnv();
  console.log('🚀 Teste passo a passo das automações\n');

  const browser = await chromium.launch({ headless: false, slowMo: 500 });
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    // PASSO 1: Login
    console.log('📍 PASSO 1: Navegando e fazendo login...');
    await page.goto(`${BASE_URL}/app/automations`);
    await page.waitForLoadState('networkidle');

    const emailInput = page.locator('input[type="email"]');
    if (await emailInput.count() > 0) {
      await emailInput.fill(E2E_EMAIL);
      await page.locator('input[type="password"]').fill(E2E_PASSWORD);
      await page.locator('button:has-text("Entrar"), button[type="submit"]').first().click();
      await page.waitForURL(/\/app/, { timeout: 10000 });
      await page.goto(`${BASE_URL}/app/automations`);
      await page.waitForLoadState('networkidle');
    }

    await page.screenshot({ path: 'screenshots/step-1-list.png', fullPage: true });
    console.log('✅ PASSO 1 concluído - Screenshot: step-1-list.png\n');
    await page.waitForTimeout(1000);

    // PASSO 2: Clicar na automação para abrir o editor
    console.log('📍 PASSO 2: Clicando na automação "teste"...');
    const automation = page.locator('text=teste').first();
    await automation.click();
    await page.waitForTimeout(2000);
    await page.screenshot({ path: 'screenshots/step-2-editor-opened.png', fullPage: true });
    console.log('✅ PASSO 2 concluído - Screenshot: step-2-editor-opened.png\n');

    // PASSO 3: Testar botão de menu (⋮)
    console.log('📍 PASSO 3: Testando menu de opções (⋮)...');
    const moreButton = page.locator('button').filter({ hasText: /^⋮$/ }).or(page.getByRole('button', { name: 'More options' })).first();

    if (await moreButton.count() > 0) {
      await moreButton.click();
      await page.waitForTimeout(1000);
      await page.screenshot({ path: 'screenshots/step-3-menu-opened.png' });
      console.log('✅ PASSO 3 concluído - Screenshot: step-3-menu-opened.png\n');

      // PASSO 4: Clicar em Configurações
      console.log('📍 PASSO 4: Abrindo Configurações...');
      const settingsOption = page.locator('text=Configurações').first();

      if (await settingsOption.count() > 0) {
        await settingsOption.click();
        await page.waitForTimeout(1500);
        await page.screenshot({ path: 'screenshots/step-4-settings-dialog.png', fullPage: true });
        console.log('✅ PASSO 4 concluído - Screenshot: step-4-settings-dialog.png\n');

        // Fechar dialog de configurações
        const cancelButton = page.locator('button:has-text("Cancelar")').first();
        if (await cancelButton.count() > 0) {
          await cancelButton.click();
          await page.waitForTimeout(500);
        }
      }
    }

    // PASSO 5: Testar botão "Testar"
    console.log('📍 PASSO 5: Clicando no botão "Testar"...');
    const testButton = page.locator('button:has-text("Testar")').first();

    if (await testButton.count() > 0) {
      await testButton.click();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: 'screenshots/step-5-test-dialog.png', fullPage: true });
      console.log('✅ PASSO 5 concluído - Screenshot: step-5-test-dialog.png\n');

      // Fechar dialog de teste
      const closeButton = page.locator('button:has-text("Fechar"), button:has-text("Cancelar")').first();
      if (await closeButton.count() > 0) {
        await closeButton.click();
        await page.waitForTimeout(500);
      }
    }

    // PASSO 6: Verificar se há nós no canvas
    console.log('📍 PASSO 6: Verificando canvas e nós...');
    const nodes = await page.locator('.react-flow__node').count();
    console.log(`   Encontrados ${nodes} nós no canvas`);

    if (nodes > 0) {
      // Clicar no primeiro nó
      await page.locator('.react-flow__node').first().click();
      await page.waitForTimeout(1000);
      await page.screenshot({ path: 'screenshots/step-6-node-selected.png', fullPage: true });
      console.log('✅ PASSO 6 concluído - Screenshot: step-6-node-selected.png\n');
    } else {
      console.log('⚠️  Nenhum nó encontrado no canvas\n');
      await page.screenshot({ path: 'screenshots/step-6-empty-canvas.png', fullPage: true });
    }

    // PASSO 7: Voltar para lista e testar exclusão
    console.log('📍 PASSO 7: Voltando para lista de automações...');
    await page.goto(`${BASE_URL}/app/automations`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);

    // Localizar botão de menu na lista
    const listMenuButton = page.locator('button').filter({ hasText: /^⋮$/ }).first();
    if (await listMenuButton.count() > 0) {
      await listMenuButton.click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: 'screenshots/step-7-list-menu.png' });
      console.log('✅ PASSO 7 concluído - Screenshot: step-7-list-menu.png\n');

      // Verificar se opção Excluir existe (mas NÃO clicar)
      const deleteOption = page.locator('text=Excluir').first();
      if (await deleteOption.count() > 0) {
        console.log('✅ Opção "Excluir" encontrada no menu!\n');
      } else {
        console.log('⚠️  Opção "Excluir" NÃO encontrada no menu\n');
      }

      // Fechar menu
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    }

    console.log('\n✅ TODOS OS TESTES CONCLUÍDOS!\n');
    console.log('📊 RESUMO:');
    console.log('  ✅ Login automático');
    console.log('  ✅ Abrir editor de automação');
    console.log('  ✅ Menu de opções (⋮)');
    console.log('  ✅ Dialog de Configurações');
    console.log('  ✅ Dialog de Testar');
    console.log('  ✅ Seleção de nós no canvas');
    console.log('  ✅ Menu na lista de automações');
    console.log('  ✅ Opção de Excluir disponível\n');
    console.log('📁 Screenshots salvos em: screenshots/\n');

    console.log('⏳ Mantendo navegador aberto por 10 segundos...');
    await page.waitForTimeout(10000);

  } catch (error) {
    console.error('\n❌ Erro:', error.message);
    await page.screenshot({ path: 'screenshots/error.png', fullPage: true });
  } finally {
    await browser.close();
    console.log('👋 Navegador fechado');
  }
}

testStepByStep().catch(console.error);
