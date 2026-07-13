-- Fase 68-02: campaign_messages_crmecoup nunca foi populada pelo motor real
-- O motor de campanhas (f63+) usa messages_crmecoup.campaign_id diretamente.
-- Pre-check: abortar se houver dados (nao deve haver)
DO $$
DECLARE v_count int;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'campaign_messages_crmecoup'
  ) THEN
    SELECT count(*) INTO v_count FROM campaign_messages_crmecoup;
    IF v_count > 0 THEN
      RAISE EXCEPTION 'campaign_messages_crmecoup tem % linhas; investigar antes de dropar', v_count;
    END IF;
  END IF;
END $$;

DROP TABLE IF EXISTS campaign_messages_crmecoup CASCADE;
