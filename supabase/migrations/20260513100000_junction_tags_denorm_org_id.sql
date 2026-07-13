-- ============================================================================
-- Fase 36-01: Junction tags org_id denormalizado + validação cross-org
-- Issue: https://github.com/Ecoupdigital/inbox-deal-flow/issues/8
-- ============================================================================
-- Fix P2:
--   - conversation_tags_crmecoup ganha coluna org_id NOT NULL (backfill + trigger)
--   - deal_tags_crmecoup ja tem org_id, mas falta trigger validando tag.org_id == row.org_id
--   - Policies de conversation_tags atualizadas pra usar org_id direto (sem EXISTS via parent)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. conversation_tags_crmecoup: adicionar org_id
-- ----------------------------------------------------------------------------

ALTER TABLE conversation_tags_crmecoup
  ADD COLUMN IF NOT EXISTS org_id uuid;

-- Backfill via conversations
UPDATE conversation_tags_crmecoup ct
SET org_id = c.org_id
FROM conversations_crmecoup c
WHERE c.id = ct.conversation_id
  AND ct.org_id IS NULL;

-- NOT NULL
ALTER TABLE conversation_tags_crmecoup
  ALTER COLUMN org_id SET NOT NULL;

-- Index pra RLS perf
CREATE INDEX IF NOT EXISTS idx_conversation_tags_org_id
  ON conversation_tags_crmecoup(org_id);

-- ----------------------------------------------------------------------------
-- 2. Trigger: sync org_id de conversation_id em INSERT + valida tag.org_id
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.conversation_tags_sync_org_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_conv_org uuid;
  v_tag_org uuid;
BEGIN
  -- Deriva org_id da conversation se nao foi setado
  IF NEW.org_id IS NULL THEN
    SELECT org_id INTO v_conv_org
    FROM conversations_crmecoup
    WHERE id = NEW.conversation_id;

    IF v_conv_org IS NULL THEN
      RAISE EXCEPTION 'conversation % nao encontrada', NEW.conversation_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    NEW.org_id := v_conv_org;
  ELSE
    -- Confere consistência: org_id deve bater com a conversation
    SELECT org_id INTO v_conv_org
    FROM conversations_crmecoup
    WHERE id = NEW.conversation_id;

    IF v_conv_org IS NULL THEN
      RAISE EXCEPTION 'conversation % nao encontrada', NEW.conversation_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    IF v_conv_org <> NEW.org_id THEN
      RAISE EXCEPTION 'org_id mismatch: conversation_tags.org_id=% conversations.org_id=%',
        NEW.org_id, v_conv_org
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Valida que a tag pertence a mesma org
  SELECT org_id INTO v_tag_org
  FROM tags_crmecoup
  WHERE id = NEW.tag_id;

  IF v_tag_org IS NULL THEN
    RAISE EXCEPTION 'tag % nao encontrada', NEW.tag_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_tag_org <> NEW.org_id THEN
    RAISE EXCEPTION 'tag % pertence a org % e nao pode ser anexada a conversation da org %',
      NEW.tag_id, v_tag_org, NEW.org_id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_conversation_tags_sync_org_id ON conversation_tags_crmecoup;

CREATE TRIGGER trg_conversation_tags_sync_org_id
  BEFORE INSERT OR UPDATE ON conversation_tags_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.conversation_tags_sync_org_id();

-- ----------------------------------------------------------------------------
-- 3. Policies de conversation_tags: usar org_id direto
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS "Users can access conversation tags" ON conversation_tags_crmecoup;
DROP POLICY IF EXISTS conversation_tags_access ON conversation_tags_crmecoup;
DROP POLICY IF EXISTS super_admin_full_access ON conversation_tags_crmecoup;

CREATE POLICY conversation_tags_access
  ON conversation_tags_crmecoup
  FOR ALL
  TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY super_admin_full_access
  ON conversation_tags_crmecoup
  FOR ALL
  TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- ----------------------------------------------------------------------------
-- 4. deal_tags_crmecoup: trigger valida tag.org_id (org_id ja existe)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.deal_tags_validate_org_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_deal_org uuid;
  v_tag_org uuid;
BEGIN
  -- Confere consistencia: org_id deve bater com a deal
  SELECT org_id INTO v_deal_org
  FROM deals_crmecoup
  WHERE id = NEW.deal_id;

  IF v_deal_org IS NULL THEN
    RAISE EXCEPTION 'deal % nao encontrada', NEW.deal_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_deal_org <> NEW.org_id THEN
    RAISE EXCEPTION 'org_id mismatch: deal_tags.org_id=% deals.org_id=%',
      NEW.org_id, v_deal_org
      USING ERRCODE = 'check_violation';
  END IF;

  -- Valida que a tag pertence a mesma org
  SELECT org_id INTO v_tag_org
  FROM tags_crmecoup
  WHERE id = NEW.tag_id;

  IF v_tag_org IS NULL THEN
    RAISE EXCEPTION 'tag % nao encontrada', NEW.tag_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_tag_org <> NEW.org_id THEN
    RAISE EXCEPTION 'tag % pertence a org % e nao pode ser anexada a deal da org %',
      NEW.tag_id, v_tag_org, NEW.org_id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_deal_tags_validate_org_id ON deal_tags_crmecoup;

CREATE TRIGGER trg_deal_tags_validate_org_id
  BEFORE INSERT OR UPDATE ON deal_tags_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.deal_tags_validate_org_id();

-- ----------------------------------------------------------------------------
-- 5. Comments
-- ----------------------------------------------------------------------------

COMMENT ON COLUMN conversation_tags_crmecoup.org_id IS
  'Denormalizado da conversation. Sincronizado por trg_conversation_tags_sync_org_id. Fase 36-01.';

COMMENT ON FUNCTION public.conversation_tags_sync_org_id() IS
  'Sincroniza org_id de conversation_id e valida cross-org da tag. Fase 36-01.';

COMMENT ON FUNCTION public.deal_tags_validate_org_id() IS
  'Valida que tag.org_id == row.org_id == deal.org_id em deal_tags. Fase 36-01.';
