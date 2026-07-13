-- ONDA 0 / CRM-01: excluir estagio NAO pode mais apagar deals em cascata.
-- ON DELETE NO ACTION (e nao RESTRICT) de proposito: NO ACTION e checado no FIM
-- do statement, entao DELETE de um PIPELINE inteiro continua funcionando
-- (deals somem via deals.pipeline_id CASCADE antes do check do stage_id).
-- RESTRICT (check imediato por linha) poderia quebrar o deletePipeline existente
-- dependendo da ordem interna dos cascades.
ALTER TABLE public.deals_crmecoup
  DROP CONSTRAINT deals_crmecoup_stage_id_fkey;

ALTER TABLE public.deals_crmecoup
  ADD CONSTRAINT deals_crmecoup_stage_id_fkey
  FOREIGN KEY (stage_id) REFERENCES public.stages_crmecoup(id)
  ON DELETE NO ACTION;

COMMENT ON CONSTRAINT deals_crmecoup_stage_id_fkey ON public.deals_crmecoup IS
  'ONDA0 CRM-01: NO ACTION bloqueia delete de stage com deals (frontend move deals antes, ver useStages.deleteStage). Pipeline delete segue cascateando deals via pipeline_id.';
