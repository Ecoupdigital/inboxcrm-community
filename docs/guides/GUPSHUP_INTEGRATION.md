# Gupshup Integration Guide

Guia de onboarding ponta-a-ponta para conectar um numero WhatsApp via provider Gupshup (BSP oficial Meta) ao Inbox Deal Flow.

Fase 51 do projeto introduziu suporte first-class a Gupshup como alternativa ao caminho legacy `whatsapp_cloud` (Meta direto). O caminho Meta Cloud agora fica oculto para criacao de novos canais e so e exibido na edicao de canais legados existentes.

## 1. Pre-requisitos

Antes de comecar, garanta:

- Conta Gupshup ativa em https://www.gupshup.io/
- Numero WhatsApp **nao vinculado** a outra solucao (recomendado: numero novo, ou numero migrado seguindo o processo Meta de desvinculacao previa)
- Empresa com **Business Manager Meta verificado** e dominio confirmado (Gupshup conecta via Meta Business)
- Documentos KYC prontos (CNPJ, comprovante de endereco, contrato social) caso solicitados durante onboarding
- Org no CRM com plano que permite canais Gupshup (verificar com EcoUp se for whitelabel)
- Acesso `owner` ou `admin` na org do CRM (necessario para criar canais, ver fase 51-06 role gate)

## 2. Criar app no dashboard Gupshup

1. Acesse https://www.gupshup.io/whatsappassistant/#/account-login e faca login
2. Va em **Apps** -> **Add new**
3. Selecione **WhatsApp Business API (Bring Your Own Phone Number)** ou opcao equivalente
4. Preencha **App Name** (sera usado no CRM como `app_name`, escolha algo identificavel ex: `meuorg-prod`)
5. Vincule o numero conforme os passos do Gupshup (verificacao via SMS ou voz)
6. Aguarde aprovacao Meta (varia 1-48h em geral)

> A aprovacao Meta acontece atras das cortinas. O Gupshup avisara por email quando o app estiver ativo.

## 3. Pegar credenciais

No dashboard do app criado, voce vai precisar de 3 itens:

| Campo | Onde encontrar | Observacoes |
|-------|----------------|-------------|
| **App Name** | Topo do dashboard do app | Mesma string usada no campo `app_name` no CRM |
| **App ID** | Aba **App Details** -> **App Id** | Formato UUID (`xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`) |
| **API Key** | Aba **Access API** -> **Generate API Key** | **Mostrada apenas 1 vez**. Copie e guarde em local seguro |

Opcional (so se voce tem acesso Gupshup Partner API):

| Campo | Quando precisa |
|-------|----------------|
| **Partner Token** | Necessario para sincronizar templates via Partner API (50-04 falla pra App API se ausente) |

## 4. Configurar Callback URL (com token de seguranca)

A partir da Fase 52, o sistema gera automaticamente um token UUID por canal Gupshup. A callback URL configurada no dashboard Gupshup precisa incluir esse token no path para passar pela autenticacao do webhook.

### Como obter a URL

1. Apos criar/editar o canal no CRM (`/app/channels`), um banner exibe a URL completa:

   ```
   https://YOUR_PROJECT_REF.supabase.co/functions/v1/gupshup-webhook/<seu-token-uuid>
   ```

2. Clique em **Copiar** no proprio banner.

### Como configurar no Gupshup

1. No dashboard Gupshup, abra **Settings** -> **Callback URL** (ou **Webhook**) do app
2. Cole a URL **completa**, incluindo o token apos `/gupshup-webhook/`
3. Salve

### Importante

- NUNCA reuse uma URL **sem** o token (formato antigo era valido pre-Fase 52, agora retorna 401). URLs sem token so funcionam para canais legados que ainda nao tem `webhook_secret` em `config_json` (deprecated, devem ser migrados).
- Se voce recriar o canal no CRM, um novo token e gerado automaticamente. Atualize o Gupshup com a URL nova.
- Para rotacionar o token sem recriar o canal, edite o canal no CRM e marque **Rotacionar secret** antes de salvar (gera novo UUID e exibe URL atualizada). O frontend chama `gupshup-channel-save` com `rotate_secret:true`.
- O token NAO e secreto absoluto (vai no path da URL), mas previne spoofing simples e impede que atacantes randomicos descubram `app_name` e injetem eventos.

