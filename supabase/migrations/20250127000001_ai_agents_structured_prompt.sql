-- Migration: Add structured prompt fields to AI Agents
-- Separates system_prompt into: role, persona, skills, constraints
-- Inspired by Uchat AI Hub architecture

-- Add new columns for structured prompt
ALTER TABLE ai_agents_crmecoup
ADD COLUMN IF NOT EXISTS agent_role TEXT,
ADD COLUMN IF NOT EXISTS agent_persona TEXT,
ADD COLUMN IF NOT EXISTS agent_skills TEXT[], -- Array of skills
ADD COLUMN IF NOT EXISTS agent_constraints TEXT[]; -- Array of constraints

-- Add comment explaining the fields
COMMENT ON COLUMN ai_agents_crmecoup.agent_role IS 'Defines the specific role/function the agent should assume (e.g., "You are a professional appointment scheduler")';
COMMENT ON COLUMN ai_agents_crmecoup.agent_persona IS 'Defines personality and communication style (e.g., "You are friendly, professional, and empathetic")';
COMMENT ON COLUMN ai_agents_crmecoup.agent_skills IS 'List of capabilities the agent can perform (e.g., ["Collect user information", "Schedule appointments"])';
COMMENT ON COLUMN ai_agents_crmecoup.agent_constraints IS 'List of restrictions/limitations (e.g., ["Do not ask for credit card", "Do not use medical jargon"])';

-- Note: system_prompt is kept for backward compatibility and as fallback
-- If role/persona/skills/constraints are provided, they take precedence
-- If not provided, system_prompt is used directly

-- Function to build system_prompt from structured fields
CREATE OR REPLACE FUNCTION build_system_prompt(
  p_role TEXT,
  p_persona TEXT,
  p_skills TEXT[],
  p_constraints TEXT[],
  p_fallback_system_prompt TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  v_prompt TEXT := '';
  v_skill TEXT;
  v_constraint TEXT;
BEGIN
  -- If no structured fields provided, return fallback
  IF p_role IS NULL AND p_persona IS NULL AND (p_skills IS NULL OR array_length(p_skills, 1) IS NULL) THEN
    RETURN p_fallback_system_prompt;
  END IF;

  -- Build structured prompt
  IF p_role IS NOT NULL THEN
    v_prompt := v_prompt || p_role || E'\n\n';
  END IF;

  IF p_persona IS NOT NULL THEN
    v_prompt := v_prompt || '**Persona:**' || E'\n' || p_persona || E'\n\n';
  END IF;

  IF p_skills IS NOT NULL AND array_length(p_skills, 1) > 0 THEN
    v_prompt := v_prompt || '**Skills:**' || E'\n';
    FOREACH v_skill IN ARRAY p_skills LOOP
      v_prompt := v_prompt || '- ' || v_skill || E'\n';
    END LOOP;
    v_prompt := v_prompt || E'\n';
  END IF;

  IF p_constraints IS NOT NULL AND array_length(p_constraints, 1) > 0 THEN
    v_prompt := v_prompt || '**Constraints:**' || E'\n';
    FOREACH v_constraint IN ARRAY p_constraints LOOP
      v_prompt := v_prompt || '- ' || v_constraint || E'\n';
    END LOOP;
  END IF;

  RETURN TRIM(v_prompt);
END;
$$;

-- Add comment to function
COMMENT ON FUNCTION build_system_prompt IS 'Builds a complete system prompt from structured fields (role, persona, skills, constraints). Falls back to system_prompt if structured fields are not provided.';

-- Example usage:
-- SELECT build_system_prompt(
--   'You are a professional sales agent',
--   'You are friendly, persuasive, and empathetic',
--   ARRAY['Identify customer needs', 'Present solutions', 'Close deals'],
--   ARRAY['Never be aggressive', 'Do not make unrealistic promises'],
--   'You are a helpful assistant'
-- );
