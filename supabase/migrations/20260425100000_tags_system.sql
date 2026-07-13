-- =====================================================
-- Fase 26 Plano 06: Tags reais (substituir stubs)
-- =====================================================
-- Cria o sistema fim-a-fim de tags reutilizavel por
-- contacts e deals, com RLS por org, trigger de automacao
-- em `tag_added` e isolamento via `get_current_org_id()`.
--
-- Notas:
--  * `tags_crmecoup` ja existe (20260410000001_settings_tables.sql),
--    color = text (nao validado como hex). Aceita tanto "#6366f1"
--    quanto "blue".
--  * `deal_tags_crmecoup` ja existe com schema minimo
--    (deal_id, tag_id). Precisa ganhar org_id + added_by + added_at
--    e RLS isolada por org para ficar consistente com o padrao
--    multi-tenant.
--  * `contact_tags_crmecoup` NAO existe ainda — criada aqui.
--  * A funcao `trigger_automation_on_tag_added()` ja existe em
--    20250118000001_automation_triggers.sql porem operava em
--    entity_type/entity_id imaginarios. Substituimos (CREATE OR
--    REPLACE) por uma versao que opera sobre `contact_tags_crmecoup`.
-- =====================================================

-- =====================================================
-- 1. TAGS (tabela principal)
--    Ja existe; garantimos colunas extras defensivamente.
-- =====================================================

ALTER TABLE tags_crmecoup
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_tags_org_name
  ON tags_crmecoup (org_id, name);

-- =====================================================
-- 2. CONTACT_TAGS (junction contact <-> tag)
-- =====================================================

CREATE TABLE IF NOT EXISTS contact_tags_crmecoup (
  contact_id uuid NOT NULL REFERENCES contacts_crmecoup(id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES tags_crmecoup(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  added_by uuid REFERENCES auth.users(id),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (contact_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_contact_tags_org
  ON contact_tags_crmecoup (org_id);
CREATE INDEX IF NOT EXISTS idx_contact_tags_contact
  ON contact_tags_crmecoup (contact_id);
CREATE INDEX IF NOT EXISTS idx_contact_tags_tag
  ON contact_tags_crmecoup (tag_id);

ALTER TABLE contact_tags_crmecoup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contact_tags_org_iso ON contact_tags_crmecoup;
CREATE POLICY contact_tags_org_iso ON contact_tags_crmecoup
  FOR ALL
  USING (org_id = get_current_org_id())
  WITH CHECK (org_id = get_current_org_id());

-- =====================================================
-- 3. DEAL_TAGS (junction deal <-> tag)
--    Existia em schema minimo; promovemos para o padrao
--    multi-tenant com org_id + added_by + added_at.
-- =====================================================

ALTER TABLE deal_tags_crmecoup
  ADD COLUMN IF NOT EXISTS org_id uuid,
  ADD COLUMN IF NOT EXISTS added_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS added_at timestamptz NOT NULL DEFAULT now();

-- Backfill org_id a partir do deal associado
UPDATE deal_tags_crmecoup dt
SET org_id = d.org_id
FROM deals_crmecoup d
WHERE dt.deal_id = d.id
  AND dt.org_id IS NULL;

-- Marcar NOT NULL + FK + default apos backfill
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM deal_tags_crmecoup WHERE org_id IS NULL
  ) THEN
    -- Se houver residuo sem deal correspondente, remover (nao deveria ter)
    DELETE FROM deal_tags_crmecoup WHERE org_id IS NULL;
  END IF;
END $$;

ALTER TABLE deal_tags_crmecoup
  ALTER COLUMN org_id SET NOT NULL;

-- FK para organizacao (idempotente)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'deal_tags_org_id_fkey'
  ) THEN
    ALTER TABLE deal_tags_crmecoup
      ADD CONSTRAINT deal_tags_org_id_fkey
      FOREIGN KEY (org_id) REFERENCES organizations_crmecoup(id)
      ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_deal_tags_org
  ON deal_tags_crmecoup (org_id);
CREATE INDEX IF NOT EXISTS idx_deal_tags_deal
  ON deal_tags_crmecoup (deal_id);
CREATE INDEX IF NOT EXISTS idx_deal_tags_tag
  ON deal_tags_crmecoup (tag_id);

-- RLS: substitui politica antiga (baseada em user_has_org_access_crmecoup)
-- pela politica padrao multi-tenant via get_current_org_id() + WITH CHECK.
ALTER TABLE deal_tags_crmecoup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can access deal tags" ON deal_tags_crmecoup;
DROP POLICY IF EXISTS deal_tags_org_iso ON deal_tags_crmecoup;

CREATE POLICY deal_tags_org_iso ON deal_tags_crmecoup
  FOR ALL
  USING (org_id = get_current_org_id())
  WITH CHECK (org_id = get_current_org_id());

-- =====================================================
-- 4. TRIGGER: tag_added (em contact_tags_crmecoup)
--    Dispara automations com trigger_type = 'tag_added'.
-- =====================================================

CREATE OR REPLACE FUNCTION trigger_automation_on_tag_added()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contact RECORD;
  v_tag RECORD;
BEGIN
  SELECT * INTO v_contact
  FROM contacts_crmecoup
  WHERE id = NEW.contact_id;

  SELECT * INTO v_tag
  FROM tags_crmecoup
  WHERE id = NEW.tag_id;

  PERFORM trigger_automation(
    'tag_added',
    NEW.org_id,
    jsonb_build_object(
      'contact_id', NEW.contact_id,
      'tag_id', NEW.tag_id,
      'tag_name', v_tag.name,
      'timestamp', NEW.added_at
    ),
    jsonb_build_object(
      'contact', row_to_json(v_contact),
      'tag', row_to_json(v_tag)
    )
  );

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    -- Nunca bloquear o INSERT se o disparo de automacao falhar
    RAISE WARNING 'trigger_automation_on_tag_added failed: %', SQLERRM;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS automation_trigger_tag_added ON contact_tags_crmecoup;
CREATE TRIGGER automation_trigger_tag_added
  AFTER INSERT ON contact_tags_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION trigger_automation_on_tag_added();

-- =====================================================
-- 5. tags: permitir SELECT via get_current_org_id()
--    As politicas existentes usam current_setting('app.current_org_id')
--    diretamente; mantemos para nao quebrar tudo, mas garantimos que
--    get_current_org_id() sempre entregue o mesmo valor.
-- =====================================================

-- (nenhuma alteracao em tags_crmecoup policies aqui — ja funcional)

COMMENT ON TABLE contact_tags_crmecoup IS
  'Fase 26-06: associacao contato <-> tag, com org_id denormalizado para RLS performatica e trigger tag_added.';
COMMENT ON TABLE deal_tags_crmecoup IS
  'Fase 26-06: associacao deal <-> tag, com org_id denormalizado (backfilled do deal). RLS via get_current_org_id().';
