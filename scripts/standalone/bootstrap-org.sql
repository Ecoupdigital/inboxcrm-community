-- scripts/standalone/bootstrap-org.sql
--
-- Bootstrap idempotente de uma organização standalone: cria a org (se não
-- existir por nome), a membership 'owner' do admin informado, e garante
-- pipeline default + stages.
--
-- O trigger "on_organization_created_setup_crm" (AFTER INSERT em
-- organizations_crmecoup) chama handle_new_organization_crm(), que chama
-- setup_initial_crm_data(org_id) -- ver supabase/baseline/01-schema.sql.
-- Essa função JÁ cria, na própria inserção da org:
--   - pipeline "Pipeline Principal" (is_default = true)
--   - 5 stages: Leads(0), Qualificação(1), Proposta(2), Negociação(3), Fechado(4)
--   - 2 contatos de exemplo (João Silva, Maria Santos) + 2 deals de exemplo
-- O passo 3 abaixo é uma rede de segurança DEFENSIVA: só cria pipeline +
-- stages na mão se, por algum motivo (trigger removido/alterado numa
-- migration futura), a org não tiver nenhum pipeline is_default=true. Essa
-- rede NÃO recria os contatos/deals de exemplo -- fora do escopo desta
-- fase (o must-have é "pipeline default com stages", não dados de exemplo).
--
-- REQUER rodar como role com bypass de RLS (postgres / service_role via
-- psql direto com a connection string do banco). RLS de
-- organizations_crmecoup/memberships_crmecoup exige membership prévia na
-- própria org para SELECT/INSERT via papéis normais (authenticated) --
-- rodando como um usuário autenticado comum, os INSERTs abaixo falham.
--
-- Uso:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 \
--     -v org_name="'Minha Empresa'" \
--     -v admin_user_id="'<uuid do auth.users>'" \
--     -f scripts/standalone/bootstrap-org.sql
--
-- Rodar 2x é seguro: nem a org, nem a membership, nem o pipeline/stages
-- defensivo duplicam.

BEGIN;

-- 1. Org (idempotente por nome; instância standalone tem 1 org)
INSERT INTO public.organizations_crmecoup (name, feature_flags)
SELECT :org_name, '{}'::jsonb
WHERE NOT EXISTS (
  SELECT 1 FROM public.organizations_crmecoup WHERE name = :org_name
);

-- 2. Membership owner do admin informado
INSERT INTO public.memberships_crmecoup (org_id, user_id, role)
SELECT o.id, :admin_user_id::uuid, 'owner'
FROM public.organizations_crmecoup o
WHERE o.name = :org_name
ON CONFLICT (org_id, user_id) DO UPDATE SET role = 'owner';

-- 3. Pipeline default + stages -- rede de segurança defensiva (ver
--    comentário no topo do arquivo: o trigger já deveria ter feito isso).
--    Implementado com CTEs em SQL puro (não DO $$...$$ / PL/pgSQL): o psql
--    NÃO substitui variáveis ":nome" dentro de blocos dollar-quoted, então
--    um DO $$ ... :org_name ... $$ quebraria com "syntax error at or near
--    ':'" -- confirmado empiricamente durante a prova desta tarefa.
--    Se "missing_pipeline" não tiver linhas (org já tem pipeline
--    is_default=true, criado pelo trigger ou por uma execução anterior
--    deste script), os INSERTs abaixo não inserem nada -- idempotente.
WITH target_org AS (
  SELECT id FROM public.organizations_crmecoup WHERE name = :org_name
),
missing_pipeline AS (
  SELECT o.id AS org_id
  FROM target_org o
  WHERE NOT EXISTS (
    SELECT 1 FROM public.pipelines_crmecoup p
    WHERE p.org_id = o.id AND p.is_default = true
  )
),
new_pipeline AS (
  INSERT INTO public.pipelines_crmecoup (org_id, name, is_default)
  SELECT org_id, 'Pipeline Principal', true FROM missing_pipeline
  RETURNING id, org_id
)
INSERT INTO public.stages_crmecoup (org_id, pipeline_id, name, "position")
SELECT np.org_id, np.id, s.stage_name, s.stage_position
FROM new_pipeline np
CROSS JOIN (VALUES
  ('Leads', 0),
  ('Qualificação', 1),
  ('Proposta', 2),
  ('Negociação', 3),
  ('Fechado', 4)
) AS s(stage_name, stage_position);

-- 4. Relatório final
SELECT o.id AS org_id, o.name AS org_name
FROM public.organizations_crmecoup o
WHERE o.name = :org_name;

SELECT m.org_id, m.user_id, m.role
FROM public.memberships_crmecoup m
JOIN public.organizations_crmecoup o ON o.id = m.org_id
WHERE o.name = :org_name;

SELECT p.id AS pipeline_id, p.name AS pipeline_name, p.is_default, count(s.id) AS stages_count
FROM public.pipelines_crmecoup p
JOIN public.organizations_crmecoup o ON o.id = p.org_id
LEFT JOIN public.stages_crmecoup s ON s.pipeline_id = p.id
WHERE o.name = :org_name AND p.is_default = true
GROUP BY p.id, p.name, p.is_default;

COMMIT;

-- ============================================================================
-- Hardening standalone: criação de organização só via service_role.
-- O pg_dump do baseline não preserva os REVOKEs do prod (migration
-- 20260512210000); sem isto, qualquer usuário logado consegue criar org nova
-- via RPC e a instância dedicada vira multi-cliente por acidente.
-- Idempotente: REVOKE/GRANT repetidos são no-op.
-- ============================================================================
REVOKE EXECUTE ON FUNCTION create_organization_with_owner_id(text, uuid, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION create_organization_with_owner_id(text, uuid, text, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION create_organization_with_owner_id(text, uuid, text, text) FROM anon;
GRANT  EXECUTE ON FUNCTION create_organization_with_owner_id(text, uuid, text, text) TO service_role;
REVOKE EXECUTE ON FUNCTION create_organization_full_crmecoup(text, text, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION create_organization_full_crmecoup(text, text, text, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION create_organization_full_crmecoup(text, text, text, text) FROM anon;
GRANT  EXECUTE ON FUNCTION create_organization_full_crmecoup(text, text, text, text) TO service_role;
