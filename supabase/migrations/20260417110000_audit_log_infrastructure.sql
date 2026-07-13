-- ============================================================================
-- Migration: Audit Log Infrastructure -- Fase 21 (Plano 21-04)
-- ============================================================================
-- Cria tabela `audit_log_crmecoup` ja PARTICIONADA por mes desde dia 1.
-- Append-only: SELECT por org, INSERT via trigger/service_role, UPDATE/DELETE
-- bloqueados por RLS USING (false).
-- Ref: WL-21-04 / RESEARCH 2.2 integralmente
-- Data: 2026-04-17
-- ============================================================================

BEGIN;

-- ========================================================================
-- TABELA PARTICIONADA
-- ========================================================================
-- Schema minimo canonico (RESEARCH 2.2 item 6):
--   id bigserial, org_id uuid NOT NULL, user_id uuid (nullable -- pode ser sistema),
--   action text CHECK IN ('INSERT','UPDATE','DELETE'),
--   table_name text NOT NULL, record_id text NOT NULL (text pra aceitar PK variaveis),
--   diff_json jsonb NOT NULL (apenas campos modificados -- minimiza payload),
--   old_data jsonb (so em DELETE), ip inet, user_agent text,
--   created_at timestamptz NOT NULL DEFAULT now()
--
-- Particionamento por mes (RESEARCH 2.2 item 4).
-- PK composto (id, created_at) obrigatorio em tabela particionada
-- (chave precisa incluir coluna de particao).

CREATE TABLE IF NOT EXISTS public.audit_log_crmecoup (
  id bigserial NOT NULL,
  org_id uuid NOT NULL,
  user_id uuid,
  action text NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  table_name text NOT NULL,
  record_id text NOT NULL,
  diff_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  old_data jsonb,
  ip inet,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);

COMMENT ON TABLE public.audit_log_crmecoup IS
  'Append-only audit log, particionado por mes. Retencao 365 dias via DROP PARTITION. LGPD compliant. Ref: WL-21-04 / RESEARCH 2.2.';

-- Indices (propagados automaticamente pra cada particao nova)
CREATE INDEX IF NOT EXISTS idx_audit_log_org_created
  ON public.audit_log_crmecoup (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_table_record
  ON public.audit_log_crmecoup (table_name, record_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_user_id
  ON public.audit_log_crmecoup (user_id) WHERE user_id IS NOT NULL;

-- ========================================================================
-- RLS (append-only via USING (false) em UPDATE/DELETE)
-- ========================================================================
ALTER TABLE public.audit_log_crmecoup ENABLE ROW LEVEL SECURITY;

-- SELECT por org (padrao canonico RESEARCH 2.1)
DROP POLICY IF EXISTS audit_log_select_org ON public.audit_log_crmecoup;
CREATE POLICY audit_log_select_org
  ON public.audit_log_crmecoup
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (org_id = (SELECT get_current_org_id()));

-- Super admin ve tudo (policy SEPARADA -- padrao canonico RESEARCH 3.3)
DROP POLICY IF EXISTS audit_log_select_super_admin ON public.audit_log_crmecoup;
CREATE POLICY audit_log_select_super_admin
  ON public.audit_log_crmecoup
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()));

-- INSERT: authenticated nunca INSERT direto. Service role bypassa RLS.
-- Trigger usa SECURITY DEFINER pra conseguir escrever mesmo de contexto user.
DROP POLICY IF EXISTS audit_log_no_insert_users ON public.audit_log_crmecoup;
CREATE POLICY audit_log_no_insert_users
  ON public.audit_log_crmecoup
  FOR INSERT
  TO authenticated
  WITH CHECK (false);

-- UPDATE BLOQUEADO (RESEARCH 2.2 item 3 -- append-only enforcement)
DROP POLICY IF EXISTS audit_log_no_update ON public.audit_log_crmecoup;
CREATE POLICY audit_log_no_update
  ON public.audit_log_crmecoup
  FOR UPDATE
  TO authenticated
  USING (false);

-- DELETE BLOQUEADO
DROP POLICY IF EXISTS audit_log_no_delete ON public.audit_log_crmecoup;
CREATE POLICY audit_log_no_delete
  ON public.audit_log_crmecoup
  FOR DELETE
  TO authenticated
  USING (false);

COMMENT ON POLICY audit_log_select_org ON public.audit_log_crmecoup IS
  'Phase 21-04: tenant isolation. User ve apenas rows da sua org.';
COMMENT ON POLICY audit_log_select_super_admin ON public.audit_log_crmecoup IS
  'Phase 21-04: super admin ve todas as rows de todas as orgs.';
COMMENT ON POLICY audit_log_no_update ON public.audit_log_crmecoup IS
  'Phase 21-04: append-only enforcement -- UPDATE bloqueado pra authenticated.';
COMMENT ON POLICY audit_log_no_delete ON public.audit_log_crmecoup IS
  'Phase 21-04: append-only enforcement -- DELETE bloqueado pra authenticated (retencao via DROP PARTITION).';

-- ========================================================================
-- FUNCAO DE TRIGGER: audit_log_write()
-- ========================================================================
-- Responsabilidades:
--   * Extrair org_id do NEW (INSERT/UPDATE) ou OLD (DELETE)
--   * Em UPDATE, calcular diff minimo (apenas campos modificados)
--     -- RESEARCH 2.2 item 7: reduz tamanho 5-10x
--   * Em DELETE, preservar old_data completo
--   * Em INSERT, armazenar row completo em diff_json
--   * user_id vem de auth.uid() quando disponivel
--   * Se nenhum campo mudou em UPDATE, nao loga (evita ruido)
--   * EXCEPTION handler: trigger NUNCA bloqueia a operacao original
-- SECURITY DEFINER: permite INSERT no audit_log mesmo quando user nao tem
--   permissao direta (RLS INSERT policy e WITH CHECK false).
-- search_path fixo: mitiga function search path hijacking.

