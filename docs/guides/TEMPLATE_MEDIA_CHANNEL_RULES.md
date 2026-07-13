# Templates com mídia: regras por canal (ECO-124)

> **Status: Fase 1 implementada** (envio de template com mídia em SESSÃO, dentro da janela 24h).
> Decisões finais do dono (revisão adversarial sobre o estudo inicial):
>
> 1. **Bucket:** NÃO usar URL pública pro provedor. A mídia mora em `media-files` sob
>    `templates/{org_id}/...`; o ENVIO gera **signed URL (TTL 1h)** na hora. Forward-safe
>    para o flip privado da Fase 83. (Bucket ainda é público hoje, mas o caminho não depende disso.)
> 2. **Instagram aceita PDF/documento** via attachment `type=file` (até 25MB) + áudio (25MB).
>    Validamos **tamanho, não tipo**. (Correção factual: o estudo inicial sugeria bloquear — errado.)
> 3. **Fora da janela 24h:** template com mídia NÃO é HSM. Anexar arquivo ao nosso
>    `message_templates_crmecoup` só funciona DENTRO da janela. Fora dela continua exigindo
>    os HSM existentes (`whatsapp_cloud_templates` / `gupshup-template-send`) — Fase 2.
>
> Módulo de capacidade: `src/lib/channel-media-capabilities.ts` (fonte única de limites/whitelist).

## 1. O que já existe (não reimplementar)

O envio de mídia ponta-a-ponta **já funciona** pelo composer do inbox. Quem orquestra
é `src/pages/app/Inbox.tsx` → `handleSendMessage(body, file, options)`:

1. Valida o arquivo: `validateFileUpload(file, INBOX_FILE_OPTIONS)` (`src/lib/file-validation.ts`, teto 100MB)
   e, para canal oficial (Cloud/Gupshup), `validateCloudMediaFile(file)` (`src/lib/whatsapp-cloud-validation.ts`).
2. Sobe o arquivo no bucket Storage `media-files` e pega a URL via `getPublicUrl`.
3. Insere a mensagem em `messages_crmecoup` e roteia por canal (ver tabela abaixo).

**Bucket `media-files` é PÚBLICO** (`20250916190000_setup_media_storage.sql`: `public=true`
+ policy "Public can view media files"; teto subiu para 100MB em
`20260617000000_raise_media_bucket_limit.sql`). Os provedores (Meta/UazAPI/Gupshup)
buscam a URL pública diretamente. **Não há signed URL nesse fluxo** — a premissa de
"bucket privado / signed URL (Fase 83)" da descrição do issue não bate com o estado
atual. Templates podem reusar `getPublicUrl` sem complexidade de assinatura.

Templates hoje (`message_templates_crmecoup`, migration `20250127000002`) só têm
`content` (texto) + `variables` (jsonb). O `TemplatePicker` apenas **insere texto
interpolado no composer, nunca envia** (regra de ouro, Fase 75-04). Variáveis `{{nome}}`
resolvem via `interpolateTemplate` / `buildContactContext`.

## 2. Identidade de canal no código

| Canal | Como é detectado em `handleSendMessage` | Edge function |
|-------|------------------------------------------|---------------|
| WhatsApp Cloud (Meta) | `channel.type === 'whatsapp_cloud'` | `whatsapp-cloud-send` |
| WhatsApp Gupshup (BSP) | `channel.type === 'whatsapp_gupshup'` | `gupshup-send` / `gupshup-template-send` |
| WhatsApp UazAPI | `channel.provider === 'UazAPI'` | `uazapi-send` |
| Instagram DM | `channel.provider === 'Meta Business'` + `contact.instagram_id` | `instagram-send` |

## 3. Matriz de mídia por canal (fonte: leitura das edge functions)

Tipos: **I**=imagem, **V**=vídeo, **A**=áudio, **D**=documento, **S**=sticker.

| Canal | Tipos aceitos | Limites de tamanho | Whitelist MIME | Janela 24h | Caption |
|-------|---------------|--------------------|----------------|------------|---------|
| **WhatsApp Cloud** | I,V,A,D,S | I 5MB · V 16MB · A 16MB · D 100MB · S 500KB | I `jpeg,png` · V `mp4,3gpp` · A `aac,mp4,mpeg,amr,ogg` · D `pdf,office,txt` · S `webp` | **SIM**: fora da janela só template HSM aprovado com header de mídia; dentro, mídia livre. Backend retorna `OUT_OF_WINDOW_USE_TEMPLATE` (400). | I/V/D sim; A/S não |
| **WhatsApp Gupshup** | I,V,A,D,S (+location/list em session) | mesmos limites Meta (validados via `precheckMediaUrl` HEAD) | mesma whitelist Meta (+`audio/opus`) | **SIM**: `gupshup-send` = session (dentro 24h). Fora → erro `OUT_OF_WINDOW_USE_TEMPLATE` → abre picker. HSM via `gupshup-template-send` (só **I,V,D,location** — sem áudio/sticker). | caption clampado a 1024 chars |
| **WhatsApp UazAPI** | I,V,A,D,S | **sem validação no código** (downstream; doc ~100MB) | sem validação | sem enforcement no código | via campo `text` |
| **Instagram DM** | I,V,A,D (file/document) — limites IG: img 8MB, vídeo/áudio/file 25MB | validado por TAMANHO (não tipo) no módulo de capacidade | — | janela é autoridade do backend | enviada como mensagem separada (Meta rejeita attachment+text juntos) |

