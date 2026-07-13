// tests/e2e/kyc-blocks-client-payments.spec.ts
// ============================================================================
// Fase 23 Plano 23-07: E2E KYC gate em /app/client-payments
// ============================================================================
// Fluxo validado:
//   1. Login reseller (E2E_RESELLER_EMAIL/PASSWORD) via auth storageState global
//      (ver playwright.config.ts + auth.setup.ts).
//   2. Flipa account_status_jsonb do reseller via service-role client
//      (set documentation=PENDING) e confirma que /app/client-payments renderiza
//      <KycPendingCard/> com os 3 grupos + CTA.
//   3. Flipa tudo pra APPROVED e confirma que a rota desbloqueia e mostra
//      heading "cobrancas".
//   4. Restaura o account_status_jsonb original no afterAll (nao destroi estado
//      real do ambiente).
//
// Pre-requisitos:
//   - .env com VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, E2E_RESELLER_EMAIL,
//     E2E_RESELLER_PASSWORD.
//   - Reseller de teste + filho end_customer com parent_org_id apontando pro
//     reseller (mesmo padrao usado em reseller-charge-client.spec.ts).
//
// Se pre-requisitos ausentes -> test.skip() com mensagem clara.
// ============================================================================
import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const RESELLER_EMAIL = process.env.E2E_RESELLER_EMAIL;
const RESELLER_PASSWORD = process.env.E2E_RESELLER_PASSWORD;
const END_CUSTOMER_ORG_NAME =
  process.env.E2E_END_CUSTOMER_ORG_NAME || 'e2e_end_customer_permanent';

const requiredVars = {
  SUPABASE_URL,
  SERVICE_KEY,
  RESELLER_EMAIL,
  RESELLER_PASSWORD,
};

const missingVars = Object.entries(requiredVars)
  .filter(([, v]) => !v)
  .map(([k]) => k);

function nowIso() {
  return new Date().toISOString();
}

function allApprovedJsonb() {
  const ts = nowIso();
  return {
    documentation: { status: 'APPROVED', updated_at: ts },
    commercialInfo: { status: 'APPROVED', updated_at: ts },
    bankAccountInfo: { status: 'APPROVED', updated_at: ts },
  };
}

function documentationPendingJsonb() {
  const ts = nowIso();
  return {
    documentation: { status: 'PENDING', updated_at: ts },
    commercialInfo: { status: 'APPROVED', updated_at: ts },
    bankAccountInfo: { status: 'APPROVED', updated_at: ts },
  };
}

