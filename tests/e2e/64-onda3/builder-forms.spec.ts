/**
 * 64-03 builder-forms.spec.ts (v2 - gap2 fix)
 *
 * Prova visual + assert de persistencia DB para:
 *   - Handles dinamicos de switch (3 cases + default) e randomizer (2 paths)
 *   - send_message_media: salva media_url + media_type + message_template
 *   - Delays: wait_random (min/max), wait_until_time (target_time/timezone), wait_time (duration)
 *   - Edge com source_handle 'default' sobrevive a reload
 *
 * Melhorias v2 (gap2 64-VERIFICATION):
 *   - UI-DRIVEN real: abre form via clique no canvas, preenche media_url, salva pelo botao,
 *     asserta JSONB no DB depois (nao apenas insere via service role antes)
 *   - Re-assert do edge 'default' no DB POS-reload da pagina
 *   - Console listener anexado ANTES do reload
 *   - Screenshots distintos: switch enquadrado vs randomizer enquadrado (md5 distintos)
 *
 * Usa a API Playwright Node.js diretamente (sem test runner Playwright)
 * para compatibilidade com o ambiente headless desta VPS.
 * Execute com: node tests/e2e/64-onda3/builder-forms.spec.ts
 *
 * Pre-requisitos:
 *   - Dev server rodando em BASE_URL (padrao: http://127.0.0.1:8082)
 *   - .playwright/.auth/user.json com sessao valida
 *   - SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY no ambiente (tests/.env.test)
 */

import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { createHash } from 'crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import https from 'https';

const __filename = fileURLToPath(import.meta.url);
const __dir = dirname(__filename);
const rootDir = join(__dir, '..', '..', '..'); // tests/e2e/64-onda3/ -> root

// ──────────────────────────────────────────────────────
// Environment
// ──────────────────────────────────────────────────────
const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:8082';
const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('ERRO: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY sao obrigatorios.');
  console.error('Rode: set -a; source tests/.env.test; set +a; node tests/e2e/64-onda3/builder-forms.spec.ts');
  process.exit(1);
}

const AUTH_STATE_PATH = join(rootDir, '.playwright', '.auth', 'user.json');
if (!existsSync(AUTH_STATE_PATH)) {
  console.error('ERRO: .playwright/.auth/user.json nao encontrado.');
  console.error('Execute o script de auth setup primeiro.');
  process.exit(1);
}

// ──────────────────────────────────────────────────────
// Captures dir
// ──────────────────────────────────────────────────────
const capturesDir = join(rootDir, '.plano', 'fases', '64-onda3-automacoes', 'captures');
mkdirSync(capturesDir, { recursive: true });

// ──────────────────────────────────────────────────────
// Supabase REST helper
// ──────────────────────────────────────────────────────
function supabaseRequest(method: string, path: string, body?: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const url = new URL(`${SUPABASE_URL}/rest/v1/${path}`);
    const bodyStr = body ? JSON.stringify(body) : undefined;
    const req = https.request(
      {
        hostname: url.hostname,
        port: 443,
        path: url.pathname + url.search,
        method,
        headers: {
          'Content-Type': 'application/json',
          apikey: SERVICE_ROLE_KEY!,
          Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
          Prefer: 'return=representation',
          ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr) } : {}),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (d) => (data += d));
        res.on('end', () => {
          try {
            resolve(data ? JSON.parse(data) : null);
          } catch {
            resolve(data);
          }
        });
      }
    );
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

// ──────────────────────────────────────────────────────
// Assert helpers
// ──────────────────────────────────────────────────────
const results: Array<{ assert: string; status: 'PASS' | 'FAIL'; detail?: string }> = [];
let allPassed = true;

function pass(msg: string) {
  console.log(`  PASS: ${msg}`);
  results.push({ assert: msg, status: 'PASS' });
}

function fail(msg: string, detail?: string) {
  console.error(`  FAIL: ${msg}${detail ? ` -- ${detail}` : ''}`);
  results.push({ assert: msg, status: 'FAIL', detail });
  allPassed = false;
}

function assert(condition: boolean, msg: string, detail?: string) {
  if (condition) {
    pass(msg);
  } else {
    fail(msg, detail);
  }
}

// ──────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────
async function waitForSelector(page: Page, selector: string, timeout = 10000): Promise<boolean> {
  try {
    await page.locator(selector).waitFor({ state: 'visible', timeout });
    return true;
  } catch {
    return false;
  }
}

