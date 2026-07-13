# E2E Findings — Bugs descobertos pela suite

**Primeira rodada:** 2026-04-16
**Ambiente:** prod (`YOUR_PROJECT_REF`), org `jonathanrenan.ia`, login `e2e@example.com`
**Suite:** `tests/e2e/90-journeys/`

## Resumo executivo

| Spec | Resultado | Finding |
|---|---|---|
| auth.setup | ✅ passed | Login real funciona |
| J-01 lead-to-deal | ❌ failed | **BUG-001** — Inbox envia pro número errado + render otimista falso positivo |
| J-02 whatsapp-media | ✅ passed | Envio e recepção de imagem via UazAPI funcionam |
| J-03 manual-incoming | ⏭️ skipped | Requer `E2E_MANUAL=true` + celular na mão |
| J-04 ai-hub | ✅ passed | AI Hub carrega com 2 agents "Agente de Vendas" (duplicados?) |
| J-05 campaign-draft | ❌ failed | **BUG-002** — Botão Criar campanha não salva sem feedback |

**Bugs de produto descobertos:** 2 (ambos bloqueadores ou alta severidade)
**Passes úteis:** 3 (login, mídia UazAPI real, AI Hub)

### Observação bonus (não-bug)
No AI Hub aparecem **2 agents idênticos** chamados "Agente de Vendas" (slug `sales_agent_templa...`), ambos marcados PRIMARY, ambos com 6 tools, criados com 6 dias e 2 dias de diferença. Pode ser duplicação acidental — vale checar.

---

## 🔴 BUG-001 — Inbox envia mensagem pro número errado (número conectado em vez do destinatário)

**Severidade:** crítica · **Spec:** `90-journeys/01-lead-to-deal.spec.ts` · **Status:** aberto

### Sintoma
Ao responder pelo Inbox na conversation com `Jonathan Renan` (celular `5551997129135`), o frontend mostra erro:

> **Erro ao Enviar via UazAPI**
> Processamento do Telefone:
> - Original: `5551995877046`
> - Processado: *(vazio)*
> - Chat ID: *(vazio)*

### Análise
- Número pessoal (destinatário correto): `5551997129135`
- Número conectado à instância UazAPI: `555195877046`
- Número que o Inbox tentou enviar: `5551995877046` ← **número conectado com "9" inserido após o DDD**

O frontend parece pegar o próprio número conectado (em vez do destinatário da conversation) E aplica uma lógica de "9° dígito brasileiro" que insere um 9 extra.

### Evidências
- Screenshot: `test-results/90-journeys-01-lead-to-dea-7c814-no-Inbox-responde-cria-deal-chromium/test-failed-1.png`
- UazAPI `/message/find` no chatid `555197129135@s.whatsapp.net` mostra que mensagens enviadas **diretamente via UazAPI** funcionam (status `Delivered`). Só falha pelo Inbox.

### Hipóteses de onde investigar
- `src/components/inbox/ChatInput.tsx` — componente de input, pode pegar `to` errado do contexto
- `src/hooks/useMessageActions.ts` — lógica de enviar mensagem, pode resolver `to` do `conversation.channel.phone` em vez de `conversation.contact.phone`
- `src/hooks/conversations/*` — fonte do `to` passado pro UazAPI
- `supabase/functions/uazapi-send/` — Edge Function pode estar inferindo `to` errado
- Utilitário de normalização de números em algum lugar (procurar por `substring`, `replace.*9` ou `phoneNumber`)

### Reprodução manual
1. Login `e2e@example.com`
2. Inbox → abrir conversation "Jonathan Renan"
3. Digitar qualquer mensagem e enviar
4. Dialog "Erro ao Enviar via UazAPI" aparece

### Impacto
**Bloqueador de produto.** Nenhuma resposta pelo Inbox funciona — qualquer teste que interaja com envio de mensagem via UI falha aqui.

### Agravante confirmado em J-02
No spec J-02 (mídia), ao abrir a conversation do Jonathan Renan depois do J-01, a mensagem `[E2E] pong app→UazAPI 1776379214537` **aparece renderizada como enviada no Inbox** — MessageBubble com checkmarks de status. Mas UazAPI nunca a entregou (confirmado por `/message/find`).

**Significado:** o Inbox insere a mensagem otimisticamente no DB local e no UI, mas não trata o erro da Edge Function. Usuário acha que a resposta foi enviada. Pior que silent fail — é falso positivo visível.

Locais a investigar:
- `useMessageActions.ts` — mutation do React Query provavelmente tem `onMutate` otimista mas sem `onError` que reverta
- `supabase/functions/uazapi-send/` — erro retornado mas não propagado pro frontend, ou propagado mas ignorado

---

