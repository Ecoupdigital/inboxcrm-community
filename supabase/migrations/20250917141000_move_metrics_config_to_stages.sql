-- Mover configuração de métricas dos pipelines para os estágios
-- Isso permite controle granular por estágio (ex: excluir apenas "Lead" mas incluir "Qualificação")

-- 1. Adicionar campo count_in_metrics na tabela stages_crmecoup
ALTER TABLE stages_crmecoup 
ADD COLUMN count_in_metrics BOOLEAN NOT NULL DEFAULT true;

-- 2. Remover o campo da tabela pipelines_crmecoup (já que não faz mais sentido no nível do pipeline)
ALTER TABLE pipelines_crmecoup 
DROP COLUMN IF EXISTS count_in_metrics;

-- 3. Comentário explicativo
COMMENT ON COLUMN stages_crmecoup.count_in_metrics IS 'Se true, os deals neste estágio serão incluídos na métrica "Negócios em Andamento" do dashboard';

-- 4. Remover índice antigo dos pipelines
DROP INDEX IF EXISTS idx_pipelines_count_in_metrics;

-- 5. Criar novo índice para melhorar performance das consultas do dashboard
CREATE INDEX idx_stages_count_in_metrics ON stages_crmecoup(count_in_metrics, org_id);

-- 6. Atualizar estágios que tipicamente são "leads" para não contar nas métricas
-- (Isso é opcional - por padrão todos ficam como true)
UPDATE stages_crmecoup 
SET count_in_metrics = false 
WHERE LOWER(name) LIKE '%lead%' 
   OR LOWER(name) LIKE '%prospec%' 
   OR LOWER(name) LIKE '%inicial%'
   OR LOWER(name) LIKE '%primeiro%';
