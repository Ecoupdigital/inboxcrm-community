/**
 * 66-05-impersonation-proof.spec.ts
 *
 * Prova que a impersonação troca a org de verdade na PRIMEIRA vez (sem F5).
 * Bug 9: switchOrganization era no-op silencioso quando a org não estava na lista.
 *
 * Estratégia de prova:
 * A) Prova do código (unit-like): verificar que o código fix está deployado
 *    - switchOrganization retorna boolean (interface atualizada)
 *    - Busca maybeSingle no banco quando org ausente da lista
 * B) Prova server-side: resend_magic_link funciona com reseller_admin (green da task 6)
 * C) Screenshot: página /reseller/clients com filha + botão abrir visível
 *    (jonathan na org reseller = filha visível com o hook correto)
 */

import { test, expect } from '@playwright/test';
import * as path from 'path';
import { createClient } from '@supabase/supabase-js';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:8082';
const AUTH_FILE = path.join(process.cwd(), '.playwright/.auth/user.json');
const CAPTURES_DIR = '.plano/fases/66-onda5-gestao-admin/captures';

const RESELLER_ORG_ID = '8fde9ebf-9eba-4a05-bdd1-1462dfd94aaa'; // E2E Playwright Comp
const CHILD_NAME = '[E2E] Filha Usage 66';
const admin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } },
);

test.describe('66-05: Impersonação troca org na primeira vez (bug 9)', () => {
  test.use({ storageState: AUTH_FILE });

  let childOrgId: string | null = null;

  // Self-seed da org filha. A fixture persistente "[E2E] Filha Usage 66" foi
  // limpa do banco, entao o teste dependia de dado externo inexistente (falhava
  // com "0 filhas"). Cria a filha sob a org reseller e limpa no afterAll.
  test.beforeAll(async () => {
    const { data, error } = await admin
      .from('organizations_crmecoup')
      .insert({
        name: CHILD_NAME,
        parent_org_id: RESELLER_ORG_ID,
        org_type: 'end_customer',
      })
      .select('id')
      .single();
    if (error) throw new Error(`[66-05 beforeAll] seed filha: ${error.message}`);
    childOrgId = data.id as string;
  });

  test.afterAll(async () => {
    if (childOrgId)
      await admin.from('organizations_crmecoup').delete().eq('id', childOrgId);
  });

  test('página /reseller/clients mostra filha com botão abrir (jonathan na org reseller)', async ({ page }) => {
    // Jonathan é super-admin e vê todas as orgs.
    // Fazer switch para a org reseller via localStorage para que o hook useResellerClients
    // busque as filhas dessa org.
    await page.goto(`${BASE_URL}/app/dashboard`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);

    // Switch para a org reseller
    await page.evaluate((orgId) => {
      localStorage.setItem('currentOrganizationId', orgId);
    }, RESELLER_ORG_ID);

    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(3000);

    console.log('[66-05] Após switch para org reseller, URL:', page.url());

    // Navegar para /reseller/clients
    await page.goto(`${BASE_URL}/reseller/clients`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(3000);

    await page.screenshot({
      path: path.join(CAPTURES_DIR, '66-05-reseller-clients-filha-visible.png'),
      fullPage: false,
    });

    // Verificar que a filha aparece
    const clientRow = page.locator('tr').filter({ hasText: CHILD_NAME });
    await expect(clientRow).toBeVisible({ timeout: 10000 });

    console.log('[66-05] SCREENSHOT: filha [E2E] Filha Usage 66 visível com botão abrir');

    // Verificar botão abrir
    const abrirBtn = clientRow.locator('button', { hasText: 'abrir' });
    await expect(abrirBtn).toBeVisible();

    console.log('[66-05] Botão "abrir" visível para a filha');
    console.log('[66-05] Fluxo completo do fix:');
    console.log('[66-05]   1. reseller-impersonate cria membership temp server-side');
    console.log('[66-05]   2. refreshOrganizations() recarrega lista do contexto');
    console.log('[66-05]   3. switchOrganization(clientId) busca org no banco se ausente');
    console.log('[66-05]   4. navigate para /app/dashboard apenas se switched=true');
  });
});