### Limites efetivos por canal (módulo de capacidade)

- **whatsapp_cloud / whatsapp_gupshup:** limites Meta (img 5MB, vídeo/áudio 16MB, doc 100MB) +
  whitelist de MIME Meta. Gupshup adiciona `audio/opus` (drift consolidado na fonte única).
  Caption só em image/video/document (áudio no WhatsApp não tem legenda).
- **uazapi:** permissivo, sem whitelist de MIME, teto 100MB por tipo. Caption em image/video/document.
- **ig:** valida só tamanho (img 8MB, resto 25MB), aceita os 4 tipos incl. PDF. Caption sempre
  vira mensagem separada (instagram-send já faz isso), então todos os tipos "aceitam" legenda.

### Janela 24h

Autoridade é o **backend** (`whatsapp-cloud-send` / `gupshup-send` retornam
`OUT_OF_WINDOW_USE_TEMPLATE`). No front NÃO duplicamos esse gate (o `last_inbound_message_at`
pode estar stale). Fora da janela, mídia de template não envia em sessão — Fase 2 (HSM).

## 4. Gap real do ECO-124

1. Template não persiste mídia.
2. Ao usar um template com mídia, o `TemplatePicker` só insere texto — não alimenta o
   pipeline de mídia.
3. Não há checagem de capacidade do canal da conversa antes de enviar (tipo/tamanho/MIME/janela)
   com aviso amigável.

## 5. Plano de implementação (proposto)

### 5.1 Banco
Nova migration adicionando colunas nullable em `message_templates_crmecoup`:
`media_url TEXT`, `media_type TEXT` (image|video|audio|document), `media_mime TEXT`,
`media_filename TEXT`, `media_size BIGINT`. Sem mídia = comportamento atual intacto.

### 5.2 Criador de template (`src/pages/app/MessageTemplates.tsx`)
- Controle de anexo único (imagem/vídeo/PDF/doc). Validar com `INBOX_FILE_OPTIONS`.
- Upload para `media-files` em path org-scopado `templates/{org_id}/...`, salvar URL pública + metadados.
- Mostrar preview + permitir remover/trocar. Caption continua sendo o `content` (com `{{var}}`).

### 5.3 Módulo compartilhado de capacidade (`src/lib/channel-media-capabilities.ts`)
- Consolidar os limites/whitelist Meta hoje duplicados em `whatsapp-cloud-validation.ts`
  e dentro de `gupshup-send`.
- `getChannelMediaCapability(channel)` → tipos permitidos + limites + whitelist + se exige janela.
- `validateTemplateMediaForChannel({type, mime, size}, channel, conversation)` →
  `{ ok, reason }`, cobrindo tipo não suportado, tamanho, MIME e janela 24h (via
  `last_inbound_message_at`).

### 5.4 Consumo no envio (`TemplatePicker` + `Inbox.handleSendMessage`)
- Picker passa a expor a mídia do template. Antes de enviar, roda
  `validateTemplateMediaForChannel`; se falhar → **toast de aviso e não dispara**
  (sem deixar falhar feio, requisito).
- A mídia do template **já tem URL pública** — estender `handleSendMessage` para aceitar
  um descritor de mídia pré-subida `{url, type, mime, filename, size}` que **pula o
  upload** e vai direto à rota do provedor (reaproveita todo o roteamento por canal
  existente). Caption = `content` interpolado. Evita re-download/re-upload.

### 5.5 Prova (antes de concluir)
- Smoke por canal: template com imagem → Cloud (dentro/fora da janela), Gupshup, UazAPI, IG.
- Caso negativo: PDF em template enviado para IG → aviso, sem disparo.
- `{{nome}}` na caption resolve no envio real.

## 6. Faseamento sugerido (sub-issues)
1. **DB + criador** (colunas + upload no template).
2. **Capacidade + consumo** (módulo compartilhado + checagem + envio reusando pipeline).
3. **HSM/janela** (Gupshup template-send com header de mídia fora da janela) — pode ser fase 2 se houver tempo.
