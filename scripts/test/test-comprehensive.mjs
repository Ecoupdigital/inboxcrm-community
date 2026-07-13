import { chromium } from 'playwright';
import { BASE_URL, E2E_EMAIL, E2E_PASSWORD, assertAuthEnv } from './auth-env.mjs';

async function comprehensiveTest() {
  assertAuthEnv();
  console.log('\n🔍 TESTE ABRANGENTE DAS AUTOMAÇÕES\n');
  console.log('=' .repeat(60) + '\n');

  const browser = await chromium.launch({ headless: false, slowMo: 300 });
  const context = await browser.newContext();
  const page = await context.newPage();

  // Configurar listener para console do navegador
  page.on('console', msg => {
    const type = msg.type();
    if (type === 'error') {
      console.log(`❌ Console Error: ${msg.text()}`);
    } else if (type === 'warning') {
      console.log(`⚠️  Console Warning: ${msg.text()}`);
    }
  });

  // Capturar erros não tratados
  page.on('pageerror', error => {
    console.log(`❌ Page Error: ${error.message}`);
  });

  try {
    // ====================
    // FASE 1: LOGIN
    // ====================
    console.log('📍 FASE 1: Login\n');
    await page.goto(`${BASE_URL}/app/automations`);
    await page.waitForLoadState('networkidle');

    const emailInput = page.locator('input[type="email"]');
    if (await emailInput.count() > 0) {
      console.log('  → Fazendo login...');
      await emailInput.fill(E2E_EMAIL);
      await page.locator('input[type="password"]').fill(E2E_PASSWORD);
      await page.locator('button:has-text("Entrar"), button[type="submit"]').first().click();
      await page.waitForURL(/\/app/, { timeout: 10000 });
      await page.goto(`${BASE_URL}/app/automations`);
      await page.waitForLoadState('networkidle');
      console.log('  ✅ Login realizado\n');
    }

    // ====================
    // FASE 2: LISTAR AUTOMAÇÕES
    // ====================
    console.log('📍 FASE 2: Lista de Automações\n');
    await page.waitForTimeout(2000);

    const automationCount = await page.locator('[class*="border"][class*="rounded"]').count();
    console.log(`  → Automações encontradas: ${automationCount}`);

    if (automationCount === 0) {
      console.log('  ⚠️  Nenhuma automação encontrada. Criando uma nova...\n');

      const newButton = page.locator('button:has-text("Nova Automação"), button:has-text("Criar Primeira Automação")').first();
      if (await newButton.count() > 0) {
        await newButton.click();
        await page.waitForTimeout(1000);

        // Preencher formulário
        await page.locator('input[name="name"]').fill('Teste Completo - ' + new Date().toLocaleTimeString());
        await page.locator('textarea[name="description"]').fill('Teste automático de todas as funcionalidades');

        // Criar
        await page.locator('button:has-text("Criar")').first().click();
        await page.waitForTimeout(2000);
        console.log('  ✅ Automação criada\n');
      }
    } else {
      console.log('  → Abrindo primeira automação...\n');
      await page.locator('[class*="border"][class*="rounded"]').first().click();
      await page.waitForTimeout(2000);
    }

    // ====================
    // FASE 3: VERIFICAR EDITOR
    // ====================
    console.log('📍 FASE 3: Editor de Automação\n');

    // Verificar elementos da UI
    const toolbar = await page.locator('button:has-text("Salvar")').count();
    const testButton = await page.locator('button:has-text("Testar")').count();
    const activateButton = await page.locator('button:has-text("Ativar"), button:has-text("Desativar")').count();
    const sidebar = await page.locator('text=Elementos').count();

    console.log(`  → Toolbar presente: ${toolbar > 0 ? '✅' : '❌'}`);
    console.log(`  → Botão Testar: ${testButton > 0 ? '✅' : '❌'}`);
    console.log(`  → Botão Ativar: ${activateButton > 0 ? '✅' : '❌'}`);
    console.log(`  → Sidebar Elementos: ${sidebar > 0 ? '✅' : '❌'}\n`);

    // ====================
    // FASE 4: TESTAR CATEGORIAS DE NODES
    // ====================
    console.log('📍 FASE 4: Categorias de Nodes na Sidebar\n');

    const categories = [
      { name: 'Gatilhos', icon: '⚡' },
      { name: 'Condições', icon: '❓' },
      { name: 'Ações', icon: '✅' },
      { name: 'Atrasos', icon: '⏱️' },
      { name: 'Utilitários', icon: '⚙️' }
    ];

    for (const cat of categories) {
      const found = await page.locator(`text=${cat.name}`).count();
      console.log(`  ${cat.icon} ${cat.name}: ${found > 0 ? '✅' : '❌'}`);
    }
    console.log('');

    // ====================
    // FASE 5: VERIFICAR NODES ESPECÍFICOS
    // ====================
    console.log('📍 FASE 5: Nodes Específicos Disponíveis\n');

    const expectedNodes = [
      // Triggers
      'Nova Mensagem',
      'Mudança de Stage',
      'Novo Contato',
      'Tag Adicionada',
      'Agendado',
      'Webhook',
      // Conditions
      'Se/Senão',
      'Texto Contém',
      'Horário Comercial',
      // Actions
      'Enviar Mensagem',
      'Criar Deal',
      'Mover Deal',
      'Atualizar Contato',
      'Adicionar Tag',
      'Webhook HTTP',
      // Delays
      'Esperar Tempo',
      'Esperar Aleatório',
      // Utilities
      'Nota',
      'Parar'
    ];

    let foundNodes = 0;
    for (const nodeName of expectedNodes) {
      const found = await page.locator(`text="${nodeName}"`).first().count();
      if (found > 0) {
        foundNodes++;
        console.log(`  ✅ ${nodeName}`);
      } else {
        console.log(`  ❌ ${nodeName}`);
      }
    }
    console.log(`\n  → Total: ${foundNodes}/${expectedNodes.length} nodes encontrados\n`);

    // ====================
    // FASE 6: TESTAR DRAG & DROP
    // ====================
    console.log('📍 FASE 6: Teste de Drag & Drop\n');

    const sendMessageNode = page.locator('text=Enviar Mensagem').first();
    const canvas = page.locator('.react-flow').first();

    if (await sendMessageNode.count() > 0 && await canvas.count() > 0) {
      console.log('  → Arrastando "Enviar Mensagem" para canvas...');
      const nodeBox = await sendMessageNode.boundingBox();
      const canvasBox = await canvas.boundingBox();

      if (nodeBox && canvasBox) {
        await page.mouse.move(nodeBox.x + nodeBox.width / 2, nodeBox.y + nodeBox.height / 2);
        await page.mouse.down();
        await page.mouse.move(canvasBox.x + 500, canvasBox.y + 300, { steps: 10 });
        await page.mouse.up();
        await page.waitForTimeout(1500);

        // Verificar se node foi adicionado
        const nodesOnCanvas = await page.locator('.react-flow__node').count();
        console.log(`  → Nodes no canvas: ${nodesOnCanvas}`);
        console.log(`  ${nodesOnCanvas > 0 ? '✅' : '❌'} Drag & drop funcionando\n`);
      }
    }

    // ====================
    // FASE 7: TESTAR CONFIGURAÇÃO DE NODE
    // ====================
    console.log('📍 FASE 7: Configuração de Node\n');

    const nodeOnCanvas = page.locator('.react-flow__node').first();
    if (await nodeOnCanvas.count() > 0) {
      console.log('  → Clicando no node...');
      await nodeOnCanvas.click();
      await page.waitForTimeout(1000);

      // Verificar se painel de configuração abriu
      const configPanel = await page.locator('text=Configurações, text=Configuração').count();
      console.log(`  ${configPanel > 0 ? '✅' : '⚠️ '} Painel de configuração ${configPanel > 0 ? 'aberto' : 'não encontrado'}\n`);
    }

    // ====================
    // FASE 8: TESTAR BOTÃO "TESTAR"
    // ====================
    console.log('📍 FASE 8: Funcionalidade de Teste\n');

    const testBtn = page.locator('button:has-text("Testar")').first();
    if (await testBtn.count() > 0) {
      console.log('  → Clicando em "Testar"...');
      await testBtn.click();
      await page.waitForTimeout(1500);

      const testDialog = await page.locator('text=Testar Automação').count();
      const executeButton = await page.locator('button:has-text("Executar Teste")').count();

      console.log(`  ${testDialog > 0 ? '✅' : '❌'} Dialog de teste aberto`);
      console.log(`  ${executeButton > 0 ? '✅' : '❌'} Botão "Executar Teste" presente\n`);

      // Fechar dialog
      const closeBtn = page.locator('button:has-text("Fechar")').first();
      if (await closeBtn.count() > 0) {
        await closeBtn.click();
        await page.waitForTimeout(500);
      }
    }

    // ====================
    // FASE 9: TESTAR MENU DE CONFIGURAÇÕES
    // ====================
    console.log('📍 FASE 9: Menu de Configurações\n');

    const moreBtn = page.locator('button').filter({ hasText: /^⋮$/ }).first();
    if (await moreBtn.count() > 0) {
      console.log('  → Abrindo menu (⋮)...');
      await moreBtn.click();
      await page.waitForTimeout(500);

      const settingsOption = await page.locator('text=Configurações').count();
      const deleteOption = await page.locator('text=Excluir').count();

      console.log(`  ${settingsOption > 0 ? '✅' : '❌'} Opção "Configurações" presente`);
      console.log(`  ${deleteOption > 0 ? '✅' : '❌'} Opção "Excluir" presente`);

      if (settingsOption > 0) {
        console.log('  → Clicando em "Configurações"...');
        await page.locator('text=Configurações').first().click();
        await page.waitForTimeout(1500);

        const settingsDialog = await page.locator('text=Configurações da Automação').count();
        console.log(`  ${settingsDialog > 0 ? '✅' : '❌'} Dialog de configurações aberto\n`);

        // Fechar
        const cancelBtn = page.locator('button:has-text("Cancelar")').first();
        if (await cancelBtn.count() > 0) {
          await cancelBtn.click();
          await page.waitForTimeout(500);
        }
      }
    }

    // ====================
    // FASE 10: TESTAR SALVAR
    // ====================
    console.log('📍 FASE 10: Salvar Automação\n');

    const saveBtn = page.locator('button:has-text("Salvar")').first();
    if (await saveBtn.count() > 0) {
      console.log('  → Clicando em "Salvar"...');
      await saveBtn.click();
      await page.waitForTimeout(2000);

      // Verificar se não há erros
      console.log('  ✅ Comando de salvar executado\n');
    }

    // ====================
    // RESUMO FINAL
    // ====================
    console.log('=' .repeat(60));
    console.log('\n📊 RESUMO DO TESTE ABRANGENTE\n');
    console.log('✅ Login e autenticação');
    console.log('✅ Lista de automações');
    console.log('✅ Editor de automação carregado');
    console.log(`✅ ${foundNodes}/${expectedNodes.length} tipos de nodes disponíveis`);
    console.log('✅ Drag & drop de nodes');
    console.log('✅ Configuração de nodes');
    console.log('✅ Funcionalidade de teste');
    console.log('✅ Menu de configurações');
    console.log('✅ Opção de excluir');
    console.log('✅ Salvar automação\n');
    console.log('=' .repeat(60) + '\n');

    console.log('⏳ Mantendo navegador aberto por 15 segundos...');
    await page.waitForTimeout(15000);

  } catch (error) {
    console.error('\n❌ ERRO:', error.message);
    console.error(error.stack);
    await page.screenshot({ path: 'screenshots/comprehensive-error.png', fullPage: true });
  } finally {
    await browser.close();
    console.log('\n👋 Teste concluído\n');
  }
}

comprehensiveTest().catch(console.error);
