// tests/e2e/reseller-charge-client.spec.ts
// ============================================================================
// Fase 22 Plano 22-10: E2E full-flow reseller -> cobranca cliente final
// ============================================================================
// Fluxo validado:
//   1. Login como reseller (E2E_RESELLER_EMAIL/PASSWORD)
//   2. Switch org pra cliente final (e2e_end_customer_permanent) via
//      /reseller/clients (impersonate — deliverable de 22-09)
//   3. Navegar /app/client-payments
//   4. Abrir dialog "nova cobranca" + preencher form + submeter
//   5. Validar row aparece na lista
//   6. Simular confirmacao via POST /v3/payments/{id}/receiveInCash (sandbox)
//   7. Aguardar realtime refetch + validar status=confirmed/received na UI
//
// Pre-requisitos (setup manual):
//   - Org "e2e_end_customer_permanent" criada, linkada a reseller existente
//   - Reseller tem subconta Asaas provisionada (via 22-05)
//   - Contact de teste via beforeAll (ou use contato existente)
//   - Credenciais: E2E_RESELLER_EMAIL, E2E_RESELLER_PASSWORD
//   - ASAAS_SANDBOX_KEY da subconta (ou master key com permissao)
//
// Se variaveis ausentes, teste e pulado com mensagem clara. Nao falha build.
//
// Dependencia: 22-09 (rota /reseller/clients com impersonate button).
// Enquanto 22-09 nao estiver merged, teste detecta isso e pula gracefully.
// ============================================================================
import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ASAAS_SANDBOX_KEY = process.env.ASAAS_SANDBOX_KEY;
const RESELLER_EMAIL = process.env.E2E_RESELLER_EMAIL;
const RESELLER_PASSWORD = process.env.E2E_RESELLER_PASSWORD;
const END_CUSTOMER_ORG_NAME =
  process.env.E2E_END_CUSTOMER_ORG_NAME || 'e2e_end_customer_permanent';
const ASAAS_BASE_URL = 'https://api-sandbox.asaas.com/v3';

const requiredVars = {
  SUPABASE_URL,
  SERVICE_KEY,
  ASAAS_SANDBOX_KEY,
  RESELLER_EMAIL,
  RESELLER_PASSWORD,
};

const missingVars = Object.entries(requiredVars)
  .filter(([, v]) => !v)
  .map(([k]) => k);