> A URL com token e tambem visivel no form do CRM (banner "Callback URL Gupshup") com botao **Copiar**.

## 5. Marcar eventos no callback

Ainda em **Settings** -> **Callback URL**, marque (subscribe) TODOS os eventos abaixo:

| Evento | Por que precisa |
|--------|-----------------|
| `message` | Mensagens inbound dos clientes (texto, midia, location, interactive) |
| `message-event` | Delivery Reports (DLR): sent, delivered, read, failed, enqueued, deleted |
| `template-event` | Mudancas de status de templates (APPROVED, REJECTED, PAUSED, etc.) |
| `user-event` | Opt-in / opt-out de usuarios (LGPD) |
| `account-event` | Mudancas de status da conta (opcional, info-only) |
| `billing-event` | Eventos de faturamento Gupshup (opcional, info-only) |

> O webhook do CRM (`gupshup-webhook`) e idempotente via `UNIQUE(channel_id, gsId, event_type)` no schema. Reentregas Gupshup nao geram duplicatas.

## 6. Criar canal no CRM

1. Acesse `/app/channels` no Inbox Deal Flow
2. Clique em **Adicionar canal**
3. No select **Tipo**, escolha **WhatsApp Gupshup (oficial BSP)**
4. Preencha o form:

| Campo | Valor |
|-------|-------|
| **App Name** | Mesmo do dashboard Gupshup (case-sensitive) |
| **App ID** | UUID exibido em App Details |
| **API Key** | Chave gerada em Access API (encriptada server-side em AES-256-GCM) |
| **Phone Number** | E.164 com ou sem `+`, ex: `5511999999999` ou `+5511999999999` |
| **Partner Token** *(opcional)* | Se voce tiver acesso Partner API |
| **Nome do canal** *(opcional)* | Display name visivel na lista do CRM |

5. Clique em **Criar canal Gupshup**

> A `API Key` (e o Partner Token se fornecido) sao encriptadas pelo edge function `gupshup-channel-save` antes de persistir. O CRM nunca armazena plaintext.

Apos criar, o form expoe um botao **Testar conexao**:

- Preencha um numero de destino real (E.164, sem `+`)
- O sistema envia uma mensagem de texto via `gupshup-send` (rate-limit 60 req/min/org)
- Verifique no proprio WhatsApp se a mensagem chegou

## 7. Sincronizar templates

Templates aprovados pela Meta ficam disponiveis pra envios fora da janela 24h.

**Pela UI (recomendado):**

1. Abra uma conversa em canal Gupshup no Inbox
2. Clique no botao **Enviar template** (icone de modelo)
3. No picker, clique no botao **Refresh** (icone de seta circular)
4. Templates sao sincronizados via `gupshup-templates-sync` (rate-limit 10 req/min/org)
5. A lista mostra templates por **categoria** (MARKETING / UTILITY / AUTHENTICATION) e **idioma**

**Via curl (debug):**

```bash
curl -X POST https://YOUR_PROJECT_REF.supabase.co/functions/v1/gupshup-templates-sync \
  -H "Authorization: Bearer $JWT" \
  -H "Content-Type: application/json" \
  -d '{"channel_id":"<canal_uuid>"}'
```

Response inclui `synced`, `skipped`, `total_received`, e `status_breakdown` por status.

> O sync usa Partner API se `partner_token` esta configurado (mais completo), fallback automatico para App API (`apikey: <api_key>`) caso ausente.

## 8. Enviar a primeira mensagem

**Dentro da janela 24h Meta** (cliente mandou uma mensagem nas ultimas 24h):

