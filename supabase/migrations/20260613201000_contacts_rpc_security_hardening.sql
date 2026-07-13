-- Migration: 20260613201000_contacts_rpc_security_hardening
-- Fase 72 Onda 3 — Fechamento dos achados de segurança RV-001 + RV-004 do REVIEW.md
--
-- HISTORICO:
--   O orquestrador aplicou REVOKE live em prod (search_contacts, merge_contacts,
--   import_contacts_batch_v2) antes desta migration. Esta migration FORMALIZA isso,
--   aplica o guard correto nas RPCs recriadas (detecta service_role pelo claim JWT,
--   nao por uid-nulo), e estende a defesa-em-profundidade para as demais RPCs de
--   conversas que ainda tinham PUBLIC/anon EXECUTE.
--
-- BLOCOS:
--   A. REVOKE nas 3 RPCs de contatos (idempotente — live ja aplicado)
--   B. RECREAR search_contacts com guard correto (service_role detectado por JWT claim)
--   C. RECREAR merge_contacts com guard correto + reapontamento das 6 FKs faltantes (RV-002)
--   D. REVOKE nas 6 RPCs de conversas que tinham PUBLIC/anon EXECUTE
-- ============================================================================

-- ============================================================================
-- BLOCO A: REVOKE nas 3 RPCs de contatos (idempotente)
-- Live ja aplicado pelo orquestrador. Formaliza aqui para o historico de
-- migrations ficar consistente com o estado real do banco.
-- ============================================================================

REVOKE EXECUTE ON FUNCTION public.search_contacts(uuid, text, int, int, uuid[], text, timestamptz, timestamptz)
  FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.merge_contacts(uuid, uuid, uuid)
  FROM PUBLIC, anon;

-- import_contacts_batch_v2 e SECURITY INVOKER: PUBLIC default do Postgres nao
-- foi herdado neste caso (verificado: sem PUBLIC/anon nas routine_privileges).
-- REVOKE explicitamente por seguranca (idempotente mesmo se nao existir o grant).
REVOKE EXECUTE ON FUNCTION public.import_contacts_batch_v2(jsonb, text, text)
  FROM PUBLIC, anon;

-- ============================================================================
-- BLOCO B: RECREAR search_contacts com guard correto (RV-001 + RV-004)
--
-- Problema anterior: `IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(...)`
-- Isso bypassa a verificacao quando uid IS NULL — o que inclui anon E service_role.
-- Intencao era liberar service_role, mas liberou anon junto.
--
-- Correcao: detectar service_role pelo claim 'role' do JWT, nao pela ausencia de uid.
-- Fluxo:
--   - service_role (JWT claim role = 'service_role') -> autorizado sem verificar uid
--   - authenticated com acesso a org -> autorizado
--   - qualquer outro (anon, authenticated sem acesso) -> RAISE 42501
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
  v_is_service_role boolean;
BEGIN
  -- Detecta service_role pelo claim JWT (nao por uid-nulo — anon tambem e null).
  v_is_service_role := (
    current_setting('request.jwt.claims', true)::json ->> 'role' = 'service_role'
  );

  -- Rejeitar chamadores que nao sao service_role nem authenticated com acesso a org.
  IF NOT v_is_service_role THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
    IF NOT public.user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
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

COMMENT ON FUNCTION public.search_contacts IS
  'Fase 72-01 (hardening 72-05): busca paginada com trigram. Guard por JWT claim role=service_role OU authenticated com acesso a org. anon sempre recebe 42501.';

-- ============================================================================
-- BLOCO C: RECREAR merge_contacts com guard correto (RV-001 + RV-004)
--          + reapontamento das 6 FKs faltantes (RV-002)
--
-- FKs adicionadas: crm_activities, ai_conversation_history, scheduled_messages,
--                  tasks, client_payments, automation_executions
-- Todas sao UPDATE simples (sem UNIQUE colidivel entre keep e remove nessas tabelas).
-- Excecao: automation_executions usa coluna awaiting_contact_id (nao contact_id).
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
  v_is_service_role boolean;
