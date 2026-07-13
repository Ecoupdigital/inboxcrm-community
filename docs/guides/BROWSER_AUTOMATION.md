# Automação de Navegador - Testes Claude Code

Este módulo permite controlar navegadores programaticamente para testar código via Claude Code, automatizando tarefas de teste e validação.

## 🚀 Funcionalidades

- **Navegação Automática**: Navegue para qualquer URL
- **Interação com Elementos**: Clique, digite texto, selecione opções
- **Screenshots**: Capture imagens da tela automaticamente
- **Execução de JavaScript**: Execute código personalizado na página
- **Automação de Formulários**: Preencha formulários automaticamente
- **Extração de Dados**: Colete informações de sites

## 📁 Estrutura dos Arquivos

```
├── test-browser-automation.mjs   # Script principal de teste
├── screenshots/                  # Pasta para screenshots
└── BROWSER_AUTOMATION.md         # Esta documentação
```

## 🛠️ Como Usar

### 1. Via Terminal (Recomendado)

Execute os scripts de teste diretamente no terminal:

```bash
# Pesquisa no Google
node test-browser-automation.mjs google

# Preenchimento de formulário
node test-browser-automation.mjs formulario

# Extração de dados
node test-browser-automation.mjs dados
```

### 2. Via Claude Code

Use o script diretamente no Claude Code para testar funcionalidades:

```javascript
import { BrowserAutomation } from './test-browser-automation.mjs';

const browser = new BrowserAutomation();
await browser.initialize();
await browser.navigate('https://www.google.com');
await browser.type('input[name="q"]', 'teste');
await browser.screenshot('teste.png');
await browser.close();
```

### 3. Programaticamente

```javascript
import { BrowserAutomation } from './test-browser-automation.mjs';

const browser = new BrowserAutomation();

// Navegar para um site
await browser.navigate('https://www.google.com');

// Clicar em um elemento
await browser.click('button[type="submit"]');

// Digitar texto
await browser.type('input[name="email"]', 'usuario@email.com');

// Tirar screenshot
await browser.screenshot('pagina.png');

// Executar JavaScript
const resultado = await browser.evaluate(`
  document.title
`);

// Fechar navegador
await browser.close();
```

## 📋 Exemplos Práticos

### Exemplo 1: Pesquisa no Google

```typescript
// Navegar para o Google
await browserAutomation.navigate('https://www.google.com');

// Aguardar campo de pesquisa
await browserAutomation.wait('input[name="q"]', 5000);

// Digitar pesquisa
await browserAutomation.type('input[name="q"]', 'Playwright automation');

// Clicar em pesquisar
await browserAutomation.click('input[name="btnK"]');

// Aguardar resultados
await browserAutomation.wait('#search', 10000);

// Tirar screenshot
await browserAutomation.screenshot('google-results.png');
```

### Exemplo 2: Preenchimento de Formulário

```typescript
// Navegar para formulário
await browserAutomation.navigate('https://httpbin.org/forms/post');

// Preencher campos
await browserAutomation.type('input[name="custname"]', 'João Silva');
await browserAutomation.type('input[name="custemail"]', 'joao@email.com');

// Selecionar opção
await browserAutomation.evaluate(`
  document.querySelector('select[name="size"]').value = 'large';
`);

// Marcar checkbox
await browserAutomation.click('input[name="topping"][value="bacon"]');
```

### Exemplo 3: Extração de Dados

```typescript
// Navegar para site
await browserAutomation.navigate('https://example.com');

// Extrair títulos
const titulos = await browserAutomation.evaluate(`
  Array.from(document.querySelectorAll('h2')).map(h => h.textContent)
`);

// Extrair links
const links = await browserAutomation.evaluate(`
  Array.from(document.querySelectorAll('a')).map(a => ({
    texto: a.textContent,
    url: a.href
  }))
`);
```

## 🔧 Configuração

### Dependências

O Playwright já está instalado no projeto. Se precisar reinstalar:

```bash
npm install playwright
npx playwright install chromium
```

### Configurações do Navegador

No arquivo `browserAutomation.ts`, você pode ajustar:

```typescript
this.browser = await chromium.launch({ 
  headless: false,    // Mostra o navegador (true para ocultar)
  slowMo: 1000,      // Delay entre ações em ms
  devtools: true     // Abre DevTools
});
```

## 🚨 Considerações de Segurança

- **Sites Externos**: Tenha cuidado ao automatizar sites externos
- **Dados Sensíveis**: Não exponha credenciais em scripts
- **Rate Limiting**: Respeite limites de requisições dos sites
- **Termos de Uso**: Verifique se a automação é permitida

## 🐛 Troubleshooting

### Navegador não abre
- Verifique se o Playwright está instalado: `npx playwright install`
- Verifique se não há outros processos usando a porta

### Elemento não encontrado
- Use seletores mais específicos
- Adicione delays com `wait()`
- Verifique se o elemento está visível

### Timeout errors
- Aumente o timeout nas funções `wait()`
- Verifique a conexão de internet
- Adicione `slowMo` para ações mais lentas

## 📚 Recursos Adicionais

- [Documentação do Playwright](https://playwright.dev/)
- [Seletores CSS](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_Selectors)
- [JavaScript no Navegador](https://developer.mozilla.org/en-US/docs/Web/API)

## 🤝 Contribuindo

Para adicionar novas funcionalidades:

1. Edite `browserAutomation.ts` para adicionar métodos
2. Atualize `useBrowserAutomation.ts` para expor no hook
3. Modifique `BrowserController.tsx` para adicionar na interface
4. Adicione exemplos em `browserAutomationExample.ts`

---

**Desenvolvido para CRM EcoUp** 🚀