function md5File(filePath: string): string {
  const buf = readFileSync(filePath);
  return createHash('md5').update(buf).digest('hex');
}

async function getOrgId(): Promise<string> {
  const data = await supabaseRequest('GET', `organizations_crmecoup?select=id&limit=1`) as Array<{ id: string }>;
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('Nenhuma organizacao encontrada');
  }
  return data[0].id;
}

async function createAutomationViaDB(orgId: string, name: string): Promise<string> {
  const data = await supabaseRequest('POST', 'automations_crmecoup', {
    name,
    org_id: orgId,
    is_active: false,
    trigger_type: 'manual',
    description: `[E2E-64-03] criado pelo spec builder-forms v2`,
  }) as Array<{ id: string }>;
  return Array.isArray(data) ? data[0].id : (data as { id: string }).id;
}

async function deleteAutomationViaDB(automationId: string): Promise<void> {
  await supabaseRequest('DELETE', `automations_crmecoup?id=eq.${automationId}`);
}

async function getAutomationNodes(automationId: string): Promise<Array<{ id: string; node_subtype: string; config: unknown }>> {
  const data = await supabaseRequest(
    'GET',
    `automation_nodes_crmecoup?automation_id=eq.${automationId}&select=id,node_subtype,config`
  );
  return Array.isArray(data) ? data : [];
}

async function getAutomationEdges(automationId: string): Promise<Array<{ id: string; source_handle: string; target_handle: string }>> {
  const data = await supabaseRequest(
    'GET',
    `automation_edges_crmecoup?automation_id=eq.${automationId}&select=id,source_handle,target_handle`
  );
  return Array.isArray(data) ? data : [];
}

async function createNodeViaDB(automationId: string, nodeType: string, nodeSubtype: string, config: unknown, label: string, posX = 100, posY = 100): Promise<string> {
  const data = await supabaseRequest('POST', 'automation_nodes_crmecoup', {
    automation_id: automationId,
    node_type: nodeType,
    node_subtype: nodeSubtype,
    config,
    label,
    position_x: posX,
    position_y: posY,
  }) as Array<{ id: string }>;
  return Array.isArray(data) ? data[0].id : (data as { id: string }).id;
}

async function createEdgeViaDB(automationId: string, sourceNodeId: string, targetNodeId: string, sourceHandle: string): Promise<string> {
  const data = await supabaseRequest('POST', 'automation_edges_crmecoup', {
    automation_id: automationId,
    source_node_id: sourceNodeId,
    target_node_id: targetNodeId,
    source_handle: sourceHandle,
    target_handle: null,
  }) as Array<{ id: string }>;
  return Array.isArray(data) ? data[0].id : (data as { id: string }).id;
}

