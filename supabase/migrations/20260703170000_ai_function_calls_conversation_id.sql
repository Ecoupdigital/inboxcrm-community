-- Fase 90: vazamento de contexto cross-conversa no histórico do ai_chat.
--
-- O automation-executor reconstruía tool_calls do histórico buscando em
-- ai_function_calls_crmecoup por org + janela temporal, SEM filtrar por conversa.
-- Tool calls de conversas paralelas da mesma org vazavam pro contexto de outra
-- conversa (caso real 2026-07-03: deal do atleta Kaio criado no contato errado
-- e nome "Lucas" de outra conversa alucinado na conversa do Fábio Pereira).
--
-- Esta migration adiciona a coluna conversation_id para o filtro correto.
-- Linhas antigas ficam NULL e passam a ser EXCLUÍDAS do histórico (seguro:
-- melhor sem tool history do que com tool history de outra conversa).

ALTER TABLE public.ai_function_calls_crmecoup
  ADD COLUMN IF NOT EXISTS conversation_id uuid
    REFERENCES public.conversations_crmecoup(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_ai_function_calls_conversation
  ON public.ai_function_calls_crmecoup (conversation_id, started_at);
