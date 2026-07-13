# Guia: Configurar Meta App para WhatsApp Cloud API Oficial

Este guia cobre todo o processo de configuração no lado da Meta para que o canal **WhatsApp Cloud API (Oficial)** funcione no Inbox Deal Flow.

> **Para quem:** owner/operador da plataforma (Jonathan ou cliente white-label) que precisa criar/configurar o app Meta uma vez. Após a configuração inicial, novos clientes (orgs) podem conectar suas próprias contas WhatsApp Business via Embedded Signup direto na página /app/channels, sem precisar tocar no app Meta.

---

## 1. Pré-requisitos

Antes de começar, você precisa de:

- [ ] Conta no [Meta Business Manager](https://business.facebook.com) verificada (verificação de identidade/empresa concluída)
- [ ] Número de telefone disponível para uso comercial. Não pode estar em uso pessoal no WhatsApp. Não pode ter o WhatsApp instalado no celular naquele momento.
- [ ] Cartão de crédito vinculado ao Business Manager (Meta cobra por conversa em templates MARKETING/UTILITY/AUTHENTICATION)
- [ ] Acesso de owner ou admin no Business Manager
- [ ] Access token do Supabase (obtido em https://supabase.com/dashboard/account/tokens)
- [ ] Acesso ao Vercel ou hospedagem do frontend para configurar env vars

---

## 2. Criar o App Meta

1. Acesse [https://developers.facebook.com/apps](https://developers.facebook.com/apps)
2. Clique em **Create App**
3. Selecione o tipo **Business**
4. Preencha:
   - **Display Name:** `Inbox CRM` (ou conforme seu branding)
   - **Contact email:** seu email de operador
   - **Business account:** associe ao Business Manager verificado
5. Clique em **Create App**

> **Reutilizar app existente:** Se você já tem um app Meta usado para Instagram (configurado em fases anteriores), pode reutilizá-lo. Basta adicionar o produto WhatsApp ao mesmo app. As credenciais `META_APP_ID` e `META_APP_SECRET` são globais ao app e compartilhadas entre Instagram e WhatsApp.

6. Na tela do app, vá em **Add a Product** e clique em **WhatsApp** depois em **Set up**
7. Em **WhatsApp** -> **API Setup**: anote o **Phone Number ID** e o **WhatsApp Business Account ID** do test number (útil para testes iniciais antes de conectar um número real)

---

## 3. Configurar Embedded Signup

O Embedded Signup permite que clientes conectem suas próprias contas WhatsApp Business sem sair do CRM. O fluxo aparece como um popup do Facebook dentro da nossa plataforma.

1. No painel do app, vá em **WhatsApp** -> **Embedded Signup** -> **Configurations**
2. Clique em **New Configuration**
3. Preencha:
   - **Name:** `Inbox CRM Onboarding`
   - **Type:** WhatsApp Business Platform
   - **Auto-create WABA:** habilitado (clientes sem WABA criam uma automaticamente)
4. Salve e **anote o `config_id`** que aparece (ex: `123456789012345`). Esse valor vai para a env var `VITE_META_WHATSAPP_CONFIG_ID`.
5. Em **Allowed Domains**, adicione:
   - `https://app.inboxcrm.com.br` (produção)
   - `http://localhost:8080` (dev)
   - `http://localhost:5173` (dev Vite default)
6. Em **Allowed Redirect URIs**, adicione:
   - `https://app.inboxcrm.com.br/whatsapp-cloud/callback`
   - `http://localhost:8080/whatsapp-cloud/callback`

> **Importante:** sem os domínios na whitelist, o popup do Embedded Signup vai bloquear com erro CORS/origin.

---

## 4. Configurar Webhook

A Meta envia eventos (mensagens recebidas, status updates, atualizações de qualidade) para nosso webhook.

1. No painel do app, vá em **WhatsApp** -> **Configuration** -> **Webhook**
2. Clique em **Edit** ao lado de Callback URL
3. Configure:
   - **Callback URL:** `https://YOUR_PROJECT_REF.supabase.co/functions/v1/whatsapp-cloud-webhook`
   - **Verify Token:** pode usar qualquer string aleatória (ex: `inbox_global_token`). Na prática, cada canal tem seu próprio `verify_token` UUID gerado dinamicamente durante o Embedded Signup. O campo aqui é apenas para o handshake inicial.
4. Clique em **Verify and Save**
5. Em **Webhook Fields**, clique em **Manage** e assine os campos abaixo:
   - `messages` (obrigatório)
   - `message_template_status_update` (obrigatório)
   - `phone_quality_update`
   - `message_status_update`
   - `user_preferences`
   - `account_alerts` (opcional)

> **Como funciona na prática:** durante o Embedded Signup, nosso backend chama `POST /v22.0/{waba_id}/subscribed_apps` com `override_callback_uri` e um `verify_token` UUID único por canal. Ou seja, cada canal subscreve ao mesmo endpoint, mas com tokens individuais. O webhook identifica o canal pelo `phone_number_id` no payload.

**Validar handshake manualmente:**
```bash
curl "https://YOUR_PROJECT_REF.supabase.co/functions/v1/whatsapp-cloud-webhook?hub.mode=subscribe&hub.verify_token=TOKEN_DO_CANAL&hub.challenge=ping"
# Deve retornar: ping
```

---

## 5. Permissions Necessárias

No painel **App Review** -> **Permissions and Features**, solicite acesso a:

- [ ] `whatsapp_business_messaging` (obrigatório, enviar mensagens)
- [ ] `whatsapp_business_management` (obrigatório, gerenciar templates, phone numbers, WABA)
- [ ] `business_management` (obrigatório, acessar Business Manager do cliente)

Para cada permissão, clique em **Request** e preencha o formulário de uso. Aprovação leva de 5 a 10 dias úteis.

---

## 6. App Review (Modo Produção)

Para que clientes externos conectem suas contas (não apenas test users), o app precisa estar em modo **Live**.

1. Vá em **App Review** -> **Submission** -> **New Submission**
2. Adicione:
   - **Use Case description:** "CRM platform for SMBs that want to manage WhatsApp Business at scale, with AI-driven automations and templates"
   - **Demo video:** grave um vídeo de 60 a 90 segundos mostrando: (a) usuário clica em Conectar WhatsApp Oficial, (b) popup do login Embedded Signup abre, (c) seleciona phone number, (d) canal aparece conectado com badge verde
   - **Test instructions:** link para conta de teste no CRM + credenciais de acesso
   - **Privacy policy URL:** `https://inboxcrm.com.br/privacy`
   - **Terms of service URL:** `https://inboxcrm.com.br/terms`
3. Submeta e aguarde 5 a 10 dias úteis

> Em **Development mode**, apenas test users (definidos em **Roles** -> **Test users**) podem conectar. Para testes internos, adicione seus usuários ali antes de ir para produção.

---

## 7. Configurar Supabase Secrets

Após criar o app e obter as credenciais, configure os secrets no Supabase:

```bash
# Substitua <seu_token> pelo access token obtido em https://supabase.com/dashboard/account/tokens
# Substitua os valores pelos dados do seu app em https://developers.facebook.com/apps > Settings > Basic

SUPABASE_ACCESS_TOKEN="sbp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" \
npx supabase secrets set \
  META_APP_ID="<ID do app, campo App ID em Settings -> Basic>" \
  META_APP_SECRET="<Secret do app, campo App Secret em Settings -> Basic>" \
  --project-ref YOUR_PROJECT_REF

# App dedicado ao WhatsApp coexistência (Fase 95, ver seção 13). NÃO é o mesmo app do Instagram/legado acima.
SUPABASE_ACCESS_TOKEN="sbp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" \
npx supabase secrets set \
  META_WA_APP_ID="<App ID do app WhatsApp dedicado>" \
  META_WA_APP_SECRET="<App Secret do app WhatsApp dedicado>" \
  --project-ref YOUR_PROJECT_REF
```

> Se `META_APP_ID` e `META_APP_SECRET` já existem (do Instagram OAuth), não precisa redefinir. São os mesmos valores do mesmo app Meta, e continuam em uso para o Instagram OAuth e como candidato de HMAC de canais WhatsApp Cloud legados (conectados antes da Fase 95). `META_OAUTH_REDIRECT_URI` deixou de ser usado pelo oauth do WhatsApp Cloud a partir da Fase 95 (o fluxo de coexistência troca o code sem `redirect_uri`); não é necessário definir essa secret para canais novos.

**Verificar secrets configuradas:**
```bash
SUPABASE_ACCESS_TOKEN="sbp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" \
npx supabase secrets list --project-ref YOUR_PROJECT_REF
# Deve mostrar META_APP_ID, META_APP_SECRET, META_WA_APP_ID, META_WA_APP_SECRET (digests sha256, não valores raw)
```

**Outras secrets que devem estar configuradas (pré-existentes):**

| Secret | Finalidade |
|--------|-----------|
| `API_KEY_ENCRYPTION_SECRET` | Chave AES-256-GCM para criptografar tokens Meta armazenados no DB |
| `CRON_SECRET` | Autenticar chamadas de crons internos |
| `vault.cron_secret` | Mesmo valor de `CRON_SECRET`, armazenado no Supabase Vault |
| `vault.project_url` | `https://YOUR_PROJECT_REF.supabase.co` |

Para gerar `API_KEY_ENCRYPTION_SECRET` caso não exista:
```bash
openssl rand -hex 32
# Copie o output e use como valor da secret
```

---

## 8. Configurar Env Vars (Frontend)

No Vercel Dashboard -> Project Settings -> Environment Variables, adicione:

| Variável | Valor | Ambientes |
|---------|-------|-----------|
| `VITE_META_APP_ID` | Mesmo valor do `META_APP_ID` configurado no Supabase (app usado pelo Instagram OAuth) | Production, Preview |
| `VITE_META_WA_APP_ID` | Mesmo valor do `META_WA_APP_ID` configurado no Supabase (app dedicado ao WhatsApp coexistência, seção 13). **Distinto** de `VITE_META_APP_ID`: é o app que o `FB.init` do botão de Embedded Signup do WhatsApp usa | Production, Preview |
| `VITE_META_WHATSAPP_CONFIG_ID` | O `config_id` da configuração de Embedded Signup do app WhatsApp (seção 13) | Production, Preview |

> Sem `VITE_META_WA_APP_ID` ou `VITE_META_WHATSAPP_CONFIG_ID`, o botão "Conectar WhatsApp Oficial via Meta" fica desabilitado com o texto "Login pela Meta (configuração pendente)" — o fluxo manual de conexão (Fase 87) continua disponível como caminho paralelo independentemente dessas variáveis.

Após adicionar as variáveis, faça redeploy do projeto:

```bash
# Na raiz do projeto
git commit --allow-empty -m "chore: trigger redeploy with WhatsApp Cloud env vars"
git push
```

**Verificar no navegador após deploy:**

Abra o console do navegador (F12) no domínio de produção e execute:
```js
console.log(import.meta.env.VITE_META_APP_ID)
console.log(import.meta.env.VITE_META_WA_APP_ID)
console.log(import.meta.env.VITE_META_WHATSAPP_CONFIG_ID)
// Todos devem mostrar os valores corretos, não undefined
```

---

## 9. Testar Conexão End-to-End

Após configurar tudo acima, teste o fluxo completo:

1. Faça login no CRM em https://app.inboxcrm.com.br
2. Vá em **/app/channels** -> clique em **Novo canal**
3. Tipo: **WhatsApp**
4. Provedor: **Meta Cloud API (Oficial)**
5. Clique em **Conectar WhatsApp Oficial via Meta**
6. Popup do Facebook abre. Faça login com a conta Meta associada ao Business Manager
7. Selecione o Business Manager, depois a WABA, depois o número de telefone
8. Após conclusão, o popup fecha automaticamente. O card do canal aparece em /app/channels com `display_phone_number`, badge de qualidade **GREEN** e tier **TIER_1K**

**Testar inbound:**
- Envie uma mensagem do seu celular pessoal para o número conectado
- A mensagem deve aparecer na Inbox em segundos

**Testar outbound:**
- Na Inbox, abra a conversa e responda
- A mensagem deve chegar no celular em segundos

**Testar template (fora da janela de 24h):**
- Aguarde 24h+ desde a última mensagem inbound naquela conversa
- Na Inbox, tente digitar e enviar. O input bloqueia e um banner amarelo aparece
- Clique em **Selecionar template** -> escolha um template aprovado -> preencha as variáveis -> clique em enviar
- O template deve chegar no celular

---

## 10. Troubleshooting

### Webhook não recebe eventos

**Sintoma:** mensagens enviadas para o número conectado não aparecem na Inbox.

**Diagnóstico:**
```bash
# Ver logs do edge function em tempo real
SUPABASE_ACCESS_TOKEN="sbp_xxxx" \
npx supabase functions logs whatsapp-cloud-webhook --project-ref YOUR_PROJECT_REF

# Verificar eventos persistidos (via psql ou Supabase Dashboard SQL Editor)
SELECT event_type, processed, error, received_at
FROM whatsapp_cloud_webhook_events_crmecoup
ORDER BY received_at DESC
LIMIT 20;
```

**Possíveis causas e soluções:**

- **HMAC inválido:** `META_APP_SECRET` errado ou desatualizado. Verifique o valor em Meta Developers > Settings > Basic e redefina a secret no Supabase.
- **Verify token mismatch:** `config_json.webhook_verify_token` do canal não bate com o que a Meta envia. Reconecte o canal (clique em "Reconectar" no card do canal em /app/channels).
- **Subscribe não foi feito:** verifique `config_json.subscribe_error` no registro do canal. Se houver erro, clique em "Reconectar".
- **Webhook fields não assinados:** volte ao painel Meta e verifique se `messages` está marcado em Webhook Fields.

---

### Erro "OAuthException: code 200 - Permissions error" durante Embedded Signup

**Causa:** app não foi aprovado para produção. Em modo Development, apenas test users podem conectar.

**Solução:** adicione o usuário como test user em **Meta App** -> **Roles** -> **Test Users** -> **Add**. Ou aguarde aprovação da App Review para liberar em modo Live.

---

### Quality rating RED (conta marcada como spam)

**Causa:** contato excessivo com usuários que não interagiram, templates de marketing agressivos ou alto volume de bloqueios.

**Ações:**
- Reduza envios MARKETING para audiência não engajada
- Melhore o copy dos templates (templates rejeitados ficam com status `REJECTED` em /app/channels/:id/templates)
- Aumente a proporção de respostas inbound (engagement positivo melhora quality rating)
- Referência: [Meta Quality Guide](https://developers.facebook.com/docs/whatsapp/cloud-api/guides/phone-number-quality)

---

### Mensagem de erro "OUT_OF_WINDOW_USE_TEMPLATE" ao tentar responder

**Causa:** esperado. A janela de serviço de 24h da Meta expirou para essa conversa.

**Solução:** enviar template aprovado. A UI já exibe o banner amarelo com botão "Selecionar template" quando isso acontece. Escolha um template UTILITY ou AUTHENTICATION para reabrir a janela.

---

### Template REJECTED com motivo "tag-spam" ou "policy_violation"

**Causa:** o texto do template contém palavras que a Meta detectou como marketing agressivo ou viola políticas.

**Solução:**
1. Acesse /app/channels/:channelId/templates e veja o motivo exato do rejected
2. Reescreva o template com linguagem mais natural e focada em utilidade/transacional
3. Submeta novamente para review (botão "Resubmeter" no template)
4. Templates UTILITY e AUTHENTICATION têm aprovação mais rápida que MARKETING

---

### Token expirando (User Access Token de 60 dias)

**Sintoma:** após ~53 dias desde a conexão, o canal começa a falhar. Erros de `OAuthException: Error validating access token`.

**Solução automática:** o cron `wacl-refresh-tokens` (diário às 3h UTC) renova automaticamente tokens que faltam menos de 7 dias para expirar.

**Forçar refresh manual:**
```bash
curl -X POST "https://YOUR_PROJECT_REF.supabase.co/functions/v1/whatsapp-cloud-refresh-tokens" \
  -H "x-cron-secret: $CRON_SECRET" \
  -H "Content-Type: application/json" \
  -d '{}'
# Resposta esperada: {"refreshed": N, "failed": 0, "skipped": M}
```

Para tokens que nunca expiram, configure um System User Token (próxima seção).

---

### Canal aparece conectado mas tier mostra "UNKNOWN"

**Causa:** a API de qualidade da Meta demora alguns minutos para retornar dados após a conexão inicial.

**Solução:** aguarde 5 a 10 minutos e force sincronização:
```bash
# Forçar sync de qualidade (atualiza quality_rating e tier de todos os canais cloud)
# Via supabase SDK ou SQL Editor:
SELECT config_json->>'display_phone_number', config_json->>'quality_rating', config_json->>'messaging_limit_tier'
FROM channels_crmecoup
WHERE type = 'whatsapp_cloud' AND is_active = true;
```

---

### Mensagens enviadas pelo celular não aparecem na conversa

**Sintoma:** o cliente responde pelo próprio WhatsApp Business App instalado no celular (canal em coexistência, seção 13), mas a mensagem não aparece na Inbox como enviada.

**Causa mais comum:** o field de webhook `smb_message_echoes` não está assinado no painel do app Meta, ou o evento chegou mas não foi encontrado o canal/conversa correspondente.

**Diagnóstico:**
1. No App Dashboard > WhatsApp > Configuration > Webhook Fields, confirme que `smb_message_echoes` está marcado (junto com `history` e `smb_app_state_sync`, ver seção 13).
2. Verifique se o evento chegou e foi processado:
```sql
SELECT event_type, processed, error, received_at
FROM whatsapp_cloud_webhook_events_crmecoup
WHERE event_type = 'message_echo'
ORDER BY received_at DESC
LIMIT 20;
```
3. Se não aparece nenhuma linha com `event_type = 'message_echo'`, o problema é o field não assinado (volte ao passo 1) ou o app errado recebendo o callback (confirme que o app dedicado ao WhatsApp, seção 13, tem o callback global apontando para o projeto certo).
4. Se aparece com `processed = true` mas a mensagem não está na conversa certa, confirme que `config_json->>'phone_number_id'` do canal bate com o `phone_number_id`/`waba_id` do evento recebido.

---

## 11. Clientes White-Label: System User Token

User Access Tokens expiram em 60 dias. Para clientes que não querem se preocupar com refresh periódico, configure um System User Token (que não expira).

**Passos (o cliente executa no próprio Business Manager):**

1. O cliente acessa seu Business Manager em https://business.facebook.com
2. Vai em **Business Settings** -> **Users** -> **System Users**
3. Clica em **Add** e nomeia o usuário (ex: `Inbox CRM Integration`)
4. Atribui acessos: na seção **Assign Assets**, seleciona **WhatsApp Accounts** e atribui role **Admin** para a WABA desejada
5. Volta para o System User e clica em **Generate New Token**
6. Seleciona o App = nosso app Meta (`Inbox CRM` ou nome configurado)
7. Seleciona as permissions: `whatsapp_business_messaging` e `whatsapp_business_management`
8. Em **Token expiration**, seleciona **Never**
9. Copia o token gerado (começa com `EAA...`)

**Aplicar o token:**

Atualmente, o backend já suporta System User Tokens. O campo `config_json.token_type = 'system_user'` faz o cron de refresh ignorar o canal (tokens que não expiram não precisam de refresh). Para forçar o uso de um System User Token em um canal existente, entre em contato com suporte interno para atualização manual via SQL.

> **Roadmap:** está planejada uma UI no painel do canal para input manual de System User Token sem necessidade de acesso ao banco.

---

## 12. Pricing Meta (Referência)

A Meta cobra por **conversa** (janela de 24h, não por mensagem individual). Tipos de conversa:

| Tipo | Preço aproximado Brasil (2026) | Quem abre a janela |
|------|--------------------------------|-------------------|
| Service | Gratuito | Cliente envia mensagem primeiro |
| Marketing | ~$0.0625 USD | Você envia template MARKETING |
| Utility | ~$0.0080 USD | Você envia template UTILITY |
| Authentication | ~$0.0080 USD | Você envia template AUTHENTICATION |

> Tabela atualizada: https://developers.facebook.com/docs/whatsapp/pricing

**Tier inicial:** TIER_1K (1.000 conversas por 24h). Escala automaticamente para TIER_10K, TIER_100K e TIER_UNLIMITED conforme quality rating positivo e volume sustentável ao longo de 7 a 30 dias.

**Limite gratuito:** Meta oferece 1.000 conversas de serviço gratuitas por mês por WABA (confirmado até meados de 2024, verificar política atual).

---

## 13. Embedded Signup com Coexistência (Fase 95)

### 13.1 O que é

Coexistência é o modo do Embedded Signup em que o cliente conecta o número na Cloud API **sem abandonar** o WhatsApp Business App instalado no celular dele. Os dois canais convivem: mensagens enviadas pelo painel do CRM saem pela Cloud API normalmente, e mensagens enviadas pelo celular (WhatsApp Business App) chegam ao nosso backend via webhook `smb_message_echoes` e aparecem na mesma conversa como enviadas ("echo"). Números em coexistência têm throughput fixo de 20 mensagens por segundo (mps), diferente do rate limit padrão da Cloud API.

### 13.2 App Meta dedicado

O fluxo de coexistência usa um **app Meta separado** do app usado pelo Instagram OAuth (`META_APP_ID`/`META_APP_SECRET`, seções 2 e 7). Reutilizar o mesmo app quebraria o Instagram OAuth e o HMAC de canais legados.

Envs necessários:

| Variável | Onde | Finalidade |
|---------|------|-----------|
| `META_WA_APP_ID` | Supabase secret (backend) | App ID do app WhatsApp dedicado, usado na troca de code por token e no subscribe do webhook |
| `META_WA_APP_SECRET` | Supabase secret (backend) | App Secret do app WhatsApp dedicado |
| `VITE_META_WA_APP_ID` | Env de build (frontend) | Mesmo App ID, usado pelo `FB.init` do botão de Embedded Signup |
| `VITE_META_WHATSAPP_CONFIG_ID` | Env de build (frontend) | `config_id` da configuração de Embedded Signup (variação coexistência) do app WhatsApp |

App de referência usado na pesquisa/validação desta fase: **App ID `27638009822470476`**, **Config ID `4385208905026604`**. São IDs públicos e podem constar em docs/roteiros de teste; os valores de `META_WA_APP_SECRET` (e do App Secret associado) **nunca** são commitados, sempre setados via `supabase secrets set` (seção 13.8) ou env de build do frontend.

### 13.3 Requisitos do app no painel Meta

No app dedicado ao WhatsApp (criação do app: seção 2, adaptada para este app separado):

- **Tipo:** Business.
- **Facebook Login for Business**, produto adicionado, com uma **Configuration** na variação **Embedded Signup** (é essa configuration que gera o `config_id` usado em `VITE_META_WHATSAPP_CONFIG_ID`; mesmo passo da seção 3, mas nesse app dedicado).
- **Permissões:** `whatsapp_business_management` e `whatsapp_business_messaging`, ambas com **Advanced Access** (não apenas Standard).
- **Business Verification** concluída no Business Manager associado ao app.
- Webhook field `account_update` assinado (avisa quando o cliente desconecta pelo próprio app, ver 13.7).

### 13.4 Fields de webhook a assinar

No App Dashboard do app dedicado, em **WhatsApp > Configuration**, assine os fields normais **mais** os de coexistência:

- `messages` (obrigatório)
- `message_template_status_update` (obrigatório)
- `account_update` (obrigatório para detectar offboard, 13.7)
- `phone_number_quality_update`
- `smb_message_echoes` (**obrigatório para coexistência** — mensagens enviadas pelo celular só chegam por aí)
- `history` (sync de histórico, 13.6)
- `smb_app_state_sync` (sync de estado, 13.6)

**Callback URL global** (igual seção 4, mas apontando para o projeto correto):
```
https://<PROJECT_REF>.supabase.co/functions/v1/whatsapp-cloud-webhook
```
Com `<PROJECT_REF>` = `YOUR_PROJECT_REF` (SaaS) ou o ref da instância ExampleCorp (13.8), conforme o alvo. **Verify Token** global: valor de `META_WHATSAPP_GLOBAL_VERIFY_TOKEN` (secret pré-existente, mesma mecânica da seção 4).

### 13.5 Comportamento no sistema

- O popup do Embedded Signup, ao concluir, dispara um evento `FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING` cujo `postMessage` traz **só `waba_id`** (sem `phone_number_id`). O backend (`whatsapp-cloud-oauth`) resolve o `phone_number_id` chamando `GET /{waba_id}/phone_numbers` na Graph API.
- Número em coexistência **não passa** pelo registro de PIN (`registerPhone`): o número já está registrado no WhatsApp Business App. O backend detecta isso via `is_on_biz_app`/`platform_type` do telefone resolvido e grava `register_skipped_coexistence: true` no `config_json` do canal, em vez de tentar registrar um PIN novo.
- O token gravado é um **Business Integration System User token** (`token_type: 'business'` no `config_json`), que por padrão nunca expira. O cron `wacl-refresh-tokens` pula canais com esse `token_type` (mesma lógica já usada para `system_user`, seção 11).
- Zero secret chega ao frontend: o botão só usa o App ID público (`VITE_META_WA_APP_ID`) e o `config_id` (`VITE_META_WHATSAPP_CONFIG_ID`); o `App Secret` fica só no backend.

### 13.6 Sync de contatos/histórico (janela de 24h)

A Meta oferece uma janela **única de 24h após o onboarding** para sincronizar contatos e histórico de mensagens do WhatsApp Business App do cliente (`smb_app_data`). Essa sincronização é **opcional e default DESLIGADA**: só é disparada quando o body da chamada ao `whatsapp-cloud-oauth` inclui `sync_smb_data: true`. Repetir a sincronização depois da janela de 24h exige um novo offboard + onboard.

Quando ligada, o backend faz 2 chamadas (`smb_app_state_sync` primeiro, depois `history`) contra `/{phone_number_id}/smb_app_data`. O resultado chega de forma assíncrona pelos webhooks `smb_app_state_sync` e `history`; nesta fase, esses eventos são **apenas persistidos** em `whatsapp_cloud_webhook_events_crmecoup` (auditoria/debug). O **import desse histórico para dentro das conversas da Inbox é uma fase futura**, ainda não implementada.

### 13.7 Offboarding

O cliente desconecta o número da Cloud API **pelo próprio WhatsApp Business App**, em **Settings > Account > Business Platform > Disconnect Account**. Essa ação dispara um evento de webhook `account_update` com `event: 'PARTNER_REMOVED'`.

**NUNCA use a Deregister API** (`POST /{phone_number_id}/deregister`) para desconectar um número em coexistência: ela é destinada a números que saem completamente da Cloud API, e não é o fluxo correto para coexistência (o número precisa continuar operável no WhatsApp Business App do cliente).

### 13.8 Deploy e secrets nos dois alvos

Este repositório serve dois sistemas em produção (ver `CLAUDE.md`, política de dois alvos de deploy). A fase 95 é **núcleo compartilhado**: o backend/frontend do WhatsApp Cloud servem os dois.

**Alvo 1: SaaS EcoUp (`YOUR_PROJECT_REF`)**

1. Secrets (uma vez, valores fornecidos pelo dono):
```bash
SUPABASE_ACCESS_TOKEN="sbp_xxxx" \
npx supabase secrets set \
  META_WA_APP_ID="<app_id>" \
  META_WA_APP_SECRET="<app_secret>" \
  --project-ref YOUR_PROJECT_REF
```
2. Deploy das edge functions tocadas pela fase 95 (e, a partir da fase 96, também `whatsapp-cloud-template-manage`/`whatsapp-cloud-template-media`, ver seção 14):
```bash
SUPABASE_ACCESS_TOKEN="sbp_xxxx" \
npx supabase functions deploy whatsapp-cloud-oauth whatsapp-cloud-webhook whatsapp-cloud-refresh-tokens whatsapp-cloud-templates-sync whatsapp-cloud-media-fetch whatsapp-cloud-send whatsapp-cloud-template-manage whatsapp-cloud-template-media \
  --project-ref YOUR_PROJECT_REF
```
3. Frontend: setar `VITE_META_WA_APP_ID` e `VITE_META_WHATSAPP_CONFIG_ID` no ambiente de build (Vercel ou host do SaaS) e rebuildar (mesmo mecanismo da seção 8).
4. Painel Meta do app dedicado: configurar callback global + verify token + assinar os fields (seção 13.4).

**O deploy no SaaS é o passo final desta fase e não é executado automaticamente**: ele é documentado aqui como o passo que o executor pede/anota com o dono antes de rodar (convenção seguida em fases anteriores desta base de código). Nenhum comando acima foi executado durante o desenvolvimento da fase 95.

**Alvo 2: Instância ExampleCorp B2B (`YOUR_PROJECT_REF`)**

- **Sempre owner-gated.** Nenhuma migration, function ou build de frontend vai para a instância ExampleCorp sem pedido/aprovação explícita do dono (regra dura do `CLAUDE.md`). Como esta fase é núcleo compartilhado, a instância ExampleCorp **também precisa** deste update quando o dono aprovar — é inclusive pré-requisito do canal Meta oficial pendente da ExampleCorp.
- Passos (espelho do SaaS): refs e credenciais da instância ficam em `~/.config/b2b-example-corp-instance.env` (VPS dev).
  ```bash
  npx supabase secrets set META_WA_APP_ID="<app_id>" META_WA_APP_SECRET="<app_secret>" --project-ref YOUR_PROJECT_REF
  npx supabase functions deploy whatsapp-cloud-oauth whatsapp-cloud-webhook whatsapp-cloud-refresh-tokens whatsapp-cloud-templates-sync whatsapp-cloud-media-fetch whatsapp-cloud-send whatsapp-cloud-template-manage whatsapp-cloud-template-media --project-ref YOUR_PROJECT_REF
  ```
  Envs `VITE_META_WA_APP_ID`/`VITE_META_WHATSAPP_CONFIG_ID` no build do Coolify app `b2b-example-corp-app`. O código chega lá via `git pull` de release no clone de deploy `/home/projects/b2b-example-corp` (nunca desenvolver diretamente nesse clone).
- **Decisão em aberto:** o dono ainda precisa decidir se a instância ExampleCorp usa o **mesmo app Meta** do SaaS (App ID `27638009822470476`) ou um **app dedicado** próprio da ExampleCorp. Este runbook não assume nenhuma das duas; a escolha fica registrada como pendência owner-gated (ver SUMMARY do plano).
- **Sem migration de banco em nenhum alvo:** a fase 95 não cria nem altera tabela; `config_json` é JSONB livre em `channels_crmecoup`.

**Pendências conhecidas (registradas aqui, não resolvidas por este plano):**

- Crons `wacl-*` (incluindo `wacl-refresh-tokens`) estão **inertes no SaaS em produção** porque o Supabase Vault não tem `project_url` configurado (gap da Fase 91-03). Corrigir o Vault é owner-gated (escrita em prod). Relevância reduzida pela coexistência (o token do fluxo novo é `business`, não precisa de refresh), mas `templates-sync` e o retry de eventos falhos continuam dependendo desse conserto.
- `VITE_META_APP_SECRET` está presente em `.env`/`.env.vercel` (achado pré-existente da pesquisa desta fase, não introduzido por ela): um secret de app Meta em variável de frontend (prefixo `VITE_` expõe no bundle). Recomenda-se rotação do secret + remoção dessas variáveis em uma fase própria, dedicada a esse assunto.

---

## 14. Criação de templates pelo sistema (Fase 96)

### 14.1 Visão geral

O sistema cria, edita e apaga message templates do canal oficial diretamente na Graph API v25.0, sem precisar do WhatsApp Manager. Duas edge functions novas fazem esse trabalho:

- **`whatsapp-cloud-template-manage`**: `POST` (`action: 'create'`, default), `action: 'edit'` e `action: 'delete'`.
- **`whatsapp-cloud-template-media`**: upload multipart de mídia, com dois propósitos distintos (`purpose: 'example'` para a mídia de exemplo exigida na criação, `purpose: 'send'` para a mídia usada no envio real).

O builder fica em `/app/channels/whatsapp-cloud/:channelId/templates/new` (e `/templates/edit/:templateId` para editar), acessível pelo botão "Criar template" na página de templates do canal (`/app/channels/whatsapp-cloud/:channelId/templates`).

A aprovação da Meta é **assíncrona**: depois de criar, o template fica com status `PENDING` (gravado imediatamente na tabela local, sem depender de sincronização) até a Meta aprovar ou rejeitar, o que chega pelo webhook `message_template_status_update` — o mesmo webhook já assinado desde a fase 95 (nenhuma configuração nova no painel Meta é necessária).

### 14.2 Envs

Nenhuma env nova. `META_WA_APP_ID` (já configurado desde a seção 13.2) é reaproveitado como o `APP_ID` da Resumable Upload API usada para a mídia de exemplo (`purpose: 'example'`); o token business do canal (obtido via Embedded Signup, seção 13) autoriza o upload na prática, apesar de a documentação da Meta não confirmar esse ponto de forma explícita.

**Nota:** se a Meta recusar o upload de exemplo com erro relacionado a app/token, confira se o canal foi conectado pelo Embedded Signup do app `META_WA_APP_ID` (não pelo fluxo manual/legado).

### 14.3 Limites e regras da Meta que o operador precisa saber

| Regra | Valor |
|---|---|
| Criação de templates | máx. 100 templates por hora, por WABA |
| Total de templates por WABA | 250 (negócio não verificado) ou até 6.000 (negócio verificado) |
| Nome de template `APPROVED` deletado | fica bloqueado para reuso por **30 dias** |
| Edição de template `APPROVED` | máx. 1x a cada 24h, máx. 10x a cada 30 dias (rejeitado/pausado: ilimitado) |
| Recategorização automática | a Meta pode aprovar um template `UTILITY` como `MARKETING` (o `allow_category_change` está morto desde abr/2025) |
| Carrossel | só disponível para categoria `MARKETING`, de 2 a 10 cards |
| Mídia de exemplo (criação) | MIMEs aceitos: `image/jpeg`, `image/png` (até 5MB); `video/mp4`, `application/pdf` (até 16MB) — teto prático da edge function, mais conservador que o limite oficial da Meta para documentos (100MB) |

### 14.4 Troubleshooting

#### "Template criado não aparece na lista"

**Causa:** upsert imediato falhou silenciosamente ou a lista não foi recarregada.

**Solução:** confira a resposta da chamada de criação (o `whatsapp-cloud-template-manage` faz o upsert local imediato usando o `status`/`category` da própria resposta da Meta, não depende de sync). Se ainda não aparecer, use o botão "Sincronizar agora" na página de templates.

#### Template fica `REJECTED`

**Causa:** a Meta recusou o conteúdo (política, formatação, categoria).

**Solução:** o motivo composto (`reason` + recomendação da Meta, quando presente) aparece na página de templates, no card do template rejeitado (`rejection_reason`, com o prefixo "Motivo Meta:"). Ajuste o conteúdo no builder (botão "Editar") e resubmeta.

#### "Mídia de exemplo recusada"

**Causa:** MIME type ou tamanho fora do aceito pela Resumable Upload API.

**Solução:** confira a seção 14.3 acima. MIMEs aceitos: `image/jpeg`/`image/jpg`/`image/png` (até 5MB), `video/mp4`/`application/pdf` (até 16MB). Arquivos maiores retornam HTTP 413 com o limite exato na mensagem.

### 14.5 Runbook de deploy (atualização da seção 13.8)

As duas functions novas (`whatsapp-cloud-template-manage`, `whatsapp-cloud-template-media`) entram na mesma lista de deploy do canal oficial dos dois alvos — os comandos já foram atualizados na seção 13.8 acima e ficam, resumidos aqui:

```bash
# SaaS (a pedido do dono, passo final da fase; nenhum comando abaixo foi executado durante o desenvolvimento):
SUPABASE_ACCESS_TOKEN="sbp_xxxx" \
npx supabase functions deploy whatsapp-cloud-template-manage whatsapp-cloud-template-media whatsapp-cloud-templates-sync whatsapp-cloud-webhook \
  --project-ref YOUR_PROJECT_REF

# Instância ExampleCorp (SEMPRE owner-gated; refs em ~/.config/b2b-example-corp-instance.env):
npx supabase functions deploy whatsapp-cloud-template-manage whatsapp-cloud-template-media whatsapp-cloud-templates-sync whatsapp-cloud-webhook \
  --project-ref YOUR_PROJECT_REF
```

**Notas:**
- O frontend precisa de rebuild (rotas novas do builder em `App.tsx`).
- Nenhuma migration nova — `whatsapp_cloud_templates_crmecoup.components` já é JSONB livre desde a fase 95.
- Nenhum secret novo.
- A fase 96 é **núcleo compartilhado** (ver `CLAUDE.md`): a instância ExampleCorp também precisa deste update quando o dono aprovar, já que a ExampleCorp também usa o canal oficial WhatsApp Cloud.

---

## Apêndice A: Arquitetura Interna do Canal

Para referência técnica, o canal WhatsApp Cloud utiliza:

**Tabelas principais:**
- `channels_crmecoup` com `type = 'whatsapp_cloud'` e `provider = 'Meta Cloud API'`
- `whatsapp_cloud_templates_crmecoup` com templates sincronizados da Meta
- `whatsapp_cloud_webhook_events_crmecoup` com eventos recebidos (idempotência por `channel_id + event_id + event_type`)

**Edge Functions:**

| Função | Finalidade |
|--------|-----------|
| `whatsapp-cloud-oauth` | Callback do Embedded Signup, troca code por tokens |
| `whatsapp-cloud-webhook` | Recebe eventos da Meta (mensagens, status, qualidade) |
| `whatsapp-cloud-send` | Envia mensagens e templates |
| `whatsapp-cloud-media-fetch` | Baixa mídia de mensagens inbound |
| `whatsapp-cloud-templates-sync` | Sincroniza templates a cada 6h |
| `whatsapp-cloud-refresh-tokens` | Renova tokens próximos ao vencimento |
| `retry-failed-webhook-events` | Retry de eventos com erro (cron 5min, max 5 tentativas) |

**Crons pg_cron:**
- `wacl-templates-sync-cron`: `0 */6 * * *` (a cada 6h)
- `wacl-retry-failed-events`: `*/5 * * * *` (a cada 5 min)
- `wacl-refresh-tokens`: `0 3 * * *` (diário às 3h UTC)

---

## Apêndice B: Comandos Úteis

```bash
# Definir variável de conexão com o banco (obter na seção Supabase > Database > Connection String > URI)
export POOLER="postgresql://postgres.YOUR_PROJECT_REF:[SENHA]@aws-0-sa-east-1.pooler.supabase.com:6543/postgres"

# Ver canais cloud ativos
psql "$POOLER" -c "
SELECT
  id,
  org_id,
  config_json->>'display_phone_number' AS phone,
  config_json->>'quality_rating' AS quality,
  config_json->>'messaging_limit_tier' AS tier,
  is_active
FROM channels_crmecoup
WHERE type = 'whatsapp_cloud';"

# Ver eventos webhook recentes
psql "$POOLER" -c "
SELECT event_type, processed, error, received_at
FROM whatsapp_cloud_webhook_events_crmecoup
ORDER BY received_at DESC
LIMIT 20;"

# Ver templates aprovados
psql "$POOLER" -c "
SELECT name, language, status, variable_count, category
FROM whatsapp_cloud_templates_crmecoup
WHERE status = 'APPROVED'
ORDER BY name;"

# Forçar sync de templates manual (para todos os canais cloud ativos)
curl -X POST "https://YOUR_PROJECT_REF.supabase.co/functions/v1/whatsapp-cloud-templates-sync" \
  -H "x-cron-secret: $CRON_SECRET" \
  -H "Content-Type: application/json" \
  -d '{}'

# Forçar retry de eventos com falha
curl -X POST "https://YOUR_PROJECT_REF.supabase.co/functions/v1/retry-failed-webhook-events" \
  -H "x-cron-secret: $CRON_SECRET" \
  -H "Content-Type: application/json" \
  -d '{}'

# Verificar logs de qualquer edge function
SUPABASE_ACCESS_TOKEN="sbp_xxxx" \
npx supabase functions logs whatsapp-cloud-webhook --project-ref YOUR_PROJECT_REF
```

---

**Última atualização:** 2026-07-07 (Fase 95 - Embedded Signup com Coexistência, seção 13). Criação original: 2026-05-05 (Fase 31 - WhatsApp Cloud API Oficial).
