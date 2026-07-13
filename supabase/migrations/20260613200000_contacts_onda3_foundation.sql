-- Migration: 20260613200000_contacts_onda3_foundation
-- Fase 72 Plano 01: Base de banco da onda 3 (Contatos)
-- Tudo ADITIVO e backward-compat: nenhum contato/tag existente e destruido.
--
-- Blocos:
--   1. pg_trgm + indices GIN trigram em contacts_crmecoup
--   2. normalize_phone_e164(text) — funcao IMMUTABLE, padrao Brasil (DDI 55)
--   3. search_contacts — RPC paginada com trigram + filtros
--   4. merge_contacts — RPC transacional que reaponta FKs antes de deletar
--   5. import_contacts_batch_v2 — v1 intacta; v2 adiciona strategy + dedup_key
--   6. backfill idempotente de tags (attributes_json.tags → contact_tags_crmecoup)
--      com DISABLE/ENABLE TRIGGER automation_trigger_tag_added para zero automacao real
-- ============================================================================

-- ============================================================================
-- BLOCO 1: extensao pg_trgm + indices GIN para busca ILIKE acelerada
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Indice GIN trigram em nome para busca por similaridade/ILIKE
CREATE INDEX IF NOT EXISTS idx_contacts_name_trgm
  ON public.contacts_crmecoup USING gin (name gin_trgm_ops);

-- Indice GIN trigram em email
CREATE INDEX IF NOT EXISTS idx_contacts_email_trgm
  ON public.contacts_crmecoup USING gin (email gin_trgm_ops);

-- Indice GIN trigram em phone
CREATE INDEX IF NOT EXISTS idx_contacts_phone_trgm
  ON public.contacts_crmecoup USING gin (phone gin_trgm_ops);

-- Indice de ordenacao estavel para paginacao (org_id, data, id)
CREATE INDEX IF NOT EXISTS idx_contacts_org_created
  ON public.contacts_crmecoup (org_id, created_at DESC, id DESC);

-- ============================================================================
-- BLOCO 2: normalize_phone_e164 — normalizador de telefone para formato E.164
-- Heuristica BR-first: numeros com 10/11 digitos recebem DDI 55.
-- Numeros ja com DDI (12-13 digitos iniciando com 55) passam intactos.
-- Numeros internacionais com outro DDI (>= 11 digitos, nao comecam com 55) passam intactos.
-- Retorna SÓ digitos (sem '+'): consistente com o formato atual da coluna phone.
-- IMMUTABLE: seguro para indices e chamadas repetidas.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.normalize_phone_e164(
  p_raw        text,
  p_default_ddi text DEFAULT '55'
)
RETURNS text
LANGUAGE plpgsql IMMUTABLE
AS $$
DECLARE
  d text;
BEGIN
  IF p_raw IS NULL THEN RETURN NULL; END IF;
  d := regexp_replace(p_raw, '\D', '', 'g');   -- so digitos
  IF d = '' THEN RETURN NULL; END IF;

  -- Ja tem DDI 55 + 10/11 digitos nacionais (12 ou 13 total) → mantém
  IF length(d) IN (12, 13) AND left(d, 2) = p_default_ddi THEN
    RETURN d;
  END IF;

  -- Nacional BR sem DDI: 10 (fixo) ou 11 (celular) digitos → prefixa DDI
  IF length(d) IN (10, 11) THEN
    RETURN p_default_ddi || d;
  END IF;

  -- Internacional com outro DDI (>= 11 dig, nao comeca com 55) → mantém como veio
  RETURN d;
END;
$$;

-- ============================================================================
-- BLOCO 3: search_contacts — busca server-side paginada com trigram e filtros
-- SECURITY DEFINER para enxergar contact_tags (RLS GUC) sem depender de sessao;
-- a checagem manual de user_has_org_access + filtro org_id = p_org_id garante isolamento.
-- Retorna: { total: bigint, rows: jsonb[] }
-- ============================================================================

