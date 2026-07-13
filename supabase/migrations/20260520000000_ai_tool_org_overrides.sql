-- =============================================================================
-- Fase 46-02: Override mechanism preventivo para system tools globais
-- Opcao A: tabela ai_tool_org_overrides_crmecoup + patch resolve_agent_tools
--
-- Contexto: backup point-in-time nao disponivel no momento da fase 46.
-- Implementando override PREVENTIVAMENTE (worst-case) para que qualquer
-- customizacao per-org que existia pré-43 possa ser restaurada via INSERT
-- nessa tabela sem precisar de redeploy.
--
-- Nenhuma edge function precisa ser re-deployada — so SQL.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Tabela de overrides per-org
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_tool_org_overrides_crmecoup (
  id                          uuid        NOT NULL DEFAULT gen_random_uuid(),
  org_id                      uuid        NOT NULL
    REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  tool_name                   text        NOT NULL,
  -- Override opcional de descricao (NULL = usar global)
  description_override        text,
  -- Override opcional de parameters_schema (NULL = usar global)
  parameters_schema_override  jsonb,
  -- Se true, a tool fica invisivel pra essa org (mesmo que seja global)
  is_disabled                 boolean     NOT NULL DEFAULT false,
  -- Motivo do override / disable (auditoria)
  reason                      text,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ai_tool_org_overrides_crmecoup_pkey PRIMARY KEY (id),
  CONSTRAINT ai_tool_org_overrides_org_tool_uq UNIQUE (org_id, tool_name)
);

COMMENT ON TABLE ai_tool_org_overrides_crmecoup IS
  'Customizacoes per-org de system tools globais. Introducido em fase 46-02.
   resolve_agent_tools aplica COALESCE(override, global) antes de retornar.';

COMMENT ON COLUMN ai_tool_org_overrides_crmecoup.is_disabled IS
  'Se true, a tool e filtrada fora do resultado de resolve_agent_tools para essa org.';

COMMENT ON COLUMN ai_tool_org_overrides_crmecoup.reason IS
  'Texto livre de justificativa. Util para auditoria manual e rollback.';

-- ---------------------------------------------------------------------------
-- 2. Index para performance no LEFT JOIN do resolve_agent_tools
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_ai_tool_overrides_org_name
  ON ai_tool_org_overrides_crmecoup (org_id, tool_name);

-- ---------------------------------------------------------------------------
-- 3. Trigger updated_at automatico
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION touch_ai_tool_org_overrides_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ai_tool_overrides_updated_at
  ON ai_tool_org_overrides_crmecoup;

CREATE TRIGGER trg_ai_tool_overrides_updated_at
  BEFORE UPDATE ON ai_tool_org_overrides_crmecoup
  FOR EACH ROW EXECUTE FUNCTION touch_ai_tool_org_overrides_updated_at();

-- ---------------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------------
ALTER TABLE ai_tool_org_overrides_crmecoup ENABLE ROW LEVEL SECURITY;

-- Membros podem visualizar overrides da propria org
DROP POLICY IF EXISTS "Members view own org overrides" ON ai_tool_org_overrides_crmecoup;
CREATE POLICY "Members view own org overrides"
  ON ai_tool_org_overrides_crmecoup
  FOR SELECT
  USING (
    org_id IN (
      SELECT m.org_id
      FROM memberships_crmecoup m
      WHERE m.user_id = auth.uid()
    )
  );

-- Owner e Administrator podem gerenciar overrides da propria org
DROP POLICY IF EXISTS "Admins manage own org overrides" ON ai_tool_org_overrides_crmecoup;
CREATE POLICY "Admins manage own org overrides"
  ON ai_tool_org_overrides_crmecoup
  FOR ALL
  USING (
    org_id IN (
      SELECT m.org_id
      FROM memberships_crmecoup m
      WHERE m.user_id = auth.uid()
        AND m.role IN ('Owner', 'Administrator')
    )
  )
  WITH CHECK (
    org_id IN (
      SELECT m.org_id
      FROM memberships_crmecoup m
      WHERE m.user_id = auth.uid()
        AND m.role IN ('Owner', 'Administrator')
    )
  );

