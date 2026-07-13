-- =========================================================
-- FIX BUG CRÍTICO de billing: quota de ESTOQUE resetava todo mês
-- =========================================================
-- check_org_quota particionava o contador por MÊS (to_char(now(),'YYYY-MM')),
-- mas as métricas que passam por ele (contacts, channels) são de ESTOQUE
-- (total acumulado, igual ao limite do plano: ex. "2000 contatos"). Resultado:
-- no dia 1 de cada mês o contador zerava enquanto os contatos reais persistiam,
-- então a org ultrapassava o limite contratado toda virada de mês sem aviso/overage.
--
-- DECISÃO DO DONO (AskUserQuestion 2026-06-15): SOFT ENFORCE — nunca bloquear.
-- Apenas registrar uso preciso + warnings (80% e 100%) para cobrança de overage.
-- Não surpreender/travar cliente pagante que já está acima do limite por causa do bug.
--
-- Mudanças:
--  1. check_org_quota: período fixo 'TOTAL' (estoque cumulativo, não mensal);
--     REMOVE o hard-block (RAISE EXCEPTION); registra warning 80% e 100%.
--  2. Backfill: colapsa as linhas per-month de contacts/channels num único 'TOTAL'
--     = contagem VIVA real (ground truth, drift-proof).
--  3. Decrement de contacts passa a usar 'TOTAL'; adiciona decrement de channels.
--
-- Envolto em transação: o backfill é destrutivo (DELETE + reinsert), então é
-- tudo-ou-nada (não deixa estado parcial se falhar no meio).

BEGIN;