CREATE OR REPLACE FUNCTION public.audit_log_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org_id uuid;
  v_user_id uuid;
  v_record_id text;
  v_diff jsonb;
  v_old jsonb;
  v_new jsonb;
  v_key text;
BEGIN
  -- Envelope defensivo: trigger de audit NUNCA bloqueia operacao principal
  BEGIN
    -- Extract org_id e record_id do row certo
    IF TG_OP = 'DELETE' THEN
      v_org_id := (row_to_json(OLD.*)::jsonb->>'org_id')::uuid;
      v_record_id := (row_to_json(OLD.*)::jsonb->>'id');
    ELSE
      v_org_id := (row_to_json(NEW.*)::jsonb->>'org_id')::uuid;
      v_record_id := (row_to_json(NEW.*)::jsonb->>'id');
    END IF;

    -- org_id obrigatorio pra auditar (tabelas globais nao sao auditadas aqui)
    IF v_org_id IS NULL THEN
      RETURN COALESCE(NEW, OLD);
    END IF;

    -- user_id via auth.uid() (pode nao existir em contextos sistema)
    BEGIN
      v_user_id := auth.uid();
    EXCEPTION WHEN OTHERS THEN
      v_user_id := NULL;
    END;

    -- Build diff conforme operacao
    IF TG_OP = 'INSERT' THEN
      v_diff := row_to_json(NEW.*)::jsonb;
      v_old := NULL;
    ELSIF TG_OP = 'DELETE' THEN
      v_diff := '{}'::jsonb;
      v_old := row_to_json(OLD.*)::jsonb;
    ELSE -- UPDATE
      v_old := row_to_json(OLD.*)::jsonb;
      v_new := row_to_json(NEW.*)::jsonb;
      v_diff := '{}'::jsonb;

      FOR v_key IN SELECT jsonb_object_keys(v_new) LOOP
        IF v_new->v_key IS DISTINCT FROM v_old->v_key THEN
          v_diff := v_diff || jsonb_build_object(
            v_key,
            jsonb_build_object('from', v_old->v_key, 'to', v_new->v_key)
          );
        END IF;
      END LOOP;

      -- Se nenhum campo mudou (AFTER UPDATE sem diff real), nao logar
      IF v_diff = '{}'::jsonb THEN
        RETURN NEW;
      END IF;

      -- Em UPDATE diff ja tem from/to -- old_data fica NULL
      v_old := NULL;
    END IF;

    -- Insert no audit_log (bypassa RLS via SECURITY DEFINER)
    INSERT INTO public.audit_log_crmecoup (
      org_id, user_id, action, table_name, record_id,
      diff_json, old_data, created_at
    ) VALUES (
      v_org_id, v_user_id, TG_OP, TG_TABLE_NAME, v_record_id,
      v_diff, v_old, now()
    );

  EXCEPTION WHEN OTHERS THEN
    -- NUNCA bloqueia operacao principal. Log warning e segue.
    RAISE WARNING 'audit_log_write trigger falhou em %.%: %',
                  TG_TABLE_NAME, TG_OP, SQLERRM;
  END;

  RETURN COALESCE(NEW, OLD);
END;
$$;

COMMENT ON FUNCTION public.audit_log_write() IS
  'Trigger generico pra auditar INSERT/UPDATE/DELETE. Calcula diff minimo (so campos modificados em UPDATE). Envelope defensivo: nunca bloqueia operacao principal. Ref: WL-21-04 / RESEARCH 2.2.';

GRANT EXECUTE ON FUNCTION public.audit_log_write() TO authenticated;
GRANT EXECUTE ON FUNCTION public.audit_log_write() TO service_role;

-- ========================================================================
-- POST-CHECK FAIL-FAST
-- ========================================================================
-- Valida que tudo foi aplicado corretamente. Se falhar, RAISE EXCEPTION
-- causa ROLLBACK automatico -- nada entra em prod.

DO $$
DECLARE
  v_relkind char;
  v_rls_enabled boolean;
  v_policy_count int;
  v_fn_exists boolean;
BEGIN
  -- 1. Tabela e particionada
  SELECT relkind INTO v_relkind
    FROM pg_class WHERE relname = 'audit_log_crmecoup' AND relnamespace = 'public'::regnamespace;
  IF v_relkind IS DISTINCT FROM 'p' THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: audit_log_crmecoup.relkind = % (esperado p)', v_relkind;
  END IF;

  -- 2. RLS habilitada
  SELECT relrowsecurity INTO v_rls_enabled
    FROM pg_class WHERE relname = 'audit_log_crmecoup' AND relnamespace = 'public'::regnamespace;
  IF NOT v_rls_enabled THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: RLS nao habilitada em audit_log_crmecoup';
  END IF;

  -- 3. 5 policies criadas (select_org, select_super_admin, no_insert_users, no_update, no_delete)
  SELECT count(*) INTO v_policy_count
    FROM pg_policies WHERE tablename = 'audit_log_crmecoup' AND schemaname = 'public';
  IF v_policy_count < 5 THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: audit_log_crmecoup tem % policies (esperado >= 5)', v_policy_count;
  END IF;

  -- 4. Funcao audit_log_write() existe
  SELECT EXISTS(SELECT 1 FROM pg_proc WHERE proname = 'audit_log_write' AND pronamespace = 'public'::regnamespace)
    INTO v_fn_exists;
  IF NOT v_fn_exists THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: funcao audit_log_write() nao criada';
  END IF;

  RAISE NOTICE 'POST-CHECK OK: tabela particionada, RLS on, % policies, funcao criada', v_policy_count;
END $$;

COMMIT;
