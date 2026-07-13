-- PERF (auth_rls_initplan, jeito seguro): marca os 2 helpers de RLS mais usados como STABLE.
--
-- user_has_org_access_crmecoup e user_has_permission_crmecoup estavam VOLATILE (default), e sao
-- usados em ~110 policies RLS. Funcao VOLATILE numa policy NAO pode ser hoisted/cacheada pelo planner
-- -> e re-avaliada POR LINHA (o problema de perf que o linter auth_rls_initplan aponta). Ambas so
-- LEEM (SELECT EXISTS em memberships/permissions; sem write, sem now()/random/nextval) e o resultado
-- e consistente dentro de um statement -> STABLE e a volatilidade CORRETA (nao IMMUTABLE: o resultado
-- muda entre statements quando memberships mudam).
--
-- Fix surgical: ALTER FUNCTION ... STABLE (2 linhas, metadata-only). NAO reescreve nenhuma policy ->
-- risco minimo, alto leverage (110 policies passam a ser otimizaveis). SECURITY DEFINER inalterado.
-- Comportamento identico (STABLE so permite ao planner otimizar; nao muda o resultado). Validado pelo
-- pen-test matrix completo (07/12 cross-org deny + positive) passando verde apos a mudanca.

ALTER FUNCTION public.user_has_org_access_crmecoup(uuid, uuid) STABLE;
ALTER FUNCTION public.user_has_permission_crmecoup(uuid, uuid, text) STABLE;
