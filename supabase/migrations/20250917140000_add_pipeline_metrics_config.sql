-- Adicionar campo count_in_metrics na tabela pipelines_crmecoup
-- Este campo controlará se a pipeline deve ser incluída na métrica "Negócios em Andamento"

ALTER TABLE pipelines_crmecoup 
ADD COLUMN count_in_metrics BOOLEAN NOT NULL DEFAULT true;

-- Comentário explicativo
COMMENT ON COLUMN pipelines_crmecoup.count_in_metrics IS 'Se true, os deals desta pipeline serão incluídos na métrica "Negócios em Andamento" do dashboard';

-- Criar índice para melhorar performance das consultas do dashboard
CREATE INDEX idx_pipelines_count_in_metrics ON pipelines_crmecoup(count_in_metrics, org_id);
