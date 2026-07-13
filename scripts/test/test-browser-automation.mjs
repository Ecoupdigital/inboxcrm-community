#!/usr/bin/env node

/**
 * Script de teste para automação de navegador
 * Use este script para testar funcionalidades via Claude Code
 */

import { chromium } from 'playwright';

class BrowserAutomation {
  constructor() {
    this.browser = null;
    this.page = null;
  }

  async initialize() {
    console.log('🚀 Inicializando navegador...');
    this.browser = await chromium.launch({ 
      headless: false, // Mostra o navegador
      slowMo: 1000 // Delay entre ações
    });
    this.page = await this.browser.newPage();
    console.log('✅ Navegador inicializado');
  }

  async navigate(url) {
    console.log(`🌐 Navegando para: ${url}`);
    await this.page.goto(url);
    console.log('✅ Navegação concluída');
  }

  async click(selector) {
    console.log(`🖱️ Clicando em: ${selector}`);
    await this.page.click(selector);
    console.log('✅ Clique realizado');
  }

  async type(selector, text) {
    console.log(`⌨️ Digitando "${text}" em: ${selector}`);
    await this.page.fill(selector, text);
    console.log('✅ Texto digitado');
  }

  async wait(selector, timeout = 5000) {
    console.log(`⏳ Aguardando elemento: ${selector}`);
    await this.page.waitForSelector(selector, { timeout });
    console.log('✅ Elemento encontrado');
  }

  async screenshot(filename) {
    const name = filename || `screenshot-${Date.now()}.png`;
    console.log(`📸 Tirando screenshot: ${name}`);
    await this.page.screenshot({ 
      path: `screenshots/${name}`,
      fullPage: true 
    });
    console.log('✅ Screenshot salvo');
  }

  async evaluate(code) {
    console.log('🔧 Executando JavaScript...');
    const result = await this.page.evaluate(code);
    console.log('✅ JavaScript executado');
    return result;
  }

  async getPage() {
    return this.page;
  }

  async close() {
    if (this.browser) {
      console.log('🔒 Fechando navegador...');
      await this.browser.close();
      console.log('✅ Navegador fechado');
    }
  }
}

// Exemplos de uso
async function exemploPesquisaGoogle() {
  const browser = new BrowserAutomation();
  
  try {
    await browser.initialize();
    await browser.navigate('https://www.google.com');
    
    // Aguardar um pouco para a página carregar completamente
    await browser.page.waitForTimeout(2000);
    
    // Tentar encontrar o campo de pesquisa (pode ter diferentes seletores)
    const searchSelectors = [
      'input[name="q"]',
      'textarea[name="q"]',
      'input[type="search"]',
      'input[aria-label*="Pesquisar"]'
    ];
    
    let searchField = null;
    for (const selector of searchSelectors) {
      try {
        await browser.page.waitForSelector(selector, { timeout: 2000 });
        searchField = selector;
        break;
      } catch (e) {
        // Continuar tentando o próximo seletor
      }
    }
    
    if (!searchField) {
      console.log('⚠️ Campo de pesquisa não encontrado, tirando screenshot...');
      await browser.screenshot('google-page.png');
      return;
    }
    
    console.log(`✅ Campo de pesquisa encontrado: ${searchField}`);
    await browser.type(searchField, 'Playwright automation');
    await browser.click('input[name="btnK"]');
    
    // Aguardar resultados
    await browser.page.waitForTimeout(3000);
    await browser.screenshot('google-search.png');
    
    // Extrair títulos dos resultados
    const titulos = await browser.evaluate(`
      Array.from(document.querySelectorAll('h3')).map(h3 => h3.textContent).filter(t => t.trim())
    `);
    console.log('📋 Títulos encontrados:', titulos);
    
  } catch (error) {
    console.error('❌ Erro:', error);
  } finally {
    await browser.close();
  }
}

async function exemploFormulario() {
  const browser = new BrowserAutomation();
  
  try {
    await browser.initialize();
    await browser.navigate('https://httpbin.org/forms/post');
    
    // Preencher formulário
    await browser.type('input[name="custname"]', 'João Silva');
    await browser.type('input[name="custtel"]', '11999999999');
    await browser.type('input[name="custemail"]', 'joao@email.com');
    await browser.type('textarea[name="comments"]', 'Teste de automação');
    
    // Selecionar opção
    await browser.evaluate(`
      document.querySelector('select[name="size"]').value = 'large';
    `);
    
    // Marcar checkbox
    await browser.click('input[name="topping"][value="bacon"]');
    
    await browser.screenshot('formulario-preenchido.png');
    
  } catch (error) {
    console.error('❌ Erro:', error);
  } finally {
    await browser.close();
  }
}