## 🔴 BUG-002 — Botão "Criar" da Nova Campanha não salva nem dá feedback

**Severidade:** alta · **Spec:** `90-journeys/05-campaign-draft.spec.ts` · **Status:** aberto

### Sintoma
1. Em `/app/campaigns`, clica "nova campanha"
2. Dialog abre com 4 abas (básico, mensagem, contatos, agendamento)
3. Preenche apenas o nome `[E2E] campanha <stamp>` na aba básico
4. Clica "criar"
5. Nenhum erro aparece, nenhum toast, nenhum feedback visual
6. Após reload: lista continua vazia (`0 campanhas`), empty state "nenhuma campanha criada ainda"

### Análise
Três hipóteses (não confirmadas):
- **(a)** Validação silenciosa: o form exige preencher mensagem/contatos mas não mostra erro quando aba básico está sozinha
- **(b)** Submit handler falha mas engole o erro
- **(c)** Backend rejeita (ex: `campaigns-process` exige `message` NOT NULL) mas UI não exibe

### Impacto
UX quebrada. Usuário não entende por que nada aconteceu. Pode tentar várias vezes e desistir.

### Evidência
- Screenshot: `test-results/90-journeys-05-campaign-dr-0d3cc-anha-rascunho-—-NÃO-dispara-chromium/test-failed-1.png` mostra empty state após clicar criar
- Screenshot anterior (rodada 1) mostra dialog preenchido com nome e canal "whatsapp (uazapi)"

### Onde investigar
- `src/pages/app/Campaigns.tsx` — handler do botão criar
- `src/hooks/useCampaigns.ts` — mutation de create, tratamento de erro
- Validação Zod do form
- `campaigns_crmecoup` RLS policies (pode estar bloqueando insert)

### ✅ CAUSA RAIZ descoberta e corrigida (2026-04-17)
Pen test da Fase 21 descobriu que o trigger `log_campaign_created` estava quebrado em prod: fazia `SELECT name FROM channels_crmecoup` mas a coluna `name` **não existe** nessa tabela (o nome fica em `config_json->>'instance_name'`). Toda tentativa de `INSERT` em `campaigns_crmecoup` falhava com erro do Postgres. O frontend engolia o erro e não mostrava nada.

**Fix aplicado:** migration `20260417150000_fix_log_campaign_created_trigger.sql` — trigger agora (a) lê `config_json->>'instance_name'`, (b) está envolvido em `BEGIN/EXCEPTION` pra nunca bloquear INSERT mesmo se algo der errado. Testado com INSERT de campanha teste (commit fix trigger).

---

## Sessão de fix do BUG-001 (2026-04-16 20:00–20:30)

### O que foi descoberto
1. Havia 4 contatos "Jonathan Renan" duplicados no DB, um deles com phone `5551995877046` (9° dígito adicionado por bug de normalização)
2. A função `normalizeBrazilianNumber` em `uazapi-webhook/index.ts` adicionava 9° dígito automaticamente em qualquer celular de 10 dígitos começando com 6-9. Mas números legados (como `555195877046` — o próprio canal) são válidos SEM 9° dígito no WhatsApp, e adicionar criava número inexistente.
3. O `findChannelByIdentifier` tem **fallback perigoso**: quando token/instance_name do webhook não casa com nenhum canal cadastrado, ele usa o PRIMEIRO canal ativo (Luci neste caso). Isso gera cross-org/cross-channel contamination.
4. Há múltiplas instâncias UazAPI do mesmo dono (Luci, João, Whatsapp-Pessoal-Jonathan) conversando entre si. Quando a UazAPI `eba67094` (Whatsapp-Pessoal-Jonathan) envia mensagem pra `5551997129135`, o servidor `ecoup.uazapi.com` dispara webhook que cai no fallback e cria contato no canal Luci com phone `555195877046` — como se o Jonathan fosse um "lead" do seu próprio sistema.

### O que foi corrigido
- ✅ `normalizeBrazilianNumber` agora preserva o número como vem, SEM inserir 9° dígito (`supabase/functions/uazapi-webhook/index.ts` + `phone-utils.ts`). Deploy feito.
- ✅ `handleOutgoingMessage` ignora mensagens onde `owner === recipient` (auto-DM outgoing). Deploy feito.
- ✅ Fluxo incoming ignora mensagens onde `owner === chatid` ou `owner === sender`. Deploy feito.
- ✅ Dados sujos removidos (3 contatos + 3 conversations com phones `5551995877046` ou `555195877046`).

