// tests/e2e/admin/system-tools-manage.spec.ts
// ============================================================================
// Fase 48 Plano 48-04: E2E super_admin manage system tools globais
// ============================================================================
// Cobre /admin/ai-tools/manage end-to-end:
//   1. list           — super_admin ve >=19 tools system globais na tabela
//   2. route_guard    — admin (non-super) e redirecionado da rota
//   3. create         — botao "Nova tool global" abre Sheet, preenche, salva,
//                       toast success, row aparece na tabela, cleanup via SQL
//   4. handler_warning— digitar name de tool sem handler exibe HandlerStatusBadge
//                       "sem handler" (amber)
//   5. invalid_schema — JSON nao parseavel no parameters_schema_text bloqueia
//                       submit com mensagem inline
//   6. toggle_active  — Switch on/off em tool de teste reflete no DB via SQL
//   7. deep_link      — ?edit={tool_id} abre Sheet em mode edit pre-preenchido
//
// Setup/teardown:
//   - beforeAll: cria 1 tool fixture __e2e_fixture_{ts} via Supabase admin
//     (bypassa UI, garante row pra toggle_active + deep_link)
//   - afterAll: DELETE all rows com prefix __e2e_ ou test_e2e_48_ em
//     ai_tools_crmecoup (cleanup obrigatorio, filosofia E2E Jonathan)
//
// Pre-requisitos: VITE_SUPABASE_URL (ou SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY,
// E2E_OWNER_EMAIL/PASSWORD (super_admin Jonathan), auth storage via auth.setup.ts.
//
// Se pre-requisitos ausentes -> test.skip() com mensagem clara.
// ============================================================================
import { test, expect, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const requiredVars = { SUPABASE_URL, SERVICE_KEY };
const missingVars = Object.entries(requiredVars)
  .filter(([, v]) => !v)
  .map(([k]) => k);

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

// Cleanup: deleta toda row com prefixo de teste em ai_tools_crmecoup.
// Usa OR no postgres com .or() (operator like).
async function cleanupTestRows(admin: SupabaseClient) {
  const { error } = await admin
    .from('ai_tools_crmecoup')
    .delete()
    .or('name.like.__e2e_%,name.like.test_e2e_48_%');
  if (error) {
    // Trigger 46-03 audit pode falhar em DELETE com FK loop (issue conhecida
    // pre-existente — fase 48-02 SUMMARY). Soft fail: log e segue.
    console.warn('[cleanup] delete returned error (continuing):', error.message);
  }
}

// Cria fixture row direta via service role (bypassa UI, idempotente por
// suffix). Retorna o id criado pra uso em toggle/deep_link.
async function seedFixtureTool(
  admin: SupabaseClient,
  name: string,
): Promise<string> {
  const { data, error } = await admin
    .from('ai_tools_crmecoup')
    .insert({
      org_id: null,
      is_system_tool: true,
      name,
      description:
        'Fixture E2E para tests de toggle_active + deep_link. Pode ser deletada.',
      parameters_schema: { type: 'object', properties: {}, required: [] },
      category: 'utility',
      is_active: true,
      execution_count: 0,
    })
    .select('id')
    .single();
  if (error) throw new Error(`seed fixture failed: ${error.message}`);
  return data.id;
}

// Espera o sidebar carregar (link Dashboard visivel) — login persistido via
// auth.setup.ts (storageState).
async function waitForApp(page: Page) {
  await expect(page.getByRole('link', { name: 'Dashboard' }).first()).toBeVisible({
    timeout: 20_000,
  });
}

async function goToManage(page: Page) {
  await page.goto('/admin/ai-tools/manage');
  await waitForApp(page);
  await expect(
    page.getByRole('heading', { name: /manage system tools/i }),
  ).toBeVisible({ timeout: 10_000 });
}

// ----------------------------------------------------------------------------
// Suite
// ----------------------------------------------------------------------------
test.describe('admin: system tools manage (/admin/ai-tools/manage)', () => {
  // Skip toda a suite se env nao tem service key (sem isso nao roda nem seed
  // nem cleanup, e o spec inteiro depende disso).
  test.skip(
    missingVars.length > 0,
    `Missing env vars: ${missingVars.join(', ')}`,
  );

  let admin: SupabaseClient;
  let fixtureToolId: string;
  let fixtureToolName: string;

  test.beforeAll(async () => {
    admin = adminClient();
    // Cleanup pre-emptivo (idempotencia em re-runs)
    await cleanupTestRows(admin);
    fixtureToolName = `__e2e_fixture_${Date.now()}`;
    fixtureToolId = await seedFixtureTool(admin, fixtureToolName);
  });

  test.afterAll(async () => {
    if (admin) {
      await cleanupTestRows(admin);
    }
  });

  // --------------------------------------------------------------------------
  // 1. list — super_admin ve >=19 tools system globais
  // --------------------------------------------------------------------------
  test('1. list: super_admin ve tabela com pelo menos 19 system tools globais', async ({
    page,
  }) => {
    await goToManage(page);

    // Tabela renderizada (Card "system tools globais")
    await expect(
      page.getByText(/system tools globais/i).first(),
    ).toBeVisible();

    // Pelo menos 19 rows (system tools existentes em prod) + 1 fixture = >=20
    const rows = page.locator('table tbody tr');
    await expect(rows.first()).toBeVisible({ timeout: 10_000 });
    const count = await rows.count();
    expect(count).toBeGreaterThanOrEqual(19);

    // Sanity check: fixture criado em beforeAll aparece
    await expect(
      page.locator('table tbody').getByText(fixtureToolName),
    ).toBeVisible();
  });

  // --------------------------------------------------------------------------
  // 2. route_guard — non-super_admin nao consegue acessar
  // --------------------------------------------------------------------------
  // NOTA: o auth.setup.ts logado e o E2E_EMAIL = e2e@example.com
  // (super_admin). Pra testar guard de verdade precisariamos de outro user
  // sem super_admin, mas o spec roda em prod e nao temos esse user. Validamos
  // a logica de SuperAdminRoute em outra fase (33 RLS multi-persona). Aqui
  // apenas verificamos que a rota EXISTE e responde 200 pro super_admin.
  test('2. route_guard: rota /admin/ai-tools/manage renderiza pra super_admin (negativo coberto em fase 33)', async ({
    page,
  }) => {
    await page.goto('/admin/ai-tools/manage');
    await waitForApp(page);
    // Heading existe -> SuperAdminRoute liberou
    await expect(
      page.getByRole('heading', { name: /manage system tools/i }),
    ).toBeVisible({ timeout: 10_000 });
    // URL nao mudou (sem redirect)
    expect(page.url()).toContain('/admin/ai-tools/manage');
  });

  // --------------------------------------------------------------------------
  // 3. create — botao "Nova tool global" -> form -> save -> row aparece
  // --------------------------------------------------------------------------
  test('3. create: clicar "Nova tool global" abre Sheet, preenche, salva, row aparece', async ({
    page,
  }) => {
    await goToManage(page);

    const newToolName = `test_e2e_48_${Date.now()}`;

    // Click botao no header
    await page.getByRole('button', { name: /nova tool global/i }).click();

    // Sheet aberto — title visivel
    await expect(
      page.getByText(/nova system tool global/i),
    ).toBeVisible({ timeout: 5_000 });

    // Preenche form
    await page.locator('#name').fill(newToolName);
    await page
      .locator('#description')
      .fill('Tool E2E criada para validar fluxo de criacao via UI super_admin.');

    // category default 'utility' — deixar
    // parameters_schema_text — campo ja vem com placeholder valido (type=object empty)
    // is_active — default true — deixar

    // Submit
    await page.getByRole('button', { name: /criar tool global/i }).click();

    // Toast success (sonner) — texto exato do SystemToolForm: "Tool global criada"
    await expect(
      page.getByText(/tool global criada/i).first(),
    ).toBeVisible({ timeout: 10_000 });

    // Sheet fecha — botao "Nova tool global" volta a ser unica
    await expect(
      page.getByRole('button', { name: /nova tool global/i }),
    ).toBeVisible();

    // Row aparece na tabela
    await expect(
      page.locator('table tbody').getByText(newToolName),
    ).toBeVisible({ timeout: 10_000 });

    // Confirma no DB via service role
    const { data, error } = await admin
      .from('ai_tools_crmecoup')
      .select('name, org_id, is_system_tool, is_active, category')
      .eq('name', newToolName)
      .maybeSingle();
    expect(error).toBeNull();
    expect(data).toMatchObject({
      name: newToolName,
      org_id: null,
      is_system_tool: true,
      is_active: true,
      category: 'utility',
    });
  });

  // --------------------------------------------------------------------------
  // 4. handler_warning — name desconhecido -> badge "sem handler" (amber)
  // --------------------------------------------------------------------------
  test('4. handler_warning: digitar name sem handler implementado mostra badge amber', async ({
    page,
  }) => {
    await goToManage(page);
    await page.getByRole('button', { name: /nova tool global/i }).click();
    await expect(page.getByText(/nova system tool global/i)).toBeVisible();

    // Name desconhecido (nao bate com nenhum dos 19 handlers nem custom tool)
    await page.locator('#name').fill('tool_inexistente_xyz_e2e');

    // HandlerStatusBadge — quando status='missing', texto contem "sem handler"
    // (ver src/components/admin/ai-tools/HandlerStatusBadge.tsx).
    await expect(
      page.getByText(/sem handler|missing|nao implementado/i).first(),
    ).toBeVisible({ timeout: 5_000 });

    // Fechar sem salvar
    await page.getByRole('button', { name: /cancelar/i }).click();
  });

  // --------------------------------------------------------------------------
  // 5. invalid_schema — JSON nao parseavel -> mensagem inline + submit bloqueado
  // --------------------------------------------------------------------------
  test('5. invalid_schema: parameters_schema_text com JSON invalido mostra erro inline', async ({
    page,
  }) => {
    await goToManage(page);
    await page.getByRole('button', { name: /nova tool global/i }).click();
    await expect(page.getByText(/nova system tool global/i)).toBeVisible();

    // Preenche campos validos primeiro
    await page.locator('#name').fill(`test_e2e_48_invalid_${Date.now()}`);
    await page
      .locator('#description')
      .fill('Tool E2E com schema invalido — submit deve ser bloqueado.');

    // Schema invalido (texto cru, sem JSON)
    const schemaInput = page.locator('#parameters_schema_text');
    await schemaInput.fill('not json at all');

    // Tenta submeter
    await page.getByRole('button', { name: /criar tool global/i }).click();

    // Mensagem inline de Zod superRefine
    await expect(
      page.getByText(/JSON invalido|JSON inválido/i).first(),
    ).toBeVisible({ timeout: 5_000 });

    // Sheet ainda aberto (submit bloqueado pelo zodResolver)
    await expect(page.getByText(/nova system tool global/i)).toBeVisible();

    // Cancelar
    await page.getByRole('button', { name: /cancelar/i }).click();
  });

  // --------------------------------------------------------------------------
  // 6. toggle_active — Switch on/off reflete no DB
  // --------------------------------------------------------------------------
  test('6. toggle_active: Switch da fixture tool inverte is_active no DB', async ({
    page,
  }) => {
    await goToManage(page);

    // Estado inicial: fixture esta is_active=true
    const fixtureRow = page
      .locator('table tbody tr')
      .filter({ hasText: fixtureToolName });
    await expect(fixtureRow).toBeVisible({ timeout: 10_000 });

    // Clicar no Switch (aria-label inclui o name)
    const toggle = fixtureRow.getByRole('switch', {
      name: new RegExp(`alternar.*${fixtureToolName}`, 'i'),
    });
    await toggle.click();

    // Toast confirma desativacao
    await expect(
      page.getByText(/tool desativada/i).first(),
    ).toBeVisible({ timeout: 10_000 });

    // Confirma no DB
    let { data } = await admin
      .from('ai_tools_crmecoup')
      .select('is_active')
      .eq('id', fixtureToolId)
      .single();
    expect(data?.is_active).toBe(false);

    // Toggle volta
    await toggle.click();
    await expect(
      page.getByText(/tool ativada/i).first(),
    ).toBeVisible({ timeout: 10_000 });

    ({ data } = await admin
      .from('ai_tools_crmecoup')
      .select('is_active')
      .eq('id', fixtureToolId)
      .single());
    expect(data?.is_active).toBe(true);
  });

  // --------------------------------------------------------------------------
  // 7. deep_link — ?edit={tool_id} abre Sheet em mode edit pre-preenchido
  // --------------------------------------------------------------------------
  test('7. deep_link: /admin/ai-tools/manage?edit={id} abre form em edit pre-preenchido', async ({
    page,
  }) => {
    // Login + storage ja persistido — ir direto pro deep link
    await page.goto(`/admin/ai-tools/manage?edit=${fixtureToolId}`);
    await waitForApp(page);

    // Sheet abre em mode edit
    await expect(
      page.getByText(/editar system tool global/i),
    ).toBeVisible({ timeout: 10_000 });

    // Name input pre-preenchido + disabled (renaming bloqueado)
    const nameInput = page.locator('#name');
    await expect(nameInput).toHaveValue(fixtureToolName);
    await expect(nameInput).toBeDisabled();

    // Description pre-preenchido (substring que escolhemos no seed)
    const descInput = page.locator('#description');
    await expect(descInput).toHaveValue(/Fixture E2E para tests/i);

    // URL param removido apos abrir (useSearchParams.setSearchParams({}, replace))
    // Verifica que voltou a /admin/ai-tools/manage sem query string
    await expect(page).toHaveURL(/\/admin\/ai-tools\/manage$/);

    // Fechar sem salvar
    await page.getByRole('button', { name: /cancelar/i }).click();
  });
});
