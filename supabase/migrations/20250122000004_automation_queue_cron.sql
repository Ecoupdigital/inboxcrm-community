-- =====================================================
-- AUTOMATION QUEUE CRON JOB
-- Migration: 20250122000004_automation_queue_cron.sql
-- Description: Configura cron job para processar fila de automações
-- =====================================================

-- =====================================================
-- 1. INSTALAR EXTENSÃO PG_NET (se não estiver instalada)
-- =====================================================
CREATE EXTENSION IF NOT EXISTS pg_net;

-- =====================================================
-- 2. FUNÇÃO PARA CHAMAR EDGE FUNCTION VIA HTTP
-- =====================================================
CREATE OR REPLACE FUNCTION process_automation_queue_via_http()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_supabase_url TEXT;
  v_service_key TEXT;
  v_request_id BIGINT;
BEGIN
  -- Obter variáveis de ambiente (ajuste conforme sua configuração)
  v_supabase_url := current_setting('app.settings.supabase_url', true);
  v_service_key := current_setting('app.settings.service_role_key', true);

  -- Se não configurado via settings, usar valores padrão do projeto
  IF v_supabase_url IS NULL THEN
    v_supabase_url := 'https://YOUR_PROJECT_REF.supabase.co';
  END IF;

  -- Chamar Edge Function via pg_net
  SELECT INTO v_request_id net.http_post(
    url := v_supabase_url || '/functions/v1/automation-process-queue',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_service_key
    ),
    body := '{}'::jsonb
  );

  -- Log do request
  RAISE NOTICE 'Automation queue processor triggered - request_id: %', v_request_id;
END;
$$;

-- =====================================================
-- 3. CONFIGURAR PG_CRON (se disponível)
-- =====================================================
-- Nota: pg_cron pode não estar disponível em todos os planos do Supabase
-- Se estiver disponível, descomente as linhas abaixo:

-- CREATE EXTENSION IF NOT EXISTS pg_cron;

-- -- Processar fila a cada 30 segundos
-- SELECT cron.schedule(
--   'process-automation-queue',
--   '*/30 * * * * *', -- A cada 30 segundos
--   'SELECT process_automation_queue_via_http()'
-- );

-- =====================================================
-- 4. ALTERNATIVA: TRIGGER DIRETO (Para processamento imediato)
-- =====================================================
-- Esta função processa a fila imediatamente quando uma execução é criada
-- Útil para testes ou quando pg_cron não está disponível

CREATE OR REPLACE FUNCTION process_automation_queue_immediately()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Apenas para execuções pendentes
  IF NEW.status = 'pending' THEN
    -- Tentar chamar a Edge Function via pg_net
    PERFORM process_automation_queue_via_http();
  END IF;

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    -- Se falhar, apenas logar e retornar (não bloquear a inserção)
    RAISE WARNING 'Failed to trigger automation queue processor: %', SQLERRM;
    RETURN NEW;
END;
$$;

-- Criar trigger para processamento imediato
DROP TRIGGER IF EXISTS trigger_process_automation_queue ON automation_executions_crmecoup;
CREATE TRIGGER trigger_process_automation_queue
  AFTER INSERT ON automation_executions_crmecoup
  FOR EACH ROW
  WHEN (NEW.status = 'pending')
  EXECUTE FUNCTION process_automation_queue_immediately();

-- =====================================================
-- 5. FUNÇÃO ALTERNATIVA: Processar diretamente no banco
-- =====================================================
-- Esta função processa a fila SEM chamar Edge Function
-- Útil para testes locais ou quando Edge Functions não estão disponíveis

CREATE OR REPLACE FUNCTION process_pending_automations_direct()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_execution RECORD;
  v_count INTEGER := 0;
  v_automation RECORD;
BEGIN
  -- Buscar execuções pendentes
  FOR v_execution IN
    SELECT id, automation_id, trigger_data, context_data
    FROM automation_executions_crmecoup
    WHERE status = 'pending'
    ORDER BY started_at ASC
    LIMIT 10
  LOOP
    -- Buscar dados da automação
    SELECT * INTO v_automation
    FROM automations_crmecoup
    WHERE id = v_execution.automation_id;

    IF v_automation.is_active THEN
      -- Atualizar para running
      UPDATE automation_executions_crmecoup
      SET status = 'running', started_at = NOW()
      WHERE id = v_execution.id;

      -- Aqui você pode adicionar lógica de processamento inline
      -- ou manter chamada para Edge Function

      v_count := v_count + 1;
    ELSE
      -- Cancelar se automação não está ativa
      UPDATE automation_executions_crmecoup
      SET status = 'cancelled', completed_at = NOW()
      WHERE id = v_execution.id;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'processed', v_count
  );
END;
$$;

-- =====================================================
-- 6. COMENTÁRIOS
-- =====================================================
COMMENT ON FUNCTION process_automation_queue_via_http IS
  'Chama a Edge Function automation-process-queue via HTTP usando pg_net';

COMMENT ON FUNCTION process_automation_queue_immediately IS
  'Trigger que processa fila de automações imediatamente quando uma execução é criada';

COMMENT ON FUNCTION process_pending_automations_direct IS
  'Processa automações pendentes diretamente no banco (fallback sem Edge Function)';

-- =====================================================
-- 7. INSTRUÇÕES
-- =====================================================
-- Para ativar processamento automático:
--
-- OPÇÃO 1 (Recomendado - se pg_cron disponível):
-- Descomente as linhas 31-37 acima
--
-- OPÇÃO 2 (Imediato via trigger):
-- Já está ativo! O trigger process_automation_queue_immediately
-- vai processar a fila automaticamente quando uma execução é criada
--
-- OPÇÃO 3 (Manual):
-- Chame periodicamente via cron externo ou API:
-- POST https://[PROJECT-REF].supabase.co/functions/v1/automation-process-queue
--
-- OPÇÃO 4 (Teste manual no SQL):
-- SELECT process_automation_queue_via_http();
-- ou
-- SELECT process_pending_automations_direct();
