# Inventário de pg_cron jobs + config runtime das automações

Gerado em 2026-07-04 (Fase 91 Plano 03), cruzando 3 fontes:

1. **Migrations** (`supabase/migrations/*.sql`, grep multi-line de `cron.schedule(`/`cron.unschedule(`), fonte autoritativa do repo.
2. **Prod vivo** (read-only via pooler, `SELECT jobname, schedule, active FROM cron.job`).
3. **Config runtime real**, para cada job que dispara HTTP, foi lido o corpo da function/migration para achar QUAL mecanismo de credencial ele usa de verdade (não assumido: **lido no código**).

## Achado crítico: a premissa original do CONTEXT.md estava incompleta

O CONTEXT.md (e o BRIEFING) descreviam o mecanismo de config como "GUCs `app.settings.supabase_url` / `app.settings.supabase_anon_key` / `app.settings.service_role_key`, lidos via `current_setting()`". Isso é **parcialmente verdade e parcialmente obsoleto**. A investigação (grep de `current_setting('app` em todas as migrations + leitura dos bodies das functions + comparação com `pg_db_role_setting` do prod) encontrou **4 mecanismos de credencial diferentes coexistindo**, e o `app.settings.*` citado no CONTEXT é hoje o **menos usado dos quatro** (código morto/inalcançável):

| Mecanismo | Quem usa (hoje, alcançável) | Status no prod |
|---|---|---|
| **A. Tabela `app_config_internal`** (`key='supabase_url'`, `key='service_role_key'`, RLS on + zero policies = inacessível via API, só SECURITY DEFINER) | `call_automation_executor_simple()` (disparado por **TODO** trigger de automação: new_message/new_contact/deal_created/deal_stage_change/tag_added/webhook/manual, via `trigger_automation → execute_automation_immediately`), `dispatch_org_webhooks_http()` (webhooks de saída), `resume_paused_executions()`, `retry_stuck_executions()`, `dispatch_due_scheduled_campaigns()` (híbrido, ver C) | **Populada e funcionando** (`SELECT key, LENGTH(value) FROM app_config_internal` confirma as 2 linhas presentes). É o mecanismo **mais crítico**: sem ele, TODA automação disparada por evento (a imensa maioria do produto) morre em silêncio (`RAISE WARNING` + `RETURN NULL`, sem erro visível pro usuário). |
| **B. Supabase Vault** (`vault.decrypted_secrets`, `name='cron_secret'` e `name='project_url'`) | 5 jobs usam só `cron_secret` (header `x-cron-secret`) + URL literal do prod hardcoded na migration: `chat-cleanup-daily`, `export-org-data-worker-tick`, `campaigns-process-tick`, `boosts-process-tick`, `retry-media-download`. 3 jobs usam `cron_secret` **e** `project_url` do vault (`wacl-templates-sync-cron`, `wacl-retry-failed-events`, `wacl-refresh-tokens`). | `SELECT name FROM vault.decrypted_secrets` no prod retorna **só `cron_secret`**, `project_url` **não existe no vault**. Consequência: os 3 jobs `wacl-*` estão **ativos mas quebrados** no prod hoje (`RAISE WARNING '... missing project_url or cron_secret in vault'` a cada execução, zero efeito). Achado colateral desta fase, fora do escopo corrigir em prod (zero writes), mas crítico para o baseline de uma instância nova: os 3 jobs precisam do secret `project_url` no Vault, não só `cron_secret`. |
| **C. GUC de database `app.supabase_url` / `app.service_role_key`** (sem `.settings.`, convenção diferente de A) | `trigger_scheduled_messages()` (cron `process-scheduled-messages`, ativo 1x/min) | `current_setting('app.supabase_url', true)` no prod retorna **NULL** hoje, confirmado via query direta. O job está ativo e roda a cada minuto, mas `RAISE WARNING` e não faz nada. É inofensivo hoje porque a feature de "mensagens agendadas" tem flag `scheduled_send` OFF por padrão em toda org (comentário na própria migration). Achado colateral: dormant bug pré-existente em prod, não corrigido aqui (fora de escopo, zero writes). |
| **D. GUC `app.settings.supabase_url` / `app.settings.supabase_anon_key` / `app.settings.service_role_key`** (com `.settings.`, é o que o CONTEXT.md citava) | Só `call_automation_executor()` (SEM `_simple`, função órfã, `trigger_automation` atual não a chama mais desde que `20250118000004`/`20260612200001` substituíram o caminho), `automation_direct_execution` (idem, substituído), e `process_automation_queue_via_http` (usado por um job `process-automation-queue` que está **COMENTADO** na migration `20250122000004`, nunca foi de fato agendado). | **Código morto/inalcançável hoje**, nenhum trigger ativo chama essas functions. Não é necessário configurar para uma instância nova funcionar, mas as functions continuam existindo no schema (podem ser invocadas manualmente por quem tiver a service_role key). |