-- ---------------------------------------------------------
-- 1. check_org_quota — cumulativo + soft (sem block)
-- ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_org_quota(
  p_org_id uuid,
  p_metric text,
  p_delta int DEFAULT 1
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_plan_id uuid;
  v_limit bigint;
  v_new_value bigint;
  -- Estoque cumulativo: chave fixa, NÃO particionada por mês (era a causa do bug).
  v_period char(7) := 'TOTAL';
BEGIN
  SELECT plan_id INTO v_plan_id FROM public.organizations_crmecoup WHERE id = p_org_id;
  IF v_plan_id IS NULL THEN
    -- Org sem plano (platform root, ou pre-seed) -- não enforce.
    RETURN;
  END IF;

  SELECT (limits_jsonb->>p_metric)::bigint INTO v_limit
    FROM public.plans_ecoup WHERE id = v_plan_id;

  -- Registra o uso SEMPRE (visibility/overage), no período cumulativo 'TOTAL'.
  INSERT INTO public.usage_counters_crmecoup(org_id, period, metric, value, limit_snapshot, last_updated)
  VALUES (p_org_id, v_period, p_metric, GREATEST(0, p_delta), v_limit, now())
  ON CONFLICT (org_id, period, metric)
  DO UPDATE SET
    value = GREATEST(0, usage_counters_crmecoup.value + EXCLUDED.value),
    limit_snapshot = COALESCE(EXCLUDED.limit_snapshot, usage_counters_crmecoup.limit_snapshot),
    last_updated = now()
  RETURNING value INTO v_new_value;

  -- Limite NULL = ilimitado: sem warning, sem block.
  IF v_limit IS NULL OR v_limit <= 0 THEN
    RETURN;
  END IF;

  -- SOFT ENFORCE (decisão do dono): NUNCA bloqueia. Só registra warning p/ overage.
  -- Warning 80% (idempotente; atualiza current_value no conflito).
  IF v_new_value * 100.0 / v_limit >= 80 THEN
    INSERT INTO public.quota_warnings_crmecoup(org_id, metric, period, current_value, limit_value, threshold_percent)
    VALUES (p_org_id, p_metric, v_period, v_new_value, v_limit, 80)
    ON CONFLICT (org_id, metric, period, threshold_percent)
    DO UPDATE SET current_value = EXCLUDED.current_value, limit_value = EXCLUDED.limit_value;
  END IF;

  -- Warning 100% (acima do limite contratado) -> sinaliza overage a cobrar.
  IF v_new_value > v_limit THEN
    INSERT INTO public.quota_warnings_crmecoup(org_id, metric, period, current_value, limit_value, threshold_percent)
    VALUES (p_org_id, p_metric, v_period, v_new_value, v_limit, 100)
    ON CONFLICT (org_id, metric, period, threshold_percent)
    DO UPDATE SET current_value = EXCLUDED.current_value, limit_value = EXCLUDED.limit_value;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.check_org_quota(uuid, text, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_org_quota(uuid, text, int) TO authenticated, service_role;

COMMENT ON FUNCTION public.check_org_quota(uuid, text, int) IS
  'Soft enforce (2026-06-15): registra uso cumulativo (period=TOTAL) + warnings 80%/100%. NÃO bloqueia (decisão do dono). Corrige bug de reset mensal de métrica de estoque.';

-- ---------------------------------------------------------
-- 2. Backfill: colapsa per-month -> 'TOTAL' = contagem viva real
-- ---------------------------------------------------------
-- Remove as linhas per-month furadas de contacts/channels e reconstrói do ground truth.
DELETE FROM public.usage_counters_crmecoup WHERE metric IN ('contacts', 'channels');

INSERT INTO public.usage_counters_crmecoup (org_id, period, metric, value, last_updated)
SELECT org_id, 'TOTAL', 'contacts', count(*), now()
FROM public.contacts_crmecoup
GROUP BY org_id
ON CONFLICT (org_id, period, metric) DO UPDATE SET value = EXCLUDED.value, last_updated = now();

INSERT INTO public.usage_counters_crmecoup (org_id, period, metric, value, last_updated)
SELECT org_id, 'TOTAL', 'channels', count(*), now()
FROM public.channels_crmecoup
GROUP BY org_id
ON CONFLICT (org_id, period, metric) DO UPDATE SET value = EXCLUDED.value, last_updated = now();

-- Warnings antigos (per-month) ficam órfãos; limpa os de contacts/channels p/ recalcular sob 'TOTAL'.
DELETE FROM public.quota_warnings_crmecoup WHERE metric IN ('contacts', 'channels');

-- ---------------------------------------------------------
-- 3. Decrement triggers usam 'TOTAL' (estoque)
-- ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_contacts_quota_decrement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.usage_counters_crmecoup
  SET value = GREATEST(0, value - 1), last_updated = now()
  WHERE org_id = OLD.org_id AND metric = 'contacts' AND period = 'TOTAL';
  RETURN OLD;
END $$;

-- channels: faltava decrement (só crescia). Espelha o de contacts p/ manter o estoque preciso.
CREATE OR REPLACE FUNCTION public.fn_channels_quota_decrement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.usage_counters_crmecoup
  SET value = GREATEST(0, value - 1), last_updated = now()
  WHERE org_id = OLD.org_id AND metric = 'channels' AND period = 'TOTAL';
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS trg_channels_quota_decrement ON public.channels_crmecoup;
CREATE TRIGGER trg_channels_quota_decrement
  AFTER DELETE ON public.channels_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.fn_channels_quota_decrement();

COMMENT ON FUNCTION public.fn_contacts_quota_decrement IS
  'Decrementa usage_counters contacts (period=TOTAL) ao deletar. Soft enforce 2026-06-15.';
COMMENT ON FUNCTION public.fn_channels_quota_decrement IS
  'Decrementa usage_counters channels (period=TOTAL) ao deletar. Soft enforce 2026-06-15.';

-- period MISTO (intencional): contacts/channels = 'TOTAL' (estoque cumulativo);
-- storage_bytes/client_count = 'YYYY-MM' (atualizados por cron). NÃO assumir period
-- uniforme nem filtrar por mês ao ler contacts/channels (causaria o bug de novo).
COMMENT ON TABLE public.usage_counters_crmecoup IS
  'Contadores de uso por org+metric. period MISTO: contacts/channels=TOTAL (estoque cumulativo, soft-enforce 2026-06-15), storage_bytes/client_count=YYYY-MM (fluxo, cron). Não filtrar contacts/channels por mês.';

COMMIT;
