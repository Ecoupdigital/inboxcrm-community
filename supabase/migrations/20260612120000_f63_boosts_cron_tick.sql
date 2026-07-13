-- ONDA 2 / F63-04: tick do motor de boosts.
-- Aplicar APOS deploy do boosts-process (ver 63-04-PROOF.md para sequencia exata).
--
-- Cron 'boosts-process-tick': dispara 1x/min e chama boosts-process via HTTP.
-- O worker processa ate 2 boosts 'running' por tick, com budget de 50s.
-- A pausa e garantida pelo UPDATE status='paused' no boost — o RPC claim_boost_leads
-- so claima leads de boosts com status='running'.
--
-- Rollback:
--   SELECT cron.unschedule('boosts-process-tick');
-- (A function pode ficar deployada inerte, ou ser deletada com supabase functions delete boosts-process)
-- Os RPCs do 63-01 (claim_boost_leads, fail_stale_boost_leads, recount_boost_progress)
-- ficam ativos e inertes sem o cron — nao ha efeito colateral.

-- Remove job anterior se existir (idempotente)
DO $$ BEGIN
  PERFORM cron.unschedule('boosts-process-tick')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'boosts-process-tick');
EXCEPTION WHEN others THEN NULL; END $$;

-- Cria job: 1x/min, invoca boosts-process via net.http_post com x-cron-secret
SELECT cron.schedule(
  'boosts-process-tick',
  '* * * * *',
  $$
    SELECT net.http_post(
      url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/boosts-process',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
  $$
);

-- Verificacao pos-install: job deve existir e estar ativo
DO $$ DECLARE
  job_active boolean;
BEGIN
  SELECT active INTO job_active FROM cron.job WHERE jobname = 'boosts-process-tick';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ERRO: job boosts-process-tick nao foi criado';
  END IF;
  IF NOT job_active THEN
    RAISE EXCEPTION 'ERRO: job boosts-process-tick criado mas nao esta ativo';
  END IF;
  RAISE NOTICE 'OK: boosts-process-tick instalado e ativo';
END $$;