CREATE OR REPLACE FUNCTION public.search_contacts(
  p_org_id         uuid,
  p_search         text        DEFAULT NULL,
  p_limit          int         DEFAULT 50,
  p_offset         int         DEFAULT 0,
  p_tag_ids        uuid[]      DEFAULT NULL,
  p_source         text        DEFAULT NULL,
  p_created_after  timestamptz DEFAULT NULL,
  p_created_before timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_rows   jsonb;
  v_total  bigint;
  v_digits text := NULLIF(regexp_replace(COALESCE(p_search, ''), '\D', '', 'g'), '');
BEGIN
  -- Verificacao de acesso antes de qualquer dado.
  -- auth.uid() IS NULL = service_role (sem sessao JWT) → bypass de autorizacao.
  -- auth.uid() IS NOT NULL = usuario autenticado → verificar acesso normal.
  IF auth.uid() IS NOT NULL AND NOT public.user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  WITH base AS (
    SELECT c.*
    FROM public.contacts_crmecoup c
    WHERE c.org_id = p_org_id
      AND (
        p_search IS NULL OR p_search = ''
        OR c.name  ILIKE '%' || p_search || '%'
        OR c.email ILIKE '%' || p_search || '%'
        OR (v_digits IS NOT NULL
            AND regexp_replace(COALESCE(c.phone, ''), '\D', '', 'g') ILIKE '%' || v_digits || '%')
        OR (c.attributes_json ->> 'company') ILIKE '%' || p_search || '%'
      )
      AND (p_source IS NULL
           OR c.attributes_json ->> 'source' = p_source)
      AND (p_created_after  IS NULL OR c.created_at >= p_created_after)
      AND (p_created_before IS NULL OR c.created_at <= p_created_before)
      AND (
        p_tag_ids IS NULL
        OR EXISTS (
          SELECT 1 FROM public.contact_tags_crmecoup ct
          WHERE ct.contact_id = c.id AND ct.tag_id = ANY(p_tag_ids)
        )
      )
  )
  SELECT
    (SELECT count(*) FROM base),
    COALESCE(
      (
        SELECT jsonb_agg(to_jsonb(b) ORDER BY b.created_at DESC, b.id DESC)
        FROM (
          SELECT * FROM base
          ORDER BY created_at DESC, id DESC
          LIMIT  GREATEST(p_limit,  1)
          OFFSET GREATEST(p_offset, 0)
        ) b
      ),
      '[]'::jsonb
    )
  INTO v_total, v_rows;

  RETURN jsonb_build_object('total', v_total, 'rows', v_rows);
END;
$$;

GRANT EXECUTE ON FUNCTION public.search_contacts(uuid, text, int, int, uuid[], text, timestamptz, timestamptz)
  TO authenticated, service_role;

-- ============================================================================
-- BLOCO 4: merge_contacts — merge transacional de contatos duplicados
-- Reaponta TODAS as FKs para p_keep_id antes de deletar p_remove_id.
-- Tabelas com PK/UNIQUE colidivel (contact_tags, interactions) sao tratadas
-- com NOT EXISTS para evitar violacao de constraint.
-- SECURITY DEFINER com checagem manual de user_has_org_access.
-- Retorna: { merged_into: uuid, removed: uuid }
-- ============================================================================

CREATE OR REPLACE FUNCTION public.merge_contacts(
  p_org_id    uuid,
  p_keep_id   uuid,
  p_remove_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_keep   contacts_crmecoup%ROWTYPE;
  v_remove contacts_crmecoup%ROWTYPE;
BEGIN
  -- auth.uid() IS NULL = service_role → bypass de autorizacao
  -- auth.uid() IS NOT NULL = usuario autenticado → verificar acesso
  IF auth.uid() IS NOT NULL AND NOT public.user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_keep_id = p_remove_id THEN
    RAISE EXCEPTION 'keep e remove iguais';
  END IF;

  SELECT * INTO v_keep
  FROM contacts_crmecoup
  WHERE id = p_keep_id AND org_id = p_org_id;

  SELECT * INTO v_remove
  FROM contacts_crmecoup
  WHERE id = p_remove_id AND org_id = p_org_id;

  IF v_keep.id IS NULL OR v_remove.id IS NULL THEN
    RAISE EXCEPTION 'contato nao encontrado na org';
  END IF;

  -- FKs simples (sem UNIQUE colidivel entre keep e remove)
  UPDATE conversations_crmecoup
    SET contact_id = p_keep_id
    WHERE contact_id = p_remove_id AND org_id = p_org_id;

  UPDATE deals_crmecoup
    SET contact_id = p_keep_id
    WHERE contact_id = p_remove_id AND org_id = p_org_id;

  UPDATE messages_crmecoup
    SET contact_id = p_keep_id
    WHERE contact_id = p_remove_id;

  -- contact_tags: PK (contact_id, tag_id) — mover so as que keep ainda nao tem
  UPDATE contact_tags_crmecoup ct
    SET contact_id = p_keep_id
    WHERE ct.contact_id = p_remove_id
      AND NOT EXISTS (
        SELECT 1 FROM contact_tags_crmecoup k
        WHERE k.contact_id = p_keep_id AND k.tag_id = ct.tag_id
      );
  -- Deletar sobras (tags que keep ja tinha)
  DELETE FROM contact_tags_crmecoup
    WHERE contact_id = p_remove_id;

  -- interactions: UNIQUE (contact_id, interaction_type, occurred_at) — mover sem colidir
  UPDATE interactions_crmecoup i
    SET contact_id = p_keep_id
    WHERE i.contact_id = p_remove_id AND i.org_id = p_org_id
      AND NOT EXISTS (
        SELECT 1 FROM interactions_crmecoup k
        WHERE k.contact_id      = p_keep_id
          AND k.interaction_type = i.interaction_type
          AND k.occurred_at      = i.occurred_at
      );
  DELETE FROM interactions_crmecoup
    WHERE contact_id = p_remove_id AND org_id = p_org_id;

  -- Merge raso de attributes_json: keep tem prioridade (remove preenche so o que keep nao tem)
  UPDATE contacts_crmecoup
    SET
      attributes_json = COALESCE(v_remove.attributes_json, '{}'::jsonb)
                     || COALESCE(v_keep.attributes_json,   '{}'::jsonb),
      email      = COALESCE(v_keep.email, v_remove.email),
      phone      = COALESCE(v_keep.phone, v_remove.phone),
      updated_at = now()
    WHERE id = p_keep_id;

  DELETE FROM contacts_crmecoup
    WHERE id = p_remove_id AND org_id = p_org_id;

  RETURN jsonb_build_object('merged_into', p_keep_id, 'removed', p_remove_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.merge_contacts(uuid, uuid, uuid)
  TO authenticated, service_role;

-- ============================================================================
-- BLOCO 5: import_contacts_batch_v2 — import com strategy + dedup_key + rejected[]
-- A v1 (import_contacts_batch) NAO foi removida (Contacts.tsx ainda a chama).
-- Novas features: p_strategy (skip|update|replace) e p_dedup_key (phone|email).
-- Normaliza phone via normalize_phone_e164 e email via lower().
-- Retorna: { inserted, updated, skipped, errors, rejected: [{row_index, reason}] }
-- ============================================================================

CREATE OR REPLACE FUNCTION public.import_contacts_batch_v2(
  rows       jsonb,
  p_strategy text DEFAULT 'update',
  p_dedup_key text DEFAULT 'phone'
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
AS $$
DECLARE
  v_row      jsonb;
  v_idx      int  := -1;
  v_org_id   uuid;
  v_phone    text;
  v_email    text;
  v_name     text;
  v_attrs    jsonb;
  v_existing uuid;
  v_inserted int    := 0;
  v_updated  int    := 0;
  v_skipped  int    := 0;
  v_errors   int    := 0;
  v_rejected jsonb  := '[]'::jsonb;
BEGIN
  IF p_strategy NOT IN ('skip', 'update', 'replace') THEN
    RAISE EXCEPTION 'strategy invalida: use skip, update ou replace';
  END IF;
  IF p_dedup_key NOT IN ('phone', 'email') THEN
    RAISE EXCEPTION 'dedup_key invalida: use phone ou email';
  END IF;

  FOR v_row IN SELECT jsonb_array_elements(rows) LOOP
    v_idx := v_idx + 1;
    BEGIN
      v_org_id := (v_row ->> 'org_id')::uuid;
      v_name   := NULLIF(TRIM(v_row ->> 'name'),  '');
      v_email  := lower(NULLIF(TRIM(v_row ->> 'email'), ''));
      v_phone  := public.normalize_phone_e164(NULLIF(TRIM(v_row ->> 'phone'), ''));
      v_attrs  := COALESCE((v_row ->> 'attributes_json')::jsonb, '{}'::jsonb);

      IF v_org_id IS NULL THEN
        v_errors   := v_errors + 1;
        v_rejected := v_rejected || jsonb_build_object(
          'row_index', v_idx, 'reason', 'org_id ausente'
        );
        CONTINUE;
      END IF;

      IF v_name IS NULL AND v_email IS NULL AND v_phone IS NULL THEN
        v_errors   := v_errors + 1;
        v_rejected := v_rejected || jsonb_build_object(
          'row_index', v_idx, 'reason', 'sem nome, email ou telefone'
        );
        CONTINUE;
      END IF;

      -- Localizar existente pela chave de dedup
      v_existing := NULL;
      IF p_dedup_key = 'phone' AND v_phone IS NOT NULL THEN
        SELECT id INTO v_existing
        FROM contacts_crmecoup
        WHERE org_id = v_org_id AND phone = v_phone
        LIMIT 1;
      ELSIF p_dedup_key = 'email' AND v_email IS NOT NULL THEN
        SELECT id INTO v_existing
        FROM contacts_crmecoup
        WHERE org_id = v_org_id AND lower(email) = v_email
        LIMIT 1;
      END IF;

      IF v_existing IS NOT NULL THEN
        IF p_strategy = 'skip' THEN
          v_skipped := v_skipped + 1;

        ELSIF p_strategy = 'replace' THEN
          UPDATE contacts_crmecoup
            SET name           = v_name,
                email          = COALESCE(v_email, email),
                phone          = COALESCE(v_phone, phone),
                attributes_json = v_attrs,
                updated_at     = now()
            WHERE id = v_existing;
          v_updated := v_updated + 1;

        ELSE  -- 'update': merge raso, keep ganha prioridade nos campos existentes
          UPDATE contacts_crmecoup
            SET name            = COALESCE(v_name,  name),
                email           = COALESCE(v_email, email),
                phone           = COALESCE(v_phone, phone),
                attributes_json = attributes_json || v_attrs,
                updated_at      = now()
            WHERE id = v_existing;
          v_updated := v_updated + 1;
        END IF;

      ELSE
        INSERT INTO contacts_crmecoup (org_id, name, email, phone, attributes_json)
          VALUES (v_org_id, v_name, v_email, v_phone, v_attrs);
        v_inserted := v_inserted + 1;
      END IF;

    EXCEPTION WHEN OTHERS THEN
      v_errors   := v_errors + 1;
      v_rejected := v_rejected || jsonb_build_object(
        'row_index', v_idx, 'reason', SQLERRM
      );
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'inserted', v_inserted,
    'updated',  v_updated,
    'skipped',  v_skipped,
    'errors',   v_errors,
    'rejected', v_rejected
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.import_contacts_batch_v2(jsonb, text, text)
  TO authenticated, service_role;

-- ============================================================================
-- BLOCO 6: BACKFILL IDEMPOTENTE de tags
-- Cada string em attributes_json.tags de cada contato vira:
--   (a) uma linha em tags_crmecoup (dedup por org_id, name — ON CONFLICT DO NOTHING)
--   (b) uma linha em contact_tags_crmecoup (dedup por PK (contact_id, tag_id))
-- attributes_json.tags NAO e removido (mantem como sombra durante a transicao).
-- A troca de leituras vem atras da flag contacts_unified_tags (plano 72-04).
--
-- CRITICO: o INSERT em contact_tags_crmecoup dispara o trigger
-- automation_trigger_tag_added que pode enfileirar automacoes reais (tag_added).
-- MITIGACAO OBRIGATORIA: desabilitar o trigger ANTES do INSERT em massa e
-- re-habilitar DEPOIS — garantido no mesmo bloco de transacao.
-- ============================================================================

-- 6-PRE: desabilitar trigger de automacao para zero efeito colateral no backfill
ALTER TABLE public.contact_tags_crmecoup DISABLE TRIGGER automation_trigger_tag_added;

-- 6a: criar tags faltantes a partir das strings em attributes_json.tags
--     Usa lower(btrim(tag)) para normalizar — mas insere com o nome original (btrim)
--     para preservar a capitalização da primeira entrada.
INSERT INTO public.tags_crmecoup (org_id, name, color)
SELECT DISTINCT
  c.org_id,
  btrim(t.tag) AS name,
  '#3b82f6'
FROM public.contacts_crmecoup c
CROSS JOIN LATERAL jsonb_array_elements_text(
  CASE
    WHEN jsonb_typeof(c.attributes_json -> 'tags') = 'array'
    THEN c.attributes_json -> 'tags'
    ELSE '[]'::jsonb
  END
) AS t(tag)
WHERE btrim(t.tag) <> ''
ON CONFLICT (org_id, name) DO NOTHING;

-- 6b: criar vinculos contato <-> tag (join case-insensitive no nome)
INSERT INTO public.contact_tags_crmecoup (contact_id, tag_id, org_id)
SELECT DISTINCT
  c.id,
  tg.id,
  c.org_id
FROM public.contacts_crmecoup c
CROSS JOIN LATERAL jsonb_array_elements_text(
  CASE
    WHEN jsonb_typeof(c.attributes_json -> 'tags') = 'array'
    THEN c.attributes_json -> 'tags'
    ELSE '[]'::jsonb
  END
) AS t(tag)
JOIN public.tags_crmecoup tg
  ON tg.org_id = c.org_id
 AND lower(tg.name) = lower(btrim(t.tag))
WHERE btrim(t.tag) <> ''
ON CONFLICT (contact_id, tag_id) DO NOTHING;

-- 6-POS: re-habilitar trigger GARANTIDO (mesmo se o INSERT acima nao gerou linhas)
ALTER TABLE public.contact_tags_crmecoup ENABLE TRIGGER automation_trigger_tag_added;

-- ============================================================================
-- FIM DA MIGRATION
-- Verificacoes pos-apply (rodar no psql para confirmar):
--   SELECT extname FROM pg_extension WHERE extname='pg_trgm';
--   SELECT indexname FROM pg_indexes WHERE tablename='contacts_crmecoup' AND indexname LIKE '%trgm%';
--   SELECT normalize_phone_e164('(51) 99999-9999');     -- espera: 5551999999999
--   SELECT (search_contacts('73573550-87a5-4edf-bda7-ca656e8a9570') -> 'total');
--   SELECT tgenabled FROM pg_trigger WHERE tgname='automation_trigger_tag_added';  -- espera: 'O' (enabled)
-- ============================================================================