- Use o input padrao do Inbox
- O sistema envia automaticamente via `gupshup-send` com `type:'text'`
- Mensagens com midia (image/video/audio/document/sticker), location, quick_reply e list_message tambem sao suportadas

**Fora da janela 24h:**

- Um banner aparece no chat: "Janela 24h expirou. Use template approved."
- Clique em **Enviar template** -> selecione um template `APPROVED` -> preencha os parametros `{{1}}, {{2}}, ...` -> enviar
- O CRM detecta automaticamente erro `OUT_OF_WINDOW_USE_TEMPLATE` retornado pelo `gupshup-send` e abre o picker

> O campo `last_inbound_message_at` em `conversations_crmecoup` (populado pelo trigger `trg_update_last_inbound` fase 31) determina a janela 24h. Mensagens inbound Gupshup tambem alimentam esse campo.

## Security Model

### Webhook URL access (Fase 53-01)

A URL completa do webhook Gupshup contem um `webhook_secret` (UUID v4) embarcado no path:

```
https://<project>.supabase.co/functions/v1/gupshup-webhook/<UUID v4>
```

Qualquer pessoa que obtenha essa URL pode forjar POSTs e injetar mensagens fake na sua org. Tratar como segredo (igual API key).

**Como obter:**
- Pela UI do canal (`GupshupChannelForm`) apos salvar — banner com URL tokenizada
- Via edge fn `gupshup-channel-webhook-url` (POST com JWT + `{ channel_id }`)

**Role gate:** Apenas `owner`, `admin`, `reseller_admin` e `super_admin` recebem `200`. Viewers recebem `403 INSUFFICIENT_ROLE`. A leitura direta de `config_json.webhook_secret` por viewers (gap latente N-P0-2 da fase 52) foi eliminada na fase 53.

**Rotacao:** No edit do canal, marcar checkbox "rotacionar token" antes de salvar. O webhook antigo para de aceitar requests imediatamente — atualizar o dashboard Gupshup com a nova URL antes de salvar evita perda de mensagens.

**Recuperar URL apos perda do banner pos-save:** Se o banner sumiu (refresh ou navegacao), chamar de novo a edge fn `gupshup-channel-webhook-url` via UI (botao "Mostrar URL" no edit do canal) ou direto via dev console:

```js
const { data } = await supabase.functions.invoke('gupshup-channel-webhook-url', {
  body: { channel_id: '<uuid do canal>' }
});
console.log(data.webhook_url);
```

### API key encryption

`api_key` e `partner_token` sao encriptados server-side com **AES-256-GCM** via `gupshup-channel-save` (`_shared/crypto.ts`). Plaintext nunca persiste no DB nem viaja no payload de save. Decryption ocorre apenas dentro de edge fns que enviam para Gupshup (`gupshup-send`, `gupshup-template-send`).

Indicador no DB: `config_json.is_api_key_encrypted = true` apos save bem-sucedido.

### Idempotency keys outbound (Fase 53-04)

`gupshup-send` v4 gera UUID v4 por requisicao e:
- Envia em header `X-Idempotency-Key` pra Gupshup (dedupe upstream)
- Persiste em `messages_crmecoup.metadata_json.idempotency_key` (audit + replay)

Mirror do pattern ja existente em `gupshup-template-send`. Em retentativas locais, gerar nova chave por nova tentativa (idempotency vale por chamada upstream).

### Advisory locks 64-bit (Fase 53-03)

`try_advisory_lock_message` usa `hashtextextended` (PostgreSQL `bigint`) em vez do antigo `hashtext` (`int4`). Reduz collision probability de ~1 em 4B para ~1 em 18 quintilhoes, eliminando o risco teorico de dois `provider_message_id` distintos hash-colidirem e bloquearem o lock errado em alto volume.

## 9. Troubleshooting

### Webhook retorna 401

A Fase 52 introduziu auth por token UUID no path do callback. Tres sub-cenarios de 401 podem aparecer no log do `gupshup-webhook`:

