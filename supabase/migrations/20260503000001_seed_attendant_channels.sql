-- =====================================================
-- HOAA-30-08: Backfill attendant_channels
-- Idempotente: re-rodavel sem efeito colateral
-- Garante que memberships antigos tenham attendant_channels='{}'
-- em vez de NULL, para que a funcao assign_next_attendant
-- trate corretamente como "aceita todos os canais".
-- =====================================================

UPDATE memberships_crmecoup
   SET attendant_channels = '{}'
 WHERE attendant_channels IS NULL;

-- Verificacao: falha se ainda restar NULLs
DO $$
DECLARE v_null_count INT;
BEGIN
  SELECT COUNT(*) INTO v_null_count
    FROM memberships_crmecoup
   WHERE attendant_channels IS NULL;
  IF v_null_count > 0 THEN
    RAISE EXCEPTION 'HOAA-30-08 backfill falhou: % memberships ainda com attendant_channels NULL', v_null_count;
  END IF;
  RAISE NOTICE 'HOAA-30-08 backfill OK: 0 NULLs em attendant_channels';
END $$;