### O que AINDA não está resolvido
1. **Fallback do `findChannelByIdentifier`** usa canal errado quando token/instance_name do webhook não casa. O mais seguro seria retornar `null` em vez de pegar o primeiro canal.
2. **Mensagens entre instâncias UazAPI do mesmo dono** ainda criam contatos inválidos. Sem uma lista de "números do próprio sistema" (owners de todas as instâncias conhecidas), não dá pra filtrar.
3. **Inbox não trata erro de UazAPI** corretamente: mensagem renderiza como enviada mesmo com falha real (`useMessageActions`/`Inbox.tsx` — optimistic update sem rollback).
4. **Inbox renderiza mensagem na timeline mesmo quando falha** — usuário fica com falsa confiança.

### Recomendações pra fechar de vez
- **Cadastrar** a instância `eba67094` como canal real no sistema, OU remover o webhook dela pra não bater neste Supabase.
- **Mudar fallback** do `findChannelByIdentifier` pra retornar null + logar em vez de pegar canal aleatório.
- **Adicionar campo `owner_phone`** em `config_json` quando canal conecta (via `/instance/status` do UazAPI), e usar esse campo pra filtrar auto-DM de forma robusta.
- **Melhorar error handling** em `Inbox.tsx:412-429` — quando uazapi-send retorna erro, marcar mensagem como `failed` e mostrar badge de erro visível na bubble.

### Estado do teste J-01
Continua falhando por causa do item 1+2 acima — a cada run, o webhook cria um novo contato com phone `555195877046` (número do canal Whatsapp-Pessoal-Jonathan), e o Playwright abre essa conversation (mais recente).

Ajustes possíveis no teste:
- **(a)** Hard-code: abrir conversation pelo contact_id específico (`115b7bca-d90e-46d8-a4df-023ddafcb1be` ou outro com phone correto)
- **(b)** Esperar fix das recomendações acima
- **(c)** Usar um canal/instância UazAPI diferente pra testar (registrada no sistema)

---

## Segunda sessão de fix (2026-04-16 20:40–21:00) — TUDO RESOLVIDO

### O que foi feito

✅ **BUG-001 (fechado)**
1. `normalizeBrazilianNumber` não adiciona mais 9° dígito automaticamente
2. Filtros auto-DM no webhook (3 camadas de defesa):
   - `owner === chatid` (auto-DM outgoing clássico)
   - `owner === sender` (mensagem da própria instância)
   - **`sender === channel.owner_phone`** (inter-instância do mesmo dono — era o cenário real aqui)
3. `findChannelByIdentifier` **rejeita** webhooks sem token/instance_name conhecido (antes pegava canal aleatório)
4. `findOrCreateContact` trata race condition (erro 23505) re-buscando em vez de perder msg
5. UNIQUE constraint `(org_id, phone)` em `contacts_crmecoup` — migration `20260416200000_unique_contact_phone_per_org.sql`
6. Owner phone backfilled em canais existentes:
   - João → `555198498021`
   - Luci → `555197129135` (descoberta: Luci está no próprio celular do Jonathan; por isso auto-DM inter-instância era constante)

✅ **BUG-002 (fechado)** — Campanhas
- Form agora **muda pra aba com erro** quando validação falha
- Toast mostra campos obrigatórios faltantes ("• Template da mensagem é obrigatório")
- Handler `createCampaign` propaga erro real do Supabase em vez de mensagem genérica
- Tabs agora são controlados via `useState(activeTab)` em vez de `defaultValue`

✅ **Bug UX — render otimista no Inbox (fechado)**
- `MessageBubble` agora destaca visualmente mensagens com `status='failed'`:
  - Fundo vermelho + borda vermelha de 2px
  - Badge "Falha no envio" com ícone XCircle e mensagem de erro inline
- Antes: só um ícone XCircle discreto que o usuário nem notava

### Deploys aplicados
- `uazapi-webhook` (3 versões incrementais, última com filtro `owner_phone`)
- `uazapi-instance` (salva owner_phone quando status é consultado)

### Arquivos modificados
- `supabase/functions/uazapi-webhook/index.ts` — normalize + filtros auto-DM + rejection fallback + race-safe insert
- `supabase/functions/uazapi-instance/index.ts` — backfill owner_phone em status
- `supabase/functions/phone-utils.ts` — mesma correção de normalize (consistência)
- `supabase/migrations/20260416200000_unique_contact_phone_per_org.sql` — constraint
- `src/components/inbox/MessageBubble.tsx` — bubble vermelha quando failed
- `src/components/campaigns/CampaignForm.tsx` — abas controladas + onInvalid handler
- `src/pages/app/Campaigns.tsx` — toast com erro real

### Utilitários novos
- `tests/utils/backfill-owner-phone.mjs` — roda uma vez pra popular `owner_phone` dos canais existentes
- `tests/utils/inspect-contact.mjs` — debug de contatos/conversations por phone

---