async function exemploExtracaoDados() {
  const browser = new BrowserAutomation();
  
  try {
    await browser.initialize();
    await browser.navigate('https://example.com');
    
    // Extrair dados da página
    const dados = await browser.evaluate(`
      ({
        titulo: document.title,
        links: Array.from(document.querySelectorAll('a')).map(a => ({
          texto: a.textContent.trim(),
          url: a.href
        })),
        paragrafos: Array.from(document.querySelectorAll('p')).map(p => p.textContent.trim())
      })
    `);
    
    console.log('📊 Dados extraídos:', JSON.stringify(dados, null, 2));
    await browser.screenshot('dados-extraidos.png');
    
  } catch (error) {
    console.error('❌ Erro:', error);
  } finally {
    await browser.close();
  }
}

async function testeInboxInstagram() {
  assertAuthEnv();
  const browser = new BrowserAutomation();

  try {
    await browser.initialize();

    // Fazer login primeiro
    console.log('🔐 Fazendo login...');
    await browser.navigate(`${BASE_URL}/login`);
    await browser.page.waitForTimeout(2000);

    // Preencher formulário de login
    console.log('📝 Preenchendo credenciais...');
    await browser.type('input[type="email"]', E2E_EMAIL);
    await browser.type('input[type="password"]', E2E_PASSWORD);

    // Clicar no botão de login
    const loginClicado = await browser.page.evaluate(() => {
      const botoes = Array.from(document.querySelectorAll('button'));
      const loginBtn = botoes.find(b => b.textContent.includes('Entrar') || b.textContent.includes('Login') || b.type === 'submit');
      if (loginBtn) {
        loginBtn.click();
        return true;
      }
      return false;
    });

    if (loginClicado) {
      console.log('✅ Login clicado, aguardando redirecionamento...');
      await browser.page.waitForTimeout(4000);
    }

    // Navegar para o inbox
    console.log('📱 Navegando para o inbox...');
    await browser.navigate(`${BASE_URL}/app/inbox`);

    // Aguardar a página carregar
    await browser.page.waitForTimeout(3000);

    // Tirar screenshot do estado inicial
    await browser.screenshot('inbox-inicial.png');

    // Clicar na aba "Todas"
    console.log('📑 Clicando na aba "Todas"...');
    const abaTodasClicada = await browser.page.evaluate(() => {
      const tabs = Array.from(document.querySelectorAll('button'));
      const abaTodasButton = tabs.find(b => b.textContent.includes('Todas'));
      if (abaTodasButton) {
        abaTodasButton.click();
        return true;
      }
      return false;
    });

    if (abaTodasClicada) {
      console.log('✅ Aba "Todas" clicada');
      await browser.page.waitForTimeout(2000);
    }

    // Buscar conversas com "Instagram User"
    const instagramUsers = await browser.page.evaluate(() => {
      const conversas = Array.from(document.querySelectorAll('span, div, p')).filter(el =>
        el.textContent.includes('Instagram User') &&
        el.offsetParent !== null // elemento visível
      );

      return conversas.map(el => ({
        texto: el.textContent.substring(0, 100),
        tagName: el.tagName,
        className: el.className
      }));
    });

    console.log('📊 Elementos com "Instagram User":', instagramUsers.length);
    if (instagramUsers.length > 0) {
      console.log(JSON.stringify(instagramUsers.slice(0, 5), null, 2)); // Primeiros 5
    }

    // Contar conversas total
    const stats = await browser.page.evaluate(() => ({
      titulo: document.title,
      todasConversas: document.querySelectorAll('[class*="cursor-pointer"]').length,
      textoCompleto: document.body.innerText.split('Instagram User').length - 1
    }));

    console.log('📋 Estatísticas:', stats);
    console.log(`🔍 Total de ocorrências de "Instagram User" no texto: ${stats.textoCompleto}`);

    // Screenshot com todas as conversas
    await browser.screenshot('inbox-todas-conversas.png');

    // Tentar clicar na primeira conversa
    console.log('🖱️ Clicando na primeira conversa...');
    const conversaClicada = await browser.page.evaluate(() => {
      const conversas = Array.from(document.querySelectorAll('[class*="cursor-pointer"]'));
      if (conversas.length > 0) {
        conversas[0].click();
        return true;
      }
      return false;
    });

    if (conversaClicada) {
      console.log('✅ Conversa clicada');
      await browser.page.waitForTimeout(2000);
      await browser.screenshot('inbox-conversa-aberta.png');
    }

    console.log('✅ Análise concluída!');
    console.log('🔍 Navegador permanecerá aberto para inspeção manual.');
    console.log('⌨️ Pressione Ctrl+C quando terminar.');

  } catch (error) {
    console.error('❌ Erro:', error);
    await browser.screenshot('inbox-erro.png');
  }

  // Não fechar o navegador - deixar aberto
  console.log('⏸️ Aguardando... (o navegador ficará aberto até você pressionar Ctrl+C)');
  await new Promise(() => {}); // Nunca resolve - mantém aberto
}