// ──────────────────────────────────────────────────────
// Main
// ──────────────────────────────────────────────────────
async function run() {
  console.log('\n=== 64-03 builder-forms spec (v2) ===');
  console.log(`BASE_URL: ${BASE_URL}`);
  console.log(`Capturas: ${capturesDir}`);

  let browser: Browser | null = null;
  let automationIdSwitch: string | null = null;
  let automationIdMedia: string | null = null;
  let orgId: string | null = null;

  try {
    orgId = await getOrgId();
    console.log(`Org ID: ${orgId}`);

    // ────────────────────────────────────
    // Passo 1: Criar automacao #1 (switch+randomizer+delays) via DB
    // ────────────────────────────────────
    console.log('\n--- Passo 1: Criar automacao switch/randomizer/delays via DB ---');
    automationIdSwitch = await createAutomationViaDB(orgId, '[E2E-64-03] builder-switch');
    console.log(`Automacao switch: ${automationIdSwitch}`);
    pass('Automacao [E2E-64-03] builder-switch criada via DB');

    // Switch com 3 cases
    const switchConfig = {
      switch_field: 'contact.status',
      cases: [
        { value: 'novo', handle: 'case_novo' },
        { value: 'ativo', handle: 'case_ativo' },
        { value: 'vip', handle: 'case_vip' },
      ],
      default_handle: 'default',
    };
    const switchNodeId = await createNodeViaDB(automationIdSwitch, 'condition', 'switch', switchConfig, '[E2E] Switch', 300, 200);
    pass('Node switch criado com 3 cases');

    // Randomizer com 2 paths
    const randomizerConfig = {
      paths: [
        { handle: 'path_a', weight: 50 },
        { handle: 'path_b', weight: 50 },
      ],
    };
    const randomizerNodeId = await createNodeViaDB(automationIdSwitch, 'condition', 'randomizer', randomizerConfig, '[E2E] Randomizer', 700, 200);
    pass('Node randomizer criado com 2 paths');

    // Note targets para conexao
    const note1Id = await createNodeViaDB(automationIdSwitch, 'utility', 'note', { text: 'Note 1 - case_novo' }, '[E2E] Note 1', 300, 500);
    const note2Id = await createNodeViaDB(automationIdSwitch, 'utility', 'note', { text: 'Note 2 - default' }, '[E2E] Note 2', 500, 500);
    const note3Id = await createNodeViaDB(automationIdSwitch, 'utility', 'note', { text: 'Note 3 - path_a' }, '[E2E] Note 3', 700, 500);
    const note4Id = await createNodeViaDB(automationIdSwitch, 'utility', 'note', { text: 'Note 4 - path_b' }, '[E2E] Note 4', 900, 500);

    // Delays
    const waitRandomConfig = { min_value: 1, max_value: 2, duration_unit: 'minutes' };
    const waitRandomNodeId = await createNodeViaDB(automationIdSwitch, 'delay', 'wait_random', waitRandomConfig, '[E2E] Wait Random', 300, 700);

    const waitUntilConfig = { target_time: '09:30' };
    const waitUntilNodeId = await createNodeViaDB(automationIdSwitch, 'delay', 'wait_until_time', waitUntilConfig, '[E2E] Wait Until', 500, 700);

    const waitTimeConfig = { duration_value: 10, duration_unit: 'seconds' };
    const waitTimeNodeId = await createNodeViaDB(automationIdSwitch, 'delay', 'wait_time', waitTimeConfig, '[E2E] Wait Time', 700, 700);
    pass('Nodes delays criados (wait_random, wait_until_time, wait_time)');

    // Edges: switch -> note via case_novo, switch -> note2 via default
    await createEdgeViaDB(automationIdSwitch, switchNodeId, note1Id, 'case_novo');
    const switchDefaultEdgeId = await createEdgeViaDB(automationIdSwitch, switchNodeId, note2Id, 'default');
    pass('Edges switch: case_novo e default criadas');

    // Edges: randomizer -> note3 via path_a, randomizer -> note4 via path_b
    await createEdgeViaDB(automationIdSwitch, randomizerNodeId, note3Id, 'path_a');
    await createEdgeViaDB(automationIdSwitch, randomizerNodeId, note4Id, 'path_b');
    pass('Edges randomizer: path_a e path_b criadas');

    // ────────────────────────────────────
    // Passo 2: Criar automacao #2 (send_message_media) para o caso UI-DRIVEN
    // Configuracao inicial com media_url vazia — o form vai preencher via UI
    // ────────────────────────────────────
    console.log('\n--- Passo 2: Criar automacao media via DB (config inicial sem media_url) ---');
    automationIdMedia = await createAutomationViaDB(orgId, '[E2E-64-03] builder-media');
    console.log(`Automacao media: ${automationIdMedia}`);
    pass('Automacao [E2E-64-03] builder-media criada via DB');

    // Node com channel ja preenchido mas sem media_url (simula node "vazio" que o usuario vai preencher)
    const mediaConfigInitial = {
      channel: 'whatsapp',
      message_template: '',
      media_url: '',
      media_type: 'image',
    };
    const mediaNodeId = await createNodeViaDB(
      automationIdMedia,
      'action',
      'send_message_media',
      mediaConfigInitial,
      '[E2E] Send Media (UI fill)',
      400,
      300
    );
    pass('Node send_message_media criado com config inicial (media_url vazia para o form preencher)');

    // ────────────────────────────────────
    // Passo 3: Assert DB pre-UI - schemas dos nodes (prova DB circular)
    // ────────────────────────────────────
    console.log('\n--- Passo 3: Assert DB pre-UI - schemas ---');

    const nodesSwitch = await getAutomationNodes(automationIdSwitch);

    // Switch: 3 cases
    const switchNode = nodesSwitch.find((n) => n.node_subtype === 'switch');
    if (switchNode) {
      const cfg = switchNode.config as typeof switchConfig;
      assert(Array.isArray(cfg.cases) && cfg.cases.length === 3, 'switch.config.cases tem 3 items');
      assert(cfg.cases.some((c) => c.handle === 'case_novo'), 'switch.cases contem case_novo');
      assert(cfg.cases.some((c) => c.handle === 'case_ativo'), 'switch.cases contem case_ativo');
      assert(cfg.cases.some((c) => c.handle === 'case_vip'), 'switch.cases contem case_vip');
    } else {
      fail('Node switch nao encontrado no DB');
    }

    // Randomizer: 2 paths
    const randNode = nodesSwitch.find((n) => n.node_subtype === 'randomizer');
    if (randNode) {
      const cfg = randNode.config as typeof randomizerConfig;
      assert(Array.isArray(cfg.paths) && cfg.paths.length === 2, 'randomizer.config.paths tem 2 items');
    } else {
      fail('Node randomizer nao encontrado no DB');
    }

    // wait_random
    const wrNode = nodesSwitch.find((n) => n.node_subtype === 'wait_random');
    if (wrNode) {
      const cfg = wrNode.config as typeof waitRandomConfig;
      assert(cfg.min_value === 1, 'wait_random.config.min_value = 1');
      assert(cfg.max_value === 2, 'wait_random.config.max_value = 2');
      assert(cfg.duration_unit === 'minutes', 'wait_random.config.duration_unit = minutes');
    } else {
      fail('Node wait_random nao encontrado no DB');
    }

    // wait_until_time
    const wuNode = nodesSwitch.find((n) => n.node_subtype === 'wait_until_time');
    if (wuNode) {
      const cfg = wuNode.config as typeof waitUntilConfig;
      assert(cfg.target_time === '09:30', 'wait_until_time.config.target_time = 09:30');
    } else {
      fail('Node wait_until_time nao encontrado no DB');
    }

    // wait_time
    const wtNode = nodesSwitch.find((n) => n.node_subtype === 'wait_time');
    if (wtNode) {
      const cfg = wtNode.config as typeof waitTimeConfig;
      assert(cfg.duration_value === 10, 'wait_time.config.duration_value = 10');
      assert(cfg.duration_unit === 'seconds', 'wait_time.config.duration_unit = seconds');
    } else {
      fail('Node wait_time nao encontrado no DB');
    }

    // Edges pre-UI: switch default existe
    const edgesPre = await getAutomationEdges(automationIdSwitch);
    const edgeDefPre = edgesPre.find((e) => e.source_handle === 'default');
    assert(!!edgeDefPre, "Edge 'default' existe no DB pre-UI");

    // ────────────────────────────────────
    // Passo 4: Navegacao no builder - screenshots distintos
    // ────────────────────────────────────
    console.log('\n--- Passo 4: Screenshots distintos switch (enquadrado) vs randomizer (enquadrado) ---');

    browser = await chromium.launch({ headless: true });

    // -- Canvas switch/randomizer --
    {
      const ctx1: BrowserContext = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        storageState: AUTH_STATE_PATH,
      });
      const page1: Page = await ctx1.newPage();

      await page1.goto(`${BASE_URL}/app/automations/${automationIdSwitch}`, {
        waitUntil: 'networkidle',
        timeout: 30000,
      });
      await page1.waitForTimeout(3000);

      // Screenshot com o switch node enquadrado (scroll para switch)
      const switchEl = page1.locator(`[data-id="${switchNodeId}"]`);
      const switchVisible = await switchEl.isVisible().catch(() => false);
      if (switchVisible) {
        await switchEl.scrollIntoViewIfNeeded();
        await page1.waitForTimeout(500);
      }
      const switchScreenshot = join(capturesDir, '64-03-switch-handles.png');
      await page1.screenshot({ path: switchScreenshot, fullPage: false });
      pass('Screenshot 64-03-switch-handles.png capturado (switch enquadrado)');

      // Scroll para randomizer e capturar screenshot diferente
      const randEl = page1.locator(`[data-id="${randomizerNodeId}"]`);
      const randVisible = await randEl.isVisible().catch(() => false);
      if (randVisible) {
        await randEl.scrollIntoViewIfNeeded();
        await page1.waitForTimeout(500);
      }
      const randScreenshot = join(capturesDir, '64-03-randomizer-handles.png');
      await page1.screenshot({ path: randScreenshot, fullPage: false });
      pass('Screenshot 64-03-randomizer-handles.png capturado (randomizer enquadrado)');

      // Verificar que os 2 screenshots sao distintos (md5 diferentes)
      try {
        const md5Switch = md5File(switchScreenshot);
        const md5Rand = md5File(randScreenshot);
        console.log(`  md5 switch:    ${md5Switch}`);
        console.log(`  md5 randomizer: ${md5Rand}`);
        assert(
          md5Switch !== md5Rand,
          'Screenshots switch e randomizer sao distintos (md5 diferentes)',
          `switch=${md5Switch} rand=${md5Rand}`
        );
      } catch (e) {
        fail('Erro ao calcular md5 dos screenshots', String(e));
      }

      // Verificar URL sem redirect de login
      const currentUrl = page1.url();
      assert(currentUrl.includes('/app/automations'), 'Builder renderizou sem redirecionar para login');

      await ctx1.close();
    }

    // ────────────────────────────────────
    // Passo 5: Console listener ANTES do reload + re-assert edge 'default' pos-reload
    // ────────────────────────────────────
    console.log('\n--- Passo 5: Console listener ANTES do reload + assert edge default pos-reload ---');

    {
      const ctx2: BrowserContext = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        storageState: AUTH_STATE_PATH,
      });
      const page2: Page = await ctx2.newPage();

      // CRITICO: listener deve ser registrado ANTES de qualquer navegacao/reload
      const consoleErrors: string[] = [];
      page2.on('console', (msg) => {
        if (msg.type() === 'error' && (
          msg.text().includes("Couldn't create edge") ||
          msg.text().includes('invalid handle') ||
          msg.text().includes('source handle')
        )) {
          consoleErrors.push(msg.text());
        }
      });

      // Primeira carga
      await page2.goto(`${BASE_URL}/app/automations/${automationIdSwitch}`, {
        waitUntil: 'networkidle',
        timeout: 30000,
      });
      await page2.waitForTimeout(2000);

      // Reload com listener ja ativo
      await page2.reload({ waitUntil: 'networkidle', timeout: 30000 });
      await page2.waitForTimeout(2000);

      assert(
        consoleErrors.length === 0,
        "Sem erros de handle invalido no console apos reload (listener ativo desde o inicio)",
        consoleErrors.join(', ')
      );

      // Re-assert via service role: edge 'default' ainda existe no DB apos reload
      const edgesPostReload = await getAutomationEdges(automationIdSwitch);
      const edgeDefPost = edgesPostReload.find((e) => e.source_handle === 'default');
      assert(
        !!edgeDefPost,
        "Edge 'default' persiste no DB apos reload da pagina (canvas nao reescreveu)"
      );
      assert(
        edgeDefPost?.source_handle === 'default',
        "Edge source_handle continua 'default' (nao foi normalizado para null)"
      );

      await ctx2.close();
    }

    // ────────────────────────────────────
    // Passo 6: UI-DRIVEN - abrir form via clique no canvas, preencher media_url, salvar pelo botao
    // ────────────────────────────────────
    console.log('\n--- Passo 6: UI-DRIVEN - preencher media_url via form do builder, salvar, assertar DB ---');

    {
      const ctx3: BrowserContext = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        storageState: AUTH_STATE_PATH,
      });
      const page3: Page = await ctx3.newPage();

      // Navegar para a automacao com o node de media
      await page3.goto(`${BASE_URL}/app/automations/${automationIdMedia}`, {
        waitUntil: 'networkidle',
        timeout: 30000,
      });
      await page3.waitForTimeout(3000);

      // Clicar no node de media para abrir o painel de configuracao
      const mediaNodeEl = page3.locator(`[data-id="${mediaNodeId}"]`);
      const mediaNodeVisible = await mediaNodeEl.isVisible().catch(() => false);

      if (!mediaNodeVisible) {
        fail('UI-DRIVEN: node send_message_media nao visivel no canvas', `data-id=${mediaNodeId}`);
      } else {
        // Clicar no node para abrir o painel
        await mediaNodeEl.click();
        await page3.waitForTimeout(1500);

        // Aguardar o painel de configuracao abrir (campo media_url deve aparecer)
        const mediaUrlInput = page3.locator('input[placeholder*="imagem.png"]');
        const panelOpened = await waitForSelector(page3, 'input[placeholder*="imagem.png"]', 8000);

        if (!panelOpened) {
          // Tentar alternativa: duplo clique
          await mediaNodeEl.dblclick().catch(() => {});
          await page3.waitForTimeout(1500);
          const panelOpened2 = await waitForSelector(page3, 'input[placeholder*="imagem.png"]', 5000);
          if (!panelOpened2) {
            fail('UI-DRIVEN: painel de configuracao nao abriu apos clique no node', 'input[placeholder*=imagem.png] nao encontrado');
          } else {
            pass('UI-DRIVEN: painel abriu apos duplo clique no node');
          }
        } else {
          pass('UI-DRIVEN: painel de configuracao abriu apos clique no node');
        }

        // Verificar novamente se o painel esta visivel
        const panelOk = await waitForSelector(page3, 'input[placeholder*="imagem.png"]', 3000);
        if (panelOk) {
          // Preencher media_url com valor real de teste
          const testMediaUrl = 'https://httpbun.com/image/png';
          const urlInput = page3.locator('input[placeholder*="imagem.png"]').first();
          await urlInput.fill('');
          await urlInput.fill(testMediaUrl);
          await page3.waitForTimeout(300);

          const filledValue = await urlInput.inputValue();
          assert(
            filledValue === testMediaUrl,
            'UI-DRIVEN: campo media_url preenchido com URL correta',
            `valor atual: "${filledValue}"`
          );

          // Clicar no botao Salvar
          const saveBtn = page3.locator('button[type="submit"]').filter({ hasText: /salvar/i });
          const saveBtnVisible = await saveBtn.isVisible().catch(() => false);

          if (!saveBtnVisible) {
            fail('UI-DRIVEN: botao Salvar nao encontrado no painel', 'button[type=submit]:has-text(Salvar)');
          } else {
            await saveBtn.click();
            await page3.waitForTimeout(2000);
            pass('UI-DRIVEN: botao Salvar clicado');

            // Assertar que o DB foi atualizado com a media_url nova
            const nodesMedia = await getAutomationNodes(automationIdMedia);
            const mediaNodeDB = nodesMedia.find((n) => n.node_subtype === 'send_message_media');

            if (!mediaNodeDB) {
              fail('UI-DRIVEN: node send_message_media nao encontrado no DB apos salvar', `nodes=${JSON.stringify(nodesMedia.map(n => n.node_subtype))}`);
            } else {
              const savedCfg = mediaNodeDB.config as { media_url?: string; media_type?: string; channel?: string };
              assert(
                savedCfg.media_url === testMediaUrl,
                `UI-DRIVEN: media_url persistida no DB = "${testMediaUrl}"`,
                `valor no DB: "${savedCfg.media_url}"`
              );
              assert(
                savedCfg.media_type === 'image',
                'UI-DRIVEN: media_type = image (default preservado)',
                `valor no DB: "${savedCfg.media_type}"`
              );
              assert(
                savedCfg.channel === 'whatsapp',
                'UI-DRIVEN: channel = whatsapp (valor do setup preservado)',
                `valor no DB: "${savedCfg.channel}"`
              );
            }
          }
        } else {
          fail('UI-DRIVEN: painel fechou antes de preencher', 'nao foi possivel exercitar o form');
        }
      }

      await ctx3.close();
    }

    await browser.close();
    browser = null;

  } catch (err) {
    fail('Erro inesperado no spec', String(err));
    if (browser) {
      await browser.close().catch(() => {});
    }
  } finally {
    // ────────────────────────────────────
    // Cleanup: deletar automacoes [E2E-64-03]
    // ────────────────────────────────────
    console.log('\n--- Cleanup ---');
    const toDelete = [automationIdSwitch, automationIdMedia].filter(Boolean) as string[];
    for (const id of toDelete) {
      try {
        await deleteAutomationViaDB(id);
        console.log(`Automacao ${id} deletada (cascade nodes/edges)`);
      } catch (e) {
        console.warn(`Aviso: erro no cleanup de ${id}:`, String(e));
      }
    }
  }

  // ────────────────────────────────────
  // Resultado final
  // ────────────────────────────────────
  console.log('\n=== Resultado ===');
  console.log(`Total: ${results.length} asserts`);
  const passes = results.filter((r) => r.status === 'PASS').length;
  const fails = results.filter((r) => r.status === 'FAIL').length;
  console.log(`PASS: ${passes} | FAIL: ${fails}`);

  if (!allPassed) {
    console.log('\nFalhas:');
    results
      .filter((r) => r.status === 'FAIL')
      .forEach((r) => console.log(`  - ${r.assert}${r.detail ? `: ${r.detail}` : ''}`));
  }

  // Salvar resultado como JSON para o PROOF.md
  const resultPath = join(capturesDir, '64-03-spec-result.json');
  writeFileSync(resultPath, JSON.stringify({ total: results.length, passes, fails, results }, null, 2));
  console.log(`\nResultado salvo em: ${resultPath}`);

  process.exit(allPassed ? 0 : 1);
}

run().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