**`401 INVALID_WEBHOOK_TOKEN`** — token errado/incompleto na URL configurada no Gupshup

- **Causa 1:** Voce colou uma URL antiga (sem o `/<uuid>` no final).
- **Causa 2:** O canal foi deletado e recriado no CRM (token novo gerado).
- **Causa 3:** Voce rotacionou o secret (`rotate_secret:true`) e nao atualizou o Gupshup.
- **Fix:** Volte no CRM em `/app/channels`, edite o canal Gupshup, copie a URL completa do banner "Callback URL Gupshup" e cole no dashboard Gupshup.

**`401 TOKEN_REQUIRED`** — canal tem `webhook_secret` registrado mas voce esta postando sem token no path

- **Causa:** A URL configurada no Gupshup e a antiga (`/functions/v1/gupshup-webhook` sem `/<uuid>`). O canal foi migrado para o esquema com secret e nao aceita mais o caminho legacy.
- **Fix:** Use SEMPRE a URL com `/gupshup-webhook/<token>`. URLs sem token agora so funcionam para canais legados que ainda nao tem `webhook_secret` (deprecated).

**`401 MISSING_TOKEN_OR_APP`** — nem token no path nem `app` no body

- **Causa:** A request chegou no edge function totalmente vazia (sem body ou body sem campo `app`) e sem token no path.
- **Fix:** Verifique que voce esta configurando a URL **completa** + que os 6 eventos estao marcados no Settings -> Callback URL (ver secao 5). Ferramentas de teste tipo Postman precisam mandar `Content-Type: application/json` e body com pelo menos `app` + `type`.

> Logs do edge function ficam visiveis no Supabase Dashboard -> Edge Functions -> `gupshup-webhook` -> Logs. Cada 401 vem com prefixo `⚠️` no console.

### Outros erros comuns

| Sintoma | Causa provavel | Correcao |
|---------|----------------|----------|
| `401 Unauthorized` no envio | API Key errada ou expirada | Regenerar no dashboard Gupshup (Access API), atualizar config no CRM editando o canal |
| `400 TEMPLATE_NOT_APPROVED` | Template em PENDING / REJECTED / PAUSED | Aguardar aprovacao Meta ou criar um template novo. Status do template aparece na lista do picker |
| `400 INVALID_PHONE` | Numero destino fora do formato E.164 (10-15 digitos) | Normalizar para apenas digitos com codigo pais. CRM faz `replace(/\D/g,'')` automatico |
| Webhook nao chega | Callback URL errada ou eventos nao marcados | Reconfirmar URL exata e marcar todos os 6 eventos no dashboard Gupshup |
| `OUT_OF_WINDOW_USE_TEMPLATE` | Cliente nao mandou mensagem nas ultimas 24h | Enviar template approved. O picker abre automaticamente no CRM |
| Mensagens chegam mas sem auto-assign | Org sem `auto_assign_enabled` ou sem atendentes ativos em round-robin | Habilitar em Settings -> Permissions -> Auto-assignment |
| Templates nao sincronizam | API Key sem permissao Partner API | Configurar `partner_token` no canal (editar) ou aceitar fallback App API limitado |
| Mensagens outbound ficam `enqueued` para sempre | Webhook DLR nao chegando | Verificar callback URL e evento `message-event` marcado |
| Status `failed` em outbound | Numero destino bloqueou, opt-out, ou Meta rejeitou | Ver `error_json.reason` no detalhe da mensagem |

### Status DLR orfo: mensagem enviada mas status fica `sent` sem progredir

**Sintoma:** Voce enviou uma mensagem via `gupshup-send` / `gupshup-template-send`, recebeu 200 com `provider_message_id`, mas a row em `messages_crmecoup` fica eternamente com `status='sent'` (nao avanca pra `delivered` ou `read`).

