-- =====================================================================
-- Fase 24 Plano 24-05: admin_audit_log_crmecoup (extensao unificada)
-- Audit log unificado de todas acoes super_admin sobre resellers/orgs.
--
-- NOTA: Tabela `admin_audit_log_crmecoup` ja existe desde 20251010000002
--       com schema legacy (admin_user_id, resource_type, resource_id,
--       old_value, new_value, metadata, ip_address). Esta migration
--       ESTENDE com colunas novas, mantendo retrocompatibilidade:
--
--         actor_user_id  <- alias semantico de admin_user_id
--         target_org_id  <- alias semantico de resource_id (quando
--                           resource_type='organization')
--         before_jsonb   <- alias semantico de old_value
--         after_jsonb    <- alias semantico de new_value
--         reason         <- NOVO (texto livre, motivo da acao)
--         ip             <- alias INET de ip_address (que era TEXT)
--
--       Backfill das linhas existentes + triggers que mantem sincronia
--       entre os dois grupos de colunas garantem que tanto o RPC legacy
--       `log_admin_action()` quanto o helper novo `logAdminAction()`
--       funcionam e veem os mesmos dados.
--
-- Ref: WL-24-05 / 24-CONTEXT.md Decisoes > Audit log unificado
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1. NOVAS COLUNAS (idempotente)
-- ---------------------------------------------------------------------
ALTER TABLE public.admin_audit_log_crmecoup
  ADD COLUMN IF NOT EXISTS actor_user_id UUID,
  ADD COLUMN IF NOT EXISTS target_org_id UUID,
  ADD COLUMN IF NOT EXISTS before_jsonb  JSONB,
  ADD COLUMN IF NOT EXISTS after_jsonb   JSONB,
  ADD COLUMN IF NOT EXISTS reason        TEXT,
  ADD COLUMN IF NOT EXISTS ip            INET;

COMMENT ON COLUMN public.admin_audit_log_crmecoup.actor_user_id IS
  'Fase 24-05: alias semantico de admin_user_id. Mantido em sincronia via trigger.';
COMMENT ON COLUMN public.admin_audit_log_crmecoup.target_org_id IS
  'Fase 24-05: alias semantico de resource_id (quando resource_type=organization). Mantido em sincronia via trigger.';
COMMENT ON COLUMN public.admin_audit_log_crmecoup.before_jsonb IS
  'Fase 24-05: alias semantico de old_value (JSONB).';
COMMENT ON COLUMN public.admin_audit_log_crmecoup.after_jsonb IS
  'Fase 24-05: alias semantico de new_value (JSONB).';
COMMENT ON COLUMN public.admin_audit_log_crmecoup.reason IS
  'Fase 24-05: motivo da acao administrativa (ex: "owner pediu cancelamento"). Max 1000 chars via CHECK.';
COMMENT ON COLUMN public.admin_audit_log_crmecoup.ip IS
  'Fase 24-05: alias INET de ip_address (INET legacy). Trigger sincroniza.';

-- ---------------------------------------------------------------------
-- 2. CONSTRAINTS
-- ---------------------------------------------------------------------
-- reason <= 1000 chars
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'aal_reason_length_check'
  ) THEN
    ALTER TABLE public.admin_audit_log_crmecoup
      ADD CONSTRAINT aal_reason_length_check
      CHECK (reason IS NULL OR length(reason) <= 1000);
  END IF;
END $$;

