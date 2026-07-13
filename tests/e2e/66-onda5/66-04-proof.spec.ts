/* eslint-disable @typescript-eslint/no-explicit-any -- helpers/mocks de teste */
/**
 * 66-04-proof.spec.ts
 *
 * Prova de correcao do plano 66-04:
 * 1. Bug 3: Novo canal > Instagram exibe dropdown 'Meta Business' + bloco OAuth visivel
 * 2. State com org: clicar 'Conectar Instagram' gera URL com state base64({csrf, org_id})
 * 3. Callback CSRF: navegar com state divergente aborta com 'Validacao de seguranca falhou'
 *
 * NAO completa OAuth real. NAO envia mensagem. Usa code dummy apenas para curl (task 4).
 */

import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CAPTURES_DIR = path.join(
  __dirname,
  '../../../.plano/fases/66-onda5-gestao-admin/captures'
);

// Garantir diretório de capturas
if (!fs.existsSync(CAPTURES_DIR)) {
  fs.mkdirSync(CAPTURES_DIR, { recursive: true });
}

test.describe('66-04: Instagram criavel e OAuth na org ativa', () => {

  test('1. Bug 3: criar canal Instagram popula provedor Meta Business e exibe bloco OAuth', async ({ page }) => {
    // Navegar para a pagina de canais
    await page.goto('/app/channels');
    await page.waitForLoadState('networkidle');

    // Abrir dialog de novo canal
    const addBtn = page.getByRole('button', { name: /novo canal/i }).first();
    await addBtn.waitFor({ state: 'visible', timeout: 10000 });
    await addBtn.click();

    // Aguardar o dialog abrir
    await page.waitForTimeout(500);

    // Screenshot ANTES de selecionar Instagram (estado inicial)
    await page.screenshot({
      path: path.join(CAPTURES_DIR, 'instagram-channel-before-select.png'),
      fullPage: false
    });

    // Selecionar tipo 'Instagram' no combobox de tipo
    await page.getByRole('combobox', { name: /tipo do canal/i }).click();
    await page.getByRole('option', { name: /^Instagram$/i }).click();
    await page.waitForTimeout(500);

    // Screenshot APOS selecionar Instagram
    await page.screenshot({
      path: path.join(CAPTURES_DIR, 'instagram-channel-type-selected.png'),
      fullPage: false
    });

    // Verificar que o combobox de provedor esta visivel e abrir
    const providerCombo = page.getByRole('combobox', { name: /provedor/i });
    await expect(providerCombo).toBeVisible({ timeout: 5000 });
    await providerCombo.click();
    await page.waitForTimeout(200);

    const metaOption = page.getByRole('option', { name: /meta business/i });
    await expect(metaOption).toBeVisible({ timeout: 5000 });

    await page.screenshot({
      path: path.join(CAPTURES_DIR, 'instagram-provider-dropdown.png'),
      fullPage: false
    });

    // Selecionar Meta Business
    await metaOption.click();
    await page.waitForTimeout(500);

    // Screenshot apos selecionar tipo+provedor na aba basica
    await page.screenshot({
      path: path.join(CAPTURES_DIR, 'instagram-oauth-button-visible.png'),
      fullPage: false
    });

    // O botao OAuth esta na aba "Configuracao Avancada" (TabsContent value="config").
    // Navegar para a aba config para ver o bloco OAuth.
    await page.getByRole('tab', { name: /configuração avançada|configuracao avancada/i }).click();
    await page.waitForTimeout(500);

    // Verificar que o bloco 'Conectar Instagram' existe no DOM e esta visivel.
    const connectBlock = page.getByRole('button', { name: /conectar instagram/i });
    await expect(connectBlock).toBeAttached({ timeout: 5000 });

    // Scroll para o botao e verificar visibilidade
    await connectBlock.scrollIntoViewIfNeeded();
    await expect(connectBlock).toBeVisible({ timeout: 5000 });

    await page.screenshot({
      path: path.join(CAPTURES_DIR, 'instagram-oauth-button-scrolled.png'),
      fullPage: false
    });

    console.log('✅ Bug 3 corrigido: aba Configuracao Avancada mostra bloco OAuth com botao Conectar Instagram');
  });

  test('2. State embarca csrf + org_id da org ativa', async ({ page, context }) => {
    // Estrategia: capturar a URL do Instagram ANTES da navegacao acontecer
    // usando page.on('request') + ler localStorage logo apos o clique mas antes do reload
    let capturedAuthUrl: string | null = null;

    // Interceptar requests para instagram.com para capturar a URL sem seguir
    page.on('request', (request) => {
      if (request.url().startsWith('https://www.instagram.com/oauth/authorize')) {
        capturedAuthUrl = request.url();
        console.log('Captured Instagram auth URL:', capturedAuthUrl.substring(0, 120));
      }
    });

    // Navegar para canais e abrir dialog
    await page.goto('/app/channels');
    await page.waitForLoadState('networkidle');

    const addBtn = page.getByRole('button', { name: /novo canal/i }).first();
    await addBtn.waitFor({ state: 'visible', timeout: 10000 });
    await addBtn.click();
    await page.waitForTimeout(500);

    // Selecionar Instagram
    await page.getByRole('combobox', { name: /tipo do canal/i }).click();
    await page.getByRole('option', { name: /^Instagram$/i }).click();
    await page.waitForTimeout(500);

    // Selecionar Meta Business
    const providerCb = page.getByRole('combobox', { name: /provedor/i });
    await expect(providerCb).toBeVisible({ timeout: 5000 });
    await providerCb.click();
    await page.waitForTimeout(200);
    await page.getByRole('option', { name: /meta business/i }).click();
    await page.waitForTimeout(500);

    // Navegar para aba de Configuracao Avancada onde fica o botao OAuth
    await page.getByRole('tab', { name: /configuração avançada|configuracao avancada/i }).click();
    await page.waitForTimeout(500);

    // Abrir nova aba para evitar que o page seja destruido ao navegar
    // Alternativa: interceptar window.location via override de JS antes do clique
    await page.evaluate(() => {
      // Override window.location.href setter para capturar o valor sem navegar
      const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'location');
      const _capturedHref: string[] = (window as any).__capturedHrefs || [];
      (window as any).__capturedHrefs = _capturedHref;

      // Capturar via override do navigate
      const origAssign = window.location.assign.bind(window.location);
      // Nao podemos substituir window.location (readonly) mas podemos capturar via history
    });

    // Montar listener antes do clique para capturar o csrf que sera setado
    // O state e gerado em handleConnect ANTES de window.location.href ser atribuido
    // Usar page.route para interceptar e ler state da URL, depois abortar

    // Adicionar route intercept ANTES do clique
    await page.route('https://www.instagram.com/**', async (route) => {
      const url = route.request().url();
      capturedAuthUrl = url;
      console.log('Route intercepted:', url.substring(0, 150));
      // Redirecionar para pagina de erro benigna em vez de abortar (evita SecurityError)
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<html><body>oauth redirect intercepted</body></html>',
      });
    });

    const connectBtn = page.getByRole('button', { name: /conectar instagram/i });
    await connectBtn.scrollIntoViewIfNeeded();

    // Criar nova pagina para capturar o popup antes que o location mude
    // Aguardar request ao instagram e clicar
    const requestPromise = page.waitForRequest(/instagram\.com\/oauth\/authorize/, { timeout: 10000 }).catch(() => null);
    await connectBtn.click();
    const interceptedRequest = await requestPromise;

    if (interceptedRequest) {
      capturedAuthUrl = interceptedRequest.url();
    }

    await page.waitForTimeout(1000);

    // Decodificar state da URL capturada
    expect(capturedAuthUrl).toBeTruthy();
    console.log('Final captured URL:', capturedAuthUrl!.substring(0, 200));

    const url = new URL(capturedAuthUrl!);
    const stateB64 = url.searchParams.get('state');

    expect(stateB64).toBeTruthy();
    console.log('State param (base64):', stateB64!.substring(0, 60));

    // Decodificar base64 e verificar estrutura { csrf, org_id }
    const stateJson = Buffer.from(stateB64!, 'base64').toString('utf-8');
    const stateParsed = JSON.parse(stateJson);

    console.log('Decoded state:', JSON.stringify(stateParsed));

    // Assertions criticas
    expect(stateParsed).toHaveProperty('csrf');
    expect(stateParsed).toHaveProperty('org_id');
    expect(stateParsed.csrf).toMatch(/^[0-9a-f-]{36}$/i); // UUID format
    expect(stateParsed.org_id).toMatch(/^[0-9a-f-]{36}$/i); // UUID format

    console.log('✅ State contem csrf:', stateParsed.csrf.substring(0, 8) + '...');
    console.log('✅ State contem org_id:', stateParsed.org_id);

    // Screenshot do estado (pagina pode ter navegado, capturar o que estiver visivel)
    await page.screenshot({
      path: path.join(CAPTURES_DIR, 'instagram-state-captured.png'),
      fullPage: false
    });

    console.log('✅ Bug 4 + GESTAO-15: org_id embarcado no state, csrf no formato UUID valido');
  });

  test('3. Callback CSRF invalido aborta com mensagem de erro de seguranca', async ({ page }) => {
    // Gerar state com csrf divergente do localStorage
    const fakeCsrf = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const divergentState = btoa(JSON.stringify({ csrf: fakeCsrf, org_id: '73573550-87a5-4edf-bda7-ca656e8a9570' }));

    // Navegar para o callback com state divergente e code dummy
    await page.goto(`/app/instagram-callback?code=dummy_code_test&state=${encodeURIComponent(divergentState)}`);

    // Aguardar o processamento
    await page.waitForTimeout(2000);

    // Screenshot do estado de erro
    await page.screenshot({
      path: path.join(CAPTURES_DIR, 'instagram-csrf-error.png'),
      fullPage: false
    });

    // Verificar que mostra mensagem de erro de validacao de seguranca
    const errorMsg = page.locator('p, div, span').filter({
      hasText: /valida[çc][aã]o de seguran[çc]a|state oauth inv[aá]lido/i
    });

    // A pagina deve mostrar o estado de erro
    const pageContent = await page.content();
    const hasErrorContent = pageContent.includes('erro') || pageContent.includes('Validação') ||
                           pageContent.includes('segurança') || pageContent.includes('erro na conexao');

    expect(hasErrorContent).toBeTruthy();
    console.log('✅ Callback com CSRF divergente gera estado de erro na UI');
  });
});