async function testeContatosInbox() {
  const browser = new BrowserAutomation();

  try {
    await browser.initialize();

    // Navegar para contatos
    console.log('👥 Navegando para contatos...');
    await browser.navigate('http://localhost:8080/app/contacts');

    // Aguardar carregar
    await browser.page.waitForTimeout(3000);
    await browser.screenshot('contatos-inicial.png');

    // Tentar clicar no botão "Novo Contato"
    console.log('🖱️ Procurando botão Novo Contato...');

    const botaoEncontrado = await browser.page.evaluate(() => {
      const botoes = Array.from(document.querySelectorAll('button'));
      const novoBotao = botoes.find(b => b.textContent.includes('Novo Contato'));
      if (novoBotao) {
        novoBotao.click();
        return true;
      }
      return false;
    });

    if (botaoEncontrado) {
      console.log('✅ Botão clicado!');
      await browser.page.waitForTimeout(2000);
      await browser.screenshot('form-aberto.png');

      // Preencher formulário
      console.log('📝 Preenchendo formulário...');
      await browser.type('input[id="name"]', 'Teste Automação Browser');
      await browser.type('input[id="email"]', 'teste@browser.com');
      await browser.type('input[id="phone"]', '+5511999998888');

      await browser.screenshot('form-preenchido.png');

      // Procurar botão Criar Contato
      const criado = await browser.page.evaluate(() => {
        const botoes = Array.from(document.querySelectorAll('button'));
        const criarBotao = botoes.find(b => b.textContent.includes('Criar Contato'));
        if (criarBotao) {
          criarBotao.click();
          return true;
        }
        return false;
      });

      if (criado) {
        console.log('✅ Contato criado!');
        await browser.page.waitForTimeout(3000);
        await browser.screenshot('contato-criado.png');
      }
    }

    console.log('✅ Teste concluído!');
    console.log('🔍 Navegador permanecerá aberto para inspeção manual.');
    console.log('⌨️ Pressione Ctrl+C quando terminar.');

  } catch (error) {
    console.error('❌ Erro:', error);
    await browser.screenshot('contatos-erro.png');
  }

  // Não fechar o navegador - deixar aberto
  console.log('⏸️ Aguardando... (o navegador ficará aberto até você pressionar Ctrl+C)');
  await new Promise(() => {}); // Nunca resolve - mantém aberto
}

// Função principal
async function main() {
  const args = process.argv.slice(2);
  const comando = args[0] || 'google';

  console.log('🎯 Iniciando teste de automação...');
  console.log(`📝 Comando: ${comando}`);

  switch (comando) {
    case 'google':
      await exemploPesquisaGoogle();
      break;
    case 'formulario':
      await exemploFormulario();
      break;
    case 'dados':
      await exemploExtracaoDados();
      break;
    case 'inbox':
      await testeInboxInstagram();
      break;
    case 'contatos':
      await testeContatosInbox();
      break;
    default:
      console.log('Comandos disponíveis:');
      console.log('  node test-browser-automation.mjs google     - Pesquisa no Google');
      console.log('  node test-browser-automation.mjs formulario - Preenchimento de formulário');
      console.log('  node test-browser-automation.mjs dados      - Extração de dados');
      console.log('  node test-browser-automation.mjs inbox      - Analisar Instagram User no inbox');
      console.log('  node test-browser-automation.mjs contatos   - Testar criação de contato');
  }
}

// Executar se chamado diretamente
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(console.error);
}

export { BrowserAutomation, exemploPesquisaGoogle, exemploFormulario, exemploExtracaoDados };
import { BASE_URL, E2E_EMAIL, E2E_PASSWORD, assertAuthEnv } from './auth-env.mjs';