**Causa provavel:** Race entre POST upstream response e webhook DLR primeiro. Gupshup envia DLR `enqueued` quase imediatamente — em ~1% dos casos, esse DLR chega ANTES da response do POST upstream popular `provider_message_id` na row local. O webhook nao encontra a row, loga warning e descarta o DLR `enqueued`.

**Recovery automatico:** DLRs subsequentes (`sent`, `delivered`, `read`) chegam segundos/minutos depois e encontram a row ja populada — status avanca normalmente.

**Quando preocupar-se:** Apenas se NENHUMA DLR posterior chegar (mensagem nunca avanca de `sent` apos 5min). Investigar:

- Logs `gupshup-webhook` no Supabase: procurar warnings `⚠️ DLR sem message match: gsId=<id>`
- Dashboard Gupshup: verificar se a mensagem aparece como enviada na propria API deles
- `metadata_json.idempotency_key` em `messages_crmecoup` pode ser usado pra correlacao manual com logs Gupshup (header `X-Idempotency-Key` enviado no POST)

**Limitacao conhecida (Fase 53-02):** Implementamos fallback via `metadata_json.idempotency_key` na Fase 52-05, mas validamos via code review na 53-02 que Gupshup **nao ecoa** este key no payload DLR. O fallback foi removido (era dead-code). Approach A (injetar `idempotency_key` em `template.params`) foi descartado por violar approval Meta do template. Nenhuma feature atual de provider permite recovery 100% deste race especifico — DLRs subsequentes sao o caminho de recovery.

## FAQ

**Por que escolher Gupshup ao inves de Meta direto (whatsapp_cloud)?**
Gupshup e BSP certificado Meta que oferece onboarding mais simples (embedded signup proprio), suporte dedicado em portugues, ferramentas adicionais (templates avancados, analytics) e SLA contratual. Para integracao direta com Meta (whatsapp_cloud), o caminho fica mais cru e exige o mesmo business verification.

**Posso migrar de `whatsapp_cloud` pra `whatsapp_gupshup`?**
Sim, mas o numero precisa ser **desvinculado** do Meta direto antes (processo manual no Business Manager Meta, ~24h). V2 do CRM considerara um fluxo automatizado de migracao. Hoje, a sugestao e criar o canal Gupshup novo apos a desvinculacao e arquivar o antigo.

**Limite de mensagens?**
Tier 1 Gupshup: cerca de 1.000 conversations iniciadas/dia. Tiers superiores ate ilimitado. Detalhes em https://www.gupshup.io/whatsapp-pricing/. O CRM aplica rate-limit interno de 60 req/min/org no envio para proteger a quota.

**E para receber mensagens?**
Sem limite no Gupshup. O webhook do CRM aceita qualquer volume; idempotency previne dupla insercao via `UNIQUE(channel_id, gsId, event_type)`.

**Posso ter multiplos canais Gupshup na mesma org?**
Sim. Cada canal e identificado pelo `config_json->>app_name` no resolve do webhook. Garanta `app_name` unico por org (Gupshup ja exige unico por conta).

**Auditoria de eventos webhook?**
Todos os eventos sao persistidos em `gupshup_webhook_events_crmecoup` com `processing_status` (success / failed) + `error_message` em caso de erro. RLS so permite SELECT para owners/admins da org.

## Referencias

- Fase 51 plans: `.plano/fases/51-provider-whatsapp-gupshup-bsp-hide-whatsapp-cloud/`
- Edge functions: `supabase/functions/gupshup-send`, `gupshup-webhook`, `gupshup-templates-sync`, `gupshup-channel-save`, `gupshup-template-send`
- Frontend: `src/components/channels/GupshupChannelForm.tsx`, `src/components/inbox/GupshupTemplatePicker.tsx`, `src/hooks/useGupshup.ts`, `src/hooks/useGupshupTemplates.ts`
- Schema: `supabase/migrations/20260526000000_whatsapp_gupshup_provider.sql`
- Doc Gupshup oficial: https://docs.gupshup.io/docs/whatsapp-overview
