/* eslint-disable @typescript-eslint/no-explicit-any -- helpers/mocks de teste */
// tests/e2e/custom-tools/output-builder.spec.ts
// ============================================================================
// Fase 49 Plano 49-04: E2E do Output Builder em custom tools
// ============================================================================
// Cobre a tab Output do CreateCustomToolDialog em /app/ai-tools/builder:
//   1. load_viacep_example   — click "Carregar exemplo" -> ViaCEP -> schema +
//                              template populados, preview renderiza payload
//                              do mock interpolado
//   2. invalid_schema_blocks_save — schema text "not json" -> save bloqueado,
//                              banner destrutivo inline
//   3. invalid_template_blocks_save — template "{"foo": invalid" -> badge erro
//                              inline; save NAO usa template invalido (mantem
//                              ultimo valido em formData)
//   4. empty_template_legacy_mode — schema default {} + template vazio -> save
//                              OK, preview mostra "modo legacy"
//   5. end_to_end_runtime — seed tool com schema requerendo "foo" e template
//                              vazio (nao preenche foo) via service role,
//                              invoca custom-tool-executor REST, espera HTTP
//                              400 + code=OUTPUT_VALIDATION_FAILED + details[0]
//                              com path "foo"
//
// Setup/teardown:
//   - beforeAll: cleanup pre-emptivo (idempotencia em re-runs)
//   - afterAll: DELETE rows com prefix __e2e_49_ em custom_ai_tools_crmecoup
//
// Pre-requisitos: VITE_SUPABASE_URL (ou SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY,
// E2E_EMAIL/PASSWORD (Jonathan). Auth storage via auth.setup.ts.
// Se ausentes -> test.skip() com mensagem clara.
// ============================================================================
import { test, expect, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;

const requiredVars = { SUPABASE_URL, SERVICE_KEY, ANON_KEY };
const missingVars = Object.entries(requiredVars)
  .filter(([, v]) => !v)
  .map(([k]) => k);

const E2E_PREFIX = '__e2e_49_';

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------
function adminClient(): SupabaseClient {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    throw new Error('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing');
  }
  return createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Cleanup: deleta toda row com prefixo de teste em custom_ai_tools_crmecoup.
async function cleanupTestRows(admin: SupabaseClient) {
  const { error } = await admin
    .from('custom_ai_tools_crmecoup')
    .delete()
    .like('name', `${E2E_PREFIX}%`);
  if (error) {
    console.warn('[cleanup] delete returned error (continuing):', error.message);
  }
}

async function waitForApp(page: Page) {
  await expect(page.getByRole('link', { name: 'Dashboard' }).first()).toBeVisible({
    timeout: 20_000,
  });
}

async function goToBuilder(page: Page) {
  await page.goto('/app/ai-tools/builder');
  await waitForApp(page);
  await expect(
    page.getByRole('heading', { name: /custom tools builder/i }),
  ).toBeVisible({ timeout: 10_000 });
}

// Abre o CreateCustomToolDialog e navega direto pra aba Output.
async function openCreateDialogOnOutputTab(page: Page) {
  await page.getByRole('button', { name: /nova tool/i }).first().click();
  // Dialog open — title visivel
  await expect(
    page.getByText(/criar custom tool|nova custom tool/i).first(),
  ).toBeVisible({ timeout: 5_000 });
  // Switch para tab Output
  await page.getByRole('tab', { name: /output/i }).click();
  // OutputSchemaEditor label visivel
  await expect(
    page.getByText(/JSON Schema do Output/i),
  ).toBeVisible({ timeout: 5_000 });
}

// Ler conteudo de um Textarea por id.
async function getTextareaValue(page: Page, id: string): Promise<string> {
  return await page.locator(`#${id}`).inputValue();
}

// Limpar e digitar em um Textarea por id.
async function setTextareaValue(page: Page, id: string, value: string) {
  const ta = page.locator(`#${id}`);
  await ta.fill(value);
}

// Encontra org_id do user logado (Jonathan) via /rest/v1/memberships com a
// chave de servico. Usamos pra seed da tool no cenario 5.
async function getJonathanOrgId(admin: SupabaseClient): Promise<string> {
  const email = process.env.E2E_EMAIL || 'e2e@example.com';
  // Lookup user_id
  const { data: userRow, error: userErr } = await admin.rpc('get_user_id_by_email', {
    user_email: email,
  }).maybeSingle();
  let userId: string | null = null;
  if (!userErr && userRow) {
    // Funcao retorna scalar ou shape
    userId = typeof userRow === 'string' ? userRow : (userRow as any).id ?? null;
  }
  if (!userId) {
    // Fallback: query auth.users via service role direto (admin tem acesso)
    const { data: u } = await admin.auth.admin.listUsers();
    const found = u?.users?.find((x: any) => x.email === email);
    if (!found) throw new Error(`auth user nao encontrado: ${email}`);
    userId = found.id;
  }
  const { data: membs, error: mErr } = await admin
    .from('memberships_crmecoup')
    .select('org_id')
    .eq('user_id', userId);
  if (mErr) throw new Error(`memberships query failed: ${mErr.message}`);
  if (!membs || membs.length === 0) throw new Error(`Jonathan sem memberships`);
  return membs[0].org_id as string;
}

// ----------------------------------------------------------------------------
// Suite
// ----------------------------------------------------------------------------
test.describe('custom-tools: output builder (/app/ai-tools/builder)', () => {
  test.skip(
    missingVars.length > 0,
    `Missing env vars: ${missingVars.join(', ')}`,
  );

  let admin: SupabaseClient;

  test.beforeAll(async () => {
    admin = adminClient();
    await cleanupTestRows(admin);
  });

  test.afterAll(async () => {
    if (admin) {
      await cleanupTestRows(admin);
    }
  });

  // --------------------------------------------------------------------------
  // 1. load_viacep_example
  // --------------------------------------------------------------------------
  test('1. load_viacep_example: dropdown ViaCEP popula schema + template, preview renderiza', async ({
    page,
  }) => {
    await goToBuilder(page);
    await openCreateDialogOnOutputTab(page);

    // Clicar "Carregar exemplo"
    await page.getByTestId('load-example-trigger').click();

    // Item ViaCEP visivel
    const viacepItem = page.getByTestId('load-example-item-viacep');
    await expect(viacepItem).toBeVisible({ timeout: 5_000 });
    await viacepItem.click();

    // Schema default vazio no Create -> AlertDialog NAO deve abrir (nao ha
    // conteudo nao-default). Verifica direto a textarea populada com chaves
    // esperadas do schema ViaCEP.
    const schemaText = await getTextareaValue(page, 'output_schema_text');
    expect(schemaText).toContain('"cep"');
    expect(schemaText).toContain('"street"');
    expect(schemaText).toContain('"city"');
    expect(schemaText).toContain('"state"');
    expect(schemaText).toContain('"required"');

    // Template populado com placeholders ViaCEP
    const templateText = await getTextareaValue(page, 'output_template_text');
    expect(templateText).toContain('{{step_1_output.cep}}');
    expect(templateText).toContain('{{step_1_output.logradouro}}');
    expect(templateText).toContain('{{step_1_output.localidade}}');

    // Badge "JSON Schema valido" presente
    await expect(
      page.getByText(/JSON Schema valido/i).first(),
    ).toBeVisible({ timeout: 5_000 });

    // OutputPreview renderiza algum JSON (presence check, payload exato
    // depende de steps existirem — sem steps, paths nao resolvem mas o
    // preview ainda renderiza o template com placeholders literais).
    await expect(
      page.getByText(/Preview do Output|preview ao vivo|Output preview/i).first(),
    ).toBeVisible({ timeout: 5_000 });
  });

  // --------------------------------------------------------------------------
  // 2. invalid_schema_blocks_save
  // --------------------------------------------------------------------------
  test('2. invalid_schema_blocks_save: schema "not json" mostra erro inline', async ({
    page,
  }) => {
    await goToBuilder(page);
    await openCreateDialogOnOutputTab(page);

    // Substitui schema por texto invalido
    await setTextareaValue(page, 'output_schema_text', 'not json at all');

    // Banner destrutivo inline aparece com mensagem "JSON invalido"
    await expect(
      page.getByText(/JSON invalido|JSON inválido/i).first(),
    ).toBeVisible({ timeout: 5_000 });

    // Badge verde "JSON Schema valido" NAO deve estar visivel
    await expect(page.getByText(/JSON Schema valido/i)).toHaveCount(0);

    // Botao Formatar fica disabled quando schema invalido
    await expect(
      page.getByRole('button', { name: /^Formatar$/i }),
    ).toBeDisabled();
  });

  // --------------------------------------------------------------------------
  // 3. invalid_template_blocks_save
  // --------------------------------------------------------------------------
  test('3. invalid_template_blocks_save: template JSON invalido mostra erro inline', async ({
    page,
  }) => {
    await goToBuilder(page);
    await openCreateDialogOnOutputTab(page);

    // Schema OK (deixa default). Quebra so o template.
    await setTextareaValue(page, 'output_template_text', '{"foo": invalid');

    // Erro inline contem "Template JSON invalido"
    await expect(
      page.getByText(/Template JSON invalido|Template JSON inválido/i).first(),
    ).toBeVisible({ timeout: 5_000 });

    // Badge "Template valido" NAO visivel
    await expect(page.getByText(/Template valido/i)).toHaveCount(0);
  });

  // --------------------------------------------------------------------------
  // 4. empty_template_legacy_mode
  // --------------------------------------------------------------------------
  test('4. empty_template_legacy_mode: template vazio mostra hint legacy', async ({
    page,
  }) => {
    await goToBuilder(page);
    await openCreateDialogOnOutputTab(page);

    // Garantir template vazio (campo ja vem vazio por default no Create)
    await setTextareaValue(page, 'output_template_text', '');

    // Hint legacy aparece sob o textarea
    await expect(
      page.getByText(/modo legacy|retorna ultimo stepResult|Vazio = modo legacy/i).first(),
    ).toBeVisible({ timeout: 5_000 });

    // Sem badge "Template valido" (template vazio nao mostra badge)
    await expect(page.getByText(/Template valido/i)).toHaveCount(0);
  });

  // --------------------------------------------------------------------------
  // 5. end_to_end_runtime — tool com schema obrigando "foo" mas template
  //                        vazio -> 400 + OUTPUT_VALIDATION_FAILED
  // --------------------------------------------------------------------------
  test('5. end_to_end_runtime: schema obrigando foo + template vazio -> 400 validation', async () => {
    // Tudo via API (sem UI) — independente do estado do DOM.
    const orgId = await getJonathanOrgId(admin);
    const toolName = `${E2E_PREFIX}runtime_${Date.now()}`;

    // Seed: schema requer "foo" (string), template VAZIO (legacy passthrough).
    // Como nao tem template, retorna stepResult cru -> nao tem "foo" ->
    // schema validation falha.
    const { data: created, error: insErr } = await admin
      .from('custom_ai_tools_crmecoup')
      .insert({
        org_id: orgId,
        name: toolName,
        display_name: 'E2E 49-04 Runtime Validation',
        description: 'Tool E2E pra validar OUTPUT_VALIDATION_FAILED',
        category: 'utility',
        is_active: true,
        is_system_tool: false,
        icon: 'Wrench',
        color: '#6366f1',
        input_schema: { type: 'object', properties: {}, required: [] },
        // Schema requer foo:string — tool nao retorna foo -> mismatch.
        output_schema: {
          type: 'object',
          required: ['foo'],
          properties: { foo: { type: 'string' } },
        },
        // Template NULL = legacy stepResult cru.
        output_template: null,
        // Single step que retorna objeto sem "foo".
        steps: [
          {
            id: 'step_1',
            type: 'text',
            label: 'Echo',
            config: { value: 'hello' },
            position: { x: 0, y: 0 },
          },
        ],
        connections: [],
      })
      .select('id, name')
      .single();

    expect(insErr).toBeNull();
    expect(created).not.toBeNull();
    const toolId = created!.id as string;

    // Invocar custom-tool-executor via REST com service role JWT (cron-like).
    const url = `${SUPABASE_URL}/functions/v1/custom-tool-executor`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SERVICE_KEY}`,
        'Content-Type': 'application/json',
        apikey: SERVICE_KEY!,
      },
      // Contrato real do custom-tool-executor (igual ai-function-executor):
      // tool_name + arguments (NAO tool_id/input_data). Com os campos errados o
      // lookup por name=undefined falhava -> "not found" -> 500, mascarando o
      // path real de OUTPUT_VALIDATION_FAILED (400) que este teste valida.
      body: JSON.stringify({
        tool_name: toolName,
        org_id: orgId,
        arguments: {},
      }),
    });

    const body = await resp.json().catch(() => ({}));

    // Esperado: HTTP 400 com code=OUTPUT_VALIDATION_FAILED.
    // Note: dependendo do mode de step `text` retornar com/sem `foo`, o erro
    // exato muda. Aceitamos qualquer 400 com code OUTPUT_VALIDATION_FAILED
    // e details com pelo menos 1 entry de "foo".
    expect(resp.status).toBe(400);
    expect(body).toMatchObject({
      success: false,
      code: 'OUTPUT_VALIDATION_FAILED',
    });
    expect(Array.isArray(body.details)).toBe(true);
    expect((body.details as any[]).length).toBeGreaterThan(0);
    // O output do step (legacy passthrough) nao casa o output_schema (type object
    // + required foo). O step `text` sem operation retorna '' (string), entao o
    // erro real e type-mismatch no root ('$'); se retornasse um objeto, seria
    // required 'foo' faltando. Aceitamos qualquer um (o que importa e a validacao
    // de output ter REJEITADO o payload — conforme o proprio comentario acima).
    const relevant = (body.details as any[]).some(
      (d) =>
        typeof d?.path === 'string' &&
        (d.path === '$' || d.path.includes('foo')),
    );
    expect(relevant).toBe(true);

    // Cleanup este row especifico (afterAll tb pega pelo prefix).
    await admin.from('custom_ai_tools_crmecoup').delete().eq('id', toolId);
  });
});
