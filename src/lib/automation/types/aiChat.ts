/**
 * Fase 44 — tipos e defaults para o node ai_chat no flow builder
 */

export interface AIChatNodeConfig {
  // Seleção do agent (AI Hub)
  agent_name: string;

  // Contexto do nó
  user_message_variable: string;  // variável de contexto que traz a msg do usuário
  save_response_to: string;       // variável onde a resposta é salva

  // Configurações de histórico
  maintain_context: boolean;      // preservar histórico da conversa
  history_messages: number;       // quantas msgs anteriores a AI vê (0 = desabilitado)

  // Envio de mensagem
  advanced_mode: boolean;         // se true, não envia automaticamente
  auto_send_message: boolean;     // se false, só salva na variável

  // Quebra de resposta longa
  split_messages: boolean;        // divide em múltiplas msgs
  max_chars_per_message: number;  // limite de chars por msg (50-4096)

  // Controles avançados do loop de tools
  enable_function_calling: boolean; // permite AI chamar tools
  max_tool_iterations: number;      // iterações máximas de tools (1-15)
  temperature: number;              // criatividade 0-2
  max_tokens: number;               // tokens máximos por resposta (50-4000)

  // Legado / compatibilidade
  advanced_mode_override?: boolean;
}

export const AI_CHAT_DEFAULT_CONFIG: AIChatNodeConfig = {
  agent_name: '',
  user_message_variable: 'user_message',
  save_response_to: 'ai_response',
  maintain_context: true,
  history_messages: 6,
  advanced_mode: false,
  auto_send_message: true,
  split_messages: false,
  max_chars_per_message: 200,
  enable_function_calling: true,
  max_tool_iterations: 5,
  temperature: 0.7,
  max_tokens: 1000,
};
