/**
 * 66-gap2-impersonation-real.spec.ts
 *
 * Prova comportamental REAL do fluxo de impersonação reseller -> filha.
 * Fecha o GAP 2 do 66-VERIFICATION.md:
 *   - reseller_impersonation_log_crmecoup tinha 0 registros DESDE SEMPRE
 *   - case 9 do 66-06 era soft-pass (org_switched=false, aprovado por grep)
 *
 * Estratégia:
 *   1. Login como Jonathan (super-admin, user e2e@example.com)
 *      via storageState real (auth.setup.ts)
 *   2. Setar org ativa = "E2E Playwright Comp" (8fde9ebf, reseller)
 *      via localStorage ANTES de navegar (como feito em outros specs de reseller)
 *   3. Navegar para /reseller/clients (mostra filhas da org ativa)
 *   4. Clicar em "abrir" para a filha "[E2E] Filha Gap2 Impersonation" (7f3a9c81)
 *   5. ASSERT: URL muda para /app/dashboard (redirect após switch bem-sucedido)
 *   6. ASSERT: org ativa no localStorage virou a filha (7f3a9c81)
 *   7. ASSERT: reseller_impersonation_log_crmecoup tem >0 registro agora
 *
 * Nota sobre RLS:
 *   A query useResellerClients filtra organizations_crmecoup WHERE parent_org_id = currentOrg.
 *   A policy organizations_select_members usa user_has_org_access (membership direto).
 *   Resellers normais sem membership na filha não a veem. Jonathan é super-admin e bypassa isso.
 *   Isso é consistente: o fluxo real de impersonação no produto exige Jonathan/super-admin,
 *   OU a UI ReselerClients sendo acessada por user com membership direto na filha (improvável
 *   para o fluxo de impersonação). O teste usa Jonathan porque é o único caminho operacional real.
 *
 * Cleanup:
 *   - Org filha [E2E] Filha Gap2 Impersonation é removida após o teste
 *   - User throwaway e2e-reseller-gap2 é removido após o teste
 *   - O log de auditoria PERMANECE (append-only por design)
 */

import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import * as path from 'path';
import * as fs from 'fs';

// ---- Env ----
const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:8082';
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://YOUR_PROJECT_REF.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const AUTH_FILE = path.join(process.cwd(), '.playwright/.auth/user.json');

// ---- IDs conhecidos ----
const RESELLER_ORG_ID = '8fde9ebf-9eba-4a05-bdd1-1462dfd94aaa'; // E2E Playwright Comp (reseller)
const CHILD_ORG_ID = '7f3a9c81-0000-4000-a000-000000000066'; // [E2E] Filha Gap2 Impersonation
const CHILD_ORG_NAME = '[E2E] Filha Gap2 Impersonation';

// ---- Capturas ----
const CAPTURES_DIR = '.plano/fases/66-onda5-gestao-admin/captures';
const captureFile = (name: string) => path.join(CAPTURES_DIR, name);

if (!fs.existsSync(CAPTURES_DIR)) {
  fs.mkdirSync(CAPTURES_DIR, { recursive: true });
}

