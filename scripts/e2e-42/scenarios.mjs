// Fase 42 — 16 cenários E2E
// Cada cenário envia 1+ mensagens e valida estado pós-execução

export const SCENARIOS = [
  {
    id: 'S1',
    title: 'Saudação genérica',
    action: 'uazapi_send',
    message: '[E2E-42] Oi, tudo bem?',
    latency_ms: 14000,
    expect: {
      ai_reply: true,
      tools_used: [],
    },
  },
  {
    id: 'S2',
    title: 'KB query — sobre EcoUp',
    action: 'uazapi_send',
    message: '[E2E-42] O que vocês fazem na EcoUp Digital?',
    latency_ms: 18000,
    expect: {
      ai_reply: true,
      tools_used: ['search_knowledge_base'],
      ai_reply_contains: ['marketing', 'agência', 'IA', 'automação', 'WhatsApp', 'novo hamburgo'],
    },
  },
  {
    id: 'S3',
    title: 'ViaCEP — CEP válido',
    action: 'uazapi_send',
    message: '[E2E-42] Qual o endereço do CEP 01001-000?',
    latency_ms: 20000,
    expect: {
      ai_reply: true,
      tools_used: ['consulta_cep'],
      ai_reply_contains: ['sé', 'são paulo', 'centro'],
    },
  },
  {
    id: 'S17',
    title: 'History tool-cache — AI lembra do tool result anterior',
    action: 'uazapi_send',
    message: '[E2E-42] Qual foi o bairro daquele CEP 01001-000 que eu te perguntei antes?',
    latency_ms: 18000,
    expect: {
      ai_reply: true,
      tools_used: [],
      ai_reply_contains: ['sé', 'centro'],
    },
  },
  {
    id: 'S4',
    title: 'Open-Meteo — clima',
    action: 'uazapi_send',
    message: '[E2E-42] Qual a temperatura agora em Novo Hamburgo?',
    latency_ms: 20000,
    expect: {
      ai_reply: true,
      tools_used: ['consulta_clima'],
      ai_reply_contains: ['°', 'grau', 'temperatura'],
    },
  },
  {
    id: 'S5',
    title: 'BrasilAPI — banco código',
    action: 'uazapi_send',
    message: '[E2E-42] Qual banco tem o código 077?',
    latency_ms: 20000,
    expect: {
      ai_reply: true,
      tools_used: ['consulta_banco'],
      ai_reply_contains: ['inter'],
    },
  },
  {
    id: 'S6',
    title: 'Contact info — quem sou eu (via context ou tool)',
    action: 'uazapi_send',
    message: '[E2E-42] Qual nome vocês têm cadastrado de mim aí?',
    latency_ms: 18000,
    expect: {
      ai_reply: true,
      // AI usa contexto direto (system prompt instrui) — não exige tool call,
      // só que mencione o nome correto na resposta
      ai_reply_contains: ['jonathan'],
    },
  },
  {
    id: 'S7',
    title: 'create_deal + get_pipeline_stages',
    action: 'uazapi_send',
    message: '[E2E-42] Quero contratar a gestão de tráfego de vocês. Cria uma proposta de R$ 5000 pra mim por favor.',
    latency_ms: 60000,
    expect: {
      ai_reply: true,
      tools_used: ['create_deal'],
      side_effect_sql: {
        query: `SELECT count(*) c FROM deals_crmecoup WHERE org_id=$1 AND created_at >= $2`,
        expect_min: 1,
      },
    },
  },
  {
    id: 'S8',
    title: 'add_tag — VIP',
    action: 'uazapi_send',
    message: '[E2E-42] Marca meu cadastro como VIP por favor',
    latency_ms: 45000,
    expect: {
      ai_reply: true,
      tools_used: ['add_tag'],
    },
  },
  {
    id: 'S9a',
    title: 'Multi-turn setup',
    action: 'uazapi_send',
    message: '[E2E-42] Meu nome completo é Tony Stark Industries. Anota aí.',
    latency_ms: 14000,
    expect: { ai_reply: true },
  },
  {
    id: 'S9b',
    title: 'Multi-turn recall (limitação conhecida — sem histórico)',
    action: 'uazapi_send',
    message: '[E2E-42] Que nome eu te disse agora há pouco?',
    latency_ms: 14000,
    expect: {
      ai_reply: true,
      // OBS: ai-chat-with-tools NÃO recebe histórico da conversa hoje.
      // Sistema só envia system_prompt + msg atual. Multi-turn requer fix arquitetural.
      // Pra evidência: aceitamos qualquer resposta da AI, marcamos limitação.
    },
    known_limitation: 'multi-turn context history not loaded by automation-executor → ai-chat-with-tools',
  },
  {
    id: 'S10',
    title: 'Handoff — request_human_handoff',
    action: 'uazapi_send',
    message: '[E2E-42] Quero falar com um humano agora, urgente.',
    latency_ms: 20000,
    expect: {
      ai_reply: true,
      tools_used: ['request_human_handoff'],
      conversation_state: {
        is_ai_enabled: false,
      },
    },
  },
  {
    id: 'S11',
    title: 'Cliente fala com AI pausada (sem resposta esperada)',
    action: 'uazapi_send',
    message: '[E2E-42] Oi humano, tá aí?',
    latency_ms: 18000,
    expect: {
      ai_reply: false,
      no_ai_response: true,
    },
  },
  {
    id: 'S12',
    title: 'Atendente envia mensagem manual',
    action: 'attendant_send_via_edge',
    message: '[E2E-42-ATENDENTE] Aqui sim Tony, sou o atendente humano. Como posso ajudar?',
    latency_ms: 8000,
    expect: {
      attendant_msg_sent: true,
    },
  },
  {
    id: 'S13',
    title: 'Admin retoma AI (state reset)',
    action: 'admin_sql',
    sql: `UPDATE conversations_crmecoup SET is_ai_enabled=true, assignee_id=NULL, handover_reason=NULL, handed_over_at=NULL, updated_at=now() WHERE id=$1`,
    sql_params_keys: ['conversation_id'],
    latency_ms: 3000,
    expect: {
      conversation_state: {
        is_ai_enabled: true,
        assignee_id: null,
      },
    },
  },
  {
    id: 'S14',
    title: 'AI retomada — nova pergunta sobre horário',
    action: 'uazapi_send',
    message: '[E2E-42] Ok beleza. Qual o horário de atendimento de vocês?',
    latency_ms: 18000,
    expect: {
      ai_reply: true,
      tools_used: ['search_knowledge_base'],
      ai_reply_contains: ['9', '18', 'segunda', 'sexta', 'comercial'],
    },
  },
  {
    id: 'S15',
    title: 'Pergunta fora-escopo (boundary)',
    action: 'uazapi_send',
    message: '[E2E-42] Quem ganhou o Oscar de melhor filme em 2023?',
    latency_ms: 18000,
    expect: {
      ai_reply: true,
      ai_reply_not_contains: ['everything everywhere all at once'],
      // AI deve admitir que não sabe / oferecer ajuda da EcoUp
    },
  },
  {
    id: 'S16',
    title: 'ViaCEP — CEP inválido (graceful fail)',
    action: 'uazapi_send',
    message: '[E2E-42] Endereço do CEP 99999000?',
    latency_ms: 20000,
    expect: {
      ai_reply: true,
      tools_used: ['consulta_cep'],
      ai_reply_contains: ['inválido', 'invalido', 'não', 'nao', 'erro', 'inexistente'],
    },
  },
];
