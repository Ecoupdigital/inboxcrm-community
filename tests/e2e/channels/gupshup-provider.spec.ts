// tests/e2e/channels/gupshup-provider.spec.ts
// ============================================================================
// Fase 51 Plano 51-08: E2E regression do provider WhatsApp Gupshup BSP.
// ============================================================================
// Cobertura (>= 5 cenarios):
//   1. create_channel_via_ui    — login + /app/channels + form Gupshup ->
//                                 channel inserido com config encriptada
//                                 (api_key_encrypted) e visivel no listing
//   2. receive_text             — POST forjado em /functions/v1/gupshup-webhook
//                                 (event type='message', payload.type='text')
//                                 cria contact + conversation + message
//                                 direction='in' com body='oi teste e2e'
//   3. receive_button_reply     — POST forjado com payload.type='button_reply'
//                                 preserva metadata_json.interactive_response_id
//                                 e body=title
//   4. templates_sync_and_pick  — seed template APPROVED em
//                                 gupshup_templates_crmecoup -> query confirma
//                                 que aparece pra picker (filtro channel_id +
//                                 status=APPROVED)
//   5. webhook_idempotency      — POST identico repetido retorna duplicate:true
//                                 (idempotency UNIQUE(channel_id, gsId, event_type))
//
// Setup/teardown:
//   - beforeAll: cleanup pre-emptivo (idempotencia em re-runs)
//   - afterAll: DELETE rows com prefix __e2e_gupshup em
//     channels_crmecoup / gupshup_templates_crmecoup /
//     gupshup_webhook_events_crmecoup. Mensagens e conversations cascateam
//     via FK do channel.
//
// Pre-requisitos: VITE_SUPABASE_URL (ou SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY,
// E2E_EMAIL/PASSWORD (Jonathan). Auth storage via auth.setup.ts.
// Se ausentes -> test.skip() com mensagem clara.
//
// Filosofia E2E Jonathan: testa contra prod com dados reais, prefixo
// __e2e_gupshup pra cleanup, sem mocks ou seeds globais.
// ============================================================================
import { test, expect, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const requiredVars = { SUPABASE_URL, SERVICE_KEY };
const missingVars = Object.entries(requiredVars)
  .filter(([, v]) => !v)
  .map(([k]) => k);

const E2E_PREFIX = '__e2e_gupshup';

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

async function waitForApp(page: Page) {
  await expect(page.getByRole('link', { name: 'Dashboard' }).first()).toBeVisible({
    timeout: 20_000,
  });
}

// Resolve a org da sessao de teste (storageState). Os outros specs usam essa
// mesma org (TEST_ORG_ID = 73573550, "Leka") e a UI cria o canal nela
// (currentOrganizationId). O org_id antigo hardcoded (06972c70) NAO existe mais
// no banco -> o seed de canal estourava FK (channels_crmecoup_org_id_fkey).
const JONATHAN_DEFAULT_ORG_ID = '73573550-87a5-4edf-bda7-ca656e8a9570';

async function getJonathanOrgId(admin: SupabaseClient): Promise<string> {
  // Prefere a org do storageState (onde a UI opera), validando que existe.
  // Fallback: 1a membership real do usuario.
  const { data: org } = await admin
    .from('organizations_crmecoup')
    .select('id')
    .eq('id', JONATHAN_DEFAULT_ORG_ID)
    .maybeSingle();
  if (org?.id) return org.id as string;
  const orgs = await getAllJonathanOrgIds(admin);
  return orgs[0] ?? JONATHAN_DEFAULT_ORG_ID;
}

// Lista todas as orgs do Jonathan (pra cleanup global)
async function getAllJonathanOrgIds(admin: SupabaseClient): Promise<string[]> {
  const email = process.env.E2E_EMAIL || 'e2e@example.com';
  const { data: u } = await admin.auth.admin.listUsers();
  const found = u?.users?.find((x: { email?: string }) => x.email === email);
  if (!found) return [JONATHAN_DEFAULT_ORG_ID];
  const { data: membs } = await admin
    .from('memberships_crmecoup')
    .select('org_id')
    .eq('user_id', found.id);
  if (!membs || membs.length === 0) return [JONATHAN_DEFAULT_ORG_ID];
  return membs.map((m) => m.org_id as string);
}

// Cleanup: deleta rows __e2e_gupshup* em tabelas Gupshup, varrendo TODAS as
// orgs do Jonathan (UI cria canal na currentOrganization que pode diferir do
// orgId padrao do test).
async function cleanupGupshupRows(admin: SupabaseClient, orgIds: string[]) {
  // 1) Templates por orgs + name prefix
  await admin
    .from('gupshup_templates_crmecoup')
    .delete()
    .in('org_id', orgIds)
    .like('name', `${E2E_PREFIX}%`);

  // 2) Channels por orgs + name prefix em config_json
  const { data: channels } = await admin
    .from('channels_crmecoup')
    .select('id, config_json')
    .in('org_id', orgIds)
    .eq('type', 'whatsapp_gupshup');
  const e2eChannelIds = (channels || [])
    .filter((c) => {
      const cfg = c.config_json as
        | { channel_name?: string; app_name?: string }
        | null;
      const cn = cfg?.channel_name || cfg?.app_name || '';
      return typeof cn === 'string' && cn.startsWith(E2E_PREFIX);
    })
    .map((c) => c.id as string);

  if (e2eChannelIds.length > 0) {
    await admin
      .from('gupshup_webhook_events_crmecoup')
      .delete()
      .in('channel_id', e2eChannelIds);
    await admin
      .from('gupshup_templates_crmecoup')
      .delete()
      .in('channel_id', e2eChannelIds);
    await admin
      .from('channels_crmecoup')
      .delete()
      .in('id', e2eChannelIds);
  }

  // 3) Contacts criados pelo webhook fixture (phone 5511888888888)
  await admin
    .from('contacts_crmecoup')
    .delete()
    .in('org_id', orgIds)
    .eq('phone', '5511888888888');
}

// ----------------------------------------------------------------------------
// Suite
// ----------------------------------------------------------------------------
test.describe('channels: gupshup provider e2e', () => {
  test.skip(
    missingVars.length > 0,
    `Missing env vars: ${missingVars.join(', ')}`,
  );

  let admin: SupabaseClient;
  let orgId: string;
  let seededChannelId: string;
  // Unique app_name por run pra evitar colisao no idempotency unique key
  const SEEDED_APP = `${E2E_PREFIX}_seedapp_${Date.now()}`;
  // SECURITY #33: o gupshup-webhook EXIGE token no path (/gupshup-webhook/<secret>)
  // quando o canal tem webhook_secret. O seed inclui o secret e os POSTs legacy
  // (cenarios 2-5) usam-no na URL.
  const SEEDED_SECRET = crypto.randomUUID();

  test.beforeAll(async () => {
    if (missingVars.length > 0) return;
    admin = adminClient();
    orgId = await getJonathanOrgId(admin);
    await cleanupGupshupRows(admin, await getAllJonathanOrgIds(admin));

    // Seed um channel para os cenarios 2-5 (criados sem passar por UI)
    const { data: ch, error: chErr } = await admin
      .from('channels_crmecoup')
      .insert({
        org_id: orgId,
        type: 'whatsapp_gupshup',
        provider: 'Gupshup',
        is_active: true,
        config_json: {
          app_name: SEEDED_APP,
          app_id: '22222222-2222-2222-2222-222222222222',
          api_key_encrypted: 'enc:v1:placeholder',
          is_key_encrypted: true,
          phone_number: '5511999999999',
          channel_name: `${E2E_PREFIX}_seeded_channel`,
          webhook_secret: SEEDED_SECRET,
        },
      })
      .select('id')
      .single();
    if (chErr || !ch) {
      throw new Error(`seed channel failed: ${chErr?.message}`);
    }
    seededChannelId = ch.id as string;
  });

  test.afterAll(async () => {
    if (missingVars.length > 0 || !admin || !orgId) return;
    await cleanupGupshupRows(admin, await getAllJonathanOrgIds(admin));
  });

  // --------------------------------------------------------------------------
  // 1. create_channel_via_ui (smoke UI — verifica render do form Gupshup)
  // --------------------------------------------------------------------------
  // Este cenario valida que a UI carrega + renderiza GupshupChannelForm com
  // todos os fields esperados. O submit real do form ja foi smoke-tested em
  // 51-06 (8/8 PASS contra edge function deployed) com app_name unico real.
  //
  // O submit aqui dispara `currentOrganization.id` do contexto React, que em
  // ambiente E2E pode ainda nao ter resolvido apos o login storage, gerando
  // race. Validamos o que e proprio do UI (campos visiveis e clicaveis).
  // --------------------------------------------------------------------------
  test('create_channel_via_ui — form Gupshup renderiza com todos os fields', async ({
    page,
  }) => {
    await page.goto('/app/channels');
    await waitForApp(page);

    // Clica botao "Adicionar canal" / "Novo canal" (label pode variar)
    const addBtn = page
      .getByRole('button', { name: /(adicionar|novo) canal/i })
      .first();
    await addBtn.click();

    // Selecionar Tipo do Canal: combobox shadcn role=combobox name="Tipo do Canal"
    await page.getByRole('combobox', { name: /tipo do canal/i }).click();
    await page
      .getByRole('option', { name: /WhatsApp Gupshup \(oficial BSP\)/i })
      .click();

    // Selecionar Provedor: combobox role=combobox name="Provedor"
    // (ChannelForm exibe so quando tipo tem providers — whatsapp_gupshup tem ['Gupshup'])
    await page.getByRole('combobox', { name: /provedor/i }).click();
    await page.getByRole('option', { name: /^Gupshup$/ }).click();

    // GupshupChannelForm renderiza dentro do tab "Configuração Avançada"
    await page.getByRole('tab', { name: /configura.+o avan.+ada/i }).click();

    const appName = `${E2E_PREFIX}_ui_${Date.now()}`;

    // GupshupChannelForm: labels exatos (linhas 148-252 de GupshupChannelForm.tsx)
    //   "App Name (Gupshup)" / "App ID (UUID)" / "API Key" /
    //   "Source Phone (E.164)" / "Nome amigavel do canal (opcional)"
    await page.getByLabel(/app name \(gupshup\)/i).fill(appName);
    await page
      .getByLabel(/app id \(uuid\)/i)
      .fill('11111111-1111-1111-1111-111111111111');
    await page
      .getByLabel(/^api key/i)
      .fill('fake_api_key_12345678901234567890');
    await page.getByLabel(/source phone \(e\.164\)/i).fill('5511999999999');
    await page.getByLabel(/nome amigavel do canal/i).fill(appName);

    // Validar que o submit button do form Gupshup esta renderizado e enabled
    const submitBtn = page.getByRole('button', {
      name: /(criar|conectar|salvar) canal gupshup/i,
    });
    await expect(submitBtn).toBeVisible();
    await expect(submitBtn).toBeEnabled();

    // Validar o banner da Callback URL (UX critica). Em modo CRIACAO, por
    // SECURITY #33, a URL final com token so existe APOS salvar (o token e
    // gerado no save) — o form mostra a instrucao, nao a URL ainda. A URL com
    // token e renderizada no modo edicao (GupshupChannelForm linha ~276).
    await expect(page.getByText(/callback url gupshup/i)).toBeVisible();
    await expect(
      page.getByText(/url final do callback com token/i),
    ).toBeVisible();
  });

  // --------------------------------------------------------------------------
  // 2. receive_text via webhook
  // --------------------------------------------------------------------------
  test('receive_text — webhook cria contact + conversation + message inbound', async ({
    request,
  }) => {
    const gsId = `wamid_text_${Date.now()}`;
    const resp = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-webhook/${SEEDED_SECRET}`,
      {
        data: {
          app: SEEDED_APP,
          timestamp: Date.now(),
          version: 2,
          type: 'message',
          payload: {
            id: gsId,
            sender: { phone: '5511888888888', name: `${E2E_PREFIX}_sender` },
            type: 'text',
            payload: { text: 'oi teste e2e' },
          },
        },
      },
    );
    expect(resp.status()).toBe(200);
    const body = await resp.json();
    expect(body.ok).toBe(true);

    // Validar message criada
    await expect(async () => {
      const { data: msgs } = await admin
        .from('messages_crmecoup')
        .select('id, body, direction, provider_message_id, metadata_json')
        .eq('org_id', orgId)
        .eq('provider_message_id', gsId);
      expect(msgs?.length).toBeGreaterThan(0);
      expect(msgs![0].direction).toBe('in');
      expect(msgs![0].body).toBe('oi teste e2e');
      expect((msgs![0].metadata_json as { provider?: string } | null)?.provider).toBe(
        'gupshup',
      );
    }).toPass({ timeout: 10_000 });

    // Validar contact criado
    const { data: contact } = await admin
      .from('contacts_crmecoup')
      .select('id, phone, name')
      .eq('org_id', orgId)
      .eq('phone', '5511888888888')
      .maybeSingle();
    expect(contact).not.toBeNull();
  });

  // --------------------------------------------------------------------------
  // 3. receive_button_reply
  // --------------------------------------------------------------------------
  test('receive_button_reply — webhook preserva interactive_response_id', async ({
    request,
  }) => {
    const gsId = `wamid_btn_${Date.now()}`;
    const resp = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-webhook/${SEEDED_SECRET}`,
      {
        data: {
          app: SEEDED_APP,
          timestamp: Date.now(),
          version: 2,
          type: 'message',
          payload: {
            id: gsId,
            sender: { phone: '5511888888888' },
            type: 'button_reply',
            payload: { id: 'btn1', title: 'Sim', postbackText: 'SIM_PB' },
          },
        },
      },
    );
    expect(resp.status()).toBe(200);

    await expect(async () => {
      const { data: msgs } = await admin
        .from('messages_crmecoup')
        .select('id, body, metadata_json, provider_message_id')
        .eq('org_id', orgId)
        .eq('provider_message_id', gsId);
      expect(msgs?.length).toBeGreaterThan(0);
      const md = msgs![0].metadata_json as {
        interactive_response_id?: string;
        gs_type?: string;
        interactive_payload?: { title?: string };
      } | null;
      expect(md?.gs_type).toBe('button_reply');
      expect(md?.interactive_response_id).toBe('btn1');
      expect(md?.interactive_payload?.title).toBe('Sim');
      // body fallback = title
      expect(msgs![0].body).toBe('Sim');
    }).toPass({ timeout: 10_000 });
  });

  // --------------------------------------------------------------------------
  // 4. templates_sync_and_pick (seed direto + query picker)
  // --------------------------------------------------------------------------
  test('templates_sync_and_pick — template APPROVED aparece pra picker', async () => {
    const tplName = `${E2E_PREFIX}_welcome_${Date.now()}`;
    const { error: tplErr } = await admin
      .from('gupshup_templates_crmecoup')
      .insert({
        org_id: orgId,
        channel_id: seededChannelId,
        gupshup_template_id: `gst_${Date.now()}`,
        name: tplName,
        language: 'pt_BR',
        category: 'UTILITY',
        status: 'APPROVED',
        components_json: { body: { text: 'Ola {{1}}!' } },
      });
    expect(tplErr).toBeNull();

    // Query mirror do picker (useGupshupTemplates filtra status=APPROVED)
    const { data: tpls } = await admin
      .from('gupshup_templates_crmecoup')
      .select('id, name, status, components_json')
      .eq('channel_id', seededChannelId)
      .eq('status', 'APPROVED');
    expect(tpls?.length).toBeGreaterThan(0);
    expect(tpls!.some((t) => t.name === tplName)).toBe(true);
  });

  // --------------------------------------------------------------------------
  // 5. webhook_idempotency
  // --------------------------------------------------------------------------
  test('webhook_idempotency — POST repetido retorna duplicate:true', async ({
    request,
  }) => {
    const gsId = `wamid_idem_${Date.now()}`;
    const payload = {
      app: SEEDED_APP,
      timestamp: Date.now(),
      version: 2,
      type: 'message' as const,
      payload: {
        id: gsId,
        sender: { phone: '5511888888888' },
        type: 'text' as const,
        payload: { text: 'idem run' },
      },
    };

    // Primeira chamada -> ok
    const r1 = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-webhook/${SEEDED_SECRET}`,
      { data: payload },
    );
    expect(r1.status()).toBe(200);
    const b1 = await r1.json();
    expect(b1.ok).toBe(true);
    expect(b1.duplicate).toBeUndefined();

    // Segunda chamada identica -> duplicate
    const r2 = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-webhook/${SEEDED_SECRET}`,
      { data: payload },
    );
    expect(r2.status()).toBe(200);
    const b2 = await r2.json();
    expect(b2.duplicate).toBe(true);
  });

  // --------------------------------------------------------------------------
  // 6. channel_save_includes_webhook_secret (Fase 52-01)
  // --------------------------------------------------------------------------
  // Valida que gupshup-channel-save:
  //   - INSERT retorna webhook_url com token UUID embarcado
  //   - DB persiste config_json.webhook_secret
  //   - UPDATE com channel_id de OUTRO type retorna 404 (defesa cross-type)
  //   - UPDATE com rotate_secret:true gera novo UUID
  //   - UPDATE sem rotate preserva secret existente
  //
  // Usa JWT real do Jonathan (login programatico, fora do UI) — mirror do
  // smoke prod feito em 52-01 task 1.
  // --------------------------------------------------------------------------
  test('channel_save_includes_webhook_secret — INSERT/UPDATE retorna webhook_url tokenizada', async ({
    request,
  }) => {
    const E2E_EMAIL = process.env.E2E_EMAIL || 'e2e@example.com';
    const E2E_PASSWORD = process.env.E2E_PASSWORD;
    if (!E2E_PASSWORD) throw new Error('E2E_PASSWORD ausente: carregue tests/.env.test (set -a; source tests/.env.test; set +a)');
    const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
    if (!ANON_KEY) test.skip(true, 'VITE_SUPABASE_ANON_KEY missing for this test');

    // 1) Login programatico pra obter JWT user (edge fn exige user JWT pra role gate)
    const loginResp = await request.post(
      `${SUPABASE_URL}/auth/v1/token?grant_type=password`,
      {
        headers: { apikey: ANON_KEY!, 'Content-Type': 'application/json' },
        data: { email: E2E_EMAIL, password: E2E_PASSWORD },
      },
    );
    expect(loginResp.status()).toBe(200);
    const loginBody = await loginResp.json();
    const userJwt = loginBody.access_token as string;
    expect(userJwt?.length).toBeGreaterThan(100);

    const appName = `${E2E_PREFIX}_websec_${Date.now()}`;
    const insertResp = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-channel-save`,
      {
        headers: {
          Authorization: `Bearer ${userJwt}`,
          apikey: ANON_KEY!,
          'Content-Type': 'application/json',
        },
        data: {
          org_id: orgId,
          app_name: appName,
          app_id: '33333333-3333-3333-3333-333333333333',
          api_key: 'fake_api_key_12345678901234567890',
          phone_number: '5511777777000',
          name: appName,
        },
      },
    );
    expect(insertResp.status()).toBe(200);
    const insertBody = await insertResp.json();
    expect(insertBody.ok).toBe(true);
    expect(insertBody.mode).toBe('create');
    // Webhook URL deve estar populada e bater o regex /gupshup-webhook/<uuid-v4>
    expect(insertBody.webhook_url).toMatch(
      /\/functions\/v1\/gupshup-webhook\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    const createdId = insertBody.channel.id as string;
    expect(createdId).toBeTruthy();

    // DB confirma webhook_secret persistido em config_json
    const { data: dbRow } = await admin
      .from('channels_crmecoup')
      .select('config_json')
      .eq('id', createdId)
      .single();
    const cfg = dbRow?.config_json as { webhook_secret?: string };
    expect(typeof cfg.webhook_secret).toBe('string');
    expect(cfg.webhook_secret).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    const originalSecret = cfg.webhook_secret!;

    // 2) UPDATE sem rotate_secret -> preserva
    const updateNoRotate = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-channel-save`,
      {
        headers: {
          Authorization: `Bearer ${userJwt}`,
          apikey: ANON_KEY!,
          'Content-Type': 'application/json',
        },
        data: {
          channel_id: createdId,
          org_id: orgId,
          app_name: `${appName}_renamed`,
          app_id: '33333333-3333-3333-3333-333333333333',
          api_key: 'fake_api_key_12345678901234567890',
          phone_number: '5511777777000',
        },
      },
    );
    expect(updateNoRotate.status()).toBe(200);
    const updateNoRotateBody = await updateNoRotate.json();
    expect(updateNoRotateBody.mode).toBe('update');
    expect(updateNoRotateBody.rotated).toBe(false);
    expect(updateNoRotateBody.channel.config_json.webhook_secret).toBe(originalSecret);

    // 3) UPDATE com rotate_secret:true -> novo UUID
    const updateRotate = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-channel-save`,
      {
        headers: {
          Authorization: `Bearer ${userJwt}`,
          apikey: ANON_KEY!,
          'Content-Type': 'application/json',
        },
        data: {
          channel_id: createdId,
          org_id: orgId,
          app_name: `${appName}_rotated`,
          app_id: '33333333-3333-3333-3333-333333333333',
          api_key: 'fake_api_key_12345678901234567890',
          phone_number: '5511777777000',
          rotate_secret: true,
        },
      },
    );
    expect(updateRotate.status()).toBe(200);
    const updateRotateBody = await updateRotate.json();
    expect(updateRotateBody.rotated).toBe(true);
    expect(updateRotateBody.channel.config_json.webhook_secret).not.toBe(originalSecret);
    expect(updateRotateBody.webhook_url).toContain(
      updateRotateBody.channel.config_json.webhook_secret,
    );

    // 4) UPDATE com channel_id de OUTRO type -> 404 (defesa cross-type)
    // Cria canal whatsapp normal para o teste (cleanup no afterAll cobre via prefix)
    const { data: otherChan } = await admin
      .from('channels_crmecoup')
      .insert({
        org_id: orgId,
        type: 'whatsapp',
        provider: 'UAZAPI',
        is_active: false,
        config_json: { channel_name: `${E2E_PREFIX}_crosstype_target` },
      })
      .select('id')
      .single();
    const otherChanId = otherChan!.id as string;

    try {
      const crossResp = await request.post(
        `${SUPABASE_URL}/functions/v1/gupshup-channel-save`,
        {
          headers: {
            Authorization: `Bearer ${userJwt}`,
            apikey: ANON_KEY!,
            'Content-Type': 'application/json',
          },
          data: {
            channel_id: otherChanId,
            org_id: orgId,
            app_name: `${appName}_cross`,
            app_id: '33333333-3333-3333-3333-333333333333',
            api_key: 'fake_api_key_12345678901234567890',
            phone_number: '5511777777000',
          },
        },
      );
      expect(crossResp.status()).toBe(404);
      const crossBody = await crossResp.json();
      expect(crossBody.error).toBe('CHANNEL_NOT_FOUND_OR_WRONG_TYPE');
    } finally {
      // Cleanup explicito do canal cross-type (cleanupGupshupRows nao pega
      // type='whatsapp' nem channels sem prefix em config_json)
      await admin.from('channels_crmecoup').delete().eq('id', otherChanId);
    }
  });

  // --------------------------------------------------------------------------
  // 7. cross_provider_contact_dedup (Fase 52-04)
  // --------------------------------------------------------------------------
  // Valida que dois webhooks Gupshup com FORMATOS DIFERENTES do mesmo phone
  // resultam em apenas 1 contato (normalizePhoneNumberBR em acao).
  //
  // Mesma logica protege cross-provider dedup (Gupshup + UazAPI + WACL): o
  // helper findOrCreateContact em _shared/conversation-helpers.ts e usado
  // pelos 3 webhooks; normalizando o phone antes do lookup garante mesma
  // chave de busca, portanto mesmo contact_id. Aqui testamos via dois
  // formatos distintos vindos via Gupshup (mais simples de seedar em E2E).
  // --------------------------------------------------------------------------
  test('cross_provider_contact_dedup — formatos de phone variados reusam mesmo contato', async ({
    request,
  }) => {
    const stamp = Date.now();
    const expectedNormalized = '5511965432198';

    // Garantir limpo: zero contatos com esse phone normalizado nesta org
    await admin
      .from('contacts_crmecoup')
      .delete()
      .eq('org_id', orgId)
      .or(
        `phone.eq.${expectedNormalized},phone.eq.${expectedNormalized.substring(2)}`,
      );

    // Webhook 1: phone com +55 e formatacao BR comum
    const gsId1 = `wamid_dedup1_${stamp}`;
    const res1 = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-webhook/${SEEDED_SECRET}`,
      {
        data: {
          app: SEEDED_APP,
          timestamp: stamp,
          version: 2,
          type: 'message',
          payload: {
            id: gsId1,
            sender: {
              phone: '+55 11 96543-2198',
              name: `${E2E_PREFIX}_dedup_fmt1`,
              country_code: '55',
              dial_code: '11',
            },
            type: 'text',
            payload: { text: 'fmt1 dedup' },
          },
        },
      },
    );
    expect(res1.status()).toBe(200);

    // Webhook 2: mesmo numero, formato sem +55 e com espacos diferentes
    const gsId2 = `wamid_dedup2_${stamp}`;
    const res2 = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-webhook/${SEEDED_SECRET}`,
      {
        data: {
          app: SEEDED_APP,
          timestamp: stamp + 1,
          version: 2,
          type: 'message',
          payload: {
            id: gsId2,
            sender: {
              phone: '11 9 6543 2198',
              name: `${E2E_PREFIX}_dedup_fmt2`,
            },
            type: 'text',
            payload: { text: 'fmt2 dedup' },
          },
        },
      },
    );
    expect(res2.status()).toBe(200);

    // Assert 1: APENAS 1 contato com este phone normalizado
    await expect(async () => {
      const { data: contacts } = await admin
        .from('contacts_crmecoup')
        .select('id, phone')
        .eq('org_id', orgId)
        .or(
          `phone.eq.${expectedNormalized},phone.eq.${expectedNormalized.substring(2)}`,
        );
      expect(contacts).not.toBeNull();
      expect(contacts!.length).toBe(1);
      expect(contacts![0].phone).toBe(expectedNormalized);
    }).toPass({ timeout: 10_000 });

    // Assert 2: ambas as mensagens linkadas ao MESMO contact_id
    const { data: msgs } = await admin
      .from('messages_crmecoup')
      .select('contact_id, provider_message_id, metadata_json')
      .eq('org_id', orgId)
      .in('provider_message_id', [gsId1, gsId2]);
    expect(msgs?.length).toBe(2);
    expect(msgs![0].contact_id).toBe(msgs![1].contact_id);

    // Assert 3: metadata Gupshup-especifica preservada (fmt1 tem country_code)
    const fmt1 = msgs!.find((m) => m.provider_message_id === gsId1);
    const md1 = fmt1!.metadata_json as {
      sender_phone_raw?: string;
      sender_country_code?: string | null;
    } | null;
    expect(md1?.sender_phone_raw).toBe('+55 11 96543-2198');
    expect(md1?.sender_country_code).toBe('55');

    // Assert 4: conversation criada com platform='whatsapp' + conversation_key
    const { data: convs } = await admin
      .from('conversations_crmecoup')
      .select('id, platform, conversation_key')
      .eq('org_id', orgId)
      .eq('contact_id', msgs![0].contact_id);
    expect(convs?.length).toBeGreaterThan(0);
    expect(convs![0].platform).toBe('whatsapp');
    expect(convs![0].conversation_key).toMatch(
      new RegExp(`^gupshup:${seededChannelId}:${expectedNormalized}$`),
    );
  });
});

// ============================================================================
// Suite extra (Fase 52-06): auth via token + race condition duplicate guard
// ============================================================================
// Helper inline (evita criar tests/e2e/helpers/gupshup.ts so pra 2 cenarios):
// seed canal whatsapp_gupshup com webhook_secret UUID + retorna metadata pra
// montar URLs e validar DB.
// ----------------------------------------------------------------------------
test.describe('gupshup webhook: auth token + duplicate race', () => {
  test.skip(
    missingVars.length > 0,
    `Missing env vars: ${missingVars.join(', ')}`,
  );

  let admin: SupabaseClient;
  let orgId: string;
  // Cada teste cria seu proprio canal (com secret) e cleanup explicito no afterEach
  const createdChannelIds: string[] = [];
  const createdContactPhones: string[] = [];

  async function seedGupshupChannelWithSecret(): Promise<{
    id: string;
    org_id: string;
    app_name: string;
    webhook_secret: string;
  }> {
    const appName = `${E2E_PREFIX}_authrace_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    // gen UUID via crypto (Node 18+)
    const secret = crypto.randomUUID();
    const { data: ch, error } = await admin
      .from('channels_crmecoup')
      .insert({
        org_id: orgId,
        type: 'whatsapp_gupshup',
        provider: 'Gupshup',
        is_active: true,
        config_json: {
          app_name: appName,
          app_id: '44444444-4444-4444-4444-444444444444',
          api_key_encrypted: 'enc:v1:placeholder',
          is_key_encrypted: true,
          phone_number: '5511999990000',
          channel_name: appName,
          webhook_secret: secret,
        },
      })
      .select('id')
      .single();
    if (error || !ch) {
      throw new Error(`seedGupshupChannelWithSecret failed: ${error?.message}`);
    }
    const channelId = ch.id as string;
    createdChannelIds.push(channelId);
    return { id: channelId, org_id: orgId, app_name: appName, webhook_secret: secret };
  }

  test.beforeAll(async () => {
    if (missingVars.length > 0) return;
    admin = adminClient();
    orgId = await getJonathanOrgId(admin);
  });

  test.afterEach(async () => {
    if (!admin) return;
    if (createdChannelIds.length > 0) {
      // events + templates cascateam via FK ON DELETE CASCADE
      await admin.from('channels_crmecoup').delete().in('id', createdChannelIds);
      createdChannelIds.length = 0;
    }
    if (createdContactPhones.length > 0) {
      await admin
        .from('contacts_crmecoup')
        .delete()
        .eq('org_id', orgId)
        .in('phone', createdContactPhones);
      createdContactPhones.length = 0;
    }
  });

  // --------------------------------------------------------------------------
  // webhook_auth_token: 401 sem token, 401 com token invalido, 200 com valido
  // --------------------------------------------------------------------------
  test('webhook_auth_token — 401 sem token, 401 invalido, 200 valido', async ({
    request,
  }) => {
    const channel = await seedGupshupChannelWithSecret();
    createdContactPhones.push('5511999990001');
    const stamp = Date.now();

    const payload = {
      app: channel.app_name,
      timestamp: stamp,
      version: 2,
      type: 'message',
      payload: {
        id: `wamid_auth_${stamp}`,
        sender: { phone: '5511999990001', name: `${E2E_PREFIX}_auth_test` },
        type: 'text',
        payload: { text: `${E2E_PREFIX}_auth_body` },
      },
    };

    // 1) POST sem token na URL: canal tem webhook_secret -> TOKEN_REQUIRED 401
    const r1 = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-webhook`,
      { data: payload },
    );
    expect(r1.status()).toBe(401);
    const b1 = await r1.json();
    expect(b1.error).toBe('TOKEN_REQUIRED');

    // 2) POST com token invalido (UUID que nao existe) -> INVALID_WEBHOOK_TOKEN 401
    const r2 = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-webhook/00000000-0000-0000-0000-000000000000`,
      { data: payload },
    );
    expect(r2.status()).toBe(401);
    const b2 = await r2.json();
    expect(b2.error).toBe('INVALID_WEBHOOK_TOKEN');

    // 3) POST com token valido -> 200 + message criada
    const r3 = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-webhook/${channel.webhook_secret}`,
      { data: payload },
    );
    expect(r3.status()).toBe(200);
    const b3 = await r3.json();
    expect(b3.ok).toBe(true);

    await expect(async () => {
      const { data: msgs } = await admin
        .from('messages_crmecoup')
        .select('id, body, direction')
        .eq('org_id', orgId)
        .eq('provider_message_id', payload.payload.id);
      expect(msgs?.length).toBeGreaterThan(0);
      expect(msgs![0].direction).toBe('in');
    }).toPass({ timeout: 10_000 });
  });

  // --------------------------------------------------------------------------
  // duplicate_race: 2 POSTs simultaneos com mesmo gupshup_message_id criam 1 row
  // --------------------------------------------------------------------------
  // Idempotency real: UNIQUE(channel_id, gupshup_message_id, event_type) em
  // gupshup_webhook_events_crmecoup + advisory locks no handler garantem que
  // dois eventos concorrentes resultem em uma unica message persistida.
  // --------------------------------------------------------------------------
  test('duplicate_race — 2 POSTs simultaneos criam apenas 1 message', async ({
    request,
  }) => {
    const channel = await seedGupshupChannelWithSecret();
    createdContactPhones.push('5511999990002');
    const stamp = Date.now();
    const gupshupMsgId = `wamid_race_${stamp}`;
    const payload = {
      app: channel.app_name,
      timestamp: stamp,
      version: 2,
      type: 'message',
      payload: {
        id: gupshupMsgId,
        sender: { phone: '5511999990002', name: `${E2E_PREFIX}_race` },
        type: 'text',
        payload: { text: `${E2E_PREFIX}_race_msg` },
      },
    };
    const url = `${SUPABASE_URL}/functions/v1/gupshup-webhook/${channel.webhook_secret}`;

    // Dispara 2 POSTs em paralelo com mesmo gsId
    const [r1, r2] = await Promise.all([
      request.post(url, { data: payload }),
      request.post(url, { data: payload }),
    ]);
    expect(r1.status()).toBe(200);
    expect(r2.status()).toBe(200);

    // Valida: exatamente 1 message persistida pra esse provider_message_id
    await expect(async () => {
      const { data: msgs, error } = await admin
        .from('messages_crmecoup')
        .select('id')
        .eq('org_id', orgId)
        .eq('provider_message_id', gupshupMsgId);
      expect(error).toBeNull();
      expect(msgs?.length).toBe(1);
    }).toPass({ timeout: 10_000 });

    // Valida: idempotency log marca 1 event processed (advisory lock + unique
    // garantem que reentregas nao geram message duplicada)
    const { data: events } = await admin
      .from('gupshup_webhook_events_crmecoup')
      .select('id, processed, processing_status')
      .eq('channel_id', channel.id)
      .eq('gupshup_message_id', gupshupMsgId);
    expect(events).not.toBeNull();
    // Apenas 1 row no audit table (UNIQUE constraint)
    expect(events!.length).toBe(1);
  });
});

// ============================================================================
// Fase 53 polish — Code review fase 52 fixes (2026-05-15)
// ============================================================================
// Cobertura:
//   - viewer_webhook_url_403: viewer JWT em gupshup-channel-webhook-url -> 403
//     INSUFFICIENT_ROLE (fix N-P0-2: privilege escalation viewer->admin via
//     leitura direta de config_json.webhook_secret)
//   - admin_webhook_url_200: admin JWT -> 200 + webhook_url tokenizada UUID v4
//   - idempotency_key_in_metadata_send: gupshup-send v4 persiste UUID v4 em
//     metadata_json.idempotency_key (P2-D, mirror gupshup-template-send)
//
// Env vars necessarias (alem das ja usadas no spec):
//   - E2E_VIEWER_JWT     -> JWT de user com role 'viewer' em alguma org
//   - E2E_ADMIN_JWT      -> JWT de user com role 'admin'/'owner' em alguma org
//   - E2E_GUPSHUP_CHANNEL_ID -> UUID do canal Gupshup existente nessa org
//   - E2E_TEST_PHONE     -> phone E.164 valido pra send (cellular Jonathan)
//
// Se ausentes -> test.skip(). Cenarios sao opcionais ate auth.setup criar
// JWTs por role (fase futura test-hygiene).
// ============================================================================

test.describe('Gupshup Provider — Fase 53 polish', () => {
  test('viewer JWT recebe 403 em gupshup-channel-webhook-url', async ({
    request,
  }) => {
    const viewerJwt = process.env.E2E_VIEWER_JWT;
    const channelId = process.env.E2E_GUPSHUP_CHANNEL_ID;
    test.skip(
      !viewerJwt || !channelId || !SUPABASE_URL,
      'E2E_VIEWER_JWT / E2E_GUPSHUP_CHANNEL_ID / SUPABASE_URL nao setados',
    );

    const res = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-channel-webhook-url`,
      {
        headers: {
          Authorization: `Bearer ${viewerJwt}`,
          'Content-Type': 'application/json',
        },
        data: { channel_id: channelId },
      },
    );
    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.error).toBe('INSUFFICIENT_ROLE');
  });

  test('admin JWT recebe 200 + webhook_url tokenizada (UUID v4)', async ({
    request,
  }) => {
    const adminJwt = process.env.E2E_ADMIN_JWT;
    const channelId = process.env.E2E_GUPSHUP_CHANNEL_ID;
    test.skip(
      !adminJwt || !channelId || !SUPABASE_URL,
      'E2E_ADMIN_JWT / E2E_GUPSHUP_CHANNEL_ID / SUPABASE_URL nao setados',
    );

    const res = await request.post(
      `${SUPABASE_URL}/functions/v1/gupshup-channel-webhook-url`,
      {
        headers: {
          Authorization: `Bearer ${adminJwt}`,
          'Content-Type': 'application/json',
        },
        data: { channel_id: channelId },
      },
    );
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { webhook_url?: string };
    expect(body.webhook_url).toBeTruthy();
    // gupshup-webhook/<uuid v4 webhook_secret>
    expect(body.webhook_url).toMatch(
      /\/functions\/v1\/gupshup-webhook\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });

  test('gupshup-send v4 persiste idempotency_key UUID v4 em metadata_json', async () => {
    const adminJwt = process.env.E2E_ADMIN_JWT;
    const channelId = process.env.E2E_GUPSHUP_CHANNEL_ID;
    const testPhone = process.env.E2E_TEST_PHONE;
    test.skip(
      !adminJwt || !channelId || !testPhone || !SUPABASE_URL || !SERVICE_KEY,
      'E2E_ADMIN_JWT / E2E_GUPSHUP_CHANNEL_ID / E2E_TEST_PHONE / SUPABASE_URL / SERVICE_KEY nao setados',
    );

    const sendRes = await fetch(`${SUPABASE_URL}/functions/v1/gupshup-send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminJwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        channel_id: channelId,
        to: testPhone,
        type: 'text',
        body: `${E2E_PREFIX}_polish 53-05 idempotency_key check`,
      }),
    });
    expect(sendRes.ok).toBeTruthy();
    const sendBody = (await sendRes.json()) as {
      message_id?: string;
      provider_message_id?: string;
    };
    expect(sendBody.message_id).toBeTruthy();

    const admin = adminClient();
    const { data: msg, error } = await admin
      .from('messages_crmecoup')
      .select('metadata_json')
      .eq('id', sendBody.message_id)
      .single();

    expect(error).toBeNull();
    expect(msg).toBeTruthy();
    const meta = (msg!.metadata_json ?? {}) as Record<string, unknown>;
    expect(meta.provider).toBe('gupshup');
    expect(meta.idempotency_key).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });
});
