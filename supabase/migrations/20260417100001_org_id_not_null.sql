-- ============================================================================
-- Migration: org_id NOT NULL enforcement -- Fase 21 (Plano 21-03)
-- ============================================================================
-- 1. Inventariar tabelas *_crmecoup/*_ecoup com org_id nullable
-- 2. Backfill preferencial: derivar org_id de tabela pai (conversations.org_id
--    para messages etc) -- dados ficam corretos, nao em quarentena
-- 3. Fallback: criar org "_Quarantine (orphan rows)" via name unique (schema
--    nao tem coluna slug) e mover qualquer row residual pra la
-- 4. Aplicar ALTER COLUMN org_id SET NOT NULL
--
-- Idempotente: skip se ja NOT NULL; reutiliza quarantine existente via name match.
-- Ref: WL-21-03 / RESEARCH 3.4 (backfill antes de NOT NULL)
-- Data: 2026-04-17
--
-- Estado pre-migration (prod, 2026-04-17):
--   SELECT table_name FROM information_schema.columns
--   WHERE table_schema='public' AND column_name='org_id' AND is_nullable='YES'
--     AND (table_name LIKE '%_crmecoup' OR table_name LIKE '%_ecoup');
--   => campaigns_crmecoup, messages_crmecoup
--
--   Orphan counts pre-migration:
--     campaigns_crmecoup: 0
--     messages_crmecoup:  25  (todos com conversation.org_id resolvivel)
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_quarantine_id uuid;
  v_quarantine_name constant text := '_Quarantine (orphan rows)';
  v_backfill_from_convo int;
  v_residual_orphans int;
  v_campaigns_orphans int;

  -- Array dinamico: todas as tabelas ainda com org_id nullable apos esta migration
  v_tables text[];
  v_table text;
  v_col_exists bool;
  v_is_nullable text;
  v_still_orphan int;
BEGIN
  -- ------------------------------------------------------------------
  -- STEP 1: Idempotencia -- criar ou reutilizar quarantine org
  -- ------------------------------------------------------------------
  SELECT id INTO v_quarantine_id
  FROM public.organizations_crmecoup
  WHERE name = v_quarantine_name;

  IF v_quarantine_id IS NULL THEN
    v_quarantine_id := gen_random_uuid();
    INSERT INTO public.organizations_crmecoup (id, name, created_at, updated_at)
    VALUES (v_quarantine_id, v_quarantine_name, now(), now());
    RAISE NOTICE 'Created quarantine org: % (name=%)', v_quarantine_id, v_quarantine_name;
  ELSE
    RAISE NOTICE 'Reusing existing quarantine org: %', v_quarantine_id;
  END IF;

  -- ------------------------------------------------------------------
  -- STEP 2: BACKFILL -- messages_crmecoup via conversations_crmecoup
  -- ------------------------------------------------------------------
  -- Preferencia por backfill baseado em FK: 25 rows orfas hoje, todas com
  -- conversation.org_id valido. Evita jogar dados reais em quarentena.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='messages_crmecoup' AND column_name='org_id'
  ) THEN
    UPDATE public.messages_crmecoup m
    SET org_id = c.org_id
    FROM public.conversations_crmecoup c
    WHERE m.org_id IS NULL
      AND m.conversation_id = c.id
      AND c.org_id IS NOT NULL;
    GET DIAGNOSTICS v_backfill_from_convo = ROW_COUNT;
    RAISE NOTICE 'Backfilled % messages from conversations.org_id', v_backfill_from_convo;

    -- Residuo (conversas tambem sem org_id ou mensagens sem FK valida) -> quarentena
    UPDATE public.messages_crmecoup
    SET org_id = v_quarantine_id
    WHERE org_id IS NULL;
    GET DIAGNOSTICS v_residual_orphans = ROW_COUNT;
    IF v_residual_orphans > 0 THEN
      RAISE NOTICE 'Moved % residual orphan messages to quarantine (no resolvable conversation)', v_residual_orphans;
    END IF;
  END IF;

  -- ------------------------------------------------------------------
  -- STEP 3: BACKFILL -- campaigns_crmecoup (fallback para quarentena)
  -- ------------------------------------------------------------------
  -- Nao ha tabela pai obvia. Qualquer orphan residual (0 hoje) vai pra quarentena.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='campaigns_crmecoup' AND column_name='org_id'
  ) THEN
    UPDATE public.campaigns_crmecoup
    SET org_id = v_quarantine_id
    WHERE org_id IS NULL;
    GET DIAGNOSTICS v_campaigns_orphans = ROW_COUNT;
    IF v_campaigns_orphans > 0 THEN
      RAISE NOTICE 'Moved % orphan campaigns to quarantine', v_campaigns_orphans;
    ELSE
      RAISE NOTICE 'campaigns_crmecoup: no orphan rows';
    END IF;
  END IF;

  -- ------------------------------------------------------------------
  -- STEP 4: Coletar dinamicamente todas as tabelas alvo ainda nullable
  -- ------------------------------------------------------------------
  -- Nao hardcodear -- pegar direto do information_schema e aplicar SET NOT NULL.
  SELECT array_agg(table_name ORDER BY table_name) INTO v_tables
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND column_name = 'org_id'
    AND is_nullable = 'YES'
    AND (table_name LIKE '%\_crmecoup' ESCAPE '\' OR table_name LIKE '%\_ecoup' ESCAPE '\');

  IF v_tables IS NULL OR array_length(v_tables, 1) IS NULL THEN
    RAISE NOTICE 'No nullable org_id columns found in scope -- nothing to enforce.';
  ELSE
    RAISE NOTICE 'Tables to enforce NOT NULL org_id: %', v_tables;

    FOREACH v_table IN ARRAY v_tables LOOP
      -- Double check: coluna existe (array ja garante, mas evita surpresa)
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = v_table
          AND column_name = 'org_id'
      ) INTO v_col_exists;
      IF NOT v_col_exists THEN
        RAISE NOTICE 'SKIP: % (sem coluna org_id)', v_table;
        CONTINUE;
      END IF;

      -- Garantia final: zero nulls antes do ALTER (failsafe)
      EXECUTE format('SELECT count(*) FROM public.%I WHERE org_id IS NULL', v_table)
        INTO v_still_orphan;
      IF v_still_orphan > 0 THEN
        RAISE EXCEPTION 'ABORT: %.org_id ainda tem % rows com NULL apos backfill', v_table, v_still_orphan;
      END IF;

      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN org_id SET NOT NULL', v_table);
      RAISE NOTICE 'Applied NOT NULL on %.org_id', v_table;
    END LOOP;
  END IF;

  -- ------------------------------------------------------------------
  -- STEP 5: Post-check -- nenhuma tabela *_crmecoup/*_ecoup deve mais ter
  -- org_id nullable apos esta migration
  -- ------------------------------------------------------------------
  SELECT count(*) INTO v_still_orphan
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND column_name = 'org_id'
    AND is_nullable = 'YES'
    AND (table_name LIKE '%\_crmecoup' ESCAPE '\' OR table_name LIKE '%\_ecoup' ESCAPE '\');

  IF v_still_orphan > 0 THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: % colunas org_id ainda nullable', v_still_orphan;
  END IF;

  RAISE NOTICE 'POST-CHECK OK: todas tabelas *_crmecoup/*_ecoup tem org_id NOT NULL';
END $$;

COMMIT;
