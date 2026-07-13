-- Migration: 20260613150000_import_contacts_batch_rpc
-- Criado em: 2026-06-12
-- Razão: upsert via PostgREST com onConflict:'org_id,phone' falha (42P10) porque o índice
--        UNIQUE de (org_id,phone) é PARCIAL (WHERE phone IS NOT NULL AND phone <> '').
--        PostgREST não emite o predicado, então Postgres não consegue inferir o arbiter.
--        Solução: RPC SECURITY INVOKER que usa INSERT ... ON CONFLICT (...) WHERE <predicado>
--        explicitamente, contornando a limitação do PostgREST.

CREATE OR REPLACE FUNCTION import_contacts_batch(rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_org_id       uuid;
  v_row          jsonb;
  v_phone        text;
  v_name         text;
  v_email        text;
  v_external_id  text;
  v_attrs        jsonb;
  v_existing_id  uuid;
  v_inserted     integer := 0;
  v_updated      integer := 0;
  v_skipped      integer := 0;
  v_errors       integer := 0;
  v_err_msgs     text[]  := ARRAY[]::text[];
BEGIN
  FOR v_row IN SELECT jsonb_array_elements(rows)
  LOOP
    BEGIN
      -- Validação básica: org_id obrigatório
      IF (v_row->>'org_id') IS NULL THEN
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;

      v_org_id      := (v_row->>'org_id')::uuid;
      v_phone       := NULLIF(TRIM(v_row->>'phone'), '');
      v_name        := NULLIF(TRIM(v_row->>'name'), '');
      v_email       := NULLIF(TRIM(v_row->>'email'), '');
      v_external_id := NULLIF(TRIM(v_row->>'external_id'), '');
      v_attrs       := COALESCE((v_row->>'attributes_json')::jsonb, '{}'::jsonb);

      IF v_phone IS NOT NULL THEN
        -- Verificar se já existe (para contagem inserted vs updated)
        SELECT id INTO v_existing_id
        FROM contacts_crmecoup
        WHERE org_id = v_org_id AND phone = v_phone
        LIMIT 1;

        -- Upsert explícito com predicado do índice parcial
        -- Isso contorna 42P10: PostgREST não infere índices parciais como arbiter
        INSERT INTO contacts_crmecoup (
          org_id, name, email, phone, external_id, attributes_json
        ) VALUES (
          v_org_id,
          v_name,
          v_email,
          v_phone,
          v_external_id,
          v_attrs
        )
        ON CONFLICT (org_id, phone) WHERE (phone IS NOT NULL AND phone <> '')
        DO UPDATE SET
          name           = COALESCE(EXCLUDED.name,        contacts_crmecoup.name),
          email          = COALESCE(EXCLUDED.email,       contacts_crmecoup.email),
          external_id    = COALESCE(EXCLUDED.external_id, contacts_crmecoup.external_id),
          attributes_json = CASE
            WHEN EXCLUDED.attributes_json IS NOT NULL AND EXCLUDED.attributes_json <> '{}'::jsonb
            THEN contacts_crmecoup.attributes_json || EXCLUDED.attributes_json
            ELSE contacts_crmecoup.attributes_json
          END,
          updated_at     = now();

        IF v_existing_id IS NOT NULL THEN
          v_updated  := v_updated  + 1;
        ELSE
          v_inserted := v_inserted + 1;
        END IF;

      ELSE
        -- Linha sem telefone: INSERT simples (dedup por phone não se aplica)
        INSERT INTO contacts_crmecoup (
          org_id, name, email, phone, external_id, attributes_json
        ) VALUES (
          v_org_id,
          v_name,
          v_email,
          v_phone,
          v_external_id,
          v_attrs
        );
        v_inserted := v_inserted + 1;
      END IF;

    EXCEPTION WHEN OTHERS THEN
      v_errors   := v_errors + 1;
      v_err_msgs := array_append(v_err_msgs, SQLERRM);
      -- Continuar processando as demais linhas
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'inserted',       v_inserted,
    'updated',        v_updated,
    'skipped',        v_skipped,
    'errors',         v_errors,
    'error_messages', to_jsonb(v_err_msgs[1:5])
  );
END;
$$;

-- Conceder execução para authenticated (usuários logados, RLS aplicada normalmente)
GRANT EXECUTE ON FUNCTION import_contacts_batch(jsonb) TO authenticated;
-- service_role para scripts de teste
GRANT EXECUTE ON FUNCTION import_contacts_batch(jsonb) TO service_role;

COMMENT ON FUNCTION import_contacts_batch(jsonb) IS
  'Importa batch de contatos com dedup por (org_id, phone). '
  'Contorna limitação do PostgREST que não infere índices UNIQUE PARCIAIS (42P10). '
  'Retorna {inserted, updated, skipped, errors, error_messages}. '
  'SECURITY INVOKER: RLS da tabela contacts_crmecoup é aplicada normalmente.';
