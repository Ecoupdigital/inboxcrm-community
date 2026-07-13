-- DATA FIX (integridade): alinha deals.pipeline_id ao pipeline do seu stage_id.
--
-- Invariante: deal vive num stage, stage pertence a um pipeline -> deal.pipeline_id deve ser o pipeline
-- do stage. 14 deals (org 80a51987) tinham pipeline_id de um pipeline diferente do pipeline do stage
-- (pipeline_id stale apos mover o card). Efeito do bug: o Kanban filtra por pipeline_id e agrupa por
-- stage_id -> esses deals nao renderizam em pipeline nenhum (INVISIVEIS). Fix: pipeline_id = pipeline
-- do stage (a posicao concreta do card), recuperando a visibilidade.
--
-- IDEMPOTENTE: apos o fix, 0 linhas casam o WHERE -> re-rodar (ou fresh DB) e no-op (UPDATE 0 rows ->
-- nenhum trigger de deals dispara). A 1a aplicacao (as 14 linhas reais) foi feita com os triggers de
-- deals SUPRIMIDOS (session_replication_role=replica via psql, role postgres) pra nao disparar
-- automacao/webhook/envio (REGRA DE OURO) -- correcao de consistencia, nao mudanca de stage real.

UPDATE public.deals_crmecoup d
   SET pipeline_id = s.pipeline_id
  FROM public.stages_crmecoup s
 WHERE s.id = d.stage_id
   AND d.pipeline_id IS NOT NULL
   AND s.pipeline_id IS NOT NULL
   AND s.pipeline_id <> d.pipeline_id;