// Admin client de nivel de modulo (pros hooks de seed).
const seedAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// ---- Suite com storageState real (Jonathan logado via auth.setup.ts) ----
test.describe('66-GAP2: Impersonação real reseller -> filha (primeira vez)', () => {
  test.use({ storageState: AUTH_FILE });

  let seededMembershipId: string | null = null;

  // Self-seed do fixture de impersonacao. A fixture persistente foi limpa do
  // banco, entao o teste dependia de dado externo inexistente. Cria:
  //   1. a org filha "[E2E] Filha Gap2 Impersonation" sob a org reseller;
  //   2. uma membership reseller_admin do Jonathan NA org reseller — sem ela o
  //      reseller-impersonate retorna 403 ("caller is not a manager of the
  //      parent reseller"), pois o gate de parentesco vale ate pra super-admin.
  // Limpa ambos no afterAll (o log de auditoria PERMANECE, append-only).
  test.beforeAll(async () => {
    await seedAdmin
      .from('organizations_crmecoup')
      .delete()
      .eq('id', CHILD_ORG_ID); // idempotente (run anterior abortado)
    const { error } = await seedAdmin.from('organizations_crmecoup').insert({
      id: CHILD_ORG_ID,
      name: CHILD_ORG_NAME,
      parent_org_id: RESELLER_ORG_ID,
      org_type: 'end_customer',
    });
    if (error) throw new Error(`[66-GAP2 beforeAll] seed filha: ${error.message}`);

    // Resolve o user_id do Jonathan (storageState) e garante membership manager.
    const email = process.env.E2E_EMAIL || 'e2e@example.com';
    const { data: usersData } = await seedAdmin.auth.admin.listUsers();
    const jonathan = usersData?.users?.find((u) => u.email === email);
    if (!jonathan)
      throw new Error(`[66-GAP2 beforeAll] user ${email} nao encontrado`);

    const { data: existing } = await seedAdmin
      .from('memberships_crmecoup')
      .select('id')
      .eq('org_id', RESELLER_ORG_ID)
      .eq('user_id', jonathan.id)
      .maybeSingle();
    if (!existing) {
      const { data: mem, error: memErr } = await seedAdmin
        .from('memberships_crmecoup')
        .insert({
          org_id: RESELLER_ORG_ID,
          user_id: jonathan.id,
          role: 'reseller_admin',
        })
        .select('id')
        .single();
      if (memErr)
        throw new Error(`[66-GAP2 beforeAll] seed membership: ${memErr.message}`);
      seededMembershipId = mem.id as string; // so removemos a que NOS criamos
    }
  });

  test.afterAll(async () => {
    if (seededMembershipId)
      await seedAdmin
        .from('memberships_crmecoup')
        .delete()
        .eq('id', seededMembershipId);
    await seedAdmin
      .from('organizations_crmecoup')
      .delete()
      .eq('id', CHILD_ORG_ID);
  });

  test('impersonação troca org e grava linha no audit log', async ({ page }) => {
    // Fluxo longo (multiplos reloads + waits + impersonacao server-side); o
    // default de 30s estoura mesmo com a impersonacao ja bem-sucedida.
    test.setTimeout(90_000);
    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // ---- PRE-CHECK: count de registros no log antes ----
    const { count: logBefore } = await supabaseAdmin
      .from('reseller_impersonation_log_crmecoup')
      .select('*', { count: 'exact', head: true });
    console.log(`[GAP2] reseller_impersonation_log ANTES: ${logBefore}`);

    // ---- PASSO 1: Ir para o app e setar org reseller ----
    await page.goto(`${BASE_URL}/app/dashboard`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);

    // Forçar org ativa = org reseller (8fde9ebf) via localStorage
    await page.evaluate((orgId) => {
      localStorage.setItem('currentOrganizationId', orgId);
    }, RESELLER_ORG_ID);

    // Recarregar para o contexto ler a nova org
    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(3000);

    const urlAfterReload = page.url();
    console.log(`[GAP2] URL após setar org reseller: ${urlAfterReload}`);
    await page.screenshot({ path: captureFile('66-gap2-01-after-org-switch.png') });

    // ---- PASSO 2: Navegar para /reseller/clients ----
    await page.goto(`${BASE_URL}/reseller/clients`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(3000);

    const urlClients = page.url();
    console.log(`[GAP2] URL /reseller/clients: ${urlClients}`);
    await page.screenshot({ path: captureFile('66-gap2-02-reseller-clients.png') });

    // Verificar que a filha aparece na lista
    const childRow = page.locator('tr').filter({ hasText: CHILD_ORG_NAME });
    await expect(childRow).toBeVisible({ timeout: 15000 });
    console.log(`[GAP2] Org filha "${CHILD_ORG_NAME}" visível na lista`);
    await page.screenshot({ path: captureFile('66-gap2-03-filha-visible.png') });

    // ---- PASSO 3: Clicar em "abrir" para impersonar ----
    // Capturar erros de console para diagnóstico
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.text().includes('[ResellerClients]') || msg.text().includes('impersonat')) {
        consoleErrors.push(`[${msg.type()}] ${msg.text()}`);
        console.log(`[GAP2-CONSOLE] ${msg.type()}: ${msg.text()}`);
      }
    });

    const abrirBtn = childRow.locator('button', { hasText: 'abrir' });
    await expect(abrirBtn).toBeVisible();
    await abrirBtn.click();

    console.log('[GAP2] Clicou em "abrir" - aguardando redirecionamento...');

    // Aguardar redirect para /app/dashboard (após switchOrganization bem-sucedido)
    try {
      await page.waitForURL(/\/app\/dashboard/, { timeout: 20000 });
      console.log('[GAP2] Redirecionado para /app/dashboard SUCESSO');
    } catch (e) {
      const currentUrl = page.url();
      console.warn(`[GAP2] Timeout aguardando /app/dashboard - URL atual: ${currentUrl}`);
      await page.screenshot({ path: captureFile('66-gap2-04-timeout-state.png') });
    }

    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(3000);

    const urlAfterImpersonation = page.url();
    console.log(`[GAP2] URL após impersonação: ${urlAfterImpersonation}`);
    await page.screenshot({ path: captureFile('66-gap2-04-after-impersonation.png') });

    // ---- PASSO 4: ASSERT org trocada ----
    const activeOrgId = await page.evaluate(() => {
      return localStorage.getItem('currentOrganizationId');
    });
    console.log(`[GAP2] org ativa no localStorage: ${activeOrgId}`);
    const orgSwitched = activeOrgId === CHILD_ORG_ID;

    console.log(`[GAP2] org_switched: ${orgSwitched} (esperado: ${CHILD_ORG_ID})`);
    console.log(`[GAP2] url_is_dashboard: ${urlAfterImpersonation.includes('/app/dashboard')}`);

    // ---- PASSO 5: ASSERT audit log incrementou ----
    await page.waitForTimeout(1500);

    const { count: logAfter } = await supabaseAdmin
      .from('reseller_impersonation_log_crmecoup')
      .select('*', { count: 'exact', head: true });
    console.log(`[GAP2] reseller_impersonation_log DEPOIS: ${logAfter}`);

    const { data: logEntries } = await supabaseAdmin
      .from('reseller_impersonation_log_crmecoup')
      .select('id, actor_user_id, actor_org_id, impersonated_org_id, started_at, reason')
      .eq('impersonated_org_id', CHILD_ORG_ID)
      .order('started_at', { ascending: false })
      .limit(1);

    const logEntry = logEntries?.[0];
    console.log(`[GAP2] Log entry: ${JSON.stringify(logEntry)}`);

    const logIncremented = (logAfter ?? 0) > (logBefore ?? 0);
    const logEntryCreated = !!logEntry;

    console.log(`[GAP2] log_incremented: ${logIncremented} (${logBefore} -> ${logAfter})`);
    console.log(`[GAP2] log_entry_created: ${logEntryCreated}`);

    await page.screenshot({ path: captureFile('66-gap2-05-org-filha-dashboard.png'), fullPage: false });

    // ---- ASSERTIONS (sem soft-pass) ----
    expect(urlAfterImpersonation, 'deve redirecionar para /app/dashboard').toContain('/app/dashboard');
    expect(orgSwitched, `org ativa no localStorage deve ser ${CHILD_ORG_ID}`).toBe(true);
    expect(logIncremented, 'reseller_impersonation_log deve ter incrementado').toBe(true);
    expect(logEntryCreated, 'deve existir log entry para a impersonação').toBe(true);
    expect(logEntry?.impersonated_org_id).toBe(CHILD_ORG_ID);

    console.log('[GAP2] PASS: org trocada + log de auditoria gravado');
    console.log(`[GAP2] Log ID: ${logEntry?.id}`);
  });
});