**Conclusão prática:** o artefato `05-gucs.sql.template` desta fase cobre os mecanismos **A** (tabela, crítico) e **C** (GUC legado, usado por 1 feature dormant) + os secrets de Vault do mecanismo **B**. O mecanismo **D** é documentado como legado/morto, sem necessidade de configuração.

Prova de que isso não é teórico: a migration `20260613150001_fix_retry_media_cron.sql` documenta no próprio cabeçalho um bug real de produção causado exatamente por esse tipo de config incorreta: `retry-media-download` usava `current_setting('supabase.service_role_key')` (nome errado de parâmetro) e ficou **288 execuções/dia, 0 sucesso**, silenciosamente, até ser corrigido.

## Tabela: jobs estáticos (migrations vs prod)

Todos os 31 jobs abaixo existem em migration **e** estão ativos no prod hoje (`active=t`). Coluna `usa_guc` indica o mecanismo de credencial (A/B/C/D da tabela acima, ou "não" se é SQL puro sem chamada HTTP externa).

| jobname | schedule | depende de | usa_guc | veredito |
|---|---|---|---|---|
| chat-cleanup-daily | `0 3 * * *` | edge fn `chat-cleanup` | B (vault cron_secret) + URL literal-prod | migration, reescrever URL no 04 |
| audit_log_daily_maintenance | `0 3 * * *` | SQL `create_audit_partition()` | não | migration |
| rate_limit_counters_cleanup | `10 3 * * *` | SQL `DELETE rate_limit_counters_crmecoup` | não | migration |
| export-org-data-worker-tick | `* * * * *` | edge fn `export-org-data-worker` | B (vault cron_secret) + URL literal-prod | migration, reescrever URL no 04 |
| v_org_usage_refresh | `0 * * * *` | SQL `REFRESH MATVIEW v_org_usage_crmecoup` | não | migration |
| storage_bytes_recalc_daily | `20 3 * * *` | SQL `recalculate_storage_bytes()` | não | migration |
| recalc-reseller-subs-primary | `0 4 * * *` | SQL `recalculate_reseller_subscriptions(4)` | não | migration |
| recalc-reseller-subs-safety | `0 23 * * *` | SQL `recalculate_reseller_subscriptions(1)` | não | migration |
| suspend-overdue-resellers | `0 5 * * *` | SQL `suspend_overdue_resellers()` | não | migration |
| graceful-cancel-resellers | `30 5 * * *` | SQL `process_graceful_cancellations()` | não | migration |
| cleanup-impersonation-log | `0 4 * * *` | SQL `cleanup_impersonation_log()` | não | migration |
| cleanup-expired-memberships | `*/5 * * * *` | SQL `cleanup_expired_memberships()` | não | migration |
| admin-audit-log-retention | `30 3 * * *` | SQL `admin_audit_log_retention()` | não | migration |
| v-admin-reseller-mrr-monthly-refresh | `30 4 * * *` | SQL `REFRESH MATVIEW v_admin_reseller_mrr_monthly` | não | migration |
| resume-paused-executions | `* * * * *` | SQL `resume_paused_executions()` → **chama `call_automation_executor_simple`** | A (tabela, indireto) | migration, crítico |
| retry-stuck-executions | `* * * * *` | SQL `retry_stuck_executions()` → **chama `call_automation_executor_simple`** | A (tabela, indireto) | migration, crítico |
| reassign-stale-conversations | `*/5 * * * *` | SQL `reassign_stale_conversations()` | não | migration |
| purge-assignment-log | `0 4 * * *` | SQL `purge_assignment_log_old()` | não | migration |
| refresh-attendance-metrics | `0 * * * *` | SQL `REFRESH MATVIEW v_attendance_metrics` | não | migration |
| wacl-templates-sync-cron | `0 */6 * * *` | edge fn `whatsapp-cloud-templates-sync` via `invoke_wacl_templates_sync_cron()` | B (vault cron_secret **e** project_url) | migration, **ativo mas quebrado no prod** (`project_url` ausente do vault) |
| wacl-retry-failed-events | `*/5 * * * *` | edge fn `retry-failed-webhook-events` via `invoke_wacl_retry_failed_events()` | B (idem) | migration, **ativo mas quebrado no prod** (idem) |
| wacl-refresh-tokens | `0 3 * * *` | edge fn `whatsapp-cloud-refresh-tokens` via `invoke_wacl_refresh_tokens()` | B (idem) | migration, **ativo mas quebrado no prod** (idem) |
| unsnooze-conversations | `*/5 * * * *` | SQL `unsnooze_due_conversations()` | não | migration |
| purge-ai-tools-change-log | `0 3 1 * *` | SQL `purge_ai_tools_change_log_cron()` | não | migration |
| gupshup-events-cleanup | `0 3 1 * *` | SQL `cleanup_gupshup_webhook_events()` (redefinida 2x: 20260602000000 → 20260615360000, mesmo nome de job) | não | migration |
| campaigns-process-tick | `* * * * *` | edge fn `campaigns-process` | B (vault cron_secret) + URL literal-prod | migration, reescrever URL no 04 |
| campaigns-scheduler-tick | `* * * * *` | SQL `dispatch_due_scheduled_campaigns()` → híbrido A+B | A (tabela, supabase_url) + B (vault cron_secret) | migration |
| boosts-process-tick | `* * * * *` | edge fn `boosts-process` | B (vault cron_secret) + URL literal-prod | migration, reescrever URL no 04 |
| retry-media-download | `*/5 * * * *` | edge fn `retry-media-download` | B (vault cron_secret) + URL literal-prod | migration, reescrever URL no 04 (histórico: já foi quebrado em prod por GUC errado, ver `20260613150001`) |
| cleanup-webhook-events | `0 4 * * *` | SQL `cleanup_webhook_events()` | não | migration |
| process-scheduled-messages | `* * * * *` | SQL `trigger_scheduled_messages()` | C (GUC `app.supabase_url`/`app.service_role_key`) | migration, **ativo mas quebrado no prod** (GUC ausente; inofensivo hoje pois flag `scheduled_send` é OFF por padrão) |
| omie-sync-reconcile | `*/5 * * * *` | edge fn `omie-sync` (mode reconcile) via `invoke_omie_sync_reconcile()` | A (tabela `app_config_internal.supabase_url`) + B (vault `cron_secret`) | migration `20260706110000` (Fase 92), **early exit barato**: se nenhuma org tem `omie_integrations_crmecoup.is_active = true`, a função retorna sem fazer nenhum `net.http_post` |