BEGIN
  -- Detecta service_role pelo claim JWT (nao por uid-nulo — anon tambem e null).
  v_is_service_role := (
    current_setting('request.jwt.claims', true)::json ->> 'role' = 'service_role'
  );

  -- Rejeitar chamadores que nao sao service_role nem authenticated com acesso a org.
  IF NOT v_is_service_role THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
    IF NOT public.user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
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

  -- FKs adicionadas no hardening (RV-002) -----------------------------------

  -- crm_activities: ON DELETE CASCADE -> atividades de B seriam deletadas no merge.
  -- Reaponta para keep antes do DELETE.
  UPDATE crm_activities_crmecoup
    SET contact_id = p_keep_id
    WHERE contact_id = p_remove_id AND org_id = p_org_id;

  -- ai_conversation_history: ON DELETE CASCADE -> historico de IA de B seria deletado.
  UPDATE ai_conversation_history_crmecoup
    SET contact_id = p_keep_id
    WHERE contact_id = p_remove_id;

  -- scheduled_messages: ON DELETE CASCADE -> mensagens agendadas de B seriam deletadas.
  UPDATE scheduled_messages_crmecoup
    SET contact_id = p_keep_id
    WHERE contact_id = p_remove_id;

  -- tasks: ON DELETE SET NULL (nao CASCADE) -> tarefa ficaria orfao sem contato.
  -- Reaponta para keep para manter o vinculo.
  UPDATE tasks_crmecoup
    SET contact_id = p_keep_id
    WHERE contact_id = p_remove_id;

  -- client_payments: ON DELETE SET NULL -> pagamento ficaria orfao sem contato.
  UPDATE client_payments_crmecoup
    SET contact_id = p_keep_id
    WHERE contact_id = p_remove_id;

  -- automation_executions: coluna awaiting_contact_id (nao contact_id).
  -- ON DELETE CASCADE -> execucao pausada seria destruida.
  UPDATE automation_executions_crmecoup
    SET awaiting_contact_id = p_keep_id
    WHERE awaiting_contact_id = p_remove_id;

  -- Fim das FKs adicionadas -------------------------------------------------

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

COMMENT ON FUNCTION public.merge_contacts IS
  'Fase 72-01 (hardening 72-05): merge transacional de duplicados. Guard por JWT claim role=service_role OU authenticated com acesso a org. Reaponta 11 FKs (todas as referencias a contacts_crmecoup). anon sempre recebe 42501.';

-- ============================================================================
-- BLOCO D: REVOKE nas 6 RPCs de conversas com PUBLIC/anon EXECUTE
--
-- Essas RPCs sao fail-closed (get_current_org_id() retorna NULL para anon,
-- filtrando todos os dados), mas anon nao precisa de EXECUTE por principio de
-- menor privilegio. Mantem authenticated e service_role (webhook usa org_feature_enabled
-- com service_role JWT).
-- ============================================================================

-- search_conversations: SECURITY DEFINER, filtra por get_current_org_id().
REVOKE EXECUTE ON FUNCTION public.search_conversations(text, uuid, timestamptz, timestamptz, int, int)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_conversations(text, uuid, timestamptz, timestamptz, int, int)
  TO authenticated, service_role;

-- list_conversations_page: SECURITY DEFINER, sem parametros obrigatorios.
REVOKE EXECUTE ON FUNCTION public.list_conversations_page
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_conversations_page
  TO authenticated, service_role;

-- get_unread_counts: SECURITY DEFINER, filtra por get_current_org_id().
REVOKE EXECUTE ON FUNCTION public.get_unread_counts(uuid[])
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_unread_counts(uuid[])
  TO authenticated, service_role;

-- get_conversation_counts: SECURITY DEFINER, filtra por get_current_org_id().
REVOKE EXECUTE ON FUNCTION public.get_conversation_counts()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_conversation_counts()
  TO authenticated, service_role;

-- mark_conversation_read: SECURITY DEFINER. Sem uid nulo: funcao retorna vazio
-- (IF v_user IS NULL THEN RETURN), mas anon nao precisa de EXECUTE.
REVOKE EXECUTE ON FUNCTION public.mark_conversation_read(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_conversation_read(uuid)
  TO authenticated, service_role;

-- org_feature_enabled: usada por webhooks via service_role.
-- anon nao deve executar (poderia enumerar flags de qualquer org por p_org_id).
REVOKE EXECUTE ON FUNCTION public.org_feature_enabled(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_feature_enabled(uuid, text)
  TO authenticated, service_role;

-- ============================================================================
-- FIM DA MIGRATION
-- Verificacoes pos-apply (rodar no psql para confirmar):
--
-- 1. PROVA anon bloqueado:
--    curl -X POST 'https://YOUR_PROJECT_REF.supabase.co/rest/v1/rpc/search_contacts' \
--      -H 'apikey: <ANON_KEY>' -H 'Content-Type: application/json' \
--      -d '{"p_org_id":"<ORG_ID>"}' -> deve retornar 404 ou {"code":"42501",...}
--    curl -X POST '.../rpc/merge_contacts' -H 'apikey: <ANON_KEY>' \
--      -d '{"p_org_id":"<ORG_ID>","p_keep_id":"...","p_remove_id":"..."}' -> 404/42501
--
-- 2. PROVA authenticated OK:
--    mesmos curls com Authorization: Bearer <USER_JWT> -> dados da propria org
--
-- 3. PROVA service_role OK (webhook):
--    SELECT org_feature_enabled('<org_id>', 'contacts_unified_tags'); -- com service role
--
-- 4. Grants pos-apply:
--    SELECT grantee, routine_name FROM information_schema.routine_privileges
--    WHERE routine_schema='public' AND grantee IN ('PUBLIC','anon')
--      AND routine_name IN ('search_contacts','merge_contacts','import_contacts_batch_v2',
--        'search_conversations','list_conversations_page','get_unread_counts',
--        'get_conversation_counts','mark_conversation_read','org_feature_enabled');
--    -- Deve retornar 0 linhas.
-- ============================================================================