-- Super admin tem acesso total (politica permissiva complementar)
DROP POLICY IF EXISTS "Super admin full access overrides" ON ai_tool_org_overrides_crmecoup;
CREATE POLICY "Super admin full access overrides"
  ON ai_tool_org_overrides_crmecoup
  FOR ALL
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. Patch resolve_agent_tools com LEFT JOIN no override table
--    Logica: COALESCE(override, global) em description e parameters_schema.
--    Se is_disabled=true na override, a tool eh filtrada fora.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_agent_tools(
  p_org_id        uuid,
  p_agent_name    text,
  p_enabled_tools text[] DEFAULT NULL::text[]
)
RETURNS TABLE(
  tool_name             text,
  tool_description      text,
  tool_parameters_schema jsonb,
  tool_category         text,
  source_agent          text,
  is_custom             boolean
)
LANGUAGE plpgsql
AS $function$
DECLARE
  v_agent_tools         TEXT[];
  v_inherited_agent_name TEXT;
BEGIN
  -- 1. Carregar enabled_tools do agente (ou usar override de parametro)
  SELECT a.enabled_tools INTO v_agent_tools
  FROM ai_agents_crmecoup a
  WHERE a.org_id = p_org_id AND a.agent_name = p_agent_name;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF p_enabled_tools IS NOT NULL THEN
    v_agent_tools := p_enabled_tools;
  END IF;

  -- 2. SYSTEM TOOLS (per-org + globais) com override aplicado
  --    LEFT JOIN em ai_tool_org_overrides_crmecoup:
  --    - COALESCE(override.description, global.description)
  --    - COALESCE(override.parameters_schema, global.parameters_schema)
  --    - Filtra is_disabled=true (tool desativada para essa org)
  RETURN QUERY
  SELECT
    t.name,
    COALESCE(o.description_override, t.description)          AS tool_description,
    COALESCE(o.parameters_schema_override, t.parameters_schema) AS tool_parameters_schema,
    t.category,
    'self'::TEXT,
    false
  FROM ai_tools_crmecoup t
  LEFT JOIN ai_tool_org_overrides_crmecoup o
    ON o.org_id = p_org_id AND o.tool_name = t.name
  WHERE (t.org_id = p_org_id OR t.org_id IS NULL)
    AND t.is_active = true
    AND COALESCE(o.is_disabled, false) = false
    AND (v_agent_tools = '{}' OR v_agent_tools IS NULL OR t.name = ANY(v_agent_tools));

  -- 3. CUSTOM TOOLS (so per-org, sem override — customizacao ja e per-org)
  RETURN QUERY
  SELECT
    ct.name,
    ct.description::TEXT,
    ct.input_schema,
    ct.category,
    'self'::TEXT,
    true
  FROM custom_ai_tools_crmecoup ct
  WHERE ct.org_id = p_org_id
    AND ct.is_active = true
    AND (v_agent_tools = '{}' OR v_agent_tools IS NULL OR ct.name = ANY(v_agent_tools));

  -- 4. TOOLS HERDADAS de secondary agents
  FOR v_inherited_agent_name IN
    SELECT secondary_agent_name
    FROM ai_agent_inheritance_crmecoup
    WHERE org_id = p_org_id AND primary_agent_name = p_agent_name
  LOOP
    -- System tools herdadas (com override)
    RETURN QUERY
    SELECT
      t.name,
      COALESCE(o.description_override, t.description)            AS tool_description,
      COALESCE(o.parameters_schema_override, t.parameters_schema) AS tool_parameters_schema,
      t.category,
      v_inherited_agent_name::TEXT,
      false
    FROM ai_tools_crmecoup t
    LEFT JOIN ai_tool_org_overrides_crmecoup o
      ON o.org_id = p_org_id AND o.tool_name = t.name
    WHERE (t.org_id = p_org_id OR t.org_id IS NULL)
      AND t.is_active = true
      AND COALESCE(o.is_disabled, false) = false
      AND t.name = ANY(
        SELECT unnest(sa.enabled_tools)
        FROM ai_agents_crmecoup sa
        WHERE sa.org_id = p_org_id AND sa.agent_name = v_inherited_agent_name
      );

    -- Custom tools herdadas
    RETURN QUERY
    SELECT
      ct.name,
      ct.description::TEXT,
      ct.input_schema,
      ct.category,
      v_inherited_agent_name::TEXT,
      true
    FROM custom_ai_tools_crmecoup ct
    WHERE ct.org_id = p_org_id
      AND ct.is_active = true
      AND ct.name = ANY(
        SELECT unnest(sa.enabled_tools)
        FROM ai_agents_crmecoup sa
        WHERE sa.org_id = p_org_id AND sa.agent_name = v_inherited_agent_name
      );
  END LOOP;
END;
$function$;

COMMIT;