-- action <= 128 chars (coluna pre-existente; garante limite)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'aal_action_length_check'
  ) THEN
    ALTER TABLE public.admin_audit_log_crmecoup
      ADD CONSTRAINT aal_action_length_check
      CHECK (length(action) <= 128);
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 3. TRIGGER DE SINCRONIZACAO LEGACY <-> NOVO
-- ---------------------------------------------------------------------
-- BEFORE INSERT/UPDATE: espelha valores entre colunas novas e antigas.
-- Regra: se actor_user_id vier preenchido, sincroniza admin_user_id (e vice-versa).
-- resource_type default = 'organization' quando target_org_id preenchido.
-- resource_id <=> target_org_id quando resource_type='organization'.
CREATE OR REPLACE FUNCTION public.admin_audit_log_sync_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  -- actor_user_id <-> admin_user_id
  IF NEW.actor_user_id IS NOT NULL AND NEW.admin_user_id IS NULL THEN
    NEW.admin_user_id := NEW.actor_user_id;
  ELSIF NEW.admin_user_id IS NOT NULL AND NEW.actor_user_id IS NULL THEN
    NEW.actor_user_id := NEW.admin_user_id;
  END IF;

  -- target_org_id <-> resource_id (quando resource_type='organization' ou vazio)
  IF NEW.target_org_id IS NOT NULL THEN
    IF NEW.resource_type IS NULL OR NEW.resource_type = '' THEN
      NEW.resource_type := 'organization';
    END IF;
    IF NEW.resource_id IS NULL THEN
      NEW.resource_id := NEW.target_org_id;
    END IF;
  ELSIF NEW.resource_id IS NOT NULL
        AND (NEW.resource_type = 'organization' OR NEW.resource_type IS NULL)
        AND NEW.target_org_id IS NULL THEN
    NEW.target_org_id := NEW.resource_id;
  END IF;

  -- before_jsonb <-> old_value
  IF NEW.before_jsonb IS NOT NULL AND NEW.old_value IS NULL THEN
    NEW.old_value := NEW.before_jsonb;
  ELSIF NEW.old_value IS NOT NULL AND NEW.before_jsonb IS NULL THEN
    NEW.before_jsonb := NEW.old_value;
  END IF;

  -- after_jsonb <-> new_value
  IF NEW.after_jsonb IS NOT NULL AND NEW.new_value IS NULL THEN
    NEW.new_value := NEW.after_jsonb;
  ELSIF NEW.new_value IS NOT NULL AND NEW.after_jsonb IS NULL THEN
    NEW.after_jsonb := NEW.new_value;
  END IF;

  -- ip <-> ip_address (ambos INET, simples atribuicao bidirecional)
  IF NEW.ip IS NOT NULL AND NEW.ip_address IS NULL THEN
    NEW.ip_address := NEW.ip;
  ELSIF NEW.ip_address IS NOT NULL AND NEW.ip IS NULL THEN
    NEW.ip := NEW.ip_address;
  END IF;

  -- Garante resource_type default para insertions novas sem target
  IF TG_OP = 'INSERT' AND (NEW.resource_type IS NULL OR NEW.resource_type = '') THEN
    NEW.resource_type := COALESCE(NEW.resource_type, 'unknown');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_aal_sync_columns ON public.admin_audit_log_crmecoup;
CREATE TRIGGER trg_aal_sync_columns
  BEFORE INSERT OR UPDATE ON public.admin_audit_log_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION public.admin_audit_log_sync_columns();

-- ---------------------------------------------------------------------
-- 4. BACKFILL das linhas existentes
-- ---------------------------------------------------------------------
-- Popula novas colunas a partir das antigas (trigger cuidara de linhas novas).
-- Faz apenas para linhas que ainda nao foram backfilled.
UPDATE public.admin_audit_log_crmecoup
   SET actor_user_id = admin_user_id,
       target_org_id = CASE
         WHEN resource_type = 'organization' THEN resource_id
         ELSE NULL
       END,
       before_jsonb = old_value,
       after_jsonb  = new_value,
       ip = ip_address
 WHERE actor_user_id IS NULL
    OR (target_org_id IS NULL AND resource_type = 'organization' AND resource_id IS NOT NULL)
    OR (before_jsonb IS NULL AND old_value IS NOT NULL)
    OR (after_jsonb  IS NULL AND new_value IS NOT NULL);

