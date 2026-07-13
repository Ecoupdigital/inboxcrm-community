> **Community edition:** flags de pedidos B2B / Omie / RFM de cliente foram removidas do frontend. O schema pode ainda conter migrations históricas inofensivas; não ligue módulos que não existem na UI.

# Perfil de feature flags — instância standalone

Toda organização nasce com `organizations_crmecoup.feature_flags = '{}'::jsonb`
(migration `20260613160000_org_feature_flags.sql`). O `bootstrap-org.sql`
(91-04) reforça isso explicitamente (`'{}'::jsonb` na criação da org).
`{}` = **todas as flags OFF** por default (leitura via `org_feature_enabled(org_id, key)`
no backend e `useFeatureFlag(key)` no frontend — ambos com fallback `false`
para chave ausente/null/org não carregada). Esse é exatamente o perfil
recomendado para uma instância standalone nova: nenhuma flag arriscada ou
experimental fica ligada por acidente.

## Inventário de flags reais (grep no código, 2026-07-10, Fase 104-06b)

Levantado via:
```bash
grep -rhoP "org_feature_enabled\([^,]+,\s*'[^']+'" supabase/ src/ | grep -oP "'[a-z_]+'" | sort -u
grep -rhoP "useFeatureFlag\(['\"][a-z_]+" src/ | sort -u
```

Catalogadas em `src/lib/featureFlags.ts` (fonte usada pela tela Settings > Recursos):

| Flag | O que liga | Risco se ON | Recomendação standalone |
|---|---|---|---|
| `campaigns_unified_engine` | Motor unificado de campanhas (fila persistente, rate limit, pause/resume) em vez do motor legado de Campanhas/Impulsos separado | Baixo/médio — muda o caminho de envio de campanhas em massa; testar antes de ligar em produção com volume real | **OFF** (default). Ligar só depois de validar com uma campanha pequena. |
| `inapp_notifications` | Sino de notificações in-app, contador no título da aba, som | Baixo — puramente aditivo de UI | **OFF** (default), ligar sem risco quando quiser a feature. |
| `interactive_messages` | Botões de resposta rápida no nó **Enviar Mensagem** (`send_message`) das automações (Fase 104-02/104-02b): até 3 botões, pausa opcional aguardando clique, degrada pra lista numerada em canais sem suporte nativo (ex: Instagram). E no nó **Enviar Template** (`send_template`, Fase 107): botões QUICK_REPLY do template aprovado viram saídas no canvas, com espera opcional de clique (pausa slot único) e payload/postback carregando o id do botão; canais oficiais Cloud e Gupshup (Gupshup exige template sincronizado com estrutura de botões) | Médio — abre novo caminho de envio/pausa no `automation-executor` (mesmo redeploy pendente do `conversation_node`); depende de suporte do canal (nem toda instância UazAPI/Cloud API aceita todos os formatos); `send_template` também exige redeploy de `whatsapp-cloud-webhook`/`gupshup-webhook` pendente | **OFF** (default) até confirmar suporte do canal contratado e aplicar o redeploy coalescido (`automation-executor` + `whatsapp-cloud-webhook` + `gupshup-webhook`). |
| `inbox_fanout_shared_instance` | Quando uma instância UazAPI é compartilhada por 2+ orgs, clona cada mensagem recebida para todas as orgs com a flag ligada (em vez de só a primeira org casada receber) | Alto se a instância standalone algum dia compartilhar número de WhatsApp com outra org (não é o caso comum de uma instância dedicada) | **OFF** (default). Instância standalone normalmente tem 1 org = 1 número, então a flag é irrelevante; deixar OFF. |
| `contacts_unified_tags` | Contatos (form/filtro/tabela/detalhe/export) passam a ler/gravar tags pelo sistema relacional (`contact_tags`) em vez de `attributes_json` | Baixo — muda o caminho de leitura/escrita de tags, mas ambos os formatos convivem | **OFF** (default) numa instância nova sem dados legados em `attributes_json`; pode ligar cedo sem risco de migração. |
| `inbox_paged_only` | Remove o full-load de todas as conversas no Inbox; lista/contadores/navegação passam a vir 100% paginados do servidor | Baixo — só afeta performance, comportamento funcional idêntico | **OFF** (default) para instância nova (poucas conversas); ligar quando o volume crescer (recomendado pelo próprio código para orgs com milhares de conversas). |
| `conversation_node` | Nó composto `conversation` no editor de automações (sequência de mensagens, botões de resposta, entrada do usuário com timeout, áudio e arquivo num único bloco) | Médio — abre novo caminho de envio/pausa no `automation-executor`; exige redeploy do `automation-executor` + dos 4 webhooks para ficar ativo | **OFF** (default) até validar no SaaS. Fase 104. |
| `orders_module` | Módulo de pedidos B2B: pedidos gerados a partir do deal (snapshot imutável), lista de pedidos com status de sincronização, campo CNPJ no cadastro de contato | Alto se ligado fora do contexto certo: módulo é **B2B/Pincbar-only** (contrato CRM B2B), nunca ligar no SaaS EcoUp (política do `CLAUDE.md`, seção "Dois alvos de deploy") | **OFF** nesta instância standalone, a menos que ela SEJA a instância B2B (ex: Pincbar). Fase 92. |
| `omie_integration` | Sincroniza pedidos com o ERP Omie (`IncluirPedido`), importa catálogo/clientes/histórico, credenciais em Settings > Integrações. Requer `orders_module` ligada | Alto se ligado fora do contexto certo: mesma nota **B2B/Pincbar-only** de `orders_module`, nunca ligar no SaaS | **OFF** nesta instância standalone, salvo instância B2B com credencial Omie própria. Fase 92. |

