-- Migration: 20260613150001_fix_retry_media_cron
-- Criado em: 2026-06-12
-- Razão: cron job 'retry-media-download' (jobid 23) usava
--        Authorization: Bearer || current_setting('supabase.service_role_key')
--        — parâmetro inexistente em PROD → 100% failed (288/dia, zero succeeded).
--        Fix: recriar o job com o padrão do projeto (x-cron-secret via vault.decrypted_secrets),
--        igual a campaigns-process-tick e boosts-process-tick.
--
-- Nota: Se jobid 23 ainda existir (pre-aplicação desta migration), ele é removido pelo
--       primeiro SELECT cron.unschedule. Se já foi removido (migration aplicada em PROD
--       manualmente), a migration é idempotente via SELECT cron.unschedule que retorna false
--       sem erro se não existir.

DO $$
BEGIN
  -- Remover job antigo (por nome — seguro, idempotente)
  PERFORM cron.unschedule('retry-media-download');

  -- Recriar com padrão correto (x-cron-secret do vault)
  PERFORM cron.schedule(
    'retry-media-download',
    '*/5 * * * *',
    $cmd$
      SELECT net.http_post(
        url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/retry-media-download',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 120000
      );
    $cmd$
  );
END;
$$;