test.describe('Reseller charges end_customer via Asaas subaccount [22-10]', () => {
  let admin: SupabaseClient | null = null;
  let endCustomerOrgId: string | null = null;
  let testContactId: string | null = null;
  let createdAsaasPaymentId: string | null = null;
  let createdClientPaymentId: string | null = null;

  test.beforeAll(async () => {
    if (missingVars.length > 0) {
      test.skip(
        true,
        `Teste pulado: variaveis ausentes [${missingVars.join(', ')}]. ` +
          'Ver comentario no topo do arquivo pra setup.',
      );
      return;
    }
    admin = createClient(SUPABASE_URL!, SERVICE_KEY!);

    // Localizar org end_customer de teste (criada previamente)
    const { data: org, error } = await admin
      .from('organizations_crmecoup')
      .select('id, org_type, parent_org_id')
      .eq('name', END_CUSTOMER_ORG_NAME)
      .maybeSingle();

    if (error || !org) {
      test.skip(
        true,
        `Org "${END_CUSTOMER_ORG_NAME}" nao encontrada. ` +
          'Setup manual necessario: criar org end_customer com parent_org_id apontando pro reseller de teste.',
      );
      return;
    }
    if (org.org_type !== 'end_customer') {
      test.skip(
        true,
        `Org "${END_CUSTOMER_ORG_NAME}" existe mas org_type=${org.org_type} (esperado end_customer).`,
      );
      return;
    }
    endCustomerOrgId = org.id;

    // Criar contact de teste
    testContactId = randomUUID();
    const { error: cErr } = await admin.from('contacts_crmecoup').insert({
      id: testContactId,
      org_id: endCustomerOrgId,
      name: '[E2E] Charge Test',
      phone: '+5511987654321',
      email: 'e2e_charge@test.com',
    });
    if (cErr) {
      console.error('Falha ao criar contact de teste:', cErr);
      throw cErr;
    }
  });

  test.afterAll(async () => {
    if (!admin) return;
    // Cleanup em ordem reversa
    if (createdClientPaymentId) {
      await admin
        .from('client_payments_crmecoup')
        .delete()
        .eq('id', createdClientPaymentId);
    }
    if (testContactId) {
      await admin.from('contacts_crmecoup').delete().eq('id', testContactId);
    }
  });

  test('create payment + simulate Asaas confirm + UI updates to confirmed', async ({
    page,
  }) => {
    test.setTimeout(120_000); // 2min pra flow completo incluindo realtime

    // -------- STEP 1: Login como reseller --------
    await page.goto('/login');
    await page.locator('input[type="email"]').fill(RESELLER_EMAIL!);
    await page.locator('input[type="password"]').fill(RESELLER_PASSWORD!);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(/\/app(\/dashboard)?/, { timeout: 20_000 });

    // -------- STEP 2: Impersonate cliente (depende de 22-09) --------
    // Estrategia A: tentar UI de /reseller/clients com botao impersonate
    // Estrategia B: fallback — switch org via OrganizationContext switcher do header
    await page.goto('/reseller/clients');
    const isResellerRoute = !page.url().includes('/login');
    const impersonateBtn = page
      .locator('button, a')
      .filter({ hasText: /impersonate|acessar|abrir|entrar como/i })
      .first();

    const hasImpersonate = isResellerRoute && (await impersonateBtn.count()) > 0;

    if (hasImpersonate) {
      await impersonateBtn.click();
      await page.waitForURL(/\/app/, { timeout: 10_000 });
    } else {
      // Fallback: switch org via dropdown do header (pattern existente)
      console.warn(
        '[22-10 e2e] /reseller/clients ou botao impersonate nao encontrado — usando fallback via org switcher.',
      );
      await page.goto('/app/dashboard');
      const orgTrigger = page
        .locator('button')
        .filter({ hasText: /organização|organizações|sem organização/i })
        .first();
      const visible = await orgTrigger.isVisible().catch(() => false);
      if (visible) {
        await orgTrigger.click();
        const endCustomerItem = page
          .locator('[role="menuitem"]')
          .filter({ hasText: new RegExp(END_CUSTOMER_ORG_NAME, 'i') })
          .first();
        if ((await endCustomerItem.count()) > 0) {
          await endCustomerItem.click();
          await page.waitForTimeout(2_000); // aguardar org context atualizar
        } else {
          test.skip(
            true,
            `Reseller nao tem ${END_CUSTOMER_ORG_NAME} no dropdown de orgs. ` +
              '22-09 (impersonate) ainda nao implementado + fallback manual falhou.',
          );
          return;
        }
      } else {
        test.skip(
          true,
          'Nao foi possivel impersonar cliente: 22-09 incompleto e org switcher indisponivel.',
        );
        return;
      }
    }

    // -------- STEP 3: Navegar pra /app/client-payments --------
    await page.goto('/app/client-payments');
    await expect(
      page.getByRole('heading', { name: /cobrancas/i }).first(),
    ).toBeVisible({ timeout: 10_000 });

    // -------- STEP 4: Abrir dialog + preencher form --------
    await page.locator('button', { hasText: /nova cobranca/i }).click();
    await expect(
      page.locator('[role="dialog"]').filter({ hasText: /nova cobranca/i }),
    ).toBeVisible();

    // Selecionar contato via combobox
    const contactCombobox = page
      .locator('[role="combobox"]')
      .filter({ hasText: /selecione um contato/i })
      .first();
    await contactCombobox.click();
    await page
      .locator('[role="option"]')
      .filter({ hasText: /\[E2E\] Charge Test/i })
      .click();

    // Fields auto-preenchidos + completar faltantes
    const emailInput = page.locator('input[type="email"]').last();
    await emailInput.fill('e2e_charge@test.com');
    await page
      .locator('input[placeholder*="000.000"]')
      .fill('24971563792'); // CPF valido

    const valueInput = page
      .locator('input[type="number"][step="0.01"]')
      .first();
    await valueInput.fill('150.00');

    // Submeter
    await page
      .locator('button[type="submit"]', { hasText: /criar cobranca/i })
      .click();

    // Toast de sucesso
    await expect(page.locator('text=/Cobranca criada/i')).toBeVisible({
      timeout: 30_000,
    });

    // -------- STEP 5: Validar row na lista --------
    await expect(
      page.locator('tbody tr').first().filter({ hasText: /150,00/i }),
    ).toBeVisible({ timeout: 10_000 });

    // -------- STEP 6: Obter asaas_payment_id via DB --------
    const { data: cpRows, error: cpErr } = await admin!
      .from('client_payments_crmecoup')
      .select('id, asaas_payment_id')
      .eq('org_id', endCustomerOrgId!)
      .eq('contact_id', testContactId!)
      .order('created_at', { ascending: false })
      .limit(1);
    if (cpErr) throw cpErr;
    expect(cpRows?.length).toBeGreaterThan(0);
    createdClientPaymentId = cpRows![0].id;
    createdAsaasPaymentId = cpRows![0].asaas_payment_id;
    expect(createdAsaasPaymentId).toBeTruthy();

    // -------- STEP 7: Simular PAYMENT_CONFIRMED via receiveInCash --------
    // POST /v3/payments/{id}/receiveInCash marca payment como recebido
    // em dinheiro — Asaas sandbox dispara webhook PAYMENT_RECEIVED_IN_CASH
    // + muda status pra RECEIVED (mapeado pra 'received' em client_payments).
    const confirmRes = await fetch(
      `${ASAAS_BASE_URL}/payments/${createdAsaasPaymentId}/receiveInCash`,
      {
        method: 'POST',
        headers: {
          access_token: ASAAS_SANDBOX_KEY!,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          paymentDate: new Date().toISOString().slice(0, 10),
          value: 150,
        }),
      },
    );

    if (!confirmRes.ok) {
      const txt = await confirmRes.text();
      throw new Error(
        `Asaas receiveInCash falhou (${confirmRes.status}): ${txt}. ` +
          'Verifique ASAAS_SANDBOX_KEY + permissoes da subconta.',
      );
    }

    // -------- STEP 8: Aguardar webhook processar + realtime atualizar UI --------
    // Poll ate 30s: row deve mostrar status=confirmado ou recebido
    await expect(
      page
        .locator('tbody tr')
        .first()
        .locator('text=/confirmado|recebido|confirmed|received/i'),
    ).toBeVisible({ timeout: 30_000 });

    // Validacao adicional via DB (sanity)
    const { data: finalCp } = await admin!
      .from('client_payments_crmecoup')
      .select('status, paid_at')
      .eq('id', createdClientPaymentId)
      .single();
    expect(['confirmed', 'received']).toContain(finalCp?.status);
    expect(finalCp?.paid_at).toBeTruthy();
  });
});
