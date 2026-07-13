-- 02-seeds-globais.sql
-- Carrega os dados de catálogo GLOBAL sem os quais a instância nova não
-- funciona (schema-only não traz nenhuma linha, só a estrutura das tabelas).
--
-- IMPORTANTE: executar com `psql -f` a partir da RAIZ DO REPO (usa `\copy`,
-- que resolve caminho client-side relativo ao diretório de onde o psql foi
-- chamado, não ao diretório deste arquivo).
--
-- Ordem importa: role_permissions_crmecoup referencia permissions_crmecoup
-- e user_roles_crmecoup via FK, então essas duas entram primeiro.
--
-- Idempotente: ON CONFLICT (PK real) DO NOTHING preserva os UUIDs originais
-- do prod (mesmos ids em toda instância nova), então rodar 2x não duplica.

-- 1. permissions_crmecoup (PK: id)
CREATE TEMP TABLE _tmp_permissions (LIKE public.permissions_crmecoup INCLUDING DEFAULTS);
\copy _tmp_permissions FROM 'supabase/baseline/seeds/permissions.csv' CSV HEADER
INSERT INTO public.permissions_crmecoup
SELECT * FROM _tmp_permissions
ON CONFLICT (id) DO NOTHING;
DROP TABLE _tmp_permissions;

-- 2. user_roles_crmecoup -- SOMENTE papéis de sistema (org_id IS NULL,
-- is_system = true). NÃO faz parte do escopo original do plano (que só
-- citava permissions/role_permissions/ai_tools/plans), mas é dependência
-- direta de role_permissions_crmecoup (FK role_id) -- sem isso o passo 3
-- quebraria com "role_permissions_crmecoup_role_id_fkey" violado. Desvio
-- Regra 2 (funcionalidade crítica faltante), documentado em BASELINE.md.
CREATE TEMP TABLE _tmp_user_roles (LIKE public.user_roles_crmecoup INCLUDING DEFAULTS);
\copy _tmp_user_roles FROM 'supabase/baseline/seeds/user_roles_system.csv' CSV HEADER
INSERT INTO public.user_roles_crmecoup
SELECT * FROM _tmp_user_roles
ON CONFLICT (id) DO NOTHING;
DROP TABLE _tmp_user_roles;

-- 3. role_permissions_crmecoup (PK composta: role_id, permission_id)
CREATE TEMP TABLE _tmp_role_permissions (LIKE public.role_permissions_crmecoup INCLUDING DEFAULTS);
\copy _tmp_role_permissions FROM 'supabase/baseline/seeds/role_permissions.csv' CSV HEADER
INSERT INTO public.role_permissions_crmecoup
SELECT * FROM _tmp_role_permissions
ON CONFLICT (role_id, permission_id) DO NOTHING;
DROP TABLE _tmp_role_permissions;

-- 4. ai_tools_crmecoup -- SOMENTE tools de sistema (org_id IS NULL). O CSV
-- já foi exportado filtrado; org_id vem vazio (NULL) em todas as linhas.
CREATE TEMP TABLE _tmp_ai_tools (LIKE public.ai_tools_crmecoup INCLUDING DEFAULTS);
\copy _tmp_ai_tools FROM 'supabase/baseline/seeds/ai_tools_system.csv' CSV HEADER
INSERT INTO public.ai_tools_crmecoup
SELECT * FROM _tmp_ai_tools
ON CONFLICT (id) DO NOTHING;
DROP TABLE _tmp_ai_tools;

-- 5. plans_ecoup (PK: id) -- NOTA: o nome real da tabela é "plans_ecoup",
-- não "plans_crmecoup" (o BRIEFING/CLAUDE.md citam o nome errado;
-- confirmado via \d no prod). Catálogo de planos referenciado por
-- organizations_crmecoup.plan_id (FK ON DELETE SET NULL, não bloqueia
-- bootstrap de org mesmo sem plano).
CREATE TEMP TABLE _tmp_plans (LIKE public.plans_ecoup INCLUDING DEFAULTS);
\copy _tmp_plans FROM 'supabase/baseline/seeds/plans.csv' CSV HEADER
INSERT INTO public.plans_ecoup
SELECT * FROM _tmp_plans
ON CONFLICT (id) DO NOTHING;
DROP TABLE _tmp_plans;
