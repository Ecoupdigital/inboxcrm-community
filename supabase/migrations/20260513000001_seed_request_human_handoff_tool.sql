-- Fase 39-02: Seed built-in tool request_human_handoff em todas orgs
-- Permite AI escalar conversa pra humano via function calling.
-- Idempotente: ON CONFLICT (org_id, name) DO NOTHING.

INSERT INTO ai_tools_crmecoup (
  org_id,
  name,
  description,
  parameters_schema,
  is_system_tool,
  is_active,
  category
)
SELECT
  o.id AS org_id,
  'request_human_handoff' AS name,
  'Solicita transferência da conversa para um atendente humano. Use quando: (1) o cliente pedir atendente/humano explicitamente, (2) o cliente demonstrar frustração ou raiva, (3) a solicitação fugir do seu escopo, (4) houver risco de churn ou reclamação séria, (5) o cliente perguntar sobre pagamento/cancelamento/jurídico. NÃO use pra dúvidas que você consegue responder.' AS description,
  jsonb_build_object(
    'type', 'object',
    'properties', jsonb_build_object(
      'reason', jsonb_build_object(
        'type', 'string',
        'description', 'Motivo conciso (1 frase) em português indicando por que precisa do humano. Ex: "cliente pediu atendente", "frustração detectada", "pergunta sobre cancelamento de plano".'
      )
    ),
    'required', ARRAY['reason']
  ) AS parameters_schema,
  true AS is_system_tool,
  true AS is_active,
  'communication' AS category
FROM organizations_crmecoup o
ON CONFLICT (org_id, name) DO NOTHING;

-- Log
DO $$
DECLARE
  v_count INT;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM ai_tools_crmecoup
  WHERE name = 'request_human_handoff';
  RAISE NOTICE 'Fase 39-02: request_human_handoff seeded em % org(s)', v_count;
END $$;
