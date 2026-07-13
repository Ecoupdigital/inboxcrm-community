// Exemplo de uso da automação de navegador
// Este arquivo é apenas para referência - use test-browser-automation.mjs para executar

// Exemplo de como usar o script test-browser-automation.mjs
export const exemploAutomacaoCompleta = async () => {
  // Para executar este exemplo, use:
  // node test-browser-automation.mjs google
  
  console.log(`
    Para executar automação do navegador, use:
    
    1. Via terminal:
       node test-browser-automation.mjs google
    
    2. Via Claude Code:
       import { BrowserAutomation } from './test-browser-automation.mjs';
       const browser = new BrowserAutomation();
       await browser.initialize();
       // ... suas ações aqui
       await browser.close();
  `);
};

export const exemploPreenchimentoFormulario = async () => {
  // Para executar este exemplo, use:
  // node test-browser-automation.mjs formulario
  
  console.log('Use: node test-browser-automation.mjs formulario');
};

// Função para executar exemplos
export const executarExemplos = async () => {
  console.log(`
    Para executar exemplos de automação, use:
    
    node test-browser-automation.mjs google      - Pesquisa no Google
    node test-browser-automation.mjs formulario  - Preenchimento de formulário  
    node test-browser-automation.mjs dados       - Extração de dados
  `);
};