## Job morto (em migration, corretamente removido do prod)

| jobname | migration que criou | migration que removeu | veredito |
|---|---|---|---|
| process-scheduled-automations | `20250118000005_automation_scheduled_cron.sql` | `20260425000000_dynamic_pg_cron_for_scheduled_automations.sql` (unschedule + `DROP FUNCTION process_scheduled_automations() CASCADE`) | Substituído pelo padrão de cron dinâmico por automação (ver seção seguinte). Não existe no prod hoje, correto, não precisa entrar no 04. |

Também não conta: `process-automation-queue` (`20250122000004_automation_queue_cron.sql`), o `cron.schedule(...)` está **comentado** na migration (nunca foi de fato agendado em lugar nenhum).

## Jobs dinâmicos (nascem sozinhos, não entram no 04)

Automações com `trigger_type = 'scheduled'` e `is_active = true` ganham 1 `cron.job` próprio, criado pela trigger `automation_cron_lifecycle` (`AFTER INSERT OR UPDATE OR DELETE ON automations_crmecoup`, migration `20260425000000`) chamando `schedule_automation_cron(automation_id, cron_expression)`.

**Correção em relação ao CONTEXT.md:** o nome do job dinâmico é `automation_<uuid>` (prefixo `automation_` + underscore, SEM o sufixo `-schedule-`), o CONTEXT.md citava `automation-schedule-<id>`, que não corresponde ao código (`v_job_name := 'automation_' || p_automation_id::text`). Nenhum desses jobs está ativo no prod hoje (nenhuma automação scheduled ativa no momento da consulta).

Esses jobs já nascem corretos numa instância nova: o baseline traz a function + trigger; quando o usuário ativa uma automação `scheduled`, o job aparece sozinho. Nada a fazer no `04-cron-jobs.sql`.

## Jobs "manual-no-prod" (existem no prod, NÃO nascem de nenhuma migration)

| jobname | schedule | command (head, credencial redigida) | veredito |
|---|---|---|---|
| sync-meta-ads-daily | `0 6 * * *` | `net.http_post` para `.../functions/v1/sync-meta-ads-metrics` com `Authorization: Bearer <redigido>` | **Fora de escopo, não incluir no 04.** |
| sync-meta-creative-metrics-daily | `0 6 * * *` | `net.http_post` para `.../functions/v1/sync-meta-creative-metrics` com `Authorization: Bearer <redigido>` | **Fora de escopo, não incluir no 04.** |