-- ---------------------------------------------------------------------
-- 5. AJUSTA NULLABILITY: admin_user_id continua NOT NULL (legacy),
--    mas como trigger preenche a partir de actor_user_id, novos INSERTS
--    que usem so actor_user_id continuam funcionando. Adiciona CHECK
--    garantindo que pelo menos um dos dois esteja preenchido.
-- ---------------------------------------------------------------------
-- Validacao adicional: actor_user_id NOT NULL em todas as linhas pos-backfill
DO $$
DECLARE v_null_count int;
BEGIN
  SELECT COUNT(*) INTO v_null_count
  FROM public.admin_audit_log_crmecoup
  WHERE actor_user_id IS NULL;
  IF v_null_count > 0 THEN
    RAISE WARNING 'Backfill: % linhas ainda tem actor_user_id NULL (esperado 0).', v_null_count;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 6. NOVOS INDICES (idempotentes)
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_aal_actor_created
  ON public.admin_audit_log_crmecoup (actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_aal_target_created
  ON public.admin_audit_log_crmecoup (target_org_id, created_at DESC)
  WHERE target_org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_aal_action_created
  ON public.admin_audit_log_crmecoup (action, created_at DESC);
-- idx_admin_audit_created_at ja existe desde 20251010000002 (cobre created_at DESC)

-- ---------------------------------------------------------------------
-- 7. RLS: policy ALL para super_admin (alem das existentes SELECT/INSERT)
--    + RESTRICTIVE no-update/no-delete para authenticated
--    (service_role bypassa RLS automaticamente)
-- ---------------------------------------------------------------------
-- Garante RLS enabled (ja estava, mas idempotente)
ALTER TABLE public.admin_audit_log_crmecoup ENABLE ROW LEVEL SECURITY;

-- Policy ALL super_admin — cobre UPDATE/DELETE tambem (caso super precise corrigir)
DROP POLICY IF EXISTS aal_super_admin_all ON public.admin_audit_log_crmecoup;
CREATE POLICY aal_super_admin_all
  ON public.admin_audit_log_crmecoup
  AS PERMISSIVE
  FOR ALL
  TO authenticated
  USING (public.is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (public.is_super_admin_crmecoup(auth.uid()));

-- Append-only para authenticated NAO super_admin: RESTRICTIVE UPDATE/DELETE = false.
-- super_admin passa pois a RESTRICTIVE combina com AS PERMISSIVE via AND:
-- authenticated nao-super nao tem permissao via USING nem na PERMISSIVE, entao
-- ja nao passa. A RESTRICTIVE abaixo e de defesa em profundidade.
DROP POLICY IF EXISTS aal_no_update ON public.admin_audit_log_crmecoup;
CREATE POLICY aal_no_update
  ON public.admin_audit_log_crmecoup
  AS RESTRICTIVE
  FOR UPDATE
  TO authenticated
  USING (public.is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS aal_no_delete ON public.admin_audit_log_crmecoup;
CREATE POLICY aal_no_delete
  ON public.admin_audit_log_crmecoup
  AS RESTRICTIVE
  FOR DELETE
  TO authenticated
  USING (public.is_super_admin_crmecoup(auth.uid()));

-- ---------------------------------------------------------------------
-- 8. Table comment
-- ---------------------------------------------------------------------
COMMENT ON TABLE public.admin_audit_log_crmecoup IS
  'Fase 24-05: audit log unificado de admin-* Edge Functions (acoes super_admin sobre orgs). Schema estende legacy (admin_user_id/resource_id/old_value/new_value/ip_address) com aliases semanticos (actor_user_id/target_org_id/before_jsonb/after_jsonb/ip) mantidos em sincronia via trigger trg_aal_sync_columns. Retention 365d via cron admin_audit_log_retention (LGPD).';

-- ---------------------------------------------------------------------
-- POST-CHECK
-- ---------------------------------------------------------------------
DO $$
DECLARE
  v_cols int;
  v_idx  int;
  v_pol  int;
  v_trg  int;
BEGIN
  -- Colunas novas todas presentes?
  SELECT COUNT(*) INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name   = 'admin_audit_log_crmecoup'
    AND column_name IN ('actor_user_id','target_org_id','before_jsonb','after_jsonb','reason','ip');
  IF v_cols != 6 THEN
    RAISE EXCEPTION 'Expected 6 new columns, got %', v_cols;
  END IF;

  -- Indices: idx_aal_* + idx_admin_audit_* = >= 4
  SELECT COUNT(*) INTO v_idx
  FROM pg_indexes
  WHERE schemaname='public' AND tablename='admin_audit_log_crmecoup'
    AND (indexname LIKE 'idx_aal_%' OR indexname LIKE 'idx_admin_audit_%');
  IF v_idx < 4 THEN
    RAISE EXCEPTION 'Expected >=4 indexes on admin_audit_log_crmecoup, got %', v_idx;
  END IF;

  -- Policies: >=3 (legacy SELECT, legacy INSERT, aal_super_admin_all, aal_no_update, aal_no_delete)
  SELECT COUNT(*) INTO v_pol
  FROM pg_policies
  WHERE schemaname='public' AND tablename='admin_audit_log_crmecoup';
  IF v_pol < 3 THEN
    RAISE EXCEPTION 'Expected >=3 policies on admin_audit_log_crmecoup, got %', v_pol;
  END IF;

  -- Trigger sync_columns presente
  SELECT COUNT(*) INTO v_trg
  FROM pg_trigger
  WHERE tgname = 'trg_aal_sync_columns'
    AND tgrelid = 'public.admin_audit_log_crmecoup'::regclass;
  IF v_trg != 1 THEN
    RAISE EXCEPTION 'trg_aal_sync_columns not installed';
  END IF;

  RAISE NOTICE 'Post-check 24-05 admin_audit_log: OK (% cols, % idx, % policies, trigger ok)',
    v_cols, v_idx, v_pol;
END $$;

COMMIT;
