-- Fase 43-02: System tools globais (org_id NULL)
-- Permite uma unica row de cada system tool valer pra todas orgs.
-- Migra duplicatas existentes pra global + atualiza RLS + resolve_agent_tools.

BEGIN;

-- 1. Permitir org_id NULL
ALTER TABLE ai_tools_crmecoup ALTER COLUMN org_id DROP NOT NULL;

-- 2. Reconstruir unique constraint pra aceitar NULL como global
ALTER TABLE ai_tools_crmecoup DROP CONSTRAINT IF EXISTS ai_tools_crmecoup_org_id_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS ai_tools_crmecoup_global_name_uq
  ON ai_tools_crmecoup (name)
  WHERE org_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ai_tools_crmecoup_per_org_name_uq
  ON ai_tools_crmecoup (org_id, name)
  WHERE org_id IS NOT NULL;

-- 3. Promover system tools existentes pra globais
-- Estrategia: pra cada nome distinto de system tool, pega a primeira row criada
-- como canonica e insere uma copia com org_id=NULL. Se ja existe global, no-op.
INSERT INTO ai_tools_crmecoup (
  org_id, name, description, parameters_schema,
  is_system_tool, is_active, category
)
SELECT
  NULL::uuid,
  name,
  description,
  parameters_schema,
  true,
  true,
  category
FROM (
  SELECT DISTINCT ON (name)
    name, description, parameters_schema, category, created_at
  FROM ai_tools_crmecoup
  WHERE is_system_tool = true
    AND is_active = true
    AND org_id IS NOT NULL
  ORDER BY name, created_at ASC
) canonical
ON CONFLICT DO NOTHING;

-- 4. Deletar duplicatas per-org agora que existe versao global
DELETE FROM ai_tools_crmecoup t
WHERE t.is_system_tool = true
  AND t.org_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM ai_tools_crmecoup g
    WHERE g.org_id IS NULL
      AND g.name = t.name
  );

-- 5. Atualizar RLS — SELECT em globais permitido pra todos
DROP POLICY IF EXISTS "Users can view their org tools" ON ai_tools_crmecoup;
CREATE POLICY "Users can view org or global tools"
  ON ai_tools_crmecoup
  FOR SELECT
  USING (
    org_id IS NULL
    OR org_id IN (
      SELECT m.org_id
      FROM memberships_crmecoup m
      WHERE m.user_id = auth.uid()
    )
  );

-- 6. Garantir que INSERT/UPDATE/DELETE em globais ficam restritos a super_admin
-- "Admins can manage tools" policy ja cobre per-org. Pra globais (org_id IS NULL)
-- so super_admin_full_access deve poder mexer — ja existe.
-- Adicionar guard explicito pra impedir admin de org criar/alterar globais:
DROP POLICY IF EXISTS "Admins cannot modify global tools" ON ai_tools_crmecoup;
CREATE POLICY "Admins cannot modify global tools"
  ON ai_tools_crmecoup
  AS RESTRICTIVE
  FOR ALL
  USING (
    -- org admins NAO podem mexer em globais (org_id IS NULL)
    org_id IS NOT NULL
    OR is_super_admin_crmecoup(auth.uid())
  )
  WITH CHECK (
    org_id IS NOT NULL
    OR is_super_admin_crmecoup(auth.uid())
  );

-- 7. Patch resolve_agent_tools pra aceitar tools globais
CREATE OR REPLACE FUNCTION public.resolve_agent_tools(
  p_org_id uuid,
  p_agent_name text,
  p_enabled_tools text[] DEFAULT NULL::text[]
)
RETURNS TABLE(
  tool_name text,
  tool_description text,
  tool_parameters_schema jsonb,
  tool_category text,
  source_agent text,
  is_custom boolean
)
LANGUAGE plpgsql
AS $function$
DECLARE
  v_agent_tools TEXT[];
  v_inherited_agent_name TEXT;
BEGIN
  SELECT a.enabled_tools INTO v_agent_tools
  FROM ai_agents_crmecoup a
  WHERE a.org_id = p_org_id AND a.agent_name = p_agent_name;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF p_enabled_tools IS NOT NULL THEN
    v_agent_tools := p_enabled_tools;
  END IF;

  -- 2. SYSTEM TOOLS (per-org + globais)
  RETURN QUERY
  SELECT t.name, t.description, t.parameters_schema, t.category,
         'self'::TEXT, false
  FROM ai_tools_crmecoup t
  WHERE (t.org_id = p_org_id OR t.org_id IS NULL)
    AND t.is_active = true
    AND (v_agent_tools = '{}' OR v_agent_tools IS NULL OR t.name = ANY(v_agent_tools));

  -- 3. CUSTOM TOOLS (so per-org)
  RETURN QUERY
  SELECT ct.name, ct.description::TEXT, ct.input_schema,
         ct.category, 'self'::TEXT, true
  FROM custom_ai_tools_crmecoup ct
  WHERE ct.org_id = p_org_id
    AND ct.is_active = true
    AND (v_agent_tools = '{}' OR v_agent_tools IS NULL OR ct.name = ANY(v_agent_tools));

  -- 4. Tools herdadas de secondary agents
  FOR v_inherited_agent_name IN
    SELECT secondary_agent_name
    FROM ai_agent_inheritance_crmecoup
    WHERE org_id = p_org_id AND primary_agent_name = p_agent_name
  LOOP
    RETURN QUERY
    SELECT t.name, t.description, t.parameters_schema, t.category,
           v_inherited_agent_name::TEXT, false
    FROM ai_tools_crmecoup t
    WHERE (t.org_id = p_org_id OR t.org_id IS NULL)
      AND t.is_active = true
      AND t.name = ANY(
        SELECT unnest(sa.enabled_tools)
        FROM ai_agents_crmecoup sa
        WHERE sa.org_id = p_org_id AND sa.agent_name = v_inherited_agent_name
      );

    RETURN QUERY
    SELECT ct.name, ct.description::TEXT, ct.input_schema,
           ct.category, v_inherited_agent_name::TEXT, true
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
