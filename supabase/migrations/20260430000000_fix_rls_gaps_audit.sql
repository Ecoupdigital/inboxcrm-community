-- ============================================================
-- Fix RLS gaps identified by comparative audit (Frappe CRM vs InboxCRM)
-- 2026-04-30
-- ============================================================

-- ============================================================
-- 1. CRÍTICO: Habilitar RLS nas partitions de audit_log
--    PostgreSQL NÃO herda RLS da parent table nas partitions
-- ============================================================

ALTER TABLE audit_log_crmecoup_202604 ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log_crmecoup_202605 ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log_crmecoup_202606 ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log_crmecoup_202607 ENABLE ROW LEVEL SECURITY;

-- As policies da parent table audit_log_crmecoup já se aplicam
-- nas partitions quando RLS está habilitado

-- ============================================================
-- 2. Fix policies de SELECT que ainda usam current_setting()
--    nas core tables (contacts, conversations, deals, messages)
--    Mesmo padrão aplicado em 20260428000001 para settings tables
-- ============================================================

-- contacts_crmecoup: substituir current_setting por membership check
DROP POLICY IF EXISTS contacts_select ON contacts_crmecoup;
CREATE POLICY contacts_select ON contacts_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- conversations_crmecoup: substituir current_setting por membership check
DROP POLICY IF EXISTS conversations_select ON conversations_crmecoup;
CREATE POLICY conversations_select ON conversations_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- deals_crmecoup: substituir current_setting por membership check
DROP POLICY IF EXISTS deals_select ON deals_crmecoup;
CREATE POLICY deals_select ON deals_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- messages_crmecoup: substituir current_setting por membership check via conversation
DROP POLICY IF EXISTS messages_select ON messages_crmecoup;
CREATE POLICY messages_select ON messages_crmecoup
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM conversations_crmecoup c
      WHERE c.id = messages_crmecoup.conversation_id
        AND user_has_org_access_crmecoup(auth.uid(), c.org_id)
    )
  );

-- ============================================================
-- 3. rate_limit_counters_crmecoup: documentar como service_role only
--    RLS ON + 0 policies = nega tudo para authenticated
--    Adicionar policy explícita para service_role (para clareza)
-- ============================================================

-- service_role já bypassa RLS, então esta policy é para documentação
COMMENT ON TABLE rate_limit_counters_crmecoup IS
  'Rate limit counters — acesso somente via service_role (Edge Functions). RLS ON sem policies = deny all para authenticated.';

-- ============================================================
-- 4. Limpar policies redundantes em deals_crmecoup
--    Tabela tem 9 policies com overlaps — consolidar
-- ============================================================

-- Verificar policies existentes antes de limpar
DO $$
DECLARE
  pol_count int;
BEGIN
  SELECT count(*) INTO pol_count
  FROM pg_policies
  WHERE tablename = 'deals_crmecoup';

  RAISE NOTICE 'deals_crmecoup tem % policies antes da limpeza', pol_count;

  -- Só limpar se tem mais de 6 (indica duplicatas)
  IF pol_count > 6 THEN
    -- Remover a policy antiga redundante que usa org_access genérico
    -- (a deals_select nova já cobre o SELECT)
    DROP POLICY IF EXISTS "Users can select org deals" ON deals_crmecoup;

    RAISE NOTICE 'Removida policy redundante "Users can select org deals"';
  END IF;
END $$;

-- ============================================================
-- 5. contact_tags, conversation_tags, deal_tags, crm_activities:
--    Substituir get_current_org_id() por membership check
-- ============================================================

-- contact_tags_crmecoup
DROP POLICY IF EXISTS "contact_tags_org_iso" ON contact_tags_crmecoup;
DO $$
BEGIN
  -- Verificar se tabela tem coluna org_id direta ou via join
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'contact_tags_crmecoup' AND column_name = 'org_id'
  ) THEN
    EXECUTE 'DROP POLICY IF EXISTS contact_tags_access ON contact_tags_crmecoup';
    EXECUTE 'CREATE POLICY contact_tags_access ON contact_tags_crmecoup
      FOR ALL USING (user_has_org_access_crmecoup(auth.uid(), org_id))
      WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id))';
  END IF;
END $$;

-- conversation_tags_crmecoup
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'conversation_tags_crmecoup' AND column_name = 'org_id'
  ) THEN
    EXECUTE 'DROP POLICY IF EXISTS conversation_tags_access ON conversation_tags_crmecoup';
    EXECUTE 'CREATE POLICY conversation_tags_access ON conversation_tags_crmecoup
      FOR ALL USING (user_has_org_access_crmecoup(auth.uid(), org_id))
      WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id))';
  END IF;
END $$;

-- deal_tags_crmecoup
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'deal_tags_crmecoup' AND column_name = 'org_id'
  ) THEN
    EXECUTE 'DROP POLICY IF EXISTS deal_tags_access ON deal_tags_crmecoup';
    EXECUTE 'CREATE POLICY deal_tags_access ON deal_tags_crmecoup
      FOR ALL USING (user_has_org_access_crmecoup(auth.uid(), org_id))
      WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id))';
  END IF;
END $$;

-- crm_activities_crmecoup
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'crm_activities_crmecoup' AND column_name = 'org_id'
  ) THEN
    EXECUTE 'DROP POLICY IF EXISTS crm_activities_access ON crm_activities_crmecoup';
    EXECUTE 'CREATE POLICY crm_activities_access ON crm_activities_crmecoup
      FOR ALL USING (user_has_org_access_crmecoup(auth.uid(), org_id))
      WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id))';
  END IF;
END $$;
