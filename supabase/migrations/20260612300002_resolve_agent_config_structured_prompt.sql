-- Fase 65-03 (IA-03/IA-08): resolve_agent_config passa a montar o system_prompt a partir
-- dos campos estruturados (Role/Persona/Skills/Constraints) via build_system_prompt
-- (funcao existente desde 20250127000001, com fallback interno pro system_prompt quando
-- os campos estruturados sao NULL/vazios → agents legados retornam EXATAMENTE o de hoje).
-- Mesma assinatura → CREATE OR REPLACE (sem drop; rpc do PostgREST inalterado).

CREATE OR REPLACE FUNCTION public.resolve_agent_config(p_org_id uuid, p_agent_name text)
 RETURNS TABLE(agent_id uuid, agent_name text, display_name text, system_prompt text, model text, temperature numeric, max_tokens integer, all_tools text[], inherited_from_agents text[])
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_agent RECORD;
  v_all_tools TEXT[] := '{}';
  v_inherited_tools TEXT[];
  v_secondary_agent TEXT;
  v_inherited_from TEXT[] := '{}';
BEGIN
  SELECT * INTO v_agent
  FROM ai_agents_crmecoup a
  WHERE a.org_id = p_org_id AND a.agent_name = p_agent_name;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agent % not found for org %', p_agent_name, p_org_id;
  END IF;

  v_all_tools := COALESCE(v_agent.enabled_tools, '{}'::text[]);

  IF v_agent.agent_type = 'primary' AND array_length(v_agent.inherits_from, 1) > 0 THEN
    FOREACH v_secondary_agent IN ARRAY v_agent.inherits_from
    LOOP
      SELECT a.enabled_tools INTO v_inherited_tools
      FROM ai_agents_crmecoup a
      WHERE a.org_id = p_org_id AND a.agent_name = v_secondary_agent;
      IF FOUND THEN
        v_all_tools := ARRAY(
          SELECT DISTINCT unnest(v_all_tools || COALESCE(v_inherited_tools, '{}'::text[]))
        );
        v_inherited_from := v_inherited_from || v_secondary_agent;
      END IF;
    END LOOP;
  END IF;

  RETURN QUERY SELECT
    v_agent.id,
    v_agent.agent_name,
    v_agent.display_name,
    build_system_prompt(
      v_agent.agent_role, v_agent.agent_persona,
      v_agent.agent_skills, v_agent.agent_constraints,
      v_agent.system_prompt
    ),
    v_agent.model,
    v_agent.temperature,
    v_agent.max_tokens,
    v_all_tools,
    v_inherited_from;
END;
$function$;