**Por que excluídos, e não "reconstruídos" no 04-cron-jobs.sql** (desvio documentado do texto literal da tarefa, que pedia reconstruir todo `manual-no-prod`):

1. As edge functions `sync-meta-ads-metrics` e `sync-meta-creative-metrics` **não existem** em `supabase/functions/` neste repo (`ls supabase/functions | grep -i meta` vazio, sem histórico de commit removendo-as). Incluir o cron job numa instância nova faria `net.http_post` bater num endpoint 404 a cada execução, pura poluição de log, zero funcionalidade.
2. A tabela que essas functions presumivelmente alimentam (`metricas_meta_ads`) **não segue a convenção multi-tenant do produto** (sem sufixo `_crmecoup`/`_ecoup`, sem coluna `org_id`; colunas são `cliente_id`/`cliente`, `ca_meta_ads`, `valor_investido` etc.), é uma feature de analytics de Meta Ads que reaproveita o MESMO projeto Supabase (`YOUR_PROJECT_REF`) para algo fora do domínio do CRM (provavelmente uma ferramenta pessoal/paralela do dono, não parte do produto Inbox Deal Flow).
3. Reconstruir esse job no baseline de uma instância nova (ex: Pincbar) criaria um cron job apontando para uma edge function inexistente, sem tabela correspondente populada por nenhum fluxo do produto, puro ruído, contra o principio de "implementação real, zero placeholder".

O baseline schema (`01-schema.sql`, pg_dump completo do `public`) **inclui** a tabela `metricas_meta_ads` (é capturada porque o dump é do schema inteiro), mas isso é inofensivo (tabela vazia, sem trigger, sem RLS-dependência de outras partes do produto). Não removida aqui, fora de escopo tocar em 91-01/baseline schema nesta fase.

## Instância nova: o que fazer

1. **Aplicar `04-cron-jobs.sql` DEPOIS do baseline completo** (`00-prelude.sql` → `01-schema.sql` → `02-seeds-globais.sql` → `03-storage.sql` → `04-cron-jobs.sql`). As functions que os jobs chamam (`resume_paused_executions`, `retry_stuck_executions`, etc.) precisam existir primeiro, elas vêm todas em `01-schema.sql`.
2. **Configurar o mecanismo A (crítico) ANTES de esperar qualquer automação disparada por evento funcionar**: `INSERT INTO app_config_internal (key, value) VALUES ('supabase_url', '...'), ('service_role_key', '...')`, ver `05-gucs.sql.template`. Sem isso, `new_message`/`new_contact`/`deal_created`/`deal_stage_change`/`tag_added`/webhook/manual automations, resume de execuções pausadas, retry de execuções travadas, campanhas agendadas e webhooks de saída **todos** morrem em silêncio (`RAISE WARNING`, sem erro visível na UI).
3. **Criar o secret `cron_secret` no Supabase Vault** (`SELECT vault.create_secret('<valor-aleatório>', 'cron_secret');`) com o MESMO valor usado como `CRON_SECRET` nos secrets das edge functions (`supabase secrets set CRON_SECRET=...`), usado por 9 jobs (`chat-cleanup-daily`, `export-org-data-worker-tick`, `campaigns-process-tick`, `campaigns-scheduler-tick`, `boosts-process-tick`, `retry-media-download`, `wacl-templates-sync-cron`, `wacl-retry-failed-events`, `wacl-refresh-tokens`) para autenticar a chamada HTTP via header `x-cron-secret`.
4. **Se for usar a feature de mensagens agendadas (`scheduled_send`) ou WhatsApp Cloud API (wacl)**: criar também o secret `project_url` no Vault (`SELECT vault.create_secret('https://<seu-projeto>.supabase.co', 'project_url');`) e os GUCs legados `app.supabase_url`/`app.service_role_key` via `05-gucs.sql.template`, sem isso, `process-scheduled-messages` e os 3 jobs `wacl-*` ficam **ativos mas inertes** (mesmo estado dormant/quebrado hoje no prod da EcoUp).
5. **Jobs dinâmicos** (`automation_<uuid>`) nascem sozinhos quando o usuário ativa uma automação `scheduled`, nada a fazer.
6. **Como auditar uma instância** (nova ou o próprio prod): `SELECT jobname, schedule, active FROM cron.job ORDER BY jobname;` para ver o que está agendado, e rodar `scripts/standalone/verify-instance.sql` para um checklist PASS/FAIL automatizado (extensões, GUCs/config, cron, publication, buckets, funções, seeds, RLS).
7. Fluxo completo de instalação (extensões → baseline → cron → GUCs → secrets → bootstrap → deploy): ver `INSTALL.md` (plano 91-05).