test.describe('KYC gate /app/client-payments [23-07]', () => {
  let admin: SupabaseClient | null = null;
  let resellerOrgId: string | null = null;
  let endCustomerOrgId: string | null = null;
  let originalJsonb: unknown = null;

  test.beforeAll(async () => {
    if (missingVars.length > 0) {
      test.skip(
        true,
        `Teste pulado: variaveis ausentes [${missingVars.join(', ')}].`,
      );
      return;
    }
    admin = createClient(SUPABASE_URL!, SERVICE_KEY!, {
      auth: { persistSession: false },
    });

    // Localizar org end_customer de teste (criada previamente).
    const { data: org, error } = await admin
      .from('organizations_crmecoup')
      .select('id, org_type, parent_org_id')
      .eq('name', END_CUSTOMER_ORG_NAME)
      .maybeSingle();

    if (error || !org) {
      test.skip(
        true,
        `Org "${END_CUSTOMER_ORG_NAME}" nao encontrada. ` +
          'Setup manual: criar org end_customer com parent_org_id = reseller de teste.',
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
    if (!org.parent_org_id) {
      test.skip(
        true,
        `Org "${END_CUSTOMER_ORG_NAME}" sem parent_org_id. KYC gate so aplica a end_customer com parent.`,
      );
      return;
    }
    endCustomerOrgId = org.id;
    resellerOrgId = org.parent_org_id;

    // Salvar state original do reseller pra restaurar depois.
    const { data: parent, error: pErr } = await admin
      .from('organizations_crmecoup')
      .select('account_status_jsonb')
      .eq('id', resellerOrgId)
      .single();
    if (pErr || !parent) {
      test.skip(
        true,
        `Nao foi possivel ler account_status_jsonb do reseller ${resellerOrgId}.`,
      );
      return;
    }
    originalJsonb = parent.account_status_jsonb || {};
  });

  test.afterAll(async () => {
    if (!admin || !resellerOrgId) return;
    await admin
      .from('organizations_crmecoup')
      .update({ account_status_jsonb: originalJsonb })
      .eq('id', resellerOrgId);
  });

  async function switchToEndCustomer(page: import('@playwright/test').Page) {
    // Fallback: switch org via localStorage (mesma chave que
    // OrganizationContext usa pra persistir selecao). Evita dependencia de UI
    // de impersonate que pode variar.
    await page.goto('/app/dashboard');
    await page.waitForLoadState('domcontentloaded');
    await page.evaluate((orgId) => {
      window.localStorage.setItem('currentOrganizationId', orgId);
    }, endCustomerOrgId!);
    // Reload pra OrganizationContext re-fetch usar o novo id.
    await page.reload();
    await page.waitForLoadState('networkidle');
  }

  test('blocks when any KYC group != APPROVED', async ({ page }) => {
    test.skip(
      !admin || !resellerOrgId || !endCustomerOrgId,
      'Pre-requisitos de beforeAll nao atingidos.',
    );

    // Flipa reseller pra documentation=PENDING.
    const { error: upErr } = await admin!
      .from('organizations_crmecoup')
      .update({ account_status_jsonb: documentationPendingJsonb() })
      .eq('id', resellerOrgId!);
    expect(upErr).toBeNull();

    await switchToEndCustomer(page);
    await page.goto('/app/client-payments');

    // Bloqueio visivel — titulo do card.
    await expect(
      page.getByText(/kyc incompleto/i).first(),
    ).toBeVisible({ timeout: 15_000 });

    // 3 grupos listados.
    await expect(page.getByText('documentos de identificacao')).toBeVisible();
    await expect(page.getByText('dados comerciais')).toBeVisible();
    await expect(page.getByText('conta bancaria')).toBeVisible();

    // Grupo documentation marcado como "pendente" via data attribute.
    const documentationRow = page.locator(
      '[data-kyc-group="documentation"]',
    );
    await expect(documentationRow).toHaveAttribute('data-kyc-status', 'PENDING');

    // Grupo commercialInfo + bankAccountInfo APPROVED.
    await expect(
      page.locator('[data-kyc-group="commercialInfo"]'),
    ).toHaveAttribute('data-kyc-status', 'APPROVED');
    await expect(
      page.locator('[data-kyc-group="bankAccountInfo"]'),
    ).toHaveAttribute('data-kyc-status', 'APPROVED');

    // CTA pra kyc.
    const cta = page.getByTestId('kyc-pending-cta');
    await expect(cta).toBeVisible();
    await expect(cta).toContainText(/completar kyc/i);

    // Form normal NAO deve estar visivel (sem "nova cobranca").
    await expect(
      page.getByRole('button', { name: /nova cobranca/i }),
    ).toHaveCount(0);
  });

  test('unblocks when all 3 groups APPROVED', async ({ page }) => {
    test.skip(
      !admin || !resellerOrgId || !endCustomerOrgId,
      'Pre-requisitos de beforeAll nao atingidos.',
    );

    // Flipa reseller pra tudo APPROVED.
    const { error: upErr } = await admin!
      .from('organizations_crmecoup')
      .update({ account_status_jsonb: allApprovedJsonb() })
      .eq('id', resellerOrgId!);
    expect(upErr).toBeNull();

    await switchToEndCustomer(page);
    await page.goto('/app/client-payments');

    // Fluxo normal — heading "cobrancas" visivel.
    await expect(
      page.getByRole('heading', { name: /cobrancas/i }).first(),
    ).toBeVisible({ timeout: 15_000 });

    // Bloqueio NAO deve estar visivel.
    await expect(page.getByText(/kyc incompleto/i)).toHaveCount(0);
  });
});
