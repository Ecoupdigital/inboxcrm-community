-- Migration: Lock user_context_crmecoup writes (RLS Keystone)
-- Fase 54-01 | Auditoria epic #17 | Fecha crítico #18 + baixo #25 (causa-raiz A)
-- Date: 2026-06-01
--
-- PROBLEMA (#18): user_context_crmecoup guarda a "org ativa" e várias funções/policies
--   confiam nela (get_current_org_id, current_org_matches, user_is_reseller_parent_of).
--   A migration 20251010000010 deu GRANT INSERT/UPDATE/DELETE a authenticated (e anon),
--   e a policy "Users can manage own context" é FOR ALL com WITH CHECK (user_id = auth.uid()).
--   Qualquer usuário logado seta current_org_id arbitrário via upsert PostgREST, pulando a
--   validação de membership que vive no RPC set_current_org_id -> spoof/vazamento cross-tenant.
--
-- SOLUÇÃO (defesa em 2 camadas):
--   (1) policy FOR ALL -> FOR SELECT: o RLS passa a barrar escrita de qualquer role (default-deny);
--   (2) REVOKE INSERT/UPDATE/DELETE de authenticated E anon: barra também por privilégio.
--   GRANT SELECT de authenticated é MANTIDO (não regredir leitura).
--
-- INVARIANTE: escrita continua acontecendo, mas SÓ via RPCs SECURITY DEFINER
--   set_current_org_id (20260414000003) e auto_set_first_org (20251010000010), ambos
--   owned por postgres -> bypassam REVOKE e RLS. Troca de org no app NÃO quebra.
--   (Pre-flight em prod confirmou owner=postgres + secdef=true nas 4 funções.)
--
-- Idempotente (DROP POLICY IF EXISTS dos dois nomes antes do CREATE; REVOKE é idempotente).

-- STEP 1: REVOKE escrita direta de authenticated E anon
REVOKE INSERT, UPDATE, DELETE ON user_context_crmecoup FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON user_context_crmecoup FROM anon;

-- STEP 2: Policy SELECT-only (substitui a FOR ALL)
DROP POLICY IF EXISTS "Users can manage own context" ON user_context_crmecoup;
DROP POLICY IF EXISTS "Users can read own context" ON user_context_crmecoup;

CREATE POLICY "Users can read own context" ON user_context_crmecoup
FOR SELECT
USING (user_id = auth.uid());

-- STEP 3: Documentação no schema
COMMENT ON TABLE user_context_crmecoup IS
'Armazena a organizacao ativa de cada usuario. ESCRITA EXCLUSIVA via RPCs SECURITY '
'DEFINER set_current_org_id() e auto_set_first_org() (owner=postgres), que validam '
'membership. authenticated tem apenas SELECT do proprio contexto (policy "Users can '
'read own context"). Travado na Fase 54-01 (audit #18/#25). NAO conceder INSERT/UPDATE/'
'DELETE a authenticated/anon sem revisar o RPC de validacao.';