Encontradas em uso via `useFeatureFlag()` mas **fora do catálogo central**
(`FEATURE_FLAGS` em `src/lib/featureFlags.ts` não as lista — não aparecem em
Settings > Recursos, só ligáveis via UPDATE direto em SQL; dívida técnica
pré-existente, fora do escopo desta fase):

| Flag | O que liga | Risco se ON | Recomendação standalone |
|---|---|---|---|
| `ai_usage_dashboard` | Painel de uso/consumo de IA em AISettings | Baixo — só exibição de métricas | **OFF** (default); sem downside em ligar, mas não crítico para o dia 1. |
| `automation_draft_publish` | Fluxo de rascunho/publicação de automações (editar sem afetar a versão em produção até publicar) | Baixo — aditivo; sem a flag, edição é direta na versão live | **OFF** (default) inicialmente; considerar ligar assim que houver mais de uma automação em produção editada com frequência. |
| `automation_frequency_cap` | Limite de frequência de disparo por automação (`automation-executor`) | Médio — se mal configurado pode bloquear execuções esperadas | **OFF** (default) até configurar limites deliberadamente. |

Todas as 9 chaves acima já nascem OFF com `feature_flags = '{}'`; a tabela
serve para decidir **quando e por quê** ligar cada uma, não para nenhuma
ação obrigatória do bootstrap.

## O que NÃO é flag

Estes recursos são multi-tenant/SaaS da EcoUp e são gated por **linhas em
tabelas**, não por `feature_flags`. O bootstrap standalone (91-04) não cria
nenhuma dessas linhas de propósito — a ausência delas já é o comportamento
correto para uma instância dedicada:

- **Admin suite (super admin)**: gated por `super_admins_crmecoup`. Sem
  linha para o usuário admin da instância, as rotas `src/pages/admin/*` e
  os Edge Functions `admin-*` continuam inacessíveis/inertes. Isso é
  esperado: instância standalone não precisa do painel de super admin da
  EcoUp.
- **Reseller / white-label**: gated por `resellers_crmecoup` (uma org só
  vira "filha" de um reseller via `organizations_crmecoup.parent_org_id`
  apontando para uma org `org_type='reseller'`). Sem linha em
  `resellers_crmecoup`, toda a hierarquia reseller/impersonação/RLS de
  hierarquia fica inerte.
- **Billing Asaas (master + subconta white-label)**: depende de
  `ASAAS_*` secrets (ausentes no `supabase/secrets.example` de uma
  instância standalone, ver seção SaaS-only) **e** de existir um reseller
  com subconta Asaas. Sem os dois, `asaas-webhook`/`asaas-subaccount-*`
  simplesmente não têm o que processar — inerte, não quebra nada.

## Como ligar uma flag

Duas formas, ambas equivalentes (a segunda é a primeira encapsulada em UI):

1. **SQL direto** (útil para as 3 flags fora do catálogo, que não aparecem
   na UI):
   ```sql
   UPDATE public.organizations_crmecoup
   SET feature_flags = feature_flags || '{"nome_da_flag": true}'::jsonb
   WHERE id = '<org_id>';
   ```
2. **Settings > Recursos** (owner/admin, para as 9 flags do catálogo em
   `src/lib/featureFlags.ts`, componente `FeatureFlagsSettings`, que itera
   `FEATURE_FLAG_KEYS` sem filtrar nenhuma): cada flag tem um switch com
   label/descrição; toggling faz o mesmo `UPDATE` acima via
   `supabase.from('organizations_crmecoup').update(...)`. Nota: `orders_module`/
   `omie_integration` aparecem no switch mesmo sendo B2B/Pincbar-only (a UI
   não impõe a política do `CLAUDE.md`, é convenção operacional).
