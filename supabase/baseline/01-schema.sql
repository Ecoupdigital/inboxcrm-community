-- ============================================================================
-- 01-schema.sql -- baseline squashed do schema `public` do PROD
-- (project ref YOUR_PROJECT_REF)
--
-- Gerado em: 2026-07-04T18:13:15Z
-- Comando: PROD_DB_URL=... bash scripts/standalone/gen-baseline.sh
--          (supabase db dump --db-url "$PROD_DB_URL" -f supabase/baseline/01-schema.sql)
-- Commit do repo no momento da geração: 06db721b
-- Corte de migrations incluído: 20260703170000_ai_function_calls_conversation_id.sql
--   (migrations com timestamp POSTERIOR a este aplicam por cima via
--   `supabase db push`, ver docs/standalone/BASELINE.md)
--
-- GERADO POR gen-baseline.sh. NÃO EDITAR NA MÃO, exceto a seção abaixo.
--
-- SANITIZAÇÕES aplicadas manualmente após a geração (ver
-- docs/standalone/BASELINE.md > "Sanitizações aplicadas" para o registro
-- completo de erro/causa/correção de cada uma):
--   (nenhuma até o momento da geração deste cabeçalho -- preenchido durante
--   o loop de correção do replay, tarefa 5 do plano 91-01)
-- ============================================================================


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE EXTENSION IF NOT EXISTS "pg_cron" WITH SCHEMA "pg_catalog";






CREATE EXTENSION IF NOT EXISTS "pg_net" WITH SCHEMA "extensions";






COMMENT ON SCHEMA "public" IS 'Sistema de Automações instalado com sucesso!';



CREATE EXTENSION IF NOT EXISTS "http" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pg_trgm" WITH SCHEMA "public";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "vector" WITH SCHEMA "public";






CREATE TYPE "public"."app_role_ecoup" AS ENUM (
    'admin',
    'funcionario'
);


ALTER TYPE "public"."app_role_ecoup" OWNER TO "postgres";


CREATE TYPE "public"."service_type_ecoup" AS ENUM (
    'monthly',
    'unique'
);


ALTER TYPE "public"."service_type_ecoup" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."activities_set_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."activities_set_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_audit_log_retention"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_deleted int;
BEGIN
  DELETE FROM public.admin_audit_log_crmecoup
   WHERE created_at < NOW() - INTERVAL '365 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted > 0 THEN
    RAISE NOTICE 'admin_audit_log_retention: deleted % rows older than 365d', v_deleted;
  END IF;
  RETURN v_deleted;
END;
$$;


ALTER FUNCTION "public"."admin_audit_log_retention"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."admin_audit_log_retention"() IS 'Fase 24-05: DELETE linhas > 365d de admin_audit_log_crmecoup. Schedulado via pg_cron admin-audit-log-retention 03:30 UTC diario.';



CREATE OR REPLACE FUNCTION "public"."admin_audit_log_sync_columns"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  -- actor_user_id <-> admin_user_id
  IF NEW.actor_user_id IS NOT NULL AND NEW.admin_user_id IS NULL THEN
    NEW.admin_user_id := NEW.actor_user_id;
  ELSIF NEW.admin_user_id IS NOT NULL AND NEW.actor_user_id IS NULL THEN
    NEW.actor_user_id := NEW.admin_user_id;
  END IF;

  -- target_org_id <-> resource_id (quando resource_type='organization' ou vazio)
  IF NEW.target_org_id IS NOT NULL THEN
    IF NEW.resource_type IS NULL OR NEW.resource_type = '' THEN
      NEW.resource_type := 'organization';
    END IF;
    IF NEW.resource_id IS NULL THEN
      NEW.resource_id := NEW.target_org_id;
    END IF;
  ELSIF NEW.resource_id IS NOT NULL
        AND (NEW.resource_type = 'organization' OR NEW.resource_type IS NULL)
        AND NEW.target_org_id IS NULL THEN
    NEW.target_org_id := NEW.resource_id;
  END IF;

  -- before_jsonb <-> old_value
  IF NEW.before_jsonb IS NOT NULL AND NEW.old_value IS NULL THEN
    NEW.old_value := NEW.before_jsonb;
  ELSIF NEW.old_value IS NOT NULL AND NEW.before_jsonb IS NULL THEN
    NEW.before_jsonb := NEW.old_value;
  END IF;

  -- after_jsonb <-> new_value
  IF NEW.after_jsonb IS NOT NULL AND NEW.new_value IS NULL THEN
    NEW.new_value := NEW.after_jsonb;
  ELSIF NEW.new_value IS NOT NULL AND NEW.after_jsonb IS NULL THEN
    NEW.after_jsonb := NEW.new_value;
  END IF;

  -- ip <-> ip_address (ambos INET, simples atribuicao bidirecional)
  IF NEW.ip IS NOT NULL AND NEW.ip_address IS NULL THEN
    NEW.ip_address := NEW.ip;
  ELSIF NEW.ip_address IS NOT NULL AND NEW.ip IS NULL THEN
    NEW.ip := NEW.ip_address;
  END IF;

  -- Garante resource_type default para insertions novas sem target
  IF TG_OP = 'INSERT' AND (NEW.resource_type IS NULL OR NEW.resource_type = '') THEN
    NEW.resource_type := COALESCE(NEW.resource_type, 'unknown');
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."admin_audit_log_sync_columns"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ai_usage_summary"("p_org_id" "uuid", "p_from" timestamp with time zone DEFAULT ("now"() - '30 days'::interval), "p_to" timestamp with time zone DEFAULT "now"()) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_is_service_role boolean;
  v_result jsonb;
BEGIN
  v_is_service_role := (current_setting('request.jwt.claims', true)::json ->> 'role' = 'service_role');
  IF NOT v_is_service_role THEN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
    IF NOT public.user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT jsonb_build_object(
    'totals', (SELECT jsonb_build_object(
        'tokens', COALESCE(SUM(tokens_used),0),
        'cost_usd', COALESCE(SUM(cost_usd),0),
        'calls', COUNT(*),
        'avg_latency_ms', COALESCE(ROUND(AVG(latency_ms)),0))
      FROM ai_execution_logs_crmecoup
      WHERE org_id = p_org_id AND created_at >= p_from AND created_at <= p_to),
    'by_day', (SELECT COALESCE(jsonb_agg(
          jsonb_build_object('day', day, 'tokens', tokens, 'cost_usd', cost, 'calls', calls)
          ORDER BY day), '[]'::jsonb) FROM (
        SELECT date_trunc('day', created_at)::date AS day,
          SUM(tokens_used) AS tokens, SUM(cost_usd) AS cost, COUNT(*) AS calls
        FROM ai_execution_logs_crmecoup
        WHERE org_id = p_org_id AND created_at >= p_from AND created_at <= p_to
        GROUP BY 1) s),
    'by_provider_model', (SELECT COALESCE(jsonb_agg(
          jsonb_build_object('provider', provider, 'model', model, 'tokens', tokens, 'cost_usd', cost, 'calls', calls)
          ORDER BY cost DESC), '[]'::jsonb) FROM (
        SELECT provider, model,
          SUM(tokens_used) AS tokens, SUM(cost_usd) AS cost, COUNT(*) AS calls
        FROM ai_execution_logs_crmecoup
        WHERE org_id = p_org_id AND created_at >= p_from AND created_at <= p_to
        GROUP BY provider, model) s)
  ) INTO v_result;
  RETURN v_result;
END; $$;


ALTER FUNCTION "public"."ai_usage_summary"("p_org_id" "uuid", "p_from" timestamp with time zone, "p_to" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."ai_usage_summary"("p_org_id" "uuid", "p_from" timestamp with time zone, "p_to" timestamp with time zone) IS 'Fase 75-03: agrega tokens/custo/latência de ai_execution_logs por dia/provider/model. Lockdown por org.';



CREATE OR REPLACE FUNCTION "public"."asaas_subaccount_webhooks_touch"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;


ALTER FUNCTION "public"."asaas_subaccount_webhooks_touch"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."assign_next_attendant"("p_org_id" "uuid", "p_conversation_id" "uuid", "p_channel" "text" DEFAULT NULL::"text", "p_reason" "text" DEFAULT 'handoff_from_ai'::"text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_strategy TEXT;
  v_fallback TEXT;
  v_user_id UUID;
  v_lock_key BIGINT;
  v_check_hours BOOLEAN;
  v_within_hours BOOLEAN;
  v_contact_phone_digits TEXT;
BEGIN
  -- Advisory lock por conversation_id para evitar race entre multiplos triggers
  v_lock_key := ('x' || substr(md5(p_conversation_id::text), 1, 16))::bit(64)::bigint;
  PERFORM pg_advisory_xact_lock(v_lock_key);

  -- SEC (caller-auth + org-consistency) — ver cabeçalho desta migration.
  IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
    RAISE EXCEPTION 'forbidden: no access to org' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM conversations_crmecoup WHERE id = p_conversation_id AND org_id = p_org_id) THEN
    RAISE EXCEPTION 'forbidden: conversation does not belong to org' USING ERRCODE = '42501';
  END IF;

  -- Le strategy + fallback + config de horario da org
  SELECT auto_assign_strategy, auto_assign_fallback,
         COALESCE((business_hours_config->>'auto_assign_only_in_hours')::boolean, false)
    INTO v_strategy, v_fallback, v_check_hours
  FROM organizations_crmecoup WHERE id = p_org_id;

  -- Bloqueia fora do horario comercial se configurado
  IF v_check_hours THEN
    SELECT is_within_business_hours(p_org_id) INTO v_within_hours;
    IF NOT v_within_hours THEN
      INSERT INTO assignment_log_crmecoup (org_id, conversation_id, attendant_id, strategy_used, fallback_applied, reason)
      VALUES (p_org_id, p_conversation_id, NULL, v_strategy, 'outside_business_hours', p_reason);
      RETURN NULL;
    END IF;
  END IF;

  -- Fase 41-02: telefone do contato (so digitos) pra excluir self-contact do pool
  SELECT regexp_replace(COALESCE(ct.phone, ''), '\D', '', 'g')
    INTO v_contact_phone_digits
    FROM conversations_crmecoup c
    JOIN contacts_crmecoup ct ON ct.id = c.contact_id
   WHERE c.id = p_conversation_id;

  -- Tenta atendentes especializados PRIMEIRO, depois genericos
  -- FOR UPDATE SKIP LOCKED na tabela base previne race conditions
  WITH eligible AS (
    SELECT m.user_id,
           CASE WHEN m.attendant_channels <> '{}' THEN 0 ELSE 1 END AS channel_priority,
           m.last_assigned_at,
           cl.cnt AS current_load,
           m.max_concurrent_chats
    FROM memberships_crmecoup m
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS cnt
      FROM conversations_crmecoup c
      WHERE c.org_id = m.org_id
        AND c.assignee_id = m.user_id
        AND c.status IN ('open', 'assigned', 'pending')
    ) cl ON true
    -- Fase 41-02: telefone do user via profile (preferencia) + auth.users (fallback)
    LEFT JOIN LATERAL (
      SELECT regexp_replace(
               COALESCE(NULLIF(p.telefone, ''), u.phone, ''),
               '\D', '', 'g'
             ) AS digits
        FROM auth.users u
        LEFT JOIN profiles_crmecoup p
               ON p.user_id = u.id AND p.org_id = m.org_id
       WHERE u.id = m.user_id
       LIMIT 1
    ) up ON true
    WHERE m.org_id = p_org_id
      AND m.is_attendant = true
      AND m.is_available = true
      AND cl.cnt < m.max_concurrent_chats
      AND (
        m.attendant_channels = '{}'
        OR p_channel IS NULL
        OR p_channel = ANY(m.attendant_channels)
      )
      -- Fase 41-02: exclui self-contact (match por sufixo de 10 digitos se ambos preenchidos)
      AND (
        v_contact_phone_digits IS NULL
        OR v_contact_phone_digits = ''
        OR up.digits IS NULL
        OR up.digits = ''
        OR length(v_contact_phone_digits) < 10
        OR length(up.digits) < 10
        OR right(v_contact_phone_digits, 10) <> right(up.digits, 10)
      )
    ORDER BY
      channel_priority ASC,
      CASE WHEN v_strategy = 'round_robin' THEN m.last_assigned_at END ASC NULLS FIRST,
      CASE WHEN v_strategy = 'least_loaded' THEN cl.cnt END ASC,
      CASE WHEN v_strategy = 'least_loaded' THEN m.last_assigned_at END ASC NULLS FIRST,
      CASE WHEN v_strategy = 'random' THEN random() END
    LIMIT 1
    FOR UPDATE OF m SKIP LOCKED
  )
  UPDATE memberships_crmecoup mu
     SET last_assigned_at = NOW()
   FROM eligible e
   WHERE mu.user_id = e.user_id AND mu.org_id = p_org_id
   RETURNING mu.user_id INTO v_user_id;

  IF v_user_id IS NOT NULL THEN
    -- Atribui conversa ao atendente selecionado
    UPDATE conversations_crmecoup
       SET assignee_id = v_user_id,
           is_ai_enabled = false,
           handed_over_at = COALESCE(handed_over_at, NOW()),
           temporarily_ai_due_to_no_attendant = false
     WHERE id = p_conversation_id;

    INSERT INTO assignment_log_crmecoup (org_id, conversation_id, attendant_id, strategy_used, fallback_applied, reason)
    VALUES (p_org_id, p_conversation_id, v_user_id, v_strategy, NULL, p_reason);

    RETURN v_user_id;
  END IF;

  -- Sem atendente disponivel: aplica fallback configurado
  IF v_fallback = 'reactivate_ai' THEN
    UPDATE conversations_crmecoup
       SET is_ai_enabled = true,
           temporarily_ai_due_to_no_attendant = true
     WHERE id = p_conversation_id;
  ELSIF v_fallback = 'notify_admin' THEN
    -- Cria atividade de alerta para gestores (crm_activities_crmecoup)
    INSERT INTO crm_activities_crmecoup (org_id, type, title, description, status, due_at, created_at, updated_at)
    VALUES (
      p_org_id,
      'task',
      'Handoff sem atendente disponivel',
      'Conversa ' || p_conversation_id::text || ' aguarda atribuicao manual (auto-assignment sem atendente disponivel)',
      'pending',
      NOW(),
      NOW(),
      NOW()
    );
  END IF;
  -- 'queue': nada a fazer alem de logar (conversa permanece na fila)

  INSERT INTO assignment_log_crmecoup (org_id, conversation_id, attendant_id, strategy_used, fallback_applied, reason)
  VALUES (p_org_id, p_conversation_id, NULL, v_strategy, v_fallback, p_reason);

  RETURN NULL;
END;
$$;


ALTER FUNCTION "public"."assign_next_attendant"("p_org_id" "uuid", "p_conversation_id" "uuid", "p_channel" "text", "p_reason" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."assign_next_attendant"("p_org_id" "uuid", "p_conversation_id" "uuid", "p_channel" "text", "p_reason" "text") IS 'Atribui conversa ao proximo atendente conforme estrategia da org. Race-safe via advisory lock + FOR UPDATE SKIP LOCKED. Fase 41-02: exclui atendentes cujo telefone bate com o telefone do contato. Fase 66-01: carga = status IN (open,assigned,pending). Retorna user_id atribuido ou NULL se fallback aplicado.';



CREATE OR REPLACE FUNCTION "public"."audit_log_write"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_org_id uuid;
  v_user_id uuid;
  v_record_id text;
  v_diff jsonb;
  v_old jsonb;
  v_new jsonb;
  v_key text;
BEGIN
  -- Envelope defensivo: trigger de audit NUNCA bloqueia operacao principal
  BEGIN
    -- Extract org_id e record_id do row certo
    IF TG_OP = 'DELETE' THEN
      v_org_id := (row_to_json(OLD.*)::jsonb->>'org_id')::uuid;
      v_record_id := (row_to_json(OLD.*)::jsonb->>'id');
    ELSE
      v_org_id := (row_to_json(NEW.*)::jsonb->>'org_id')::uuid;
      v_record_id := (row_to_json(NEW.*)::jsonb->>'id');
    END IF;

    -- org_id obrigatorio pra auditar (tabelas globais nao sao auditadas aqui)
    IF v_org_id IS NULL THEN
      RETURN COALESCE(NEW, OLD);
    END IF;

    -- user_id via auth.uid() (pode nao existir em contextos sistema)
    BEGIN
      v_user_id := auth.uid();
    EXCEPTION WHEN OTHERS THEN
      v_user_id := NULL;
    END;

    -- Build diff conforme operacao
    IF TG_OP = 'INSERT' THEN
      v_diff := row_to_json(NEW.*)::jsonb;
      v_old := NULL;
    ELSIF TG_OP = 'DELETE' THEN
      v_diff := '{}'::jsonb;
      v_old := row_to_json(OLD.*)::jsonb;
    ELSE -- UPDATE
      v_old := row_to_json(OLD.*)::jsonb;
      v_new := row_to_json(NEW.*)::jsonb;
      v_diff := '{}'::jsonb;

      FOR v_key IN SELECT jsonb_object_keys(v_new) LOOP
        IF v_new->v_key IS DISTINCT FROM v_old->v_key THEN
          v_diff := v_diff || jsonb_build_object(
            v_key,
            jsonb_build_object('from', v_old->v_key, 'to', v_new->v_key)
          );
        END IF;
      END LOOP;

      -- Se nenhum campo mudou (AFTER UPDATE sem diff real), nao logar
      IF v_diff = '{}'::jsonb THEN
        RETURN NEW;
      END IF;

      -- Em UPDATE diff ja tem from/to -- old_data fica NULL
      v_old := NULL;
    END IF;

    -- Insert no audit_log (bypassa RLS via SECURITY DEFINER)
    INSERT INTO public.audit_log_crmecoup (
      org_id, user_id, action, table_name, record_id,
      diff_json, old_data, created_at
    ) VALUES (
      v_org_id, v_user_id, TG_OP, TG_TABLE_NAME, v_record_id,
      v_diff, v_old, now()
    );

  EXCEPTION WHEN OTHERS THEN
    -- NUNCA bloqueia operacao principal. Log warning e segue.
    RAISE WARNING 'audit_log_write trigger falhou em %.%: %',
                  TG_TABLE_NAME, TG_OP, SQLERRM;
  END;

  RETURN COALESCE(NEW, OLD);
END;
$$;


ALTER FUNCTION "public"."audit_log_write"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."audit_log_write"() IS 'Trigger generico pra auditar INSERT/UPDATE/DELETE. Calcula diff minimo (so campos modificados em UPDATE). Envelope defensivo: nunca bloqueia operacao principal. Ref: WL-21-04 / RESEARCH 2.2.';



CREATE OR REPLACE FUNCTION "public"."auto_create_deal_from_conversation"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
DECLARE
    contact_record RECORD;
    channel_record RECORD;
    pipeline_result RECORD;
    org_record RECORD;
    deal_title TEXT;
    message_body TEXT;
BEGIN
    -- Get organization configuration
    SELECT * INTO org_record
    FROM organizations_crmecoup
    WHERE id = NEW.org_id;

    -- Check if automatic lead creation is enabled
    IF org_record.lead_creation_mode = 'manual' THEN
        -- Skip automatic deal creation
        RETURN NEW;
    END IF;

    -- Get contact information
    SELECT * INTO contact_record
    FROM contacts_crmecoup
    WHERE id = NEW.contact_id;

    -- Get channel information
    SELECT * INTO channel_record
    FROM channels_crmecoup
    WHERE id = NEW.channel_id;

    -- Get the most recent message from this conversation to analyze
    SELECT body INTO message_body
    FROM messages_crmecoup
    WHERE conversation_id = NEW.id
    ORDER BY created_at DESC
    LIMIT 1;

    -- Evaluate pipeline rules to determine where to place the deal
    SELECT * INTO pipeline_result
    FROM evaluate_pipeline_rules(
        NEW.org_id,
        channel_record.type,
        channel_record.provider,
        message_body,
        contact_record.attributes_json,
        contact_record.phone
    ) LIMIT 1;

    -- Generate deal title
    deal_title := COALESCE(contact_record.name, 'Contato') || ' - ' ||
                  CASE channel_record.type
                      WHEN 'whatsapp' THEN 'WhatsApp'
                      WHEN 'email' THEN 'Email'
                      WHEN 'ig' THEN 'Instagram'
                      ELSE 'Conversa'
                  END;

    -- Create the deal
    IF pipeline_result.pipeline_id IS NOT NULL THEN
        INSERT INTO deals_crmecoup (
            org_id,
            pipeline_id,
            stage_id,
            contact_id,
            conversation_id,
            title,
            value,
            intent,
            assignee_id
        ) VALUES (
            NEW.org_id,
            pipeline_result.pipeline_id,
            COALESCE(pipeline_result.stage_id, (
                SELECT id FROM stages_crmecoup
                WHERE pipeline_id = pipeline_result.pipeline_id
                AND org_id = NEW.org_id
                ORDER BY position ASC
                LIMIT 1
            )),
            NEW.contact_id,
            NEW.id,
            deal_title,
            0, -- Default value, can be updated later
            COALESCE(message_body, 'Novo contato via ' || channel_record.type),
            pipeline_result.assignee_id
        );

        -- Log the automatic deal creation
        INSERT INTO activities_crmecoup (
            org_id,
            type,
            payload_json
        ) VALUES (
            NEW.org_id,
            'deal_auto_created',
            jsonb_build_object(
                'conversation_id', NEW.id,
                'contact_name', contact_record.name,
                'channel_type', channel_record.type,
                'rule_used', pipeline_result.rule_name,
                'pipeline_id', pipeline_result.pipeline_id
            )
        );
    END IF;

    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."auto_create_deal_from_conversation"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."auto_create_deal_from_conversation"() IS 'Cria automaticamente um deal quando uma nova conversa é iniciada,
mas apenas se a organização estiver configurada para criação automática (lead_creation_mode = automatic).
Se lead_creation_mode = manual, o trigger é ignorado e o usuário deve criar o lead manualmente.';



CREATE OR REPLACE FUNCTION "public"."auto_set_first_org"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  first_org_id UUID;
BEGIN
  -- Buscar a primeira organização do usuário
  SELECT org_id INTO first_org_id
  FROM memberships_crmecoup
  WHERE user_id = auth.uid()
  ORDER BY created_at ASC
  LIMIT 1;

  -- Se encontrou, setar como org atual
  IF first_org_id IS NOT NULL THEN
    INSERT INTO user_context_crmecoup (user_id, current_org_id, updated_at)
    VALUES (auth.uid(), first_org_id, NOW())
    ON CONFLICT (user_id)
    DO UPDATE SET
      current_org_id = first_org_id,
      updated_at = NOW();
  END IF;
END;
$$;


ALTER FUNCTION "public"."auto_set_first_org"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."auto_set_first_org"() IS 'Define automaticamente a primeira organização do usuário como ativa. Chamada no login.';



CREATE OR REPLACE FUNCTION "public"."automation_can_run_for_contact"("p_automation_id" "uuid", "p_contact_id" "uuid", "p_once" boolean, "p_cooldown" integer) RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE v_last TIMESTAMPTZ; v_org UUID;
BEGIN
  IF p_contact_id IS NULL THEN RETURN true; END IF;
  SELECT org_id INTO v_org FROM automations_crmecoup WHERE id = p_automation_id;
  IF v_org IS NOT NULL AND auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';
  END IF;
  SELECT last_run_at INTO v_last FROM automation_contact_runs_crmecoup WHERE automation_id=p_automation_id AND contact_id=p_contact_id;
  IF v_last IS NULL THEN RETURN true; END IF;
  IF p_once THEN RETURN false; END IF;
  IF p_cooldown IS NOT NULL AND v_last > now() - make_interval(mins => p_cooldown) THEN RETURN false; END IF;
  RETURN true;
END; $$;


ALTER FUNCTION "public"."automation_can_run_for_contact"("p_automation_id" "uuid", "p_contact_id" "uuid", "p_once" boolean, "p_cooldown" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."automation_trigger_matches"("p_trigger_type" "text", "p_config" "jsonb", "p_trigger_data" "jsonb") RETURNS boolean
    LANGUAGE "plpgsql" IMMUTABLE
    AS $$
DECLARE
  v_dir      text;
  v_msg_dir  text;
  v_channel  text;
BEGIN
  IF p_trigger_type = 'new_message' THEN
    v_dir     := COALESCE(NULLIF(p_config->>'direction', ''), 'in');
    v_msg_dir := COALESCE(p_trigger_data->>'direction', 'in');

    IF v_dir <> 'both' AND v_dir <> v_msg_dir THEN
      RETURN false;
    END IF;

    v_channel := NULLIF(p_config->>'channel', '');
    IF v_channel IS NOT NULL
       AND lower(v_channel) <> lower(COALESCE(p_trigger_data->>'channel_type', ''))
    THEN
      RETURN false;
    END IF;

    RETURN true;

  ELSIF p_trigger_type = 'deal_stage_change' THEN
    -- Fase 85 Onda 3: '' e '__all__' (sentinela da UI) = sem filtro.
    IF NULLIF(NULLIF(p_config->>'pipeline_id', ''), '__all__') IS NOT NULL
       AND p_config->>'pipeline_id' <> COALESCE(p_trigger_data->>'pipeline_id', '')
    THEN RETURN false; END IF;

    IF NULLIF(NULLIF(p_config->>'from_stage', ''), '__all__') IS NOT NULL
       AND p_config->>'from_stage' <> COALESCE(p_trigger_data->>'old_stage', '')
    THEN RETURN false; END IF;

    IF NULLIF(NULLIF(p_config->>'to_stage', ''), '__all__') IS NOT NULL
       AND p_config->>'to_stage' <> COALESCE(p_trigger_data->>'new_stage', '')
    THEN RETURN false; END IF;

    RETURN true;

  ELSIF p_trigger_type = 'tag_added' THEN
    IF NULLIF(p_config->>'tag_name', '') IS NOT NULL
       AND lower(p_config->>'tag_name') <> lower(COALESCE(p_trigger_data->>'tag_name', ''))
    THEN RETURN false; END IF;

    RETURN true;

  ELSIF p_trigger_type = 'webhook' THEN
    -- Onda 1: cada endpoint dispara só a automação do seu webhook_id.
    IF NULLIF(p_config->>'webhook_id', '') IS NULL THEN
      RETURN false;
    END IF;
    IF p_config->>'webhook_id' <> COALESCE(p_trigger_data->>'webhook_id', '') THEN
      RETURN false;
    END IF;

    RETURN true;

  END IF;

  -- Demais tipos (new_contact, deal_created, scheduled, manual): sem filtro aqui.
  RETURN true;
END;
$$;


ALTER FUNCTION "public"."automation_trigger_matches"("p_trigger_type" "text", "p_config" "jsonb", "p_trigger_data" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."automation_trigger_matches"("p_trigger_type" "text", "p_config" "jsonb", "p_trigger_data" "jsonb") IS 'ONDA3: Filtra automacoes por trigger_config vs trigger_data. Default direction=in para new_message preserva historico.';



CREATE OR REPLACE FUNCTION "public"."build_system_prompt"("p_role" "text", "p_persona" "text", "p_skills" "text"[], "p_constraints" "text"[], "p_fallback_system_prompt" "text") RETURNS "text"
    LANGUAGE "plpgsql"
    AS $$
DECLARE
  v_prompt TEXT := '';
  v_skill TEXT;
  v_constraint TEXT;
  v_has_role BOOLEAN := COALESCE(btrim(p_role), '') <> '';
  v_has_persona BOOLEAN := COALESCE(btrim(p_persona), '') <> '';
  v_has_skills BOOLEAN := COALESCE(array_length(p_skills, 1), 0) > 0;
  v_has_constraints BOOLEAN := COALESCE(array_length(p_constraints, 1), 0) > 0;
BEGIN
  -- Sem conteudo estruturado real → usa o prompt legado (fallback).
  IF NOT (v_has_role OR v_has_persona OR v_has_skills OR v_has_constraints) THEN
    RETURN p_fallback_system_prompt;
  END IF;

  IF v_has_role THEN
    v_prompt := v_prompt || btrim(p_role) || E'\n\n';
  END IF;

  IF v_has_persona THEN
    v_prompt := v_prompt || '**Persona:**' || E'\n' || btrim(p_persona) || E'\n\n';
  END IF;

  IF v_has_skills THEN
    v_prompt := v_prompt || '**Skills:**' || E'\n';
    FOREACH v_skill IN ARRAY p_skills LOOP
      IF COALESCE(btrim(v_skill), '') <> '' THEN
        v_prompt := v_prompt || '- ' || v_skill || E'\n';
      END IF;
    END LOOP;
    v_prompt := v_prompt || E'\n';
  END IF;

  IF v_has_constraints THEN
    v_prompt := v_prompt || '**Constraints:**' || E'\n';
    FOREACH v_constraint IN ARRAY p_constraints LOOP
      IF COALESCE(btrim(v_constraint), '') <> '' THEN
        v_prompt := v_prompt || '- ' || v_constraint || E'\n';
      END IF;
    END LOOP;
  END IF;

  -- Estruturados tinham so espacos em branco → cai no fallback.
  IF btrim(v_prompt) = '' THEN
    RETURN p_fallback_system_prompt;
  END IF;

  RETURN btrim(v_prompt);
END;
$$;


ALTER FUNCTION "public"."build_system_prompt"("p_role" "text", "p_persona" "text", "p_skills" "text"[], "p_constraints" "text"[], "p_fallback_system_prompt" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."build_system_prompt"("p_role" "text", "p_persona" "text", "p_skills" "text"[], "p_constraints" "text"[], "p_fallback_system_prompt" "text") IS 'Builds a complete system prompt from structured fields (role, persona, skills, constraints). Falls back to system_prompt if structured fields are not provided.';



CREATE OR REPLACE FUNCTION "public"."call_automation_executor"("p_automation_id" "uuid", "p_execution_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") RETURNS bigint
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'net', 'pg_temp'
    AS $$
DECLARE
  v_request_id BIGINT;
  v_supabase_url TEXT;
  v_supabase_key TEXT;
BEGIN
  -- Pegar configurações (você precisa configurar estas variáveis)
  v_supabase_url := current_setting('app.supabase_url', true);
  v_supabase_key := current_setting('app.supabase_service_role_key', true);

  -- Se não estiver configurado, usar valor padrão e logar warning
  IF v_supabase_url IS NULL OR v_supabase_key IS NULL THEN
    RAISE WARNING 'Supabase URL ou Service Role Key não configurados. Configure com: ALTER DATABASE postgres SET app.supabase_url = ''https://YOUR_PROJECT_REF.supabase.co'';';
    RETURN NULL;
  END IF;

  -- Fazer request HTTP assíncrono
  SELECT net.http_post(
    url := v_supabase_url || '/functions/v1/automation-executor',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_supabase_key
    ),
    body := jsonb_build_object(
      'automation_id', p_automation_id,
      'execution_id', p_execution_id,
      'trigger_data', p_trigger_data,
      'context', p_context
    )
  ) INTO v_request_id;

  RAISE NOTICE 'HTTP request % sent for execution %', v_request_id, p_execution_id;

  RETURN v_request_id;
END;
$$;


ALTER FUNCTION "public"."call_automation_executor"("p_automation_id" "uuid", "p_execution_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."call_automation_executor"("p_automation_id" "uuid", "p_execution_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") IS 'Chama automation-executor Edge Function via pg_net para processar automação imediatamente';



CREATE OR REPLACE FUNCTION "public"."call_automation_executor_simple"("p_automation_id" "uuid", "p_execution_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") RETURNS bigint
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'net', 'pg_temp'
    AS $$
DECLARE
  v_request_id BIGINT;
  v_supabase_url TEXT;
  v_service_role_key TEXT;
BEGIN
  SELECT value INTO v_service_role_key FROM app_config_internal WHERE key = 'service_role_key';
  SELECT value INTO v_supabase_url FROM app_config_internal WHERE key = 'supabase_url';

  IF v_supabase_url IS NULL OR v_supabase_url = '' THEN
    RAISE WARNING 'supabase_url not found in app_config_internal';
    RETURN NULL;
  END IF;

  IF v_service_role_key IS NULL OR v_service_role_key = '' THEN
    RAISE WARNING 'service_role_key not found in app_config_internal';
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url := v_supabase_url || '/functions/v1/automation-executor',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_service_role_key
    ),
    body := jsonb_build_object(
      'automation_id', p_automation_id,
      'execution_id', p_execution_id,
      'trigger_data', p_trigger_data,
      'context', p_context
    )
  ) INTO v_request_id;

  RETURN v_request_id;
END;
$$;


ALTER FUNCTION "public"."call_automation_executor_simple"("p_automation_id" "uuid", "p_execution_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."call_automation_executor_simple"("p_automation_id" "uuid", "p_execution_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") IS 'Calls automation-executor via pg_net. URL and Service Role Key read from current_setting.';



CREATE OR REPLACE FUNCTION "public"."cancel_boost"("p_boost_id" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_rows INT := 0;
BEGIN
  UPDATE boosts_crmecoup
  SET status = 'cancelled', completed_at = NOW()
  WHERE id = p_boost_id
    AND status IN ('running', 'paused', 'draft')
  RETURNING 1
  INTO v_rows;

  IF v_rows > 0 THEN
    -- Leads pending -> skipped (processados nao sao afetados)
    UPDATE boost_leads_crmecoup
    SET status = 'skipped',
        error_message = 'boost cancelled',
        processed_at = NOW()
    WHERE boost_id = p_boost_id
      AND status = 'pending';
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;


ALTER FUNCTION "public"."cancel_boost"("p_boost_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cancel_campaign_messages"("p_campaign_id" "uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE v_n integer;
BEGIN
  UPDATE public.messages_crmecoup
     SET status = 'cancelled'
   WHERE campaign_id = p_campaign_id AND status = 'queued';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;


ALTER FUNCTION "public"."cancel_campaign_messages"("p_campaign_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cancel_scheduled_message"("p_scheduled_message_id" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'auth', 'pg_temp'
    AS $$
DECLARE
  current_status TEXT;
BEGIN
  -- SEC (classe #260/#261): caller precisa ter acesso à org do recurso.
  IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.scheduled_messages_crmecoup WHERE id = p_scheduled_message_id AND NOT user_has_org_access_crmecoup(auth.uid(), org_id)) THEN
    RAISE EXCEPTION 'forbidden: no access to resource org' USING ERRCODE = '42501';
  END IF;
  SELECT status INTO current_status
  FROM scheduled_messages_crmecoup
  WHERE id = p_scheduled_message_id;

  -- Só pode cancelar se ainda não foi enviada
  IF current_status IN ('pending', 'failed') THEN
    UPDATE scheduled_messages_crmecoup
    SET status = 'cancelled'
    WHERE id = p_scheduled_message_id;
    RETURN TRUE;
  ELSE
    RETURN FALSE;
  END IF;
END;
$$;


ALTER FUNCTION "public"."cancel_scheduled_message"("p_scheduled_message_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."cancel_scheduled_message"("p_scheduled_message_id" "uuid") IS 'Cancela uma mensagem agendada se ainda não foi enviada';



CREATE OR REPLACE FUNCTION "public"."cancel_sync_history"("sync_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  UPDATE sync_history_meta
  SET 
    status = 'cancelled',
    error_message = 'Cancelado pelo usuário',
    completed_at = NOW()
  WHERE id = sync_id
    AND status IN ('pending', 'in_progress');
END;
$$;


ALTER FUNCTION "public"."cancel_sync_history"("sync_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."channels_quota_check_trigger"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  PERFORM public.check_org_quota(NEW.org_id, 'channels', 1);
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."channels_quota_check_trigger"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_automation_cron_status"() RETURNS TABLE("jobid" bigint, "schedule" "text", "command" "text", "nodename" "text", "nodeport" integer, "database" "text", "username" "text", "active" boolean, "jobname" "text")
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'cron', 'pg_temp'
    AS $$
  SELECT *
  FROM cron.job
  WHERE jobname = 'process-scheduled-automations';
$$;


ALTER FUNCTION "public"."check_automation_cron_status"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."check_automation_cron_status"() IS 'Verifica o status do cron job de automações agendadas';



CREATE OR REPLACE FUNCTION "public"."check_org_quota"("p_org_id" "uuid", "p_metric" "text", "p_delta" integer DEFAULT 1) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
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


ALTER FUNCTION "public"."check_org_quota"("p_org_id" "uuid", "p_metric" "text", "p_delta" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."check_org_quota"("p_org_id" "uuid", "p_metric" "text", "p_delta" integer) IS 'Soft enforce (2026-06-15): registra uso cumulativo (period=TOTAL) + warnings 80%/100%. NÃO bloqueia (decisão do dono). Corrige bug de reset mensal de métrica de estoque.';



CREATE OR REPLACE FUNCTION "public"."check_pipeline_unique_default"("org_id_param" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_index_exists      boolean;
  v_index_def         text;
  v_defaults_count    integer;
  v_trigger_exists    boolean;
BEGIN
  -- 1. Verificar índice no catálogo (não-destrutivo)
  SELECT EXISTS(
    SELECT 1 FROM pg_indexes
    WHERE tablename = 'pipelines_crmecoup'
      AND indexname  = 'pipelines_one_default_per_org'
  ) INTO v_index_exists;

  -- 2. Buscar definição do índice para confirmar que é UNIQUE WHERE is_default
  SELECT indexdef INTO v_index_def
  FROM pg_indexes
  WHERE tablename = 'pipelines_crmecoup'
    AND indexname  = 'pipelines_one_default_per_org';

  -- 3. Contar pipelines default na org (não-destrutivo)
  SELECT COUNT(*) INTO v_defaults_count
  FROM pipelines_crmecoup
  WHERE org_id = org_id_param AND is_default = true;

  -- 4. Verificar trigger no catálogo
  SELECT EXISTS(
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_pipeline_single_default'
      AND tgrelid = 'pipelines_crmecoup'::regclass
  ) INTO v_trigger_exists;

  RETURN jsonb_build_object(
    'index_exists',    v_index_exists,
    'index_def',       COALESCE(v_index_def, ''),
    'defaults_count',  v_defaults_count,
    'trigger_exists',  v_trigger_exists,
    'exactly_one_default', v_defaults_count = 1
  );
END;
$$;


ALTER FUNCTION "public"."check_pipeline_unique_default"("org_id_param" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_rate_limit"("p_org_id" "uuid", "p_endpoint" "text", "p_limit" integer, "p_window_seconds" integer DEFAULT 60) RETURNS TABLE("allowed" boolean, "remaining" integer, "reset_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_bucket timestamptz;
  v_count int;
BEGIN
  -- Truncar ao inicio da janela (janelas de 1 min quando p_window_seconds=60)
  v_bucket := date_trunc('minute', now());

  -- Upsert atomico: incrementa counter se bucket ja existe, senao cria.
  INSERT INTO public.rate_limit_counters_crmecoup (org_id, endpoint, bucket_start, count)
  VALUES (p_org_id, p_endpoint, v_bucket, 1)
  ON CONFLICT (org_id, endpoint, bucket_start) DO UPDATE
    SET count = public.rate_limit_counters_crmecoup.count + 1
  RETURNING public.rate_limit_counters_crmecoup.count INTO v_count;

  RETURN QUERY SELECT
    v_count <= p_limit,
    GREATEST(0, p_limit - v_count),
    v_bucket + (p_window_seconds || ' seconds')::interval;
END;
$$;


ALTER FUNCTION "public"."check_rate_limit"("p_org_id" "uuid", "p_endpoint" "text", "p_limit" integer, "p_window_seconds" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."check_rate_limit"("p_org_id" "uuid", "p_endpoint" "text", "p_limit" integer, "p_window_seconds" integer) IS 'Rate limit atomico por (org, endpoint, janela 1min). Retorna allowed/remaining/reset_at. RESEARCH 2.3.';


SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."boost_leads_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "boost_id" "uuid" NOT NULL,
    "contact_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "error_message" "text",
    "processed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "attempts" integer DEFAULT 0 NOT NULL,
    "next_retry_at" timestamp with time zone
);


ALTER TABLE "public"."boost_leads_crmecoup" OWNER TO "postgres";


COMMENT ON COLUMN "public"."boost_leads_crmecoup"."attempts" IS 'Numero de tentativas de processamento (inclui a primeira). Usado para backoff linear.';



COMMENT ON COLUMN "public"."boost_leads_crmecoup"."next_retry_at" IS 'Proximo momento em que este lead pode ser re-tentado (now + attempts*2min). NULL = imediato.';



CREATE OR REPLACE FUNCTION "public"."claim_boost_leads"("p_boost_id" "uuid", "p_batch" integer DEFAULT 10) RETURNS SETOF "public"."boost_leads_crmecoup"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  RETURN QUERY
  UPDATE public.boost_leads_crmecoup bl
     SET status = 'processing'
   WHERE bl.id IN (
     SELECT bl2.id FROM public.boost_leads_crmecoup bl2
      WHERE bl2.boost_id = p_boost_id AND bl2.status = 'pending'
        AND EXISTS (SELECT 1 FROM public.boosts_crmecoup b
                     WHERE b.id = p_boost_id AND b.status = 'running')
      ORDER BY bl2.created_at
      LIMIT GREATEST(p_batch, 1)
      FOR UPDATE SKIP LOCKED)
   RETURNING bl.*;
END $$;


ALTER FUNCTION "public"."claim_boost_leads"("p_boost_id" "uuid", "p_batch" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."claim_export_job"() RETURNS TABLE("id" "uuid", "org_id" "uuid", "requested_by" "uuid")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_id uuid;
BEGIN
  SELECT e.id INTO v_id
  FROM public.export_jobs_crmecoup e
  WHERE e.status = 'queued'
  ORDER BY e.created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF v_id IS NULL THEN
    RETURN;
  END IF;

  -- Usa alias explicito pra desambiguar coluna vs coluna de retorno
  UPDATE public.export_jobs_crmecoup AS e
  SET status = 'processing', started_at = now()
  WHERE e.id = v_id;

  RETURN QUERY
  SELECT e.id, e.org_id, e.requested_by
  FROM public.export_jobs_crmecoup e
  WHERE e.id = v_id;
END;
$$;


ALTER FUNCTION "public"."claim_export_job"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."claim_export_job"() IS 'Worker pickup atomico de 1 job queued -> processing. Retorna row vazia quando fila vazia. Idempotente entre workers paralelos via FOR UPDATE SKIP LOCKED.';



CREATE TABLE IF NOT EXISTS "public"."messages_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "conversation_id" "uuid" NOT NULL,
    "direction" "text" NOT NULL,
    "body" "text" NOT NULL,
    "media_url" "text",
    "provider_message_id" "text",
    "status" "text" DEFAULT 'queued'::"text" NOT NULL,
    "error_json" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "campaign_id" "uuid",
    "media_type" character varying(50),
    "contact_id" "uuid",
    "org_id" "uuid" NOT NULL,
    "deleted_at" timestamp with time zone,
    "reply_to_id" "uuid",
    "reply_to_message_id" "text",
    "reactions" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "edited_at" timestamp with time zone,
    "edit_history" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "is_forwarded" boolean DEFAULT false NOT NULL,
    "private" boolean DEFAULT false NOT NULL,
    "link_preview" "jsonb",
    "message_type" "text" DEFAULT 'message'::"text" NOT NULL,
    "provider_pricing" "jsonb",
    "metadata_json" "jsonb",
    "media_download_failed" boolean DEFAULT false NOT NULL,
    "media_download_attempts" integer DEFAULT 0 NOT NULL,
    "media_download_next_retry_at" timestamp with time zone,
    "body_tsv" "tsvector" GENERATED ALWAYS AS ("to_tsvector"('"portuguese"'::"regconfig", COALESCE("body", ''::"text"))) STORED,
    CONSTRAINT "messages_crmecoup_direction_check" CHECK (("direction" = ANY (ARRAY['in'::"text", 'out'::"text"]))),
    CONSTRAINT "messages_crmecoup_message_type_check" CHECK (("message_type" = ANY (ARRAY['message'::"text", 'activity'::"text", 'system'::"text"]))),
    CONSTRAINT "messages_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['queued'::"text", 'sending'::"text", 'sent'::"text", 'delivered'::"text", 'read'::"text", 'failed'::"text", 'cancelled'::"text"])))
);

ALTER TABLE ONLY "public"."messages_crmecoup" REPLICA IDENTITY FULL;


ALTER TABLE "public"."messages_crmecoup" OWNER TO "postgres";


COMMENT ON COLUMN "public"."messages_crmecoup"."media_type" IS 'Type of media file: image, video, document, audio';



COMMENT ON COLUMN "public"."messages_crmecoup"."deleted_at" IS 'Soft delete timestamp. NULL = ativa, NOT NULL = excluida mas preservada para auditoria';



COMMENT ON COLUMN "public"."messages_crmecoup"."reply_to_id" IS 'FK local para a mensagem citada (reply/quote). NULL quando a msg citada ainda nao esta no DB ou quando nao ha reply.';



COMMENT ON COLUMN "public"."messages_crmecoup"."reply_to_message_id" IS 'ID da mensagem citada no provider (WhatsApp messageid). Usado para hidratar reply_to_id quando a msg citada chegar via webhook.';



COMMENT ON COLUMN "public"."messages_crmecoup"."reactions" IS 'Array de reacoes agregadas: [{"emoji": "👍", "sender_id": "uuid-or-jid", "sender_name": "Nome", "timestamp": 1234567890}]. Uma reacao por sender (nova substitui).';



COMMENT ON COLUMN "public"."messages_crmecoup"."edited_at" IS 'Timestamp da ultima edicao. NULL = nao editada.';



COMMENT ON COLUMN "public"."messages_crmecoup"."edit_history" IS 'Historico de edicoes: [{"previous_body": "texto antigo", "edited_at": "2026-04-11T12:00:00Z"}]. Para auditoria.';



COMMENT ON COLUMN "public"."messages_crmecoup"."is_forwarded" IS 'TRUE se a mensagem foi encaminhada (recebida com flag forwarded ou enviada com forward:true).';



COMMENT ON COLUMN "public"."messages_crmecoup"."private" IS 'TRUE = nota interna visivel apenas para membros da org. Nao e enviada via provider (WhatsApp/Instagram).';



COMMENT ON COLUMN "public"."messages_crmecoup"."link_preview" IS 'OG metadata de links na mensagem. Formato: [{"url":"...","title":"...","description":"...","image":"...","site_name":"...","fetched_at":"ISO8601"}]. NULL = sem links ou nao processada ainda.';



COMMENT ON COLUMN "public"."messages_crmecoup"."message_type" IS 'Tipo: message (normal), activity (status change, assignment), system (automatico).';



COMMENT ON COLUMN "public"."messages_crmecoup"."provider_pricing" IS 'Pricing Meta WhatsApp: { category, model, billable }. Apenas para canais whatsapp_cloud.';



COMMENT ON COLUMN "public"."messages_crmecoup"."metadata_json" IS 'JSONB livre. Campos de campanha: campaign_attempts (int), campaign_next_retry_at (timestamptz ISO). Campos de claim: campaign_sending_started_at. Campo de inbox: replied_counted.';



COMMENT ON COLUMN "public"."messages_crmecoup"."media_download_failed" IS 'Whatsapp Cloud media-fetch falhou no download. Cron retry-media-download tenta novamente ate 5x.';



CREATE OR REPLACE FUNCTION "public"."claim_next_campaign_message"("p_campaign_id" "uuid") RETURNS SETOF "public"."messages_crmecoup"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  RETURN QUERY
  UPDATE public.messages_crmecoup m
     SET status = 'sending',
         metadata_json = COALESCE(m.metadata_json,'{}'::jsonb)
           || jsonb_build_object('campaign_sending_started_at', now())
   WHERE m.id = (
     SELECT m2.id FROM public.messages_crmecoup m2
      WHERE m2.campaign_id = p_campaign_id AND m2.status = 'queued'
        AND EXISTS (SELECT 1 FROM public.campaigns_crmecoup c
                     WHERE c.id = p_campaign_id AND c.status = 'running')
      ORDER BY m2.created_at
      LIMIT 1
      FOR UPDATE SKIP LOCKED)
   RETURNING m.*;
END $$;


ALTER FUNCTION "public"."claim_next_campaign_message"("p_campaign_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."clean_expired_contact_cache"() RETURNS "void"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
    -- Limpar cache de imagens com mais de 7 dias
    UPDATE public.contacts_crmecoup 
    SET 
        avatar_url = NULL,
        avatar_preview_url = NULL,
        avatar_cached_at = NULL
    WHERE avatar_cached_at < NOW() - INTERVAL '7 days';
    
    -- Limpar cache de dados UAZ com mais de 1 dia
    UPDATE public.contacts_crmecoup 
    SET 
        uaz_data_cached_at = NULL
    WHERE uaz_data_cached_at < NOW() - INTERVAL '1 day';
END;
$$;


ALTER FUNCTION "public"."clean_expired_contact_cache"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cleanup_expired_memberships"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
DECLARE
  o RECORD;
  total_deleted bigint := 0;
  per_org jsonb := '{}'::jsonb;
  org_deleted bigint;
  now_ms bigint;
BEGIN
  now_ms := (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT;

  -- Itera por TODAS orgs (inclusive canceladas — limpeza vale igual)
  FOR o IN SELECT id FROM public.organizations_crmecoup LOOP
    DELETE FROM public.memberships_crmecoup
     WHERE org_id = o.id
       AND expires_at IS NOT NULL
       AND expires_at < now_ms;
    GET DIAGNOSTICS org_deleted = ROW_COUNT;
    IF org_deleted > 0 THEN
      per_org := per_org || jsonb_build_object(o.id::text, org_deleted);
      total_deleted := total_deleted + org_deleted;
      RAISE NOTICE 'cleanup_expired_memberships: org=% deleted=%', o.id, org_deleted;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'total', total_deleted,
    'per_org', per_org,
    'ts', now()
  );
END;
$$;


ALTER FUNCTION "public"."cleanup_expired_memberships"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cleanup_gupshup_webhook_events"() RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  DELETE FROM gupshup_webhook_events_crmecoup
   WHERE received_at < now() - interval '30 days'
     AND processed = true;
$$;


ALTER FUNCTION "public"."cleanup_gupshup_webhook_events"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cleanup_impersonation_log"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
BEGIN
  DELETE FROM public.reseller_impersonation_log_crmecoup
  WHERE started_at < NOW() - INTERVAL '180 days';
END;
$$;


ALTER FUNCTION "public"."cleanup_impersonation_log"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cleanup_old_interactions"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM interactions_crmecoup
  WHERE created_at < NOW() - INTERVAL '2 years';

  GET DIAGNOSTICS deleted_count = ROW_COUNT;

  RETURN deleted_count;
END;
$$;


ALTER FUNCTION "public"."cleanup_old_interactions"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."cleanup_old_interactions"() IS 'Remove interações com mais de 2 anos. Executar mensalmente via cron.';



CREATE OR REPLACE FUNCTION "public"."cleanup_old_scheduled_messages"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM scheduled_messages_crmecoup
  WHERE status IN ('sent', 'cancelled')
    AND created_at < NOW() - INTERVAL '90 days';

  GET DIAGNOSTICS deleted_count = ROW_COUNT;

  RETURN deleted_count;
END;
$$;


ALTER FUNCTION "public"."cleanup_old_scheduled_messages"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."cleanup_old_scheduled_messages"() IS 'Remove mensagens enviadas/canceladas com mais de 90 dias';



CREATE OR REPLACE FUNCTION "public"."cleanup_webhook_events"() RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  DELETE FROM uazapi_webhook_events_crmecoup
   WHERE (status = 'processed' AND received_at < now() - interval '30 days')
      OR (status IN ('failed', 'abandoned', 'skipped') AND received_at < now() - interval '90 days');
$$;


ALTER FUNCTION "public"."cleanup_webhook_events"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."cleanup_webhook_events"() IS 'Fase 70-05: limpa eventos de webhook com status=processed mais antigos que 30 dias. failed ficam para auditoria.';



CREATE OR REPLACE FUNCTION "public"."client_payments_touch"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;


ALTER FUNCTION "public"."client_payments_touch"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."clone_automation"("p_automation_id" "uuid", "p_new_name" "text" DEFAULT NULL::"text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'auth', 'pg_temp'
    AS $$
DECLARE
  v_new_automation_id UUID;
  v_original_name TEXT;
  v_node_mapping JSONB := '{}';
  v_old_node_id UUID;
  v_new_node_id UUID;
BEGIN
  -- SEC (classe #260/#261): caller precisa ter acesso à org do recurso.
  IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.automations_crmecoup WHERE id = p_automation_id AND NOT user_has_org_access_crmecoup(auth.uid(), org_id)) THEN
    RAISE EXCEPTION 'forbidden: no access to resource org' USING ERRCODE = '42501';
  END IF;
  -- Buscar nome original
  SELECT name INTO v_original_name FROM automations_crmecoup WHERE id = p_automation_id;

  -- Criar nova automação (cópia)
  INSERT INTO automations_crmecoup (
    org_id, name, description, is_active, trigger_type, trigger_config, canvas_data, created_by
  )
  SELECT
    org_id,
    COALESCE(p_new_name, v_original_name || ' (Cópia)'),
    description,
    false, -- Sempre inativa ao clonar
    trigger_type,
    trigger_config,
    canvas_data,
    auth.uid()
  FROM automations_crmecoup
  WHERE id = p_automation_id
  RETURNING id INTO v_new_automation_id;

  -- Clonar nós e criar mapeamento
  FOR v_old_node_id IN
    SELECT id FROM automation_nodes_crmecoup WHERE automation_id = p_automation_id
  LOOP
    INSERT INTO automation_nodes_crmecoup (
      automation_id, node_type, node_subtype, label, config, position_x, position_y
    )
    SELECT
      v_new_automation_id, node_type, node_subtype, label, config, position_x + 50, position_y + 50
    FROM automation_nodes_crmecoup
    WHERE id = v_old_node_id
    RETURNING id INTO v_new_node_id;

    -- Adicionar ao mapeamento
    v_node_mapping := v_node_mapping || jsonb_build_object(v_old_node_id::text, v_new_node_id);
  END LOOP;

  -- Clonar edges com IDs mapeados
  INSERT INTO automation_edges_crmecoup (
    automation_id, source_node_id, target_node_id, source_handle, target_handle, condition_type, label
  )
  SELECT
    v_new_automation_id,
    (v_node_mapping->>source_node_id::text)::UUID,
    (v_node_mapping->>target_node_id::text)::UUID,
    source_handle,
    target_handle,
    condition_type,
    label
  FROM automation_edges_crmecoup
  WHERE automation_id = p_automation_id;

  RETURN v_new_automation_id;
END;
$$;


ALTER FUNCTION "public"."clone_automation"("p_automation_id" "uuid", "p_new_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."contacts_quota_check_trigger"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  -- Envelope defensivo: check_org_quota pode levantar EXCEPTION (hard block) -- esse eh o comportamento desejado
  PERFORM public.check_org_quota(NEW.org_id, 'contacts', 1);
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."contacts_quota_check_trigger"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."conversation_tags_sync_org_id"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_conv_org uuid;
  v_tag_org uuid;
BEGIN
  -- Deriva org_id da conversation se nao foi setado
  IF NEW.org_id IS NULL THEN
    SELECT org_id INTO v_conv_org
    FROM conversations_crmecoup
    WHERE id = NEW.conversation_id;

    IF v_conv_org IS NULL THEN
      RAISE EXCEPTION 'conversation % nao encontrada', NEW.conversation_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    NEW.org_id := v_conv_org;
  ELSE
    -- Confere consistência: org_id deve bater com a conversation
    SELECT org_id INTO v_conv_org
    FROM conversations_crmecoup
    WHERE id = NEW.conversation_id;

    IF v_conv_org IS NULL THEN
      RAISE EXCEPTION 'conversation % nao encontrada', NEW.conversation_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    IF v_conv_org <> NEW.org_id THEN
      RAISE EXCEPTION 'org_id mismatch: conversation_tags.org_id=% conversations.org_id=%',
        NEW.org_id, v_conv_org
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Valida que a tag pertence a mesma org
  SELECT org_id INTO v_tag_org
  FROM tags_crmecoup
  WHERE id = NEW.tag_id;

  IF v_tag_org IS NULL THEN
    RAISE EXCEPTION 'tag % nao encontrada', NEW.tag_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_tag_org <> NEW.org_id THEN
    RAISE EXCEPTION 'tag % pertence a org % e nao pode ser anexada a conversation da org %',
      NEW.tag_id, v_tag_org, NEW.org_id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END
$$;


ALTER FUNCTION "public"."conversation_tags_sync_org_id"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."conversation_tags_sync_org_id"() IS 'Sincroniza org_id de conversation_id e valida cross-org da tag. Fase 36-01.';



CREATE OR REPLACE FUNCTION "public"."count_tasks_by_status"("p_org_id" "uuid") RETURNS TABLE("status" "text", "count" bigint)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
    RAISE EXCEPTION 'forbidden: no access to org' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    t.status,
    COUNT(*)::BIGINT
  FROM public.tasks_crmecoup t
  WHERE t.org_id = p_org_id
  GROUP BY t.status;
END;
$$;


ALTER FUNCTION "public"."count_tasks_by_status"("p_org_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."count_tasks_by_status"("p_org_id" "uuid") IS 'Retorna contagem de tasks agrupadas por status para uma organização';



CREATE OR REPLACE FUNCTION "public"."create_api_key"("p_org_id" "uuid", "p_name" "text") RETURNS TABLE("api_key" "text", "key_prefix" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE v_key text; v_prefix text; v_hash text;
BEGIN
  -- service_role (auth.uid() NULL) passa; usuário precisa ser owner/admin (ou super/reseller pai).
  IF auth.uid() IS NOT NULL
     AND NOT (
       user_has_org_role_crmecoup(p_org_id, ARRAY['owner','admin'])
       OR is_super_admin_crmecoup(auth.uid())
       OR user_is_reseller_parent_of(p_org_id)
     ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';
  END IF;
  v_key := 'sk_' || encode(extensions.gen_random_bytes(24), 'hex');
  v_prefix := substr(v_key,1,11);
  v_hash := encode(extensions.digest(v_key,'sha256'),'hex');
  INSERT INTO api_keys_crmecoup(org_id,name,key_prefix,key_hash,created_by) VALUES(p_org_id,p_name,v_prefix,v_hash,auth.uid());
  RETURN QUERY SELECT v_key, v_prefix;
END; $$;


ALTER FUNCTION "public"."create_api_key"("p_org_id" "uuid", "p_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_audit_partition"("p_month_start" "date") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_partition_name text;
  v_start_ts timestamptz;
  v_end_ts timestamptz;
BEGIN
  v_partition_name := format('audit_log_crmecoup_%s', to_char(p_month_start, 'YYYYMM'));
  v_start_ts := p_month_start::timestamptz;
  v_end_ts := (p_month_start + interval '1 month')::timestamptz;

  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS public.%I PARTITION OF public.audit_log_crmecoup FOR VALUES FROM (%L) TO (%L)',
    v_partition_name, v_start_ts, v_end_ts
  );

  -- SEC: endurece a particao nova (RLS-off + TRUNCATE de anon/authenticated = exposicao do audit log).
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_partition_name);
  EXECUTE format('REVOKE TRUNCATE ON public.%I FROM anon, authenticated', v_partition_name);

  RAISE NOTICE 'Partition ready (RLS on, TRUNCATE revoked): % covers [%, %)', v_partition_name, v_start_ts, v_end_ts;
END;
$$;


ALTER FUNCTION "public"."create_audit_partition"("p_month_start" "date") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."create_audit_partition"("p_month_start" "date") IS 'Cria particao mensal em audit_log_crmecoup. Idempotente. Usado pelo cron diario.';



CREATE OR REPLACE FUNCTION "public"."create_first_super_admin"("admin_email" "text") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'auth', 'pg_temp'
    AS $$
DECLARE
    admin_user_id UUID;
    admin_count INTEGER;
BEGIN
    -- Verificar se já existe super admin
    SELECT COUNT(*) INTO admin_count FROM super_admins_crmecoup WHERE is_active = true;

    IF admin_count > 0 THEN
        RETURN 'Super admin já existe no sistema';
    END IF;

    -- Buscar usuário pelo email
    SELECT id INTO admin_user_id
    FROM auth.users
    WHERE email = admin_email
    LIMIT 1;

    IF admin_user_id IS NULL THEN
        RETURN 'Usuário não encontrado com o email: ' || admin_email;
    END IF;

    -- Criar super admin
    INSERT INTO super_admins_crmecoup (user_id, is_active, notes)
    VALUES (admin_user_id, true, 'Primeiro super admin criado automaticamente');

    RETURN 'Super admin criado com sucesso para: ' || admin_email;
END;
$$;


ALTER FUNCTION "public"."create_first_super_admin"("admin_email" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_organization_full_crmecoup"("org_name" "text", "owner_email" "text", "org_timezone" "text" DEFAULT 'America/Sao_Paulo'::"text", "org_industry" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'auth', 'pg_temp'
    AS $$
DECLARE
  v_org_id uuid;
  v_owner_id uuid;
  v_pipeline_id uuid;
BEGIN
  -- Only super admins can call this
  IF NOT is_super_admin_crmecoup(auth.uid()) THEN
    RAISE EXCEPTION 'Acesso negado: apenas super admins podem criar organizações';
  END IF;

  -- Find owner user by email
  SELECT id INTO v_owner_id FROM auth.users WHERE email = owner_email;
  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'Usuário com email % não encontrado', owner_email;
  END IF;

  -- Create organization
  INSERT INTO organizations_crmecoup (name, timezone, industry)
  VALUES (org_name, org_timezone, org_industry)
  RETURNING id INTO v_org_id;

  -- Create membership as owner
  INSERT INTO memberships_crmecoup (org_id, user_id, role)
  VALUES (v_org_id, v_owner_id, 'owner');

  -- Create default pipeline
  INSERT INTO pipelines_crmecoup (org_id, name, is_default)
  VALUES (v_org_id, 'Pipeline de Vendas', true)
  RETURNING id INTO v_pipeline_id;

  -- Create default stages
  INSERT INTO stages_crmecoup (org_id, pipeline_id, name, position) VALUES
    (v_org_id, v_pipeline_id, 'Novo Lead', 0),
    (v_org_id, v_pipeline_id, 'Em Contato', 1),
    (v_org_id, v_pipeline_id, 'Proposta Enviada', 2),
    (v_org_id, v_pipeline_id, 'Fechado', 3);

  RETURN jsonb_build_object(
    'id', v_org_id,
    'name', org_name,
    'timezone', org_timezone,
    'industry', org_industry,
    'owner_id', v_owner_id,
    'pipeline_id', v_pipeline_id
  );
END;
$$;


ALTER FUNCTION "public"."create_organization_full_crmecoup"("org_name" "text", "owner_email" "text", "org_timezone" "text", "org_industry" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_organization_with_owner_id"("org_name" "text", "p_owner_id" "uuid", "org_timezone" "text" DEFAULT 'America/Sao_Paulo'::"text", "org_industry" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_org_id uuid;
  v_pipeline_id uuid;
BEGIN
  -- Create organization
  INSERT INTO organizations_crmecoup (name, timezone, industry)
  VALUES (org_name, org_timezone, org_industry)
  RETURNING id INTO v_org_id;

  -- Create membership as owner
  INSERT INTO memberships_crmecoup (org_id, user_id, role)
  VALUES (v_org_id, p_owner_id, 'owner');

  -- Create default pipeline
  INSERT INTO pipelines_crmecoup (org_id, name, is_default)
  VALUES (v_org_id, 'Pipeline de Vendas', true)
  RETURNING id INTO v_pipeline_id;

  -- Create default stages
  INSERT INTO stages_crmecoup (org_id, pipeline_id, name, position) VALUES
    (v_org_id, v_pipeline_id, 'Novo Lead', 0),
    (v_org_id, v_pipeline_id, 'Em Contato', 1),
    (v_org_id, v_pipeline_id, 'Proposta Enviada', 2),
    (v_org_id, v_pipeline_id, 'Fechado', 3);

  RETURN jsonb_build_object(
    'id', v_org_id,
    'name', org_name,
    'timezone', org_timezone,
    'industry', org_industry,
    'owner_id', p_owner_id,
    'pipeline_id', v_pipeline_id
  );
END;
$$;


ALTER FUNCTION "public"."create_organization_with_owner_id"("org_name" "text", "p_owner_id" "uuid", "org_timezone" "text", "org_industry" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_profile_crmecoup"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'auth', 'pg_temp'
    AS $$
DECLARE
    user_org_id UUID;
    user_email TEXT;
BEGIN
    -- Buscar org_id do usuário
    SELECT org_id INTO user_org_id
    FROM memberships_crmecoup
    WHERE user_id = NEW.user_id
    LIMIT 1;
    
    -- Buscar email do usuário
    SELECT email INTO user_email
    FROM auth.users
    WHERE id = NEW.user_id;
    
    -- Criar perfil se org_id foi encontrado
    IF user_org_id IS NOT NULL THEN
        INSERT INTO profiles_crmecoup (user_id, org_id, nome, email)
        VALUES (
            NEW.user_id,
            user_org_id,
            COALESCE(user_email, 'Usuário ' || SUBSTRING(NEW.user_id::TEXT, 1, 8)),
            COALESCE(user_email, 'usuario@empresa.com')
        )
        ON CONFLICT (user_id, org_id) DO NOTHING;
    END IF;
    
    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."create_profile_crmecoup"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."current_org_matches"("org_id_param" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  current_org UUID;
BEGIN
  -- Buscar org_id do contexto do usuário
  SELECT current_org_id INTO current_org
  FROM user_context_crmecoup
  WHERE user_id = auth.uid();

  -- Se não houver org setada, retorna false
  IF current_org IS NULL THEN
    RETURN false;
  END IF;

  -- Retorna true se a org_id bate com a do contexto
  RETURN current_org = org_id_param;
EXCEPTION
  WHEN OTHERS THEN
    RETURN false;
END;
$$;


ALTER FUNCTION "public"."current_org_matches"("org_id_param" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."current_org_matches"("org_id_param" "uuid") IS 'Verifica se a org_id fornecida corresponde à organização ativa do usuário. Usado nas políticas RLS.';



CREATE OR REPLACE FUNCTION "public"."deal_tags_validate_org_id"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_deal_org uuid;
  v_tag_org uuid;
BEGIN
  -- Confere consistencia: org_id deve bater com a deal
  SELECT org_id INTO v_deal_org
  FROM deals_crmecoup
  WHERE id = NEW.deal_id;

  IF v_deal_org IS NULL THEN
    RAISE EXCEPTION 'deal % nao encontrada', NEW.deal_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_deal_org <> NEW.org_id THEN
    RAISE EXCEPTION 'org_id mismatch: deal_tags.org_id=% deals.org_id=%',
      NEW.org_id, v_deal_org
      USING ERRCODE = 'check_violation';
  END IF;

  -- Valida que a tag pertence a mesma org
  SELECT org_id INTO v_tag_org
  FROM tags_crmecoup
  WHERE id = NEW.tag_id;

  IF v_tag_org IS NULL THEN
    RAISE EXCEPTION 'tag % nao encontrada', NEW.tag_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_tag_org <> NEW.org_id THEN
    RAISE EXCEPTION 'tag % pertence a org % e nao pode ser anexada a deal da org %',
      NEW.tag_id, v_tag_org, NEW.org_id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END
$$;


ALTER FUNCTION "public"."deal_tags_validate_org_id"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."deal_tags_validate_org_id"() IS 'Valida que tag.org_id == row.org_id == deal.org_id em deal_tags. Fase 36-01.';



CREATE OR REPLACE FUNCTION "public"."dispatch_due_scheduled_campaigns"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'net', 'vault', 'pg_temp'
    AS $$
DECLARE v_c RECORD; v_n int := 0; v_url text; v_secret text;
BEGIN
  SELECT value INTO v_url FROM app_config_internal WHERE key = 'supabase_url';
  SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  IF v_url IS NULL OR v_secret IS NULL THEN
    RAISE WARNING 'dispatch_due_scheduled_campaigns: config ausente'; RETURN NULL;
  END IF;
  FOR v_c IN
    SELECT id FROM public.campaigns_crmecoup
     WHERE status = 'scheduled' AND scheduled_at IS NOT NULL
       AND scheduled_at <= now()
     ORDER BY scheduled_at LIMIT 10
  LOOP
    PERFORM net.http_post(
      url := v_url || '/functions/v1/campaigns-process',
      headers := jsonb_build_object('Content-Type','application/json',
                                    'x-cron-secret', v_secret),
      body := jsonb_build_object('action','start_campaign','campaign_id', v_c.id),
      timeout_milliseconds := 30000);
    v_n := v_n + 1;
  END LOOP;
  RETURN jsonb_build_object('dispatched', v_n, 'ts', now());
END $$;


ALTER FUNCTION "public"."dispatch_due_scheduled_campaigns"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."dispatch_org_webhooks_http"("p_org_id" "uuid", "p_event" "text", "p_payload" "jsonb") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'net', 'extensions'
    AS $$
DECLARE
  v_supabase_url TEXT;
  v_service_role_key TEXT;
BEGIN
  IF p_org_id IS NULL OR p_event IS NULL THEN
    RETURN;
  END IF;

  -- Curto-circuito: nada a fazer se não há webhook ativo pra este evento.
  IF NOT EXISTS (
    SELECT 1 FROM public.org_webhooks_crmecoup
    WHERE org_id = p_org_id AND event = p_event AND is_active = true
  ) THEN
    RETURN;
  END IF;

  SELECT value INTO v_service_role_key FROM app_config_internal WHERE key = 'service_role_key';
  SELECT value INTO v_supabase_url FROM app_config_internal WHERE key = 'supabase_url';
  IF v_supabase_url IS NULL OR v_supabase_url = '' OR v_service_role_key IS NULL OR v_service_role_key = '' THEN
    RAISE WARNING 'dispatch_org_webhooks_http: app_config_internal incompleto';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_supabase_url || '/functions/v1/dispatch-webhooks',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_service_role_key
    ),
    body := jsonb_build_object('org_id', p_org_id, 'event', p_event, 'payload', p_payload)
  );
END;
$$;


ALTER FUNCTION "public"."dispatch_org_webhooks_http"("p_org_id" "uuid", "p_event" "text", "p_payload" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."drop_old_audit_partitions"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
DECLARE
  r record;
  v_cutoff date := (now() - interval '365 days')::date;
  v_partition_month date;
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_inherits i ON i.inhrelid = c.oid
    JOIN pg_class parent ON parent.oid = i.inhparent
    WHERE parent.relname = 'audit_log_crmecoup'
      AND parent.relnamespace = 'public'::regnamespace
      AND c.relname ~ '^audit_log_crmecoup_[0-9]{6}$'
  LOOP
    -- Extrair YYYYMM do nome e converter pra date (primeiro dia daquele mes)
    BEGIN
      v_partition_month := to_date(
        substring(r.relname from 'audit_log_crmecoup_(\d{6})'),
        'YYYYMM'
      );
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Nao parseou particao %: %', r.relname, SQLERRM;
      CONTINUE;
    END;

    IF v_partition_month < date_trunc('month', v_cutoff)::date THEN
      EXECUTE format('DROP TABLE IF EXISTS public.%I', r.relname);
      RAISE NOTICE 'Dropped old partition: % (month %)', r.relname, v_partition_month;
    END IF;
  END LOOP;
END;
$_$;


ALTER FUNCTION "public"."drop_old_audit_partitions"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."drop_old_audit_partitions"() IS 'Remove particoes de audit_log_crmecoup > 365 dias. Retention via DROP PARTITION (rapido, sem vacuum). Usado pelo cron diario.';



CREATE OR REPLACE FUNCTION "public"."enforce_membership_field_permissions"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
DECLARE
  v_is_admin BOOLEAN;
BEGIN
  -- Apenas aplica restricao quando o proprio usuario esta se atualizando
  IF auth.uid() = NEW.user_id THEN
    -- Verifica se tentou alterar campos que so admin pode mudar
    IF NEW.is_attendant IS DISTINCT FROM OLD.is_attendant
       OR NEW.max_concurrent_chats IS DISTINCT FROM OLD.max_concurrent_chats
       OR NEW.attendant_channels IS DISTINCT FROM OLD.attendant_channels
       OR NEW.role IS DISTINCT FROM OLD.role
       OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
      -- Checa se o proprio usuario eh admin/owner (pode se auto-alterar se ja for admin)
      SELECT EXISTS (
        SELECT 1 FROM memberships_crmecoup m
        WHERE m.user_id = auth.uid() AND m.org_id = NEW.org_id
          AND m.role IN ('owner','admin')
      ) INTO v_is_admin;
      IF NOT v_is_admin THEN
        RAISE EXCEPTION 'Apenas admin/owner pode alterar is_attendant, max_concurrent_chats, attendant_channels, role ou expires_at neste membership';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."enforce_membership_field_permissions"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."enforce_membership_field_permissions"() IS 'Trigger BEFORE UPDATE em memberships_crmecoup. Bloqueia self-update de is_attendant, max_concurrent_chats, attendant_channels e role quando o usuario nao e admin/owner da org.';



CREATE OR REPLACE FUNCTION "public"."enforce_org_hierarchy_depth"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_parent_parent uuid;
  v_parent_type text;
BEGIN
  IF NEW.parent_org_id IS NULL THEN
    RETURN NEW;
  END IF;
  -- Evitar parent_org_id = id (self-parent)
  IF NEW.parent_org_id = NEW.id THEN
    RAISE EXCEPTION 'Org cannot be its own parent (id=%)', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT parent_org_id, org_type INTO v_parent_parent, v_parent_type
  FROM public.organizations_crmecoup WHERE id = NEW.parent_org_id;
  -- Parent tem que existir
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent org % nao existe', NEW.parent_org_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  -- Parent nao pode ter parent (max 2 niveis)
  IF v_parent_parent IS NOT NULL THEN
    RAISE EXCEPTION 'Hierarquia maxima: 2 niveis (reseller -> end_customer). Tentou criar neto de %', NEW.parent_org_id
      USING ERRCODE = 'check_violation';
  END IF;
  -- Parent tem que ser reseller (ou platform)
  IF v_parent_type NOT IN ('reseller','platform') THEN
    RAISE EXCEPTION 'Parent org % nao e reseller/platform (org_type=%)', NEW.parent_org_id, v_parent_type
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."enforce_org_hierarchy_depth"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."enforce_org_privileged_columns"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  -- Sistema (service_role/migração/Asaas: auth.uid() NULL) e super_admin: liberados.
  IF auth.uid() IS NULL OR is_super_admin_crmecoup(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.javascript_node_enabled IS DISTINCT FROM OLD.javascript_node_enabled
     OR NEW.billing_status IS DISTINCT FROM OLD.billing_status
     OR NEW.plan_id IS DISTINCT FROM OLD.plan_id
     OR NEW.org_type IS DISTINCT FROM OLD.org_type
     OR NEW.parent_org_id IS DISTINCT FROM OLD.parent_org_id
     OR NEW.cancel_at_period_end IS DISTINCT FROM OLD.cancel_at_period_end
     OR NEW.asaas_subaccount_id IS DISTINCT FROM OLD.asaas_subaccount_id
     OR NEW.asaas_subaccount_api_key_encrypted IS DISTINCT FROM OLD.asaas_subaccount_api_key_encrypted
     OR NEW.asaas_customer_id IS DISTINCT FROM OLD.asaas_customer_id
     OR NEW.asaas_subscription_id IS DISTINCT FROM OLD.asaas_subscription_id
     OR NEW.asaas_wallet_id IS DISTINCT FROM OLD.asaas_wallet_id
     OR NEW.account_status_jsonb IS DISTINCT FROM OLD.account_status_jsonb
  THEN
    RAISE EXCEPTION 'forbidden: only super_admin can change privileged org columns (plan/billing/hierarchy/asaas/kyc/js_node)'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."enforce_org_privileged_columns"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."enforce_org_privileged_columns"() IS 'SEC: bloqueia owner/admin comum de auto-escalar billing_status/javascript_node_enabled/plan_id/org_type/parent_org_id. Só super_admin ou service_role (auth.uid NULL). Ver 20260615040000.';



CREATE OR REPLACE FUNCTION "public"."evaluate_pipeline_rules"("org_id_param" "uuid", "channel_type_param" "text" DEFAULT NULL::"text", "channel_provider_param" "text" DEFAULT NULL::"text", "message_body_param" "text" DEFAULT NULL::"text", "contact_attributes_param" "jsonb" DEFAULT '{}'::"jsonb", "contact_phone_param" "text" DEFAULT NULL::"text") RETURNS TABLE("pipeline_id" "uuid", "stage_id" "uuid", "assignee_id" "uuid", "rule_name" "text")
    LANGUAGE "plpgsql"
    AS $$
DECLARE
    rule_record RECORD;
    conditions_json JSONB;
    keywords_array TEXT[];
    keyword TEXT;
    message_lower TEXT;
    rule_count INTEGER := 0;
BEGIN
    -- Debug logging
    RAISE LOG 'evaluate_pipeline_rules called with: org_id=%, channel_type=%, message_body=%, contact_phone=%',
        org_id_param, channel_type_param, COALESCE(LEFT(message_body_param, 50), 'NULL'), contact_phone_param;

    -- Convert message to lowercase for case-insensitive matching
    message_lower := LOWER(COALESCE(message_body_param, ''));
    RAISE LOG 'Message converted to lowercase: %', LEFT(message_lower, 100);

    -- Count active rules for this organization
    SELECT COUNT(*) INTO rule_count
    FROM pipeline_rules_crmecoup r
    WHERE r.org_id = org_id_param AND r.is_active = true;

    RAISE LOG 'Found % active rules for organization %', rule_count, org_id_param;

    -- Get all active rules for this organization, ordered by priority
    FOR rule_record IN
        SELECT r.*, p.name as pipeline_name
        FROM pipeline_rules_crmecoup r
        JOIN pipelines_crmecoup p ON r.target_pipeline_id = p.id
        WHERE r.org_id = org_id_param
        AND r.is_active = true
        ORDER BY r.priority DESC, r.created_at ASC
    LOOP
        conditions_json := rule_record.conditions;
        RAISE LOG 'Evaluating rule: % (priority: %) with conditions: %',
            rule_record.name, rule_record.priority, conditions_json;

        -- Check channel type condition
        IF conditions_json ? 'channel_type' THEN
            RAISE LOG 'Checking channel_type: expected=%, actual=%',
                conditions_json->>'channel_type', channel_type_param;
            IF channel_type_param IS NULL OR
               conditions_json->>'channel_type' != channel_type_param THEN
                RAISE LOG 'Rule % failed channel_type check', rule_record.name;
                CONTINUE;
            END IF;
            RAISE LOG 'Rule % passed channel_type check', rule_record.name;
        END IF;

        -- Check channel provider condition
        IF conditions_json ? 'channel_provider' THEN
            RAISE LOG 'Checking channel_provider: expected=%, actual=%',
                conditions_json->>'channel_provider', channel_provider_param;
            IF channel_provider_param IS NULL OR
               conditions_json->>'channel_provider' != channel_provider_param THEN
                RAISE LOG 'Rule % failed channel_provider check', rule_record.name;
                CONTINUE;
            END IF;
            RAISE LOG 'Rule % passed channel_provider check', rule_record.name;
        END IF;

        -- Check keywords condition
        IF conditions_json ? 'keywords' THEN
            keywords_array := ARRAY(SELECT jsonb_array_elements_text(conditions_json->'keywords'));
            RAISE LOG 'Checking keywords: % against message: %',
                keywords_array, LEFT(message_lower, 100);

            IF message_body_param IS NULL THEN
                RAISE LOG 'Rule % failed - no message body', rule_record.name;
                CONTINUE;
            END IF;

            -- Check if any keyword matches
            DECLARE
                keyword_found BOOLEAN := false;
            BEGIN
                FOREACH keyword IN ARRAY keywords_array
                LOOP
                    RAISE LOG 'Testing keyword "%" in message "%"', LOWER(keyword), LEFT(message_lower, 100);
                    IF message_lower LIKE '%' || LOWER(keyword) || '%' THEN
                        keyword_found := true;
                        RAISE LOG 'KEYWORD MATCH! Found "%" in message', keyword;
                        EXIT;
                    END IF;
                END LOOP;

                IF NOT keyword_found THEN
                    RAISE LOG 'Rule % failed keyword check - no keywords matched', rule_record.name;
                    CONTINUE;
                END IF;
                RAISE LOG 'Rule % passed keyword check', rule_record.name;
            END;
        END IF;

        -- Check contact phone condition (for specific numbers)
        IF conditions_json ? 'contact_phone' THEN
            RAISE LOG 'Checking contact_phone: expected=%, actual=%',
                conditions_json->>'contact_phone', contact_phone_param;
            IF contact_phone_param IS NULL OR
               conditions_json->>'contact_phone' != contact_phone_param THEN
                RAISE LOG 'Rule % failed contact_phone check', rule_record.name;
                CONTINUE;
            END IF;
            RAISE LOG 'Rule % passed contact_phone check', rule_record.name;
        END IF;

        -- Check contact attributes condition
        IF conditions_json ? 'contact_attributes' THEN
            DECLARE
                required_attrs JSONB := conditions_json->'contact_attributes';
                attr_key TEXT;
                attr_value TEXT;
                contact_value TEXT;
                attrs_match BOOLEAN := true;
            BEGIN
                RAISE LOG 'Checking contact_attributes: required=%, actual=%',
                    required_attrs, contact_attributes_param;

                -- Check if all required attributes match
                FOR attr_key, attr_value IN SELECT * FROM jsonb_each_text(required_attrs)
                LOOP
                    contact_value := contact_attributes_param->>attr_key;
                    RAISE LOG 'Checking attribute %: expected=%, actual=%',
                        attr_key, attr_value, COALESCE(contact_value, 'NULL');
                    IF contact_value IS NULL OR contact_value != attr_value THEN
                        attrs_match := false;
                        EXIT;
                    END IF;
                END LOOP;

                IF NOT attrs_match THEN
                    RAISE LOG 'Rule % failed contact_attributes check', rule_record.name;
                    CONTINUE;
                END IF;
                RAISE LOG 'Rule % passed contact_attributes check', rule_record.name;
            END;
        END IF;

        -- Check business hours condition
        IF conditions_json ? 'business_hours_only' AND
           (conditions_json->>'business_hours_only')::boolean = true THEN
            DECLARE
                current_hour INTEGER := EXTRACT(hour FROM NOW() AT TIME ZONE 'America/Sao_Paulo');
            BEGIN
                RAISE LOG 'Checking business_hours: current_hour=% (must be between 9-17)', current_hour;
                -- Check if current time is within business hours (9-18 BRT)
                IF current_hour NOT BETWEEN 9 AND 17 THEN
                    RAISE LOG 'Rule % failed business_hours check', rule_record.name;
                    CONTINUE;
                END IF;
                RAISE LOG 'Rule % passed business_hours check', rule_record.name;
            END;
        END IF;

        -- If we reach here, all conditions matched!
        RAISE LOG 'RULE MATCHED! Rule: %, Pipeline: %, Stage: %',
            rule_record.name, rule_record.target_pipeline_id, rule_record.target_stage_id;

        RETURN QUERY SELECT
            rule_record.target_pipeline_id,
            rule_record.target_stage_id,
            rule_record.assignee_id,
            rule_record.name;
        RETURN;
    END LOOP;

    -- No rules matched, return default pipeline's first stage by position
    RAISE LOG 'No rules matched, returning default pipeline';
    RETURN QUERY
    SELECT
        p.id as pipeline_id,
        s.id as stage_id,
        NULL::UUID as assignee_id,
        'Default Pipeline'::TEXT as rule_name
    FROM pipelines_crmecoup p
    JOIN stages_crmecoup s ON s.pipeline_id = p.id
    WHERE p.org_id = org_id_param
    AND p.is_default = true
    ORDER BY s.position ASC
    LIMIT 1;
END;
$$;


ALTER FUNCTION "public"."evaluate_pipeline_rules"("org_id_param" "uuid", "channel_type_param" "text", "channel_provider_param" "text", "message_body_param" "text", "contact_attributes_param" "jsonb", "contact_phone_param" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."evaluate_pipeline_rules"("org_id_param" "uuid", "channel_type_param" "text", "channel_provider_param" "text", "message_body_param" "text", "contact_attributes_param" "jsonb", "contact_phone_param" "text") IS 'Avalia regras de pipeline e retorna o pipeline/stage para um novo lead. Fallback usa ORDER BY position ASC (Fase 68-04).';



CREATE OR REPLACE FUNCTION "public"."execute_automation_immediately"("p_automation_id" "uuid", "p_org_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb" DEFAULT '{}'::"jsonb") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'auth', 'pg_temp'
    AS $$
DECLARE
  v_execution_id UUID;
  v_request_id BIGINT;
BEGIN
  -- SEC (caller-auth + org-consistency) — ver cabeçalho.
  IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
    RAISE EXCEPTION 'forbidden: no access to org' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM automations_crmecoup WHERE id = p_automation_id AND org_id = p_org_id) THEN
    RAISE EXCEPTION 'forbidden: automation does not belong to org' USING ERRCODE = '42501';
  END IF;
  -- Criar registro de execução
  INSERT INTO automation_executions_crmecoup (
    automation_id,
    org_id,
    trigger_data,
    context_data,
    status
  ) VALUES (
    p_automation_id,
    p_org_id,
    p_trigger_data,
    p_context,
    'pending'
  )
  RETURNING id INTO v_execution_id;

  RAISE NOTICE '[execute_automation_immediately] Created execution % for automation %',
    v_execution_id, p_automation_id;

  -- Chamar automation-executor via HTTP IMEDIATAMENTE
  BEGIN
    v_request_id := call_automation_executor_simple(
      p_automation_id,
      v_execution_id,
      p_trigger_data,
      p_context
    );

    IF v_request_id IS NOT NULL THEN
      RAISE NOTICE '[execute_automation_immediately] HTTP request % queued for immediate execution',
        v_request_id;
    ELSE
      RAISE WARNING '[execute_automation_immediately] HTTP request returned NULL';
    END IF;
  EXCEPTION
    WHEN OTHERS THEN
      RAISE WARNING '[execute_automation_immediately] Error calling executor: %', SQLERRM;
  END;

  RETURN v_execution_id;
END;
$$;


ALTER FUNCTION "public"."execute_automation_immediately"("p_automation_id" "uuid", "p_org_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."execute_automation_immediately"("p_automation_id" "uuid", "p_org_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") IS 'Executa uma automação imediatamente chamando automation-executor via HTTP (para triggers de evento)';



CREATE OR REPLACE FUNCTION "public"."fail_stale_boost_leads"("p_boost_id" "uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE v_n integer;
BEGIN
  UPDATE public.boost_leads_crmecoup
     SET status = 'failed', error_message = 'worker timeout (processing > 10min)',
         processed_at = now()
   WHERE boost_id = p_boost_id AND status = 'processing'
     AND created_at < now() - interval '10 minutes';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;


ALTER FUNCTION "public"."fail_stale_boost_leads"("p_boost_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."fail_stale_campaign_messages"("p_campaign_id" "uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE v_n integer;
BEGIN
  UPDATE public.messages_crmecoup
     SET status = 'failed',
         error_json = jsonb_build_object('error','worker timeout (sending > 10min)')
   WHERE campaign_id = p_campaign_id AND status = 'sending'
     AND COALESCE((metadata_json->>'campaign_sending_started_at')::timestamptz,
                  created_at) < now() - interval '10 minutes';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;


ALTER FUNCTION "public"."fail_stale_campaign_messages"("p_campaign_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."find_or_create_conversation"("p_contact_id" "uuid", "p_channel_id" "uuid", "p_org_id" "uuid") RETURNS "uuid"
    LANGUAGE "plpgsql"
    AS $$
DECLARE
    existing_conversation_id UUID;
    new_conversation_id UUID;
BEGIN
    -- Try to find existing conversation
    SELECT id INTO existing_conversation_id
    FROM conversations_crmecoup 
    WHERE contact_id = p_contact_id 
    AND channel_id = p_channel_id 
    AND org_id = p_org_id
    LIMIT 1;
    
    IF existing_conversation_id IS NOT NULL THEN
        RAISE LOG 'Found existing conversation: %', existing_conversation_id;
        RETURN existing_conversation_id;
    END IF;
    
    -- Create new conversation with INSERT ... ON CONFLICT
    INSERT INTO conversations_crmecoup (
        contact_id,
        channel_id,
        org_id,
        status,
        created_at,
        updated_at
    ) VALUES (
        p_contact_id,
        p_channel_id,
        p_org_id,
        'open',
        NOW(),
        NOW()
    )
    ON CONFLICT (contact_id, channel_id, org_id) 
    DO UPDATE SET updated_at = NOW()
    RETURNING id INTO new_conversation_id;
    
    RAISE LOG 'Created or found conversation: %', new_conversation_id;
    RETURN new_conversation_id;
END;
$$;


ALTER FUNCTION "public"."find_or_create_conversation"("p_contact_id" "uuid", "p_channel_id" "uuid", "p_org_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."find_user_by_email"("p_email" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  RETURN (SELECT id FROM auth.users WHERE email = p_email LIMIT 1);
END;
$$;


ALTER FUNCTION "public"."find_user_by_email"("p_email" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."find_user_by_email_crmecoup"("target_email" "text") RETURNS TABLE("user_id" "uuid", "email" "text", "full_name" "text")
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'auth', 'pg_temp'
    AS $$
  SELECT 
    u.id as user_id,
    u.email::text,
    COALESCE(
      (u.raw_user_meta_data->>'full_name')::text,
      (u.raw_user_meta_data->>'name')::text,
      u.email::text
    ) as full_name
  FROM auth.users u
  WHERE u.email = target_email
    AND is_super_admin_crmecoup(auth.uid());
$$;


ALTER FUNCTION "public"."find_user_by_email_crmecoup"("target_email" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."fn_channels_quota_decrement"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
BEGIN
  UPDATE public.usage_counters_crmecoup
  SET value = GREATEST(0, value - 1), last_updated = now()
  WHERE org_id = OLD.org_id AND metric = 'channels' AND period = 'TOTAL';
  RETURN OLD;
END $$;


ALTER FUNCTION "public"."fn_channels_quota_decrement"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."fn_channels_quota_decrement"() IS 'Decrementa usage_counters channels (period=TOTAL) ao deletar. Soft enforce 2026-06-15.';



CREATE OR REPLACE FUNCTION "public"."fn_contacts_quota_decrement"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
BEGIN
  UPDATE public.usage_counters_crmecoup
  SET value = GREATEST(0, value - 1), last_updated = now()
  WHERE org_id = OLD.org_id AND metric = 'contacts' AND period = 'TOTAL';
  RETURN OLD;
END $$;


ALTER FUNCTION "public"."fn_contacts_quota_decrement"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."fn_contacts_quota_decrement"() IS 'Decrementa usage_counters contacts (period=TOTAL) ao deletar. Soft enforce 2026-06-15.';



CREATE OR REPLACE FUNCTION "public"."fn_increment_unread_count"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF NEW.direction = 'in' THEN
    UPDATE conversations_crmecoup
       SET unread_count = unread_count + 1
     WHERE id = NEW.conversation_id;
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."fn_increment_unread_count"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."fn_message_unread_undelete"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF NEW.direction = 'in' THEN
    UPDATE conversations_crmecoup
       SET is_read = false,
           deleted_at = NULL
     WHERE id = NEW.conversation_id
       AND (is_read = true OR deleted_at IS NOT NULL);
  ELSE
    UPDATE conversations_crmecoup
       SET deleted_at = NULL
     WHERE id = NEW.conversation_id
       AND deleted_at IS NOT NULL;
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."fn_message_unread_undelete"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."fn_message_unread_undelete"() IS 'Fase 62: inbound -> is_read=false; qualquer msg nova nao-privada -> deleted_at=NULL (undelete).';



CREATE OR REPLACE FUNCTION "public"."fn_pipeline_single_default"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  IF NEW.is_default THEN
    UPDATE pipelines_crmecoup SET is_default = false
    WHERE org_id = NEW.org_id AND id <> NEW.id AND is_default = true;
  END IF;
  RETURN NEW;
END $$;


ALTER FUNCTION "public"."fn_pipeline_single_default"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_active_automations_by_trigger"("p_org_id" "uuid", "p_trigger_type" "text") RETURNS TABLE("automation_id" "uuid", "automation_name" "text", "trigger_config" "jsonb")
    LANGUAGE "sql" STABLE
    AS $$
  SELECT id, name, trigger_config
  FROM automations_crmecoup
  WHERE org_id = p_org_id
  AND trigger_type = p_trigger_type
  AND is_active = true
  ORDER BY created_at DESC;
$$;


ALTER FUNCTION "public"."get_active_automations_by_trigger"("p_org_id" "uuid", "p_trigger_type" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_admin_mrr_timeseries"("p_months" integer DEFAULT 12) RETURNS TABLE("month" "date", "mrr_cents" bigint, "reseller_count" integer, "new_count" integer, "churned_count" integer, "churn_rate" numeric)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
BEGIN
  -- Super admin gate (signature: is_super_admin_crmecoup(user_id_param UUID))
  IF NOT public.is_super_admin_crmecoup(auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden: super admin only' USING ERRCODE = '42501';
  END IF;

  -- Clamp p_months entre 1 e 24 (intervalo da view)
  p_months := GREATEST(1, LEAST(24, COALESCE(p_months, 12)));

  RETURN QUERY
    SELECT
      v.month,
      v.mrr_cents,
      v.reseller_count,
      v.new_count,
      v.churned_count,
      v.churn_rate
    FROM public.v_admin_reseller_mrr_monthly v
    WHERE v.month >= date_trunc('month', NOW() - (p_months || ' months')::interval)::date
    ORDER BY v.month ASC;
END;
$$;


ALTER FUNCTION "public"."get_admin_mrr_timeseries"("p_months" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_admin_mrr_timeseries"("p_months" integer) IS 'Fase 24-08: retorna p_months (1..24, default 12) ultimos meses da view v_admin_reseller_mrr_monthly. Gate: super_admin ativo (is_super_admin_crmecoup).';



CREATE OR REPLACE FUNCTION "public"."get_all_organization_stats"() RETURNS SETOF json
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  -- Only super admins can call this
  IF NOT is_super_admin_crmecoup(auth.uid()) THEN
    RAISE EXCEPTION 'Access denied: super admin required';
  END IF;

  RETURN QUERY
  SELECT json_build_object(
    'org_id', o.id,
    'org_name', o.name,
    'created_at', o.created_at,
    'lead_creation_mode', o.lead_creation_mode,
    'total_users', (SELECT count(*) FROM memberships_crmecoup m WHERE m.org_id = o.id),
    'total_deals', (SELECT count(*) FROM deals_crmecoup d WHERE d.org_id = o.id),
    'total_contacts', (SELECT count(*) FROM contacts_crmecoup c WHERE c.org_id = o.id),
    'total_conversations', (SELECT count(*) FROM conversations_crmecoup conv WHERE conv.org_id = o.id),
    'total_pipelines', (SELECT count(*) FROM pipelines_crmecoup p WHERE p.org_id = o.id),
    'total_channels', (SELECT count(*) FROM channels_crmecoup ch WHERE ch.org_id = o.id),
    'total_pipeline_value', COALESCE((SELECT sum(value) FROM deals_crmecoup d WHERE d.org_id = o.id), 0),
    'deals_last_30_days', (SELECT count(*) FROM deals_crmecoup d WHERE d.org_id = o.id AND d.created_at > now() - interval '30 days'),
    'conversations_last_30_days', (SELECT count(*) FROM conversations_crmecoup conv WHERE conv.org_id = o.id AND conv.created_at > now() - interval '30 days')
  )
  FROM organizations_crmecoup o
  ORDER BY o.created_at DESC;
END;
$$;


ALTER FUNCTION "public"."get_all_organization_stats"() OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."conversations_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "channel_id" "uuid",
    "contact_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'open'::"text" NOT NULL,
    "assignee_id" "uuid",
    "last_message_at" timestamp with time zone DEFAULT "now"(),
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "is_read" boolean DEFAULT false NOT NULL,
    "conversation_key" "text",
    "platform" "text",
    "is_ai_enabled" boolean DEFAULT true,
    "handover_reason" "text",
    "handed_over_at" timestamp with time zone,
    "handed_over_by" "uuid",
    "deleted_at" timestamp with time zone,
    "priority" "text" DEFAULT 'medium'::"text" NOT NULL,
    "waiting_since" timestamp with time zone,
    "first_reply_at" timestamp with time zone,
    "snoozed_until" timestamp with time zone,
    "resolved_at" timestamp with time zone,
    "last_message_from" "text",
    "last_attendant_message_at" timestamp with time zone,
    "first_attendant_message_at" timestamp with time zone,
    "outside_hours_replied_at" timestamp with time zone,
    "temporarily_ai_due_to_no_attendant" boolean DEFAULT false NOT NULL,
    "last_inbound_message_at" timestamp with time zone,
    "unread_count" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "conversations_crmecoup_last_message_from_check" CHECK (("last_message_from" = ANY (ARRAY['contact'::"text", 'attendant'::"text", 'ai'::"text", 'system'::"text"]))),
    CONSTRAINT "conversations_crmecoup_priority_check" CHECK (("priority" = ANY (ARRAY['low'::"text", 'medium'::"text", 'high'::"text", 'urgent'::"text"]))),
    CONSTRAINT "conversations_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['open'::"text", 'assigned'::"text", 'pending'::"text", 'resolved'::"text", 'snoozed'::"text", 'closed'::"text"])))
);

ALTER TABLE ONLY "public"."conversations_crmecoup" REPLICA IDENTITY FULL;


ALTER TABLE "public"."conversations_crmecoup" OWNER TO "postgres";


COMMENT ON COLUMN "public"."conversations_crmecoup"."channel_id" IS 'ONDA0 GES-CH-01: NULL = canal removido (conversa preservada). UI mostra "canal removido" e bloqueia envio.';



COMMENT ON COLUMN "public"."conversations_crmecoup"."is_read" IS 'Indica se a conversa foi lida pelo usuário. Usado para indicadores visuais (negrito)';



COMMENT ON COLUMN "public"."conversations_crmecoup"."is_ai_enabled" IS 'Se true, AI responde automaticamente. Se false, aguarda atendimento humano';



COMMENT ON COLUMN "public"."conversations_crmecoup"."handover_reason" IS 'Motivo da transferência para humano (ex: "Cliente solicitou", "Dúvida complexa")';



COMMENT ON COLUMN "public"."conversations_crmecoup"."handed_over_at" IS 'Timestamp de quando foi transferido para humano';



COMMENT ON COLUMN "public"."conversations_crmecoup"."handed_over_by" IS 'UUID do usuário que solicitou handover (NULL se AI solicitou)';



COMMENT ON COLUMN "public"."conversations_crmecoup"."deleted_at" IS 'Soft delete timestamp. NULL = ativa, NOT NULL = excluida mas preservada para auditoria';



COMMENT ON COLUMN "public"."conversations_crmecoup"."priority" IS 'Prioridade: low, medium, high, urgent. Default: medium.';



COMMENT ON COLUMN "public"."conversations_crmecoup"."waiting_since" IS 'Timestamp de quando o cliente enviou a ultima msg sem resposta do agente. NULL = agente ja respondeu.';



COMMENT ON COLUMN "public"."conversations_crmecoup"."first_reply_at" IS 'Timestamp da primeira resposta do agente na conversa. Para metricas de first response time.';



COMMENT ON COLUMN "public"."conversations_crmecoup"."snoozed_until" IS 'Data/hora em que a conversa snoozed deve reaparecer. NULL = nao snoozed.';



COMMENT ON COLUMN "public"."conversations_crmecoup"."resolved_at" IS 'Timestamp de quando a conversa foi resolvida/fechada. Setada automaticamente via trigger.';



COMMENT ON COLUMN "public"."conversations_crmecoup"."last_message_from" IS 'Origem da ultima mensagem: contact, attendant, ai, system.';



COMMENT ON COLUMN "public"."conversations_crmecoup"."last_attendant_message_at" IS 'Timestamp da ultima mensagem enviada por um humano atendente. Atualizado por trigger.';



COMMENT ON COLUMN "public"."conversations_crmecoup"."first_attendant_message_at" IS 'Timestamp da primeira mensagem pos-handover de um atendente humano. Usado para metricas time-to-pickup.';



COMMENT ON COLUMN "public"."conversations_crmecoup"."outside_hours_replied_at" IS 'Timestamp em que foi enviada mensagem de fora-do-horario para este contato.';



COMMENT ON COLUMN "public"."conversations_crmecoup"."temporarily_ai_due_to_no_attendant" IS 'True quando IA foi reativada por fallback=reactivate_ai (sem atendente disponivel).';



COMMENT ON COLUMN "public"."conversations_crmecoup"."last_inbound_message_at" IS 'Timestamp da ultima mensagem inbound. Usado para checar janela 24h da Meta WhatsApp Business Platform (fora da janela exige template aprovado).';



CREATE TABLE IF NOT EXISTS "public"."handover_logs_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "conversation_id" "uuid" NOT NULL,
    "action" "text" NOT NULL,
    "reason" "text",
    "triggered_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "handover_logs_crmecoup_action_check" CHECK (("action" = ANY (ARRAY['ai_to_human'::"text", 'human_to_ai'::"text"])))
);


ALTER TABLE "public"."handover_logs_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."handover_logs_crmecoup" IS 'Log de todas as mudanças entre AI e atendimento humano';



CREATE TABLE IF NOT EXISTS "public"."memberships_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "role" "text" DEFAULT 'agent'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "custom_role_id" "uuid",
    "expires_at" bigint,
    "is_attendant" boolean DEFAULT false NOT NULL,
    "max_concurrent_chats" integer DEFAULT 5 NOT NULL,
    "is_available" boolean DEFAULT true NOT NULL,
    "last_assigned_at" timestamp with time zone,
    "attendant_channels" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    CONSTRAINT "memberships_crmecoup_max_concurrent_chats_check" CHECK ((("max_concurrent_chats" >= 1) AND ("max_concurrent_chats" <= 50))),
    CONSTRAINT "memberships_crmecoup_role_check" CHECK (("role" = ANY (ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text", 'member'::"text", 'viewer'::"text", 'reseller_admin'::"text"])))
);


ALTER TABLE "public"."memberships_crmecoup" OWNER TO "postgres";


COMMENT ON COLUMN "public"."memberships_crmecoup"."expires_at" IS 'Unix epoch ms. Se nao-null, membership e temporario (ex: super_admin impersonando reseller). Cron cleanup-expired-memberships remove onde expires_at < NOW_ms.';



COMMENT ON COLUMN "public"."memberships_crmecoup"."is_attendant" IS 'Se true, usuario e elegivel para receber conversas via auto-assignment.';



COMMENT ON COLUMN "public"."memberships_crmecoup"."max_concurrent_chats" IS 'Limite de conversas abertas simultaneas. Default 5.';



COMMENT ON COLUMN "public"."memberships_crmecoup"."is_available" IS 'Status manual de disponibilidade. False = nao recebe novas atribuicoes automaticas.';



COMMENT ON COLUMN "public"."memberships_crmecoup"."last_assigned_at" IS 'Timestamp da ultima vez que recebeu uma conversa por auto-assignment. Usado para round-robin.';



COMMENT ON COLUMN "public"."memberships_crmecoup"."attendant_channels" IS 'Canais aos quais este atendente esta especializado. Valores validos: whatsapp, ig, whatsapp_cloud, webchat. Array vazio = aceita todos os canais.';



CREATE TABLE IF NOT EXISTS "public"."organizations_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "lead_creation_mode" "text" DEFAULT 'automatic'::"text",
    "timezone" "text" DEFAULT 'America/Sao_Paulo'::"text",
    "industry" "text",
    "openai_api_key" "text",
    "parent_org_id" "uuid",
    "org_type" "text" DEFAULT 'end_customer'::"text" NOT NULL,
    "plan_id" "uuid",
    "billing_status" "text" DEFAULT 'trial'::"text" NOT NULL,
    "asaas_customer_id" "text",
    "asaas_subscription_id" "text",
    "asaas_subaccount_id" "text",
    "asaas_subaccount_api_key_encrypted" "text",
    "asaas_wallet_id" "text",
    "branding_config_jsonb" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "asaas_subaccount_created_at" timestamp with time zone,
    "account_status_jsonb" "jsonb" DEFAULT '{}'::"jsonb",
    "cancel_at_period_end" boolean DEFAULT false NOT NULL,
    "email_invalid" boolean DEFAULT false NOT NULL,
    "javascript_node_enabled" boolean DEFAULT false NOT NULL,
    "auto_assign_enabled" boolean DEFAULT false NOT NULL,
    "auto_assign_strategy" "text" DEFAULT 'round_robin'::"text" NOT NULL,
    "auto_assign_fallback" "text" DEFAULT 'queue'::"text" NOT NULL,
    "assign_transition_message" "text" DEFAULT 'Vou chamar um colega aqui pra te ajudar melhor. {{atendente.first_name}} ja vai te atender.'::"text",
    "business_hours_config" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "stale_reassign_minutes" integer DEFAULT 15 NOT NULL,
    "feature_flags" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    CONSTRAINT "organizations_crmecoup_auto_assign_fallback_check" CHECK (("auto_assign_fallback" = ANY (ARRAY['queue'::"text", 'notify_admin'::"text", 'reactivate_ai'::"text"]))),
    CONSTRAINT "organizations_crmecoup_auto_assign_strategy_check" CHECK (("auto_assign_strategy" = ANY (ARRAY['round_robin'::"text", 'least_loaded'::"text", 'random'::"text"]))),
    CONSTRAINT "organizations_crmecoup_billing_status_check" CHECK (("billing_status" = ANY (ARRAY['trial'::"text", 'active'::"text", 'overdue'::"text", 'suspended'::"text", 'canceled'::"text"]))),
    CONSTRAINT "organizations_crmecoup_lead_creation_mode_check" CHECK (("lead_creation_mode" = ANY (ARRAY['automatic'::"text", 'manual'::"text"]))),
    CONSTRAINT "organizations_crmecoup_org_type_check" CHECK (("org_type" = ANY (ARRAY['platform'::"text", 'reseller'::"text", 'end_customer'::"text"]))),
    CONSTRAINT "organizations_crmecoup_stale_reassign_minutes_check" CHECK ((("stale_reassign_minutes" >= 1) AND ("stale_reassign_minutes" <= 240)))
);


ALTER TABLE "public"."organizations_crmecoup" OWNER TO "postgres";


COMMENT ON COLUMN "public"."organizations_crmecoup"."lead_creation_mode" IS 'Controla se leads são criados automaticamente (automatic) ou manualmente (manual) a partir de conversas.
Automatic: Deal é criado automaticamente quando conversa é iniciada (comportamento padrão).
Manual: Usuário deve criar lead manualmente através da interface do CustomerProfile.';



COMMENT ON COLUMN "public"."organizations_crmecoup"."timezone" IS 'Fuso horário da organização (ex: America/Sao_Paulo)';



COMMENT ON COLUMN "public"."organizations_crmecoup"."industry" IS 'Segmento de atuação da organização (technology, retail, services, etc)';



COMMENT ON COLUMN "public"."organizations_crmecoup"."openai_api_key" IS 'OpenAI API key for this organization. Used to fetch available models and make API calls.';



COMMENT ON COLUMN "public"."organizations_crmecoup"."parent_org_id" IS 'Fase 22: se org_type=end_customer e parent_org_id IS NOT NULL, parent tem que ser reseller. Enforced via trigger enforce_org_hierarchy_depth.';



COMMENT ON COLUMN "public"."organizations_crmecoup"."asaas_subaccount_api_key_encrypted" IS 'AES-256-GCM via _shared/crypto.ts (enc:v1: prefix). Usada pra cobrar clientes finais da subconta do reseller.';



COMMENT ON COLUMN "public"."organizations_crmecoup"."asaas_subaccount_created_at" IS 'Fase 23: timestamp de quando a subconta Asaas foi criada (POST /v3/accounts). Usado pra aplicar delay 15s grace pre-consulta KYC (Receita Federal validation).';



COMMENT ON COLUMN "public"."organizations_crmecoup"."account_status_jsonb" IS 'Status granular KYC da subconta Asaas. Chaves: documentation, commercialInfo, bankAccountInfo, general. Cada {status, updated_at, rejected_reason?}. Atualizado via webhooks ACCOUNT_STATUS_*.';



COMMENT ON COLUMN "public"."organizations_crmecoup"."cancel_at_period_end" IS 'Fase 23-06: quando true + ciclo vence sem PAYMENT_CONFIRMED/RECEIVED nos ultimos 32d, cron process_graceful_cancellations marca billing_status=canceled. Reseller pode zerar (via upgrade/downgrade em asaas-plan-change) antes do fim do ciclo pra reativar sem interacao com Asaas.';



COMMENT ON COLUMN "public"."organizations_crmecoup"."email_invalid" IS 'True quando Resend reporta bounce permanente (hard) ou complaint no email do owner/reseller_admin. Nao suspende auto — flag monitoring-only para manual review.';



COMMENT ON COLUMN "public"."organizations_crmecoup"."javascript_node_enabled" IS 'Permite uso do nó javascript em automations. Default false. Liberar manualmente após review de segurança da org. Sandbox via Function constructor com globais bloqueados.';



COMMENT ON COLUMN "public"."organizations_crmecoup"."auto_assign_enabled" IS 'Liga/desliga auto-assignment de conversas para atendentes.';



COMMENT ON COLUMN "public"."organizations_crmecoup"."auto_assign_strategy" IS 'Estrategia: round_robin (mais antigo), least_loaded (menos carga), random.';



COMMENT ON COLUMN "public"."organizations_crmecoup"."auto_assign_fallback" IS 'O que fazer quando nao ha atendente disponivel: queue (fila), notify_admin, reactivate_ai.';



COMMENT ON COLUMN "public"."organizations_crmecoup"."assign_transition_message" IS 'Mensagem enviada ao contato quando conversa e transferida para humano. Suporta {{atendente.first_name}}.';



COMMENT ON COLUMN "public"."organizations_crmecoup"."business_hours_config" IS 'Configuracao de horario comercial. Formato: {"timezone": "America/Sao_Paulo", "auto_assign_only_in_hours": true, "days": [{"day": "mon", "active": true, "ranges": [{"start": "09:00", "end": "18:00"}]}]}';



COMMENT ON COLUMN "public"."organizations_crmecoup"."stale_reassign_minutes" IS 'Minutos sem resposta do atendente para redistribuicao. Default 15 min.';



COMMENT ON COLUMN "public"."organizations_crmecoup"."feature_flags" IS 'Mapa de feature flags por org { "<key>": true|false }. Default {} = tudo OFF. Lido por org_feature_enabled() no backend e useFeatureFlag() no frontend. Toggled por owner/admin em Settings > Recursos.';



CREATE MATERIALIZED VIEW "public"."v_attendance_metrics" AS
 WITH "days" AS (
         SELECT ("generate_series"((((CURRENT_DATE - '30 days'::interval))::"date")::timestamp with time zone, (CURRENT_DATE)::timestamp with time zone, '1 day'::interval))::"date" AS "metric_date"
        ), "org_days" AS (
         SELECT "o"."id" AS "org_id",
            "d"."metric_date"
           FROM ("public"."organizations_crmecoup" "o"
             CROSS JOIN "days" "d")
        ), "conv_metrics" AS (
         SELECT "c"."org_id",
            "date"("c"."created_at") AS "metric_date",
            "count"(*) AS "total_conversations",
            "count"(*) FILTER (WHERE ("c"."handed_over_at" IS NOT NULL)) AS "conversations_with_handoff",
            "avg"(EXTRACT(epoch FROM ("c"."first_attendant_message_at" - "c"."handed_over_at"))) FILTER (WHERE (("c"."first_attendant_message_at" IS NOT NULL) AND ("c"."handed_over_at" IS NOT NULL))) AS "avg_time_to_pickup_seconds"
           FROM "public"."conversations_crmecoup" "c"
          WHERE ("c"."created_at" >= (CURRENT_DATE - '30 days'::interval))
          GROUP BY "c"."org_id", ("date"("c"."created_at"))
        ), "handover_reasons" AS (
         SELECT "c"."org_id",
            "date"("c"."handed_over_at") AS "metric_date",
            "jsonb_object_agg"("c"."reason_key", "c"."cnt") AS "top_handover_reasons"
           FROM ( SELECT DISTINCT "conversations_crmecoup"."org_id",
                    "conversations_crmecoup"."handed_over_at",
                    COALESCE("conversations_crmecoup"."handover_reason", '(sem motivo)'::"text") AS "reason_key",
                    "count"(*) OVER (PARTITION BY "conversations_crmecoup"."org_id", ("date"("conversations_crmecoup"."handed_over_at")), COALESCE("conversations_crmecoup"."handover_reason", '(sem motivo)'::"text")) AS "cnt"
                   FROM "public"."conversations_crmecoup"
                  WHERE ("conversations_crmecoup"."handed_over_at" >= (CURRENT_DATE - '30 days'::interval))) "c"
          GROUP BY "c"."org_id", ("date"("c"."handed_over_at"))
        ), "return_metrics" AS (
         SELECT "handover_logs_crmecoup"."org_id",
            "date"("handover_logs_crmecoup"."created_at") AS "metric_date",
            "count"(*) FILTER (WHERE ("handover_logs_crmecoup"."action" = 'human_to_ai'::"text")) AS "return_to_ai_count"
           FROM "public"."handover_logs_crmecoup"
          WHERE ("handover_logs_crmecoup"."created_at" >= (CURRENT_DATE - '30 days'::interval))
          GROUP BY "handover_logs_crmecoup"."org_id", ("date"("handover_logs_crmecoup"."created_at"))
        ), "attendant_metrics" AS (
         SELECT "memberships_crmecoup"."org_id",
            "count"(*) FILTER (WHERE (("memberships_crmecoup"."is_attendant" = true) AND ("memberships_crmecoup"."is_available" = true))) AS "attendants_active",
            "count"(*) FILTER (WHERE (("memberships_crmecoup"."is_attendant" = true) AND ("memberships_crmecoup"."is_available" = false))) AS "attendants_offline"
           FROM "public"."memberships_crmecoup"
          GROUP BY "memberships_crmecoup"."org_id"
        )
 SELECT "od"."org_id",
    "od"."metric_date",
    COALESCE("cm"."total_conversations", (0)::bigint) AS "total_conversations",
    COALESCE("cm"."conversations_with_handoff", (0)::bigint) AS "conversations_with_handoff",
        CASE
            WHEN (COALESCE("cm"."total_conversations", (0)::bigint) > 0) THEN "round"(((100.0 * (COALESCE("cm"."conversations_with_handoff", (0)::bigint))::numeric) / ("cm"."total_conversations")::numeric), 2)
            ELSE (0)::numeric
        END AS "handoff_rate",
    "cm"."avg_time_to_pickup_seconds",
    "hr"."top_handover_reasons",
    COALESCE("rm"."return_to_ai_count", (0)::bigint) AS "return_to_ai_count",
        CASE
            WHEN (COALESCE("cm"."conversations_with_handoff", (0)::bigint) > 0) THEN "round"(((100.0 * (COALESCE("rm"."return_to_ai_count", (0)::bigint))::numeric) / ("cm"."conversations_with_handoff")::numeric), 2)
            ELSE (0)::numeric
        END AS "return_to_ai_rate",
    COALESCE("am"."attendants_active", (0)::bigint) AS "attendants_active",
    COALESCE("am"."attendants_offline", (0)::bigint) AS "attendants_offline"
   FROM (((("org_days" "od"
     LEFT JOIN "conv_metrics" "cm" ON ((("cm"."org_id" = "od"."org_id") AND ("cm"."metric_date" = "od"."metric_date"))))
     LEFT JOIN "handover_reasons" "hr" ON ((("hr"."org_id" = "od"."org_id") AND ("hr"."metric_date" = "od"."metric_date"))))
     LEFT JOIN "return_metrics" "rm" ON ((("rm"."org_id" = "od"."org_id") AND ("rm"."metric_date" = "od"."metric_date"))))
     LEFT JOIN "attendant_metrics" "am" ON (("am"."org_id" = "od"."org_id")))
  WITH NO DATA;


ALTER MATERIALIZED VIEW "public"."v_attendance_metrics" OWNER TO "postgres";


COMMENT ON MATERIALIZED VIEW "public"."v_attendance_metrics" IS 'HOAA-30-09: 1 row por org por dia, ultimos 30 dias. Refresh hourly via pg_cron.';



CREATE OR REPLACE FUNCTION "public"."get_attendance_metrics"("p_org_id" "uuid", "p_days" integer DEFAULT 30) RETURNS SETOF "public"."v_attendance_metrics"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM memberships_crmecoup
    WHERE user_id = auth.uid() AND org_id = p_org_id AND role IN ('owner','admin')
  ) THEN
    RAISE EXCEPTION 'Permissao negada';
  END IF;
  RETURN QUERY
  SELECT * FROM v_attendance_metrics
   WHERE org_id = p_org_id
     AND metric_date >= CURRENT_DATE - (p_days * INTERVAL '1 day')
   ORDER BY metric_date DESC;
END;
$$;


ALTER FUNCTION "public"."get_attendance_metrics"("p_org_id" "uuid", "p_days" integer) OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."v_attendant_workload" WITH ("security_invoker"='true') AS
 SELECT "m"."id" AS "membership_id",
    "m"."org_id",
    "m"."user_id",
    "m"."is_available",
    "m"."max_concurrent_chats",
    "m"."last_assigned_at",
    "m"."attendant_channels",
    COALESCE("load"."cnt", (0)::bigint) AS "current_load",
    COALESCE("today"."cnt", (0)::bigint) AS "conversations_today",
    "today"."avg_response_time_seconds" AS "avg_response_time_today_seconds"
   FROM (("public"."memberships_crmecoup" "m"
     LEFT JOIN LATERAL ( SELECT "count"(*) AS "cnt"
           FROM "public"."conversations_crmecoup" "c"
          WHERE (("c"."org_id" = "m"."org_id") AND ("c"."assignee_id" = "m"."user_id") AND ("c"."status" = ANY (ARRAY['open'::"text", 'assigned'::"text", 'pending'::"text"])))) "load" ON (true))
     LEFT JOIN LATERAL ( SELECT "count"(*) AS "cnt",
            "avg"(EXTRACT(epoch FROM ("c"."first_attendant_message_at" - "c"."handed_over_at"))) FILTER (WHERE (("c"."first_attendant_message_at" IS NOT NULL) AND ("c"."handed_over_at" IS NOT NULL))) AS "avg_response_time_seconds"
           FROM "public"."conversations_crmecoup" "c"
          WHERE (("c"."org_id" = "m"."org_id") AND ("c"."assignee_id" = "m"."user_id") AND ("date"("c"."created_at") = CURRENT_DATE))) "today" ON (true))
  WHERE ("m"."is_attendant" = true);


ALTER VIEW "public"."v_attendant_workload" OWNER TO "postgres";


COMMENT ON VIEW "public"."v_attendant_workload" IS 'Carga por atendente. current_load = conversas com status IN (open,assigned,pending). Fase 66-01 bug 5.';



CREATE OR REPLACE FUNCTION "public"."get_attendant_workload"("p_org_id" "uuid") RETURNS SETOF "public"."v_attendant_workload"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM memberships_crmecoup
    WHERE user_id = auth.uid() AND org_id = p_org_id AND role IN ('owner','admin')
  ) THEN
    RAISE EXCEPTION 'Permissao negada';
  END IF;
  RETURN QUERY SELECT * FROM v_attendant_workload WHERE org_id = p_org_id;
END;
$$;


ALTER FUNCTION "public"."get_attendant_workload"("p_org_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_automation_daily_stats"("p_automation_id" "uuid", "p_days" integer DEFAULT 30) RETURNS TABLE("day" "date", "total" bigint, "completed" bigint, "failed" bigint)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_org_id uuid;
BEGIN
  -- org da automação (fonte confiável para o check de acesso)
  SELECT a.org_id INTO v_org_id
  FROM public.automations_crmecoup a
  WHERE a.id = p_automation_id;

  IF v_org_id IS NULL THEN
    RETURN; -- automação inexistente: nada a retornar
  END IF;

  -- auth.uid() IS NULL = service_role (sem JWT) → bypass de autorização.
  -- usuário autenticado → exige acesso à org da automação.
  IF auth.uid() IS NOT NULL AND NOT public.user_has_org_access_crmecoup(auth.uid(), v_org_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    date_trunc('day', e.started_at)::date AS day,
    count(*)::bigint AS total,
    count(*) FILTER (WHERE e.status = 'completed')::bigint AS completed,
    count(*) FILTER (WHERE e.status = 'failed')::bigint AS failed
  FROM public.automation_executions_crmecoup e
  WHERE e.automation_id = p_automation_id
    AND e.is_simulation = false
    AND e.started_at >= (now() - make_interval(days => GREATEST(p_days, 1)))
  GROUP BY 1
  ORDER BY 1;
END;
$$;


ALTER FUNCTION "public"."get_automation_daily_stats"("p_automation_id" "uuid", "p_days" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_automation_daily_stats"("p_automation_id" "uuid", "p_days" integer) IS 'Fase 74-03: execuções/sucessos/falhas por dia (exclui simulações). Guard por org.';



CREATE OR REPLACE FUNCTION "public"."get_automation_full_data"("p_automation_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_org_id uuid;
  v_result JSONB;
BEGIN
  -- Guard: bloqueia anon; cross-org/inexistente responde uniforme (NULL) sem vazar existencia.
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'forbidden: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT org_id INTO v_org_id FROM public.automations_crmecoup WHERE id = p_automation_id;
  IF v_org_id IS NULL OR NOT public.user_has_org_access_crmecoup(auth.uid(), v_org_id) THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'automation', row_to_json(a.*),
    'nodes', (
      SELECT jsonb_agg(row_to_json(n.*))
      FROM public.automation_nodes_crmecoup n
      WHERE n.automation_id = p_automation_id
    ),
    'edges', (
      SELECT jsonb_agg(row_to_json(e.*))
      FROM public.automation_edges_crmecoup e
      WHERE e.automation_id = p_automation_id
    )
  ) INTO v_result
  FROM public.automations_crmecoup a
  WHERE a.id = p_automation_id;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."get_automation_full_data"("p_automation_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_campaign_contacts"("campaign_id_param" "uuid") RETURNS TABLE("contact_id" "uuid", "contact_data" "jsonb")
    LANGUAGE "plpgsql"
    AS $_$
DECLARE
    filter_record RECORD;
    contact_record RECORD;
    filter_config JSONB;
    sql_query TEXT;
BEGIN
    -- Buscar todos os filtros da campanha
    FOR filter_record IN
        SELECT * FROM campaign_filters_crmecoup
        WHERE campaign_id = campaign_id_param
    LOOP
        filter_config := filter_record.filter_config;

        -- Processar filtro por deals/estagios
        IF filter_record.filter_type = 'deals' THEN
            sql_query := '
                SELECT DISTINCT c.id as contact_id,
                       jsonb_build_object(
                           ''name'', c.name,
                           ''phone'', c.phone,
                           ''email'', c.email,
                           ''attributes'', c.attributes_json
                       ) as contact_data
                FROM contacts_crmecoup c
                JOIN deals_crmecoup d ON d.contact_id = c.id
                WHERE c.org_id = (SELECT org_id FROM campaigns_crmecoup WHERE id = $1)
            ';

            -- PRIORIDADE: Filtrar por estagios selecionados (novo comportamento)
            IF filter_config ? 'stage_ids' AND jsonb_array_length(filter_config->'stage_ids') > 0 THEN
                sql_query := sql_query || ' AND d.stage_id = ANY(ARRAY[' || array_to_string(ARRAY(SELECT quote_literal(jsonb_array_elements_text(filter_config->'stage_ids'))), ',') || ']::uuid[])';

                -- Pipeline obrigatorio quando filtrando por estagios
                IF filter_config ? 'pipeline_id' THEN
                    sql_query := sql_query || ' AND d.pipeline_id = ' || quote_literal(filter_config->>'pipeline_id');
                END IF;

            -- FALLBACK: Filtrar por deal_ids especificos (compatibilidade com campanhas antigas)
            ELSIF filter_config ? 'deal_ids' AND jsonb_array_length(filter_config->'deal_ids') > 0 THEN
                sql_query := sql_query || ' AND d.id = ANY(ARRAY[' || array_to_string(ARRAY(SELECT quote_literal(jsonb_array_elements_text(filter_config->'deal_ids'))), ',') || ']::uuid[])';
            END IF;

            -- Adicionar filtro de data se especificado
            IF filter_config ? 'date_range' THEN
                IF filter_config->'date_range' ? 'start' THEN
                    sql_query := sql_query || ' AND d.created_at >= ' || quote_literal(filter_config->'date_range'->>'start') || '::date';
                END IF;
                IF filter_config->'date_range' ? 'end' THEN
                    sql_query := sql_query || ' AND d.created_at <= ' || quote_literal(filter_config->'date_range'->>'end') || '::date';
                END IF;
            END IF;

            -- Executar query e retornar resultados
            FOR contact_record IN EXECUTE sql_query USING campaign_id_param
            LOOP
                contact_id := contact_record.contact_id;
                contact_data := contact_record.contact_data;
                RETURN NEXT;
            END LOOP;

        -- Processar filtro por contatos especificos
        ELSIF filter_record.filter_type = 'contacts' THEN
            FOR contact_record IN
                SELECT c.id as contact_id,
                       jsonb_build_object(
                           'name', c.name,
                           'phone', c.phone,
                           'email', c.email,
                           'attributes', c.attributes_json
                       ) as contact_data
                FROM contacts_crmecoup c
                WHERE c.id = ANY(ARRAY(SELECT jsonb_array_elements_text(filter_config->'contact_ids'))::uuid[])
            LOOP
                contact_id := contact_record.contact_id;
                contact_data := contact_record.contact_data;
                RETURN NEXT;
            END LOOP;

        -- Processar filtro customizado (numeros de telefone ou contact_ids)
        ELSIF filter_record.filter_type = 'custom' THEN
            -- Verificar se usa custom_phones (novo formato)
            IF filter_config ? 'custom_phones' THEN
                -- Para numeros customizados, buscar contatos existentes pelo telefone
                -- Usando DISTINCT ON para garantir apenas 1 contato por telefone
                FOR contact_record IN
                    SELECT DISTINCT ON (c.phone) c.id as contact_id,
                           jsonb_build_object(
                               'name', c.name,
                               'phone', c.phone,
                               'email', c.email,
                               'attributes', c.attributes_json
                           ) as contact_data
                    FROM contacts_crmecoup c
                    WHERE c.phone = ANY(ARRAY(SELECT jsonb_array_elements_text(filter_config->'custom_phones')))
                      AND c.org_id = (SELECT org_id FROM campaigns_crmecoup WHERE id = campaign_id_param)
                    ORDER BY c.phone, c.created_at DESC
                LOOP
                    contact_id := contact_record.contact_id;
                    contact_data := contact_record.contact_data;
                    RETURN NEXT;
                END LOOP;
            -- Fallback para contact_ids (formato antigo - compatibilidade)
            ELSIF filter_config ? 'contact_ids' THEN
                FOR contact_record IN
                    SELECT c.id as contact_id,
                           jsonb_build_object(
                               'name', c.name,
                               'phone', c.phone,
                               'email', c.email,
                               'attributes', c.attributes_json
                           ) as contact_data
                    FROM contacts_crmecoup c
                    WHERE c.id = ANY(ARRAY(SELECT jsonb_array_elements_text(filter_config->'contact_ids'))::uuid[])
                LOOP
                    contact_id := contact_record.contact_id;
                    contact_data := contact_record.contact_data;
                    RETURN NEXT;
                END LOOP;
            END IF;

        -- Processar filtro por tags (implementado - antes era stub CONTINUE)
        -- filter_config: { "tag_ids": ["uuid",...], "match": "any"|"all" }
        ELSIF filter_record.filter_type = 'tags' THEN
            IF filter_config ? 'tag_ids' AND jsonb_array_length(filter_config->'tag_ids') > 0 THEN
                IF COALESCE(filter_config->>'match', 'any') = 'all' THEN
                    -- Contato precisa ter TODAS as tags especificadas
                    FOR contact_record IN
                        SELECT c.id AS contact_id,
                               jsonb_build_object(
                                   'name', c.name,
                                   'phone', c.phone,
                                   'email', c.email,
                                   'attributes', c.attributes_json
                               ) AS contact_data
                        FROM contacts_crmecoup c
                        WHERE c.org_id = (SELECT org_id FROM campaigns_crmecoup WHERE id = campaign_id_param)
                          AND (
                            SELECT COUNT(DISTINCT ct.tag_id)
                            FROM contact_tags_crmecoup ct
                            WHERE ct.contact_id = c.id
                              AND ct.tag_id = ANY(
                                ARRAY(SELECT jsonb_array_elements_text(filter_config->'tag_ids'))::uuid[]
                              )
                          ) = jsonb_array_length(filter_config->'tag_ids')
                    LOOP
                        contact_id := contact_record.contact_id;
                        contact_data := contact_record.contact_data;
                        RETURN NEXT;
                    END LOOP;
                ELSE
                    -- match=any: contato com pelo menos uma das tags
                    FOR contact_record IN
                        SELECT DISTINCT c.id AS contact_id,
                               jsonb_build_object(
                                   'name', c.name,
                                   'phone', c.phone,
                                   'email', c.email,
                                   'attributes', c.attributes_json
                               ) AS contact_data
                        FROM contacts_crmecoup c
                        JOIN contact_tags_crmecoup ct ON ct.contact_id = c.id
                        WHERE c.org_id = (SELECT org_id FROM campaigns_crmecoup WHERE id = campaign_id_param)
                          AND ct.tag_id = ANY(
                            ARRAY(SELECT jsonb_array_elements_text(filter_config->'tag_ids'))::uuid[]
                          )
                    LOOP
                        contact_id := contact_record.contact_id;
                        contact_data := contact_record.contact_data;
                        RETURN NEXT;
                    END LOOP;
                END IF;
            END IF;

        -- Processar filtro por campo customizado (implementado - antes era stub CONTINUE)
        -- filter_config: { "field": "company", "op": "eq"|"contains", "value": "X" }
        ELSIF filter_record.filter_type = 'custom_field' THEN
            IF filter_config ? 'field' AND filter_config ? 'value' THEN
                FOR contact_record IN
                    SELECT c.id AS contact_id,
                           jsonb_build_object(
                               'name', c.name,
                               'phone', c.phone,
                               'email', c.email,
                               'attributes', c.attributes_json
                           ) AS contact_data
                    FROM contacts_crmecoup c
                    WHERE c.org_id = (SELECT org_id FROM campaigns_crmecoup WHERE id = campaign_id_param)
                      AND CASE COALESCE(filter_config->>'op', 'eq')
                            WHEN 'contains' THEN
                              (c.attributes_json->>(filter_config->>'field')) ILIKE
                                '%' || (filter_config->>'value') || '%'
                            ELSE
                              (c.attributes_json->>(filter_config->>'field')) =
                                (filter_config->>'value')
                          END
                LOOP
                    contact_id := contact_record.contact_id;
                    contact_data := contact_record.contact_data;
                    RETURN NEXT;
                END LOOP;
            END IF;

        END IF;
    END LOOP;
END;
$_$;


ALTER FUNCTION "public"."get_campaign_contacts"("campaign_id_param" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_campaign_contacts"("campaign_id_param" "uuid") IS 'Retorna contatos baseado nos filtros configurados da campanha. Branches: deals (stage_ids|deal_ids+date_range), contacts (contact_ids), custom (custom_phones|contact_ids), tags (tag_ids+match:any|all), custom_field (field+op:eq|contains+value). Fase 73-002: tags e custom_field implementados (antes stub CONTINUE).';



CREATE OR REPLACE FUNCTION "public"."get_campaign_recipients"("p_campaign_id" "uuid", "p_limit" integer DEFAULT 50, "p_cursor_created_at" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_cursor_id" "uuid" DEFAULT NULL::"uuid", "p_status" "text" DEFAULT NULL::"text") RETURNS TABLE("message_id" "uuid", "contact_id" "uuid", "contact_name" "text", "contact_phone" "text", "status" "text", "error_text" "text", "provider_message_id" "text", "created_at" timestamp with time zone)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  -- Defesa em profundidade: authenticated so ve se tem acesso a org da campanha.
  -- service_role bypassa o check (jwt role = 'service_role').
  -- Detectar service_role pelo JWT claims (nao auth.uid() IS NULL, que e true para anon).
  SELECT m.id, m.contact_id, c.name, c.phone, m.status,
         (m.error_json->>'error') AS error_text,
         m.provider_message_id, m.created_at
  FROM messages_crmecoup m
  LEFT JOIN contacts_crmecoup c ON c.id = m.contact_id
  WHERE m.campaign_id = p_campaign_id
    AND (p_status IS NULL OR m.status = p_status)
    AND (
      p_cursor_created_at IS NULL
      OR (m.created_at, m.id) > (p_cursor_created_at, p_cursor_id)
    )
    -- Guard: service_role passa direto; authenticated precisa ter acesso a org da campanha
    AND (
      current_setting('request.jwt.claims', true)::json->>'role' = 'service_role'
      OR EXISTS (
        SELECT 1 FROM campaigns_crmecoup camp
        WHERE camp.id = p_campaign_id
          AND user_has_org_access_crmecoup(auth.uid(), camp.org_id)
      )
    )
  ORDER BY m.created_at ASC, m.id ASC
  LIMIT LEAST(GREATEST(p_limit, 1), 200);
$$;


ALTER FUNCTION "public"."get_campaign_recipients"("p_campaign_id" "uuid", "p_limit" integer, "p_cursor_created_at" timestamp with time zone, "p_cursor_id" "uuid", "p_status" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_contact_facets"("p_org_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
    RAISE EXCEPTION 'Access denied to organization %', p_org_id;
  END IF;

  RETURN (
    SELECT jsonb_build_object(
      'total', count(*),
      'with_email', count(*) FILTER (WHERE email IS NOT NULL AND email <> ''),
      'with_phone', count(*) FILTER (WHERE phone IS NOT NULL AND phone <> ''),
      'with_company', count(*) FILTER (
        WHERE attributes_json->>'company' IS NOT NULL AND attributes_json->>'company' <> ''
      ),
      'sources', COALESCE((
        SELECT jsonb_agg(DISTINCT attributes_json->>'source')
        FROM public.contacts_crmecoup
        WHERE org_id = p_org_id
          AND attributes_json->>'source' IS NOT NULL AND attributes_json->>'source' <> ''
      ), '[]'::jsonb)
    )
    FROM public.contacts_crmecoup
    WHERE org_id = p_org_id
  );
END;
$$;


ALTER FUNCTION "public"."get_contact_facets"("p_org_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_conversation_counts"() RETURNS TABLE("total" integer, "open" integer, "assigned" integer, "closed" integer, "snoozed" integer, "unread" integer, "unassigned" integer, "waiting" integer, "my_assigned" integer)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  WITH ctx AS (SELECT public.get_current_org_id() AS oid, auth.uid() AS uid)
  SELECT
    count(*)::int,
    count(*) FILTER (WHERE cv.status = 'open')::int,
    count(*) FILTER (WHERE cv.status = 'assigned')::int,
    count(*) FILTER (WHERE cv.status = 'closed')::int,
    count(*) FILTER (WHERE cv.status = 'snoozed')::int,
    count(*) FILTER (WHERE COALESCE(cv.unread_count, 0) > 0)::int,
    count(*) FILTER (WHERE cv.assignee_id IS NULL AND cv.status <> 'closed')::int,
    count(*) FILTER (WHERE cv.waiting_since IS NOT NULL)::int,
    count(*) FILTER (WHERE cv.assignee_id = (SELECT uid FROM ctx))::int
  FROM conversations_crmecoup cv, ctx
  WHERE cv.org_id = ctx.oid AND cv.deleted_at IS NULL;
$$;


ALTER FUNCTION "public"."get_conversation_counts"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_conversation_counts"() IS 'Fase 70-03: counts agregados da lista de conversas (total/open/assigned/closed/snoozed/unread/unassigned/waiting/my_assigned) sem carregar todas as linhas.';



CREATE OR REPLACE FUNCTION "public"."get_conversation_last_messages"("p_conversation_ids" "uuid"[]) RETURNS TABLE("id" "uuid", "body" "text", "direction" "text", "created_at" timestamp with time zone, "conversation_id" "uuid")
    LANGUAGE "sql" STABLE
    AS $$
  SELECT DISTINCT ON (m.conversation_id)
    m.id,
    m.body,
    m.direction,
    m.created_at,
    m.conversation_id
  FROM messages_crmecoup m
  WHERE m.conversation_id = ANY(p_conversation_ids)
    AND m.deleted_at IS NULL
  ORDER BY m.conversation_id, m.created_at DESC;
$$;


ALTER FUNCTION "public"."get_conversation_last_messages"("p_conversation_ids" "uuid"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_conversation_last_messages"("p_conversation_ids" "uuid"[]) IS 'Retorna a última mensagem (por created_at DESC) de cada conversa no array fornecido. SECURITY INVOKER: RLS do chamador é respeitado.';



CREATE OR REPLACE FUNCTION "public"."get_current_org_id"() RETURNS "uuid"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  org_id UUID;
BEGIN
  -- Buscar org_id do contexto do usuário
  SELECT current_org_id INTO org_id
  FROM user_context_crmecoup
  WHERE user_id = auth.uid();

  RETURN org_id;
EXCEPTION
  WHEN OTHERS THEN
    RETURN NULL;
END;
$$;


ALTER FUNCTION "public"."get_current_org_id"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_current_org_id"() IS 'Retorna a organização ativa do usuário a partir do banco de dados.';



CREATE OR REPLACE FUNCTION "public"."get_messages_ready_to_send"("p_limit" integer DEFAULT 100) RETURNS TABLE("id" "uuid", "org_id" "uuid", "contact_id" "uuid", "conversation_id" "uuid", "body" "text", "media_url" "text", "scheduled_for" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  -- UPDATE com RETURNING para lock atômico (evita race condition)
  RETURN QUERY
  UPDATE scheduled_messages_crmecoup
  SET
    status = 'processing',
    started_at = NOW()
  WHERE id IN (
    SELECT sm.id
    FROM scheduled_messages_crmecoup sm
    WHERE sm.status = 'pending'
      AND sm.scheduled_for <= NOW()
    ORDER BY sm.scheduled_for ASC
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED -- Evita lock contention
  )
  RETURNING
    scheduled_messages_crmecoup.id,
    scheduled_messages_crmecoup.org_id,
    scheduled_messages_crmecoup.contact_id,
    scheduled_messages_crmecoup.conversation_id,
    scheduled_messages_crmecoup.body,
    scheduled_messages_crmecoup.media_url,
    scheduled_messages_crmecoup.scheduled_for;
END;
$$;


ALTER FUNCTION "public"."get_messages_ready_to_send"("p_limit" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_messages_ready_to_send"("p_limit" integer) IS 'Busca e marca mensagens prontas para envio (atomic). Evita duplicação com SKIP LOCKED.';



CREATE TABLE IF NOT EXISTS "public"."ai_conversation_history_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "conversation_id" "uuid",
    "contact_id" "uuid",
    "org_id" "uuid" NOT NULL,
    "messages_json" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "token_count" integer DEFAULT 0,
    "cost_usd" numeric(10,6) DEFAULT 0.00,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "check_conversation_or_contact" CHECK ((("conversation_id" IS NOT NULL) OR ("contact_id" IS NOT NULL)))
);


ALTER TABLE "public"."ai_conversation_history_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."ai_conversation_history_crmecoup" IS 'Histórico de conversas AI para manter contexto entre interações';



COMMENT ON COLUMN "public"."ai_conversation_history_crmecoup"."messages_json" IS 'Array de mensagens no formato [{role, content}]';



CREATE TABLE IF NOT EXISTS "public"."campaigns_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "status" "text" DEFAULT 'draft'::"text",
    "channel_id" "uuid" NOT NULL,
    "message_template" "text" NOT NULL,
    "media_url" "text",
    "media_type" "text",
    "delay_min_seconds" integer DEFAULT 5,
    "delay_max_seconds" integer DEFAULT 15,
    "scheduled_at" timestamp with time zone,
    "started_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "total_contacts" integer DEFAULT 0,
    "sent_count" integer DEFAULT 0,
    "failed_count" integer DEFAULT 0,
    "delivered_count" integer DEFAULT 0,
    "read_count" integer DEFAULT 0,
    "replied_count" integer DEFAULT 0,
    "created_by" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "is_template" boolean DEFAULT false NOT NULL,
    "started_by_automation_id" "uuid",
    "cancelled_at" timestamp with time zone,
    "send_window_json" "jsonb",
    CONSTRAINT "campaigns_crmecoup_media_type_check" CHECK (("media_type" = ANY (ARRAY['image'::"text", 'video'::"text", 'document'::"text", 'audio'::"text"]))),
    CONSTRAINT "campaigns_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'scheduled'::"text", 'starting'::"text", 'running'::"text", 'paused'::"text", 'completed'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."campaigns_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."campaigns_crmecoup" IS 'Sistema de campanhas de marketing com envio em massa e delay configurável';



COMMENT ON COLUMN "public"."campaigns_crmecoup"."is_template" IS 'Quando true, esta campaign é apenas um molde a ser clonado pelo automation node start_campaign. Não é processada diretamente.';



COMMENT ON COLUMN "public"."campaigns_crmecoup"."started_by_automation_id" IS 'Quando esta campaign foi criada por clonagem via start_campaign, aponta pra automation que gerou.';



COMMENT ON COLUMN "public"."campaigns_crmecoup"."send_window_json" IS 'Janela de envio {"hour_start":"09:00","hour_end":"20:00","days_of_week":[1,2,3,4,5],"timezone":"America/Sao_Paulo"}. NULL=sem janela.';



CREATE TABLE IF NOT EXISTS "public"."contacts_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text",
    "phone" "text",
    "email" "text",
    "external_id" "text",
    "attributes_json" "jsonb" DEFAULT '{}'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "avatar_url" "text",
    "avatar_preview_url" "text",
    "avatar_cached_at" timestamp with time zone,
    "uaz_wa_chatid" "text",
    "uaz_data_cached_at" timestamp with time zone,
    "instagram_id" "text",
    "instagram_username" "text"
);


ALTER TABLE "public"."contacts_crmecoup" OWNER TO "postgres";


COMMENT ON COLUMN "public"."contacts_crmecoup"."avatar_url" IS 'URL da imagem de perfil em tamanho original (full)';



COMMENT ON COLUMN "public"."contacts_crmecoup"."avatar_preview_url" IS 'URL da imagem de perfil em tamanho preview (otimizada)';



COMMENT ON COLUMN "public"."contacts_crmecoup"."avatar_cached_at" IS 'Timestamp de quando a imagem foi cached pela última vez';



COMMENT ON COLUMN "public"."contacts_crmecoup"."uaz_wa_chatid" IS 'ID do chat no WhatsApp obtido da API UAZ';



COMMENT ON COLUMN "public"."contacts_crmecoup"."uaz_data_cached_at" IS 'Timestamp de quando os dados da UAZ foram cached pela última vez';



CREATE TABLE IF NOT EXISTS "public"."deals_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "pipeline_id" "uuid" NOT NULL,
    "stage_id" "uuid" NOT NULL,
    "contact_id" "uuid" NOT NULL,
    "conversation_id" "uuid",
    "title" "text" NOT NULL,
    "value" numeric,
    "intent" "text",
    "assignee_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "attributes_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "outcome" "text" DEFAULT 'open'::"text" NOT NULL,
    "loss_reason_id" "uuid",
    "closed_at" timestamp with time zone,
    "position" integer,
    "discount" numeric DEFAULT 0,
    "addition" numeric DEFAULT 0,
    "freight" numeric DEFAULT 0,
    CONSTRAINT "deals_crmecoup_outcome_check" CHECK (("outcome" = ANY (ARRAY['open'::"text", 'won'::"text", 'lost'::"text"])))
);

ALTER TABLE ONLY "public"."deals_crmecoup" REPLICA IDENTITY FULL;


ALTER TABLE "public"."deals_crmecoup" OWNER TO "postgres";


COMMENT ON COLUMN "public"."deals_crmecoup"."attributes_json" IS 'Custom fields livre (JSONB merge). Usado por automation node update_custom_field.';



COMMENT ON COLUMN "public"."deals_crmecoup"."outcome" IS 'Desfecho do deal: open (em aberto, default), won (ganho), lost (perdido). Fase 71.';



COMMENT ON COLUMN "public"."deals_crmecoup"."loss_reason_id" IS 'FK opcional para loss_reasons_crmecoup quando outcome=lost. Fase 71.';



COMMENT ON COLUMN "public"."deals_crmecoup"."closed_at" IS 'Data/hora em que o deal foi marcado como won ou lost. NULL = ainda em aberto. Fase 71.';



COMMENT ON COLUMN "public"."deals_crmecoup"."position" IS 'Ordem manual do card dentro da coluna (stage). NULL = usa created_at desc (legado). Fase 71.';



CREATE TABLE IF NOT EXISTS "public"."rate_limit_counters_crmecoup" (
    "org_id" "uuid" NOT NULL,
    "endpoint" "text" NOT NULL,
    "bucket_start" timestamp with time zone NOT NULL,
    "count" integer DEFAULT 0 NOT NULL
);


ALTER TABLE "public"."rate_limit_counters_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."rate_limit_counters_crmecoup" IS 'Rate limit counters — acesso somente via service_role (Edge Functions). RLS ON sem policies = deny all para authenticated.';



CREATE MATERIALIZED VIEW "public"."v_org_usage_crmecoup" AS
 SELECT "id" AS "org_id",
    "name" AS "org_name",
    "created_at" AS "org_created_at",
    COALESCE(( SELECT "count"(*) AS "count"
           FROM "public"."contacts_crmecoup"
          WHERE ("contacts_crmecoup"."org_id" = "o"."id")), (0)::bigint) AS "contacts_total",
    COALESCE(( SELECT "count"(*) AS "count"
           FROM "public"."deals_crmecoup"
          WHERE (("deals_crmecoup"."org_id" = "o"."id") AND ("deals_crmecoup"."stage_id" IS NOT NULL))), (0)::bigint) AS "deals_active",
    COALESCE(( SELECT "count"(*) AS "count"
           FROM "public"."messages_crmecoup"
          WHERE (("messages_crmecoup"."org_id" = "o"."id") AND ("messages_crmecoup"."direction" = 'out'::"text") AND ("messages_crmecoup"."created_at" >= ("now"() - '30 days'::interval)))), (0)::bigint) AS "msgs_out_30d",
    COALESCE(( SELECT "count"(*) AS "count"
           FROM "public"."messages_crmecoup"
          WHERE (("messages_crmecoup"."org_id" = "o"."id") AND ("messages_crmecoup"."direction" = 'in'::"text") AND ("messages_crmecoup"."created_at" >= ("now"() - '30 days'::interval)))), (0)::bigint) AS "msgs_in_30d",
    COALESCE(( SELECT "count"(*) AS "count"
           FROM "public"."ai_conversation_history_crmecoup"
          WHERE (("ai_conversation_history_crmecoup"."org_id" = "o"."id") AND ("ai_conversation_history_crmecoup"."created_at" >= ("now"() - '30 days'::interval)))), (0)::bigint) AS "msgs_ai_30d",
    COALESCE(( SELECT "sum"("rate_limit_counters_crmecoup"."count") AS "sum"
           FROM "public"."rate_limit_counters_crmecoup"
          WHERE (("rate_limit_counters_crmecoup"."org_id" = "o"."id") AND ("rate_limit_counters_crmecoup"."bucket_start" >= ("now"() - '24:00:00'::interval)))), (0)::bigint) AS "api_calls_24h",
    COALESCE(( SELECT "count"(*) AS "count"
           FROM "public"."campaigns_crmecoup"
          WHERE (("campaigns_crmecoup"."org_id" = "o"."id") AND ("campaigns_crmecoup"."created_at" >= ("now"() - '30 days'::interval)))), (0)::bigint) AS "campaigns_30d",
    (COALESCE(( SELECT "sum"((("so"."metadata" ->> 'size'::"text"))::bigint) AS "sum"
           FROM "storage"."objects" "so"
          WHERE (("so"."bucket_id" = 'media-files'::"text") AND ("so"."name" ~~ (('%/'::"text" || ("o"."id")::"text") || '/%'::"text")))), (0)::numeric))::bigint AS "storage_bytes",
    "now"() AS "refreshed_at"
   FROM "public"."organizations_crmecoup" "o"
  WHERE ("name" !~~ "like_escape"('\_Quarantine%'::"text", '\'::"text"))
  WITH NO DATA;


ALTER MATERIALIZED VIEW "public"."v_org_usage_crmecoup" OWNER TO "postgres";


COMMENT ON MATERIALIZED VIEW "public"."v_org_usage_crmecoup" IS 'Agregacoes de uso por org. Refresh 1h via pg_cron CONCURRENTLY. WL-21-08.';



CREATE OR REPLACE FUNCTION "public"."get_org_usage"("p_org_id" "uuid") RETURNS SETOF "public"."v_org_usage_crmecoup"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF NOT (
    EXISTS (
      SELECT 1 FROM public.super_admins_crmecoup
      WHERE user_id = auth.uid() AND is_active = true
    )
    OR public.user_is_reseller_parent_of(p_org_id)
  ) THEN
    RAISE EXCEPTION 'Forbidden: super admin or parent reseller only' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT * FROM public.v_org_usage_crmecoup WHERE org_id = p_org_id;
END;
$$;


ALTER FUNCTION "public"."get_org_usage"("p_org_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_org_usage"("p_org_id" "uuid") IS 'Uso agregado de uma org. Gate: super_admin ativo OU reseller pai (user_is_reseller_parent_of). Fase 66-01 bug 11.';



CREATE OR REPLACE FUNCTION "public"."get_organization_stats"("p_org_id" "uuid") RETURNS json
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  result json;
  v_uid uuid;
BEGIN
  -- Get the calling user
  v_uid := auth.uid();
  
  -- Check access: user must be member of org or super admin
  IF NOT user_has_org_access_crmecoup(v_uid, p_org_id) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;

  SELECT json_build_object(
    'total_users', (SELECT count(*) FROM memberships_crmecoup WHERE org_id = p_org_id),
    'total_deals', (SELECT count(*) FROM deals_crmecoup WHERE org_id = p_org_id),
    'total_contacts', (SELECT count(*) FROM contacts_crmecoup WHERE org_id = p_org_id),
    'total_conversations', (SELECT count(*) FROM conversations_crmecoup WHERE org_id = p_org_id),
    'total_pipelines', (SELECT count(*) FROM pipelines_crmecoup WHERE org_id = p_org_id),
    'total_channels', (SELECT count(*) FROM channels_crmecoup WHERE org_id = p_org_id),
    'total_pipeline_value', COALESCE((SELECT sum(value) FROM deals_crmecoup WHERE org_id = p_org_id), 0),
    'deals_last_30_days', (SELECT count(*) FROM deals_crmecoup WHERE org_id = p_org_id AND created_at > now() - interval '30 days'),
    'conversations_last_30_days', (SELECT count(*) FROM conversations_crmecoup WHERE org_id = p_org_id AND created_at > now() - interval '30 days')
  ) INTO result;

  RETURN result;
END;
$$;


ALTER FUNCTION "public"."get_organization_stats"("p_org_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_overdue_tasks"("p_org_id" "uuid") RETURNS TABLE("id" "uuid", "title" "text", "due_date" timestamp with time zone, "assigned_to" "uuid", "contact_id" "uuid", "days_overdue" integer)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'auth', 'pg_temp'
    AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
    RAISE EXCEPTION 'forbidden: no access to org' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT
    t.id,
    t.title,
    t.due_date,
    t.assigned_to,
    t.contact_id,
    EXTRACT(DAY FROM NOW() - t.due_date)::INTEGER as days_overdue
  FROM tasks_crmecoup t
  WHERE t.org_id = p_org_id
    AND t.status NOT IN ('completed', 'cancelled')
    AND t.due_date < NOW()
  ORDER BY t.due_date ASC;
END;
$$;


ALTER FUNCTION "public"."get_overdue_tasks"("p_org_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_overdue_tasks"("p_org_id" "uuid") IS 'Retorna todas as tasks vencidas de uma organização';



CREATE OR REPLACE FUNCTION "public"."get_pending_handover_conversations"("p_org_id" "uuid") RETURNS TABLE("conversation_id" "uuid", "contact_id" "uuid", "contact_name" "text", "contact_phone" "text", "handover_reason" "text", "handed_over_at" timestamp with time zone, "minutes_waiting" integer, "last_message_body" "text", "last_message_at" timestamp with time zone)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'auth', 'pg_temp'
    AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
    RAISE EXCEPTION 'forbidden: no access to org' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT
    c.id,
    c.contact_id,
    ct.name,
    ct.phone,
    c.handover_reason,
    c.handed_over_at,
    EXTRACT(EPOCH FROM (NOW() - c.handed_over_at))::INTEGER / 60 as minutes_waiting,
    m.body,
    m.sent_at
  FROM conversations_crmecoup c
  INNER JOIN contacts_crmecoup ct ON c.contact_id = ct.id
  LEFT JOIN LATERAL (
    SELECT body, created_at AS sent_at
    FROM messages_crmecoup
    WHERE messages_crmecoup.conversation_id = c.id
    ORDER BY created_at DESC
    LIMIT 1
  ) m ON true
  WHERE c.org_id = p_org_id
    AND c.is_ai_enabled = false
    AND c.handed_over_at IS NOT NULL
  ORDER BY c.handed_over_at ASC;
END;
$$;


ALTER FUNCTION "public"."get_pending_handover_conversations"("p_org_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_pending_handover_conversations"("p_org_id" "uuid") IS 'Lista conversas aguardando atendimento humano';



CREATE OR REPLACE FUNCTION "public"."get_recent_executions"("p_org_id" "uuid", "p_limit" integer DEFAULT 10) RETURNS TABLE("execution_id" "uuid", "automation_id" "uuid", "automation_name" "text", "trigger_type" "text", "status" "text", "trigger_data" "jsonb", "error_message" "text", "started_at" timestamp with time zone, "completed_at" timestamp with time zone, "duration_seconds" numeric)
    LANGUAGE "sql"
    AS $$
  SELECT
    e.id AS execution_id,
    a.id AS automation_id,
    a.name AS automation_name,
    a.trigger_type,
    e.status::TEXT,
    e.trigger_data,
    e.error_message,
    e.started_at,
    e.completed_at,
    EXTRACT(EPOCH FROM (COALESCE(e.completed_at, NOW()) - e.started_at)) AS duration_seconds
  FROM automation_executions_crmecoup e
  JOIN automations_crmecoup a ON a.id = e.automation_id
  WHERE e.org_id = p_org_id
  ORDER BY e.started_at DESC
  LIMIT p_limit;
$$;


ALTER FUNCTION "public"."get_recent_executions"("p_org_id" "uuid", "p_limit" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_recent_executions"("p_org_id" "uuid", "p_limit" integer) IS 'Retorna execuções recentes de automações para debug';



CREATE OR REPLACE FUNCTION "public"."get_sla_metrics"("p_org_id" "uuid", "p_since" timestamp with time zone, "p_until" timestamp with time zone, "p_assignee_id" "uuid" DEFAULT NULL::"uuid", "p_channel_id" "uuid" DEFAULT NULL::"uuid") RETURNS TABLE("total_conversations" bigint, "avg_first_response_minutes" numeric, "median_first_response_minutes" numeric, "p90_first_response_minutes" numeric, "avg_resolution_minutes" numeric, "sla_first_response_met_pct" numeric, "sla_resolution_met_pct" numeric, "conversations_waiting_now" bigint, "conversations_breached_now" bigint)
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  WITH cfg AS (
    SELECT COALESCE(MAX(first_response_breach_minutes), 60) AS fr_breach,
           COALESCE(MAX(resolution_breach_minutes), 480) AS res_breach
    FROM conversation_sla_config_crmecoup WHERE org_id = p_org_id
  ), conv AS (
    SELECT c.created_at, c.first_reply_at, c.resolved_at, c.waiting_since,
      EXTRACT(EPOCH FROM (c.first_reply_at - c.created_at))/60.0 AS fr_min,
      EXTRACT(EPOCH FROM (c.resolved_at - c.created_at))/60.0 AS res_min
    FROM conversations_crmecoup c
    WHERE c.org_id = p_org_id
      AND c.created_at >= p_since AND c.created_at <= p_until
      AND (p_assignee_id IS NULL OR c.assignee_id = p_assignee_id)
      AND (p_channel_id IS NULL OR c.channel_id = p_channel_id)
  )
  SELECT
    COUNT(*),
    AVG(fr_min) FILTER (WHERE fr_min >= 0),
    PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY fr_min) FILTER (WHERE fr_min >= 0),
    PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY fr_min) FILTER (WHERE fr_min >= 0),
    AVG(res_min) FILTER (WHERE res_min >= 0),
    (COUNT(*) FILTER (WHERE fr_min >= 0 AND fr_min <= cfg.fr_breach))::numeric * 100
      / NULLIF(COUNT(*) FILTER (WHERE fr_min >= 0), 0),
    (COUNT(*) FILTER (WHERE res_min >= 0 AND res_min <= cfg.res_breach))::numeric * 100
      / NULLIF(COUNT(*) FILTER (WHERE res_min >= 0), 0),
    COUNT(*) FILTER (WHERE waiting_since IS NOT NULL),
    COUNT(*) FILTER (WHERE waiting_since IS NOT NULL
      AND EXTRACT(EPOCH FROM (NOW() - waiting_since))/60.0 >= cfg.fr_breach)
  FROM conv, cfg
  GROUP BY cfg.fr_breach, cfg.res_breach;
$$;


ALTER FUNCTION "public"."get_sla_metrics"("p_org_id" "uuid", "p_since" timestamp with time zone, "p_until" timestamp with time zone, "p_assignee_id" "uuid", "p_channel_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_sla_metrics"("p_org_id" "uuid", "p_since" timestamp with time zone, "p_until" timestamp with time zone, "p_assignee_id" "uuid", "p_channel_id" "uuid") IS 'Agregados de SLA por org/periodo. SECURITY INVOKER: RLS de conversations_crmecoup se aplica (cross-org retorna 0 linhas). Fase 66-01 bugs 1/7.';



CREATE OR REPLACE FUNCTION "public"."get_unread_counts"("p_conversation_ids" "uuid"[]) RETURNS TABLE("conversation_id" "uuid", "unread_count" integer)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  WITH ctx AS (SELECT public.get_current_org_id() AS oid, auth.uid() AS uid)
  SELECT m.conversation_id, count(*)::int
  FROM messages_crmecoup m
  CROSS JOIN ctx
  LEFT JOIN conversation_reads_crmecoup r
    ON r.conversation_id = m.conversation_id AND r.user_id = ctx.uid
  WHERE m.conversation_id = ANY(p_conversation_ids)
    AND m.org_id = ctx.oid
    AND m.direction = 'in'
    AND m.private IS NOT TRUE
    AND (r.last_read_at IS NULL OR m.created_at > r.last_read_at)
  GROUP BY m.conversation_id;
$$;


ALTER FUNCTION "public"."get_unread_counts"("p_conversation_ids" "uuid"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_user_display_name_crmecoup"("user_uuid" "uuid") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'auth', 'pg_temp'
    AS $$
DECLARE
    member_record RECORD;
    display_name TEXT;
BEGIN
    -- Buscar membership do usuário
    SELECT 
        m.role,
        m.custom_role_id,
        cr.display_name as custom_role_display
    INTO member_record
    FROM memberships_crmecoup m
    LEFT JOIN user_roles_crmecoup cr ON m.custom_role_id = cr.id
    WHERE m.user_id = user_uuid
    AND m.org_id = (
        SELECT org_id 
        FROM memberships_crmecoup 
        WHERE user_id = auth.uid()
        LIMIT 1
    );

    -- Se não encontrar o membro, retornar ID curto
    IF NOT FOUND THEN
        RETURN 'Usuário ' || SUBSTRING(user_uuid::TEXT, 1, 8);
    END IF;

    -- Se for o usuário atual
    IF user_uuid = auth.uid() THEN
        RETURN 'Você';
    END IF;

    -- Se tem custom role
    IF member_record.custom_role_display IS NOT NULL THEN
        RETURN member_record.custom_role_display || ' ' || SUBSTRING(user_uuid::TEXT, 1, 8);
    END IF;

    -- Baseado no role padrão
    CASE member_record.role
        WHEN 'owner' THEN display_name := 'Proprietário ' || SUBSTRING(user_uuid::TEXT, 1, 8);
        WHEN 'admin' THEN display_name := 'Administrador ' || SUBSTRING(user_uuid::TEXT, 1, 8);
        WHEN 'agent' THEN display_name := 'Agente ' || SUBSTRING(user_uuid::TEXT, 1, 8);
        WHEN 'viewer' THEN display_name := 'Visualizador ' || SUBSTRING(user_uuid::TEXT, 1, 8);
        ELSE display_name := 'Funcionário ' || SUBSTRING(user_uuid::TEXT, 1, 8);
    END CASE;

    RETURN display_name;
END;
$$;


ALTER FUNCTION "public"."get_user_display_name_crmecoup"("user_uuid" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_user_permissions_crmecoup"("user_id" "uuid", "org_id" "uuid") RETURNS TABLE("permission_name" "text", "category" "text", "granted_via" "text")
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT q.permission_name, q.category, q.granted_via
  FROM (
    SELECT p.name, p.category, 'super_admin'
    FROM public.permissions_crmecoup p
    WHERE public.is_super_admin_crmecoup(get_user_permissions_crmecoup.user_id)

    UNION

    SELECT p.name, p.category, 'owner'
    FROM public.permissions_crmecoup p
    WHERE EXISTS (
        SELECT 1 FROM public.memberships_crmecoup
        WHERE memberships_crmecoup.user_id = get_user_permissions_crmecoup.user_id
        AND memberships_crmecoup.org_id = get_user_permissions_crmecoup.org_id
        AND role = 'owner'
    )

    UNION

    -- F2: custom role precisa ser system OU da mesma org da membership
    SELECT p.name, p.category, 'custom_role'
    FROM public.memberships_crmecoup m
    JOIN public.user_roles_crmecoup ur
      ON ur.id = m.custom_role_id
     AND (ur.is_system = true OR ur.org_id = m.org_id)
    JOIN public.role_permissions_crmecoup rp ON rp.role_id = m.custom_role_id
    JOIN public.permissions_crmecoup p ON rp.permission_id = p.id
    WHERE m.user_id = get_user_permissions_crmecoup.user_id
    AND m.org_id = get_user_permissions_crmecoup.org_id
    AND m.custom_role_id IS NOT NULL

    UNION

    -- F3a: legacy so por system role
    SELECT p.name, p.category, 'legacy_role'
    FROM public.memberships_crmecoup m
    JOIN public.user_roles_crmecoup r
      ON r.is_system = true
     AND r.name = CASE
            WHEN m.role = 'admin' THEN 'administrator'
            WHEN m.role = 'agent' THEN 'agent_full'
            ELSE m.role
        END
    JOIN public.role_permissions_crmecoup rp ON r.id = rp.role_id
    JOIN public.permissions_crmecoup p ON rp.permission_id = p.id
    WHERE m.user_id = get_user_permissions_crmecoup.user_id
    AND m.org_id = get_user_permissions_crmecoup.org_id
    AND m.custom_role_id IS NULL

    UNION

    SELECT p.name, p.category, 'individual'
    FROM public.user_permissions_crmecoup up
    JOIN public.permissions_crmecoup p ON up.permission_id = p.id
    WHERE up.user_id = get_user_permissions_crmecoup.user_id
    AND up.org_id = get_user_permissions_crmecoup.org_id
    AND up.granted = true
  ) q(permission_name, category, granted_via)
  WHERE auth.uid() IS NOT NULL
    AND (
      get_user_permissions_crmecoup.user_id = auth.uid()
      OR public.user_has_org_access_crmecoup(auth.uid(), get_user_permissions_crmecoup.org_id)
    );
$$;


ALTER FUNCTION "public"."get_user_permissions_crmecoup"("user_id" "uuid", "org_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."get_user_permissions_crmecoup"("user_id" "uuid", "org_id" "uuid") IS 'Retorna todas as permissões de um usuário em uma organização';



CREATE OR REPLACE FUNCTION "public"."handle_new_organization_crm"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
    -- Setup initial CRM data for the new organization
    PERFORM setup_initial_crm_data(NEW.id);
    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."handle_new_organization_crm"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."handle_new_user_ecoup"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  INSERT INTO public.profiles_ecoup (user_id, nome, email, nome_usuario)
  VALUES (
    NEW.id, 
    COALESCE(NEW.raw_user_meta_data ->> 'nome', NEW.email),
    NEW.email,
    COALESCE(NEW.raw_user_meta_data ->> 'nome_usuario', SPLIT_PART(NEW.email, '@', 1))
  );
  
  -- Se for o primeiro usuário, torna admin
  IF (SELECT COUNT(*) FROM public.user_roles_ecoup) = 0 THEN
    INSERT INTO public.user_roles_ecoup (user_id, role)
    VALUES (NEW.id, 'admin');
  ELSE
    -- Caso contrário, torna funcionário
    INSERT INTO public.user_roles_ecoup (user_id, role)
    VALUES (NEW.id, 'funcionario');
  END IF;
  
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."handle_new_user_ecoup"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."has_role_ecoup"("_user_id" "uuid", "_role" "public"."app_role_ecoup") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles_ecoup
    WHERE user_id = _user_id
      AND role = _role
  )
$$;


ALTER FUNCTION "public"."has_role_ecoup"("_user_id" "uuid", "_role" "public"."app_role_ecoup") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."import_contacts_batch"("rows" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql"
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


ALTER FUNCTION "public"."import_contacts_batch"("rows" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."import_contacts_batch"("rows" "jsonb") IS 'Importa batch de contatos com dedup por (org_id, phone). Contorna limitação do PostgREST que não infere índices UNIQUE PARCIAIS (42P10). Retorna {inserted, updated, skipped, errors, error_messages}. SECURITY INVOKER: RLS da tabela contacts_crmecoup é aplicada normalmente.';



CREATE OR REPLACE FUNCTION "public"."import_contacts_batch_v2"("rows" "jsonb", "p_strategy" "text" DEFAULT 'update'::"text", "p_dedup_key" "text" DEFAULT 'phone'::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql"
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


ALTER FUNCTION "public"."import_contacts_batch_v2"("rows" "jsonb", "p_strategy" "text", "p_dedup_key" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."increment_automation_stats"("p_automation_id" "uuid", "p_success" boolean) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  UPDATE automations_crmecoup
  SET
    execution_count = execution_count + 1,
    success_count = CASE WHEN p_success THEN success_count + 1 ELSE success_count END,
    failure_count = CASE WHEN NOT p_success THEN failure_count + 1 ELSE failure_count END,
    last_run_at = NOW()
  WHERE id = p_automation_id;
END;
$$;


ALTER FUNCTION "public"."increment_automation_stats"("p_automation_id" "uuid", "p_success" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."increment_custom_tool_execution"("p_org_id" "uuid", "p_tool_name" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  UPDATE custom_ai_tools_crmecoup
  SET
    execution_count = execution_count + 1,
    last_executed_at = now()
  WHERE org_id = p_org_id AND name = p_tool_name;
END;
$$;


ALTER FUNCTION "public"."increment_custom_tool_execution"("p_org_id" "uuid", "p_tool_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."increment_template_usage"("p_template_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  UPDATE message_templates_crmecoup
  SET
    usage_count = usage_count + 1,
    last_used_at = NOW()
  WHERE id = p_template_id;
END;
$$;


ALTER FUNCTION "public"."increment_template_usage"("p_template_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."increment_template_usage"("p_template_id" "uuid") IS 'Incrementa contador de uso de um template';



CREATE OR REPLACE FUNCTION "public"."increment_tool_execution"("p_org_id" "uuid", "p_tool_name" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_caller uuid := auth.uid();
BEGIN
  -- Authenticated caller path: must have access to target org or be super_admin
  IF v_caller IS NOT NULL THEN
    IF NOT (
      public.user_has_org_access_crmecoup(v_caller, p_org_id)
      OR public.is_super_admin_crmecoup(v_caller)
    ) THEN
      RAISE EXCEPTION 'access denied: user % has no access to org %', v_caller, p_org_id
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  -- v_caller IS NULL → service_role / internal call (ai-function-executor).
  -- Allowed: caller is server-side code, not a user. RLS bypass justified
  -- because no end-user identity is asserted.

  UPDATE public.ai_tools_crmecoup
  SET execution_count = COALESCE(execution_count, 0) + 1,
      last_executed_at = now()
  WHERE org_id = p_org_id
    AND name = p_tool_name;
END;
$$;


ALTER FUNCTION "public"."increment_tool_execution"("p_org_id" "uuid", "p_tool_name" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."increment_tool_execution"("p_org_id" "uuid", "p_tool_name" "text") IS 'Increment execution_count + update last_executed_at for an AI tool. When called by an authenticated user (auth.uid() IS NOT NULL), validates the user has access to the target org via user_has_org_access_crmecoup or is a super_admin. Service-role internal callers (auth.uid() IS NULL) are allowed without org check. Fix: Fase 34-01 (GitHub #1).';



CREATE OR REPLACE FUNCTION "public"."invoke_wacl_refresh_tokens"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'net', 'vault', 'pg_temp'
    AS $$
DECLARE
  v_url TEXT;
  v_secret TEXT;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'project_url' LIMIT 1;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  IF v_url IS NULL OR v_secret IS NULL THEN
    RAISE WARNING '[wacl-refresh-tokens] missing project_url or cron_secret in vault';
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := v_url || '/functions/v1/whatsapp-cloud-refresh-tokens',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{}'::jsonb
  );
END;
$$;


ALTER FUNCTION "public"."invoke_wacl_refresh_tokens"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."invoke_wacl_refresh_tokens"() IS 'Cron diario 3am UTC. Chama whatsapp-cloud-refresh-tokens para renovar User Access Tokens proximos da expiracao (< 7 dias restantes).';



CREATE OR REPLACE FUNCTION "public"."invoke_wacl_retry_failed_events"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'net', 'vault', 'pg_temp'
    AS $$
DECLARE
  v_url TEXT;
  v_secret TEXT;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'project_url' LIMIT 1;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  IF v_url IS NULL OR v_secret IS NULL THEN
    RAISE WARNING '[wacl-retry-failed-events] missing project_url or cron_secret in vault';
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := v_url || '/functions/v1/retry-failed-webhook-events',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{}'::jsonb
  );
END;
$$;


ALTER FUNCTION "public"."invoke_wacl_retry_failed_events"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."invoke_wacl_retry_failed_events"() IS 'Cron a cada 5 min. Chama retry-failed-webhook-events para reprocessar eventos whatsapp_cloud com erro (max 5 tentativas, depois abandoned).';



CREATE OR REPLACE FUNCTION "public"."invoke_wacl_templates_sync_cron"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'net', 'vault', 'pg_temp'
    AS $$
DECLARE
  v_supabase_url TEXT;
  v_cron_secret TEXT;
BEGIN
  SELECT decrypted_secret INTO v_supabase_url FROM vault.decrypted_secrets WHERE name = 'project_url' LIMIT 1;
  SELECT decrypted_secret INTO v_cron_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  IF v_supabase_url IS NULL OR v_cron_secret IS NULL THEN
    RAISE WARNING '[wacl-templates-sync-cron] missing project_url or cron_secret in vault';
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := v_supabase_url || '/functions/v1/whatsapp-cloud-templates-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_cron_secret),
    body := '{}'::jsonb
  );
END;
$$;


ALTER FUNCTION "public"."invoke_wacl_templates_sync_cron"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_phone_suppressed"("p_org_id" "uuid", "p_phone" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM suppression_list_crmecoup
    WHERE org_id = p_org_id AND phone IS NOT NULL AND phone = p_phone
  );
$$;


ALTER FUNCTION "public"."is_phone_suppressed"("p_org_id" "uuid", "p_phone" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_super_admin_crmecoup"("user_id_param" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
    -- SECURITY DEFINER faz esta função executar com privilégios do owner
    -- Isso ignora RLS e evita recursão infinita
    RETURN EXISTS (
        SELECT 1 FROM super_admins_crmecoup
        WHERE user_id = user_id_param AND is_active = true
    );
END;
$$;


ALTER FUNCTION "public"."is_super_admin_crmecoup"("user_id_param" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."is_super_admin_crmecoup"("user_id_param" "uuid") IS 'Verifica se usuário é super admin. Usa SECURITY DEFINER para evitar recursão infinita de RLS';



CREATE OR REPLACE FUNCTION "public"."is_within_business_hours"("p_org_id" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_config JSONB;
  v_tz TEXT;
  v_now TIMESTAMPTZ;
  v_day_idx INT;
  v_weekday_key TEXT;
  v_day_config JSONB;
  v_range JSONB;
  v_local_time TIME;
  v_start TIME;
  v_end TIME;
BEGIN
  SELECT business_hours_config INTO v_config
    FROM organizations_crmecoup WHERE id = p_org_id;

  -- Sem config = sempre dentro do horario (feature desativada)
  IF v_config IS NULL OR v_config = '{}'::jsonb OR v_config->'days' IS NULL THEN
    RETURN true;
  END IF;

  v_tz := COALESCE(v_config->>'timezone', 'America/Sao_Paulo');
  v_now := NOW();
  v_local_time := (v_now AT TIME ZONE v_tz)::time;

  -- Postgres EXTRACT(DOW): 0=Sun..6=Sat
  v_day_idx := EXTRACT(DOW FROM (v_now AT TIME ZONE v_tz))::int;
  v_weekday_key := CASE v_day_idx
    WHEN 0 THEN 'sun' WHEN 1 THEN 'mon' WHEN 2 THEN 'tue'
    WHEN 3 THEN 'wed' WHEN 4 THEN 'thu' WHEN 5 THEN 'fri' WHEN 6 THEN 'sat'
  END;

  -- Procura configuracao do dia atual no array de dias
  SELECT d INTO v_day_config
    FROM jsonb_array_elements(v_config->'days') d
   WHERE d->>'day' = v_weekday_key
   LIMIT 1;

  IF v_day_config IS NULL OR (v_day_config->>'active')::boolean IS NOT TRUE THEN
    RETURN false;
  END IF;

  -- Verifica se horario local esta em algum range configurado
  FOR v_range IN SELECT jsonb_array_elements(v_day_config->'ranges') LOOP
    v_start := (v_range->>'start')::time;
    v_end := (v_range->>'end')::time;
    IF v_local_time >= v_start AND v_local_time < v_end THEN
      RETURN true;
    END IF;
  END LOOP;

  RETURN false;
END;
$$;


ALTER FUNCTION "public"."is_within_business_hours"("p_org_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."is_within_business_hours"("p_org_id" "uuid") IS 'Retorna true se NOW() (no timezone configurado da org em business_hours_config.timezone) esta dentro de algum range do dia atual. Retorna true quando business_hours_config esta vazio (feature desativada). STABLE = pode ser cacheada dentro da transacao.';



CREATE OR REPLACE FUNCTION "public"."list_agents"("p_org_id" "uuid") RETURNS TABLE("agent_name" "text", "agent_type" "text", "enabled_tools" "text"[], "inherits_from" "text"[], "total_tools" integer)
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  RETURN QUERY
  SELECT
    a.agent_name,
    a.agent_type,
    a.enabled_tools,
    COALESCE(
      ARRAY_AGG(i.secondary_agent_name ORDER BY i.inheritance_order)
      FILTER (WHERE i.secondary_agent_name IS NOT NULL),
      '{}'::TEXT[]
    ) as inherits_from,
    (
      SELECT COUNT(DISTINCT rt.tool_name)::INTEGER
      FROM resolve_agent_tools(p_org_id, a.agent_name, a.enabled_tools) rt
    ) as total_tools
  FROM ai_agents_crmecoup a
  LEFT JOIN ai_agent_inheritance_crmecoup i
    ON i.org_id = a.org_id AND i.primary_agent_name = a.agent_name
  WHERE a.org_id = p_org_id
  GROUP BY a.agent_name, a.agent_type, a.enabled_tools, a.created_at
  ORDER BY a.created_at DESC;
END;
$$;


ALTER FUNCTION "public"."list_agents"("p_org_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."list_agents"("p_org_id" "uuid") IS 'Lista todos os agents de uma organizacao com suas tools e heranca';



CREATE OR REPLACE FUNCTION "public"."list_conversations_page"("p_status" "text" DEFAULT NULL::"text", "p_channel_id" "uuid" DEFAULT NULL::"uuid", "p_assignee" "text" DEFAULT NULL::"text", "p_read" "text" DEFAULT NULL::"text", "p_waiting" boolean DEFAULT false, "p_priority" "text" DEFAULT NULL::"text", "p_tag_ids" "uuid"[] DEFAULT NULL::"uuid"[], "p_date_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_date_to" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_cursor_ts" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_cursor_id" "uuid" DEFAULT NULL::"uuid", "p_limit" integer DEFAULT 30) RETURNS TABLE("id" "uuid", "contact_id" "uuid", "channel_id" "uuid", "status" "text", "assignee_id" "uuid", "last_message_at" timestamp with time zone, "is_read" boolean, "unread_count" integer, "created_at" timestamp with time zone, "updated_at" timestamp with time zone, "priority" "text", "waiting_since" timestamp with time zone, "first_reply_at" timestamp with time zone, "snoozed_until" timestamp with time zone, "last_inbound_message_at" timestamp with time zone, "is_ai_enabled" boolean, "handover_reason" "text", "handed_over_at" timestamp with time zone, "handed_over_by" "uuid", "temporarily_ai_due_to_no_attendant" boolean, "last_message_from" "text", "last_attendant_message_at" timestamp with time zone, "first_attendant_message_at" timestamp with time zone, "outside_hours_replied_at" timestamp with time zone, "contact_name" "text", "contact_phone" "text", "contact_email" "text", "contact_avatar_url" "text", "channel_type" "text", "channel_provider" "text")
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_org uuid;
  v_uid uuid;
BEGIN
  v_org := public.get_current_org_id();
  v_uid := auth.uid();

  IF v_org IS NULL THEN
    RETURN;
  END IF;

  IF p_waiting THEN
    -- Aba "Aguardando resposta": ordem por waiting_since ASC (mais antigo primeiro)
    RETURN QUERY
    SELECT cv.id, cv.contact_id, cv.channel_id, cv.status, cv.assignee_id,
           cv.last_message_at, cv.is_read, cv.unread_count, cv.created_at, cv.updated_at,
           cv.priority, cv.waiting_since, cv.first_reply_at, cv.snoozed_until, cv.last_inbound_message_at,
           cv.is_ai_enabled, cv.handover_reason, cv.handed_over_at,
           cv.handed_over_by, cv.temporarily_ai_due_to_no_attendant,
           cv.last_message_from, cv.last_attendant_message_at,
           cv.first_attendant_message_at, cv.outside_hours_replied_at,
           c.name, c.phone, c.email, c.avatar_url,
           ch.type, ch.provider
    FROM conversations_crmecoup cv
    LEFT JOIN contacts_crmecoup c ON c.id = cv.contact_id
    LEFT JOIN channels_crmecoup ch ON ch.id = cv.channel_id
    WHERE cv.org_id = v_org
      AND cv.deleted_at IS NULL
      AND cv.waiting_since IS NOT NULL
      AND (p_status IS NULL OR cv.status = p_status)
      AND (p_channel_id IS NULL OR cv.channel_id = p_channel_id)
      AND (p_assignee IS NULL
           OR (p_assignee = 'me' AND cv.assignee_id = v_uid)
           OR (p_assignee = 'unassigned' AND cv.assignee_id IS NULL)
           OR (p_assignee NOT IN ('me','unassigned') AND cv.assignee_id = p_assignee::uuid))
      AND (p_priority IS NULL OR cv.priority = p_priority)
      AND (p_tag_ids IS NULL OR EXISTS (
            SELECT 1 FROM contact_tags_crmecoup ct
            WHERE ct.contact_id = cv.contact_id AND ct.tag_id = ANY(p_tag_ids)))
      AND (p_cursor_ts IS NULL OR cv.waiting_since > p_cursor_ts
           OR (cv.waiting_since = p_cursor_ts AND cv.id > p_cursor_id))
    ORDER BY cv.waiting_since ASC NULLS LAST, cv.id ASC
    LIMIT LEAST(GREATEST(p_limit, 1), 100);
  ELSE
    -- Lista padrão: ordem por last_message_at DESC (mais recente primeiro)
    RETURN QUERY
    SELECT cv.id, cv.contact_id, cv.channel_id, cv.status, cv.assignee_id,
           cv.last_message_at, cv.is_read, cv.unread_count, cv.created_at, cv.updated_at,
           cv.priority, cv.waiting_since, cv.first_reply_at, cv.snoozed_until, cv.last_inbound_message_at,
           cv.is_ai_enabled, cv.handover_reason, cv.handed_over_at,
           cv.handed_over_by, cv.temporarily_ai_due_to_no_attendant,
           cv.last_message_from, cv.last_attendant_message_at,
           cv.first_attendant_message_at, cv.outside_hours_replied_at,
           c.name, c.phone, c.email, c.avatar_url,
           ch.type, ch.provider
    FROM conversations_crmecoup cv
    LEFT JOIN contacts_crmecoup c ON c.id = cv.contact_id
    LEFT JOIN channels_crmecoup ch ON ch.id = cv.channel_id
    WHERE cv.org_id = v_org
      AND cv.deleted_at IS NULL
      AND (p_status IS NULL OR cv.status = p_status)
      AND (p_status IS NOT NULL OR cv.status <> 'snoozed') -- esconde snoozed quando status=NULL (all)
      AND (p_channel_id IS NULL OR cv.channel_id = p_channel_id)
      AND (p_assignee IS NULL
           OR (p_assignee = 'me' AND cv.assignee_id = v_uid)
           OR (p_assignee = 'unassigned' AND cv.assignee_id IS NULL)
           OR (p_assignee NOT IN ('me','unassigned') AND cv.assignee_id = p_assignee::uuid))
      AND (p_read IS NULL
           OR (p_read = 'unread' AND COALESCE(cv.unread_count, 0) > 0)
           OR (p_read = 'read' AND COALESCE(cv.unread_count, 0) = 0))
      AND (p_priority IS NULL OR cv.priority = p_priority)
      AND (p_date_from IS NULL OR cv.last_message_at >= p_date_from)
      AND (p_date_to IS NULL OR cv.last_message_at <= p_date_to)
      AND (p_tag_ids IS NULL OR EXISTS (
            SELECT 1 FROM contact_tags_crmecoup ct
            WHERE ct.contact_id = cv.contact_id AND ct.tag_id = ANY(p_tag_ids)))
      AND (p_cursor_ts IS NULL
           OR (cv.last_message_at < p_cursor_ts)
           OR (cv.last_message_at = p_cursor_ts AND cv.id < p_cursor_id))
    ORDER BY cv.last_message_at DESC NULLS LAST, cv.id DESC
    LIMIT LEAST(GREATEST(p_limit, 1), 100);
  END IF;
END;
$$;


ALTER FUNCTION "public"."list_conversations_page"("p_status" "text", "p_channel_id" "uuid", "p_assignee" "text", "p_read" "text", "p_waiting" boolean, "p_priority" "text", "p_tag_ids" "uuid"[], "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_cursor_ts" timestamp with time zone, "p_cursor_id" "uuid", "p_limit" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."list_conversations_page"("p_status" "text", "p_channel_id" "uuid", "p_assignee" "text", "p_read" "text", "p_waiting" boolean, "p_priority" "text", "p_tag_ids" "uuid"[], "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_cursor_ts" timestamp with time zone, "p_cursor_id" "uuid", "p_limit" integer) IS 'Fase 70-03: lista de conversas paginada por cursor keyset (last_message_at DESC + id DESC). p_waiting=true inverte para waiting_since ASC. Filtros: status/channel/assignee/read/waiting/priority/tags/datas.';



CREATE OR REPLACE FUNCTION "public"."list_super_admins_crmecoup"() RETURNS TABLE("id" "uuid", "user_id" "uuid", "is_active" boolean, "permissions" "jsonb", "created_at" timestamp with time zone, "created_by" "uuid", "last_login_at" timestamp with time zone, "notes" "text", "email" "text", "full_name" "text")
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'auth', 'pg_temp'
    AS $$
  SELECT 
    sa.id,
    sa.user_id,
    sa.is_active,
    sa.permissions,
    sa.created_at,
    sa.created_by,
    sa.last_login_at,
    sa.notes,
    u.email::text,
    COALESCE(
      (u.raw_user_meta_data->>'full_name')::text,
      (u.raw_user_meta_data->>'name')::text,
      p.nome,
      u.email::text
    ) as full_name
  FROM super_admins_crmecoup sa
  JOIN auth.users u ON sa.user_id = u.id
  LEFT JOIN profiles_crmecoup p ON p.user_id = sa.user_id
  WHERE is_super_admin_crmecoup(auth.uid())
  ORDER BY sa.created_at;
$$;


ALTER FUNCTION "public"."list_super_admins_crmecoup"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."lock_user_role_scope_crmecoup"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  IF NEW.is_system IS DISTINCT FROM OLD.is_system THEN
    RAISE EXCEPTION 'is_system de cargo é imutável';
  END IF;
  IF OLD.is_system = false AND NEW.org_id IS DISTINCT FROM OLD.org_id THEN
    RAISE EXCEPTION 'org_id de cargo custom é imutável (% -> %)', OLD.org_id, NEW.org_id;
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."lock_user_role_scope_crmecoup"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."log_admin_action"("action_param" "text", "resource_type_param" "text", "resource_id_param" "uuid", "old_value_param" "jsonb" DEFAULT NULL::"jsonb", "new_value_param" "jsonb" DEFAULT NULL::"jsonb", "metadata_param" "jsonb" DEFAULT '{}'::"jsonb", "p_target_org_id" "uuid" DEFAULT NULL::"uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  log_id uuid;
BEGIN
  -- Guard: apenas super_admin pode registrar acao
  IF NOT is_super_admin_crmecoup(auth.uid()) THEN
    RAISE EXCEPTION 'log_admin_action: caller % is not super_admin', auth.uid()
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO admin_audit_log_crmecoup (
    admin_user_id,
    action,
    resource_type,
    resource_id,
    old_value,
    new_value,
    metadata,
    target_org_id
  )
  VALUES (
    auth.uid(),
    action_param,
    resource_type_param,
    resource_id_param,
    old_value_param,
    new_value_param,
    metadata_param,
    p_target_org_id
  )
  RETURNING id INTO log_id;

  RETURN log_id;
END;
$$;


ALTER FUNCTION "public"."log_admin_action"("action_param" "text", "resource_type_param" "text", "resource_id_param" "uuid", "old_value_param" "jsonb", "new_value_param" "jsonb", "metadata_param" "jsonb", "p_target_org_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."log_ai_tools_change"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO ai_tools_change_log_crmecoup
      (tool_id, tool_name, changed_by, change_type, old_value, new_value)
    VALUES
      (NEW.id, NEW.name, auth.uid(), 'insert', NULL, to_jsonb(NEW));
    RETURN NEW;

  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD IS DISTINCT FROM NEW AND (
      OLD.name IS DISTINCT FROM NEW.name OR
      OLD.description IS DISTINCT FROM NEW.description OR
      OLD.parameters_schema IS DISTINCT FROM NEW.parameters_schema OR
      OLD.is_active IS DISTINCT FROM NEW.is_active OR
      OLD.category IS DISTINCT FROM NEW.category OR
      OLD.org_id IS DISTINCT FROM NEW.org_id
    ) THEN
      INSERT INTO ai_tools_change_log_crmecoup
        (tool_id, tool_name, changed_by, change_type, old_value, new_value)
      VALUES
        (NEW.id, NEW.name, auth.uid(), 'update', to_jsonb(OLD), to_jsonb(NEW));
    END IF;
    RETURN NEW;

  ELSIF TG_OP = 'DELETE' THEN
    -- tool_id=NULL no audit log para evitar violacao FK (parent ja sendo deletada).
    -- tool_name preserva identificacao do registro historico.
    INSERT INTO ai_tools_change_log_crmecoup
      (tool_id, tool_name, changed_by, change_type, old_value, new_value)
    VALUES
      (NULL, OLD.name, auth.uid(), 'delete', to_jsonb(OLD), NULL);
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;


ALTER FUNCTION "public"."log_ai_tools_change"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."log_ai_tools_change"() IS 'Trigger SECURITY DEFINER que loga cada mudanca em ai_tools_crmecoup.
   Em DELETE: tool_id=NULL no audit (FK ON DELETE SET NULL ja faria isso mas
   precisaria de defered constraint pra funcionar com AFTER trigger).
   Evita ruido logando UPDATE somente quando colunas relevantes mudam.';



CREATE OR REPLACE FUNCTION "public"."log_automation_created"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  INSERT INTO activities_crmecoup (org_id, type, payload_json)
  VALUES (
    NEW.org_id,
    'automation',
    jsonb_build_object(
      'title', 'Automação "' || NEW.name || '" criada',
      'description', 'Nova automação criada' ||
                     CASE
                       WHEN NEW.is_active THEN ' e ativada'
                       ELSE ' (inativa)'
                     END,
      'automation_id', NEW.id,
      'automation_name', NEW.name,
      'trigger_type', NEW.trigger_type,
      'is_active', NEW.is_active
    )
  );

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."log_automation_created"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."log_automation_created"() IS 'Registra atividade quando uma nova automação é criada';



CREATE OR REPLACE FUNCTION "public"."log_automation_toggled"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  -- Só registra se o status mudou
  IF OLD.is_active IS DISTINCT FROM NEW.is_active THEN
    INSERT INTO activities_crmecoup (org_id, type, payload_json)
    VALUES (
      NEW.org_id,
      'automation',
      jsonb_build_object(
        'title', 'Automação "' || NEW.name || '" ' ||
                 CASE
                   WHEN NEW.is_active THEN 'ativada'
                   ELSE 'desativada'
                 END,
        'description', 'Status da automação alterado para ' ||
                       CASE
                         WHEN NEW.is_active THEN 'ativo'
                         ELSE 'inativo'
                       END,
        'automation_id', NEW.id,
        'automation_name', NEW.name,
        'trigger_type', NEW.trigger_type,
        'is_active', NEW.is_active,
        'action', 'toggled'
      )
    );
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."log_automation_toggled"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."log_automation_toggled"() IS 'Registra atividade quando uma automação é ativada ou desativada';



CREATE OR REPLACE FUNCTION "public"."log_campaign_created"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_channel_name TEXT;
BEGIN
  -- Monta label legivel a partir de provider/type (coluna 'name' nao existe)
  SELECT COALESCE(provider, type, 'desconhecido')
         || CASE
              WHEN provider IS NOT NULL AND type IS NOT NULL AND type <> provider
                THEN ' (' || type || ')'
              ELSE ''
            END
  INTO v_channel_name
  FROM channels_crmecoup
  WHERE id = NEW.channel_id;

  INSERT INTO activities_crmecoup (org_id, type, payload_json)
  VALUES (
    NEW.org_id,
    'campaign',
    jsonb_build_object(
      'title', 'Campanha "' || NEW.name || '" criada',
      'description', 'Nova campanha criada no canal ' || COALESCE(v_channel_name, 'desconhecido'),
      'campaign_id', NEW.id,
      'campaign_name', NEW.name,
      'channel_name', v_channel_name,
      'status', NEW.status,
      'scheduled_at', NEW.scheduled_at
    )
  );

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."log_campaign_created"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."log_campaign_created"() IS 'Fase 38: registra atividade quando campanha criada. Usa provider/type como label (channels.name nao existe).';



CREATE OR REPLACE FUNCTION "public"."log_contact_created"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  INSERT INTO activities_crmecoup (org_id, type, payload_json)
  VALUES (
    NEW.org_id,
    'contact',
    jsonb_build_object(
      'title', 'Novo contato adicionado',
      'description', COALESCE(NEW.name, 'Contato sem nome') || ' foi adicionado aos contatos',
      'contact_name', NEW.name,
      'contact_id', NEW.id,
      'email', NEW.email,
      'phone', NEW.phone,
      'source', COALESCE(NEW.attributes_json->>'source', 'manual')
    )
  );

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."log_contact_created"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."log_contact_created"() IS 'Registra atividade quando um novo contato é criado';



CREATE OR REPLACE FUNCTION "public"."log_conversation_created"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_contact_name TEXT;
  v_channel_type TEXT;
BEGIN
  -- Buscar nome do contato
  SELECT name INTO v_contact_name
  FROM contacts_crmecoup
  WHERE id = NEW.contact_id;

  -- Buscar tipo do canal
  SELECT type INTO v_channel_type
  FROM channels_crmecoup
  WHERE id = NEW.channel_id;

  INSERT INTO activities_crmecoup (org_id, type, payload_json)
  VALUES (
    NEW.org_id,
    'conversation',
    jsonb_build_object(
      'title', 'Nova conversa iniciada',
      'description', COALESCE(v_contact_name, 'Contato') || ' iniciou uma conversa via ' ||
                     CASE
                       WHEN v_channel_type = 'whatsapp' THEN 'WhatsApp'
                       WHEN v_channel_type = 'ig' THEN 'Instagram'
                       WHEN v_channel_type = 'email' THEN 'Email'
                       ELSE 'canal desconhecido'
                     END,
      'contact_name', v_contact_name,
      'contact_id', NEW.contact_id,
      'conversation_id', NEW.id,
      'channel_type', v_channel_type,
      'status', NEW.status
    )
  );

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."log_conversation_created"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."log_conversation_created"() IS 'Registra atividade quando uma nova conversa é iniciada';



CREATE OR REPLACE FUNCTION "public"."log_deal_created"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_contact_name TEXT;
  v_stage_name TEXT;
  v_pipeline_name TEXT;
BEGIN
  -- Buscar informações relacionadas
  SELECT name INTO v_contact_name
  FROM contacts_crmecoup
  WHERE id = NEW.contact_id;

  SELECT name INTO v_stage_name
  FROM stages_crmecoup
  WHERE id = NEW.stage_id;

  SELECT name INTO v_pipeline_name
  FROM pipelines_crmecoup
  WHERE id = NEW.pipeline_id;

  INSERT INTO activities_crmecoup (org_id, type, payload_json)
  VALUES (
    NEW.org_id,
    'deal',
    jsonb_build_object(
      'title', 'Deal "' || NEW.title || '" criado',
      'description', COALESCE(v_contact_name, 'Contato') || ' • ' ||
                     COALESCE(v_stage_name, 'Stage') || ' • ' ||
                     COALESCE(v_pipeline_name, 'Pipeline'),
      'contact_name', v_contact_name,
      'contact_id', NEW.contact_id,
      'deal_id', NEW.id,
      'deal_title', NEW.title,
      'deal_value', NEW.value,
      'stage_name', v_stage_name,
      'pipeline_name', v_pipeline_name,
      'action', 'created'
    )
  );

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."log_deal_created"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."log_deal_created"() IS 'Registra atividade quando um novo deal é criado';



CREATE OR REPLACE FUNCTION "public"."log_deal_moved"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_contact_name TEXT;
  v_old_stage_name TEXT;
  v_new_stage_name TEXT;
  v_pipeline_name TEXT;
BEGIN
  -- Só registra se o stage mudou
  IF OLD.stage_id IS DISTINCT FROM NEW.stage_id THEN
    -- Buscar informações relacionadas
    SELECT name INTO v_contact_name
    FROM contacts_crmecoup
    WHERE id = NEW.contact_id;

    SELECT name INTO v_old_stage_name
    FROM stages_crmecoup
    WHERE id = OLD.stage_id;

    SELECT name INTO v_new_stage_name
    FROM stages_crmecoup
    WHERE id = NEW.stage_id;

    SELECT name INTO v_pipeline_name
    FROM pipelines_crmecoup
    WHERE id = NEW.pipeline_id;

    INSERT INTO activities_crmecoup (org_id, type, payload_json)
    VALUES (
      NEW.org_id,
      'deal',
      jsonb_build_object(
        'title', 'Deal "' || NEW.title || '" movido',
        'description', 'De "' || COALESCE(v_old_stage_name, 'Stage anterior') ||
                       '" para "' || COALESCE(v_new_stage_name, 'Novo stage') || '"',
        'contact_name', v_contact_name,
        'contact_id', NEW.contact_id,
        'deal_id', NEW.id,
        'deal_title', NEW.title,
        'deal_value', NEW.value,
        'old_stage_name', v_old_stage_name,
        'new_stage_name', v_new_stage_name,
        'pipeline_name', v_pipeline_name,
        'action', 'moved'
      )
    );
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."log_deal_moved"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."log_deal_moved"() IS 'Registra atividade quando um deal é movido entre stages';



CREATE OR REPLACE FUNCTION "public"."log_handover_changes"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  -- Se mudou de AI para manual
  IF OLD.is_ai_enabled = true AND NEW.is_ai_enabled = false THEN
    INSERT INTO handover_logs_crmecoup (org_id, conversation_id, action, reason, triggered_by)
    VALUES (NEW.org_id, NEW.id, 'ai_to_human', NEW.handover_reason, NEW.handed_over_by);
  END IF;

  -- Se mudou de manual para AI
  IF OLD.is_ai_enabled = false AND NEW.is_ai_enabled = true THEN
    INSERT INTO handover_logs_crmecoup (org_id, conversation_id, action, reason, triggered_by)
    VALUES (NEW.org_id, NEW.id, 'human_to_ai', 'Atendimento finalizado', auth.uid());
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."log_handover_changes"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."manage_automation_cron_lifecycle"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_cron     text;
  v_type     text;
  v_interval int;
  v_time     text;
  v_tz       text;
  v_utc      time;
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM unschedule_automation_cron(OLD.id);
    RETURN OLD;
  END IF;

  -- INSERT or UPDATE
  IF NEW.trigger_type = 'scheduled' AND NEW.is_active = true THEN

    -- ONDA3 AUT-06/14: derivar schedule_type com heuristica para configs legadas
    v_type := COALESCE(
      NULLIF(NEW.trigger_config->>'schedule_type', ''),
      CASE
        WHEN COALESCE(NEW.trigger_config->>'interval_minutes', '') <> '' THEN 'interval'
        WHEN COALESCE(NEW.trigger_config->>'specific_time',    '') <> '' THEN 'specific_time'
        ELSE 'cron'
      END
    );

    v_tz := COALESCE(NULLIF(NEW.trigger_config->>'timezone', ''), 'America/Sao_Paulo');

    IF v_type = 'interval' THEN
      v_interval := COALESCE(NULLIF(NEW.trigger_config->>'interval_minutes', '')::int, 0);

      IF v_interval BETWEEN 1 AND 59 THEN
        -- ex: 5 min -> */5 * * * *
        v_cron := format('*/%s * * * *', v_interval);

      ELSIF v_interval >= 60
        AND v_interval % 60 = 0
        AND v_interval / 60 <= 23
      THEN
        -- ex: 120 min -> 0 */2 * * *
        v_cron := format('0 */%s * * *', v_interval / 60);

      ELSE
        RAISE WARNING 'automation %: interval_minutes % invalido (aceito: 1-59 ou multiplo de 60 ate 1380)', NEW.id, v_interval;
        PERFORM unschedule_automation_cron(NEW.id);
        RETURN NEW;
      END IF;

    ELSIF v_type = 'specific_time' THEN
      v_time := NULLIF(NEW.trigger_config->>'specific_time', '');
      IF v_time IS NULL THEN
        RAISE WARNING 'automation % scheduled specific_time sem horario', NEW.id;
        PERFORM unschedule_automation_cron(NEW.id);
        RETURN NEW;
      END IF;

      -- Converter HH:MM local no timezone informado para UTC equivalente.
      -- America/Sao_Paulo = UTC-3 fixo (sem DST desde 2019); calculo exato.
      v_utc := ((CURRENT_DATE + v_time::time) AT TIME ZONE v_tz AT TIME ZONE 'UTC')::time;
      v_cron := format('%s %s * * *',
        extract(minute from v_utc)::int,
        extract(hour   from v_utc)::int
      );

    ELSE
      -- Modo 'cron': passa cron_expression direto (contrato do modo avancado;
      -- Decisao: timezone NAO aplicado aqui - usuario fornece UTC cru).
      v_cron := NULLIF(NEW.trigger_config->>'cron_expression', '');
      IF v_cron IS NULL THEN
        RAISE WARNING 'automation % is scheduled but has no cron_expression', NEW.id;
        PERFORM unschedule_automation_cron(NEW.id);
        RETURN NEW;
      END IF;
    END IF;

    -- Tentar agendar; nao derrubar INSERT/UPDATE se cron expression for invalida.
    BEGIN
      PERFORM schedule_automation_cron(NEW.id, v_cron);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'failed to schedule cron for automation % (cron=%): %', NEW.id, v_cron, SQLERRM;
    END;

  ELSE
    -- Desativada, trigger_type mudou ou config invalida: remover job se existir.
    PERFORM unschedule_automation_cron(NEW.id);
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."manage_automation_cron_lifecycle"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."mark_conversation_read"("p_conversation_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE v_org uuid; v_user uuid;
BEGIN
  v_org := public.get_current_org_id();
  v_user := auth.uid();
  IF v_user IS NULL OR v_org IS NULL THEN RETURN; END IF;
  INSERT INTO conversation_reads_crmecoup (conversation_id, user_id, org_id, last_read_at)
  VALUES (p_conversation_id, v_user, v_org, now())
  ON CONFLICT (conversation_id, user_id)
  DO UPDATE SET last_read_at = now();
  -- compat: zera o agregado (próximo inbound volta a incrementar)
  UPDATE conversations_crmecoup SET unread_count = 0, is_read = true WHERE id = p_conversation_id AND org_id = v_org;
END;
$$;


ALTER FUNCTION "public"."mark_conversation_read"("p_conversation_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."mark_first_attendant_message"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  -- Mensagem de saida de humano: direction='out' E message_type='message' (exclui system/activity)
  -- Como messages_crmecoup nao tem sender_user_id, usamos heuristica:
  -- direction='out' e message_type='message' com assignee_id IS NOT NULL na conversa = atendente humano
  IF NEW.direction = 'out' AND COALESCE(NEW.message_type, 'message') = 'message' THEN
    -- Verifica se conversa tem atendente atribuido (heuristica para distinguir humano de IA/automacao)
    IF EXISTS (
      SELECT 1 FROM conversations_crmecoup
      WHERE id = NEW.conversation_id AND assignee_id IS NOT NULL
    ) THEN
      UPDATE conversations_crmecoup
         SET first_attendant_message_at = COALESCE(first_attendant_message_at, NEW.created_at),
             last_attendant_message_at = NEW.created_at,
             last_message_from = 'attendant'
       WHERE id = NEW.conversation_id;
    ELSE
      -- Mensagem out sem atendente = IA ou automacao
      UPDATE conversations_crmecoup
         SET last_message_from = 'ai'
       WHERE id = NEW.conversation_id;
    END IF;
  ELSIF NEW.direction = 'in' THEN
    -- Mensagem do contato
    UPDATE conversations_crmecoup
       SET last_message_from = 'contact'
     WHERE id = NEW.conversation_id;
  ELSIF COALESCE(NEW.message_type, 'message') IN ('activity', 'system') THEN
    -- Mensagens de sistema/atividade
    UPDATE conversations_crmecoup
       SET last_message_from = 'system'
     WHERE id = NEW.conversation_id;
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."mark_first_attendant_message"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."mark_first_attendant_message"() IS 'Trigger AFTER INSERT em messages_crmecoup. Atualiza last_message_from, last_attendant_message_at e first_attendant_message_at em conversations_crmecoup. Heuristica: direction=out + assignee_id IS NOT NULL = atendente humano.';



CREATE OR REPLACE FUNCTION "public"."mark_message_as_failed"("p_scheduled_message_id" "uuid", "p_error_message" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  UPDATE scheduled_messages_crmecoup
  SET
    status = 'failed',
    error_message = p_error_message,
    retry_count = retry_count + 1
  WHERE id = p_scheduled_message_id;
END;
$$;


ALTER FUNCTION "public"."mark_message_as_failed"("p_scheduled_message_id" "uuid", "p_error_message" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."mark_message_as_sent"("p_scheduled_message_id" "uuid", "p_message_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  UPDATE scheduled_messages_crmecoup
  SET
    status = 'sent',
    sent_at = NOW()
  WHERE id = p_scheduled_message_id;
END;
$$;


ALTER FUNCTION "public"."mark_message_as_sent"("p_scheduled_message_id" "uuid", "p_message_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."merge_contacts"("p_org_id" "uuid", "p_keep_id" "uuid", "p_remove_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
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


ALTER FUNCTION "public"."merge_contacts"("p_org_id" "uuid", "p_keep_id" "uuid", "p_remove_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."merge_contacts"("p_org_id" "uuid", "p_keep_id" "uuid", "p_remove_id" "uuid") IS 'Fase 72-01 (hardening 72-05): merge transacional de duplicados. Guard por JWT claim role=service_role OU authenticated com acesso a org. Reaponta 11 FKs (todas as referencias a contacts_crmecoup). anon sempre recebe 42501.';



CREATE OR REPLACE FUNCTION "public"."normalize_phone_e164"("p_raw" "text", "p_default_ddi" "text" DEFAULT '55'::"text") RETURNS "text"
    LANGUAGE "plpgsql" IMMUTABLE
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


ALTER FUNCTION "public"."normalize_phone_e164"("p_raw" "text", "p_default_ddi" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."org_feature_enabled"("p_org_id" "uuid", "p_key" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT COALESCE(
    (SELECT (feature_flags ->> p_key)::boolean
       FROM public.organizations_crmecoup
      WHERE id = p_org_id),
    false
  );
$$;


ALTER FUNCTION "public"."org_feature_enabled"("p_org_id" "uuid", "p_key" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."org_feature_enabled"("p_org_id" "uuid", "p_key" "text") IS 'Retorna true se a flag p_key da org p_org_id for true; false em qualquer outro caso (flag ausente, null, org inexistente). Default-OFF.';



CREATE OR REPLACE FUNCTION "public"."pause_ai_on_human_outbound"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  -- Filtros early-return pra performance
  IF NEW.direction <> 'out' THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.message_type, 'message') <> 'message' THEN
    RETURN NEW;
  END IF;

  IF NEW.campaign_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.private, false) = true THEN
    RETURN NEW;
  END IF;

  -- Mensagem da IA / automação: marcador canônico metadata_json.automation_sent.
  -- (Substitui a heurística do prefixo '🤖 ', removido em 2026-07-01.)
  IF COALESCE((NEW.metadata_json ->> 'automation_sent')::boolean, false) = true THEN
    RETURN NEW;
  END IF;

  -- Fallback legado: mensagens antigas ainda podem ter o prefixo 🤖 no corpo.
  IF NEW.body IS NOT NULL AND NEW.body LIKE '🤖 %' THEN
    RETURN NEW;
  END IF;

  -- Msg humana confirmada.

  -- 1) Atribuir a conversa a QUEM RESPONDEU (a "pessoa que está falando"), se sem dono.
  --    A msg do atendente é inserida com o JWT do usuário (o front insere direto na
  --    tabela via supabase-js), então auth.uid() = o atendente. Inserts de service role
  --    (IA/automação/webhook) têm auth.uid() NULL e não reivindicam posse.
  --    Não sobrescreve dono existente (só reivindica quando assignee_id IS NULL).
  IF auth.uid() IS NOT NULL THEN
    UPDATE conversations_crmecoup
    SET assignee_id = auth.uid(),
        updated_at = now()
    WHERE id = NEW.conversation_id
      AND assignee_id IS NULL;
  END IF;

  -- 2) Pausar IA na conversation (se ainda ativa).
  UPDATE conversations_crmecoup
  SET
    is_ai_enabled = false,
    handover_reason = COALESCE(handover_reason, 'human_message_sent'),
    handed_over_at = COALESCE(handed_over_at, now()),
    updated_at = now()
  WHERE id = NEW.conversation_id
    AND is_ai_enabled = true;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."pause_ai_on_human_outbound"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."pause_ai_on_human_outbound"() IS 'Fase 39-03 (fix 2026-07-01): quando atendente envia msg outbound humana, (1) atribui a conversa a auth.uid() (quem respondeu) se estiver sem dono e (2) pausa IA (is_ai_enabled=false). Identifica msg da IA/automação por metadata_json.automation_sent (antes usava prefixo 🤖, removido para não poluir o WhatsApp do lead); fallback ao 🤖 para msgs antigas. auth.uid() resolve porque o front insere a msg com o JWT do usuário; inserts de service role (IA/webhook) têm uid NULL e não reivindicam posse. Idempotente.';



CREATE OR REPLACE FUNCTION "public"."process_graceful_cancellations"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_count int := 0;
BEGIN
  UPDATE public.organizations_crmecoup o
     SET billing_status = 'canceled'
   WHERE o.cancel_at_period_end = true
     AND o.billing_status IN ('active', 'overdue', 'suspended')
     AND NOT EXISTS (
       SELECT 1
         FROM public.asaas_webhook_events_crmecoup we
        WHERE we.org_id = o.id
          AND we.event IN ('PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED')
          AND we.received_at > NOW() - INTERVAL '32 days'
     );

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'process_graceful_cancellations: canceled % orgs', v_count;

EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'process_graceful_cancellations failed: %', SQLERRM;
END;
$$;


ALTER FUNCTION "public"."process_graceful_cancellations"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."process_graceful_cancellations"() IS 'Fase 23-06: marca billing_status=canceled em orgs com cancel_at_period_end=true cujo ciclo venceu sem PAYMENT_CONFIRMED/RECEIVED nos ultimos 32d. Runs 05:30 UTC diario.';



CREATE OR REPLACE FUNCTION "public"."process_message_template"("template" "text", "contact_data" "jsonb") RETURNS "text"
    LANGUAGE "plpgsql"
    AS $_$
DECLARE
    result TEXT := template;
    placeholder TEXT;
    value TEXT;
BEGIN
    -- Processar placeholders {{campo}}
    FOR placeholder IN SELECT unnest(regexp_split_to_array(template, '\{\{([^}]+)\}\}'))
    LOOP
        IF placeholder ~ '^\w+$' THEN
            value := contact_data->>placeholder;
            IF value IS NOT NULL THEN
                result := replace(result, '{{' || placeholder || '}}', value);
            ELSE
                result := replace(result, '{{' || placeholder || '}}', '');
            END IF;
        END IF;
    END LOOP;
    
    RETURN result;
END;
$_$;


ALTER FUNCTION "public"."process_message_template"("template" "text", "contact_data" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."process_message_template"("template" "text", "contact_data" "jsonb") IS 'Processa placeholders {{campo}} em templates de mensagem';



CREATE OR REPLACE FUNCTION "public"."publish_automation_draft"("p_automation_id" "uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_org UUID;
  v_cur INTEGER;
  v_graph JSONB;
BEGIN
  SELECT org_id, active_version INTO v_org, v_cur FROM automations_crmecoup WHERE id = p_automation_id;
  IF v_org IS NULL THEN RAISE EXCEPTION 'automation not found'; END IF;
  IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  -- snapshot do estado ATIVO atual (para rollback) — idempotente por (automation, version)
  v_graph := jsonb_build_object(
    'nodes', COALESCE((SELECT jsonb_agg(to_jsonb(n)) FROM automation_nodes_crmecoup n WHERE n.automation_id = p_automation_id), '[]'::jsonb),
    'edges', COALESCE((SELECT jsonb_agg(to_jsonb(e)) FROM automation_edges_crmecoup e WHERE e.automation_id = p_automation_id), '[]'::jsonb)
  );
  INSERT INTO automation_versions_crmecoup (automation_id, org_id, version, graph)
  VALUES (p_automation_id, v_org, v_cur, v_graph)
  ON CONFLICT (automation_id, version) DO UPDATE SET graph = EXCLUDED.graph, published_at = now();

  -- swap: ativo <- draft (mesmos ids preservam as referências das edges)
  DELETE FROM automation_edges_crmecoup WHERE automation_id = p_automation_id;
  DELETE FROM automation_nodes_crmecoup WHERE automation_id = p_automation_id;
  INSERT INTO automation_nodes_crmecoup SELECT * FROM automation_draft_nodes_crmecoup WHERE automation_id = p_automation_id;
  INSERT INTO automation_edges_crmecoup SELECT * FROM automation_draft_edges_crmecoup WHERE automation_id = p_automation_id;

  DELETE FROM automation_draft_nodes_crmecoup WHERE automation_id = p_automation_id;
  DELETE FROM automation_draft_edges_crmecoup WHERE automation_id = p_automation_id;

  UPDATE automations_crmecoup SET has_draft = false, active_version = v_cur + 1 WHERE id = p_automation_id;
  RETURN v_cur + 1;
END; $$;


ALTER FUNCTION "public"."publish_automation_draft"("p_automation_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."purge_ai_tools_change_log_cron"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM ai_tools_change_log_crmecoup
  WHERE changed_at < now() - interval '90 days';

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RAISE NOTICE 'purge_ai_tools_change_log_cron: % rows deleted', v_deleted;
END;
$$;


ALTER FUNCTION "public"."purge_ai_tools_change_log_cron"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."purge_ai_tools_change_log_cron"() IS 'Purga registros de audit log com mais de 90 dias. Executado mensalmente via pg_cron.';



CREATE OR REPLACE FUNCTION "public"."purge_assignment_log_old"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  o RECORD;
  total_deleted bigint := 0;
  per_org jsonb := '{}'::jsonb;
  org_deleted bigint;
BEGIN
  FOR o IN
    SELECT id FROM organizations_crmecoup
    WHERE billing_status IS DISTINCT FROM 'canceled'
  LOOP
    DELETE FROM assignment_log_crmecoup
     WHERE org_id = o.id
       AND assigned_at < NOW() - INTERVAL '90 days';
    GET DIAGNOSTICS org_deleted = ROW_COUNT;
    IF org_deleted > 0 THEN
      per_org := per_org || jsonb_build_object(o.id::text, org_deleted);
      total_deleted := total_deleted + org_deleted;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'total', total_deleted,
    'per_org', per_org,
    'ts', now()
  );
END;
$$;


ALTER FUNCTION "public"."purge_assignment_log_old"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."reassign_stale_conversations"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  o RECORD;
  v_conv RECORD;
  v_channel_type TEXT;
  v_stale_minutes int;
  total_reassigned bigint := 0;
  per_org jsonb := '{}'::jsonb;
  org_reassigned bigint;
BEGIN
  FOR o IN
    SELECT id, stale_reassign_minutes, auto_assign_enabled
      FROM organizations_crmecoup
     WHERE billing_status IS DISTINCT FROM 'canceled'
       AND auto_assign_enabled = true
  LOOP
    org_reassigned := 0;
    v_stale_minutes := o.stale_reassign_minutes;

    -- Caso A: conversas atribuidas, ultima mensagem do contato,
    --         sem resposta do atendente ha mais de stale_reassign_minutes.
    -- GESTAO-19: usa COALESCE(last_attendant_message_at, updated_at) para incluir
    --            conversas onde o atendente nunca respondeu (last_attendant_message_at IS NULL).
    IF v_stale_minutes IS NOT NULL AND v_stale_minutes > 0 THEN
      FOR v_conv IN
        SELECT c.id, c.channel_id
          FROM conversations_crmecoup c
         WHERE c.org_id = o.id
           AND c.assignee_id IS NOT NULL
           AND c.last_message_from = 'contact'
           AND COALESCE(c.last_attendant_message_at, c.updated_at) < NOW() - (o.stale_reassign_minutes || ' minutes')::interval
           AND c.status = 'open'
         LIMIT 100
      LOOP
        SELECT type INTO v_channel_type
          FROM channels_crmecoup
         WHERE id = v_conv.channel_id
           AND org_id = o.id;

        UPDATE conversations_crmecoup
           SET assignee_id = NULL
         WHERE id = v_conv.id
           AND org_id = o.id;

        PERFORM assign_next_attendant(o.id, v_conv.id, v_channel_type, 'stale_reassign');
        org_reassigned := org_reassigned + 1;
      END LOOP;
    END IF;

    -- Caso B: conversas com IA temporaria por falta de atendente
    FOR v_conv IN
      SELECT c.id, c.channel_id
        FROM conversations_crmecoup c
       WHERE c.org_id = o.id
         AND c.temporarily_ai_due_to_no_attendant = true
         AND c.status = 'open'
       LIMIT 100
    LOOP
      SELECT type INTO v_channel_type
        FROM channels_crmecoup
       WHERE id = v_conv.channel_id
         AND org_id = o.id;

      PERFORM assign_next_attendant(o.id, v_conv.id, v_channel_type, 'stale_reassign');
      org_reassigned := org_reassigned + 1;
    END LOOP;

    IF org_reassigned > 0 THEN
      per_org := per_org || jsonb_build_object(o.id::text, org_reassigned);
      total_reassigned := total_reassigned + org_reassigned;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'total', total_reassigned,
    'per_org', per_org,
    'ts', now()
  );
END;
$$;


ALTER FUNCTION "public"."reassign_stale_conversations"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."recalculate_reseller_subscriptions"("p_window_days" integer DEFAULT 4) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  r record;
  v_client_count bigint;
  v_new_value numeric;
  v_supabase_url text := 'https://YOUR_PROJECT_REF.supabase.co';
  v_cron_secret text;
  v_processed int := 0;
  v_failed int := 0;
  v_skipped int := 0;
BEGIN
  -- Cron secret do vault (pattern Fase 21)
  SELECT decrypted_secret INTO v_cron_secret
    FROM vault.decrypted_secrets
    WHERE name = 'cron_secret'
    LIMIT 1;

  IF v_cron_secret IS NULL THEN
    RAISE WARNING 'recalculate_reseller_subscriptions: cron_secret not found in vault; aborting';
    RETURN;
  END IF;

  -- Itera resellers com subscription Asaas ativa
  FOR r IN
    SELECT o.id AS org_id,
           o.asaas_subscription_id,
           o.billing_status,
           p.base_price_cents,
           p.client_allowance,
           p.overage_per_client_cents
      FROM public.organizations_crmecoup o
      JOIN public.plans_ecoup p ON p.id = o.plan_id
     WHERE o.org_type = 'reseller'
       AND o.asaas_subscription_id IS NOT NULL
       AND o.billing_status IN ('active', 'overdue')
  LOOP
    BEGIN
      -- Count children nao-cancelados (fonte da verdade local)
      SELECT COUNT(*)
        INTO v_client_count
        FROM public.organizations_crmecoup
        WHERE parent_org_id = r.org_id
          AND COALESCE(billing_status, '') <> 'canceled';

      -- Calcula novo valor em reais
      IF r.client_allowance IS NULL THEN
        -- Unlimited plan: sem overage, apenas base_price
        v_new_value := r.base_price_cents / 100.0;
      ELSE
        v_new_value := (
          r.base_price_cents
          + GREATEST(0, v_client_count - r.client_allowance)
            * COALESCE(r.overage_per_client_cents, 0)
        ) / 100.0;
      END IF;

      -- Skip se valor <= 0 (nao faz sentido cobrar 0 via PUT)
      IF v_new_value <= 0 THEN
        v_skipped := v_skipped + 1;
        RAISE NOTICE 'recalc skip: org=% clients=% new_value=% (nao positivo)',
          r.org_id, v_client_count, v_new_value;
        CONTINUE;
      END IF;

      -- Dispara PUT via asaas-sync action=update_subscription_value
      PERFORM net.http_post(
        url := v_supabase_url || '/functions/v1/asaas-sync',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', v_cron_secret
        ),
        body := jsonb_build_object(
          'action', 'update_subscription_value',
          'org_id', r.org_id::text,
          'new_value', v_new_value
        ),
        timeout_milliseconds := 30000
      );

      v_processed := v_processed + 1;
      RAISE NOTICE 'recalc ok: org=% clients=% allowance=% new_value=%',
        r.org_id, v_client_count, r.client_allowance, v_new_value;

    EXCEPTION WHEN OTHERS THEN
      v_failed := v_failed + 1;
      RAISE WARNING 'recalc failed for org=%: %', r.org_id, SQLERRM;
    END;
  END LOOP;

  RAISE NOTICE 'recalculate_reseller_subscriptions: processed=% failed=% skipped=% (window_days=%)',
    v_processed, v_failed, v_skipped, p_window_days;
END;
$$;


ALTER FUNCTION "public"."recalculate_reseller_subscriptions"("p_window_days" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."recalculate_reseller_subscriptions"("p_window_days" integer) IS 'Fase 22-07: recalcula value da subscription Asaas de cada reseller baseado em client_count vs allowance. Chama asaas-sync action=update_subscription_value via pg_net. Idempotente (Asaas PUT e idempotente com updatePendingPayments=true). Envelope EXCEPTION por reseller.';



CREATE OR REPLACE FUNCTION "public"."recalculate_storage_bytes"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_period char(7) := to_char(now(), 'YYYY-MM');
  r record;
BEGIN
  FOR r IN
    SELECT o.id AS org_id,
           COALESCE((
             SELECT SUM((obj.metadata->>'size')::bigint)
             FROM storage.objects obj
             WHERE obj.name LIKE '%/' || o.id::text || '/%'
                OR obj.name LIKE o.id::text || '/%'
           ), 0) AS total_bytes
    FROM public.organizations_crmecoup o
    WHERE o.billing_status != 'canceled'
  LOOP
    INSERT INTO public.usage_counters_crmecoup(org_id, period, metric, value, last_updated)
    VALUES (r.org_id, v_period, 'storage_bytes', r.total_bytes, now())
    ON CONFLICT (org_id, period, metric)
    DO UPDATE SET value = EXCLUDED.value, last_updated = now();
  END LOOP;

  RAISE NOTICE 'recalculate_storage_bytes() atualizou usage_counters para %', v_period;
EXCEPTION WHEN OTHERS THEN
  -- Nao bloquear outras operations em caso de erro (storage.objects indisponivel, etc)
  RAISE WARNING 'recalculate_storage_bytes falhou: %', SQLERRM;
END;
$$;


ALTER FUNCTION "public"."recalculate_storage_bytes"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."record_automation_contact_run"("p_org_id" "uuid", "p_automation_id" "uuid", "p_contact_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE v_org UUID;
BEGIN
  IF p_contact_id IS NULL THEN RETURN; END IF;
  SELECT org_id INTO v_org FROM automations_crmecoup WHERE id = p_automation_id;
  IF v_org IS NULL THEN RETURN; END IF;
  IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';
  END IF;
  INSERT INTO automation_contact_runs_crmecoup (org_id, automation_id, contact_id, run_count, last_run_at)
  VALUES (v_org, p_automation_id, p_contact_id, 1, now())
  ON CONFLICT (automation_id, contact_id) DO UPDATE SET run_count = automation_contact_runs_crmecoup.run_count + 1, last_run_at = now();
END; $$;


ALTER FUNCTION "public"."record_automation_contact_run"("p_org_id" "uuid", "p_automation_id" "uuid", "p_contact_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."recount_boost_progress"("p_boost_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  UPDATE public.boosts_crmecoup b SET
    processed_leads  = s.done, successful_leads = s.ok, failed_leads = s.bad,
    updated_at = now()
  FROM (SELECT count(*) FILTER (WHERE status IN ('success','failed','skipped')) AS done,
               count(*) FILTER (WHERE status = 'success') AS ok,
               count(*) FILTER (WHERE status = 'failed') AS bad
          FROM public.boost_leads_crmecoup WHERE boost_id = p_boost_id) s
  WHERE b.id = p_boost_id;

  UPDATE public.boosts_crmecoup b
     SET status = 'completed', completed_at = now()
   WHERE b.id = p_boost_id AND b.status = 'running'
     AND NOT EXISTS (SELECT 1 FROM public.boost_leads_crmecoup bl
                      WHERE bl.boost_id = p_boost_id
                        AND bl.status IN ('pending','processing'));
END $$;


ALTER FUNCTION "public"."recount_boost_progress"("p_boost_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."reevaluate_pipeline_rules_on_message"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
DECLARE
    conversation_record RECORD;
    contact_record RECORD;
    channel_record RECORD;
    pipeline_result RECORD;
    existing_deal RECORD;
BEGIN
    -- Only process incoming messages (direction = 'in')
    IF NEW.direction != 'in' THEN
        RETURN NEW;
    END IF;
    
    RAISE LOG 'Re-evaluating pipeline rules for new message: % in conversation: %', 
        NEW.id, NEW.conversation_id;
    
    -- Get conversation information
    SELECT * INTO conversation_record 
    FROM conversations_crmecoup 
    WHERE id = NEW.conversation_id;
    
    IF NOT FOUND THEN
        RAISE LOG 'Conversation not found: %', NEW.conversation_id;
        RETURN NEW;
    END IF;
    
    -- Get contact information
    SELECT * INTO contact_record 
    FROM contacts_crmecoup 
    WHERE id = conversation_record.contact_id;
    
    -- Get channel information
    SELECT * INTO channel_record 
    FROM channels_crmecoup 
    WHERE id = conversation_record.channel_id;
    
    -- Check if there's already a deal for this conversation
    SELECT * INTO existing_deal
    FROM deals_crmecoup 
    WHERE conversation_id = NEW.conversation_id 
    ORDER BY created_at DESC
    LIMIT 1;
    
    -- If there's already a deal, check if we should move it to a different stage/pipeline
    IF FOUND THEN
        RAISE LOG 'Found existing deal: %, checking if rules suggest a move', existing_deal.id;
        
        -- Evaluate pipeline rules with the new message
        SELECT * INTO pipeline_result
        FROM evaluate_pipeline_rules(
            conversation_record.org_id,
            channel_record.type,
            channel_record.provider,
            NEW.body,
            contact_record.attributes_json,
            contact_record.phone
        ) LIMIT 1;
        
        -- If rules suggest a different pipeline or stage, update the deal
        IF pipeline_result.pipeline_id IS NOT NULL AND 
           (pipeline_result.pipeline_id != existing_deal.pipeline_id OR 
            (pipeline_result.stage_id IS NOT NULL AND pipeline_result.stage_id != existing_deal.stage_id)) THEN
            
            RAISE LOG 'Moving deal % to new pipeline/stage: pipeline=%, stage=%', 
                existing_deal.id, pipeline_result.pipeline_id, pipeline_result.stage_id;
            
            -- Update the deal
            UPDATE deals_crmecoup 
            SET 
                pipeline_id = pipeline_result.pipeline_id,
                stage_id = COALESCE(pipeline_result.stage_id, (
                    SELECT id FROM stages_crmecoup 
                    WHERE pipeline_id = pipeline_result.pipeline_id 
                    AND org_id = conversation_record.org_id
                    ORDER BY position ASC 
                    LIMIT 1
                )),
                assignee_id = COALESCE(pipeline_result.assignee_id, existing_deal.assignee_id),
                updated_at = NOW()
            WHERE id = existing_deal.id;
            
            -- Log the move
            INSERT INTO activities_crmecoup (
                org_id,
                type,
                payload_json
            ) VALUES (
                conversation_record.org_id,
                'deal_moved_by_message_rule',
                jsonb_build_object(
                    'deal_id', existing_deal.id,
                    'conversation_id', NEW.conversation_id,
                    'message_id', NEW.id,
                    'message_body', LEFT(NEW.body, 100),
                    'rule_used', pipeline_result.rule_name,
                    'old_pipeline_id', existing_deal.pipeline_id,
                    'new_pipeline_id', pipeline_result.pipeline_id,
                    'old_stage_id', existing_deal.stage_id,
                    'new_stage_id', pipeline_result.stage_id
                )
            );
        ELSE
            RAISE LOG 'No rule changes needed for existing deal %', existing_deal.id;
        END IF;
    ELSE
        -- No existing deal - this shouldn't happen if conversation trigger worked,
        -- but let's log it without creating a duplicate
        RAISE LOG 'No existing deal found for conversation % - this may indicate a timing issue', NEW.conversation_id;
        
        -- Don't create a deal here - let the conversation trigger handle it
        -- This prevents race conditions between the two triggers
    END IF;
    
    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."reevaluate_pipeline_rules_on_message"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."replace_template_variables"("p_template_content" "text", "p_variables" "jsonb") RETURNS "text"
    LANGUAGE "plpgsql" IMMUTABLE
    AS $$
DECLARE
  result TEXT;
  var_key TEXT;
  var_value TEXT;
BEGIN
  result := p_template_content;

  -- Iterar sobre cada variável no JSON
  FOR var_key, var_value IN
    SELECT key, value::text
    FROM jsonb_each_text(p_variables)
  LOOP
    -- Substituir {{chave}} pelo valor
    -- Remove aspas do valor JSON se existirem
    var_value := trim(both '"' from var_value);
    result := replace(result, '{{' || var_key || '}}', var_value);
  END LOOP;

  RETURN result;
END;
$$;


ALTER FUNCTION "public"."replace_template_variables"("p_template_content" "text", "p_variables" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."replace_template_variables"("p_template_content" "text", "p_variables" "jsonb") IS 'Substitui variáveis {{nome}} no template pelos valores do JSON';



CREATE OR REPLACE FUNCTION "public"."reprocess_real_messages_automation"("p_org_id" "uuid", "p_limit" integer DEFAULT 10) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_message RECORD;
  v_contact RECORD;
  v_channel RECORD;
  v_conversation RECORD;
  v_processed_count INTEGER := 0;
  v_result JSONB;
BEGIN
  -- Buscar mensagens reais que não foram processadas
  FOR v_message IN
    SELECT 
      m.id,
      m.conversation_id,
      m.direction,
      m.body,
      m.media_url,
      m.media_type,
      m.created_at,
      m.contact_id,
      m.org_id
    FROM messages_crmecoup m
    WHERE m.org_id = p_org_id
      AND m.direction = 'in'
      AND m.provider_message_id IS NOT NULL
      AND m.provider_message_id NOT LIKE 'test_%'
      AND NOT EXISTS (
        SELECT 1 
        FROM automation_executions_crmecoup ae 
        WHERE ae.trigger_data->>'message_id' = m.id::text
      )
    ORDER BY m.created_at DESC
    LIMIT p_limit
  LOOP
    -- Buscar dados do contato
    IF v_message.contact_id IS NOT NULL THEN
      SELECT * INTO v_contact
      FROM contacts_crmecoup
      WHERE id = v_message.contact_id;
    END IF;

    -- Buscar dados da conversa para obter channel_id
    SELECT * INTO v_conversation
    FROM conversations_crmecoup
    WHERE id = v_message.conversation_id;

    -- Buscar dados do canal usando channel_id da conversa
    IF v_conversation.channel_id IS NOT NULL THEN
      SELECT * INTO v_channel
      FROM channels_crmecoup
      WHERE id = v_conversation.channel_id;
    END IF;

    -- Disparar automações
    PERFORM trigger_automation(
      'new_message',
      v_message.org_id,
      jsonb_build_object(
        'message_id', v_message.id,
        'conversation_id', v_message.conversation_id,
        'body', v_message.body,
        'media_url', v_message.media_url,
        'media_type', v_message.media_type,
        'timestamp', v_message.created_at
      ),
      jsonb_build_object(
        'message', row_to_json(v_message),
        'contact', row_to_json(v_contact),
        'conversation', row_to_json(v_conversation),
        'channel', row_to_json(v_channel)
      )
    );

    v_processed_count := v_processed_count + 1;
  END LOOP;

  -- Retornar resultado
  v_result := jsonb_build_object(
    'processed_count', v_processed_count,
    'success', true,
    'message', 'Mensagens reais reprocessadas com sucesso'
  );

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."reprocess_real_messages_automation"("p_org_id" "uuid", "p_limit" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."request_handover_to_human"("p_conversation_id" "uuid", "p_reason" "text" DEFAULT 'Cliente solicitou atendimento humano'::"text") RETURNS TABLE("success" boolean, "message" "text", "conversation_id" "uuid")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'auth', 'pg_temp'
    AS $$
DECLARE
  current_ai_status BOOLEAN;
BEGIN
  -- SEC (classe #260/#261): caller precisa ter acesso à org do recurso.
  IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.conversations_crmecoup WHERE id = p_conversation_id AND NOT user_has_org_access_crmecoup(auth.uid(), org_id)) THEN
    RAISE EXCEPTION 'forbidden: no access to resource org' USING ERRCODE = '42501';
  END IF;
  -- Verificar status atual
  SELECT is_ai_enabled INTO current_ai_status
  FROM conversations_crmecoup
  WHERE id = p_conversation_id;

  IF current_ai_status IS NULL THEN
    RETURN QUERY SELECT false, 'Conversa não encontrada', p_conversation_id;
    RETURN;
  END IF;

  IF current_ai_status = false THEN
    RETURN QUERY SELECT false, 'Conversa já está em modo manual', p_conversation_id;
    RETURN;
  END IF;

  -- Fazer handover
  UPDATE conversations_crmecoup
  SET
    is_ai_enabled = false,
    handover_reason = p_reason,
    handed_over_at = NOW(),
    handed_over_by = NULL -- AI solicitou
  WHERE id = p_conversation_id;

  -- TODO: Aqui poderia disparar notificação para agentes disponíveis
  -- via webhook ou sistema de notificações

  RETURN QUERY SELECT true, 'Handover realizado com sucesso', p_conversation_id;
END;
$$;


ALTER FUNCTION "public"."request_handover_to_human"("p_conversation_id" "uuid", "p_reason" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."request_handover_to_human"("p_conversation_id" "uuid", "p_reason" "text") IS 'Transfere conversa de AI para atendimento humano';



CREATE OR REPLACE FUNCTION "public"."resolve_agent_config"("p_org_id" "uuid", "p_agent_name" "text") RETURNS TABLE("agent_id" "uuid", "agent_name" "text", "display_name" "text", "system_prompt" "text", "model" "text", "temperature" numeric, "max_tokens" integer, "all_tools" "text"[], "inherited_from_agents" "text"[])
    LANGUAGE "plpgsql"
    AS $$
DECLARE
  v_agent RECORD;
  v_all_tools TEXT[] := '{}';
  v_inherited_tools TEXT[];
  v_secondary_agent TEXT;
  v_inherited_from TEXT[] := '{}';
BEGIN
  SELECT * INTO v_agent
  FROM ai_agents_crmecoup a
  WHERE a.org_id = p_org_id AND a.agent_name = p_agent_name;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agent % not found for org %', p_agent_name, p_org_id;
  END IF;

  v_all_tools := COALESCE(v_agent.enabled_tools, '{}'::text[]);

  IF v_agent.agent_type = 'primary' AND array_length(v_agent.inherits_from, 1) > 0 THEN
    FOREACH v_secondary_agent IN ARRAY v_agent.inherits_from
    LOOP
      SELECT a.enabled_tools INTO v_inherited_tools
      FROM ai_agents_crmecoup a
      WHERE a.org_id = p_org_id AND a.agent_name = v_secondary_agent;
      IF FOUND THEN
        v_all_tools := ARRAY(
          SELECT DISTINCT unnest(v_all_tools || COALESCE(v_inherited_tools, '{}'::text[]))
        );
        v_inherited_from := v_inherited_from || v_secondary_agent;
      END IF;
    END LOOP;
  END IF;

  RETURN QUERY SELECT
    v_agent.id,
    v_agent.agent_name,
    v_agent.display_name,
    build_system_prompt(
      v_agent.agent_role, v_agent.agent_persona,
      v_agent.agent_skills, v_agent.agent_constraints,
      v_agent.system_prompt
    ),
    v_agent.model,
    v_agent.temperature,
    v_agent.max_tokens,
    v_all_tools,
    v_inherited_from;
END;
$$;


ALTER FUNCTION "public"."resolve_agent_config"("p_org_id" "uuid", "p_agent_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."resolve_agent_tools"("p_org_id" "uuid", "p_agent_name" "text", "p_enabled_tools" "text"[] DEFAULT NULL::"text"[]) RETURNS TABLE("tool_name" "text", "tool_description" "text", "tool_parameters_schema" "jsonb", "tool_category" "text", "source_agent" "text", "is_custom" boolean)
    LANGUAGE "plpgsql"
    AS $$
DECLARE
  v_agent_tools          TEXT[];
  v_inherited_agent_name TEXT;
BEGIN
  -- 1. Carregar enabled_tools do agente (ou usar override de parametro)
  SELECT a.enabled_tools INTO v_agent_tools
  FROM ai_agents_crmecoup a
  WHERE a.org_id = p_org_id AND a.agent_name = p_agent_name;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF p_enabled_tools IS NOT NULL THEN
    v_agent_tools := p_enabled_tools;
  END IF;

  -- Early return: array VAZIO = agente explicitamente sem tools (zero prompt-injection)
  -- NULL = sem restrição (todas as tools disponíveis — compat com agentes antigos)
  -- Fase 75-03 fix: só retorna vazio se NÃO houver herança. Com herança, segue para o
  -- LOOP de tools herdadas mesmo sem tools próprias (o caso de uso central da herança).
  IF v_agent_tools = '{}' THEN
    IF NOT EXISTS (
      SELECT 1 FROM ai_agent_inheritance_crmecoup
      WHERE org_id = p_org_id AND primary_agent_name = p_agent_name
    ) THEN
      RETURN;
    END IF;
  END IF;

  -- 2. SYSTEM TOOLS (per-org + globais) com override aplicado
  --    LEFT JOIN em ai_tool_org_overrides_crmecoup:
  --    - COALESCE(override.description, global.description)
  --    - COALESCE(override.parameters_schema, global.parameters_schema)
  --    - Filtra is_disabled=true (tool desativada para essa org)
  RETURN QUERY
  SELECT
    t.name,
    COALESCE(o.description_override, t.description)           AS tool_description,
    COALESCE(o.parameters_schema_override, t.parameters_schema) AS tool_parameters_schema,
    t.category,
    'self'::TEXT,
    false
  FROM ai_tools_crmecoup t
  LEFT JOIN ai_tool_org_overrides_crmecoup o
    ON o.org_id = p_org_id AND o.tool_name = t.name
  WHERE (t.org_id = p_org_id OR t.org_id IS NULL)
    AND t.is_active = true
    AND COALESCE(o.is_disabled, false) = false
    AND (v_agent_tools IS NULL OR t.name = ANY(v_agent_tools));

  -- 3. CUSTOM TOOLS (so per-org, sem override — customizacao ja e per-org)
  RETURN QUERY
  SELECT
    ct.name,
    ct.description::TEXT,
    ct.input_schema,
    ct.category,
    'self'::TEXT,
    true
  FROM custom_ai_tools_crmecoup ct
  WHERE ct.org_id = p_org_id
    AND ct.is_active = true
    AND (v_agent_tools IS NULL OR ct.name = ANY(v_agent_tools));

  -- 4. TOOLS HERDADAS de secondary agents
  FOR v_inherited_agent_name IN
    SELECT secondary_agent_name
    FROM ai_agent_inheritance_crmecoup
    WHERE org_id = p_org_id AND primary_agent_name = p_agent_name
  LOOP
    -- System tools herdadas (com override)
    RETURN QUERY
    SELECT
      t.name,
      COALESCE(o.description_override, t.description)            AS tool_description,
      COALESCE(o.parameters_schema_override, t.parameters_schema) AS tool_parameters_schema,
      t.category,
      v_inherited_agent_name::TEXT,
      false
    FROM ai_tools_crmecoup t
    LEFT JOIN ai_tool_org_overrides_crmecoup o
      ON o.org_id = p_org_id AND o.tool_name = t.name
    WHERE (t.org_id = p_org_id OR t.org_id IS NULL)
      AND t.is_active = true
      AND COALESCE(o.is_disabled, false) = false
      AND t.name = ANY(
        SELECT unnest(sa.enabled_tools)
        FROM ai_agents_crmecoup sa
        WHERE sa.org_id = p_org_id AND sa.agent_name = v_inherited_agent_name
      );

    -- Custom tools herdadas
    RETURN QUERY
    SELECT
      ct.name,
      ct.description::TEXT,
      ct.input_schema,
      ct.category,
      v_inherited_agent_name::TEXT,
      true
    FROM custom_ai_tools_crmecoup ct
    WHERE ct.org_id = p_org_id
      AND ct.is_active = true
      AND ct.name = ANY(
        SELECT unnest(sa.enabled_tools)
        FROM ai_agents_crmecoup sa
        WHERE sa.org_id = p_org_id AND sa.agent_name = v_inherited_agent_name
      );
  END LOOP;
END;
$$;


ALTER FUNCTION "public"."resolve_agent_tools"("p_org_id" "uuid", "p_agent_name" "text", "p_enabled_tools" "text"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."resolve_agent_tools"("p_org_id" "uuid", "p_agent_name" "text", "p_enabled_tools" "text"[]) IS 'Resolve tools disponíveis para um agente, aplicando overrides per-org.
   Semântica: enabled_tools={} → ZERO tools (early return seguro);
              enabled_tools IS NULL → todas as tools disponíveis (compat legada).
   Introduzido em fase 46-02, semântica zero-tools corrigida em fase 68-05.';



CREATE OR REPLACE FUNCTION "public"."resolve_api_key"("p_key_hash" "text") RETURNS TABLE("org_id" "uuid", "scopes" "text"[])
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF (current_setting('request.jwt.claims', true)::json ->> 'role') <> 'service_role' THEN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  END IF;
  UPDATE api_keys_crmecoup SET last_used_at = now() WHERE key_hash = p_key_hash AND is_active;
  RETURN QUERY SELECT k.org_id, k.scopes FROM api_keys_crmecoup k WHERE k.key_hash = p_key_hash AND k.is_active;
END; $$;


ALTER FUNCTION "public"."resolve_api_key"("p_key_hash" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."resume_ai_conversation"("p_conversation_id" "uuid", "p_user_id" "uuid") RETURNS TABLE("success" boolean, "message" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_org_id uuid;
  current_ai_status BOOLEAN;
BEGIN
  SELECT org_id, is_ai_enabled INTO v_org_id, current_ai_status
  FROM conversations_crmecoup
  WHERE id = p_conversation_id;

  IF v_org_id IS NULL THEN
    RETURN QUERY SELECT false, 'Conversa não encontrada';
    RETURN;
  END IF;

  -- Guard: authenticated so na propria org; service_role (auth.uid() NULL) e own-org passam.
  IF auth.uid() IS NOT NULL AND NOT public.user_has_org_access_crmecoup(auth.uid(), v_org_id) THEN
    RAISE EXCEPTION 'forbidden: no access to conversation org' USING ERRCODE = '42501';
  END IF;

  IF current_ai_status = true THEN
    RETURN QUERY SELECT false, 'Conversa já está em modo AI';
    RETURN;
  END IF;

  UPDATE conversations_crmecoup
  SET
    is_ai_enabled = true,
    handover_reason = NULL,
    handed_over_at = NULL,
    handed_over_by = NULL
  WHERE id = p_conversation_id;

  RETURN QUERY SELECT true, 'Conversa retomada pela AI';
END;
$$;


ALTER FUNCTION "public"."resume_ai_conversation"("p_conversation_id" "uuid", "p_user_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."resume_ai_conversation"("p_conversation_id" "uuid", "p_user_id" "uuid") IS 'Retorna conversa para modo AI após atendimento humano';



CREATE OR REPLACE FUNCTION "public"."resume_paused_executions"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_exec RECORD;
  v_count int := 0;
  v_trigger_data jsonb;
  v_is_timeout boolean;
BEGIN
  FOR v_exec IN
    SELECT id, automation_id, current_node_id, context_snapshot,
           awaiting_answer_node_id, awaiting_contact_id
    FROM automation_executions_crmecoup
    WHERE status = 'paused'
      AND resume_at IS NOT NULL
      AND resume_at <= now()
      AND current_node_id IS NOT NULL
    ORDER BY resume_at ASC
    LIMIT 50
    FOR UPDATE SKIP LOCKED  -- pega só o que ninguém mais segura
  LOOP
    -- Marcar como running ANTES de disparar, pra evitar double-fire
    -- se o cron reentrar enquanto o executor ainda nao respondeu.
    -- Limpa awaiting flags ja que esta retomando (timeout sem
    -- resposta nesse caso).
    UPDATE automation_executions_crmecoup
    SET status = 'running',
        resume_at = NULL,
        awaiting_answer_node_id = NULL,
        awaiting_contact_id = NULL
    WHERE id = v_exec.id
      AND status = 'paused'; -- guard contra race

    IF NOT FOUND THEN
      -- Outro ciclo ja pegou esta execucao; pula.
      CONTINUE;
    END IF;

    -- Se a execucao estava aguardando resposta (ai_question) e
    -- chegou aqui, é porque o contato não respondeu no timeout.
    -- Sinaliza pro executor seguir pelo handle 'timeout'.
    v_is_timeout := v_exec.awaiting_answer_node_id IS NOT NULL;

    v_trigger_data := jsonb_build_object(
      'resume_from_node_id', v_exec.current_node_id,
      'resumed', true
    );

    IF v_is_timeout THEN
      v_trigger_data := v_trigger_data || jsonb_build_object(
        'timeout_no_answer', true,
        'awaiting_node_id', v_exec.awaiting_answer_node_id
      );
    END IF;

    -- Dispara executor com resume_from_node_id no trigger_data.
    -- trigger_data e jsonb livre; executor le a chave opcional.
    BEGIN
      PERFORM call_automation_executor_simple(
        v_exec.automation_id,
        v_exec.id,
        v_trigger_data,
        COALESCE(v_exec.context_snapshot, '{}'::jsonb)
      );
      v_count := v_count + 1;
    EXCEPTION WHEN OTHERS THEN
      -- Se falhar em disparar o HTTP, marca execucao como failed
      -- pra nao deixar orfa em 'running' pra sempre.
      UPDATE automation_executions_crmecoup
      SET status = 'failed',
          error_message = 'resume_paused_executions failed: ' || SQLERRM,
          completed_at = now()
      WHERE id = v_exec.id;
      RAISE WARNING 'resume_paused_executions: failed to resume % (%)',
        v_exec.id, SQLERRM;
    END;
  END LOOP;

  RETURN jsonb_build_object('resumed', v_count, 'ts', now());
END;
$$;


ALTER FUNCTION "public"."resume_paused_executions"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."resume_paused_executions"() IS 'Chamada pelo pg_cron (1x/min) pra retomar execucoes em paused cujo resume_at ja passou. SELECT principal usa FOR UPDATE SKIP LOCKED pra evitar double-fire entre invocacoes concorrentes (Fase 28-01). Marca status=running e limpa awaiting flags antes de disparar HTTP. Se awaiting_answer_node_id estava setado, sinaliza timeout_no_answer:true no trigger_data pro executor seguir pelo handle timeout.';



CREATE OR REPLACE FUNCTION "public"."retry_failed_boost_leads"("p_boost_id" "uuid", "p_max_attempts" integer DEFAULT 3) RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_count INT := 0;
BEGIN
  WITH eligible AS (
    SELECT id, attempts
    FROM boost_leads_crmecoup
    WHERE boost_id = p_boost_id
      AND status = 'failed'
      AND attempts < p_max_attempts
      AND (
        next_retry_at IS NULL
        OR next_retry_at <= NOW()
      )
  ),
  updated AS (
    UPDATE boost_leads_crmecoup bl
    SET
      status = 'pending',
      error_message = NULL,
      processed_at = NULL,
      attempts = bl.attempts,
      next_retry_at = NOW() + (bl.attempts * INTERVAL '2 minutes')
    FROM eligible e
    WHERE bl.id = e.id
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_count FROM updated;

  RETURN v_count;
END;
$$;


ALTER FUNCTION "public"."retry_failed_boost_leads"("p_boost_id" "uuid", "p_max_attempts" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."retry_failed_campaign_messages"("p_campaign_id" "uuid", "p_max_attempts" integer DEFAULT 3) RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_count INT := 0;
BEGIN
  WITH eligible AS (
    SELECT id,
           COALESCE((metadata_json->>'campaign_attempts')::INT, 0) AS attempts
    FROM messages_crmecoup
    WHERE campaign_id = p_campaign_id
      AND status = 'failed'
      AND COALESCE((metadata_json->>'campaign_attempts')::INT, 0) < p_max_attempts
      AND (
        metadata_json->>'campaign_next_retry_at' IS NULL
        OR (metadata_json->>'campaign_next_retry_at')::TIMESTAMPTZ <= NOW()
      )
  ),
  updated AS (
    UPDATE messages_crmecoup m
    SET
      status = 'queued',
      error_json = NULL,
      metadata_json = COALESCE(m.metadata_json, '{}'::jsonb)
        || jsonb_build_object(
             'campaign_attempts', e.attempts,
             'campaign_next_retry_at', (NOW() + (e.attempts * INTERVAL '2 minutes'))::TEXT
           )
    FROM eligible e
    WHERE m.id = e.id
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_count FROM updated;

  RETURN v_count;
END;
$$;


ALTER FUNCTION "public"."retry_failed_campaign_messages"("p_campaign_id" "uuid", "p_max_attempts" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."retry_stuck_executions"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  o RECORD;
  v_exec RECORD;
  v_max_retries int := 5;
  total_retried bigint := 0;
  total_failed bigint := 0;
  per_org jsonb := '{}'::jsonb;
  org_retried bigint;
  org_failed bigint;
  v_tmp bigint;
BEGIN
  FOR o IN
    SELECT id FROM organizations_crmecoup
    WHERE billing_status IS DISTINCT FROM 'canceled'
  LOOP
    org_retried := 0;
    org_failed := 0;

    -- Pendings com >2min e <max retries — provavelmente vitimas de 503 transitorio
    FOR v_exec IN
      SELECT id, automation_id, trigger_data, context_data, retry_count
        FROM automation_executions_crmecoup
       WHERE org_id = o.id
         AND status = 'pending'
         AND started_at < now() - interval '2 minutes'
         AND retry_count < v_max_retries
       ORDER BY started_at
       LIMIT 50
       FOR UPDATE SKIP LOCKED
    LOOP
      UPDATE automation_executions_crmecoup
         SET retry_count = retry_count + 1, last_retry_at = now()
       WHERE id = v_exec.id
         AND org_id = o.id;

      BEGIN
        PERFORM call_automation_executor_simple(
          v_exec.automation_id,
          v_exec.id,
          coalesce(v_exec.trigger_data, '{}'::jsonb),
          coalesce(v_exec.context_data, '{}'::jsonb)
        );
        org_retried := org_retried + 1;
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING '[retry_stuck_executions] retry failed for % (org=%): %', v_exec.id, o.id, SQLERRM;
      END;
    END LOOP;

    -- Marca pendings que esgotaram retries como failed
    UPDATE automation_executions_crmecoup
       SET status = 'failed',
           error_message = coalesce(error_message, '') ||
             format('[retry_stuck_executions] gave up after %s retries', retry_count),
           completed_at = now()
     WHERE org_id = o.id
       AND status = 'pending'
       AND started_at < now() - interval '15 minutes'
       AND retry_count >= v_max_retries;
    GET DIAGNOSTICS org_failed = ROW_COUNT;

    -- Fase 85 Onda 5: 'running' órfãos (resume disparou mas o edge nunca respondeu). Re-pausa
    -- pra o resume_paused_executions redisparar. Só toca 'running' parado há >10min (execução
    -- real termina em segundos), com current_node_id (garantido pós-resume) e <max retries.
    FOR v_exec IN
      SELECT id, retry_count
        FROM automation_executions_crmecoup
       WHERE org_id = o.id
         AND status = 'running'
         AND current_node_id IS NOT NULL
         AND coalesce(last_retry_at, started_at) < now() - interval '10 minutes'
         AND retry_count < v_max_retries
       ORDER BY started_at
       LIMIT 50
       FOR UPDATE SKIP LOCKED
    LOOP
      UPDATE automation_executions_crmecoup
         SET status = 'paused',
             resume_at = now(),
             retry_count = retry_count + 1,
             last_retry_at = now()
       WHERE id = v_exec.id
         AND org_id = o.id
         AND status = 'running';
      org_retried := org_retried + 1;
    END LOOP;

    -- 'running' que esgotou retries -> failed (não fica órfão eterno)
    UPDATE automation_executions_crmecoup
       SET status = 'failed',
           error_message = coalesce(error_message, '') ||
             '[retry_stuck_executions] running orfao apos max retries',
           completed_at = now()
     WHERE org_id = o.id
       AND status = 'running'
       AND current_node_id IS NOT NULL
       AND coalesce(last_retry_at, started_at) < now() - interval '30 minutes'
       AND retry_count >= v_max_retries;
    GET DIAGNOSTICS v_tmp = ROW_COUNT;
    org_failed := org_failed + v_tmp;

    IF org_retried > 0 OR org_failed > 0 THEN
      per_org := per_org || jsonb_build_object(
        o.id::text,
        jsonb_build_object('retried', org_retried, 'failed', org_failed)
      );
      total_retried := total_retried + org_retried;
      total_failed := total_failed + org_failed;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'retried', total_retried,
    'failed', total_failed,
    'per_org', per_org,
    'ts', now()
  );
END;
$$;


ALTER FUNCTION "public"."retry_stuck_executions"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."retry_stuck_executions"() IS 'Fase 28-06: re-dispara execuções pending stuck por 503 transitório. Max 5 tentativas com 2min de espaçamento. Após 15min vira failed.';



CREATE OR REPLACE FUNCTION "public"."return_to_ai"("p_conversation_id" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_org_id UUID;
BEGIN
  -- SEC (classe #260/#261): caller precisa ter acesso à org do recurso.
  IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.conversations_crmecoup WHERE id = p_conversation_id AND NOT user_has_org_access_crmecoup(auth.uid(), org_id)) THEN
    RAISE EXCEPTION 'forbidden: no access to resource org' USING ERRCODE = '42501';
  END IF;
  UPDATE conversations_crmecoup
     SET is_ai_enabled = true,
         assignee_id = NULL,
         handover_reason = NULL,
         handed_over_at = NULL,
         handed_over_by = NULL,
         temporarily_ai_due_to_no_attendant = false
   WHERE id = p_conversation_id
   RETURNING org_id INTO v_org_id;

  RETURN v_org_id IS NOT NULL;
END;
$$;


ALTER FUNCTION "public"."return_to_ai"("p_conversation_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."return_to_ai"("p_conversation_id" "uuid") IS 'Devolve conversa para IA: zera assignee_id, handover_reason, handed_over_at, handed_over_by e re-habilita is_ai_enabled. Diferente de resume_ai_conversation: tambem limpa assignee_id (resume_ai_conversation nao zerava o assignee).';



CREATE OR REPLACE FUNCTION "public"."revert_automation_version"("p_automation_id" "uuid", "p_version" integer) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE v_graph JSONB; v_org UUID;
BEGIN
  SELECT org_id INTO v_org FROM automations_crmecoup WHERE id = p_automation_id;
  IF v_org IS NULL THEN RAISE EXCEPTION 'automation not found'; END IF;
  IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  SELECT graph INTO v_graph FROM automation_versions_crmecoup
    WHERE automation_id = p_automation_id AND version = p_version;
  IF v_graph IS NULL THEN RAISE EXCEPTION 'version % not found', p_version; END IF;

  DELETE FROM automation_edges_crmecoup WHERE automation_id = p_automation_id;
  DELETE FROM automation_nodes_crmecoup WHERE automation_id = p_automation_id;

  INSERT INTO automation_nodes_crmecoup (id, automation_id, node_type, node_subtype, label, config, position_x, position_y, created_at, updated_at)
  SELECT (n->>'id')::uuid, p_automation_id, n->>'node_type', n->>'node_subtype', n->>'label',
         COALESCE(n->'config','{}'::jsonb), (n->>'position_x')::real, (n->>'position_y')::real, now(), now()
  FROM jsonb_array_elements(COALESCE(v_graph->'nodes','[]'::jsonb)) n;

  INSERT INTO automation_edges_crmecoup (id, automation_id, source_node_id, target_node_id, source_handle, target_handle, condition_type, label, created_at)
  SELECT (e->>'id')::uuid, p_automation_id, (e->>'source_node_id')::uuid, (e->>'target_node_id')::uuid,
         e->>'source_handle', e->>'target_handle', e->>'condition_type', e->>'label', now()
  FROM jsonb_array_elements(COALESCE(v_graph->'edges','[]'::jsonb)) e;
END; $$;


ALTER FUNCTION "public"."revert_automation_version"("p_automation_id" "uuid", "p_version" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."rmp_set_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$;


ALTER FUNCTION "public"."rmp_set_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."role_permission_manageable_crmecoup"("p_role_id" "uuid", "p_uid" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles_crmecoup r
    WHERE r.id = p_role_id
      AND r.is_system = false
      AND r.org_id IS NOT NULL
      AND public.user_has_permission_crmecoup(p_uid, r.org_id, 'settings.users')
  );
$$;


ALTER FUNCTION "public"."role_permission_manageable_crmecoup"("p_role_id" "uuid", "p_uid" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."role_permission_visible_crmecoup"("p_role_id" "uuid", "p_uid" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles_crmecoup r
    WHERE r.id = p_role_id
      AND (
        r.is_system = true
        OR public.user_has_org_access_crmecoup(p_uid, r.org_id)
      )
  );
$$;


ALTER FUNCTION "public"."role_permission_visible_crmecoup"("p_role_id" "uuid", "p_uid" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."schedule_automation_cron"("p_automation_id" "uuid", "p_cron" "text") RETURNS bigint
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'cron', 'pg_temp'
    AS $$
DECLARE
  v_job_name text;
  v_job_id bigint;
  v_command text;
BEGIN
  v_job_name := 'automation_' || p_automation_id::text;

  -- Comando: chama trigger_automation com org_id resolvido da propria tabela.
  -- Usamos format() com %L para escape seguro dos uuids literais.
  v_command := format(
    'SELECT trigger_automation(''scheduled'', org_id, ' ||
    'jsonb_build_object(''automation_id'', %L::uuid, ''scheduled_time'', NOW()), ' ||
    '''{}''::jsonb) FROM automations_crmecoup WHERE id = %L::uuid',
    p_automation_id, p_automation_id
  );

  -- Remove job anterior se existir (evita duplicacao em UPDATE)
  PERFORM cron.unschedule(v_job_name) WHERE EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = v_job_name
  );

  -- Schedule novo
  v_job_id := cron.schedule(v_job_name, p_cron, v_command);
  RETURN v_job_id;
END;
$$;


ALTER FUNCTION "public"."schedule_automation_cron"("p_automation_id" "uuid", "p_cron" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."search_contacts"("p_org_id" "uuid", "p_search" "text" DEFAULT NULL::"text", "p_limit" integer DEFAULT 50, "p_offset" integer DEFAULT 0, "p_tag_ids" "uuid"[] DEFAULT NULL::"uuid"[], "p_source" "text" DEFAULT NULL::"text", "p_created_after" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_created_before" timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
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


ALTER FUNCTION "public"."search_contacts"("p_org_id" "uuid", "p_search" "text", "p_limit" integer, "p_offset" integer, "p_tag_ids" "uuid"[], "p_source" "text", "p_created_after" timestamp with time zone, "p_created_before" timestamp with time zone) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."search_contacts"("p_org_id" "uuid", "p_search" "text", "p_limit" integer, "p_offset" integer, "p_tag_ids" "uuid"[], "p_source" "text", "p_created_after" timestamp with time zone, "p_created_before" timestamp with time zone) IS 'Fase 72-01 (hardening 72-05): busca paginada com trigram. Guard por JWT claim role=service_role OU authenticated com acesso a org. anon sempre recebe 42501.';



CREATE OR REPLACE FUNCTION "public"."search_conversations"("p_query" "text", "p_channel_id" "uuid" DEFAULT NULL::"uuid", "p_date_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_date_to" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_limit" integer DEFAULT 30, "p_offset" integer DEFAULT 0) RETURNS TABLE("message_id" "uuid", "conversation_id" "uuid", "contact_id" "uuid", "contact_name" "text", "channel_id" "uuid", "body" "text", "snippet" "text", "direction" "text", "created_at" timestamp with time zone, "rank" real)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  WITH org AS (SELECT public.get_current_org_id() AS oid),
  conv_channels AS (
    SELECT cv.id AS conversation_id, cv.channel_id, cv.contact_id
    FROM conversations_crmecoup cv
    CROSS JOIN org
    WHERE cv.org_id = org.oid
      AND cv.deleted_at IS NULL
  ),
  body_matches AS (
    SELECT
      m.id              AS message_id,
      m.conversation_id AS conversation_id,
      m.contact_id      AS contact_id,
      c.name            AS contact_name,
      cc.channel_id     AS channel_id,
      m.body            AS body,
      ts_headline('portuguese', coalesce(m.body, ''),
                  websearch_to_tsquery('portuguese', p_query),
                  'MaxFragments=1, MaxWords=12, MinWords=4, StartSel=<<, StopSel=>>') AS snippet,
      m.direction       AS direction,
      m.created_at      AS created_at,
      ts_rank(m.body_tsv, websearch_to_tsquery('portuguese', p_query)) AS rank
    FROM public.messages_crmecoup m
    CROSS JOIN org
    JOIN conv_channels cc ON cc.conversation_id = m.conversation_id
    LEFT JOIN public.contacts_crmecoup c ON c.id = m.contact_id
    WHERE p_query IS NOT NULL AND length(trim(p_query)) > 0
      AND m.org_id = org.oid
      AND m.private IS NOT TRUE
      AND m.body_tsv @@ websearch_to_tsquery('portuguese', p_query)
      AND (p_channel_id IS NULL OR cc.channel_id = p_channel_id)
      AND (p_date_from IS NULL OR m.created_at >= p_date_from)
      AND (p_date_to   IS NULL OR m.created_at <= p_date_to)
  ),
  name_matches AS (
    SELECT DISTINCT ON (cc.conversation_id)
      lm.id              AS message_id,
      cc.conversation_id AS conversation_id,
      cc.contact_id      AS contact_id,
      c.name             AS contact_name,
      cc.channel_id      AS channel_id,
      lm.body            AS body,
      NULL::text         AS snippet,
      lm.direction       AS direction,
      coalesce(lm.created_at, now()) AS created_at,
      0.0::real          AS rank
    FROM conv_channels cc
    CROSS JOIN org
    JOIN public.contacts_crmecoup c ON c.id = cc.contact_id
    LEFT JOIN LATERAL (
      SELECT m2.id, m2.body, m2.direction, m2.created_at
      FROM public.messages_crmecoup m2
      WHERE m2.conversation_id = cc.conversation_id
        AND m2.private IS NOT TRUE
      ORDER BY m2.created_at DESC
      LIMIT 1
    ) lm ON true
    WHERE p_query IS NOT NULL AND length(trim(p_query)) > 0
      AND c.name ILIKE '%' || p_query || '%'
      AND (p_channel_id IS NULL OR cc.channel_id = p_channel_id)
      AND NOT EXISTS (
        SELECT 1 FROM body_matches bm WHERE bm.conversation_id = cc.conversation_id
      )
    ORDER BY cc.conversation_id, lm.created_at DESC
  )
  SELECT message_id, conversation_id, contact_id, contact_name, channel_id,
         body, snippet, direction, created_at, rank
  FROM (
    SELECT * FROM body_matches
    UNION ALL
    SELECT * FROM name_matches
  ) u
  ORDER BY rank DESC, created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 100)
  OFFSET GREATEST(p_offset, 0);
$$;


ALTER FUNCTION "public"."search_conversations"("p_query" "text", "p_channel_id" "uuid", "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_limit" integer, "p_offset" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."search_conversations"("p_query" "text", "p_channel_id" "uuid", "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_limit" integer, "p_offset" integer) IS 'Fase 70-01: busca full-text (portuguese) em messages_crmecoup da org atual (get_current_org_id). Filtros opcionais canal/data. Retorna trecho via ts_headline. Exclui notas privadas.';



CREATE OR REPLACE FUNCTION "public"."search_knowledge_base"("query_embedding" "public"."vector", "match_threshold" double precision DEFAULT 0.7, "match_count" integer DEFAULT 5, "filter_org_id" "uuid" DEFAULT NULL::"uuid", "filter_embedding_model" "text" DEFAULT NULL::"text") RETURNS TABLE("id" "uuid", "title" "text", "content" "text", "similarity" double precision, "metadata_json" "jsonb")
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  RETURN QUERY
  SELECT kb.id, kb.title, kb.content,
    1 - (kb.embedding <=> query_embedding) AS similarity,
    kb.metadata_json
  FROM knowledge_base_crmecoup kb
  WHERE (filter_org_id IS NULL OR kb.org_id = filter_org_id)
    AND (filter_embedding_model IS NULL OR kb.embedding_model = filter_embedding_model)
    AND 1 - (kb.embedding <=> query_embedding) > match_threshold
  ORDER BY kb.embedding <=> query_embedding
  LIMIT match_count;
END; $$;


ALTER FUNCTION "public"."search_knowledge_base"("query_embedding" "public"."vector", "match_threshold" double precision, "match_count" integer, "filter_org_id" "uuid", "filter_embedding_model" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_current_org_id"("org_id_param" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  -- Super admins podem acessar qualquer organização
  IF NOT user_has_org_access_crmecoup(auth.uid(), org_id_param)
     AND NOT is_super_admin_crmecoup(auth.uid()) THEN
    RAISE EXCEPTION 'User does not have access to organization';
  END IF;

  INSERT INTO user_context_crmecoup (user_id, current_org_id, updated_at)
  VALUES (auth.uid(), org_id_param, NOW())
  ON CONFLICT (user_id)
  DO UPDATE SET
    current_org_id = org_id_param,
    updated_at = NOW();
END;
$$;


ALTER FUNCTION "public"."set_current_org_id"("org_id_param" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."set_current_org_id"("org_id_param" "uuid") IS 'Define a organização ativa para o usuário. Persiste no banco de dados.';



CREATE OR REPLACE FUNCTION "public"."set_task_completed_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  IF NEW.status = 'completed' AND OLD.status != 'completed' THEN
    NEW.completed_at := NOW();
  END IF;

  IF NEW.status != 'completed' THEN
    NEW.completed_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."set_task_completed_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."setup_initial_crm_data"("org_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    AS $$
DECLARE
    pipeline_id uuid;
    stage1_id uuid;
    stage2_id uuid;
    stage3_id uuid;
    stage4_id uuid;
    contact1_id uuid;
    contact2_id uuid;
BEGIN
    -- Create default pipeline
    INSERT INTO pipelines_crmecoup (name, is_default, org_id)
    VALUES ('Pipeline Principal', true, org_id)
    RETURNING id INTO pipeline_id;
    
    -- Create default stages and get their IDs
    INSERT INTO stages_crmecoup (name, position, org_id, pipeline_id)
    VALUES ('Leads', 0, org_id, pipeline_id)
    RETURNING id INTO stage1_id;
    
    INSERT INTO stages_crmecoup (name, position, org_id, pipeline_id)
    VALUES ('Qualificação', 1, org_id, pipeline_id)
    RETURNING id INTO stage2_id;
    
    INSERT INTO stages_crmecoup (name, position, org_id, pipeline_id)
    VALUES ('Proposta', 2, org_id, pipeline_id)
    RETURNING id INTO stage3_id;
    
    INSERT INTO stages_crmecoup (name, position, org_id, pipeline_id)
    VALUES ('Negociação', 3, org_id, pipeline_id)
    RETURNING id INTO stage4_id;
    
    INSERT INTO stages_crmecoup (name, position, org_id, pipeline_id)
    VALUES ('Fechado', 4, org_id, pipeline_id);
    
    -- Create sample contacts
    INSERT INTO contacts_crmecoup (name, email, phone, org_id)
    VALUES ('João Silva', 'joao@exemplo.com', '(11) 99999-9999', org_id)
    RETURNING id INTO contact1_id;
    
    INSERT INTO contacts_crmecoup (name, email, phone, org_id)
    VALUES ('Maria Santos', 'maria@exemplo.com', '(11) 88888-8888', org_id)
    RETURNING id INTO contact2_id;
    
    -- Create sample deals using the first stage
    INSERT INTO deals_crmecoup (title, value, stage_id, contact_id, org_id, pipeline_id, intent)
    VALUES 
        ('Empresa ABC - Sistema CRM', 50000, stage1_id, contact1_id, org_id, pipeline_id, 'Cliente interessado em sistema completo de CRM'),
        ('StartupXYZ - Integração API', 25000, stage1_id, contact2_id, org_id, pipeline_id, 'Necessita integração com sistemas existentes');
END;
$$;


ALTER FUNCTION "public"."setup_initial_crm_data"("org_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."start_automation_draft"("p_automation_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE v_org UUID;
BEGIN
  SELECT org_id INTO v_org FROM automations_crmecoup WHERE id = p_automation_id;
  IF v_org IS NULL THEN RAISE EXCEPTION 'automation not found'; END IF;
  IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  DELETE FROM automation_draft_nodes_crmecoup WHERE automation_id = p_automation_id;
  DELETE FROM automation_draft_edges_crmecoup WHERE automation_id = p_automation_id;
  INSERT INTO automation_draft_nodes_crmecoup SELECT * FROM automation_nodes_crmecoup WHERE automation_id = p_automation_id;
  INSERT INTO automation_draft_edges_crmecoup SELECT * FROM automation_edges_crmecoup WHERE automation_id = p_automation_id;
  UPDATE automations_crmecoup SET has_draft = true WHERE id = p_automation_id;
END; $$;


ALTER FUNCTION "public"."start_automation_draft"("p_automation_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."suspend_overdue_resellers"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_count int;
BEGIN
  WITH overdue_transitions AS (
    -- Ultima transicao -> 'overdue' por org, mais antiga que 3 dias
    SELECT al.record_id::uuid AS org_id,
           max(al.created_at) AS last_overdue_at
      FROM public.audit_log_crmecoup al
      WHERE al.table_name = 'organizations_crmecoup'
        AND al.action = 'UPDATE'
        AND al.diff_json ? 'billing_status'
        AND (al.diff_json->'billing_status'->>'to') = 'overdue'
      GROUP BY al.record_id
  )
  UPDATE public.organizations_crmecoup o
     SET billing_status = 'suspended'
    FROM overdue_transitions ot
   WHERE o.id = ot.org_id
     AND o.billing_status = 'overdue'
     AND ot.last_overdue_at < now() - interval '3 days';

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'suspend_overdue_resellers: suspended % orgs', v_count;

EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'suspend_overdue_resellers failed: %', SQLERRM;
END;
$$;


ALTER FUNCTION "public"."suspend_overdue_resellers"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."suspend_overdue_resellers"() IS 'Fase 22-07: suspende orgs em overdue ha >3 dias via audit_log_crmecoup. RESEARCH 8: previne churn silencioso.';



CREATE OR REPLACE FUNCTION "public"."test_new_message_trigger"("p_org_id" "uuid", "p_contact_id" "uuid", "p_conversation_id" "uuid", "p_message_body" "text" DEFAULT 'Teste de mensagem'::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_message_id UUID;
  v_executions_before INTEGER;
  v_executions_after INTEGER;
  v_result JSONB;
BEGIN
  -- Contar execuções antes
  SELECT COUNT(*) INTO v_executions_before
  FROM automation_executions_crmecoup
  WHERE org_id = p_org_id;

  -- Inserir mensagem de teste
  INSERT INTO messages_crmecoup (
    conversation_id,
    direction,
    body,
    status,
    contact_id,
    org_id
  ) VALUES (
    p_conversation_id,
    'in',
    p_message_body,
    'sent',
    p_contact_id,
    p_org_id
  ) RETURNING id INTO v_message_id;

  -- Contar execuções depois
  SELECT COUNT(*) INTO v_executions_after
  FROM automation_executions_crmecoup
  WHERE org_id = p_org_id;

  -- Retornar resultado
  v_result := jsonb_build_object(
    'message_id', v_message_id,
    'executions_before', v_executions_before,
    'executions_after', v_executions_after,
    'new_executions', v_executions_after - v_executions_before,
    'success', (v_executions_after > v_executions_before)
  );

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."test_new_message_trigger"("p_org_id" "uuid", "p_contact_id" "uuid", "p_conversation_id" "uuid", "p_message_body" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."test_new_message_trigger"("p_org_id" "uuid", "p_contact_id" "uuid", "p_conversation_id" "uuid", "p_message_body" "text") IS 'Função de teste para verificar se o trigger de nova mensagem está funcionando';



CREATE OR REPLACE FUNCTION "public"."tg_webhook_contacts"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'net', 'extensions'
    AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'contact.created',
      jsonb_build_object('id', NEW.id, 'name', NEW.name, 'phone', NEW.phone, 'email', NEW.email));
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'contact.updated',
      jsonb_build_object('id', NEW.id, 'name', NEW.name, 'phone', NEW.phone, 'email', NEW.email));
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."tg_webhook_contacts"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."tg_webhook_conversations"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'net', 'extensions'
    AS $$
BEGIN
  PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'conversation.created',
    jsonb_build_object('id', NEW.id, 'contact_id', NEW.contact_id, 'channel_id', NEW.channel_id));
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."tg_webhook_conversations"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."tg_webhook_deals"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'net', 'extensions'
    AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'deal.created',
      jsonb_build_object('id', NEW.id, 'title', NEW.title, 'pipeline_id', NEW.pipeline_id, 'stage_id', NEW.stage_id, 'contact_id', NEW.contact_id));
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.stage_id IS DISTINCT FROM OLD.stage_id THEN
      PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'deal.stage_changed',
        jsonb_build_object('id', NEW.id, 'title', NEW.title, 'pipeline_id', NEW.pipeline_id, 'stage_id', NEW.stage_id, 'previous_stage_id', OLD.stage_id, 'contact_id', NEW.contact_id));
    END IF;
    PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'deal.updated',
      jsonb_build_object('id', NEW.id, 'title', NEW.title, 'pipeline_id', NEW.pipeline_id, 'stage_id', NEW.stage_id, 'contact_id', NEW.contact_id));
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."tg_webhook_deals"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."tg_webhook_messages"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'net', 'extensions'
    AS $$
BEGIN
  IF NEW.direction = 'inbound' THEN
    PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'message.received',
      jsonb_build_object('conversation_id', NEW.conversation_id, 'contact_id', NEW.contact_id, 'direction', NEW.direction));
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."tg_webhook_messages"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."touch_ai_tool_org_overrides_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."touch_ai_tool_org_overrides_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trg_fn_conversation_resolved_at"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF NEW.status IN ('closed', 'resolved') AND OLD.status NOT IN ('closed', 'resolved') THEN
    NEW.resolved_at := COALESCE(NEW.resolved_at, NOW());
    NEW.waiting_since := NULL;
  END IF;

  IF OLD.status IN ('closed', 'resolved') AND NEW.status NOT IN ('closed', 'resolved') THEN
    NEW.resolved_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."trg_fn_conversation_resolved_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trg_fn_messages_sla_tracking"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_conv RECORD;
BEGIN
  -- So processar mensagens normais (nao activity/system)
  IF NEW.message_type IS DISTINCT FROM 'message' THEN
    RETURN NEW;
  END IF;

  -- Buscar conversa
  SELECT id, status, first_reply_at, waiting_since, resolved_at
    INTO v_conv
    FROM conversations_crmecoup
    WHERE id = NEW.conversation_id
    FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.direction = 'in' THEN
    -- Mensagem inbound: setar waiting_since se ainda nao aguardando
    UPDATE conversations_crmecoup
      SET waiting_since = COALESCE(waiting_since, NEW.created_at),
          resolved_at = NULL,
          updated_at = NOW()
      WHERE id = NEW.conversation_id
        AND (waiting_since IS NULL OR resolved_at IS NOT NULL);

  ELSIF NEW.direction = 'out' THEN
    -- Mensagem outbound: limpar waiting_since + registrar first_reply_at
    UPDATE conversations_crmecoup
      SET waiting_since = NULL,
          first_reply_at = COALESCE(first_reply_at, NEW.created_at),
          updated_at = NOW()
      WHERE id = NEW.conversation_id
        AND waiting_since IS NOT NULL;
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."trg_fn_messages_sla_tracking"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trigger_automation"("p_trigger_type" "text", "p_org_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb" DEFAULT '{}'::"jsonb") RETURNS TABLE("automation_id" "uuid", "execution_id" "uuid")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_automation  RECORD;
  v_execution_id uuid;
BEGIN
  RAISE NOTICE '[trigger_automation] Trigger type: %, Org: %', p_trigger_type, p_org_id;

  FOR v_automation IN
    SELECT id, name, trigger_config
    FROM automations_crmecoup
    WHERE org_id        = p_org_id
      AND trigger_type  = p_trigger_type
      AND is_active     = true
  LOOP
    -- Fase 85 Onda 1: 'scheduled' é per-automação — o cron dinâmico passa o automation_id
    -- no trigger_data. Sem este guard, cada tick de UM cron dispara TODAS as scheduled da org.
    -- Só filtra quando o automation_id vem preenchido (defensivo p/ outros callers).
    IF p_trigger_type = 'scheduled'
       AND NULLIF(p_trigger_data->>'automation_id', '') IS NOT NULL
       AND v_automation.id::text <> (p_trigger_data->>'automation_id')
    THEN
      CONTINUE;
    END IF;

    -- ONDA3 AUT-07/15: so dispara se trigger_config corresponde ao evento.
    IF NOT automation_trigger_matches(p_trigger_type, v_automation.trigger_config, p_trigger_data) THEN
      RAISE NOTICE '[trigger_automation] Skipped automation % (%) - trigger_config mismatch',
        v_automation.id, v_automation.name;
      CONTINUE;
    END IF;

    RAISE NOTICE '[trigger_automation] Found automation: % (%)', v_automation.id, v_automation.name;

    v_execution_id := execute_automation_immediately(
      v_automation.id,
      p_org_id,
      p_trigger_data,
      p_context
    );

    automation_id := v_automation.id;
    execution_id  := v_execution_id;
    RETURN NEXT;
  END LOOP;
END;
$$;


ALTER FUNCTION "public"."trigger_automation"("p_trigger_type" "text", "p_org_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."trigger_automation"("p_trigger_type" "text", "p_org_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") IS 'v2 ONDA3: Dispara automacoes com filtro por trigger_config via automation_trigger_matches().';



CREATE OR REPLACE FUNCTION "public"."trigger_automation_on_deal_stage_change"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_contact RECORD;
  v_old_stage RECORD;
  v_new_stage RECORD;
  v_pipeline RECORD;
BEGIN
  -- Apenas se o stage_id mudou (CORRETO: stage_id, não stage)
  IF OLD.stage_id IS DISTINCT FROM NEW.stage_id THEN
    -- Buscar contato se existir
    IF NEW.contact_id IS NOT NULL THEN
      SELECT * INTO v_contact
      FROM contacts_crmecoup
      WHERE id = NEW.contact_id;
    END IF;

    -- Buscar informações do stage antigo
    IF OLD.stage_id IS NOT NULL THEN
      SELECT * INTO v_old_stage
      FROM stages_crmecoup
      WHERE id = OLD.stage_id;
    END IF;

    -- Buscar informações do novo stage
    IF NEW.stage_id IS NOT NULL THEN
      SELECT * INTO v_new_stage
      FROM stages_crmecoup
      WHERE id = NEW.stage_id;
    END IF;

    -- Buscar informações do pipeline
    IF NEW.pipeline_id IS NOT NULL THEN
      SELECT * INTO v_pipeline
      FROM pipelines_crmecoup
      WHERE id = NEW.pipeline_id;
    END IF;

    -- Disparar automação
    PERFORM trigger_automation(
      'deal_stage_change',
      NEW.org_id,
      jsonb_build_object(
        'deal_id', NEW.id,
        'old_stage', OLD.stage_id,
        'new_stage', NEW.stage_id,
        'old_stage_name', v_old_stage.name,
        'new_stage_name', v_new_stage.name,
        'pipeline_id', NEW.pipeline_id,
        'pipeline_name', v_pipeline.name,
        'timestamp', NOW()
      ),
      jsonb_build_object(
        'deal', row_to_json(NEW),
        'contact', row_to_json(v_contact),
        'old_stage', row_to_json(v_old_stage),
        'new_stage', row_to_json(v_new_stage),
        'pipeline', row_to_json(v_pipeline)
      )
    );
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."trigger_automation_on_deal_stage_change"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."trigger_automation_on_deal_stage_change"() IS 'Dispara automações quando o stage de um deal muda. USA stage_id (não stage)';



CREATE OR REPLACE FUNCTION "public"."trigger_automation_on_new_contact"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
BEGIN
  -- Disparar automações
  PERFORM trigger_automation(
    'new_contact',
    NEW.org_id,
    jsonb_build_object(
      'contact_id', NEW.id,
      'name', NEW.name,
      'phone', NEW.phone,
      'email', NEW.email,
      'timestamp', NEW.created_at
    ),
    jsonb_build_object(
      'contact', row_to_json(NEW)
    )
  );

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."trigger_automation_on_new_contact"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."trigger_automation_on_new_contact"() IS 'Trigger automático quando novo contato é criado';



CREATE OR REPLACE FUNCTION "public"."trigger_automation_on_new_message"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_contact      RECORD;
  v_channel      RECORD;
  v_conversation RECORD;
BEGIN
  -- Aceitar apenas direcoes validas (in/out).
  IF NEW.direction NOT IN ('in', 'out') THEN
    RETURN NEW;
  END IF;

  -- Notas internas nunca disparam automacoes.
  IF COALESCE(NEW.private, false) THEN
    RETURN NEW;
  END IF;

  -- ONDA3 anti-loop: mensagem enviada por automacao ou campanha nunca re-dispara.
  -- automation_sent gravado pelo executor (Fase 64-01); campaign_id por campanhas.
  IF NEW.direction = 'out'
     AND (
       COALESCE(NEW.metadata_json->>'automation_sent', '') = 'true'
       OR NEW.campaign_id IS NOT NULL
     )
  THEN
    RETURN NEW;
  END IF;

  -- Buscar dados da conversa (channel_id e contact_id).
  SELECT * INTO v_conversation
  FROM conversations_crmecoup
  WHERE id = NEW.conversation_id;

  -- Guard: conversa orfã (channel_id IS NULL) — pular dispatch gracefully.
  -- Conversas ficam orphas quando o canal é deletado (SET NULL, fase 61).
  -- Sem channel_id não é possível resolver channel_type para filtros de automação.
  IF v_conversation.channel_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Buscar contato.
  IF v_conversation.contact_id IS NOT NULL THEN
    SELECT * INTO v_contact
    FROM contacts_crmecoup
    WHERE id = v_conversation.contact_id;
  END IF;

  -- Buscar canal (garantidamente não-nulo aqui).
  SELECT * INTO v_channel
  FROM channels_crmecoup
  WHERE id = v_conversation.channel_id;

  -- Disparar automacoes com contexto completo.
  -- ONDA3: direction, channel_id e channel_type incluidos no trigger_data
  -- para que automation_trigger_matches() possa filtrar por eles.
  PERFORM trigger_automation(
    'new_message',
    NEW.org_id,
    jsonb_build_object(
      'message_id',  NEW.id,
      'body',        NEW.body,
      'media_url',   NEW.media_url,
      'timestamp',   NEW.created_at,
      'direction',   NEW.direction,
      'channel_id',  v_conversation.channel_id,
      'channel_type', v_channel.type
    ),
    jsonb_build_object(
      'message',      row_to_json(NEW),
      'contact',      row_to_json(v_contact),
      'channel',      row_to_json(v_channel),
      'conversation', row_to_json(v_conversation)
    )
  );

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."trigger_automation_on_new_message"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."trigger_automation_on_new_message"() IS 'Dispara automacoes de new_message. Pula gracefully conversas orfas (channel_id IS NULL) para evitar erro 55000 "record not assigned yet". Fase 68 pendencia pre-merge.';



CREATE OR REPLACE FUNCTION "public"."trigger_automation_on_tag_added"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_contact RECORD;
  v_tag RECORD;
BEGIN
  SELECT * INTO v_contact
  FROM contacts_crmecoup
  WHERE id = NEW.contact_id;

  SELECT * INTO v_tag
  FROM tags_crmecoup
  WHERE id = NEW.tag_id;

  PERFORM trigger_automation(
    'tag_added',
    NEW.org_id,
    jsonb_build_object(
      'contact_id', NEW.contact_id,
      'tag_id', NEW.tag_id,
      'tag_name', v_tag.name,
      'timestamp', NEW.added_at
    ),
    jsonb_build_object(
      'contact', row_to_json(v_contact),
      'tag', row_to_json(v_tag)
    )
  );

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    -- Nunca bloquear o INSERT se o disparo de automacao falhar
    RAISE WARNING 'trigger_automation_on_tag_added failed: %', SQLERRM;
    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."trigger_automation_on_tag_added"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trigger_automation_webhook"("p_webhook_id" "uuid", "p_payload" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE
  v_automation RECORD;
  v_result JSONB;
BEGIN
  -- Buscar automações com webhook específico
  SELECT * INTO v_automation
  FROM automations_crmecoup
  WHERE trigger_type = 'webhook'
    AND is_active = true
    AND trigger_config->>'webhook_id' = p_webhook_id::text
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'No active automation found for this webhook'
    );
  END IF;

  -- Disparar automação
  PERFORM trigger_automation(
    'webhook',
    v_automation.org_id,
    jsonb_build_object(
      'webhook_id', p_webhook_id,
      'payload', p_payload,
      'timestamp', NOW()
    ),
    jsonb_build_object(
      'webhook_payload', p_payload
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'automation_id', v_automation.id
  );
END;
$$;


ALTER FUNCTION "public"."trigger_automation_webhook"("p_webhook_id" "uuid", "p_payload" "jsonb") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."trigger_automation_webhook"("p_webhook_id" "uuid", "p_payload" "jsonb") IS 'Dispara automação via webhook externo';



CREATE OR REPLACE FUNCTION "public"."trigger_on_handover_request"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_auto_enabled BOOLEAN;
  v_channel_type TEXT;
BEGIN
  -- So dispara em transicao is_ai_enabled true->false
  IF NOT (OLD.is_ai_enabled = true AND NEW.is_ai_enabled = false) THEN
    RETURN NEW;
  END IF;

  -- So se conversa fica sem dono apos transicao
  IF NEW.assignee_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- Fase 41-03: pausa manual nao deve disparar auto-assign.
  -- O user pausou IA pra responder ele mesmo / sem necessidade de assign.
  IF NEW.handover_reason = 'manual_pause' THEN
    RAISE NOTICE 'trigger_on_handover_request: skip auto-assign for manual_pause (conv=%)', NEW.id;
    RETURN NEW;
  END IF;

  -- Verifica auto-assign habilitado na org
  SELECT auto_assign_enabled INTO v_auto_enabled
    FROM organizations_crmecoup WHERE id = NEW.org_id;
  IF v_auto_enabled IS NOT TRUE THEN
    RETURN NEW;
  END IF;

  -- Resolve channel type a partir do channel_id da conversa
  SELECT type INTO v_channel_type
    FROM channels_crmecoup WHERE id = NEW.channel_id;

  -- Chama assign_next_attendant (dentro da transacao; advisory lock impede race)
  PERFORM assign_next_attendant(NEW.org_id, NEW.id, v_channel_type, 'handoff_from_ai');

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."trigger_on_handover_request"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."trigger_on_handover_request"() IS 'HOAA-30-06 gatilho 1: quando IA faz handoff (is_ai_enabled true->false e assignee_id IS NULL), tenta auto-assign ao proximo atendente disponivel. Fase 41-03: skip auto-assign quando handover_reason=manual_pause (intencao do user eh apenas pausar IA, nao iniciar atendimento humano). Race-safe via assign_next_attendant (advisory lock interno).';



CREATE OR REPLACE FUNCTION "public"."trigger_scheduled_messages"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_supabase_url TEXT := current_setting('app.supabase_url', true);
  v_service_role_key TEXT := current_setting('app.service_role_key', true);
BEGIN
  IF v_supabase_url IS NULL OR v_service_role_key IS NULL THEN
    RAISE WARNING 'trigger_scheduled_messages: app.supabase_url/service_role_key não configurados';
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := v_supabase_url || '/functions/v1/process-scheduled-messages',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_service_role_key),
    body := '{}'::jsonb
  );
END;
$$;


ALTER FUNCTION "public"."trigger_scheduled_messages"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."try_advisory_lock_message"("p_key" "text") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
BEGIN
  -- hashtextextended retorna int8 (64-bit). Seed=0 (determinismo cross-instance).
  -- pg_try_advisory_xact_lock tem overload (bigint) — match nativo.
  -- Lock liberado automaticamente no fim da XACT corrente.
  RETURN pg_try_advisory_xact_lock(hashtextextended(p_key, 0));
END;
$$;


ALTER FUNCTION "public"."try_advisory_lock_message"("p_key" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."try_advisory_lock_message"("p_key" "text") IS 'Fase 53-03: upgrade pra hashtextextended 64-bit (era hashtext int4). Probabilidade de collision falsa-positiva passa de ~1 em 4B (int4) pra ~1 em 18 quintilhoes (int8). Usado por gupshup-webhook pre-insert pra evitar race condition de webhooks concorrentes com mesmo gupshup_message_id.';



CREATE OR REPLACE FUNCTION "public"."try_complete_campaign"("p_campaign_id" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
DECLARE v_done boolean := false;
BEGIN
  UPDATE public.campaigns_crmecoup c
     SET status = 'completed', completed_at = now()
   WHERE c.id = p_campaign_id AND c.status = 'running'
     -- Guard CAMP-01: nao completa se a campanha nao tem nenhuma mensagem ainda.
     -- Cobre a janela de race em que o tick chega antes do INSERT em lote.
     -- O INSERT e atomico, entao nao ha estado parcial a tratar.
     AND EXISTS (SELECT 1 FROM public.messages_crmecoup m2
                  WHERE m2.campaign_id = p_campaign_id)
     AND NOT EXISTS (SELECT 1 FROM public.messages_crmecoup m
                      WHERE m.campaign_id = p_campaign_id
                        AND m.status IN ('queued','sending'));
  IF FOUND THEN v_done := true; END IF;
  RETURN v_done;
END $$;


ALTER FUNCTION "public"."try_complete_campaign"("p_campaign_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."unschedule_automation_cron"("p_automation_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'cron', 'pg_temp'
    AS $$
BEGIN
  PERFORM cron.unschedule('automation_' || p_automation_id::text)
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'automation_' || p_automation_id::text);
END;
$$;


ALTER FUNCTION "public"."unschedule_automation_cron"("p_automation_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."unsnooze_due_conversations"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  o RECORD;
  total_unsnoozed bigint := 0;
  per_org jsonb := '{}'::jsonb;
  org_unsnoozed bigint;
BEGIN
  FOR o IN
    SELECT id FROM organizations_crmecoup
    WHERE billing_status IS DISTINCT FROM 'canceled'
  LOOP
    UPDATE conversations_crmecoup
       SET status = 'open',
           snoozed_until = NULL,
           updated_at = now()
     WHERE org_id = o.id
       AND status = 'snoozed'
       AND snoozed_until IS NOT NULL
       AND snoozed_until <= now();
    GET DIAGNOSTICS org_unsnoozed = ROW_COUNT;
    IF org_unsnoozed > 0 THEN
      per_org := per_org || jsonb_build_object(o.id::text, org_unsnoozed);
      total_unsnoozed := total_unsnoozed + org_unsnoozed;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'total', total_unsnoozed,
    'per_org', per_org,
    'ts', now()
  );
END;
$$;


ALTER FUNCTION "public"."unsnooze_due_conversations"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_ai_agent_nodes_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."update_ai_agent_nodes_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_automation_execution_stats"("p_automation_id" "uuid", "p_success" boolean) RETURNS "void"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  IF p_success THEN
    UPDATE automations_crmecoup
    SET
      execution_count = execution_count + 1,
      success_count = success_count + 1,
      last_run_at = now()
    WHERE id = p_automation_id;
  ELSE
    UPDATE automations_crmecoup
    SET
      execution_count = execution_count + 1,
      failure_count = failure_count + 1,
      last_run_at = now()
    WHERE id = p_automation_id;
  END IF;
END;
$$;


ALTER FUNCTION "public"."update_automation_execution_stats"("p_automation_id" "uuid", "p_success" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_campaign_stats"("campaign_id_param" "uuid", "stat_type" "text", "increment" integer DEFAULT 1) RETURNS "void"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
    -- Atualizar contadores na tabela de campanhas
    UPDATE campaigns_crmecoup SET
        sent_count = sent_count + CASE WHEN stat_type = 'sent' THEN increment ELSE 0 END,
        delivered_count = delivered_count + CASE WHEN stat_type = 'delivered' THEN increment ELSE 0 END,
        read_count = read_count + CASE WHEN stat_type = 'read' THEN increment ELSE 0 END,
        replied_count = replied_count + CASE WHEN stat_type = 'replied' THEN increment ELSE 0 END,
        failed_count = failed_count + CASE WHEN stat_type = 'failed' THEN increment ELSE 0 END
    WHERE id = campaign_id_param;
END;
$$;


ALTER FUNCTION "public"."update_campaign_stats"("campaign_id_param" "uuid", "stat_type" "text", "increment" integer) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."update_campaign_stats"("campaign_id_param" "uuid", "stat_type" "text", "increment" integer) IS 'Atualiza estatísticas de campanha em tempo real';



CREATE OR REPLACE FUNCTION "public"."update_conversation_last_inbound"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF NEW.direction = 'in' AND NEW.conversation_id IS NOT NULL THEN
    UPDATE conversations_crmecoup
       SET last_inbound_message_at = COALESCE(NEW.created_at, NOW())
     WHERE id = NEW.conversation_id
       AND (last_inbound_message_at IS NULL OR last_inbound_message_at < COALESCE(NEW.created_at, NOW()));
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."update_conversation_last_inbound"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_deal_on_new_message"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
DECLARE
    conversation_record RECORD;
    contact_record RECORD;
    channel_record RECORD;
    pipeline_result RECORD;
    existing_deal RECORD;
BEGIN
    -- Only process incoming messages
    IF NEW.direction != 'in' THEN
        RETURN NEW;
    END IF;

    -- Get conversation info
    SELECT * INTO conversation_record
    FROM conversations_crmecoup
    WHERE id = NEW.conversation_id;

    IF NOT FOUND THEN
        RETURN NEW;
    END IF;

    -- Check if there's an existing deal
    SELECT * INTO existing_deal
    FROM deals_crmecoup
    WHERE conversation_id = NEW.conversation_id
    LIMIT 1;

    -- Only proceed if there's an existing deal to update
    IF FOUND THEN
        -- Get contact and channel info
        SELECT * INTO contact_record
        FROM contacts_crmecoup
        WHERE id = conversation_record.contact_id;

        SELECT * INTO channel_record
        FROM channels_crmecoup
        WHERE id = conversation_record.channel_id;

        -- Evaluate pipeline rules with the new message
        SELECT * INTO pipeline_result
        FROM evaluate_pipeline_rules(
            conversation_record.org_id,
            channel_record.type,
            channel_record.provider,
            NEW.body,
            contact_record.attributes_json,
            contact_record.phone
        ) LIMIT 1;

        -- ONDA0 CRM-02: rule_name='Default Pipeline' e o FALLBACK de
        -- "nenhuma regra casou" (evaluate_pipeline_rules, 20250918000000:191).
        -- Sem este guard, QUALQUER mensagem inbound resetava o deal pro 1o
        -- estagio do pipeline padrao, destruindo o funil movido manualmente.
        IF pipeline_result.rule_name IS NULL
           OR pipeline_result.rule_name = 'Default Pipeline' THEN
            RETURN NEW;
        END IF;

        -- Update deal if rules suggest a change
        IF pipeline_result.pipeline_id IS NOT NULL AND
           (pipeline_result.pipeline_id != existing_deal.pipeline_id OR
            (pipeline_result.stage_id IS NOT NULL AND pipeline_result.stage_id != existing_deal.stage_id)) THEN

            UPDATE deals_crmecoup
            SET
                pipeline_id = pipeline_result.pipeline_id,
                stage_id = COALESCE(pipeline_result.stage_id, (
                    SELECT id FROM stages_crmecoup
                    WHERE pipeline_id = pipeline_result.pipeline_id
                    AND org_id = conversation_record.org_id
                    ORDER BY position ASC
                    LIMIT 1
                )),
                assignee_id = COALESCE(pipeline_result.assignee_id, existing_deal.assignee_id),
                updated_at = NOW()
            WHERE id = existing_deal.id;

            -- Log the move
            INSERT INTO activities_crmecoup (
                org_id,
                type,
                payload_json
            ) VALUES (
                conversation_record.org_id,
                'deal_moved_by_rule',
                jsonb_build_object(
                    'deal_id', existing_deal.id,
                    'conversation_id', NEW.conversation_id,
                    'message_id', NEW.id,
                    'message_body', LEFT(NEW.body, 100),
                    'rule_used', pipeline_result.rule_name,
                    'old_pipeline_id', existing_deal.pipeline_id,
                    'new_pipeline_id', pipeline_result.pipeline_id,
                    'old_stage_id', existing_deal.stage_id,
                    'new_stage_id', pipeline_result.stage_id
                )
            );
        END IF;
    END IF;

    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."update_deal_on_new_message"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_profiles_crmecoup_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."update_profiles_crmecoup_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_sync_history_meta_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."update_sync_history_meta_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_updated_at_column"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."update_updated_at_column"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_updated_at_column_crmecoup"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."update_updated_at_column_crmecoup"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_updated_at_column_ecoup"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."update_updated_at_column_ecoup"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."user_has_org_access_crmecoup"("user_id" "uuid", "org_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.memberships_crmecoup
    WHERE memberships_crmecoup.user_id = user_has_org_access_crmecoup.user_id
    AND memberships_crmecoup.org_id = user_has_org_access_crmecoup.org_id
  )
  OR is_super_admin_crmecoup(user_has_org_access_crmecoup.user_id);
$$;


ALTER FUNCTION "public"."user_has_org_access_crmecoup"("user_id" "uuid", "org_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."user_has_org_role_crmecoup"("org_id_param" "uuid", "allowed_roles" "text"[]) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT is_super_admin_crmecoup(auth.uid())
  OR EXISTS (
    SELECT 1 FROM memberships_crmecoup
    WHERE org_id = org_id_param
    AND user_id = auth.uid()
    AND role = ANY(allowed_roles)
  );
$$;


ALTER FUNCTION "public"."user_has_org_role_crmecoup"("org_id_param" "uuid", "allowed_roles" "text"[]) OWNER TO "postgres";


COMMENT ON FUNCTION "public"."user_has_org_role_crmecoup"("org_id_param" "uuid", "allowed_roles" "text"[]) IS 'Helper: verifica se auth.uid() tem uma das roles especificadas na org. Usado em RLS policies.';



CREATE OR REPLACE FUNCTION "public"."user_has_permission_crmecoup"("user_id" "uuid", "org_id" "uuid", "permission_name" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_temp'
    AS $$
    SELECT CASE
        -- Owner (sempre todas as permissões)
        WHEN EXISTS (
            SELECT 1 FROM public.memberships_crmecoup
            WHERE memberships_crmecoup.user_id = user_has_permission_crmecoup.user_id
            AND memberships_crmecoup.org_id = user_has_permission_crmecoup.org_id
            AND role = 'owner'
        ) THEN true

        -- Permissão via role personalizada (F2: cargo da MESMA org ou system)
        WHEN EXISTS (
            SELECT 1
            FROM public.memberships_crmecoup m
            JOIN public.user_roles_crmecoup ur
              ON ur.id = m.custom_role_id
             AND (ur.is_system = true OR ur.org_id = m.org_id)
            JOIN public.role_permissions_crmecoup rp ON rp.role_id = m.custom_role_id
            JOIN public.permissions_crmecoup p ON rp.permission_id = p.id
            WHERE m.user_id = user_has_permission_crmecoup.user_id
            AND m.org_id = user_has_permission_crmecoup.org_id
            AND p.name = permission_name
        ) THEN true

        -- Permissão individual concedida
        WHEN EXISTS (
            SELECT 1
            FROM public.user_permissions_crmecoup up
            JOIN public.permissions_crmecoup p ON up.permission_id = p.id
            WHERE up.user_id = user_has_permission_crmecoup.user_id
            AND up.org_id = user_has_permission_crmecoup.org_id
            AND p.name = permission_name
            AND up.granted = true
        ) THEN true

        -- Permissão negada explicitamente
        WHEN EXISTS (
            SELECT 1
            FROM public.user_permissions_crmecoup up
            JOIN public.permissions_crmecoup p ON up.permission_id = p.id
            WHERE up.user_id = user_has_permission_crmecoup.user_id
            AND up.org_id = user_has_permission_crmecoup.org_id
            AND p.name = permission_name
            AND up.granted = false
        ) THEN false

        -- Role legacy (admin=administrator, agent=agent_full) — F3a: só system role
        WHEN EXISTS (
            SELECT 1
            FROM public.memberships_crmecoup m
            JOIN public.user_roles_crmecoup r
              ON r.is_system = true
             AND r.name = CASE
                    WHEN m.role = 'admin' THEN 'administrator'
                    WHEN m.role = 'agent' THEN 'agent_full'
                    ELSE m.role
                END
            JOIN public.role_permissions_crmecoup rp ON r.id = rp.role_id
            JOIN public.permissions_crmecoup p ON rp.permission_id = p.id
            WHERE m.user_id = user_has_permission_crmecoup.user_id
            AND m.org_id = user_has_permission_crmecoup.org_id
            AND p.name = permission_name
        ) THEN true

        ELSE false
    END;
$$;


ALTER FUNCTION "public"."user_has_permission_crmecoup"("user_id" "uuid", "org_id" "uuid", "permission_name" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."user_has_permission_crmecoup"("user_id" "uuid", "org_id" "uuid", "permission_name" "text") IS 'Verifica se um usuário tem uma permissão específica em uma organização';



CREATE OR REPLACE FUNCTION "public"."user_is_reseller_parent_of"("p_child_org_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organizations_crmecoup child
    JOIN public.organizations_crmecoup parent
      ON parent.id = child.parent_org_id
    JOIN public.memberships_crmecoup m
      ON m.org_id = parent.id
     AND m.user_id = auth.uid()
    WHERE child.id = p_child_org_id
      -- (c) filha pendurada na org ATIVA do caller
      AND child.parent_org_id = (SELECT get_current_org_id())
      -- (a) org ativa e mesmo reseller
      AND parent.org_type = 'reseller'
      -- (b) cargo de gestao, membership nao-expirado
      AND m.role IN ('owner','admin','reseller_admin')
      AND (m.expires_at IS NULL
           OR m.expires_at > (EXTRACT(EPOCH FROM NOW()) * 1000)::bigint)
  );
$$;


ALTER FUNCTION "public"."user_is_reseller_parent_of"("p_child_org_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."user_is_reseller_parent_of"("p_child_org_id" "uuid") IS 'Fase 55-01 (#21): TRUE so se org ativa (get_current_org_id) e org_type=reseller, o user tem membership nao-expirado com role owner/admin/reseller_admin nessa org, e p_child_org_id.parent_org_id = org ativa. Endurecido vs 20260417200000 (que so checava parentesco). Usado em policies RLS *_reseller_sees_children (SELECT) e nas WRITE da fase 34X/38 (estas removidas no 55-03).';



CREATE OR REPLACE FUNCTION "public"."v_admin_reseller_mrr_monthly_refresh"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$ BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY public.v_admin_reseller_mrr_monthly;
END; $$;


ALTER FUNCTION "public"."v_admin_reseller_mrr_monthly_refresh"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."validate_membership_custom_role_crmecoup"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  r_org uuid;
  r_sys boolean;
BEGIN
  IF NEW.custom_role_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT org_id, is_system INTO r_org, r_sys
  FROM public.user_roles_crmecoup
  WHERE id = NEW.custom_role_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'custom_role_id % inexistente', NEW.custom_role_id;
  END IF;

  IF r_sys = false AND r_org IS DISTINCT FROM NEW.org_id THEN
    RAISE EXCEPTION 'custom_role_id % pertence à org % e não pode ser usado pela membership da org %',
      NEW.custom_role_id, r_org, NEW.org_id;
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."validate_membership_custom_role_crmecoup"() OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."activities_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "type" "text" NOT NULL,
    "payload_json" "jsonb" DEFAULT '{}'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."activities_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."activity_types_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "icon" "text" DEFAULT 'CheckSquare'::"text" NOT NULL,
    "color" "text" DEFAULT 'blue'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."activity_types_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."admin_audit_log_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "admin_user_id" "uuid" NOT NULL,
    "action" "text" NOT NULL,
    "resource_type" "text" NOT NULL,
    "resource_id" "uuid",
    "old_value" "jsonb",
    "new_value" "jsonb",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "ip_address" "inet",
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "actor_user_id" "uuid",
    "target_org_id" "uuid",
    "before_jsonb" "jsonb",
    "after_jsonb" "jsonb",
    "reason" "text",
    "ip" "inet",
    CONSTRAINT "aal_action_length_check" CHECK (("length"("action") <= 128)),
    CONSTRAINT "aal_reason_length_check" CHECK ((("reason" IS NULL) OR ("length"("reason") <= 1000)))
);


ALTER TABLE "public"."admin_audit_log_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."admin_audit_log_crmecoup" IS 'Fase 24-05: audit log unificado de admin-* Edge Functions (acoes super_admin sobre orgs). Schema estende legacy (admin_user_id/resource_id/old_value/new_value/ip_address) com aliases semanticos (actor_user_id/target_org_id/before_jsonb/after_jsonb/ip) mantidos em sincronia via trigger trg_aal_sync_columns. Retention 365d via cron admin_audit_log_retention (LGPD).';



COMMENT ON COLUMN "public"."admin_audit_log_crmecoup"."actor_user_id" IS 'Fase 24-05: alias semantico de admin_user_id. Mantido em sincronia via trigger.';



COMMENT ON COLUMN "public"."admin_audit_log_crmecoup"."target_org_id" IS 'Fase 24-05: alias semantico de resource_id (quando resource_type=organization). Mantido em sincronia via trigger.';



COMMENT ON COLUMN "public"."admin_audit_log_crmecoup"."before_jsonb" IS 'Fase 24-05: alias semantico de old_value (JSONB).';



COMMENT ON COLUMN "public"."admin_audit_log_crmecoup"."after_jsonb" IS 'Fase 24-05: alias semantico de new_value (JSONB).';



COMMENT ON COLUMN "public"."admin_audit_log_crmecoup"."reason" IS 'Fase 24-05: motivo da acao administrativa (ex: "owner pediu cancelamento"). Max 1000 chars via CHECK.';



COMMENT ON COLUMN "public"."admin_audit_log_crmecoup"."ip" IS 'Fase 24-05: alias INET de ip_address (INET legacy). Trigger sincroniza.';



CREATE TABLE IF NOT EXISTS "public"."ai_agent_inheritance_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "primary_agent_name" "text" NOT NULL,
    "secondary_agent_name" "text" NOT NULL,
    "inheritance_order" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."ai_agent_inheritance_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."ai_agent_inheritance_crmecoup" IS 'Relacionamento de herança entre agents (Primary -> Secondary)';



COMMENT ON COLUMN "public"."ai_agent_inheritance_crmecoup"."inheritance_order" IS 'Ordem de prioridade. Menor valor = maior prioridade';



CREATE TABLE IF NOT EXISTS "public"."ai_agent_nodes_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "node_id" "uuid" NOT NULL,
    "automation_id" "uuid" NOT NULL,
    "agent_name" "text" NOT NULL,
    "agent_type" "text" NOT NULL,
    "enabled_tools" "text"[] DEFAULT '{}'::"text"[],
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "ai_agent_nodes_crmecoup_agent_type_check" CHECK (("agent_type" = ANY (ARRAY['primary'::"text", 'secondary'::"text"])))
);


ALTER TABLE "public"."ai_agent_nodes_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."ai_agent_nodes_crmecoup" IS 'Agents AI configurados com identidade e tools habilitadas';



COMMENT ON COLUMN "public"."ai_agent_nodes_crmecoup"."agent_name" IS 'Nome único do agent (ex: sales_agent, support_agent)';



COMMENT ON COLUMN "public"."ai_agent_nodes_crmecoup"."agent_type" IS 'primary: herda de outros; secondary: prove tools para outros';



COMMENT ON COLUMN "public"."ai_agent_nodes_crmecoup"."enabled_tools" IS 'Array de tool names. Vazio = todas as tools';



CREATE TABLE IF NOT EXISTS "public"."ai_agents_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "agent_name" "text" NOT NULL,
    "display_name" "text" NOT NULL,
    "description" "text",
    "agent_type" "text" NOT NULL,
    "system_prompt" "text" NOT NULL,
    "model" "text" DEFAULT 'gpt-4o-mini'::"text" NOT NULL,
    "temperature" numeric(3,2) DEFAULT 0.7,
    "max_tokens" integer DEFAULT 1000,
    "enabled_tools" "text"[] DEFAULT '{}'::"text"[],
    "inherits_from" "text"[] DEFAULT '{}'::"text"[],
    "advanced_mode" boolean DEFAULT false,
    "auto_summarize" boolean DEFAULT false,
    "summarize_after_messages" integer DEFAULT 10,
    "is_template" boolean DEFAULT false,
    "template_category" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "agent_role" "text",
    "agent_persona" "text",
    "agent_skills" "text"[],
    "agent_constraints" "text"[],
    CONSTRAINT "ai_agents_crmecoup_agent_type_check" CHECK (("agent_type" = ANY (ARRAY['primary'::"text", 'secondary'::"text"]))),
    CONSTRAINT "ai_agents_crmecoup_max_tokens_check" CHECK (("max_tokens" > 0)),
    CONSTRAINT "ai_agents_crmecoup_temperature_check" CHECK ((("temperature" >= (0)::numeric) AND ("temperature" <= (2)::numeric)))
);


ALTER TABLE "public"."ai_agents_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."ai_agents_crmecoup" IS 'Agents AI criados centralmente e reutilizados em múltiplas automações';



COMMENT ON COLUMN "public"."ai_agents_crmecoup"."agent_name" IS 'Nome interno único (snake_case)';



COMMENT ON COLUMN "public"."ai_agents_crmecoup"."display_name" IS 'Nome amigável exibido na UI';



COMMENT ON COLUMN "public"."ai_agents_crmecoup"."system_prompt" IS 'Prompt que define comportamento e personalidade do agent';



COMMENT ON COLUMN "public"."ai_agents_crmecoup"."inherits_from" IS 'Array de agent_names de secondary agents dos quais herda tools';



COMMENT ON COLUMN "public"."ai_agents_crmecoup"."advanced_mode" IS 'Se true, resposta vai para variável em vez de enviar automaticamente';



COMMENT ON COLUMN "public"."ai_agents_crmecoup"."is_template" IS 'Se true, é um template gallery disponível para todas as orgs';



COMMENT ON COLUMN "public"."ai_agents_crmecoup"."agent_role" IS 'Defines the specific role/function the agent should assume (e.g., "You are a professional appointment scheduler")';



COMMENT ON COLUMN "public"."ai_agents_crmecoup"."agent_persona" IS 'Defines personality and communication style (e.g., "You are friendly, professional, and empathetic")';



COMMENT ON COLUMN "public"."ai_agents_crmecoup"."agent_skills" IS 'List of capabilities the agent can perform (e.g., ["Collect user information", "Schedule appointments"])';



COMMENT ON COLUMN "public"."ai_agents_crmecoup"."agent_constraints" IS 'List of restrictions/limitations (e.g., ["Do not ask for credit card", "Do not use medical jargon"])';



CREATE TABLE IF NOT EXISTS "public"."ai_configurations_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "provider" "text" NOT NULL,
    "api_key_encrypted" "text" NOT NULL,
    "model_name" "text" NOT NULL,
    "default_temperature" numeric(3,2) DEFAULT 0.7,
    "default_max_tokens" integer DEFAULT 1000,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "enabled_tools" "jsonb" DEFAULT '[]'::"jsonb",
    "tool_config" "jsonb" DEFAULT '{}'::"jsonb",
    "available_tools" "text"[] DEFAULT '{}'::"text"[],
    "max_function_calls_per_execution" integer DEFAULT 10,
    "embedding_model" "text",
    "is_key_encrypted" boolean DEFAULT false NOT NULL,
    CONSTRAINT "ai_configurations_crmecoup_default_max_tokens_check" CHECK (("default_max_tokens" > 0)),
    CONSTRAINT "ai_configurations_crmecoup_default_temperature_check" CHECK ((("default_temperature" >= (0)::numeric) AND ("default_temperature" <= (2)::numeric))),
    CONSTRAINT "ai_configurations_crmecoup_provider_check" CHECK (("provider" = ANY (ARRAY['openai'::"text", 'claude'::"text", 'gemini'::"text"])))
);


ALTER TABLE "public"."ai_configurations_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."ai_configurations_crmecoup" IS 'Configurações de provedores de AI (OpenAI, Claude, Gemini) por organização';



COMMENT ON COLUMN "public"."ai_configurations_crmecoup"."api_key_encrypted" IS 'API key criptografada - nunca expor no frontend';



COMMENT ON COLUMN "public"."ai_configurations_crmecoup"."default_temperature" IS 'Temperatura padrão (0-2) - controla aleatoriedade das respostas';



COMMENT ON COLUMN "public"."ai_configurations_crmecoup"."enabled_tools" IS 'Lista de tools habilitados para esta configuração AI (e.g., ["get_contact_info", "send_message"])';



COMMENT ON COLUMN "public"."ai_configurations_crmecoup"."tool_config" IS 'Configurações adicionais para tools (e.g., {"max_tool_calls": 5, "auto_execute": true})';



COMMENT ON COLUMN "public"."ai_configurations_crmecoup"."available_tools" IS 'Array de nomes de tools que este config pode usar';



COMMENT ON COLUMN "public"."ai_configurations_crmecoup"."max_function_calls_per_execution" IS 'Limite de tool calls por execução (segurança)';



COMMENT ON COLUMN "public"."ai_configurations_crmecoup"."embedding_model" IS 'Modelo de embedding a usar para esta org. NULL = text-embedding-3-small (default). Opcoes: text-embedding-ada-002, text-embedding-3-small, text-embedding-3-large.';



COMMENT ON COLUMN "public"."ai_configurations_crmecoup"."is_key_encrypted" IS 'True quando api_key_encrypted foi gerado via AES-256-GCM (Fase 29). Configs antigas (false) tem chave plaintext.';



CREATE TABLE IF NOT EXISTS "public"."ai_custom_tools_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "tool_name" "text" NOT NULL,
    "tool_description" "text" NOT NULL,
    "parameters_schema" "jsonb" NOT NULL,
    "execution_config" "jsonb" NOT NULL,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "created_by" "uuid"
);


ALTER TABLE "public"."ai_custom_tools_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."ai_custom_tools_crmecoup" IS 'Tools customizados definidos por cada organização';



CREATE TABLE IF NOT EXISTS "public"."ai_execution_logs_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "automation_execution_id" "uuid",
    "node_id" "text",
    "org_id" "uuid" NOT NULL,
    "provider" "text" NOT NULL,
    "model" "text" NOT NULL,
    "prompt" "text" NOT NULL,
    "response" "text",
    "tokens_used" integer DEFAULT 0,
    "latency_ms" integer,
    "cost_usd" numeric(10,6) DEFAULT 0.00,
    "error_message" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "ai_execution_logs_crmecoup_provider_check" CHECK (("provider" = ANY (ARRAY['openai'::"text", 'claude'::"text", 'gemini'::"text"])))
);


ALTER TABLE "public"."ai_execution_logs_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."ai_execution_logs_crmecoup" IS 'Logs de execuções de AI para debugging e análise de custos';



COMMENT ON COLUMN "public"."ai_execution_logs_crmecoup"."latency_ms" IS 'Tempo de resposta da API em milissegundos';



CREATE TABLE IF NOT EXISTS "public"."ai_function_calls_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "execution_id" "uuid",
    "node_execution_id" "uuid",
    "tool_id" "uuid",
    "org_id" "uuid" NOT NULL,
    "function_name" "text" NOT NULL,
    "arguments" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "result" "jsonb",
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "error_message" "text",
    "error_details" "jsonb",
    "started_at" timestamp with time zone DEFAULT "now"(),
    "completed_at" timestamp with time zone,
    "duration_ms" integer,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "conversation_id" "uuid",
    CONSTRAINT "ai_function_calls_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'success'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."ai_function_calls_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."ai_function_calls_crmecoup" IS 'Registra todas as chamadas de função executadas pela IA';



COMMENT ON COLUMN "public"."ai_function_calls_crmecoup"."status" IS 'Status: pending (aguardando), success (executada com sucesso), failed (falhou)';



COMMENT ON COLUMN "public"."ai_function_calls_crmecoup"."duration_ms" IS 'Tempo de execução em milissegundos';



CREATE TABLE IF NOT EXISTS "public"."ai_tool_executions_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "conversation_id" "uuid",
    "tool_name" "text" NOT NULL,
    "input_params" "jsonb" NOT NULL,
    "output_result" "jsonb",
    "execution_status" "text" NOT NULL,
    "error_message" "text",
    "execution_time_ms" integer,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "created_by" "uuid",
    CONSTRAINT "ai_tool_executions_crmecoup_execution_status_check" CHECK (("execution_status" = ANY (ARRAY['success'::"text", 'error'::"text", 'pending'::"text"])))
);


ALTER TABLE "public"."ai_tool_executions_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."ai_tool_executions_crmecoup" IS 'Registra todas as execuções de tools/funções pelos agentes AI';



CREATE TABLE IF NOT EXISTS "public"."ai_tool_org_overrides_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "tool_name" "text" NOT NULL,
    "description_override" "text",
    "parameters_schema_override" "jsonb",
    "is_disabled" boolean DEFAULT false NOT NULL,
    "reason" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."ai_tool_org_overrides_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."ai_tool_org_overrides_crmecoup" IS 'Customizacoes per-org de system tools globais. Introducido em fase 46-02.
   resolve_agent_tools aplica COALESCE(override, global) antes de retornar.';



COMMENT ON COLUMN "public"."ai_tool_org_overrides_crmecoup"."is_disabled" IS 'Se true, a tool e filtrada fora do resultado de resolve_agent_tools para essa org.';



COMMENT ON COLUMN "public"."ai_tool_org_overrides_crmecoup"."reason" IS 'Texto livre de justificativa. Util para auditoria manual e rollback.';



CREATE TABLE IF NOT EXISTS "public"."ai_tools_change_log_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "tool_id" "uuid",
    "tool_name" "text" NOT NULL,
    "changed_by" "uuid",
    "change_type" "text" NOT NULL,
    "old_value" "jsonb",
    "new_value" "jsonb",
    "changed_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ai_tools_change_log_type_check" CHECK (("change_type" = ANY (ARRAY['insert'::"text", 'update'::"text", 'delete'::"text"])))
);


ALTER TABLE "public"."ai_tools_change_log_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."ai_tools_change_log_crmecoup" IS 'Audit trail de mudancas em ai_tools_crmecoup. Retencao 90 dias.
   Introducido em fase 46-03. Complementa ai_tool_org_overrides da fase 46-02.';



COMMENT ON COLUMN "public"."ai_tools_change_log_crmecoup"."tool_id" IS 'FK para ai_tools_crmecoup; SET NULL em DELETE para preservar o registro historico.';



COMMENT ON COLUMN "public"."ai_tools_change_log_crmecoup"."changed_by" IS 'auth.uid() do usuario que fez a mudanca. NULL se trigger disparado por service role
   (migrations, edge functions) ou por cron.';



COMMENT ON COLUMN "public"."ai_tools_change_log_crmecoup"."old_value" IS 'Snapshot da row ANTES da mudanca (NULL em INSERT).';



COMMENT ON COLUMN "public"."ai_tools_change_log_crmecoup"."new_value" IS 'Snapshot da row APOS a mudanca (NULL em DELETE).';



CREATE TABLE IF NOT EXISTS "public"."ai_tools_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid",
    "name" "text" NOT NULL,
    "description" "text" NOT NULL,
    "parameters_schema" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "is_system_tool" boolean DEFAULT false,
    "is_active" boolean DEFAULT true,
    "category" "text",
    "execution_count" integer DEFAULT 0,
    "last_executed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "ai_tools_crmecoup_category_check" CHECK (("category" = ANY (ARRAY['crm'::"text", 'communication'::"text", 'task'::"text", 'automation'::"text", 'integration'::"text", 'data'::"text", 'utility'::"text"])))
);


ALTER TABLE "public"."ai_tools_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."ai_tools_crmecoup" IS 'Ferramentas/funções que a IA pode executar';



CREATE TABLE IF NOT EXISTS "public"."api_credentials_meta" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "app_id" "text" NOT NULL,
    "app_secret_encrypted" "text" NOT NULL,
    "access_token_encrypted" "text" NOT NULL,
    "token_expires_at" timestamp with time zone,
    "is_active" boolean DEFAULT true,
    "last_validated_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."api_credentials_meta" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."api_keys_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "key_prefix" "text" NOT NULL,
    "key_hash" "text" NOT NULL,
    "scopes" "text"[] DEFAULT ARRAY['read'::"text"] NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "last_used_at" timestamp with time zone,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."api_keys_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."api_keys_crmecoup" IS 'Fase 76-08: API keys da API pública (hash sha256, nunca plaintext).';



CREATE TABLE IF NOT EXISTS "public"."app_config_internal" (
    "key" "text" NOT NULL,
    "value" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."app_config_internal" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."asaas_subaccount_webhooks_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "subaccount_id" "text" NOT NULL,
    "asaas_webhook_id" "text",
    "webhook_auth_token_encrypted" "text" NOT NULL,
    "events_subscribed" "text"[] DEFAULT ARRAY['PAYMENT_CONFIRMED'::"text", 'PAYMENT_RECEIVED'::"text", 'PAYMENT_OVERDUE'::"text", 'PAYMENT_REFUNDED'::"text", 'PAYMENT_CHARGEBACK_REQUESTED'::"text", 'PAYMENT_RESTORED'::"text"] NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "last_ping_at" timestamp with time zone,
    "error_count" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "asaas_subaccount_webhooks_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'paused'::"text", 'error'::"text"])))
);


ALTER TABLE "public"."asaas_subaccount_webhooks_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."asaas_subaccount_webhooks_crmecoup" IS 'Fase 22: 1 webhook config por subconta (tabela RLS-isolada; token encriptado). Usado por asaas-subaccount-webhook (22-08) pra validar eventos.';



CREATE TABLE IF NOT EXISTS "public"."asaas_webhook_events_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event" "text" NOT NULL,
    "payment_id" "text" NOT NULL,
    "subaccount_id" "text",
    "org_id" "uuid",
    "raw_payload" "jsonb" NOT NULL,
    "processing_status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "processed_at" timestamp with time zone,
    "error" "text",
    "received_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "asaas_webhook_events_crmecoup_processing_status_check" CHECK (("processing_status" = ANY (ARRAY['pending'::"text", 'processed'::"text", 'failed'::"text", 'duplicate'::"text"])))
);


ALTER TABLE "public"."asaas_webhook_events_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."asaas_webhook_events_crmecoup" IS 'Fase 22: dedupe e audit de webhooks Asaas. UNIQUE(event, payment_id) garante idempotencia do receiver.';



CREATE TABLE IF NOT EXISTS "public"."assignment_log_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "conversation_id" "uuid" NOT NULL,
    "attendant_id" "uuid",
    "strategy_used" "text",
    "fallback_applied" "text",
    "assigned_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "reason" "text" NOT NULL,
    CONSTRAINT "assignment_log_crmecoup_reason_check" CHECK (("reason" = ANY (ARRAY['handoff_from_ai'::"text", 'new_conversation_no_ai'::"text", 'stale_reassign'::"text", 'manual_redistribute'::"text", 'bulk_reassign'::"text"])))
);


ALTER TABLE "public"."assignment_log_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."assignment_log_crmecoup" IS 'Log de todas as atribuicoes automaticas de conversas. 1 linha por chamada de assign_next_attendant.';



COMMENT ON COLUMN "public"."assignment_log_crmecoup"."attendant_id" IS 'UUID do atendente atribuido. NULL quando fallback foi aplicado (sem atendente disponivel).';



COMMENT ON COLUMN "public"."assignment_log_crmecoup"."strategy_used" IS 'Estrategia usada na atribuicao (round_robin, least_loaded, random).';



COMMENT ON COLUMN "public"."assignment_log_crmecoup"."fallback_applied" IS 'Fallback aplicado (queue, notify_admin, reactivate_ai, outside_business_hours). NULL quando houve atendente.';



COMMENT ON COLUMN "public"."assignment_log_crmecoup"."reason" IS 'Motivo da chamada: handoff_from_ai, new_conversation_no_ai, stale_reassign, manual_redistribute, bulk_reassign.';



CREATE TABLE IF NOT EXISTS "public"."audit_log_crmecoup" (
    "id" bigint NOT NULL,
    "org_id" "uuid" NOT NULL,
    "user_id" "uuid",
    "action" "text" NOT NULL,
    "table_name" "text" NOT NULL,
    "record_id" "text" NOT NULL,
    "diff_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "old_data" "jsonb",
    "ip" "inet",
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "audit_log_crmecoup_action_check" CHECK (("action" = ANY (ARRAY['INSERT'::"text", 'UPDATE'::"text", 'DELETE'::"text"])))
)
PARTITION BY RANGE ("created_at");


ALTER TABLE "public"."audit_log_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."audit_log_crmecoup" IS 'Append-only audit log, particionado por mes. Retencao 365 dias via DROP PARTITION. LGPD compliant. Ref: WL-21-04 / RESEARCH 2.2.';



CREATE SEQUENCE IF NOT EXISTS "public"."audit_log_crmecoup_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."audit_log_crmecoup_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."audit_log_crmecoup_id_seq" OWNED BY "public"."audit_log_crmecoup"."id";



CREATE TABLE IF NOT EXISTS "public"."audit_log_crmecoup_202604" (
    "id" bigint DEFAULT "nextval"('"public"."audit_log_crmecoup_id_seq"'::"regclass") NOT NULL,
    "org_id" "uuid" NOT NULL,
    "user_id" "uuid",
    "action" "text" NOT NULL,
    "table_name" "text" NOT NULL,
    "record_id" "text" NOT NULL,
    "diff_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "old_data" "jsonb",
    "ip" "inet",
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "audit_log_crmecoup_action_check" CHECK (("action" = ANY (ARRAY['INSERT'::"text", 'UPDATE'::"text", 'DELETE'::"text"])))
);


ALTER TABLE "public"."audit_log_crmecoup_202604" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."audit_log_crmecoup_202605" (
    "id" bigint DEFAULT "nextval"('"public"."audit_log_crmecoup_id_seq"'::"regclass") NOT NULL,
    "org_id" "uuid" NOT NULL,
    "user_id" "uuid",
    "action" "text" NOT NULL,
    "table_name" "text" NOT NULL,
    "record_id" "text" NOT NULL,
    "diff_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "old_data" "jsonb",
    "ip" "inet",
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "audit_log_crmecoup_action_check" CHECK (("action" = ANY (ARRAY['INSERT'::"text", 'UPDATE'::"text", 'DELETE'::"text"])))
);


ALTER TABLE "public"."audit_log_crmecoup_202605" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."audit_log_crmecoup_202606" (
    "id" bigint DEFAULT "nextval"('"public"."audit_log_crmecoup_id_seq"'::"regclass") NOT NULL,
    "org_id" "uuid" NOT NULL,
    "user_id" "uuid",
    "action" "text" NOT NULL,
    "table_name" "text" NOT NULL,
    "record_id" "text" NOT NULL,
    "diff_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "old_data" "jsonb",
    "ip" "inet",
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "audit_log_crmecoup_action_check" CHECK (("action" = ANY (ARRAY['INSERT'::"text", 'UPDATE'::"text", 'DELETE'::"text"])))
);


ALTER TABLE "public"."audit_log_crmecoup_202606" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."audit_log_crmecoup_202607" (
    "id" bigint DEFAULT "nextval"('"public"."audit_log_crmecoup_id_seq"'::"regclass") NOT NULL,
    "org_id" "uuid" NOT NULL,
    "user_id" "uuid",
    "action" "text" NOT NULL,
    "table_name" "text" NOT NULL,
    "record_id" "text" NOT NULL,
    "diff_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "old_data" "jsonb",
    "ip" "inet",
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "audit_log_crmecoup_action_check" CHECK (("action" = ANY (ARRAY['INSERT'::"text", 'UPDATE'::"text", 'DELETE'::"text"])))
);


ALTER TABLE "public"."audit_log_crmecoup_202607" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."audit_log_crmecoup_202608" (
    "id" bigint DEFAULT "nextval"('"public"."audit_log_crmecoup_id_seq"'::"regclass") NOT NULL,
    "org_id" "uuid" NOT NULL,
    "user_id" "uuid",
    "action" "text" NOT NULL,
    "table_name" "text" NOT NULL,
    "record_id" "text" NOT NULL,
    "diff_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "old_data" "jsonb",
    "ip" "inet",
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "audit_log_crmecoup_action_check" CHECK (("action" = ANY (ARRAY['INSERT'::"text", 'UPDATE'::"text", 'DELETE'::"text"])))
);


ALTER TABLE "public"."audit_log_crmecoup_202608" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."audit_log_crmecoup_202609" (
    "id" bigint DEFAULT "nextval"('"public"."audit_log_crmecoup_id_seq"'::"regclass") NOT NULL,
    "org_id" "uuid" NOT NULL,
    "user_id" "uuid",
    "action" "text" NOT NULL,
    "table_name" "text" NOT NULL,
    "record_id" "text" NOT NULL,
    "diff_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "old_data" "jsonb",
    "ip" "inet",
    "user_agent" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "audit_log_crmecoup_action_check" CHECK (("action" = ANY (ARRAY['INSERT'::"text", 'UPDATE'::"text", 'DELETE'::"text"])))
);


ALTER TABLE "public"."audit_log_crmecoup_202609" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."automation_contact_runs_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "automation_id" "uuid" NOT NULL,
    "contact_id" "uuid" NOT NULL,
    "run_count" integer DEFAULT 1 NOT NULL,
    "last_run_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."automation_contact_runs_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."automation_contact_runs_crmecoup" IS 'Fase 74-07: estado de dedup por (automação, contato) para frequency cap. Flag automation_frequency_cap.';



CREATE TABLE IF NOT EXISTS "public"."automation_draft_edges_crmecoup" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "automation_id" "uuid" NOT NULL,
    "source_node_id" "uuid" NOT NULL,
    "target_node_id" "uuid" NOT NULL,
    "source_handle" "text" DEFAULT 'default'::"text",
    "target_handle" "text" DEFAULT 'default'::"text",
    "condition_type" "text",
    "label" "text",
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."automation_draft_edges_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."automation_draft_nodes_crmecoup" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "automation_id" "uuid" NOT NULL,
    "node_type" "text" NOT NULL,
    "node_subtype" "text" NOT NULL,
    "label" "text",
    "config" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "position_x" real DEFAULT 0,
    "position_y" real DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."automation_draft_nodes_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."automation_edges_crmecoup" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "automation_id" "uuid" NOT NULL,
    "source_node_id" "uuid" NOT NULL,
    "target_node_id" "uuid" NOT NULL,
    "source_handle" "text" DEFAULT 'default'::"text",
    "target_handle" "text" DEFAULT 'default'::"text",
    "condition_type" "text",
    "label" "text",
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."automation_edges_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."automation_edges_crmecoup" IS 'Conexões (edges) entre nós no workflow';



COMMENT ON COLUMN "public"."automation_edges_crmecoup"."condition_type" IS 'Tipo de condição para a conexão (usado em branches)';



CREATE TABLE IF NOT EXISTS "public"."automation_executions_crmecoup" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "automation_id" "uuid" NOT NULL,
    "org_id" "uuid" NOT NULL,
    "trigger_data" "jsonb",
    "context_data" "jsonb",
    "status" "text" DEFAULT 'running'::"text",
    "started_at" timestamp with time zone DEFAULT "now"(),
    "completed_at" timestamp with time zone,
    "error_message" "text",
    "execution_log" "jsonb" DEFAULT '[]'::"jsonb",
    "total_nodes" integer DEFAULT 0,
    "completed_nodes" integer DEFAULT 0,
    "failed_nodes" integer DEFAULT 0,
    "skipped_nodes" integer DEFAULT 0,
    "paused_at" timestamp with time zone,
    "resume_at" timestamp with time zone,
    "current_node_id" "uuid",
    "context_snapshot" "jsonb",
    "awaiting_answer_node_id" "uuid",
    "awaiting_contact_id" "uuid",
    "retry_count" integer DEFAULT 0 NOT NULL,
    "last_retry_at" timestamp with time zone,
    "is_simulation" boolean DEFAULT false NOT NULL,
    CONSTRAINT "automation_executions_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'running'::"text", 'paused'::"text", 'completed'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."automation_executions_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."automation_executions_crmecoup" IS 'Histórico de execuções de automações';



COMMENT ON COLUMN "public"."automation_executions_crmecoup"."trigger_data" IS 'Dados do evento que disparou a automação';



COMMENT ON COLUMN "public"."automation_executions_crmecoup"."context_data" IS 'Contexto completo da execução com todos os dados relevantes';



COMMENT ON COLUMN "public"."automation_executions_crmecoup"."execution_log" IS 'Array com log detalhado de cada nó executado';



COMMENT ON COLUMN "public"."automation_executions_crmecoup"."awaiting_answer_node_id" IS 'Quando NOT NULL e status=paused, indica que execução está pausada aguardando resposta do contato (nó ai_question).';



COMMENT ON COLUMN "public"."automation_executions_crmecoup"."awaiting_contact_id" IS 'Contact que deve responder pra retomar execução pausada por ai_question. Webhook usa pra lookup.';



COMMENT ON COLUMN "public"."automation_executions_crmecoup"."is_simulation" IS 'true = execução de dry-run (simulate), sem side-effects. Fase 74-02.';



CREATE TABLE IF NOT EXISTS "public"."automation_node_executions_crmecoup" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "execution_id" "uuid" NOT NULL,
    "node_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text",
    "input_data" "jsonb",
    "output_data" "jsonb",
    "error_message" "text",
    "error_details" "jsonb",
    "started_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "duration_ms" integer
);


ALTER TABLE "public"."automation_node_executions_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."automation_node_executions_crmecoup" IS 'Execuções individuais de cada nó';



COMMENT ON COLUMN "public"."automation_node_executions_crmecoup"."duration_ms" IS 'Duração da execução do nó em milissegundos';



CREATE TABLE IF NOT EXISTS "public"."automation_nodes_crmecoup" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "automation_id" "uuid" NOT NULL,
    "node_type" "text" NOT NULL,
    "node_subtype" "text" NOT NULL,
    "label" "text",
    "config" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "position_x" real DEFAULT 0,
    "position_y" real DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."automation_nodes_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."automation_nodes_crmecoup" IS 'Nós (steps) individuais de cada automação';



COMMENT ON COLUMN "public"."automation_nodes_crmecoup"."node_type" IS 'Categoria do nó: trigger, condition, action, delay, utility';



COMMENT ON COLUMN "public"."automation_nodes_crmecoup"."node_subtype" IS 'Tipo específico dentro da categoria';



COMMENT ON COLUMN "public"."automation_nodes_crmecoup"."config" IS 'Configuração JSON do nó (template, delays, condições, etc)';



CREATE TABLE IF NOT EXISTS "public"."automation_templates_crmecoup" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "category" "text",
    "icon" "text",
    "template_data" "jsonb" NOT NULL,
    "is_public" boolean DEFAULT true,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "usage_count" integer DEFAULT 0
);


ALTER TABLE "public"."automation_templates_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."automation_templates_crmecoup" IS 'Templates pré-configurados de automações para uso rápido';



CREATE TABLE IF NOT EXISTS "public"."automation_versions_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "automation_id" "uuid" NOT NULL,
    "org_id" "uuid" NOT NULL,
    "version" integer NOT NULL,
    "graph" "jsonb" NOT NULL,
    "published_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "published_by" "uuid"
);


ALTER TABLE "public"."automation_versions_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."automation_versions_crmecoup" IS 'Fase 74-08: snapshots de versões publicadas para rollback.';



CREATE TABLE IF NOT EXISTS "public"."automations_crmecoup" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "is_active" boolean DEFAULT false,
    "trigger_type" "text" NOT NULL,
    "trigger_config" "jsonb" DEFAULT '{}'::"jsonb",
    "canvas_data" "jsonb" DEFAULT '{"zoom": 1, "position": [0, 0]}'::"jsonb",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "last_run_at" timestamp with time zone,
    "execution_count" integer DEFAULT 0,
    "success_count" integer DEFAULT 0,
    "failure_count" integer DEFAULT 0,
    "once_per_contact" boolean DEFAULT false NOT NULL,
    "cooldown_minutes" integer,
    "has_draft" boolean DEFAULT false NOT NULL,
    "active_version" integer DEFAULT 1 NOT NULL
);


ALTER TABLE "public"."automations_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."automations_crmecoup" IS 'Tabela principal de automações com workflow visual';



COMMENT ON COLUMN "public"."automations_crmecoup"."trigger_type" IS 'Tipo de gatilho que inicia a automação';



COMMENT ON COLUMN "public"."automations_crmecoup"."trigger_config" IS 'Configuração JSON específica do trigger (ex: channel_id, keywords, etc)';



COMMENT ON COLUMN "public"."automations_crmecoup"."canvas_data" IS 'Dados visuais do canvas (zoom, posição)';



CREATE TABLE IF NOT EXISTS "public"."boosts_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "boost_type" "text" DEFAULT 'automation'::"text" NOT NULL,
    "automation_id" "uuid",
    "status" "text" DEFAULT 'draft'::"text" NOT NULL,
    "total_leads" integer DEFAULT 0,
    "processed_leads" integer DEFAULT 0,
    "successful_leads" integer DEFAULT 0,
    "failed_leads" integer DEFAULT 0,
    "config" "jsonb" DEFAULT '{}'::"jsonb",
    "started_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."boosts_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."campaign_filters_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "campaign_id" "uuid" NOT NULL,
    "filter_type" "text" NOT NULL,
    "filter_config" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "campaign_filters_crmecoup_filter_type_check" CHECK (("filter_type" = ANY (ARRAY['deals'::"text", 'contacts'::"text", 'tags'::"text", 'custom'::"text", 'custom_field'::"text"])))
);


ALTER TABLE "public"."campaign_filters_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."campaign_filters_crmecoup" IS 'Filtros para seleção de contatos em campanhas (deals, tags, custom)';



CREATE TABLE IF NOT EXISTS "public"."campaign_stats_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "campaign_id" "uuid" NOT NULL,
    "date" "date" NOT NULL,
    "hour" integer,
    "sent_count" integer DEFAULT 0,
    "delivered_count" integer DEFAULT 0,
    "read_count" integer DEFAULT 0,
    "replied_count" integer DEFAULT 0,
    "failed_count" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."campaign_stats_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."campaign_stats_crmecoup" IS 'Estatísticas detalhadas de campanhas por data/hora';



CREATE TABLE IF NOT EXISTS "public"."channels_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "type" "text" NOT NULL,
    "provider" "text" NOT NULL,
    "config_json" "jsonb" DEFAULT '{}'::"jsonb",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "channels_crmecoup_type_check" CHECK (("type" = ANY (ARRAY['whatsapp'::"text", 'email'::"text", 'sms'::"text", 'telegram'::"text", 'facebook'::"text", 'ig'::"text", 'webchat'::"text", 'whatsapp_cloud'::"text", 'whatsapp_gupshup'::"text"])))
);


ALTER TABLE "public"."channels_crmecoup" OWNER TO "postgres";


COMMENT ON COLUMN "public"."channels_crmecoup"."type" IS 'Canal tipo. Valores: whatsapp (UazAPI), whatsapp_cloud (Meta direto, escondido para novos canais), whatsapp_gupshup (Gupshup BSP), email, sms, telegram, facebook, ig, webchat.';



CREATE TABLE IF NOT EXISTS "public"."client_payments_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "reseller_org_id" "uuid",
    "contact_id" "uuid",
    "created_by_user_id" "uuid",
    "asaas_customer_id" "text",
    "asaas_payment_id" "text",
    "external_reference" "text",
    "value_cents" integer NOT NULL,
    "net_value_cents" integer,
    "billing_type" "text" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "due_date" "date" NOT NULL,
    "description" "text",
    "invoice_url" "text",
    "bank_slip_url" "text",
    "pix_qr_code" "text",
    "pix_copy_paste" "text",
    "discount_value_cents" integer,
    "fine_percent" numeric(5,2),
    "interest_percent" numeric(5,2),
    "paid_at" timestamp with time zone,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "client_payments_crmecoup_billing_type_check" CHECK (("billing_type" = ANY (ARRAY['UNDEFINED'::"text", 'PIX'::"text", 'BOLETO'::"text", 'CREDIT_CARD'::"text", 'TRANSFER'::"text", 'DEPOSIT'::"text"]))),
    CONSTRAINT "client_payments_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'confirmed'::"text", 'received'::"text", 'overdue'::"text", 'refunded'::"text", 'chargeback'::"text", 'canceled'::"text"]))),
    CONSTRAINT "client_payments_crmecoup_value_cents_check" CHECK (("value_cents" > 0))
);


ALTER TABLE "public"."client_payments_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."client_payments_crmecoup" IS 'Fase 22: cobrancas feitas pelo reseller ao cliente final via subconta Asaas. Dinheiro cai na conta do reseller; nos apenas rastreamos.';



CREATE TABLE IF NOT EXISTS "public"."clientes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "nome" "text" NOT NULL,
    "segmento" "text",
    "data_cadastro" timestamp without time zone DEFAULT "now"(),
    "ca_meta_ads" "text",
    "ca_google_ads" "text",
    "orcamento_meta_ads" numeric,
    "orcamento_google_ads" numeric,
    "ativo" boolean DEFAULT true
);


ALTER TABLE "public"."clientes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."clientes_chatwoot_uazapi" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "nome_cliente" "text",
    "telefone_cliente" "text",
    "nome_instancia_uazapi" "text",
    "token_uazapi" "text",
    "id_chatwoot" "text",
    "id_inbox_chatwoot" "text",
    "url_chatwoot" "text",
    "api_token_chatwoot" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "nome_canal_chatwoot" "text"
);


ALTER TABLE "public"."clientes_chatwoot_uazapi" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."contact_tags_crmecoup" (
    "contact_id" "uuid" NOT NULL,
    "tag_id" "uuid" NOT NULL,
    "org_id" "uuid" NOT NULL,
    "added_by" "uuid",
    "added_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."contact_tags_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."contact_tags_crmecoup" IS 'Fase 26-06: associacao contato <-> tag, com org_id denormalizado para RLS performatica e trigger tag_added.';



CREATE TABLE IF NOT EXISTS "public"."conversation_reads_crmecoup" (
    "conversation_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "org_id" "uuid" NOT NULL,
    "last_read_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."conversation_reads_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."conversation_reads_crmecoup" IS 'Fase 70-02: leitura por usuário (per-user unread). last_read_at marca quando o usuário leu a conversa.';



CREATE TABLE IF NOT EXISTS "public"."conversation_sla_config_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "first_response_warning_minutes" integer DEFAULT 30 NOT NULL,
    "first_response_breach_minutes" integer DEFAULT 60 NOT NULL,
    "resolution_warning_minutes" integer DEFAULT 240 NOT NULL,
    "resolution_breach_minutes" integer DEFAULT 480 NOT NULL,
    "business_hours_only" boolean DEFAULT false NOT NULL,
    "business_hours_start" time without time zone DEFAULT '09:00:00'::time without time zone,
    "business_hours_end" time without time zone DEFAULT '18:00:00'::time without time zone,
    "business_hours_timezone" "text" DEFAULT 'America/Sao_Paulo'::"text",
    "enabled" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "csc_first_response_order" CHECK (("first_response_warning_minutes" < "first_response_breach_minutes")),
    CONSTRAINT "csc_positive_minutes" CHECK ((("first_response_warning_minutes" > 0) AND ("first_response_breach_minutes" > 0) AND ("resolution_warning_minutes" > 0) AND ("resolution_breach_minutes" > 0))),
    CONSTRAINT "csc_resolution_order" CHECK (("resolution_warning_minutes" < "resolution_breach_minutes"))
);


ALTER TABLE "public"."conversation_sla_config_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."conversation_tags_crmecoup" (
    "conversation_id" "uuid" NOT NULL,
    "tag_id" "uuid" NOT NULL,
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."conversation_tags_crmecoup" OWNER TO "postgres";


COMMENT ON COLUMN "public"."conversation_tags_crmecoup"."org_id" IS 'Denormalizado da conversation. Sincronizado por trg_conversation_tags_sync_org_id. Fase 36-01.';



CREATE TABLE IF NOT EXISTS "public"."conversation_views_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "user_id" "uuid",
    "name" "text" NOT NULL,
    "filters" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "sort_field" "text" DEFAULT 'last_message_at'::"text",
    "sort_direction" "text" DEFAULT 'desc'::"text",
    "visibility" "text" DEFAULT 'personal'::"text" NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    "icon" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "conversation_views_crmecoup_visibility_check" CHECK (("visibility" = ANY (ARRAY['personal'::"text", 'shared'::"text"])))
);


ALTER TABLE "public"."conversation_views_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."conversation_views_crmecoup" IS 'Views customizadas: filtros salvos como abas na lista de conversas.';



CREATE TABLE IF NOT EXISTS "public"."crm_activities_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "type" "text" NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "due_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "assignee_id" "uuid",
    "contact_id" "uuid",
    "deal_id" "uuid",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "crm_activities_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'completed'::"text", 'cancelled'::"text"]))),
    CONSTRAINT "crm_activities_crmecoup_type_check" CHECK (("type" = ANY (ARRAY['call'::"text", 'meeting'::"text", 'note'::"text", 'task'::"text"])))
);


ALTER TABLE "public"."crm_activities_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."crm_activities_crmecoup" IS 'Atividades de CRM (calls, meetings, notes, tasks) atreladas a contacts e/ou deals. Criadas via automation node create_activity ou UI manualmente.';



CREATE TABLE IF NOT EXISTS "public"."crm_rules_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "if_tag" "text",
    "if_intent" "text",
    "then_stage_id" "uuid" NOT NULL,
    "then_assign_user_id" "uuid",
    "active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."crm_rules_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."csat_responses_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "conversation_id" "uuid",
    "contact_id" "uuid",
    "survey_type" "text" DEFAULT 'csat'::"text" NOT NULL,
    "score" integer NOT NULL,
    "comment" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "csat_responses_crmecoup_survey_type_check" CHECK (("survey_type" = ANY (ARRAY['csat'::"text", 'nps'::"text"]))),
    CONSTRAINT "csat_score_range" CHECK (((("survey_type" = 'csat'::"text") AND (("score" >= 1) AND ("score" <= 5))) OR (("survey_type" = 'nps'::"text") AND (("score" >= 0) AND ("score" <= 10)))))
);


ALTER TABLE "public"."csat_responses_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."csat_responses_crmecoup" IS 'Fase 76-04: respostas de CSAT/NPS pós-atendimento.';



COMMENT ON CONSTRAINT "csat_score_range" ON "public"."csat_responses_crmecoup" IS 'CSAT 1-5, NPS 0-10. Backstop contra nota fora da faixa que corromperia média/NPS.';



CREATE TABLE IF NOT EXISTS "public"."custom_ai_tools_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "display_name" "text" NOT NULL,
    "description" "text",
    "category" "text" DEFAULT 'custom'::"text",
    "input_schema" "jsonb" DEFAULT '{"type": "object", "properties": {}}'::"jsonb" NOT NULL,
    "output_schema" "jsonb" DEFAULT '{"type": "object"}'::"jsonb",
    "steps" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "connections" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "icon" "text" DEFAULT 'Wrench'::"text",
    "color" "text" DEFAULT '#6366f1'::"text",
    "is_active" boolean DEFAULT true,
    "is_system_tool" boolean DEFAULT false,
    "execution_count" integer DEFAULT 0,
    "last_executed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "output_template" "jsonb",
    CONSTRAINT "custom_ai_tools_crmecoup_category_check" CHECK (("category" = ANY (ARRAY['custom'::"text", 'integration'::"text", 'data'::"text", 'utility'::"text"])))
);


ALTER TABLE "public"."custom_ai_tools_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."custom_ai_tools_crmecoup" IS 'Tools customizadas criadas visualmente pelos usuários';



COMMENT ON COLUMN "public"."custom_ai_tools_crmecoup"."name" IS 'Nome único da tool (snake_case) usado pela IA';



COMMENT ON COLUMN "public"."custom_ai_tools_crmecoup"."input_schema" IS 'JSON Schema dos parâmetros de entrada';



COMMENT ON COLUMN "public"."custom_ai_tools_crmecoup"."steps" IS 'Array de steps do workflow visual';



COMMENT ON COLUMN "public"."custom_ai_tools_crmecoup"."connections" IS 'Array de conexões entre steps';



COMMENT ON COLUMN "public"."custom_ai_tools_crmecoup"."output_template" IS 'Template de mapping para output final. Suporta {{step_X_output.field}} via interpolateConfig.
   NULL = retorna ultimo stepResult cru (legacy). Introducido em fase 49-01.';



CREATE TABLE IF NOT EXISTS "public"."custom_fields_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "field_type" "text" DEFAULT 'text'::"text" NOT NULL,
    "entity_type" "text" DEFAULT 'lead'::"text" NOT NULL,
    "description" "text",
    "is_private" boolean DEFAULT false NOT NULL,
    "is_always_visible" boolean DEFAULT false NOT NULL,
    "group_name" "text",
    "position" integer DEFAULT 0 NOT NULL,
    "options" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "custom_fields_entity_type_check" CHECK (("entity_type" = ANY (ARRAY['lead'::"text", 'deal'::"text"]))),
    CONSTRAINT "custom_fields_field_type_check" CHECK (("field_type" = ANY (ARRAY['text'::"text", 'number'::"text", 'date'::"text", 'select'::"text", 'multiselect'::"text", 'boolean'::"text", 'url'::"text", 'email'::"text", 'phone'::"text"])))
);


ALTER TABLE "public"."custom_fields_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."custom_tool_executions_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "tool_id" "uuid" NOT NULL,
    "org_id" "uuid" NOT NULL,
    "input_data" "jsonb",
    "output_data" "jsonb",
    "steps_executed" "jsonb" DEFAULT '[]'::"jsonb",
    "status" "text" DEFAULT 'running'::"text" NOT NULL,
    "error_message" "text",
    "error_details" "jsonb",
    "duration_ms" integer,
    "started_at" timestamp with time zone DEFAULT "now"(),
    "completed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "custom_tool_executions_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['running'::"text", 'success'::"text", 'failed'::"text", 'timeout'::"text"])))
);


ALTER TABLE "public"."custom_tool_executions_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."custom_tool_executions_crmecoup" IS 'Histórico de execuções de custom tools';



COMMENT ON COLUMN "public"."custom_tool_executions_crmecoup"."steps_executed" IS 'Log detalhado de cada step executado';



CREATE TABLE IF NOT EXISTS "public"."deal_attachments_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "deal_id" "uuid" NOT NULL,
    "storage_path" "text" NOT NULL,
    "file_name" "text" NOT NULL,
    "file_size_bytes" bigint,
    "mime_type" "text",
    "uploaded_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."deal_attachments_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."deal_attachments_crmecoup" IS 'Metadata de anexos do deal. Binario no bucket privado deal-attachments, path <org_id>/<deal_id>/<ts>_<nome>. Fase 71.';



CREATE TABLE IF NOT EXISTS "public"."deal_products_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "deal_id" "uuid" NOT NULL,
    "product_id" "uuid",
    "name" "text" NOT NULL,
    "quantity" numeric(12,2) DEFAULT 1 NOT NULL,
    "unit_price" numeric(12,2) DEFAULT 0 NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "discount" numeric DEFAULT 0,
    "addition" numeric DEFAULT 0,
    "freight" numeric DEFAULT 0,
    CONSTRAINT "deal_products_addition_nneg" CHECK (("addition" >= (0)::numeric)),
    CONSTRAINT "deal_products_crmecoup_quantity_check" CHECK (("quantity" >= (0)::numeric)),
    CONSTRAINT "deal_products_crmecoup_unit_price_check" CHECK (("unit_price" >= (0)::numeric)),
    CONSTRAINT "deal_products_discount_nneg" CHECK (("discount" >= (0)::numeric)),
    CONSTRAINT "deal_products_freight_nneg" CHECK (("freight" >= (0)::numeric))
);

ALTER TABLE ONLY "public"."deal_products_crmecoup" REPLICA IDENTITY FULL;


ALTER TABLE "public"."deal_products_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."deal_products_crmecoup" IS 'Linhas de produto de um deal. name/quantity/unit_price espelham o DealProductsSection. product_id opcional (catalogo). Fase 71.';



CREATE TABLE IF NOT EXISTS "public"."deal_tags_crmecoup" (
    "deal_id" "uuid" NOT NULL,
    "tag_id" "uuid" NOT NULL,
    "org_id" "uuid" NOT NULL,
    "added_by" "uuid",
    "added_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."deal_tags_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."deal_tags_crmecoup" IS 'Fase 26-06: associacao deal <-> tag, com org_id denormalizado (backfilled do deal). RLS via get_current_org_id().';



CREATE TABLE IF NOT EXISTS "public"."departments_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."departments_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."discount_rules_ecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "min_services" integer NOT NULL,
    "max_services" integer NOT NULL,
    "discount_percentage" integer NOT NULL,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."discount_rules_ecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."export_jobs_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "requested_by" "uuid" NOT NULL,
    "status" "text" DEFAULT 'queued'::"text" NOT NULL,
    "download_url" "text",
    "download_path" "text",
    "file_size_bytes" bigint,
    "manifest_json" "jsonb",
    "error" "text",
    "started_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "export_jobs_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['queued'::"text", 'processing'::"text", 'ready'::"text", 'failed'::"text", 'expired'::"text"])))
);


ALTER TABLE "public"."export_jobs_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."export_jobs_crmecoup" IS 'Jobs de export LGPD (Art. 18). 1 row por solicitacao. Retencao 7 dias apos ready (worker separado pode marcar expired).';



COMMENT ON COLUMN "public"."export_jobs_crmecoup"."status" IS 'queued -> worker ainda nao processou; processing -> worker alocou; ready -> ZIP pronto e download_url preenchido; failed -> ver coluna error; expired -> url expirou (>24h apos completed_at)';



CREATE TABLE IF NOT EXISTS "public"."gupshup_templates_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "channel_id" "uuid" NOT NULL,
    "gupshup_template_id" "text" NOT NULL,
    "name" "text" NOT NULL,
    "language" "text" NOT NULL,
    "category" "text" NOT NULL,
    "status" "text" NOT NULL,
    "components_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "quality_rating" "text",
    "last_synced_at" timestamp with time zone DEFAULT "now"(),
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "gupshup_templates_crmecoup_category_check" CHECK (("category" = ANY (ARRAY['MARKETING'::"text", 'UTILITY'::"text", 'AUTHENTICATION'::"text"]))),
    CONSTRAINT "gupshup_templates_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['APPROVED'::"text", 'PENDING'::"text", 'REJECTED'::"text", 'PAUSED'::"text", 'FLAGGED'::"text", 'DISABLED'::"text"])))
);


ALTER TABLE "public"."gupshup_templates_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."gupshup_templates_crmecoup" IS 'Cache de message templates aprovados na Gupshup BSP. Sync via gupshup-templates-sync edge function.';



CREATE TABLE IF NOT EXISTS "public"."gupshup_webhook_events_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "channel_id" "uuid" NOT NULL,
    "org_id" "uuid",
    "event_type" "text" NOT NULL,
    "gupshup_message_id" "text",
    "payload_json" "jsonb" NOT NULL,
    "processed" boolean DEFAULT false,
    "processing_status" "text",
    "error_message" "text",
    "retry_count" integer DEFAULT 0,
    "received_at" timestamp with time zone DEFAULT "now"(),
    "processed_at" timestamp with time zone
);


ALTER TABLE "public"."gupshup_webhook_events_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."gupshup_webhook_events_crmecoup" IS 'Auditoria + idempotencia de eventos recebidos no gupshup-webhook. UNIQUE(channel_id, gupshup_message_id, event_type) garante reprocesso seguro.';



CREATE TABLE IF NOT EXISTS "public"."interactions_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "contact_id" "uuid" NOT NULL,
    "deal_id" "uuid",
    "interaction_type" "text" NOT NULL,
    "title" "text",
    "notes" "text" NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "occurred_at" timestamp with time zone DEFAULT "now"(),
    "created_at" timestamp with time zone DEFAULT "now"(),
    "created_by" "uuid",
    CONSTRAINT "interactions_crmecoup_interaction_type_check" CHECK (("interaction_type" = ANY (ARRAY['call'::"text", 'meeting'::"text", 'note'::"text", 'email'::"text", 'whatsapp'::"text", 'other'::"text"])))
);


ALTER TABLE "public"."interactions_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."interactions_crmecoup" IS 'Registro de todas as interações com contatos (ligações, reuniões, notas, emails)';



COMMENT ON COLUMN "public"."interactions_crmecoup"."interaction_type" IS 'Tipo: call, meeting, note, email, whatsapp, other';



COMMENT ON COLUMN "public"."interactions_crmecoup"."metadata" IS 'Dados adicionais em formato JSON (duração, participantes, anexos, etc)';



COMMENT ON COLUMN "public"."interactions_crmecoup"."occurred_at" IS 'Quando a interação ocorreu (pode ser diferente de created_at)';



COMMENT ON COLUMN "public"."interactions_crmecoup"."created_by" IS 'Usuário que registrou a interação (NULL se foi AI)';



CREATE TABLE IF NOT EXISTS "public"."knowledge_base_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "content" "text" NOT NULL,
    "embedding" "public"."vector"(1536),
    "metadata_json" "jsonb" DEFAULT '{}'::"jsonb",
    "source_type" "text" NOT NULL,
    "source_reference" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "embedding_model" "text",
    "document_group_id" "uuid",
    "chunk_index" integer DEFAULT 0 NOT NULL,
    "chunk_count" integer DEFAULT 1 NOT NULL,
    CONSTRAINT "knowledge_base_crmecoup_source_type_check" CHECK (("source_type" = ANY (ARRAY['manual'::"text", 'file'::"text", 'url'::"text"])))
);


ALTER TABLE "public"."knowledge_base_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."knowledge_base_crmecoup" IS 'Base de conhecimento com embeddings para busca semântica';



COMMENT ON COLUMN "public"."knowledge_base_crmecoup"."embedding" IS 'Vetor de embedding (1536 dimensões para OpenAI ada-002)';



COMMENT ON COLUMN "public"."knowledge_base_crmecoup"."embedding_model" IS 'Modelo OpenAI que gerou o embedding desta row. Busca filtra por modelo para nunca comparar espacos vetoriais diferentes.';



COMMENT ON COLUMN "public"."knowledge_base_crmecoup"."document_group_id" IS 'Agrupa chunks de um mesmo documento original. =id para docs single-chunk legados.';



CREATE TABLE IF NOT EXISTS "public"."lists_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."lists_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."loss_reasons_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "is_required" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."loss_reasons_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."macros_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "user_id" "uuid",
    "name" "text" NOT NULL,
    "description" "text",
    "actions" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "visibility" "text" DEFAULT 'personal'::"text" NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "macros_crmecoup_visibility_check" CHECK (("visibility" = ANY (ARRAY['personal'::"text", 'shared'::"text"])))
);


ALTER TABLE "public"."macros_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."macros_crmecoup" IS 'Macros: acoes compostas 1-click para atendentes. Actions e um array JSONB de steps sequenciais.';



CREATE TABLE IF NOT EXISTS "public"."message_templates_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "category" "text",
    "content" "text" NOT NULL,
    "variables" "jsonb" DEFAULT '[]'::"jsonb",
    "is_active" boolean DEFAULT true,
    "usage_count" integer DEFAULT 0,
    "last_used_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "created_by" "uuid",
    "media_url" "text",
    "media_type" "text",
    "media_mime" "text",
    "media_filename" "text",
    "media_size" bigint,
    CONSTRAINT "message_templates_media_consistency" CHECK ((("media_url" IS NULL) OR (("media_type" IS NOT NULL) AND ("media_mime" IS NOT NULL)))),
    CONSTRAINT "message_templates_media_type_valid" CHECK ((("media_type" IS NULL) OR ("media_type" = ANY (ARRAY['image'::"text", 'video'::"text", 'audio'::"text", 'document'::"text"]))))
);


ALTER TABLE "public"."message_templates_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."message_templates_crmecoup" IS 'Templates de mensagens reutilizáveis com variáveis dinâmicas';



COMMENT ON COLUMN "public"."message_templates_crmecoup"."category" IS 'Categoria: marketing, support, sales, onboarding, etc';



COMMENT ON COLUMN "public"."message_templates_crmecoup"."content" IS 'Conteúdo do template com variáveis no formato {{nome}}';



COMMENT ON COLUMN "public"."message_templates_crmecoup"."variables" IS 'Array JSON com nomes das variáveis disponíveis no template';



COMMENT ON COLUMN "public"."message_templates_crmecoup"."usage_count" IS 'Contador de quantas vezes o template foi usado';



COMMENT ON COLUMN "public"."message_templates_crmecoup"."media_url" IS 'URL (formato público do bucket media-files) do anexo do template; envio ao provedor usa signed URL';



COMMENT ON COLUMN "public"."message_templates_crmecoup"."media_type" IS 'image | video | audio | document (canônico)';



COMMENT ON COLUMN "public"."message_templates_crmecoup"."media_mime" IS 'MIME real do arquivo (ex: image/png, application/pdf)';



COMMENT ON COLUMN "public"."message_templates_crmecoup"."media_filename" IS 'Nome original do arquivo (filename de documento no envio)';



COMMENT ON COLUMN "public"."message_templates_crmecoup"."media_size" IS 'Tamanho em bytes (validação de limite por canal)';



CREATE TABLE IF NOT EXISTS "public"."metricas_criativos_meta" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "cliente_id" "uuid",
    "ca_meta_ads" "text" NOT NULL,
    "data" "date" NOT NULL,
    "ad_id" "text" NOT NULL,
    "ad_name" "text",
    "creative_id" "text",
    "creative_name" "text",
    "creative_type" "text",
    "ad_format" "text",
    "thumbnail_url" "text",
    "image_url" "text",
    "video_url" "text",
    "campaign_id" "text",
    "campaign_name" "text",
    "adset_id" "text",
    "adset_name" "text",
    "impressions" bigint DEFAULT 0,
    "reach" bigint DEFAULT 0,
    "clicks" integer DEFAULT 0,
    "ctr" numeric(10,4) DEFAULT 0,
    "cpc" numeric(10,2) DEFAULT 0,
    "cpm" numeric(10,2) DEFAULT 0,
    "frequency" numeric(10,2) DEFAULT 0,
    "valor_investido" numeric(12,2) DEFAULT 0,
    "conversas" integer DEFAULT 0,
    "vendas" integer DEFAULT 0,
    "valor_conversoes" numeric(12,2) DEFAULT 0,
    "roas" numeric(10,2) DEFAULT 0,
    "taxa_conversao" numeric(10,4) DEFAULT 0,
    "reactions" integer DEFAULT 0,
    "comments" integer DEFAULT 0,
    "shares" integer DEFAULT 0,
    "saves" integer DEFAULT 0,
    "video_views" integer DEFAULT 0,
    "video_avg_watch_time" numeric(10,2) DEFAULT 0,
    "video_p25_watched" integer DEFAULT 0,
    "video_p50_watched" integer DEFAULT 0,
    "video_p75_watched" integer DEFAULT 0,
    "video_p100_watched" integer DEFAULT 0,
    "video_completion_rate" numeric(10,4) DEFAULT 0,
    "placement_feed_impressions" integer DEFAULT 0,
    "placement_stories_impressions" integer DEFAULT 0,
    "placement_reels_impressions" integer DEFAULT 0,
    "placement_search_impressions" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."metricas_criativos_meta" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."metricas_google_ads" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "ca_google_ads" "text" NOT NULL,
    "data" "date" NOT NULL,
    "valor_investido" "text",
    "conversas" integer,
    "custo_por_conversa" "text",
    "vendas" integer,
    "custo_por_venda" "text",
    "cliente_id" "uuid",
    "cliente" "text"
);


ALTER TABLE "public"."metricas_google_ads" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."metricas_meta_ads" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "ca_meta_ads" "text" NOT NULL,
    "data" "date" NOT NULL,
    "valor_investido" "text",
    "conversas" integer,
    "custo_por_conversa" "text",
    "vendas" integer,
    "custo_por_venda" "text",
    "cliente_id" "uuid",
    "cliente" "text",
    "update" timestamp with time zone DEFAULT ("now"() AT TIME ZONE 'utc'::"text"),
    "impressions" bigint DEFAULT 0,
    "reach" bigint DEFAULT 0,
    "frequency" numeric(10,2) DEFAULT 0,
    "clicks" integer DEFAULT 0,
    "ctr" numeric(10,4) DEFAULT 0,
    "cpc" numeric(10,2) DEFAULT 0,
    "cpm" numeric(10,2) DEFAULT 0,
    "roas" numeric(10,2) DEFAULT 0,
    "valor_conversoes" numeric(12,2) DEFAULT 0,
    "taxa_conversao" numeric(10,4) DEFAULT 0,
    "post_reactions" integer DEFAULT 0,
    "post_comments" integer DEFAULT 0,
    "post_shares" integer DEFAULT 0,
    "post_saves" integer DEFAULT 0,
    "video_views" integer DEFAULT 0,
    "video_avg_watch_time" numeric(10,2) DEFAULT 0,
    "video_p25_watched" integer DEFAULT 0,
    "video_p50_watched" integer DEFAULT 0,
    "video_p75_watched" integer DEFAULT 0,
    "video_p100_watched" integer DEFAULT 0,
    "campaign_id" "text",
    "campaign_name" "text",
    "adset_id" "text",
    "adset_name" "text",
    "ad_id" "text",
    "ad_name" "text"
);


ALTER TABLE "public"."metricas_meta_ads" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."org_webhooks_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "url" "text" NOT NULL,
    "event" "text" NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."org_webhooks_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."pipelines_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "is_default" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."pipelines_crmecoup" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."organization_stats_view" WITH ("security_invoker"='true') AS
 SELECT "o"."id" AS "org_id",
    "o"."name" AS "org_name",
    "o"."created_at",
    "o"."lead_creation_mode",
    "count"(DISTINCT "m"."user_id") AS "total_users",
    "count"(DISTINCT "p"."id") AS "total_pipelines",
    "count"(DISTINCT "d"."id") AS "total_deals",
    "count"(DISTINCT "c"."id") AS "total_contacts",
    "count"(DISTINCT "conv"."id") AS "total_conversations",
    "count"(DISTINCT "ch"."id") AS "total_channels",
    COALESCE("sum"("d"."value"), (0)::numeric) AS "total_pipeline_value",
    "count"(DISTINCT
        CASE
            WHEN ("d"."created_at" > ("now"() - '30 days'::interval)) THEN "d"."id"
            ELSE NULL::"uuid"
        END) AS "deals_last_30_days",
    "count"(DISTINCT
        CASE
            WHEN ("conv"."created_at" > ("now"() - '30 days'::interval)) THEN "conv"."id"
            ELSE NULL::"uuid"
        END) AS "conversations_last_30_days"
   FROM (((((("public"."organizations_crmecoup" "o"
     LEFT JOIN "public"."memberships_crmecoup" "m" ON (("o"."id" = "m"."org_id")))
     LEFT JOIN "public"."pipelines_crmecoup" "p" ON (("o"."id" = "p"."org_id")))
     LEFT JOIN "public"."deals_crmecoup" "d" ON (("o"."id" = "d"."org_id")))
     LEFT JOIN "public"."contacts_crmecoup" "c" ON (("o"."id" = "c"."org_id")))
     LEFT JOIN "public"."conversations_crmecoup" "conv" ON (("o"."id" = "conv"."org_id")))
     LEFT JOIN "public"."channels_crmecoup" "ch" ON (("o"."id" = "ch"."org_id")))
  GROUP BY "o"."id", "o"."name", "o"."created_at", "o"."lead_creation_mode";


ALTER VIEW "public"."organization_stats_view" OWNER TO "postgres";


COMMENT ON VIEW "public"."organization_stats_view" IS 'View com estatísticas agregadas de cada organização para uso no painel administrativo';



CREATE TABLE IF NOT EXISTS "public"."pedidos_donvicente" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "pedido" "text",
    "codigo_da_loja" "text",
    "nome_da_loja" "text",
    "tipo_do_pedido" "text",
    "turno" "text",
    "canal_de_venda" "text",
    "numero_do_pedido_no_parceiro" "text",
    "data_da_venda" "text",
    "consumidor" "text",
    "tem_cupom" "text",
    "pagamento" "text",
    "esta_cancelado" "text",
    "itens" "text",
    "entrega" "text",
    "entregador" "text",
    "bairro" "text",
    "cep" "text",
    "acrescimo" "text",
    "motivo_de_acrescimo" "text",
    "desconto" "text",
    "motivo_do_desconto" "text",
    "total" "text",
    "total_taxa_de_servico" "text",
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."pedidos_donvicente" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."permissions_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "display_name" "text" NOT NULL,
    "description" "text",
    "category" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."permissions_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."permissions_crmecoup" IS 'Permissões granulares do sistema';



CREATE TABLE IF NOT EXISTS "public"."pipeline_rules_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "is_active" boolean DEFAULT true,
    "priority" integer DEFAULT 0,
    "conditions" "jsonb" DEFAULT '{}'::"jsonb",
    "target_pipeline_id" "uuid" NOT NULL,
    "target_stage_id" "uuid",
    "assignee_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."pipeline_rules_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."pipeline_rules_crmecoup" IS 'Sistema de regras para atribuição automática de deals a pipelines específicos baseado em condições configuráveis';



CREATE TABLE IF NOT EXISTS "public"."plans_ecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "slug" "text" NOT NULL,
    "name" "text" NOT NULL,
    "audience" "text" DEFAULT 'reseller'::"text" NOT NULL,
    "base_price_cents" integer DEFAULT 0 NOT NULL,
    "client_allowance" integer,
    "overage_per_client_cents" integer,
    "limits_jsonb" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "features_jsonb" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "plans_ecoup_audience_check" CHECK (("audience" = ANY (ARRAY['reseller'::"text", 'end_customer'::"text", 'platform'::"text"]))),
    CONSTRAINT "plans_ecoup_base_price_cents_check" CHECK (("base_price_cents" >= 0))
);


ALTER TABLE "public"."plans_ecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."plans_ecoup" IS 'Fase 22: planos de subscription reseller (Starter/Pro/Unlimited). Populado em migration 22-02.';



CREATE TABLE IF NOT EXISTS "public"."products_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "sku" "text",
    "price" numeric(12,2) DEFAULT 0 NOT NULL,
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."products_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."profiles_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "org_id" "uuid" NOT NULL,
    "nome" "text" NOT NULL,
    "nome_usuario" "text",
    "email" "text" NOT NULL,
    "telefone" "text",
    "cargo" "text",
    "avatar_url" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."profiles_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."profiles_crmecoup" IS 'Perfis de usuários específicos do sistema CRM';



COMMENT ON COLUMN "public"."profiles_crmecoup"."nome" IS 'Nome completo do usuário';



COMMENT ON COLUMN "public"."profiles_crmecoup"."nome_usuario" IS 'Nome de usuário/apelido opcional';



COMMENT ON COLUMN "public"."profiles_crmecoup"."email" IS 'Email do usuário';



COMMENT ON COLUMN "public"."profiles_crmecoup"."telefone" IS 'Telefone de contato';



COMMENT ON COLUMN "public"."profiles_crmecoup"."cargo" IS 'Cargo/função na empresa';



COMMENT ON COLUMN "public"."profiles_crmecoup"."avatar_url" IS 'URL da foto de perfil';



CREATE TABLE IF NOT EXISTS "public"."profiles_ecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "nome" "text" NOT NULL,
    "email" "text" NOT NULL,
    "telefone" "text",
    "cargo" "text",
    "nome_usuario" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."profiles_ecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."proposal_items_ecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "proposal_id" "uuid" NOT NULL,
    "service_id" "uuid" NOT NULL,
    "quantity" integer DEFAULT 1 NOT NULL,
    "unit_price" numeric NOT NULL,
    "total_price" numeric NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."proposal_items_ecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."proposals_ecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "client_name" "text",
    "client_email" "text",
    "duration_months" integer DEFAULT 6 NOT NULL,
    "total_amount" numeric NOT NULL,
    "discount_amount" numeric DEFAULT 0,
    "discount_percentage" integer DEFAULT 0,
    "final_amount" numeric NOT NULL,
    "status" "text" DEFAULT 'draft'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."proposals_ecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."quota_warnings_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "metric" "text" NOT NULL,
    "period" character(7) NOT NULL,
    "current_value" bigint NOT NULL,
    "limit_value" bigint NOT NULL,
    "threshold_percent" integer DEFAULT 80 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."quota_warnings_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."quota_warnings_crmecoup" IS 'Fase 22: warnings 80% por org+metric+period. Dedup via UNIQUE.';



CREATE TABLE IF NOT EXISTS "public"."reseller_impersonation_log_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "actor_user_id" "uuid" NOT NULL,
    "actor_org_id" "uuid",
    "impersonated_org_id" "uuid",
    "started_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "ended_at" timestamp with time zone,
    "reason" "text",
    "ip" "text",
    "user_agent" "text",
    "metadata_jsonb" "jsonb" DEFAULT '{}'::"jsonb"
);


ALTER TABLE "public"."reseller_impersonation_log_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."reseller_impersonation_log_crmecoup" IS 'Fase 55-02 (#38/#39): append-only/server-only — authenticated nao insere/edita; escrita so via service-role. ended_at server-side (#46).';



CREATE TABLE IF NOT EXISTS "public"."reseller_master_payments_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "asaas_payment_id" "text" NOT NULL,
    "asaas_subscription_id" "text",
    "event" "text" NOT NULL,
    "status" "text" NOT NULL,
    "value_cents" bigint NOT NULL,
    "net_value_cents" bigint,
    "due_date" "date",
    "paid_at" timestamp with time zone,
    "invoice_url" "text",
    "raw_payload" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "reseller_master_payments_crmecoup_event_check" CHECK (("event" = ANY (ARRAY['PAYMENT_CONFIRMED'::"text", 'PAYMENT_RECEIVED'::"text", 'PAYMENT_OVERDUE'::"text", 'PAYMENT_REFUNDED'::"text", 'PAYMENT_CHARGEBACK_REQUESTED'::"text", 'PAYMENT_RESTORED'::"text"]))),
    CONSTRAINT "reseller_master_payments_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['PENDING'::"text", 'CONFIRMED'::"text", 'RECEIVED'::"text", 'OVERDUE'::"text", 'REFUNDED'::"text", 'CHARGEBACK'::"text"])))
);


ALTER TABLE "public"."reseller_master_payments_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."reseller_master_payments_crmecoup" IS 'Fase 24-04: historico de cobrancas da assinatura MASTER do reseller. Populado por asaas-webhook quando payment.subscription == org.asaas_subscription_id.';



CREATE TABLE IF NOT EXISTS "public"."reseller_signup_intents_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "email" "text" NOT NULL,
    "cpf_cnpj" "text" NOT NULL,
    "phone" "text",
    "plan_slug" "text" NOT NULL,
    "payment_link_id" "text",
    "payment_link_url" "text",
    "asaas_customer_id" "text",
    "asaas_payment_id" "text",
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "provisioned_org_id" "uuid",
    "error" "text",
    "ip_address" "inet",
    "user_agent" "text",
    "expires_at" timestamp with time zone DEFAULT ("now"() + '01:00:00'::interval) NOT NULL,
    "paid_at" timestamp with time zone,
    "provisioned_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "reseller_signup_intents_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'paid'::"text", 'provisioned'::"text", 'failed'::"text", 'expired'::"text"])))
);


ALTER TABLE "public"."reseller_signup_intents_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."reseller_signup_intents_crmecoup" IS 'Fase 22-08: intencoes de signup reseller aguardando pagamento. Provisioning ocorre via asaas-webhook PAYMENT_CONFIRMED com externalReference=reseller_signup_<id>.';



CREATE TABLE IF NOT EXISTS "public"."role_permissions_crmecoup" (
    "role_id" "uuid" NOT NULL,
    "permission_id" "uuid" NOT NULL
);


ALTER TABLE "public"."role_permissions_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."role_permissions_crmecoup" IS 'Associação entre roles e permissões';



CREATE TABLE IF NOT EXISTS "public"."scheduled_messages_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "contact_id" "uuid" NOT NULL,
    "conversation_id" "uuid",
    "template_id" "uuid",
    "body" "text" NOT NULL,
    "media_url" "text",
    "template_variables" "jsonb",
    "scheduled_for" timestamp with time zone NOT NULL,
    "timezone" "text" DEFAULT 'America/Sao_Paulo'::"text",
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "started_at" timestamp with time zone,
    "sent_at" timestamp with time zone,
    "error_message" "text",
    "retry_count" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "created_by" "uuid",
    CONSTRAINT "scheduled_for_future" CHECK (("scheduled_for" > "created_at")),
    CONSTRAINT "scheduled_messages_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'sent'::"text", 'failed'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."scheduled_messages_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."scheduled_messages_crmecoup" IS 'Mensagens agendadas para envio futuro';



COMMENT ON COLUMN "public"."scheduled_messages_crmecoup"."template_variables" IS 'Variáveis usadas se mensagem foi criada de template';



COMMENT ON COLUMN "public"."scheduled_messages_crmecoup"."scheduled_for" IS 'Data/hora para envio (TIMESTAMPTZ em UTC)';



COMMENT ON COLUMN "public"."scheduled_messages_crmecoup"."timezone" IS 'Timezone da organização (informativo)';



COMMENT ON COLUMN "public"."scheduled_messages_crmecoup"."status" IS 'Status: pending, processing, sent, failed, cancelled';



COMMENT ON COLUMN "public"."scheduled_messages_crmecoup"."retry_count" IS 'Número de tentativas de envio que falharam';



CREATE TABLE IF NOT EXISTS "public"."scraping_instagram_post" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "instagram_post" "text",
    "data_post" "text",
    "tipo_post" "text",
    "id_post" "text",
    "descricao_post" "text",
    "likes_post" "text",
    "comentarios_post" "text",
    "id_image" "text",
    "url_image" "text",
    "conteudo_image" "text",
    "id_reel" "text",
    "url_reel" "text",
    "conteudo_reel" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "url_post" "text",
    "id_unico" "text"
);


ALTER TABLE "public"."scraping_instagram_post" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."services_ecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "service_key" "text" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text" NOT NULL,
    "category" "text" NOT NULL,
    "type" "public"."service_type_ecoup" NOT NULL,
    "monthly_price" numeric,
    "price" numeric,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."services_ecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."sla_policies_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "stage_id" "uuid" NOT NULL,
    "response_minutes" integer NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."sla_policies_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."stages_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "pipeline_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "count_in_metrics" boolean DEFAULT true NOT NULL
);


ALTER TABLE "public"."stages_crmecoup" OWNER TO "postgres";


COMMENT ON COLUMN "public"."stages_crmecoup"."count_in_metrics" IS 'Se true, os deals neste estágio serão incluídos na métrica "Negócios em Andamento" do dashboard';



CREATE TABLE IF NOT EXISTS "public"."super_admins_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "is_active" boolean DEFAULT true,
    "permissions" "jsonb" DEFAULT '{"all": true}'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "created_by" "uuid",
    "last_login_at" timestamp with time zone,
    "notes" "text"
);


ALTER TABLE "public"."super_admins_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."super_admins_crmecoup" IS 'Tabela de super administradores que têm acesso a todas as organizações e podem gerenciar o sistema globalmente';



CREATE TABLE IF NOT EXISTS "public"."suppression_list_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "phone" "text",
    "contact_id" "uuid",
    "reason" "text" DEFAULT 'manual'::"text" NOT NULL,
    "source" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."suppression_list_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."sync_control_meta" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "cliente_id" "uuid",
    "ca_meta_ads" "text" NOT NULL,
    "last_sync_date" "date",
    "last_sync_timestamp" timestamp with time zone,
    "next_sync_scheduled" timestamp with time zone,
    "status" "text" DEFAULT 'pending'::"text",
    "error_message" "text",
    "error_count" integer DEFAULT 0,
    "records_synced" integer DEFAULT 0,
    "ads_synced" integer DEFAULT 0,
    "creatives_synced" integer DEFAULT 0,
    "sync_duration_ms" integer,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."sync_control_meta" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."sync_history_meta" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "cliente_id" "uuid",
    "ca_meta_ads" "text",
    "start_date" "date" NOT NULL,
    "end_date" "date" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "total_days" integer,
    "days_synced" integer DEFAULT 0,
    "records_synced" integer DEFAULT 0,
    "started_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "error_message" "text",
    "progress_percentage" numeric DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "ads_synced" integer DEFAULT 0,
    "creatives_synced" integer DEFAULT 0,
    "ads_days_synced" integer DEFAULT 0,
    "creatives_days_synced" integer DEFAULT 0,
    "sync_type" "text" DEFAULT 'ads'::"text"
);


ALTER TABLE "public"."sync_history_meta" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."tags_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "color" "text" DEFAULT '#3b82f6'::"text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "description" "text",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid"
);


ALTER TABLE "public"."tags_crmecoup" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."tasks_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "priority" "text" DEFAULT 'medium'::"text",
    "contact_id" "uuid",
    "deal_id" "uuid",
    "assigned_to" "uuid",
    "created_by" "uuid",
    "due_date" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    CONSTRAINT "tasks_crmecoup_priority_check" CHECK (("priority" = ANY (ARRAY['low'::"text", 'medium'::"text", 'high'::"text", 'urgent'::"text"]))),
    CONSTRAINT "tasks_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'in_progress'::"text", 'completed'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."tasks_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."tasks_crmecoup" IS 'Sistema de gerenciamento de tarefas e atividades';



COMMENT ON COLUMN "public"."tasks_crmecoup"."status" IS 'Status: pending, in_progress, completed, cancelled';



COMMENT ON COLUMN "public"."tasks_crmecoup"."priority" IS 'Prioridade: low, medium, high, urgent';



COMMENT ON COLUMN "public"."tasks_crmecoup"."assigned_to" IS 'UUID do usuário responsável pela task (referência a auth.users)';



COMMENT ON COLUMN "public"."tasks_crmecoup"."created_by" IS 'UUID do usuário que criou a task (NULL se foi AI)';



COMMENT ON COLUMN "public"."tasks_crmecoup"."due_date" IS 'Prazo/deadline da task';



COMMENT ON COLUMN "public"."tasks_crmecoup"."completed_at" IS 'Timestamp de quando foi completada (preenchido automaticamente)';



COMMENT ON COLUMN "public"."tasks_crmecoup"."metadata" IS 'Dados adicionais em formato JSON (tags, anexos, etc)';



CREATE TABLE IF NOT EXISTS "public"."uazapi_webhook_events_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "text",
    "org_id" "uuid",
    "channel_id" "uuid",
    "event_type" "text",
    "raw_payload" "jsonb" NOT NULL,
    "status" "text" DEFAULT 'received'::"text" NOT NULL,
    "error_text" "text",
    "attempts" integer DEFAULT 0 NOT NULL,
    "received_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "processed_at" timestamp with time zone,
    "fanout_orgs" "text"[],
    CONSTRAINT "uazapi_webhook_events_crmecoup_status_check" CHECK (("status" = ANY (ARRAY['received'::"text", 'processed'::"text", 'failed'::"text", 'skipped'::"text"])))
);


ALTER TABLE "public"."uazapi_webhook_events_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."uazapi_webhook_events_crmecoup" IS 'Fase 70-05: eventos brutos do uazapi-webhook. status received->processed/failed/skipped. failed reprocessavel via uazapi-webhook-replay.';



COMMENT ON COLUMN "public"."uazapi_webhook_events_crmecoup"."fanout_orgs" IS 'RV-007: orgs que receberam clone via fan-out (auditoria de sucesso, nao erro).';



CREATE TABLE IF NOT EXISTS "public"."usage_counters_crmecoup" (
    "org_id" "uuid" NOT NULL,
    "period" character(7) NOT NULL,
    "metric" "text" NOT NULL,
    "value" bigint DEFAULT 0 NOT NULL,
    "limit_snapshot" bigint,
    "last_updated" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "usage_counters_crmecoup_metric_check" CHECK (("metric" = ANY (ARRAY['contacts'::"text", 'channels'::"text", 'storage_bytes'::"text", 'client_count'::"text"]))),
    CONSTRAINT "usage_counters_crmecoup_value_check" CHECK (("value" >= 0))
);


ALTER TABLE "public"."usage_counters_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."usage_counters_crmecoup" IS 'Contadores de uso por org+metric. period MISTO: contacts/channels=TOTAL (estoque cumulativo, soft-enforce 2026-06-15), storage_bytes/client_count=YYYY-MM (fluxo, cron). Não filtrar contacts/channels por mês.';



CREATE TABLE IF NOT EXISTS "public"."user_context_crmecoup" (
    "user_id" "uuid" NOT NULL,
    "current_org_id" "uuid" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."user_context_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."user_context_crmecoup" IS 'Armazena a organizacao ativa de cada usuario. ESCRITA EXCLUSIVA via RPCs SECURITY DEFINER set_current_org_id() e auto_set_first_org() (owner=postgres), que validam membership. authenticated tem apenas SELECT do proprio contexto (policy "Users can read own context"). Travado na Fase 54-01 (audit #18/#25). NAO conceder INSERT/UPDATE/DELETE a authenticated/anon sem revisar o RPC de validacao.';



CREATE TABLE IF NOT EXISTS "public"."user_permissions_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "org_id" "uuid" NOT NULL,
    "permission_id" "uuid" NOT NULL,
    "granted" boolean DEFAULT true,
    "granted_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."user_permissions_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."user_permissions_crmecoup" IS 'Permissões individuais concedidas/negadas a usuários';



CREATE TABLE IF NOT EXISTS "public"."user_roles_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "display_name" "text" NOT NULL,
    "description" "text",
    "is_system" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid",
    CONSTRAINT "user_roles_org_scope_chk" CHECK (((("is_system" = true) AND ("org_id" IS NULL)) OR (("is_system" = false) AND ("org_id" IS NOT NULL)))),
    CONSTRAINT "user_roles_reserved_name_chk" CHECK ((("is_system" = true) OR ("lower"("name") <> ALL (ARRAY['administrator'::"text", 'agent_full'::"text", 'agent_basic'::"text", 'viewer'::"text", 'owner'::"text", 'admin'::"text", 'agent'::"text", 'member'::"text", 'reseller_admin'::"text"]))))
);


ALTER TABLE "public"."user_roles_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."user_roles_crmecoup" IS 'Funções/roles disponíveis no sistema';



COMMENT ON COLUMN "public"."user_roles_crmecoup"."org_id" IS 'Fase 60: NULL = cargo de sistema (global); setado = cargo customizado da org. RLS escopa por este valor (imutável após criação).';



CREATE TABLE IF NOT EXISTS "public"."user_roles_ecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "role" "public"."app_role_ecoup" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."user_roles_ecoup" OWNER TO "postgres";


CREATE MATERIALIZED VIEW "public"."v_admin_reseller_mrr_monthly" AS
 WITH "months" AS (
         SELECT ("generate_series"("date_trunc"('month'::"text", ("now"() - '2 years'::interval)), "date_trunc"('month'::"text", "now"()), '1 mon'::interval))::"date" AS "month"
        ), "mrr_by_month" AS (
         SELECT ("date_trunc"('month'::"text", "reseller_master_payments_crmecoup"."paid_at"))::"date" AS "month",
            ("sum"("reseller_master_payments_crmecoup"."value_cents"))::bigint AS "mrr_cents",
            ("count"(DISTINCT "reseller_master_payments_crmecoup"."org_id"))::integer AS "paying_count"
           FROM "public"."reseller_master_payments_crmecoup"
          WHERE (("reseller_master_payments_crmecoup"."paid_at" IS NOT NULL) AND ("reseller_master_payments_crmecoup"."status" = ANY (ARRAY['CONFIRMED'::"text", 'RECEIVED'::"text"])))
          GROUP BY (("date_trunc"('month'::"text", "reseller_master_payments_crmecoup"."paid_at"))::"date")
        ), "new_by_month" AS (
         SELECT ("date_trunc"('month'::"text", "organizations_crmecoup"."created_at"))::"date" AS "month",
            ("count"(*))::integer AS "new_count"
           FROM "public"."organizations_crmecoup"
          WHERE ("organizations_crmecoup"."org_type" = 'reseller'::"text")
          GROUP BY (("date_trunc"('month'::"text", "organizations_crmecoup"."created_at"))::"date")
        ), "active_by_month" AS (
         SELECT "m_1"."month",
            ("count"(*))::integer AS "reseller_count"
           FROM ("months" "m_1"
             LEFT JOIN "public"."organizations_crmecoup" "o" ON ((("o"."org_type" = 'reseller'::"text") AND ("o"."created_at" <= ("m_1"."month" + '1 mon'::interval)) AND ((COALESCE("o"."billing_status", ''::"text") <> 'canceled'::"text") OR ("o"."updated_at" > ("m_1"."month" + '1 mon'::interval))))))
          GROUP BY "m_1"."month"
        ), "churned_by_month" AS (
         SELECT ("date_trunc"('month'::"text", "organizations_crmecoup"."updated_at"))::"date" AS "month",
            ("count"(*))::integer AS "churned_count"
           FROM "public"."organizations_crmecoup"
          WHERE (("organizations_crmecoup"."org_type" = 'reseller'::"text") AND ("organizations_crmecoup"."billing_status" = 'canceled'::"text"))
          GROUP BY (("date_trunc"('month'::"text", "organizations_crmecoup"."updated_at"))::"date")
        )
 SELECT "m"."month",
    COALESCE("mrr"."mrr_cents", (0)::bigint) AS "mrr_cents",
    COALESCE("act"."reseller_count", 0) AS "reseller_count",
    COALESCE("n"."new_count", 0) AS "new_count",
    COALESCE("c"."churned_count", 0) AS "churned_count",
        CASE
            WHEN (COALESCE("act"."reseller_count", 0) = 0) THEN 0.0
            ELSE ((COALESCE("c"."churned_count", 0))::numeric / ("act"."reseller_count")::numeric)
        END AS "churn_rate"
   FROM (((("months" "m"
     LEFT JOIN "mrr_by_month" "mrr" ON (("mrr"."month" = "m"."month")))
     LEFT JOIN "active_by_month" "act" ON (("act"."month" = "m"."month")))
     LEFT JOIN "new_by_month" "n" ON (("n"."month" = "m"."month")))
     LEFT JOIN "churned_by_month" "c" ON (("c"."month" = "m"."month")))
  ORDER BY "m"."month"
  WITH NO DATA;


ALTER MATERIALIZED VIEW "public"."v_admin_reseller_mrr_monthly" OWNER TO "postgres";


COMMENT ON MATERIALIZED VIEW "public"."v_admin_reseller_mrr_monthly" IS 'Fase 24-08: MRR + churn mensal dos resellers (last 24 months). Refresh diario 04:30 UTC via pg_cron. UNIQUE INDEX em (month) pra REFRESH CONCURRENTLY.';



CREATE OR REPLACE VIEW "public"."v_ai_conversations" WITH ("security_invoker"='true') AS
 SELECT "c"."id" AS "conversation_id",
    "c"."org_id",
    "c"."contact_id",
    "ct"."name" AS "contact_name",
    "ct"."phone" AS "contact_phone",
    "c"."last_message_at",
    "c"."created_at"
   FROM ("public"."conversations_crmecoup" "c"
     JOIN "public"."contacts_crmecoup" "ct" ON (("c"."contact_id" = "ct"."id")))
  WHERE ("c"."is_ai_enabled" = true);


ALTER VIEW "public"."v_ai_conversations" OWNER TO "postgres";


COMMENT ON VIEW "public"."v_ai_conversations" IS 'Conversas que estão sendo gerenciadas por AI';



CREATE OR REPLACE VIEW "public"."v_delayed_messages" WITH ("security_invoker"='true') AS
 SELECT "id",
    "org_id",
    "contact_id",
    "body",
    "scheduled_for",
    ((EXTRACT(epoch FROM ("now"() - "scheduled_for")))::integer / 60) AS "minutes_late",
    "created_at"
   FROM "public"."scheduled_messages_crmecoup"
  WHERE (("status" = 'pending'::"text") AND ("scheduled_for" < ("now"() - '00:05:00'::interval)));


ALTER VIEW "public"."v_delayed_messages" OWNER TO "postgres";


COMMENT ON VIEW "public"."v_delayed_messages" IS 'Mensagens que deveriam ter sido enviadas mas ainda estão pending';



CREATE OR REPLACE VIEW "public"."v_manual_conversations" WITH ("security_invoker"='true') AS
 SELECT "c"."id" AS "conversation_id",
    "c"."org_id",
    "c"."contact_id",
    "ct"."name" AS "contact_name",
    "ct"."phone" AS "contact_phone",
    "c"."handover_reason",
    "c"."handed_over_at",
    ((EXTRACT(epoch FROM ("now"() - "c"."handed_over_at")))::integer / 60) AS "minutes_waiting",
    "c"."last_message_at"
   FROM ("public"."conversations_crmecoup" "c"
     JOIN "public"."contacts_crmecoup" "ct" ON (("c"."contact_id" = "ct"."id")))
  WHERE ("c"."is_ai_enabled" = false);


ALTER VIEW "public"."v_manual_conversations" OWNER TO "postgres";


COMMENT ON VIEW "public"."v_manual_conversations" IS 'Conversas em atendimento humano';



CREATE OR REPLACE VIEW "public"."v_tasks_pending" WITH ("security_invoker"='true') AS
 SELECT "t"."id",
    "t"."org_id",
    "t"."title",
    "t"."description",
    "t"."priority",
    "t"."due_date",
    "t"."assigned_to",
    "t"."created_at",
    "c"."name" AS "contact_name",
    "c"."phone" AS "contact_phone",
    "c"."email" AS "contact_email",
    "d"."title" AS "deal_title",
        CASE
            WHEN ("t"."due_date" < "now"()) THEN true
            ELSE false
        END AS "is_overdue"
   FROM (("public"."tasks_crmecoup" "t"
     LEFT JOIN "public"."contacts_crmecoup" "c" ON (("t"."contact_id" = "c"."id")))
     LEFT JOIN "public"."deals_crmecoup" "d" ON (("t"."deal_id" = "d"."id")))
  WHERE ("t"."status" = 'pending'::"text");


ALTER VIEW "public"."v_tasks_pending" OWNER TO "postgres";


COMMENT ON VIEW "public"."v_tasks_pending" IS 'Tasks pendentes com informações relacionadas de contato e deal';



CREATE OR REPLACE VIEW "public"."v_unified_dispatch_queue" WITH ("security_invoker"='true') AS
 SELECT "c"."id",
    'campaign'::"text" AS "kind",
    "c"."org_id",
    "c"."status",
    "c"."name",
    "c"."total_contacts" AS "total",
    "c"."sent_count" AS "successful",
    "c"."failed_count" AS "failed",
    "c"."started_at",
    "c"."completed_at"
   FROM "public"."campaigns_crmecoup" "c"
  WHERE ("c"."status" <> ALL (ARRAY['draft'::"text", 'scheduled'::"text"]))
UNION ALL
 SELECT "b"."id",
    'boost'::"text" AS "kind",
    "b"."org_id",
    "b"."status",
    "b"."name",
    "b"."total_leads" AS "total",
    "b"."successful_leads" AS "successful",
    "b"."failed_leads" AS "failed",
    "b"."started_at",
    "b"."completed_at"
   FROM "public"."boosts_crmecoup" "b"
  WHERE ("b"."status" <> 'draft'::"text");


ALTER VIEW "public"."v_unified_dispatch_queue" OWNER TO "postgres";


COMMENT ON VIEW "public"."v_unified_dispatch_queue" IS 'Vista unificada de fila de despacho (campanhas + impulsos). Usada pelo painel unificado quando flag campaigns_unified_engine=true. Inclui status running/paused/cancelled/completed/failed de ambos os tipos.';



CREATE TABLE IF NOT EXISTS "public"."whatsapp_cloud_templates_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "channel_id" "uuid" NOT NULL,
    "meta_template_id" "text" NOT NULL,
    "name" "text" NOT NULL,
    "language" "text" NOT NULL,
    "category" "text" NOT NULL,
    "status" "text" NOT NULL,
    "components" "jsonb" NOT NULL,
    "variable_count" integer DEFAULT 0,
    "variable_names" "jsonb" DEFAULT '[]'::"jsonb",
    "rejection_reason" "text",
    "quality_score" "jsonb",
    "last_synced_at" timestamp with time zone DEFAULT "now"(),
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."whatsapp_cloud_templates_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."whatsapp_cloud_templates_crmecoup" IS 'Cache de message templates aprovados na Meta WhatsApp Business Platform. Sync via whatsapp-cloud-templates-sync edge function.';



CREATE TABLE IF NOT EXISTS "public"."whatsapp_cloud_webhook_events_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "channel_id" "uuid" NOT NULL,
    "event_id" "text" NOT NULL,
    "event_type" "text" NOT NULL,
    "raw_payload" "jsonb" NOT NULL,
    "processed" boolean DEFAULT false,
    "processed_at" timestamp with time zone,
    "error" "text",
    "retry_count" integer DEFAULT 0,
    "received_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."whatsapp_cloud_webhook_events_crmecoup" OWNER TO "postgres";


COMMENT ON TABLE "public"."whatsapp_cloud_webhook_events_crmecoup" IS 'Auditoria + idempotencia de eventos recebidos no whatsapp-cloud-webhook. UNIQUE(channel_id, event_id, event_type) garante reprocesso seguro de retries Meta.';



CREATE TABLE IF NOT EXISTS "public"."working_hours_crmecoup" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "schedule" "jsonb" DEFAULT '{"friday": {"end": "18:00", "start": "09:00", "enabled": true}, "monday": {"end": "18:00", "start": "09:00", "enabled": true}, "sunday": {"end": "13:00", "start": "09:00", "enabled": false}, "tuesday": {"end": "18:00", "start": "09:00", "enabled": true}, "saturday": {"end": "13:00", "start": "09:00", "enabled": false}, "thursday": {"end": "18:00", "start": "09:00", "enabled": true}, "wednesday": {"end": "18:00", "start": "09:00", "enabled": true}}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."working_hours_crmecoup" OWNER TO "postgres";


ALTER TABLE ONLY "public"."audit_log_crmecoup" ATTACH PARTITION "public"."audit_log_crmecoup_202604" FOR VALUES FROM ('2026-04-01 00:00:00-03') TO ('2026-05-01 00:00:00-03');



ALTER TABLE ONLY "public"."audit_log_crmecoup" ATTACH PARTITION "public"."audit_log_crmecoup_202605" FOR VALUES FROM ('2026-05-01 00:00:00-03') TO ('2026-06-01 00:00:00-03');



ALTER TABLE ONLY "public"."audit_log_crmecoup" ATTACH PARTITION "public"."audit_log_crmecoup_202606" FOR VALUES FROM ('2026-06-01 00:00:00-03') TO ('2026-07-01 00:00:00-03');



ALTER TABLE ONLY "public"."audit_log_crmecoup" ATTACH PARTITION "public"."audit_log_crmecoup_202607" FOR VALUES FROM ('2026-07-01 00:00:00-03') TO ('2026-08-01 00:00:00-03');



ALTER TABLE ONLY "public"."audit_log_crmecoup" ATTACH PARTITION "public"."audit_log_crmecoup_202608" FOR VALUES FROM ('2026-08-01 00:00:00-03') TO ('2026-09-01 00:00:00-03');



ALTER TABLE ONLY "public"."audit_log_crmecoup" ATTACH PARTITION "public"."audit_log_crmecoup_202609" FOR VALUES FROM ('2026-09-01 00:00:00-03') TO ('2026-10-01 00:00:00-03');



ALTER TABLE ONLY "public"."audit_log_crmecoup" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."audit_log_crmecoup_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."activities_crmecoup"
    ADD CONSTRAINT "activities_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."activity_types_crmecoup"
    ADD CONSTRAINT "activity_types_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."admin_audit_log_crmecoup"
    ADD CONSTRAINT "admin_audit_log_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ai_agent_inheritance_crmecoup"
    ADD CONSTRAINT "ai_agent_inheritance_crmecoup_org_id_primary_agent_name_sec_key" UNIQUE ("org_id", "primary_agent_name", "secondary_agent_name");



ALTER TABLE ONLY "public"."ai_agent_inheritance_crmecoup"
    ADD CONSTRAINT "ai_agent_inheritance_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ai_agent_nodes_crmecoup"
    ADD CONSTRAINT "ai_agent_nodes_crmecoup_org_id_agent_name_key" UNIQUE ("org_id", "agent_name");



ALTER TABLE ONLY "public"."ai_agent_nodes_crmecoup"
    ADD CONSTRAINT "ai_agent_nodes_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ai_agents_crmecoup"
    ADD CONSTRAINT "ai_agents_crmecoup_org_id_agent_name_key" UNIQUE ("org_id", "agent_name");



ALTER TABLE ONLY "public"."ai_agents_crmecoup"
    ADD CONSTRAINT "ai_agents_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ai_configurations_crmecoup"
    ADD CONSTRAINT "ai_configurations_crmecoup_org_id_provider_key" UNIQUE ("org_id", "provider");



ALTER TABLE ONLY "public"."ai_configurations_crmecoup"
    ADD CONSTRAINT "ai_configurations_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ai_conversation_history_crmecoup"
    ADD CONSTRAINT "ai_conversation_history_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ai_custom_tools_crmecoup"
    ADD CONSTRAINT "ai_custom_tools_crmecoup_org_id_tool_name_key" UNIQUE ("org_id", "tool_name");



ALTER TABLE ONLY "public"."ai_custom_tools_crmecoup"
    ADD CONSTRAINT "ai_custom_tools_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ai_execution_logs_crmecoup"
    ADD CONSTRAINT "ai_execution_logs_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ai_function_calls_crmecoup"
    ADD CONSTRAINT "ai_function_calls_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ai_tool_executions_crmecoup"
    ADD CONSTRAINT "ai_tool_executions_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ai_tool_org_overrides_crmecoup"
    ADD CONSTRAINT "ai_tool_org_overrides_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ai_tool_org_overrides_crmecoup"
    ADD CONSTRAINT "ai_tool_org_overrides_org_tool_uq" UNIQUE ("org_id", "tool_name");



ALTER TABLE ONLY "public"."ai_tools_change_log_crmecoup"
    ADD CONSTRAINT "ai_tools_change_log_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ai_tools_crmecoup"
    ADD CONSTRAINT "ai_tools_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."api_credentials_meta"
    ADD CONSTRAINT "api_credentials_meta_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."api_keys_crmecoup"
    ADD CONSTRAINT "api_keys_crmecoup_key_hash_key" UNIQUE ("key_hash");



ALTER TABLE ONLY "public"."api_keys_crmecoup"
    ADD CONSTRAINT "api_keys_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."app_config_internal"
    ADD CONSTRAINT "app_config_internal_pkey" PRIMARY KEY ("key");



ALTER TABLE ONLY "public"."asaas_subaccount_webhooks_crmecoup"
    ADD CONSTRAINT "asaas_subaccount_webhooks_crmecoup_org_id_key" UNIQUE ("org_id");



ALTER TABLE ONLY "public"."asaas_subaccount_webhooks_crmecoup"
    ADD CONSTRAINT "asaas_subaccount_webhooks_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."asaas_subaccount_webhooks_crmecoup"
    ADD CONSTRAINT "asaas_subaccount_webhooks_crmecoup_subaccount_id_key" UNIQUE ("subaccount_id");



ALTER TABLE ONLY "public"."asaas_webhook_events_crmecoup"
    ADD CONSTRAINT "asaas_webhook_events_crmecoup_event_payment_id_key" UNIQUE ("event", "payment_id");



ALTER TABLE ONLY "public"."asaas_webhook_events_crmecoup"
    ADD CONSTRAINT "asaas_webhook_events_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."assignment_log_crmecoup"
    ADD CONSTRAINT "assignment_log_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."audit_log_crmecoup"
    ADD CONSTRAINT "audit_log_crmecoup_pkey" PRIMARY KEY ("id", "created_at");



ALTER TABLE ONLY "public"."audit_log_crmecoup_202604"
    ADD CONSTRAINT "audit_log_crmecoup_202604_pkey" PRIMARY KEY ("id", "created_at");



ALTER TABLE ONLY "public"."audit_log_crmecoup_202605"
    ADD CONSTRAINT "audit_log_crmecoup_202605_pkey" PRIMARY KEY ("id", "created_at");



ALTER TABLE ONLY "public"."audit_log_crmecoup_202606"
    ADD CONSTRAINT "audit_log_crmecoup_202606_pkey" PRIMARY KEY ("id", "created_at");



ALTER TABLE ONLY "public"."audit_log_crmecoup_202607"
    ADD CONSTRAINT "audit_log_crmecoup_202607_pkey" PRIMARY KEY ("id", "created_at");



ALTER TABLE ONLY "public"."audit_log_crmecoup_202608"
    ADD CONSTRAINT "audit_log_crmecoup_202608_pkey" PRIMARY KEY ("id", "created_at");



ALTER TABLE ONLY "public"."audit_log_crmecoup_202609"
    ADD CONSTRAINT "audit_log_crmecoup_202609_pkey" PRIMARY KEY ("id", "created_at");



ALTER TABLE ONLY "public"."automation_contact_runs_crmecoup"
    ADD CONSTRAINT "automation_contact_runs_crmecoup_automation_id_contact_id_key" UNIQUE ("automation_id", "contact_id");



ALTER TABLE ONLY "public"."automation_contact_runs_crmecoup"
    ADD CONSTRAINT "automation_contact_runs_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."automation_edges_crmecoup"
    ADD CONSTRAINT "automation_edges_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."automation_executions_crmecoup"
    ADD CONSTRAINT "automation_executions_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."automation_node_executions_crmecoup"
    ADD CONSTRAINT "automation_node_executions_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."automation_nodes_crmecoup"
    ADD CONSTRAINT "automation_nodes_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."automation_templates_crmecoup"
    ADD CONSTRAINT "automation_templates_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."automation_versions_crmecoup"
    ADD CONSTRAINT "automation_versions_crmecoup_automation_id_version_key" UNIQUE ("automation_id", "version");



ALTER TABLE ONLY "public"."automation_versions_crmecoup"
    ADD CONSTRAINT "automation_versions_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."automations_crmecoup"
    ADD CONSTRAINT "automations_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."boost_leads_crmecoup"
    ADD CONSTRAINT "boost_leads_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."boosts_crmecoup"
    ADD CONSTRAINT "boosts_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."campaign_filters_crmecoup"
    ADD CONSTRAINT "campaign_filters_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."campaign_stats_crmecoup"
    ADD CONSTRAINT "campaign_stats_crmecoup_campaign_id_date_hour_key" UNIQUE ("campaign_id", "date", "hour");



ALTER TABLE ONLY "public"."campaign_stats_crmecoup"
    ADD CONSTRAINT "campaign_stats_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."campaigns_crmecoup"
    ADD CONSTRAINT "campaigns_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."channels_crmecoup"
    ADD CONSTRAINT "channels_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."client_payments_crmecoup"
    ADD CONSTRAINT "client_payments_crmecoup_asaas_payment_id_key" UNIQUE ("asaas_payment_id");



ALTER TABLE ONLY "public"."client_payments_crmecoup"
    ADD CONSTRAINT "client_payments_crmecoup_external_reference_key" UNIQUE ("external_reference");



ALTER TABLE ONLY "public"."client_payments_crmecoup"
    ADD CONSTRAINT "client_payments_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."clientes_chatwoot_uazapi"
    ADD CONSTRAINT "clientes_chatwoot_uazapi_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."clientes"
    ADD CONSTRAINT "clientes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."contact_tags_crmecoup"
    ADD CONSTRAINT "contact_tags_crmecoup_pkey" PRIMARY KEY ("contact_id", "tag_id");



ALTER TABLE ONLY "public"."contacts_crmecoup"
    ADD CONSTRAINT "contacts_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."conversation_reads_crmecoup"
    ADD CONSTRAINT "conversation_reads_crmecoup_pkey" PRIMARY KEY ("conversation_id", "user_id");



ALTER TABLE ONLY "public"."conversation_sla_config_crmecoup"
    ADD CONSTRAINT "conversation_sla_config_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."conversation_tags_crmecoup"
    ADD CONSTRAINT "conversation_tags_crmecoup_pkey" PRIMARY KEY ("conversation_id", "tag_id");



ALTER TABLE ONLY "public"."conversation_views_crmecoup"
    ADD CONSTRAINT "conversation_views_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."conversations_crmecoup"
    ADD CONSTRAINT "conversations_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."crm_activities_crmecoup"
    ADD CONSTRAINT "crm_activities_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."crm_rules_crmecoup"
    ADD CONSTRAINT "crm_rules_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."csat_responses_crmecoup"
    ADD CONSTRAINT "csat_responses_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."conversation_sla_config_crmecoup"
    ADD CONSTRAINT "csc_unique_org" UNIQUE ("org_id");



ALTER TABLE ONLY "public"."custom_ai_tools_crmecoup"
    ADD CONSTRAINT "custom_ai_tools_crmecoup_org_id_name_key" UNIQUE ("org_id", "name");



ALTER TABLE ONLY "public"."custom_ai_tools_crmecoup"
    ADD CONSTRAINT "custom_ai_tools_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."custom_fields_crmecoup"
    ADD CONSTRAINT "custom_fields_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."custom_tool_executions_crmecoup"
    ADD CONSTRAINT "custom_tool_executions_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."deal_attachments_crmecoup"
    ADD CONSTRAINT "deal_attachments_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."deal_products_crmecoup"
    ADD CONSTRAINT "deal_products_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."deal_tags_crmecoup"
    ADD CONSTRAINT "deal_tags_crmecoup_pkey" PRIMARY KEY ("deal_id", "tag_id");



ALTER TABLE ONLY "public"."deals_crmecoup"
    ADD CONSTRAINT "deals_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."departments_crmecoup"
    ADD CONSTRAINT "departments_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."discount_rules_ecoup"
    ADD CONSTRAINT "discount_rules_ecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."export_jobs_crmecoup"
    ADD CONSTRAINT "export_jobs_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."gupshup_templates_crmecoup"
    ADD CONSTRAINT "gupshup_templates_crmecoup_channel_id_name_language_key" UNIQUE ("channel_id", "name", "language");



ALTER TABLE ONLY "public"."gupshup_templates_crmecoup"
    ADD CONSTRAINT "gupshup_templates_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."gupshup_webhook_events_crmecoup"
    ADD CONSTRAINT "gupshup_webhook_events_crmeco_channel_id_gupshup_message_id_key" UNIQUE ("channel_id", "gupshup_message_id", "event_type");



ALTER TABLE ONLY "public"."gupshup_webhook_events_crmecoup"
    ADD CONSTRAINT "gupshup_webhook_events_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."handover_logs_crmecoup"
    ADD CONSTRAINT "handover_logs_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."interactions_crmecoup"
    ADD CONSTRAINT "interactions_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."knowledge_base_crmecoup"
    ADD CONSTRAINT "knowledge_base_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."lists_crmecoup"
    ADD CONSTRAINT "lists_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."loss_reasons_crmecoup"
    ADD CONSTRAINT "loss_reasons_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."macros_crmecoup"
    ADD CONSTRAINT "macros_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."memberships_crmecoup"
    ADD CONSTRAINT "memberships_crmecoup_org_id_user_id_key" UNIQUE ("org_id", "user_id");



ALTER TABLE ONLY "public"."memberships_crmecoup"
    ADD CONSTRAINT "memberships_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."message_templates_crmecoup"
    ADD CONSTRAINT "message_templates_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."messages_crmecoup"
    ADD CONSTRAINT "messages_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."metricas_criativos_meta"
    ADD CONSTRAINT "metricas_criativos_meta_ad_id_creative_id_data_key" UNIQUE ("ad_id", "creative_id", "data");



ALTER TABLE ONLY "public"."metricas_criativos_meta"
    ADD CONSTRAINT "metricas_criativos_meta_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."metricas_criativos_meta"
    ADD CONSTRAINT "metricas_criativos_meta_unique" UNIQUE ("cliente_id", "ad_id", "data");



ALTER TABLE ONLY "public"."metricas_google_ads"
    ADD CONSTRAINT "metricas_google_ads_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."metricas_meta_ads"
    ADD CONSTRAINT "metricas_meta_ads_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."metricas_meta_ads"
    ADD CONSTRAINT "metricas_meta_ads_unique" UNIQUE ("cliente_id", "data", "ad_id");



ALTER TABLE ONLY "public"."org_webhooks_crmecoup"
    ADD CONSTRAINT "org_webhooks_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."organizations_crmecoup"
    ADD CONSTRAINT "organizations_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."pedidos_donvicente"
    ADD CONSTRAINT "pedidos_donvicente_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."permissions_crmecoup"
    ADD CONSTRAINT "permissions_crmecoup_name_key" UNIQUE ("name");



ALTER TABLE ONLY "public"."permissions_crmecoup"
    ADD CONSTRAINT "permissions_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."pipeline_rules_crmecoup"
    ADD CONSTRAINT "pipeline_rules_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."pipelines_crmecoup"
    ADD CONSTRAINT "pipelines_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."plans_ecoup"
    ADD CONSTRAINT "plans_ecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."plans_ecoup"
    ADD CONSTRAINT "plans_ecoup_slug_key" UNIQUE ("slug");



ALTER TABLE ONLY "public"."products_crmecoup"
    ADD CONSTRAINT "products_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profiles_crmecoup"
    ADD CONSTRAINT "profiles_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profiles_crmecoup"
    ADD CONSTRAINT "profiles_crmecoup_user_id_org_id_key" UNIQUE ("user_id", "org_id");



ALTER TABLE ONLY "public"."profiles_ecoup"
    ADD CONSTRAINT "profiles_ecoup_nome_usuario_key" UNIQUE ("nome_usuario");



ALTER TABLE ONLY "public"."profiles_ecoup"
    ADD CONSTRAINT "profiles_ecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profiles_ecoup"
    ADD CONSTRAINT "profiles_ecoup_user_id_key" UNIQUE ("user_id");



ALTER TABLE ONLY "public"."proposal_items_ecoup"
    ADD CONSTRAINT "proposal_items_ecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."proposals_ecoup"
    ADD CONSTRAINT "proposals_ecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."quota_warnings_crmecoup"
    ADD CONSTRAINT "quota_warnings_crmecoup_org_id_metric_period_threshold_perc_key" UNIQUE ("org_id", "metric", "period", "threshold_percent");



ALTER TABLE ONLY "public"."quota_warnings_crmecoup"
    ADD CONSTRAINT "quota_warnings_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."rate_limit_counters_crmecoup"
    ADD CONSTRAINT "rate_limit_counters_crmecoup_pkey" PRIMARY KEY ("org_id", "endpoint", "bucket_start");



ALTER TABLE ONLY "public"."reseller_impersonation_log_crmecoup"
    ADD CONSTRAINT "reseller_impersonation_log_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."reseller_master_payments_crmecoup"
    ADD CONSTRAINT "reseller_master_payments_crmecoup_asaas_payment_id_key" UNIQUE ("asaas_payment_id");



ALTER TABLE ONLY "public"."reseller_master_payments_crmecoup"
    ADD CONSTRAINT "reseller_master_payments_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."reseller_signup_intents_crmecoup"
    ADD CONSTRAINT "reseller_signup_intents_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."role_permissions_crmecoup"
    ADD CONSTRAINT "role_permissions_crmecoup_pkey" PRIMARY KEY ("role_id", "permission_id");



ALTER TABLE ONLY "public"."scheduled_messages_crmecoup"
    ADD CONSTRAINT "scheduled_messages_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."scraping_instagram_post"
    ADD CONSTRAINT "scraping_instagram_post_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."services_ecoup"
    ADD CONSTRAINT "services_ecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."services_ecoup"
    ADD CONSTRAINT "services_ecoup_service_key_key" UNIQUE ("service_key");



ALTER TABLE ONLY "public"."sla_policies_crmecoup"
    ADD CONSTRAINT "sla_policies_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."stages_crmecoup"
    ADD CONSTRAINT "stages_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."super_admins_crmecoup"
    ADD CONSTRAINT "super_admins_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."super_admins_crmecoup"
    ADD CONSTRAINT "super_admins_crmecoup_user_id_key" UNIQUE ("user_id");



ALTER TABLE ONLY "public"."suppression_list_crmecoup"
    ADD CONSTRAINT "suppression_list_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."sync_control_meta"
    ADD CONSTRAINT "sync_control_meta_cliente_id_ca_meta_ads_key" UNIQUE ("cliente_id", "ca_meta_ads");



ALTER TABLE ONLY "public"."sync_control_meta"
    ADD CONSTRAINT "sync_control_meta_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."sync_history_meta"
    ADD CONSTRAINT "sync_history_meta_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."tags_crmecoup"
    ADD CONSTRAINT "tags_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."tasks_crmecoup"
    ADD CONSTRAINT "tasks_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."uazapi_webhook_events_crmecoup"
    ADD CONSTRAINT "uazapi_webhook_events_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."conversations_crmecoup"
    ADD CONSTRAINT "unique_conversation_contact_channel" UNIQUE ("contact_id", "channel_id", "org_id");



COMMENT ON CONSTRAINT "unique_conversation_contact_channel" ON "public"."conversations_crmecoup" IS 'Ensures each contact can have only one conversation per channel within an organization';



ALTER TABLE ONLY "public"."deals_crmecoup"
    ADD CONSTRAINT "unique_deal_per_conversation" UNIQUE ("conversation_id") DEFERRABLE INITIALLY DEFERRED;



COMMENT ON CONSTRAINT "unique_deal_per_conversation" ON "public"."deals_crmecoup" IS 'Prevents duplicate deals for the same conversation. Each conversation can have at most one deal.';



ALTER TABLE ONLY "public"."message_templates_crmecoup"
    ADD CONSTRAINT "unique_template_name_per_org" UNIQUE ("org_id", "name");



ALTER TABLE ONLY "public"."usage_counters_crmecoup"
    ADD CONSTRAINT "usage_counters_crmecoup_pkey" PRIMARY KEY ("org_id", "period", "metric");



ALTER TABLE ONLY "public"."user_context_crmecoup"
    ADD CONSTRAINT "user_context_crmecoup_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."user_permissions_crmecoup"
    ADD CONSTRAINT "user_permissions_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_permissions_crmecoup"
    ADD CONSTRAINT "user_permissions_crmecoup_user_id_org_id_permission_id_key" UNIQUE ("user_id", "org_id", "permission_id");



ALTER TABLE ONLY "public"."user_roles_crmecoup"
    ADD CONSTRAINT "user_roles_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_roles_ecoup"
    ADD CONSTRAINT "user_roles_ecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."user_roles_ecoup"
    ADD CONSTRAINT "user_roles_ecoup_user_id_role_key" UNIQUE ("user_id", "role");



ALTER TABLE ONLY "public"."whatsapp_cloud_templates_crmecoup"
    ADD CONSTRAINT "whatsapp_cloud_templates_crmecoup_channel_id_name_language_key" UNIQUE ("channel_id", "name", "language");



ALTER TABLE ONLY "public"."whatsapp_cloud_templates_crmecoup"
    ADD CONSTRAINT "whatsapp_cloud_templates_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."whatsapp_cloud_webhook_events_crmecoup"
    ADD CONSTRAINT "whatsapp_cloud_webhook_events_channel_id_event_id_event_typ_key" UNIQUE ("channel_id", "event_id", "event_type");



ALTER TABLE ONLY "public"."whatsapp_cloud_webhook_events_crmecoup"
    ADD CONSTRAINT "whatsapp_cloud_webhook_events_crmecoup_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."working_hours_crmecoup"
    ADD CONSTRAINT "working_hours_crmecoup_pkey" PRIMARY KEY ("id");



CREATE UNIQUE INDEX "ai_history_contact_unique" ON "public"."ai_conversation_history_crmecoup" USING "btree" ("contact_id") WHERE (("contact_id" IS NOT NULL) AND ("conversation_id" IS NULL));



COMMENT ON INDEX "public"."ai_history_contact_unique" IS 'Garante 1 row por contact (sem conversation). Suporta upsert onConflict contact_id. Fase 68-05 IA-21.';



CREATE UNIQUE INDEX "ai_history_conversation_unique" ON "public"."ai_conversation_history_crmecoup" USING "btree" ("conversation_id") WHERE ("conversation_id" IS NOT NULL);



COMMENT ON INDEX "public"."ai_history_conversation_unique" IS 'Garante 1 row por conversation. Suporta upsert onConflict conversation_id. Fase 68-05 IA-21.';



CREATE UNIQUE INDEX "ai_tools_crmecoup_global_name_uq" ON "public"."ai_tools_crmecoup" USING "btree" ("name") WHERE ("org_id" IS NULL);



CREATE UNIQUE INDEX "ai_tools_crmecoup_per_org_name_uq" ON "public"."ai_tools_crmecoup" USING "btree" ("org_id", "name") WHERE ("org_id" IS NOT NULL);



CREATE INDEX "idx_audit_log_org_created" ON ONLY "public"."audit_log_crmecoup" USING "btree" ("org_id", "created_at" DESC);



CREATE INDEX "audit_log_crmecoup_202604_org_id_created_at_idx" ON "public"."audit_log_crmecoup_202604" USING "btree" ("org_id", "created_at" DESC);



CREATE INDEX "idx_audit_log_table_record" ON ONLY "public"."audit_log_crmecoup" USING "btree" ("table_name", "record_id");



CREATE INDEX "audit_log_crmecoup_202604_table_name_record_id_idx" ON "public"."audit_log_crmecoup_202604" USING "btree" ("table_name", "record_id");



CREATE INDEX "idx_audit_log_user_id" ON ONLY "public"."audit_log_crmecoup" USING "btree" ("user_id") WHERE ("user_id" IS NOT NULL);



CREATE INDEX "audit_log_crmecoup_202604_user_id_idx" ON "public"."audit_log_crmecoup_202604" USING "btree" ("user_id") WHERE ("user_id" IS NOT NULL);



CREATE INDEX "audit_log_crmecoup_202605_org_id_created_at_idx" ON "public"."audit_log_crmecoup_202605" USING "btree" ("org_id", "created_at" DESC);



CREATE INDEX "audit_log_crmecoup_202605_table_name_record_id_idx" ON "public"."audit_log_crmecoup_202605" USING "btree" ("table_name", "record_id");



CREATE INDEX "audit_log_crmecoup_202605_user_id_idx" ON "public"."audit_log_crmecoup_202605" USING "btree" ("user_id") WHERE ("user_id" IS NOT NULL);



CREATE INDEX "audit_log_crmecoup_202606_org_id_created_at_idx" ON "public"."audit_log_crmecoup_202606" USING "btree" ("org_id", "created_at" DESC);



CREATE INDEX "audit_log_crmecoup_202606_table_name_record_id_idx" ON "public"."audit_log_crmecoup_202606" USING "btree" ("table_name", "record_id");



CREATE INDEX "audit_log_crmecoup_202606_user_id_idx" ON "public"."audit_log_crmecoup_202606" USING "btree" ("user_id") WHERE ("user_id" IS NOT NULL);



CREATE INDEX "audit_log_crmecoup_202607_org_id_created_at_idx" ON "public"."audit_log_crmecoup_202607" USING "btree" ("org_id", "created_at" DESC);



CREATE INDEX "audit_log_crmecoup_202607_table_name_record_id_idx" ON "public"."audit_log_crmecoup_202607" USING "btree" ("table_name", "record_id");



CREATE INDEX "audit_log_crmecoup_202607_user_id_idx" ON "public"."audit_log_crmecoup_202607" USING "btree" ("user_id") WHERE ("user_id" IS NOT NULL);



CREATE INDEX "audit_log_crmecoup_202608_org_id_created_at_idx" ON "public"."audit_log_crmecoup_202608" USING "btree" ("org_id", "created_at" DESC);



CREATE INDEX "audit_log_crmecoup_202608_table_name_record_id_idx" ON "public"."audit_log_crmecoup_202608" USING "btree" ("table_name", "record_id");



CREATE INDEX "audit_log_crmecoup_202608_user_id_idx" ON "public"."audit_log_crmecoup_202608" USING "btree" ("user_id") WHERE ("user_id" IS NOT NULL);



CREATE INDEX "audit_log_crmecoup_202609_org_id_created_at_idx" ON "public"."audit_log_crmecoup_202609" USING "btree" ("org_id", "created_at" DESC);



CREATE INDEX "audit_log_crmecoup_202609_table_name_record_id_idx" ON "public"."audit_log_crmecoup_202609" USING "btree" ("table_name", "record_id");



CREATE INDEX "audit_log_crmecoup_202609_user_id_idx" ON "public"."audit_log_crmecoup_202609" USING "btree" ("user_id") WHERE ("user_id" IS NOT NULL);



CREATE UNIQUE INDEX "contacts_crmecoup_org_phone_unique" ON "public"."contacts_crmecoup" USING "btree" ("org_id", "phone") WHERE (("phone" IS NOT NULL) AND ("phone" <> ''::"text"));



COMMENT ON INDEX "public"."contacts_crmecoup_org_phone_unique" IS 'Garante 1 contato por (org_id, phone). Phones NULL/vazios são ignorados. Ref: BUG-001 em tests/FINDINGS.md.';



CREATE INDEX "idx_aal_action_created" ON "public"."admin_audit_log_crmecoup" USING "btree" ("action", "created_at" DESC);



CREATE INDEX "idx_aal_actor_created" ON "public"."admin_audit_log_crmecoup" USING "btree" ("actor_user_id", "created_at" DESC);



CREATE INDEX "idx_aal_target_created" ON "public"."admin_audit_log_crmecoup" USING "btree" ("target_org_id", "created_at" DESC) WHERE ("target_org_id" IS NOT NULL);



CREATE INDEX "idx_activities_contact" ON "public"."crm_activities_crmecoup" USING "btree" ("contact_id") WHERE ("contact_id" IS NOT NULL);



CREATE INDEX "idx_activities_created_at" ON "public"."activities_crmecoup" USING "btree" ("created_at" DESC);



COMMENT ON INDEX "public"."idx_activities_created_at" IS 'Performance: ordenação por data';



CREATE INDEX "idx_activities_deal" ON "public"."crm_activities_crmecoup" USING "btree" ("deal_id") WHERE ("deal_id" IS NOT NULL);



CREATE INDEX "idx_activities_org_due" ON "public"."crm_activities_crmecoup" USING "btree" ("org_id", "due_at") WHERE ("due_at" IS NOT NULL);



CREATE INDEX "idx_activities_org_id" ON "public"."activities_crmecoup" USING "btree" ("org_id");



COMMENT ON INDEX "public"."idx_activities_org_id" IS 'Performance: filtro por organização';



CREATE INDEX "idx_activities_org_type_created" ON "public"."activities_crmecoup" USING "btree" ("org_id", "type", "created_at" DESC);



COMMENT ON INDEX "public"."idx_activities_org_type_created" IS 'Performance: query comum org+type+data';



CREATE INDEX "idx_activities_payload_json" ON "public"."activities_crmecoup" USING "gin" ("payload_json");



COMMENT ON INDEX "public"."idx_activities_payload_json" IS 'Performance: busca full-text no payload JSON';



CREATE INDEX "idx_activities_type" ON "public"."activities_crmecoup" USING "btree" ("type");



COMMENT ON INDEX "public"."idx_activities_type" IS 'Performance: filtro por tipo de atividade';



CREATE INDEX "idx_activity_types_org_id" ON "public"."activity_types_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_admin_audit_admin_user" ON "public"."admin_audit_log_crmecoup" USING "btree" ("admin_user_id");



CREATE INDEX "idx_admin_audit_created_at" ON "public"."admin_audit_log_crmecoup" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_admin_audit_resource" ON "public"."admin_audit_log_crmecoup" USING "btree" ("resource_type", "resource_id");



CREATE INDEX "idx_ai_agent_inheritance_org_id" ON "public"."ai_agent_inheritance_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_ai_agent_inheritance_primary" ON "public"."ai_agent_inheritance_crmecoup" USING "btree" ("primary_agent_name");



CREATE INDEX "idx_ai_agent_nodes_automation_id" ON "public"."ai_agent_nodes_crmecoup" USING "btree" ("automation_id");



CREATE INDEX "idx_ai_agent_nodes_name" ON "public"."ai_agent_nodes_crmecoup" USING "btree" ("agent_name");



CREATE INDEX "idx_ai_agent_nodes_node_id" ON "public"."ai_agent_nodes_crmecoup" USING "btree" ("node_id");



CREATE INDEX "idx_ai_agent_nodes_org_id" ON "public"."ai_agent_nodes_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_ai_agents_agent_name" ON "public"."ai_agents_crmecoup" USING "btree" ("agent_name");



CREATE INDEX "idx_ai_agents_agent_type" ON "public"."ai_agents_crmecoup" USING "btree" ("agent_type");



CREATE INDEX "idx_ai_agents_is_template" ON "public"."ai_agents_crmecoup" USING "btree" ("is_template") WHERE ("is_template" = true);



CREATE INDEX "idx_ai_agents_org_id" ON "public"."ai_agents_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_ai_configurations_active" ON "public"."ai_configurations_crmecoup" USING "btree" ("is_active") WHERE ("is_active" = true);



CREATE INDEX "idx_ai_configurations_org_id" ON "public"."ai_configurations_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_ai_configurations_provider" ON "public"."ai_configurations_crmecoup" USING "btree" ("provider");



CREATE INDEX "idx_ai_conversation_history_contact_id" ON "public"."ai_conversation_history_crmecoup" USING "btree" ("contact_id");



CREATE INDEX "idx_ai_conversation_history_conversation_id" ON "public"."ai_conversation_history_crmecoup" USING "btree" ("conversation_id");



CREATE INDEX "idx_ai_conversation_history_org_id" ON "public"."ai_conversation_history_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_ai_execution_logs_automation_execution_id" ON "public"."ai_execution_logs_crmecoup" USING "btree" ("automation_execution_id");



CREATE INDEX "idx_ai_execution_logs_created_at" ON "public"."ai_execution_logs_crmecoup" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_ai_execution_logs_org_id" ON "public"."ai_execution_logs_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_ai_execution_logs_provider" ON "public"."ai_execution_logs_crmecoup" USING "btree" ("provider");



CREATE INDEX "idx_ai_function_calls_conversation" ON "public"."ai_function_calls_crmecoup" USING "btree" ("conversation_id", "started_at");



CREATE INDEX "idx_ai_function_calls_created_at" ON "public"."ai_function_calls_crmecoup" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_ai_function_calls_execution_id" ON "public"."ai_function_calls_crmecoup" USING "btree" ("execution_id");



CREATE INDEX "idx_ai_function_calls_node_execution_id" ON "public"."ai_function_calls_crmecoup" USING "btree" ("node_execution_id");



CREATE INDEX "idx_ai_function_calls_org_id" ON "public"."ai_function_calls_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_ai_function_calls_status" ON "public"."ai_function_calls_crmecoup" USING "btree" ("status");



CREATE INDEX "idx_ai_function_calls_tool_id" ON "public"."ai_function_calls_crmecoup" USING "btree" ("tool_id");



CREATE INDEX "idx_ai_tools_category" ON "public"."ai_tools_crmecoup" USING "btree" ("category");



CREATE INDEX "idx_ai_tools_change_log_changed_at" ON "public"."ai_tools_change_log_crmecoup" USING "btree" ("changed_at");



CREATE INDEX "idx_ai_tools_change_log_name_at" ON "public"."ai_tools_change_log_crmecoup" USING "btree" ("tool_name", "changed_at" DESC);



CREATE INDEX "idx_ai_tools_change_log_user" ON "public"."ai_tools_change_log_crmecoup" USING "btree" ("changed_by");



CREATE INDEX "idx_ai_tools_is_active" ON "public"."ai_tools_crmecoup" USING "btree" ("is_active") WHERE ("is_active" = true);



CREATE INDEX "idx_ai_tools_name" ON "public"."ai_tools_crmecoup" USING "btree" ("name");



CREATE INDEX "idx_ai_tools_org_id" ON "public"."ai_tools_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_api_keys_hash" ON "public"."api_keys_crmecoup" USING "btree" ("key_hash") WHERE "is_active";



CREATE INDEX "idx_asaas_webhook_events_org" ON "public"."asaas_webhook_events_crmecoup" USING "btree" ("org_id", "received_at" DESC) WHERE ("org_id" IS NOT NULL);



CREATE INDEX "idx_asaas_webhook_events_status" ON "public"."asaas_webhook_events_crmecoup" USING "btree" ("processing_status", "received_at" DESC);



CREATE INDEX "idx_asaas_webhook_events_subaccount" ON "public"."asaas_webhook_events_crmecoup" USING "btree" ("subaccount_id", "received_at" DESC) WHERE ("subaccount_id" IS NOT NULL);



CREATE INDEX "idx_assignment_log_attendant" ON "public"."assignment_log_crmecoup" USING "btree" ("attendant_id", "assigned_at" DESC) WHERE ("attendant_id" IS NOT NULL);



CREATE INDEX "idx_assignment_log_org_assigned_at" ON "public"."assignment_log_crmecoup" USING "btree" ("org_id", "assigned_at" DESC);



CREATE INDEX "idx_attendants_available" ON "public"."memberships_crmecoup" USING "btree" ("org_id", "is_attendant", "is_available", "last_assigned_at") WHERE ("is_attendant" = true);



CREATE INDEX "idx_automation_contact_runs_contact_id" ON "public"."automation_contact_runs_crmecoup" USING "btree" ("contact_id");



CREATE INDEX "idx_automation_contact_runs_org_id" ON "public"."automation_contact_runs_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_automation_edges_automation_id" ON "public"."automation_edges_crmecoup" USING "btree" ("automation_id");



CREATE INDEX "idx_automation_edges_source" ON "public"."automation_edges_crmecoup" USING "btree" ("source_node_id");



CREATE INDEX "idx_automation_edges_target" ON "public"."automation_edges_crmecoup" USING "btree" ("target_node_id");



CREATE INDEX "idx_automation_exec_is_simulation" ON "public"."automation_executions_crmecoup" USING "btree" ("automation_id", "is_simulation", "started_at" DESC);



CREATE INDEX "idx_automation_executions_automation_id" ON "public"."automation_executions_crmecoup" USING "btree" ("automation_id");



CREATE INDEX "idx_automation_executions_awaiting_answer_node_id" ON "public"."automation_executions_crmecoup" USING "btree" ("awaiting_answer_node_id");



CREATE INDEX "idx_automation_executions_current_node_id" ON "public"."automation_executions_crmecoup" USING "btree" ("current_node_id");



CREATE INDEX "idx_automation_executions_org_id" ON "public"."automation_executions_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_automation_executions_started_at" ON "public"."automation_executions_crmecoup" USING "btree" ("started_at" DESC);



CREATE INDEX "idx_automation_executions_status" ON "public"."automation_executions_crmecoup" USING "btree" ("status");



CREATE INDEX "idx_automation_node_executions_execution_id" ON "public"."automation_node_executions_crmecoup" USING "btree" ("execution_id");



CREATE INDEX "idx_automation_node_executions_node_id" ON "public"."automation_node_executions_crmecoup" USING "btree" ("node_id");



CREATE INDEX "idx_automation_node_executions_status" ON "public"."automation_node_executions_crmecoup" USING "btree" ("status");



CREATE INDEX "idx_automation_nodes_automation_id" ON "public"."automation_nodes_crmecoup" USING "btree" ("automation_id");



CREATE INDEX "idx_automation_nodes_type" ON "public"."automation_nodes_crmecoup" USING "btree" ("node_type", "node_subtype");



CREATE INDEX "idx_automation_templates_category" ON "public"."automation_templates_crmecoup" USING "btree" ("category");



CREATE INDEX "idx_automation_templates_public" ON "public"."automation_templates_crmecoup" USING "btree" ("is_public") WHERE ("is_public" = true);



CREATE INDEX "idx_automations_is_active" ON "public"."automations_crmecoup" USING "btree" ("is_active");



CREATE INDEX "idx_automations_org_active" ON "public"."automations_crmecoup" USING "btree" ("org_id", "is_active") WHERE ("is_active" = true);



CREATE INDEX "idx_automations_org_id" ON "public"."automations_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_automations_trigger_config_webhook" ON "public"."automations_crmecoup" USING "gin" ("trigger_config") WHERE ("trigger_type" = 'webhook'::"text");



CREATE INDEX "idx_automations_trigger_type" ON "public"."automations_crmecoup" USING "btree" ("trigger_type");



CREATE INDEX "idx_automations_trigger_type_active" ON "public"."automations_crmecoup" USING "btree" ("trigger_type", "is_active") WHERE ("is_active" = true);



CREATE INDEX "idx_boost_leads_boost" ON "public"."boost_leads_crmecoup" USING "btree" ("boost_id");



CREATE INDEX "idx_boost_leads_boost_status" ON "public"."boost_leads_crmecoup" USING "btree" ("boost_id", "status");



CREATE INDEX "idx_boost_leads_status" ON "public"."boost_leads_crmecoup" USING "btree" ("status");



CREATE INDEX "idx_boosts_org" ON "public"."boosts_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_boosts_status" ON "public"."boosts_crmecoup" USING "btree" ("status");



CREATE INDEX "idx_campaign_filters_campaign_id" ON "public"."campaign_filters_crmecoup" USING "btree" ("campaign_id");



CREATE INDEX "idx_campaign_filters_type" ON "public"."campaign_filters_crmecoup" USING "btree" ("filter_type");



CREATE INDEX "idx_campaign_stats_campaign_id_date" ON "public"."campaign_stats_crmecoup" USING "btree" ("campaign_id", "date");



CREATE INDEX "idx_campaigns_created_by" ON "public"."campaigns_crmecoup" USING "btree" ("created_by");



CREATE INDEX "idx_campaigns_org_id_status" ON "public"."campaigns_crmecoup" USING "btree" ("org_id", "status");



CREATE INDEX "idx_campaigns_scheduled_at" ON "public"."campaigns_crmecoup" USING "btree" ("scheduled_at") WHERE ("scheduled_at" IS NOT NULL);



CREATE INDEX "idx_campaigns_template" ON "public"."campaigns_crmecoup" USING "btree" ("org_id", "is_template") WHERE ("is_template" = true);



CREATE INDEX "idx_channels_token_sha256" ON "public"."channels_crmecoup" USING "btree" ((("config_json" ->> 'token_sha256'::"text"))) WHERE ("config_json" ? 'token_sha256'::"text");



CREATE INDEX "idx_client_payments_asaas_payment" ON "public"."client_payments_crmecoup" USING "btree" ("asaas_payment_id") WHERE ("asaas_payment_id" IS NOT NULL);



CREATE INDEX "idx_client_payments_contact_id" ON "public"."client_payments_crmecoup" USING "btree" ("contact_id");



CREATE INDEX "idx_client_payments_org" ON "public"."client_payments_crmecoup" USING "btree" ("org_id", "created_at" DESC);



CREATE INDEX "idx_client_payments_reseller" ON "public"."client_payments_crmecoup" USING "btree" ("reseller_org_id", "created_at" DESC);



CREATE INDEX "idx_client_payments_status" ON "public"."client_payments_crmecoup" USING "btree" ("status");



CREATE INDEX "idx_contact_tags_added_by" ON "public"."contact_tags_crmecoup" USING "btree" ("added_by");



CREATE INDEX "idx_contact_tags_contact" ON "public"."contact_tags_crmecoup" USING "btree" ("contact_id");



CREATE INDEX "idx_contact_tags_org" ON "public"."contact_tags_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_contact_tags_tag" ON "public"."contact_tags_crmecoup" USING "btree" ("tag_id");



CREATE INDEX "idx_contacts_avatar_cached_at_crmecoup" ON "public"."contacts_crmecoup" USING "btree" ("avatar_cached_at");



CREATE INDEX "idx_contacts_email_crmecoup" ON "public"."contacts_crmecoup" USING "btree" ("email");



CREATE INDEX "idx_contacts_email_trgm" ON "public"."contacts_crmecoup" USING "gin" ("email" "public"."gin_trgm_ops");



CREATE INDEX "idx_contacts_instagram_id" ON "public"."contacts_crmecoup" USING "btree" ("instagram_id") WHERE ("instagram_id" IS NOT NULL);



CREATE UNIQUE INDEX "idx_contacts_instagram_id_org_unique" ON "public"."contacts_crmecoup" USING "btree" ("org_id", "instagram_id") WHERE ("instagram_id" IS NOT NULL);



CREATE INDEX "idx_contacts_name_trgm" ON "public"."contacts_crmecoup" USING "gin" ("name" "public"."gin_trgm_ops");



CREATE INDEX "idx_contacts_org_created" ON "public"."contacts_crmecoup" USING "btree" ("org_id", "created_at" DESC, "id" DESC);



CREATE INDEX "idx_contacts_org_phone" ON "public"."contacts_crmecoup" USING "btree" ("org_id", "phone");



COMMENT ON INDEX "public"."idx_contacts_org_phone" IS 'Índice para otimizar busca de contatos por telefone e organização';



CREATE INDEX "idx_contacts_phone_crmecoup" ON "public"."contacts_crmecoup" USING "btree" ("phone");



CREATE INDEX "idx_contacts_phone_lookup_crmecoup" ON "public"."contacts_crmecoup" USING "btree" ("phone") WHERE ("phone" IS NOT NULL);



CREATE INDEX "idx_contacts_phone_trgm" ON "public"."contacts_crmecoup" USING "gin" ("phone" "public"."gin_trgm_ops");



CREATE INDEX "idx_contacts_uaz_wa_chatid_crmecoup" ON "public"."contacts_crmecoup" USING "btree" ("uaz_wa_chatid");



CREATE INDEX "idx_conv_reads_user" ON "public"."conversation_reads_crmecoup" USING "btree" ("user_id", "org_id");



CREATE INDEX "idx_conversation_tags_org_id" ON "public"."conversation_tags_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_conversation_tags_tag_id" ON "public"."conversation_tags_crmecoup" USING "btree" ("tag_id");



CREATE INDEX "idx_conversation_views_org_id" ON "public"."conversation_views_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_conversation_views_user_id" ON "public"."conversation_views_crmecoup" USING "btree" ("user_id") WHERE ("user_id" IS NOT NULL);



CREATE INDEX "idx_conversations_channel_id" ON "public"."conversations_crmecoup" USING "btree" ("channel_id");



CREATE INDEX "idx_conversations_conversation_key" ON "public"."conversations_crmecoup" USING "btree" ("conversation_key") WHERE ("conversation_key" IS NOT NULL);



CREATE INDEX "idx_conversations_handover_pending" ON "public"."conversations_crmecoup" USING "btree" ("org_id", "is_ai_enabled") WHERE (("is_ai_enabled" = false) AND ("handed_over_at" IS NOT NULL));



CREATE INDEX "idx_conversations_is_read" ON "public"."conversations_crmecoup" USING "btree" ("is_read", "org_id");



CREATE UNIQUE INDEX "idx_conversations_key_org_unique" ON "public"."conversations_crmecoup" USING "btree" ("org_id", "conversation_key") WHERE ("conversation_key" IS NOT NULL);



CREATE INDEX "idx_conversations_last_inbound" ON "public"."conversations_crmecoup" USING "btree" ("last_inbound_message_at" DESC NULLS LAST);



CREATE INDEX "idx_conversations_last_message_at_crmecoup" ON "public"."conversations_crmecoup" USING "btree" ("last_message_at" DESC);



CREATE INDEX "idx_conversations_not_deleted" ON "public"."conversations_crmecoup" USING "btree" ("org_id", "last_message_at" DESC NULLS LAST) WHERE ("deleted_at" IS NULL);



CREATE INDEX "idx_conversations_org_lastmsg" ON "public"."conversations_crmecoup" USING "btree" ("org_id", "last_message_at" DESC NULLS LAST, "id" DESC) WHERE ("deleted_at" IS NULL);



CREATE INDEX "idx_conversations_platform" ON "public"."conversations_crmecoup" USING "btree" ("platform") WHERE ("platform" IS NOT NULL);



CREATE INDEX "idx_conversations_priority" ON "public"."conversations_crmecoup" USING "btree" ("priority") WHERE ("priority" = ANY (ARRAY['high'::"text", 'urgent'::"text"]));



CREATE INDEX "idx_conversations_queue" ON "public"."conversations_crmecoup" USING "btree" ("org_id", "assignee_id", "is_ai_enabled") WHERE ("assignee_id" IS NULL);



CREATE INDEX "idx_conversations_resolved_at" ON "public"."conversations_crmecoup" USING "btree" ("resolved_at") WHERE ("resolved_at" IS NOT NULL);



CREATE INDEX "idx_conversations_snoozed_until" ON "public"."conversations_crmecoup" USING "btree" ("snoozed_until") WHERE (("snoozed_until" IS NOT NULL) AND ("status" = 'snoozed'::"text"));



CREATE INDEX "idx_conversations_stale_reassign" ON "public"."conversations_crmecoup" USING "btree" ("org_id", "assignee_id", "last_attendant_message_at") WHERE (("assignee_id" IS NOT NULL) AND ("last_message_from" = 'contact'::"text"));



CREATE INDEX "idx_conversations_waiting_since" ON "public"."conversations_crmecoup" USING "btree" ("waiting_since") WHERE ("waiting_since" IS NOT NULL);



CREATE INDEX "idx_csat_org_created" ON "public"."csat_responses_crmecoup" USING "btree" ("org_id", "created_at" DESC);



CREATE INDEX "idx_custom_ai_tools_category" ON "public"."custom_ai_tools_crmecoup" USING "btree" ("category");



CREATE INDEX "idx_custom_ai_tools_is_active" ON "public"."custom_ai_tools_crmecoup" USING "btree" ("is_active") WHERE ("is_active" = true);



CREATE INDEX "idx_custom_ai_tools_name" ON "public"."custom_ai_tools_crmecoup" USING "btree" ("name");



CREATE INDEX "idx_custom_ai_tools_org_id" ON "public"."custom_ai_tools_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_custom_fields_entity_type" ON "public"."custom_fields_crmecoup" USING "btree" ("org_id", "entity_type");



CREATE INDEX "idx_custom_fields_org_id" ON "public"."custom_fields_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_custom_tool_executions_created_at" ON "public"."custom_tool_executions_crmecoup" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_custom_tool_executions_org_id" ON "public"."custom_tool_executions_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_custom_tool_executions_status" ON "public"."custom_tool_executions_crmecoup" USING "btree" ("status");



CREATE INDEX "idx_custom_tool_executions_tool_id" ON "public"."custom_tool_executions_crmecoup" USING "btree" ("tool_id");



CREATE INDEX "idx_custom_tools_active" ON "public"."ai_custom_tools_crmecoup" USING "btree" ("is_active") WHERE ("is_active" = true);



CREATE INDEX "idx_custom_tools_org" ON "public"."ai_custom_tools_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_deal_attachments_deal" ON "public"."deal_attachments_crmecoup" USING "btree" ("deal_id");



CREATE INDEX "idx_deal_attachments_org" ON "public"."deal_attachments_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_deal_products_deal" ON "public"."deal_products_crmecoup" USING "btree" ("deal_id");



CREATE INDEX "idx_deal_products_org" ON "public"."deal_products_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_deal_tags_added_by" ON "public"."deal_tags_crmecoup" USING "btree" ("added_by");



CREATE INDEX "idx_deal_tags_deal" ON "public"."deal_tags_crmecoup" USING "btree" ("deal_id");



CREATE INDEX "idx_deal_tags_org" ON "public"."deal_tags_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_deal_tags_tag" ON "public"."deal_tags_crmecoup" USING "btree" ("tag_id");



CREATE INDEX "idx_deals_assignee_id_crmecoup" ON "public"."deals_crmecoup" USING "btree" ("assignee_id");



CREATE INDEX "idx_deals_contact_id" ON "public"."deals_crmecoup" USING "btree" ("contact_id");



CREATE INDEX "idx_deals_conversation_id_unique" ON "public"."deals_crmecoup" USING "btree" ("conversation_id") WHERE ("conversation_id" IS NOT NULL);



CREATE INDEX "idx_deals_loss_reason_id" ON "public"."deals_crmecoup" USING "btree" ("loss_reason_id");



CREATE INDEX "idx_deals_outcome" ON "public"."deals_crmecoup" USING "btree" ("org_id", "outcome");



CREATE INDEX "idx_deals_pipeline_id" ON "public"."deals_crmecoup" USING "btree" ("pipeline_id");



CREATE INDEX "idx_deals_stage_id_crmecoup" ON "public"."deals_crmecoup" USING "btree" ("stage_id");



CREATE INDEX "idx_deals_stage_position" ON "public"."deals_crmecoup" USING "btree" ("stage_id", "position");



CREATE INDEX "idx_departments_org_id" ON "public"."departments_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_executions_awaiting" ON "public"."automation_executions_crmecoup" USING "btree" ("awaiting_contact_id", "status") WHERE (("status" = 'paused'::"text") AND ("awaiting_answer_node_id" IS NOT NULL));



CREATE INDEX "idx_executions_paused_resume" ON "public"."automation_executions_crmecoup" USING "btree" ("resume_at") WHERE ("status" = 'paused'::"text");



CREATE INDEX "idx_export_jobs_org_status" ON "public"."export_jobs_crmecoup" USING "btree" ("org_id", "status", "created_at" DESC);



CREATE INDEX "idx_export_jobs_queued" ON "public"."export_jobs_crmecoup" USING "btree" ("created_at") WHERE ("status" = 'queued'::"text");



CREATE INDEX "idx_gupshup_events_received" ON "public"."gupshup_webhook_events_crmecoup" USING "btree" ("received_at");



CREATE INDEX "idx_gupshup_events_unprocessed" ON "public"."gupshup_webhook_events_crmecoup" USING "btree" ("channel_id", "processed") WHERE ("processed" = false);



CREATE INDEX "idx_gupshup_templates_channel_status" ON "public"."gupshup_templates_crmecoup" USING "btree" ("channel_id", "status");



CREATE INDEX "idx_gupshup_templates_org_status" ON "public"."gupshup_templates_crmecoup" USING "btree" ("org_id", "status");



CREATE INDEX "idx_gupshup_webhook_events_org_id" ON "public"."gupshup_webhook_events_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_handover_logs_conversation" ON "public"."handover_logs_crmecoup" USING "btree" ("conversation_id", "created_at" DESC);



CREATE INDEX "idx_handover_logs_org_id" ON "public"."handover_logs_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_interactions_deal" ON "public"."interactions_crmecoup" USING "btree" ("deal_id") WHERE ("deal_id" IS NOT NULL);



CREATE INDEX "idx_interactions_occurred_at" ON "public"."interactions_crmecoup" USING "btree" ("occurred_at" DESC);



CREATE INDEX "idx_interactions_org_contact" ON "public"."interactions_crmecoup" USING "btree" ("org_id", "contact_id");



CREATE INDEX "idx_interactions_type" ON "public"."interactions_crmecoup" USING "btree" ("interaction_type") WHERE ("interaction_type" IS NOT NULL);



CREATE UNIQUE INDEX "idx_interactions_unique" ON "public"."interactions_crmecoup" USING "btree" ("contact_id", "interaction_type", "occurred_at");



CREATE INDEX "idx_kb_document_group" ON "public"."knowledge_base_crmecoup" USING "btree" ("document_group_id");



CREATE INDEX "idx_kb_org_embedding_model" ON "public"."knowledge_base_crmecoup" USING "btree" ("org_id", "embedding_model");



CREATE INDEX "idx_knowledge_base_embedding" ON "public"."knowledge_base_crmecoup" USING "ivfflat" ("embedding" "public"."vector_cosine_ops");



CREATE INDEX "idx_knowledge_base_org_id" ON "public"."knowledge_base_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_knowledge_base_source_type" ON "public"."knowledge_base_crmecoup" USING "btree" ("source_type");



CREATE INDEX "idx_lists_org_id" ON "public"."lists_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_loss_reasons_org_id" ON "public"."loss_reasons_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_macros_org_id" ON "public"."macros_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_macros_user_id" ON "public"."macros_crmecoup" USING "btree" ("user_id") WHERE ("user_id" IS NOT NULL);



CREATE INDEX "idx_memberships_custom_role_crmecoup" ON "public"."memberships_crmecoup" USING "btree" ("custom_role_id");



CREATE INDEX "idx_memberships_expires_at" ON "public"."memberships_crmecoup" USING "btree" ("expires_at") WHERE ("expires_at" IS NOT NULL);



CREATE INDEX "idx_memberships_org_id_crmecoup" ON "public"."memberships_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_memberships_user_id_crmecoup" ON "public"."memberships_crmecoup" USING "btree" ("user_id");



CREATE INDEX "idx_messages_body_tsv" ON "public"."messages_crmecoup" USING "gin" ("body_tsv");



CREATE INDEX "idx_messages_campaign_id" ON "public"."messages_crmecoup" USING "btree" ("campaign_id");



CREATE INDEX "idx_messages_campaign_pending" ON "public"."messages_crmecoup" USING "btree" ("campaign_id", "created_at") WHERE (("campaign_id" IS NOT NULL) AND ("status" = ANY (ARRAY['queued'::"text", 'sending'::"text"])));



CREATE INDEX "idx_messages_contact_id" ON "public"."messages_crmecoup" USING "btree" ("contact_id") WHERE ("contact_id" IS NOT NULL);



CREATE INDEX "idx_messages_conversation_created" ON "public"."messages_crmecoup" USING "btree" ("conversation_id", "created_at" DESC) WHERE ("deleted_at" IS NULL);



CREATE INDEX "idx_messages_conversation_id_crmecoup" ON "public"."messages_crmecoup" USING "btree" ("conversation_id");



CREATE INDEX "idx_messages_media_retry" ON "public"."messages_crmecoup" USING "btree" ("media_download_next_retry_at") WHERE (("media_download_failed" = true) AND ("media_download_attempts" < 5));



CREATE INDEX "idx_messages_message_type" ON "public"."messages_crmecoup" USING "btree" ("message_type") WHERE ("message_type" <> 'message'::"text");



CREATE INDEX "idx_messages_metadata_wa_id" ON "public"."messages_crmecoup" USING "btree" ((("metadata_json" ->> 'wa_id'::"text"))) WHERE ("metadata_json" IS NOT NULL);



CREATE INDEX "idx_messages_org_created" ON "public"."messages_crmecoup" USING "btree" ("org_id", "created_at" DESC);



CREATE INDEX "idx_messages_org_id" ON "public"."messages_crmecoup" USING "btree" ("org_id") WHERE ("org_id" IS NOT NULL);



CREATE INDEX "idx_messages_private" ON "public"."messages_crmecoup" USING "btree" ("conversation_id", "private") WHERE ("private" = true);



CREATE UNIQUE INDEX "idx_messages_provider_id_unique" ON "public"."messages_crmecoup" USING "btree" ("conversation_id", "provider_message_id") WHERE ("provider_message_id" IS NOT NULL);



COMMENT ON INDEX "public"."idx_messages_provider_id_unique" IS 'Fase 52-03: idempotency cross-provider. Previne insert duplicado de mesma provider_message_id na mesma org. Ver gupshup-webhook ON CONFLICT clause + try_advisory_lock_message advisory lock.';



CREATE INDEX "idx_messages_reply_to_id" ON "public"."messages_crmecoup" USING "btree" ("reply_to_id") WHERE ("reply_to_id" IS NOT NULL);



CREATE INDEX "idx_messages_reply_to_message_id" ON "public"."messages_crmecoup" USING "btree" ("reply_to_message_id") WHERE ("reply_to_message_id" IS NOT NULL);



CREATE INDEX "idx_org_webhooks_active_lookup" ON "public"."org_webhooks_crmecoup" USING "btree" ("org_id", "event") WHERE ("is_active" = true);



CREATE INDEX "idx_organizations_account_status_gin" ON "public"."organizations_crmecoup" USING "gin" ("account_status_jsonb");



CREATE INDEX "idx_organizations_asaas_customer_id" ON "public"."organizations_crmecoup" USING "btree" ("asaas_customer_id") WHERE ("asaas_customer_id" IS NOT NULL);



CREATE INDEX "idx_organizations_asaas_subscription_id" ON "public"."organizations_crmecoup" USING "btree" ("asaas_subscription_id") WHERE ("asaas_subscription_id" IS NOT NULL);



CREATE INDEX "idx_organizations_billing_status" ON "public"."organizations_crmecoup" USING "btree" ("billing_status") WHERE ("billing_status" <> 'active'::"text");



CREATE INDEX "idx_organizations_cancel_at_period_end" ON "public"."organizations_crmecoup" USING "btree" ("cancel_at_period_end") WHERE ("cancel_at_period_end" = true);



CREATE INDEX "idx_organizations_lead_creation_mode" ON "public"."organizations_crmecoup" USING "btree" ("lead_creation_mode");



CREATE INDEX "idx_organizations_org_type" ON "public"."organizations_crmecoup" USING "btree" ("org_type");



CREATE INDEX "idx_organizations_parent_org_id" ON "public"."organizations_crmecoup" USING "btree" ("parent_org_id") WHERE ("parent_org_id" IS NOT NULL);



CREATE INDEX "idx_pipeline_rules_org_id_active" ON "public"."pipeline_rules_crmecoup" USING "btree" ("org_id", "is_active");



CREATE INDEX "idx_pipeline_rules_priority" ON "public"."pipeline_rules_crmecoup" USING "btree" ("priority" DESC) WHERE ("is_active" = true);



CREATE INDEX "idx_products_org_id" ON "public"."products_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_quota_warnings_org" ON "public"."quota_warnings_crmecoup" USING "btree" ("org_id", "created_at" DESC);



CREATE INDEX "idx_rate_limit_bucket" ON "public"."rate_limit_counters_crmecoup" USING "btree" ("bucket_start");



CREATE INDEX "idx_reseller_signup_intents_email" ON "public"."reseller_signup_intents_crmecoup" USING "btree" ("email");



CREATE INDEX "idx_reseller_signup_intents_payment_id" ON "public"."reseller_signup_intents_crmecoup" USING "btree" ("asaas_payment_id") WHERE ("asaas_payment_id" IS NOT NULL);



CREATE INDEX "idx_reseller_signup_intents_payment_link" ON "public"."reseller_signup_intents_crmecoup" USING "btree" ("payment_link_id") WHERE ("payment_link_id" IS NOT NULL);



CREATE INDEX "idx_reseller_signup_intents_status" ON "public"."reseller_signup_intents_crmecoup" USING "btree" ("status", "created_at" DESC);



CREATE INDEX "idx_rimp_actor" ON "public"."reseller_impersonation_log_crmecoup" USING "btree" ("actor_user_id", "started_at" DESC);



CREATE INDEX "idx_rimp_impersonated" ON "public"."reseller_impersonation_log_crmecoup" USING "btree" ("impersonated_org_id", "started_at" DESC);



CREATE INDEX "idx_rimp_started" ON "public"."reseller_impersonation_log_crmecoup" USING "btree" ("started_at" DESC);



CREATE INDEX "idx_rmp_org_id_created" ON "public"."reseller_master_payments_crmecoup" USING "btree" ("org_id", "created_at" DESC);



CREATE INDEX "idx_rmp_paid_at" ON "public"."reseller_master_payments_crmecoup" USING "btree" ("paid_at" DESC) WHERE ("paid_at" IS NOT NULL);



CREATE INDEX "idx_rmp_status" ON "public"."reseller_master_payments_crmecoup" USING "btree" ("status", "created_at" DESC);



CREATE INDEX "idx_rmp_subscription_id" ON "public"."reseller_master_payments_crmecoup" USING "btree" ("asaas_subscription_id") WHERE ("asaas_subscription_id" IS NOT NULL);



CREATE INDEX "idx_role_permissions_role_crmecoup" ON "public"."role_permissions_crmecoup" USING "btree" ("role_id");



CREATE INDEX "idx_scheduled_messages_contact" ON "public"."scheduled_messages_crmecoup" USING "btree" ("contact_id", "status");



CREATE INDEX "idx_scheduled_messages_failed" ON "public"."scheduled_messages_crmecoup" USING "btree" ("created_at" DESC) WHERE ("status" = 'failed'::"text");



CREATE INDEX "idx_scheduled_messages_org" ON "public"."scheduled_messages_crmecoup" USING "btree" ("org_id", "status");



CREATE INDEX "idx_scheduled_messages_pending" ON "public"."scheduled_messages_crmecoup" USING "btree" ("scheduled_for") WHERE ("status" = 'pending'::"text");



CREATE INDEX "idx_stages_count_in_metrics" ON "public"."stages_crmecoup" USING "btree" ("count_in_metrics", "org_id");



CREATE INDEX "idx_super_admins_is_active" ON "public"."super_admins_crmecoup" USING "btree" ("is_active") WHERE ("is_active" = true);



CREATE INDEX "idx_suppression_list_contact_id" ON "public"."suppression_list_crmecoup" USING "btree" ("contact_id");



CREATE INDEX "idx_suppression_org_phone" ON "public"."suppression_list_crmecoup" USING "btree" ("org_id", "phone");



CREATE INDEX "idx_sync_history_meta_cliente_id" ON "public"."sync_history_meta" USING "btree" ("cliente_id");



CREATE INDEX "idx_sync_history_meta_created_at" ON "public"."sync_history_meta" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_sync_history_meta_status" ON "public"."sync_history_meta" USING "btree" ("status");



CREATE INDEX "idx_tags_org_id" ON "public"."tags_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_tasks_assigned_to" ON "public"."tasks_crmecoup" USING "btree" ("assigned_to") WHERE ("status" = ANY (ARRAY['pending'::"text", 'in_progress'::"text"]));



CREATE INDEX "idx_tasks_contact" ON "public"."tasks_crmecoup" USING "btree" ("contact_id") WHERE ("contact_id" IS NOT NULL);



CREATE INDEX "idx_tasks_created_at" ON "public"."tasks_crmecoup" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_tasks_deal" ON "public"."tasks_crmecoup" USING "btree" ("deal_id") WHERE ("deal_id" IS NOT NULL);



CREATE INDEX "idx_tasks_due_date" ON "public"."tasks_crmecoup" USING "btree" ("due_date") WHERE (("status" <> 'completed'::"text") AND ("status" <> 'cancelled'::"text") AND ("due_date" IS NOT NULL));



CREATE INDEX "idx_tasks_org_status" ON "public"."tasks_crmecoup" USING "btree" ("org_id", "status");



CREATE INDEX "idx_tasks_priority" ON "public"."tasks_crmecoup" USING "btree" ("priority", "status");



CREATE INDEX "idx_templates_active" ON "public"."message_templates_crmecoup" USING "btree" ("is_active") WHERE ("is_active" = true);



CREATE INDEX "idx_templates_category" ON "public"."message_templates_crmecoup" USING "btree" ("category") WHERE ("category" IS NOT NULL);



CREATE INDEX "idx_templates_name" ON "public"."message_templates_crmecoup" USING "btree" ("name");



CREATE INDEX "idx_templates_org" ON "public"."message_templates_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_templates_usage" ON "public"."message_templates_crmecoup" USING "btree" ("usage_count" DESC);



CREATE INDEX "idx_tool_executions_conversation" ON "public"."ai_tool_executions_crmecoup" USING "btree" ("conversation_id") WHERE ("conversation_id" IS NOT NULL);



CREATE INDEX "idx_tool_executions_created" ON "public"."ai_tool_executions_crmecoup" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_tool_executions_org" ON "public"."ai_tool_executions_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_tool_executions_status" ON "public"."ai_tool_executions_crmecoup" USING "btree" ("execution_status");



CREATE INDEX "idx_tool_executions_tool_name" ON "public"."ai_tool_executions_crmecoup" USING "btree" ("tool_name");



CREATE INDEX "idx_usage_counters_org" ON "public"."usage_counters_crmecoup" USING "btree" ("org_id", "period" DESC);



CREATE INDEX "idx_user_context_org_id" ON "public"."user_context_crmecoup" USING "btree" ("current_org_id");



CREATE INDEX "idx_user_permissions_user_org_crmecoup" ON "public"."user_permissions_crmecoup" USING "btree" ("user_id", "org_id");



CREATE INDEX "idx_user_roles_org_id" ON "public"."user_roles_crmecoup" USING "btree" ("org_id") WHERE ("org_id" IS NOT NULL);



CREATE UNIQUE INDEX "idx_v_admin_reseller_mrr_monthly_month" ON "public"."v_admin_reseller_mrr_monthly" USING "btree" ("month");



CREATE UNIQUE INDEX "idx_v_attendance_metrics_pk" ON "public"."v_attendance_metrics" USING "btree" ("org_id", "metric_date");



CREATE UNIQUE INDEX "idx_v_org_usage_org_id" ON "public"."v_org_usage_crmecoup" USING "btree" ("org_id");



CREATE INDEX "idx_wacl_events_retry" ON "public"."whatsapp_cloud_webhook_events_crmecoup" USING "btree" ("received_at") WHERE (("error" IS NOT NULL) AND ("processed" = false) AND ("retry_count" < 5));



CREATE INDEX "idx_wacl_events_unprocessed" ON "public"."whatsapp_cloud_webhook_events_crmecoup" USING "btree" ("channel_id", "processed") WHERE ("processed" = false);



CREATE INDEX "idx_wacl_templates_org_status" ON "public"."whatsapp_cloud_templates_crmecoup" USING "btree" ("org_id", "status");



CREATE INDEX "idx_webhook_events_org" ON "public"."uazapi_webhook_events_crmecoup" USING "btree" ("org_id", "received_at" DESC);



CREATE INDEX "idx_webhook_events_status" ON "public"."uazapi_webhook_events_crmecoup" USING "btree" ("status", "received_at");



CREATE INDEX "idx_working_hours_org_id" ON "public"."working_hours_crmecoup" USING "btree" ("org_id");



CREATE UNIQUE INDEX "pipelines_one_default_per_org" ON "public"."pipelines_crmecoup" USING "btree" ("org_id") WHERE "is_default";



CREATE INDEX "profiles_crmecoup_email_idx" ON "public"."profiles_crmecoup" USING "btree" ("email");



CREATE INDEX "profiles_crmecoup_org_id_idx" ON "public"."profiles_crmecoup" USING "btree" ("org_id");



CREATE INDEX "profiles_crmecoup_user_id_idx" ON "public"."profiles_crmecoup" USING "btree" ("user_id");



CREATE UNIQUE INDEX "uniq_tags_org_name" ON "public"."tags_crmecoup" USING "btree" ("org_id", "name");



CREATE UNIQUE INDEX "uq_suppression_org_phone" ON "public"."suppression_list_crmecoup" USING "btree" ("org_id", "phone") WHERE ("phone" IS NOT NULL);



CREATE UNIQUE INDEX "uq_user_roles_org_name" ON "public"."user_roles_crmecoup" USING "btree" ("org_id", "name") WHERE ("is_system" = false);



CREATE UNIQUE INDEX "uq_user_roles_system_name" ON "public"."user_roles_crmecoup" USING "btree" ("name") WHERE ("is_system" = true);



CREATE UNIQUE INDEX "uq_webhook_events_event_id" ON "public"."uazapi_webhook_events_crmecoup" USING "btree" ("event_id") WHERE ("event_id" IS NOT NULL);



ALTER INDEX "public"."idx_audit_log_org_created" ATTACH PARTITION "public"."audit_log_crmecoup_202604_org_id_created_at_idx";



ALTER INDEX "public"."audit_log_crmecoup_pkey" ATTACH PARTITION "public"."audit_log_crmecoup_202604_pkey";



ALTER INDEX "public"."idx_audit_log_table_record" ATTACH PARTITION "public"."audit_log_crmecoup_202604_table_name_record_id_idx";



ALTER INDEX "public"."idx_audit_log_user_id" ATTACH PARTITION "public"."audit_log_crmecoup_202604_user_id_idx";



ALTER INDEX "public"."idx_audit_log_org_created" ATTACH PARTITION "public"."audit_log_crmecoup_202605_org_id_created_at_idx";



ALTER INDEX "public"."audit_log_crmecoup_pkey" ATTACH PARTITION "public"."audit_log_crmecoup_202605_pkey";



ALTER INDEX "public"."idx_audit_log_table_record" ATTACH PARTITION "public"."audit_log_crmecoup_202605_table_name_record_id_idx";



ALTER INDEX "public"."idx_audit_log_user_id" ATTACH PARTITION "public"."audit_log_crmecoup_202605_user_id_idx";



ALTER INDEX "public"."idx_audit_log_org_created" ATTACH PARTITION "public"."audit_log_crmecoup_202606_org_id_created_at_idx";



ALTER INDEX "public"."audit_log_crmecoup_pkey" ATTACH PARTITION "public"."audit_log_crmecoup_202606_pkey";



ALTER INDEX "public"."idx_audit_log_table_record" ATTACH PARTITION "public"."audit_log_crmecoup_202606_table_name_record_id_idx";



ALTER INDEX "public"."idx_audit_log_user_id" ATTACH PARTITION "public"."audit_log_crmecoup_202606_user_id_idx";



ALTER INDEX "public"."idx_audit_log_org_created" ATTACH PARTITION "public"."audit_log_crmecoup_202607_org_id_created_at_idx";



ALTER INDEX "public"."audit_log_crmecoup_pkey" ATTACH PARTITION "public"."audit_log_crmecoup_202607_pkey";



ALTER INDEX "public"."idx_audit_log_table_record" ATTACH PARTITION "public"."audit_log_crmecoup_202607_table_name_record_id_idx";



ALTER INDEX "public"."idx_audit_log_user_id" ATTACH PARTITION "public"."audit_log_crmecoup_202607_user_id_idx";



ALTER INDEX "public"."idx_audit_log_org_created" ATTACH PARTITION "public"."audit_log_crmecoup_202608_org_id_created_at_idx";



ALTER INDEX "public"."audit_log_crmecoup_pkey" ATTACH PARTITION "public"."audit_log_crmecoup_202608_pkey";



ALTER INDEX "public"."idx_audit_log_table_record" ATTACH PARTITION "public"."audit_log_crmecoup_202608_table_name_record_id_idx";



ALTER INDEX "public"."idx_audit_log_user_id" ATTACH PARTITION "public"."audit_log_crmecoup_202608_user_id_idx";



ALTER INDEX "public"."idx_audit_log_org_created" ATTACH PARTITION "public"."audit_log_crmecoup_202609_org_id_created_at_idx";



ALTER INDEX "public"."audit_log_crmecoup_pkey" ATTACH PARTITION "public"."audit_log_crmecoup_202609_pkey";



ALTER INDEX "public"."idx_audit_log_table_record" ATTACH PARTITION "public"."audit_log_crmecoup_202609_table_name_record_id_idx";



ALTER INDEX "public"."idx_audit_log_user_id" ATTACH PARTITION "public"."audit_log_crmecoup_202609_user_id_idx";



CREATE OR REPLACE TRIGGER "audit_trigger" AFTER INSERT OR DELETE OR UPDATE ON "public"."ai_agents_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."audit_log_write"();



CREATE OR REPLACE TRIGGER "audit_trigger" AFTER INSERT OR DELETE OR UPDATE ON "public"."ai_configurations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."audit_log_write"();



CREATE OR REPLACE TRIGGER "audit_trigger" AFTER INSERT OR DELETE OR UPDATE ON "public"."automations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."audit_log_write"();



CREATE OR REPLACE TRIGGER "audit_trigger" AFTER INSERT OR DELETE OR UPDATE ON "public"."campaigns_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."audit_log_write"();



CREATE OR REPLACE TRIGGER "audit_trigger" AFTER INSERT OR DELETE OR UPDATE ON "public"."channels_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."audit_log_write"();



CREATE OR REPLACE TRIGGER "audit_trigger" AFTER INSERT OR DELETE OR UPDATE ON "public"."contacts_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."audit_log_write"();



CREATE OR REPLACE TRIGGER "audit_trigger" AFTER INSERT OR DELETE OR UPDATE ON "public"."deals_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."audit_log_write"();



CREATE OR REPLACE TRIGGER "audit_trigger" AFTER INSERT OR DELETE OR UPDATE ON "public"."knowledge_base_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."audit_log_write"();



CREATE OR REPLACE TRIGGER "audit_trigger" AFTER INSERT OR DELETE OR UPDATE ON "public"."memberships_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."audit_log_write"();



CREATE OR REPLACE TRIGGER "audit_trigger" AFTER INSERT OR DELETE OR UPDATE ON "public"."messages_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."audit_log_write"();



CREATE OR REPLACE TRIGGER "audit_trigger" AFTER INSERT OR DELETE OR UPDATE ON "public"."pipelines_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."audit_log_write"();



CREATE OR REPLACE TRIGGER "auto_create_deal_trigger" AFTER INSERT ON "public"."conversations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."auto_create_deal_from_conversation"();



CREATE OR REPLACE TRIGGER "automation_created_trigger" AFTER INSERT ON "public"."automations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."log_automation_created"();



CREATE OR REPLACE TRIGGER "automation_cron_lifecycle" AFTER INSERT OR DELETE OR UPDATE OF "trigger_type", "trigger_config", "is_active" ON "public"."automations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."manage_automation_cron_lifecycle"();



CREATE OR REPLACE TRIGGER "automation_toggled_trigger" AFTER UPDATE ON "public"."automations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."log_automation_toggled"();



CREATE OR REPLACE TRIGGER "automation_trigger_deal_stage_change" AFTER UPDATE ON "public"."deals_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_automation_on_deal_stage_change"();



CREATE OR REPLACE TRIGGER "automation_trigger_new_contact" AFTER INSERT ON "public"."contacts_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_automation_on_new_contact"();



CREATE OR REPLACE TRIGGER "automation_trigger_new_message" AFTER INSERT ON "public"."messages_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_automation_on_new_message"();



CREATE OR REPLACE TRIGGER "automation_trigger_tag_added" AFTER INSERT ON "public"."contact_tags_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."trigger_automation_on_tag_added"();



CREATE OR REPLACE TRIGGER "campaign_created_trigger" AFTER INSERT ON "public"."campaigns_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."log_campaign_created"();



CREATE OR REPLACE TRIGGER "contact_created_trigger" AFTER INSERT ON "public"."contacts_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."log_contact_created"();



CREATE OR REPLACE TRIGGER "conversation_created_trigger" AFTER INSERT ON "public"."conversations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."log_conversation_created"();



CREATE OR REPLACE TRIGGER "create_profile_on_membership" AFTER INSERT ON "public"."memberships_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."create_profile_crmecoup"();



CREATE OR REPLACE TRIGGER "deal_created_trigger" AFTER INSERT ON "public"."deals_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."log_deal_created"();



CREATE OR REPLACE TRIGGER "deal_moved_trigger" AFTER UPDATE ON "public"."deals_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."log_deal_moved"();



CREATE OR REPLACE TRIGGER "on_organization_created_setup_crm" AFTER INSERT ON "public"."organizations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."handle_new_organization_crm"();



CREATE OR REPLACE TRIGGER "profiles_crmecoup_updated_at" BEFORE UPDATE ON "public"."profiles_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_profiles_crmecoup_updated_at"();



CREATE OR REPLACE TRIGGER "tg_asaas_subaccount_webhooks_updated_at" BEFORE UPDATE ON "public"."asaas_subaccount_webhooks_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."asaas_subaccount_webhooks_touch"();



CREATE OR REPLACE TRIGGER "tg_channels_quota_check" BEFORE INSERT ON "public"."channels_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."channels_quota_check_trigger"();



CREATE OR REPLACE TRIGGER "tg_client_payments_updated_at" BEFORE UPDATE ON "public"."client_payments_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."client_payments_touch"();



CREATE OR REPLACE TRIGGER "tg_contacts_quota_check" BEFORE INSERT ON "public"."contacts_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."contacts_quota_check_trigger"();



CREATE OR REPLACE TRIGGER "tg_enforce_org_hierarchy_depth" BEFORE INSERT OR UPDATE OF "parent_org_id" ON "public"."organizations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."enforce_org_hierarchy_depth"();



CREATE OR REPLACE TRIGGER "tg_rmp_updated_at" BEFORE UPDATE ON "public"."reseller_master_payments_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."rmp_set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_aal_sync_columns" BEFORE INSERT OR UPDATE ON "public"."admin_audit_log_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."admin_audit_log_sync_columns"();



CREATE OR REPLACE TRIGGER "trg_activities_updated_at" BEFORE UPDATE ON "public"."crm_activities_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."activities_set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_ai_tool_overrides_updated_at" BEFORE UPDATE ON "public"."ai_tool_org_overrides_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."touch_ai_tool_org_overrides_updated_at"();



CREATE OR REPLACE TRIGGER "trg_ai_tools_audit" AFTER INSERT OR DELETE OR UPDATE ON "public"."ai_tools_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."log_ai_tools_change"();



CREATE OR REPLACE TRIGGER "trg_channels_quota_decrement" AFTER DELETE ON "public"."channels_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."fn_channels_quota_decrement"();



CREATE OR REPLACE TRIGGER "trg_contacts_quota_decrement" AFTER DELETE ON "public"."contacts_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."fn_contacts_quota_decrement"();



CREATE OR REPLACE TRIGGER "trg_conversation_resolved_at" BEFORE UPDATE OF "status" ON "public"."conversations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."trg_fn_conversation_resolved_at"();



CREATE OR REPLACE TRIGGER "trg_conversation_tags_sync_org_id" BEFORE INSERT OR UPDATE ON "public"."conversation_tags_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."conversation_tags_sync_org_id"();



CREATE OR REPLACE TRIGGER "trg_deal_tags_validate_org_id" BEFORE INSERT OR UPDATE ON "public"."deal_tags_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."deal_tags_validate_org_id"();



CREATE OR REPLACE TRIGGER "trg_enforce_membership_field_permissions" BEFORE UPDATE ON "public"."memberships_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."enforce_membership_field_permissions"();



CREATE OR REPLACE TRIGGER "trg_enforce_org_privileged_columns" BEFORE UPDATE ON "public"."organizations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."enforce_org_privileged_columns"();



CREATE OR REPLACE TRIGGER "trg_increment_unread_count" AFTER INSERT ON "public"."messages_crmecoup" FOR EACH ROW WHEN ((("new"."private" IS NOT TRUE) AND (("new"."message_type" IS NULL) OR ("new"."message_type" = 'message'::"text")))) EXECUTE FUNCTION "public"."fn_increment_unread_count"();



CREATE OR REPLACE TRIGGER "trg_lock_user_role_scope" BEFORE UPDATE ON "public"."user_roles_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."lock_user_role_scope_crmecoup"();



CREATE OR REPLACE TRIGGER "trg_mark_first_attendant_message" AFTER INSERT ON "public"."messages_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."mark_first_attendant_message"();



CREATE OR REPLACE TRIGGER "trg_message_unread_undelete" AFTER INSERT ON "public"."messages_crmecoup" FOR EACH ROW WHEN ((("new"."private" IS NOT TRUE) AND (("new"."message_type" IS NULL) OR ("new"."message_type" = 'message'::"text")))) EXECUTE FUNCTION "public"."fn_message_unread_undelete"();



CREATE OR REPLACE TRIGGER "trg_messages_sla_tracking" AFTER INSERT ON "public"."messages_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."trg_fn_messages_sla_tracking"();



CREATE OR REPLACE TRIGGER "trg_on_handover_request" AFTER UPDATE ON "public"."conversations_crmecoup" FOR EACH ROW WHEN (("old"."is_ai_enabled" IS DISTINCT FROM "new"."is_ai_enabled")) EXECUTE FUNCTION "public"."trigger_on_handover_request"();



CREATE OR REPLACE TRIGGER "trg_pause_ai_on_human_message" AFTER INSERT ON "public"."messages_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."pause_ai_on_human_outbound"();



CREATE OR REPLACE TRIGGER "trg_pipeline_single_default" BEFORE INSERT OR UPDATE OF "is_default" ON "public"."pipelines_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."fn_pipeline_single_default"();



CREATE OR REPLACE TRIGGER "trg_update_last_inbound" AFTER INSERT ON "public"."messages_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_conversation_last_inbound"();



CREATE OR REPLACE TRIGGER "trg_validate_membership_custom_role" BEFORE INSERT OR UPDATE OF "custom_role_id", "org_id" ON "public"."memberships_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."validate_membership_custom_role_crmecoup"();



CREATE OR REPLACE TRIGGER "trg_webhook_contacts_ins" AFTER INSERT ON "public"."contacts_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."tg_webhook_contacts"();



CREATE OR REPLACE TRIGGER "trg_webhook_contacts_upd" AFTER UPDATE ON "public"."contacts_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."tg_webhook_contacts"();



CREATE OR REPLACE TRIGGER "trg_webhook_conversations_ins" AFTER INSERT ON "public"."conversations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."tg_webhook_conversations"();



CREATE OR REPLACE TRIGGER "trg_webhook_deals_ins" AFTER INSERT ON "public"."deals_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."tg_webhook_deals"();



CREATE OR REPLACE TRIGGER "trg_webhook_deals_upd" AFTER UPDATE ON "public"."deals_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."tg_webhook_deals"();



CREATE OR REPLACE TRIGGER "trg_webhook_messages_ins" AFTER INSERT ON "public"."messages_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."tg_webhook_messages"();



CREATE OR REPLACE TRIGGER "trigger_log_handover_changes" AFTER UPDATE ON "public"."conversations_crmecoup" FOR EACH ROW WHEN (("old"."is_ai_enabled" IS DISTINCT FROM "new"."is_ai_enabled")) EXECUTE FUNCTION "public"."log_handover_changes"();



CREATE OR REPLACE TRIGGER "trigger_set_task_completed_at" BEFORE UPDATE ON "public"."tasks_crmecoup" FOR EACH ROW WHEN (("old"."status" IS DISTINCT FROM "new"."status")) EXECUTE FUNCTION "public"."set_task_completed_at"();



CREATE OR REPLACE TRIGGER "trigger_update_ai_agent_nodes_updated_at" BEFORE UPDATE ON "public"."ai_agent_nodes_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_ai_agent_nodes_updated_at"();



CREATE OR REPLACE TRIGGER "update_ai_agents_updated_at" BEFORE UPDATE ON "public"."ai_agents_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_ai_configurations_updated_at" BEFORE UPDATE ON "public"."ai_configurations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_ai_conversation_history_updated_at" BEFORE UPDATE ON "public"."ai_conversation_history_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_ai_custom_tools_updated_at" BEFORE UPDATE ON "public"."ai_custom_tools_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_ai_tools_updated_at" BEFORE UPDATE ON "public"."ai_tools_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_automation_nodes_updated_at" BEFORE UPDATE ON "public"."automation_nodes_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



CREATE OR REPLACE TRIGGER "update_automations_updated_at" BEFORE UPDATE ON "public"."automations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



CREATE OR REPLACE TRIGGER "update_campaigns_updated_at_crmecoup" BEFORE UPDATE ON "public"."campaigns_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



CREATE OR REPLACE TRIGGER "update_channels_updated_at_crmecoup" BEFORE UPDATE ON "public"."channels_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



CREATE OR REPLACE TRIGGER "update_contacts_updated_at_crmecoup" BEFORE UPDATE ON "public"."contacts_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



CREATE OR REPLACE TRIGGER "update_conversations_updated_at_crmecoup" BEFORE UPDATE ON "public"."conversations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



CREATE OR REPLACE TRIGGER "update_crm_rules_updated_at_crmecoup" BEFORE UPDATE ON "public"."crm_rules_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



CREATE OR REPLACE TRIGGER "update_csc_updated_at" BEFORE UPDATE ON "public"."conversation_sla_config_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_custom_ai_tools_updated_at" BEFORE UPDATE ON "public"."custom_ai_tools_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_deal_on_message_trigger" AFTER INSERT ON "public"."messages_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_deal_on_new_message"();



CREATE OR REPLACE TRIGGER "update_deals_updated_at_crmecoup" BEFORE UPDATE ON "public"."deals_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



CREATE OR REPLACE TRIGGER "update_discount_rules_ecoup_updated_at" BEFORE UPDATE ON "public"."discount_rules_ecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_ecoup"();



CREATE OR REPLACE TRIGGER "update_knowledge_base_updated_at" BEFORE UPDATE ON "public"."knowledge_base_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_organizations_updated_at_crmecoup" BEFORE UPDATE ON "public"."organizations_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



CREATE OR REPLACE TRIGGER "update_pipeline_rules_updated_at_crmecoup" BEFORE UPDATE ON "public"."pipeline_rules_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



CREATE OR REPLACE TRIGGER "update_pipelines_updated_at_crmecoup" BEFORE UPDATE ON "public"."pipelines_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



CREATE OR REPLACE TRIGGER "update_profiles_ecoup_updated_at" BEFORE UPDATE ON "public"."profiles_ecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_ecoup"();



CREATE OR REPLACE TRIGGER "update_proposals_ecoup_updated_at" BEFORE UPDATE ON "public"."proposals_ecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_ecoup"();



CREATE OR REPLACE TRIGGER "update_services_ecoup_updated_at" BEFORE UPDATE ON "public"."services_ecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_ecoup"();



CREATE OR REPLACE TRIGGER "update_sla_policies_updated_at_crmecoup" BEFORE UPDATE ON "public"."sla_policies_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



CREATE OR REPLACE TRIGGER "update_stages_updated_at_crmecoup" BEFORE UPDATE ON "public"."stages_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



CREATE OR REPLACE TRIGGER "update_sync_history_meta_updated_at_trigger" BEFORE UPDATE ON "public"."sync_history_meta" FOR EACH ROW EXECUTE FUNCTION "public"."update_sync_history_meta_updated_at"();



CREATE OR REPLACE TRIGGER "update_tasks_updated_at" BEFORE UPDATE ON "public"."tasks_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_templates_updated_at" BEFORE UPDATE ON "public"."message_templates_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_user_roles_updated_at_crmecoup" BEFORE UPDATE ON "public"."user_roles_crmecoup" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column_crmecoup"();



ALTER TABLE ONLY "public"."activities_crmecoup"
    ADD CONSTRAINT "activities_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."activity_types_crmecoup"
    ADD CONSTRAINT "activity_types_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."admin_audit_log_crmecoup"
    ADD CONSTRAINT "admin_audit_log_crmecoup_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."ai_agent_inheritance_crmecoup"
    ADD CONSTRAINT "ai_agent_inheritance_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_agent_nodes_crmecoup"
    ADD CONSTRAINT "ai_agent_nodes_crmecoup_automation_id_fkey" FOREIGN KEY ("automation_id") REFERENCES "public"."automations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_agent_nodes_crmecoup"
    ADD CONSTRAINT "ai_agent_nodes_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_agents_crmecoup"
    ADD CONSTRAINT "ai_agents_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_configurations_crmecoup"
    ADD CONSTRAINT "ai_configurations_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_conversation_history_crmecoup"
    ADD CONSTRAINT "ai_conversation_history_crmecoup_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_conversation_history_crmecoup"
    ADD CONSTRAINT "ai_conversation_history_crmecoup_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_conversation_history_crmecoup"
    ADD CONSTRAINT "ai_conversation_history_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_custom_tools_crmecoup"
    ADD CONSTRAINT "ai_custom_tools_crmecoup_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."ai_custom_tools_crmecoup"
    ADD CONSTRAINT "ai_custom_tools_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_execution_logs_crmecoup"
    ADD CONSTRAINT "ai_execution_logs_crmecoup_automation_execution_id_fkey" FOREIGN KEY ("automation_execution_id") REFERENCES "public"."automation_executions_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_execution_logs_crmecoup"
    ADD CONSTRAINT "ai_execution_logs_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_function_calls_crmecoup"
    ADD CONSTRAINT "ai_function_calls_crmecoup_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."ai_function_calls_crmecoup"
    ADD CONSTRAINT "ai_function_calls_crmecoup_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "public"."automation_executions_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_function_calls_crmecoup"
    ADD CONSTRAINT "ai_function_calls_crmecoup_node_execution_id_fkey" FOREIGN KEY ("node_execution_id") REFERENCES "public"."automation_node_executions_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."ai_function_calls_crmecoup"
    ADD CONSTRAINT "ai_function_calls_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_function_calls_crmecoup"
    ADD CONSTRAINT "ai_function_calls_crmecoup_tool_id_fkey" FOREIGN KEY ("tool_id") REFERENCES "public"."ai_tools_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."ai_tool_executions_crmecoup"
    ADD CONSTRAINT "ai_tool_executions_crmecoup_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."ai_tool_executions_crmecoup"
    ADD CONSTRAINT "ai_tool_executions_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_tool_org_overrides_crmecoup"
    ADD CONSTRAINT "ai_tool_org_overrides_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_tools_change_log_crmecoup"
    ADD CONSTRAINT "ai_tools_change_log_crmecoup_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."ai_tools_change_log_crmecoup"
    ADD CONSTRAINT "ai_tools_change_log_crmecoup_tool_id_fkey" FOREIGN KEY ("tool_id") REFERENCES "public"."ai_tools_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."ai_tools_crmecoup"
    ADD CONSTRAINT "ai_tools_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."api_keys_crmecoup"
    ADD CONSTRAINT "api_keys_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."asaas_subaccount_webhooks_crmecoup"
    ADD CONSTRAINT "asaas_subaccount_webhooks_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."asaas_webhook_events_crmecoup"
    ADD CONSTRAINT "asaas_webhook_events_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."assignment_log_crmecoup"
    ADD CONSTRAINT "assignment_log_crmecoup_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."assignment_log_crmecoup"
    ADD CONSTRAINT "assignment_log_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."automation_contact_runs_crmecoup"
    ADD CONSTRAINT "automation_contact_runs_crmecoup_automation_id_fkey" FOREIGN KEY ("automation_id") REFERENCES "public"."automations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."automation_contact_runs_crmecoup"
    ADD CONSTRAINT "automation_contact_runs_crmecoup_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."automation_contact_runs_crmecoup"
    ADD CONSTRAINT "automation_contact_runs_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."automation_edges_crmecoup"
    ADD CONSTRAINT "automation_edges_crmecoup_automation_id_fkey" FOREIGN KEY ("automation_id") REFERENCES "public"."automations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."automation_edges_crmecoup"
    ADD CONSTRAINT "automation_edges_crmecoup_source_node_id_fkey" FOREIGN KEY ("source_node_id") REFERENCES "public"."automation_nodes_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."automation_edges_crmecoup"
    ADD CONSTRAINT "automation_edges_crmecoup_target_node_id_fkey" FOREIGN KEY ("target_node_id") REFERENCES "public"."automation_nodes_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."automation_executions_crmecoup"
    ADD CONSTRAINT "automation_executions_crmecoup_automation_id_fkey" FOREIGN KEY ("automation_id") REFERENCES "public"."automations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."automation_executions_crmecoup"
    ADD CONSTRAINT "automation_executions_crmecoup_awaiting_answer_node_id_fkey" FOREIGN KEY ("awaiting_answer_node_id") REFERENCES "public"."automation_nodes_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."automation_executions_crmecoup"
    ADD CONSTRAINT "automation_executions_crmecoup_awaiting_contact_id_fkey" FOREIGN KEY ("awaiting_contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."automation_executions_crmecoup"
    ADD CONSTRAINT "automation_executions_crmecoup_current_node_id_fkey" FOREIGN KEY ("current_node_id") REFERENCES "public"."automation_nodes_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."automation_executions_crmecoup"
    ADD CONSTRAINT "automation_executions_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."automation_node_executions_crmecoup"
    ADD CONSTRAINT "automation_node_executions_crmecoup_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "public"."automation_executions_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."automation_node_executions_crmecoup"
    ADD CONSTRAINT "automation_node_executions_crmecoup_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "public"."automation_nodes_crmecoup"("id") ON DELETE CASCADE;



COMMENT ON CONSTRAINT "automation_node_executions_crmecoup_node_id_fkey" ON "public"."automation_node_executions_crmecoup" IS 'Foreign key para automation_nodes com CASCADE - quando um node é deletado, suas execuções também são removidas';



ALTER TABLE ONLY "public"."automation_nodes_crmecoup"
    ADD CONSTRAINT "automation_nodes_crmecoup_automation_id_fkey" FOREIGN KEY ("automation_id") REFERENCES "public"."automations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."automation_templates_crmecoup"
    ADD CONSTRAINT "automation_templates_crmecoup_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."automation_versions_crmecoup"
    ADD CONSTRAINT "automation_versions_crmecoup_automation_id_fkey" FOREIGN KEY ("automation_id") REFERENCES "public"."automations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."automations_crmecoup"
    ADD CONSTRAINT "automations_crmecoup_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."automations_crmecoup"
    ADD CONSTRAINT "automations_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."boost_leads_crmecoup"
    ADD CONSTRAINT "boost_leads_crmecoup_boost_id_fkey" FOREIGN KEY ("boost_id") REFERENCES "public"."boosts_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."boosts_crmecoup"
    ADD CONSTRAINT "boosts_crmecoup_automation_id_fkey" FOREIGN KEY ("automation_id") REFERENCES "public"."automations_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."campaign_filters_crmecoup"
    ADD CONSTRAINT "campaign_filters_crmecoup_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."campaign_stats_crmecoup"
    ADD CONSTRAINT "campaign_stats_crmecoup_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."campaigns_crmecoup"
    ADD CONSTRAINT "campaigns_crmecoup_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "public"."channels_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."campaigns_crmecoup"
    ADD CONSTRAINT "campaigns_crmecoup_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."campaigns_crmecoup"
    ADD CONSTRAINT "campaigns_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."campaigns_crmecoup"
    ADD CONSTRAINT "campaigns_crmecoup_started_by_automation_id_fkey" FOREIGN KEY ("started_by_automation_id") REFERENCES "public"."automations_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."channels_crmecoup"
    ADD CONSTRAINT "channels_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_payments_crmecoup"
    ADD CONSTRAINT "client_payments_crmecoup_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."client_payments_crmecoup"
    ADD CONSTRAINT "client_payments_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."client_payments_crmecoup"
    ADD CONSTRAINT "client_payments_crmecoup_reseller_org_id_fkey" FOREIGN KEY ("reseller_org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."contact_tags_crmecoup"
    ADD CONSTRAINT "contact_tags_crmecoup_added_by_fkey" FOREIGN KEY ("added_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."contact_tags_crmecoup"
    ADD CONSTRAINT "contact_tags_crmecoup_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."contact_tags_crmecoup"
    ADD CONSTRAINT "contact_tags_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."contact_tags_crmecoup"
    ADD CONSTRAINT "contact_tags_crmecoup_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "public"."tags_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."contacts_crmecoup"
    ADD CONSTRAINT "contacts_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."conversation_reads_crmecoup"
    ADD CONSTRAINT "conversation_reads_crmecoup_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."conversation_sla_config_crmecoup"
    ADD CONSTRAINT "conversation_sla_config_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."conversation_tags_crmecoup"
    ADD CONSTRAINT "conversation_tags_crmecoup_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."conversation_tags_crmecoup"
    ADD CONSTRAINT "conversation_tags_crmecoup_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "public"."tags_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."conversation_views_crmecoup"
    ADD CONSTRAINT "conversation_views_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."conversations_crmecoup"
    ADD CONSTRAINT "conversations_crmecoup_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "public"."channels_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."conversations_crmecoup"
    ADD CONSTRAINT "conversations_crmecoup_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."conversations_crmecoup"
    ADD CONSTRAINT "conversations_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."crm_activities_crmecoup"
    ADD CONSTRAINT "crm_activities_crmecoup_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."crm_activities_crmecoup"
    ADD CONSTRAINT "crm_activities_crmecoup_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."crm_activities_crmecoup"
    ADD CONSTRAINT "crm_activities_crmecoup_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."crm_activities_crmecoup"
    ADD CONSTRAINT "crm_activities_crmecoup_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "public"."deals_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."crm_activities_crmecoup"
    ADD CONSTRAINT "crm_activities_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."crm_rules_crmecoup"
    ADD CONSTRAINT "crm_rules_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."crm_rules_crmecoup"
    ADD CONSTRAINT "crm_rules_crmecoup_then_stage_id_fkey" FOREIGN KEY ("then_stage_id") REFERENCES "public"."stages_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."csat_responses_crmecoup"
    ADD CONSTRAINT "csat_responses_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."custom_ai_tools_crmecoup"
    ADD CONSTRAINT "custom_ai_tools_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."custom_fields_crmecoup"
    ADD CONSTRAINT "custom_fields_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."custom_tool_executions_crmecoup"
    ADD CONSTRAINT "custom_tool_executions_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."custom_tool_executions_crmecoup"
    ADD CONSTRAINT "custom_tool_executions_crmecoup_tool_id_fkey" FOREIGN KEY ("tool_id") REFERENCES "public"."custom_ai_tools_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deal_attachments_crmecoup"
    ADD CONSTRAINT "deal_attachments_crmecoup_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "public"."deals_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deal_attachments_crmecoup"
    ADD CONSTRAINT "deal_attachments_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deal_products_crmecoup"
    ADD CONSTRAINT "deal_products_crmecoup_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "public"."deals_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deal_products_crmecoup"
    ADD CONSTRAINT "deal_products_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deal_products_crmecoup"
    ADD CONSTRAINT "deal_products_crmecoup_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."deal_tags_crmecoup"
    ADD CONSTRAINT "deal_tags_crmecoup_added_by_fkey" FOREIGN KEY ("added_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."deal_tags_crmecoup"
    ADD CONSTRAINT "deal_tags_crmecoup_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "public"."deals_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deal_tags_crmecoup"
    ADD CONSTRAINT "deal_tags_crmecoup_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "public"."tags_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deal_tags_crmecoup"
    ADD CONSTRAINT "deal_tags_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deals_crmecoup"
    ADD CONSTRAINT "deals_crmecoup_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deals_crmecoup"
    ADD CONSTRAINT "deals_crmecoup_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."deals_crmecoup"
    ADD CONSTRAINT "deals_crmecoup_loss_reason_id_fkey" FOREIGN KEY ("loss_reason_id") REFERENCES "public"."loss_reasons_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."deals_crmecoup"
    ADD CONSTRAINT "deals_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deals_crmecoup"
    ADD CONSTRAINT "deals_crmecoup_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "public"."pipelines_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deals_crmecoup"
    ADD CONSTRAINT "deals_crmecoup_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "public"."stages_crmecoup"("id");



COMMENT ON CONSTRAINT "deals_crmecoup_stage_id_fkey" ON "public"."deals_crmecoup" IS 'ONDA0 CRM-01: NO ACTION bloqueia delete de stage com deals (frontend move deals antes, ver useStages.deleteStage). Pipeline delete segue cascateando deals via pipeline_id.';



ALTER TABLE ONLY "public"."departments_crmecoup"
    ADD CONSTRAINT "departments_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."export_jobs_crmecoup"
    ADD CONSTRAINT "export_jobs_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."interactions_crmecoup"
    ADD CONSTRAINT "fk_contact" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."tasks_crmecoup"
    ADD CONSTRAINT "fk_contact" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."scheduled_messages_crmecoup"
    ADD CONSTRAINT "fk_contact" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."interactions_crmecoup"
    ADD CONSTRAINT "fk_deal" FOREIGN KEY ("deal_id") REFERENCES "public"."deals_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."tasks_crmecoup"
    ADD CONSTRAINT "fk_deal" FOREIGN KEY ("deal_id") REFERENCES "public"."deals_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."interactions_crmecoup"
    ADD CONSTRAINT "fk_org" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."message_templates_crmecoup"
    ADD CONSTRAINT "fk_org" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."tasks_crmecoup"
    ADD CONSTRAINT "fk_org" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."scheduled_messages_crmecoup"
    ADD CONSTRAINT "fk_org" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ai_tool_executions_crmecoup"
    ADD CONSTRAINT "fk_org_id" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."gupshup_templates_crmecoup"
    ADD CONSTRAINT "gupshup_templates_crmecoup_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "public"."channels_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."gupshup_templates_crmecoup"
    ADD CONSTRAINT "gupshup_templates_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."gupshup_webhook_events_crmecoup"
    ADD CONSTRAINT "gupshup_webhook_events_crmecoup_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "public"."channels_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."gupshup_webhook_events_crmecoup"
    ADD CONSTRAINT "gupshup_webhook_events_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."handover_logs_crmecoup"
    ADD CONSTRAINT "handover_logs_crmecoup_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."handover_logs_crmecoup"
    ADD CONSTRAINT "handover_logs_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."interactions_crmecoup"
    ADD CONSTRAINT "interactions_crmecoup_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."interactions_crmecoup"
    ADD CONSTRAINT "interactions_crmecoup_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "public"."deals_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."interactions_crmecoup"
    ADD CONSTRAINT "interactions_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."knowledge_base_crmecoup"
    ADD CONSTRAINT "knowledge_base_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."lists_crmecoup"
    ADD CONSTRAINT "lists_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."loss_reasons_crmecoup"
    ADD CONSTRAINT "loss_reasons_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."macros_crmecoup"
    ADD CONSTRAINT "macros_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."memberships_crmecoup"
    ADD CONSTRAINT "memberships_crmecoup_custom_role_id_fkey" FOREIGN KEY ("custom_role_id") REFERENCES "public"."user_roles_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."memberships_crmecoup"
    ADD CONSTRAINT "memberships_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."message_templates_crmecoup"
    ADD CONSTRAINT "message_templates_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."messages_crmecoup"
    ADD CONSTRAINT "messages_crmecoup_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."messages_crmecoup"
    ADD CONSTRAINT "messages_crmecoup_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."messages_crmecoup"
    ADD CONSTRAINT "messages_crmecoup_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."messages_crmecoup"
    ADD CONSTRAINT "messages_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."messages_crmecoup"
    ADD CONSTRAINT "messages_crmecoup_reply_to_id_fkey" FOREIGN KEY ("reply_to_id") REFERENCES "public"."messages_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."metricas_criativos_meta"
    ADD CONSTRAINT "metricas_criativos_meta_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."metricas_google_ads"
    ADD CONSTRAINT "metricas_google_ads_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id");



ALTER TABLE ONLY "public"."metricas_meta_ads"
    ADD CONSTRAINT "metricas_meta_ads_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id");



ALTER TABLE ONLY "public"."org_webhooks_crmecoup"
    ADD CONSTRAINT "org_webhooks_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."organizations_crmecoup"
    ADD CONSTRAINT "organizations_crmecoup_parent_org_id_fkey" FOREIGN KEY ("parent_org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."organizations_crmecoup"
    ADD CONSTRAINT "organizations_crmecoup_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "public"."plans_ecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."pipeline_rules_crmecoup"
    ADD CONSTRAINT "pipeline_rules_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."pipeline_rules_crmecoup"
    ADD CONSTRAINT "pipeline_rules_crmecoup_target_pipeline_id_fkey" FOREIGN KEY ("target_pipeline_id") REFERENCES "public"."pipelines_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."pipeline_rules_crmecoup"
    ADD CONSTRAINT "pipeline_rules_crmecoup_target_stage_id_fkey" FOREIGN KEY ("target_stage_id") REFERENCES "public"."stages_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."pipelines_crmecoup"
    ADD CONSTRAINT "pipelines_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."products_crmecoup"
    ADD CONSTRAINT "products_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profiles_crmecoup"
    ADD CONSTRAINT "profiles_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profiles_crmecoup"
    ADD CONSTRAINT "profiles_crmecoup_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profiles_ecoup"
    ADD CONSTRAINT "profiles_ecoup_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."proposal_items_ecoup"
    ADD CONSTRAINT "proposal_items_ecoup_proposal_id_fkey" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals_ecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."proposal_items_ecoup"
    ADD CONSTRAINT "proposal_items_ecoup_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "public"."services_ecoup"("id");



ALTER TABLE ONLY "public"."quota_warnings_crmecoup"
    ADD CONSTRAINT "quota_warnings_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."reseller_impersonation_log_crmecoup"
    ADD CONSTRAINT "reseller_impersonation_log_crmecoup_actor_org_id_fkey" FOREIGN KEY ("actor_org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."reseller_impersonation_log_crmecoup"
    ADD CONSTRAINT "reseller_impersonation_log_crmecoup_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."reseller_impersonation_log_crmecoup"
    ADD CONSTRAINT "reseller_impersonation_log_crmecoup_impersonated_org_id_fkey" FOREIGN KEY ("impersonated_org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."reseller_master_payments_crmecoup"
    ADD CONSTRAINT "reseller_master_payments_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."reseller_signup_intents_crmecoup"
    ADD CONSTRAINT "reseller_signup_intents_crmecoup_provisioned_org_id_fkey" FOREIGN KEY ("provisioned_org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."role_permissions_crmecoup"
    ADD CONSTRAINT "role_permissions_crmecoup_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "public"."permissions_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."role_permissions_crmecoup"
    ADD CONSTRAINT "role_permissions_crmecoup_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "public"."user_roles_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."scheduled_messages_crmecoup"
    ADD CONSTRAINT "scheduled_messages_crmecoup_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."scheduled_messages_crmecoup"
    ADD CONSTRAINT "scheduled_messages_crmecoup_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."scheduled_messages_crmecoup"
    ADD CONSTRAINT "scheduled_messages_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."scheduled_messages_crmecoup"
    ADD CONSTRAINT "scheduled_messages_crmecoup_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "public"."message_templates_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."sla_policies_crmecoup"
    ADD CONSTRAINT "sla_policies_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."sla_policies_crmecoup"
    ADD CONSTRAINT "sla_policies_crmecoup_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "public"."stages_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."stages_crmecoup"
    ADD CONSTRAINT "stages_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."stages_crmecoup"
    ADD CONSTRAINT "stages_crmecoup_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "public"."pipelines_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."super_admins_crmecoup"
    ADD CONSTRAINT "super_admins_crmecoup_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."super_admins_crmecoup"
    ADD CONSTRAINT "super_admins_crmecoup_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."suppression_list_crmecoup"
    ADD CONSTRAINT "suppression_list_crmecoup_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."suppression_list_crmecoup"
    ADD CONSTRAINT "suppression_list_crmecoup_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."suppression_list_crmecoup"
    ADD CONSTRAINT "suppression_list_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."sync_control_meta"
    ADD CONSTRAINT "sync_control_meta_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."sync_history_meta"
    ADD CONSTRAINT "sync_history_meta_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."tags_crmecoup"
    ADD CONSTRAINT "tags_crmecoup_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id");



ALTER TABLE ONLY "public"."tags_crmecoup"
    ADD CONSTRAINT "tags_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."tasks_crmecoup"
    ADD CONSTRAINT "tasks_crmecoup_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."tasks_crmecoup"
    ADD CONSTRAINT "tasks_crmecoup_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "public"."deals_crmecoup"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."tasks_crmecoup"
    ADD CONSTRAINT "tasks_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."usage_counters_crmecoup"
    ADD CONSTRAINT "usage_counters_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_context_crmecoup"
    ADD CONSTRAINT "user_context_crmecoup_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_permissions_crmecoup"
    ADD CONSTRAINT "user_permissions_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_permissions_crmecoup"
    ADD CONSTRAINT "user_permissions_crmecoup_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "public"."permissions_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_roles_crmecoup"
    ADD CONSTRAINT "user_roles_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_roles_ecoup"
    ADD CONSTRAINT "user_roles_ecoup_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."whatsapp_cloud_templates_crmecoup"
    ADD CONSTRAINT "whatsapp_cloud_templates_crmecoup_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "public"."channels_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."whatsapp_cloud_templates_crmecoup"
    ADD CONSTRAINT "whatsapp_cloud_templates_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."whatsapp_cloud_webhook_events_crmecoup"
    ADD CONSTRAINT "whatsapp_cloud_webhook_events_crmecoup_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "public"."channels_crmecoup"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."working_hours_crmecoup"
    ADD CONSTRAINT "working_hours_crmecoup_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations_crmecoup"("id") ON DELETE CASCADE;



CREATE POLICY "Admins can create automations" ON "public"."automations_crmecoup" FOR INSERT WITH CHECK (("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "Admins can delete automations" ON "public"."automations_crmecoup" FOR DELETE USING (("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "Admins can delete channels" ON "public"."channels_crmecoup" FOR DELETE USING (("public"."current_org_matches"("org_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "Admins can delete profiles" ON "public"."profiles_crmecoup" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."memberships_crmecoup"
  WHERE (("memberships_crmecoup"."user_id" = "auth"."uid"()) AND ("memberships_crmecoup"."role" = ANY (ARRAY['owner'::"text", 'admin'::"text"])) AND ("memberships_crmecoup"."org_id" = "profiles_crmecoup"."org_id")))));



CREATE POLICY "Admins can delete profiles" ON "public"."profiles_ecoup" FOR DELETE USING ("public"."has_role_ecoup"("auth"."uid"(), 'admin'::"public"."app_role_ecoup"));



CREATE POLICY "Admins can insert profiles" ON "public"."profiles_crmecoup" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."memberships_crmecoup"
  WHERE (("memberships_crmecoup"."user_id" = "auth"."uid"()) AND ("memberships_crmecoup"."role" = ANY (ARRAY['owner'::"text", 'admin'::"text"])) AND ("memberships_crmecoup"."org_id" = "profiles_crmecoup"."org_id")))));



CREATE POLICY "Admins can insert profiles" ON "public"."profiles_ecoup" FOR INSERT WITH CHECK (("public"."has_role_ecoup"("auth"."uid"(), 'admin'::"public"."app_role_ecoup") OR ("auth"."uid"() = "user_id")));



CREATE POLICY "Admins can manage all roles" ON "public"."user_roles_ecoup" USING ("public"."has_role_ecoup"("auth"."uid"(), 'admin'::"public"."app_role_ecoup"));



CREATE POLICY "Admins can manage tools" ON "public"."ai_tools_crmecoup" USING (("org_id" IN ( SELECT "m"."org_id"
   FROM ("public"."memberships_crmecoup" "m"
     JOIN "public"."user_roles_crmecoup" "r" ON ((("m"."role" = "r"."name") OR ("m"."custom_role_id" = "r"."id"))))
  WHERE (("m"."user_id" = "auth"."uid"()) AND ("r"."name" = ANY (ARRAY['Owner'::"text", 'Administrator'::"text"]))))));



CREATE POLICY "Admins can update automations" ON "public"."automations_crmecoup" FOR UPDATE USING (("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "Admins can update channels" ON "public"."channels_crmecoup" FOR UPDATE USING (("public"."current_org_matches"("org_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "Admins can view all profiles" ON "public"."profiles_ecoup" FOR SELECT USING ("public"."has_role_ecoup"("auth"."uid"(), 'admin'::"public"."app_role_ecoup"));



CREATE POLICY "Admins cannot modify global tools" ON "public"."ai_tools_crmecoup" AS RESTRICTIVE USING ((("org_id" IS NOT NULL) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK ((("org_id" IS NOT NULL) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "Admins manage own org overrides" ON "public"."ai_tool_org_overrides_crmecoup" USING (("org_id" IN ( SELECT "m"."org_id"
   FROM "public"."memberships_crmecoup" "m"
  WHERE (("m"."user_id" = "auth"."uid"()) AND ("m"."role" = ANY (ARRAY['Owner'::"text", 'Administrator'::"text"])))))) WITH CHECK (("org_id" IN ( SELECT "m"."org_id"
   FROM "public"."memberships_crmecoup" "m"
  WHERE (("m"."user_id" = "auth"."uid"()) AND ("m"."role" = ANY (ARRAY['Owner'::"text", 'Administrator'::"text"]))))));



CREATE POLICY "Admins podem gerenciar regras de desconto" ON "public"."discount_rules_ecoup" USING ("public"."has_role_ecoup"("auth"."uid"(), 'admin'::"public"."app_role_ecoup"));



CREATE POLICY "Admins podem gerenciar serviços" ON "public"."services_ecoup" USING ("public"."has_role_ecoup"("auth"."uid"(), 'admin'::"public"."app_role_ecoup"));



CREATE POLICY "Admins podem gerenciar todos os itens" ON "public"."proposal_items_ecoup" USING ("public"."has_role_ecoup"("auth"."uid"(), 'admin'::"public"."app_role_ecoup"));



CREATE POLICY "Admins podem visualizar todas as propostas" ON "public"."proposals_ecoup" USING ("public"."has_role_ecoup"("auth"."uid"(), 'admin'::"public"."app_role_ecoup"));



CREATE POLICY "Allow public access to clientes" ON "public"."clientes" USING (true);



CREATE POLICY "Allow public access to metricas_criativos_meta" ON "public"."metricas_criativos_meta" USING (true);



CREATE POLICY "Allow public access to metricas_google_ads" ON "public"."metricas_google_ads" USING (true);



CREATE POLICY "Allow public access to metricas_meta_ads" ON "public"."metricas_meta_ads" USING (true);



CREATE POLICY "Allow public access to pedidos_donvicente" ON "public"."pedidos_donvicente" USING (true);



CREATE POLICY "Allow public access to scraping_instagram_post" ON "public"."scraping_instagram_post" USING (true);



CREATE POLICY "Allow public access to sync_control_meta" ON "public"."sync_control_meta" USING (true);



CREATE POLICY "Allow public access to sync_history_meta" ON "public"."sync_history_meta" USING (true);



CREATE POLICY "Anyone can view system roles" ON "public"."user_roles_crmecoup" FOR SELECT USING (("is_system" = true));



CREATE POLICY "Everyone can view public templates" ON "public"."automation_templates_crmecoup" FOR SELECT USING ((("is_public" = true) OR ("created_by" = "auth"."uid"())));



CREATE POLICY "Members can view automations" ON "public"."automations_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "Members can view channels" ON "public"."channels_crmecoup" FOR SELECT USING (("public"."current_org_matches"("org_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id")));



CREATE POLICY "Members view own org overrides" ON "public"."ai_tool_org_overrides_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "m"."org_id"
   FROM "public"."memberships_crmecoup" "m"
  WHERE ("m"."user_id" = "auth"."uid"()))));



CREATE POLICY "No direct writes to audit log" ON "public"."ai_tools_change_log_crmecoup" USING (false) WITH CHECK (false);



CREATE POLICY "Only admins can delete permissions" ON "public"."user_permissions_crmecoup" FOR DELETE USING (("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "Only admins can grant permissions" ON "public"."user_permissions_crmecoup" FOR INSERT WITH CHECK (("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "Only admins can update permissions" ON "public"."user_permissions_crmecoup" FOR UPDATE USING (("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "Only service role can access api_credentials_meta" ON "public"."api_credentials_meta" USING ((("auth"."jwt"() ->> 'role'::"text") = 'service_role'::"text"));



CREATE POLICY "Org admins manage own custom roles" ON "public"."user_roles_crmecoup" USING ((("is_system" = false) AND ("org_id" IS NOT NULL) AND "public"."user_has_permission_crmecoup"("auth"."uid"(), "org_id", 'settings.users'::"text"))) WITH CHECK ((("is_system" = false) AND ("org_id" IS NOT NULL) AND "public"."user_has_permission_crmecoup"("auth"."uid"(), "org_id", 'settings.users'::"text")));



CREATE POLICY "Org admins manage own role permissions" ON "public"."role_permissions_crmecoup" USING ("public"."role_permission_manageable_crmecoup"("role_id", "auth"."uid"())) WITH CHECK ("public"."role_permission_manageable_crmecoup"("role_id", "auth"."uid"()));



CREATE POLICY "Org members view own custom roles" ON "public"."user_roles_crmecoup" FOR SELECT USING ((("is_system" = false) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id")));



CREATE POLICY "Service role can manage all executions" ON "public"."automation_executions_crmecoup" USING ((("auth"."jwt"() ->> 'role'::"text") = 'service_role'::"text"));



CREATE POLICY "Service role can manage all node executions" ON "public"."automation_node_executions_crmecoup" USING ((("auth"."jwt"() ->> 'role'::"text") = 'service_role'::"text"));



CREATE POLICY "Super admin full access overrides" ON "public"."ai_tool_org_overrides_crmecoup" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "Super admin manage role permissions" ON "public"."role_permissions_crmecoup" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "Super admin manage user roles" ON "public"."user_roles_crmecoup" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "Super admin reads audit log" ON "public"."ai_tools_change_log_crmecoup" FOR SELECT USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "Super admins can delete" ON "public"."super_admins_crmecoup" FOR DELETE USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "Super admins can insert" ON "public"."super_admins_crmecoup" FOR INSERT WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "Super admins can insert audit log" ON "public"."admin_audit_log_crmecoup" FOR INSERT WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "Super admins can manage organizations" ON "public"."organizations_crmecoup" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "Super admins can update all" ON "public"."super_admins_crmecoup" FOR UPDATE USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "Super admins can view all" ON "public"."super_admins_crmecoup" FOR SELECT USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "Super admins can view audit log" ON "public"."admin_audit_log_crmecoup" FOR SELECT USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "System can insert AI execution logs" ON "public"."ai_execution_logs_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "System can insert custom tool executions" ON "public"."custom_tool_executions_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Todos podem visualizar regras de desconto ativas" ON "public"."discount_rules_ecoup" FOR SELECT USING (("is_active" = true));



CREATE POLICY "Todos podem visualizar serviços ativos" ON "public"."services_ecoup" FOR SELECT USING (("is_active" = true));



CREATE POLICY "Users can access campaign filters" ON "public"."campaign_filters_crmecoup" USING (("campaign_id" IN ( SELECT "campaigns_crmecoup"."id"
   FROM "public"."campaigns_crmecoup"
  WHERE (("campaigns_crmecoup"."created_by" = "auth"."uid"()) OR "public"."user_has_org_access_crmecoup"("auth"."uid"(), "campaigns_crmecoup"."org_id")))));



CREATE POLICY "Users can access campaign stats" ON "public"."campaign_stats_crmecoup" USING (("campaign_id" IN ( SELECT "campaigns_crmecoup"."id"
   FROM "public"."campaigns_crmecoup"
  WHERE (("campaigns_crmecoup"."created_by" = "auth"."uid"()) OR "public"."user_has_org_access_crmecoup"("auth"."uid"(), "campaigns_crmecoup"."org_id")))));



CREATE POLICY "Users can access org campaign filters" ON "public"."campaign_filters_crmecoup" USING (("campaign_id" IN ( SELECT "campaigns_crmecoup"."id"
   FROM "public"."campaigns_crmecoup"
  WHERE "public"."user_has_org_access_crmecoup"("auth"."uid"(), "campaigns_crmecoup"."org_id"))));



CREATE POLICY "Users can access org campaign stats" ON "public"."campaign_stats_crmecoup" USING (("campaign_id" IN ( SELECT "campaigns_crmecoup"."id"
   FROM "public"."campaigns_crmecoup"
  WHERE "public"."user_has_org_access_crmecoup"("auth"."uid"(), "campaigns_crmecoup"."org_id"))));



CREATE POLICY "Users can create edges in automations from their org" ON "public"."automation_edges_crmecoup" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."automations_crmecoup" "a"
  WHERE (("a"."id" = "automation_edges_crmecoup"."automation_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "a"."org_id")))));



CREATE POLICY "Users can create interactions in their org" ON "public"."interactions_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can create nodes in automations from their org" ON "public"."automation_nodes_crmecoup" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."automations_crmecoup" "a"
  WHERE (("a"."id" = "automation_nodes_crmecoup"."automation_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "a"."org_id")))));



CREATE POLICY "Users can create scheduled messages in their org" ON "public"."scheduled_messages_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can create tasks in their org" ON "public"."tasks_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can create templates in their org" ON "public"."message_templates_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can create their own templates" ON "public"."automation_templates_crmecoup" FOR INSERT WITH CHECK (("created_by" = "auth"."uid"()));



CREATE POLICY "Users can delete edges in automations from their org" ON "public"."automation_edges_crmecoup" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."automations_crmecoup" "a"
  WHERE (("a"."id" = "automation_edges_crmecoup"."automation_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "a"."org_id")))));



CREATE POLICY "Users can delete knowledge base in their orgs" ON "public"."knowledge_base_crmecoup" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."memberships_crmecoup"
  WHERE (("memberships_crmecoup"."org_id" = "knowledge_base_crmecoup"."org_id") AND ("memberships_crmecoup"."user_id" = "auth"."uid"()) AND ("memberships_crmecoup"."role" = ANY (ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]))))));



CREATE POLICY "Users can delete nodes in automations from their org" ON "public"."automation_nodes_crmecoup" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."automations_crmecoup" "a"
  WHERE (("a"."id" = "automation_nodes_crmecoup"."automation_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "a"."org_id")))));



CREATE POLICY "Users can delete their own templates" ON "public"."automation_templates_crmecoup" FOR DELETE USING (("created_by" = "auth"."uid"()));



CREATE POLICY "Users can insert knowledge base in their orgs" ON "public"."knowledge_base_crmecoup" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."memberships_crmecoup"
  WHERE (("memberships_crmecoup"."org_id" = "knowledge_base_crmecoup"."org_id") AND ("memberships_crmecoup"."user_id" = "auth"."uid"()) AND ("memberships_crmecoup"."role" = ANY (ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]))))));



COMMENT ON POLICY "Users can insert knowledge base in their orgs" ON "public"."knowledge_base_crmecoup" IS 'Owners, admins e agents podem adicionar documentos à base de conhecimento';



CREATE POLICY "Users can insert tool executions in their org" ON "public"."ai_tool_executions_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can read own context" ON "public"."user_context_crmecoup" FOR SELECT USING (("user_id" = "auth"."uid"()));



CREATE POLICY "Users can update edges in automations from their org" ON "public"."automation_edges_crmecoup" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."automations_crmecoup" "a"
  WHERE (("a"."id" = "automation_edges_crmecoup"."automation_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "a"."org_id")))));



CREATE POLICY "Users can update knowledge base in their orgs" ON "public"."knowledge_base_crmecoup" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."memberships_crmecoup"
  WHERE (("memberships_crmecoup"."org_id" = "knowledge_base_crmecoup"."org_id") AND ("memberships_crmecoup"."user_id" = "auth"."uid"()) AND ("memberships_crmecoup"."role" = ANY (ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]))))));



CREATE POLICY "Users can update nodes in automations from their org" ON "public"."automation_nodes_crmecoup" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."automations_crmecoup" "a"
  WHERE (("a"."id" = "automation_nodes_crmecoup"."automation_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "a"."org_id")))));



CREATE POLICY "Users can update their own profile" ON "public"."profiles_crmecoup" FOR UPDATE USING (("user_id" = "auth"."uid"())) WITH CHECK (("user_id" = "auth"."uid"()));



CREATE POLICY "Users can update their own profile" ON "public"."profiles_ecoup" FOR UPDATE USING (("auth"."uid"() = "user_id"));



CREATE POLICY "Users can update their own templates" ON "public"."automation_templates_crmecoup" FOR UPDATE USING (("created_by" = "auth"."uid"()));



CREATE POLICY "Users can view edges from automations in their org" ON "public"."automation_edges_crmecoup" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."automations_crmecoup" "a"
  WHERE (("a"."id" = "automation_edges_crmecoup"."automation_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "a"."org_id")))));



CREATE POLICY "Users can view executions from their org" ON "public"."automation_executions_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "Users can view interactions from their org" ON "public"."interactions_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can view knowledge base from their orgs" ON "public"."knowledge_base_crmecoup" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."memberships_crmecoup"
  WHERE (("memberships_crmecoup"."org_id" = "knowledge_base_crmecoup"."org_id") AND ("memberships_crmecoup"."user_id" = "auth"."uid"())))));



COMMENT ON POLICY "Users can view knowledge base from their orgs" ON "public"."knowledge_base_crmecoup" IS 'Membros podem visualizar a base de conhecimento da sua organização';



CREATE POLICY "Users can view node executions from their org" ON "public"."automation_node_executions_crmecoup" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."automation_executions_crmecoup" "e"
  WHERE (("e"."id" = "automation_node_executions_crmecoup"."execution_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "e"."org_id")))));



CREATE POLICY "Users can view nodes from automations in their org" ON "public"."automation_nodes_crmecoup" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."automations_crmecoup" "a"
  WHERE (("a"."id" = "automation_nodes_crmecoup"."automation_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "a"."org_id")))));



CREATE POLICY "Users can view org or global tools" ON "public"."ai_tools_crmecoup" FOR SELECT USING ((("org_id" IS NULL) OR ("org_id" IN ( SELECT "m"."org_id"
   FROM "public"."memberships_crmecoup" "m"
  WHERE ("m"."user_id" = "auth"."uid"())))));



CREATE POLICY "Users can view org permissions" ON "public"."user_permissions_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "Users can view profiles from same organization" ON "public"."profiles_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can view scheduled messages from their org" ON "public"."scheduled_messages_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can view tasks from their org" ON "public"."tasks_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can view templates from their org" ON "public"."message_templates_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can view their org AI conversation history" ON "public"."ai_conversation_history_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can view their org AI execution logs" ON "public"."ai_execution_logs_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can view their org agent inheritance" ON "public"."ai_agent_inheritance_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can view their org agents" ON "public"."ai_agent_nodes_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can view their org agents" ON "public"."ai_agents_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can view their org custom tool executions" ON "public"."custom_tool_executions_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can view their org custom tools" ON "public"."custom_ai_tools_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can view their org function calls" ON "public"."ai_function_calls_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Users can view their own profile" ON "public"."profiles_ecoup" FOR SELECT USING (("auth"."uid"() = "user_id"));



CREATE POLICY "Users can view their own roles" ON "public"."user_roles_ecoup" FOR SELECT USING (("auth"."uid"() = "user_id"));



CREATE POLICY "Users can view their own super admin status" ON "public"."super_admins_crmecoup" FOR SELECT USING (("user_id" = "auth"."uid"()));



CREATE POLICY "Users can view tool executions from their org" ON "public"."ai_tool_executions_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "Usuários podem atualizar itens de suas propostas" ON "public"."proposal_items_ecoup" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."proposals_ecoup"
  WHERE (("proposals_ecoup"."id" = "proposal_items_ecoup"."proposal_id") AND ("proposals_ecoup"."user_id" = "auth"."uid"())))));



CREATE POLICY "Usuários podem atualizar suas próprias propostas" ON "public"."proposals_ecoup" FOR UPDATE USING (("auth"."uid"() = "user_id"));



CREATE POLICY "Usuários podem criar suas próprias propostas" ON "public"."proposals_ecoup" FOR INSERT WITH CHECK (("auth"."uid"() = "user_id"));



CREATE POLICY "Usuários podem deletar itens de suas propostas" ON "public"."proposal_items_ecoup" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."proposals_ecoup"
  WHERE (("proposals_ecoup"."id" = "proposal_items_ecoup"."proposal_id") AND ("proposals_ecoup"."user_id" = "auth"."uid"())))));



CREATE POLICY "Usuários podem deletar suas próprias propostas" ON "public"."proposals_ecoup" FOR DELETE USING (("auth"."uid"() = "user_id"));



CREATE POLICY "Usuários podem inserir itens em suas propostas" ON "public"."proposal_items_ecoup" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."proposals_ecoup"
  WHERE (("proposals_ecoup"."id" = "proposal_items_ecoup"."proposal_id") AND ("proposals_ecoup"."user_id" = "auth"."uid"())))));



CREATE POLICY "Usuários podem visualizar itens de suas propostas" ON "public"."proposal_items_ecoup" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."proposals_ecoup"
  WHERE (("proposals_ecoup"."id" = "proposal_items_ecoup"."proposal_id") AND ("proposals_ecoup"."user_id" = "auth"."uid"())))));



CREATE POLICY "Usuários podem visualizar suas próprias propostas" ON "public"."proposals_ecoup" FOR SELECT USING (("auth"."uid"() = "user_id"));



CREATE POLICY "aal_no_delete" ON "public"."admin_audit_log_crmecoup" AS RESTRICTIVE FOR DELETE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "aal_no_update" ON "public"."admin_audit_log_crmecoup" AS RESTRICTIVE FOR UPDATE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "aal_super_admin_all" ON "public"."admin_audit_log_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "acr_org_isolation" ON "public"."automation_contact_runs_crmecoup" USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



ALTER TABLE "public"."activities_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "activities_delete_role_check" ON "public"."activities_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "activities_insert" ON "public"."activities_crmecoup" FOR INSERT TO "authenticated" WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



COMMENT ON POLICY "activities_insert" ON "public"."activities_crmecoup" IS 'Fase 38: INSERT exige role owner/admin/agent (alinhado com UPDATE/DELETE). Antes deixava qualquer membro (viewer/member) criar activities.';



CREATE POLICY "activities_reseller_sees_children" ON "public"."activities_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



COMMENT ON POLICY "activities_reseller_sees_children" ON "public"."activities_crmecoup" IS 'Fase 38: reseller pai enxerga activities de child orgs (necessario pra UPDATE/DELETE policies funcionarem)';



CREATE POLICY "activities_select" ON "public"."activities_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "activities_update_role_check" ON "public"."activities_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



COMMENT ON POLICY "activities_update_role_check" ON "public"."activities_crmecoup" IS 'Fase 34-X: viewer nao pode UPDATE. owner/admin/agent + super_admin + reseller_pai.';



ALTER TABLE "public"."activity_types_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "activity_types_delete_super_admin" ON "public"."activity_types_crmecoup" FOR DELETE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "activity_types_delete_tenant" ON "public"."activity_types_crmecoup" FOR DELETE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "activity_types_insert_super_admin" ON "public"."activity_types_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "activity_types_insert_tenant" ON "public"."activity_types_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "activity_types_select" ON "public"."activity_types_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "activity_types_update_super_admin" ON "public"."activity_types_crmecoup" FOR UPDATE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "activity_types_update_tenant" ON "public"."activity_types_crmecoup" FOR UPDATE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]))) WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



ALTER TABLE "public"."admin_audit_log_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ai_agent_inheritance_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "ai_agent_inheritance_delete_role_check" ON "public"."ai_agent_inheritance_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "ai_agent_inheritance_insert" ON "public"."ai_agent_inheritance_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "ai_agent_inheritance_update_role_check" ON "public"."ai_agent_inheritance_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."ai_agent_nodes_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "ai_agent_nodes_delete_role_check" ON "public"."ai_agent_nodes_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "ai_agent_nodes_insert" ON "public"."ai_agent_nodes_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "ai_agent_nodes_update_role_check" ON "public"."ai_agent_nodes_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."ai_agents_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "ai_agents_delete_role_check" ON "public"."ai_agents_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "ai_agents_insert" ON "public"."ai_agents_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "ai_agents_reseller_sees_children" ON "public"."ai_agents_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



COMMENT ON POLICY "ai_agents_reseller_sees_children" ON "public"."ai_agents_crmecoup" IS 'Fase 38: reseller pai enxerga ai_agents de child orgs';



CREATE POLICY "ai_agents_update_role_check" ON "public"."ai_agents_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "ai_config_delete_org_admins" ON "public"."ai_configurations_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "ai_config_insert_org_admins" ON "public"."ai_configurations_crmecoup" FOR INSERT WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "ai_config_select_org_members" ON "public"."ai_configurations_crmecoup" FOR SELECT USING (("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") OR "public"."is_super_admin_crmecoup"("auth"."uid"()) OR "public"."user_is_reseller_parent_of"("org_id")));



CREATE POLICY "ai_config_update_org_admins" ON "public"."ai_configurations_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."ai_configurations_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ai_conversation_history_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "ai_conversation_history_delete_role_check" ON "public"."ai_conversation_history_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "ai_conversation_history_insert" ON "public"."ai_conversation_history_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "ai_conversation_history_update_role_check" ON "public"."ai_conversation_history_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."ai_custom_tools_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "ai_custom_tools_delete_role_check" ON "public"."ai_custom_tools_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "ai_custom_tools_insert" ON "public"."ai_custom_tools_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "ai_custom_tools_select" ON "public"."ai_custom_tools_crmecoup" FOR SELECT USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "ai_custom_tools_update_role_check" ON "public"."ai_custom_tools_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."ai_execution_logs_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ai_function_calls_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "ai_function_calls_delete_role_check" ON "public"."ai_function_calls_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "ai_function_calls_insert" ON "public"."ai_function_calls_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "ai_function_calls_update_role_check" ON "public"."ai_function_calls_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."ai_tool_executions_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ai_tool_org_overrides_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ai_tools_change_log_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ai_tools_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."api_credentials_meta" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."api_keys_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "api_keys_role_check" ON "public"."api_keys_crmecoup" USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()) OR "public"."user_is_reseller_parent_of"("org_id"))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()) OR "public"."user_is_reseller_parent_of"("org_id")));



COMMENT ON POLICY "api_keys_role_check" ON "public"."api_keys_crmecoup" IS 'Fase 76-08 SEC: gere/leia API keys só owner/admin (+super +reseller pai). Era org-wide (priv-esc).';



ALTER TABLE "public"."app_config_internal" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "asaas_events_no_insert" ON "public"."asaas_webhook_events_crmecoup" FOR INSERT TO "authenticated" WITH CHECK (false);



CREATE POLICY "asaas_events_reseller_children" ON "public"."asaas_webhook_events_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



CREATE POLICY "asaas_events_select_org" ON "public"."asaas_webhook_events_crmecoup" FOR SELECT TO "authenticated" USING (("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")));



ALTER TABLE "public"."asaas_subaccount_webhooks_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."asaas_webhook_events_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."assignment_log_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "assignment_log_insert" ON "public"."assignment_log_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "assignment_log_select" ON "public"."assignment_log_crmecoup" FOR SELECT TO "authenticated" USING (("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND (EXISTS ( SELECT 1
   FROM "public"."memberships_crmecoup" "m"
  WHERE (("m"."org_id" = "assignment_log_crmecoup"."org_id") AND ("m"."user_id" = "auth"."uid"()) AND ("m"."role" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));



ALTER TABLE "public"."audit_log_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."audit_log_crmecoup_202604" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."audit_log_crmecoup_202605" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."audit_log_crmecoup_202606" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."audit_log_crmecoup_202607" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."audit_log_crmecoup_202608" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."audit_log_crmecoup_202609" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "audit_log_no_delete" ON "public"."audit_log_crmecoup" FOR DELETE TO "authenticated" USING (false);



COMMENT ON POLICY "audit_log_no_delete" ON "public"."audit_log_crmecoup" IS 'Phase 21-04: append-only enforcement -- DELETE bloqueado pra authenticated (retencao via DROP PARTITION).';



CREATE POLICY "audit_log_no_insert_users" ON "public"."audit_log_crmecoup" FOR INSERT TO "authenticated" WITH CHECK (false);



CREATE POLICY "audit_log_no_update" ON "public"."audit_log_crmecoup" FOR UPDATE TO "authenticated" USING (false);



COMMENT ON POLICY "audit_log_no_update" ON "public"."audit_log_crmecoup" IS 'Phase 21-04: append-only enforcement -- UPDATE bloqueado pra authenticated.';



CREATE POLICY "audit_log_select_org" ON "public"."audit_log_crmecoup" FOR SELECT TO "authenticated" USING (("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")));



COMMENT ON POLICY "audit_log_select_org" ON "public"."audit_log_crmecoup" IS 'Phase 21-04: tenant isolation. User ve apenas rows da sua org.';



CREATE POLICY "audit_log_select_super_admin" ON "public"."audit_log_crmecoup" FOR SELECT TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



COMMENT ON POLICY "audit_log_select_super_admin" ON "public"."audit_log_crmecoup" IS 'Phase 21-04: super admin ve todas as rows de todas as orgs.';



ALTER TABLE "public"."automation_contact_runs_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."automation_draft_edges_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."automation_draft_nodes_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."automation_edges_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."automation_executions_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."automation_node_executions_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."automation_nodes_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."automation_templates_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."automation_versions_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."automations_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "automations_reseller_sees_children" ON "public"."automations_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



ALTER TABLE "public"."boost_leads_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "boost_leads_delete" ON "public"."boost_leads_crmecoup" FOR DELETE USING (("boost_id" IN ( SELECT "boosts_crmecoup"."id"
   FROM "public"."boosts_crmecoup"
  WHERE "public"."user_has_org_access_crmecoup"("auth"."uid"(), "boosts_crmecoup"."org_id"))));



CREATE POLICY "boost_leads_insert" ON "public"."boost_leads_crmecoup" FOR INSERT WITH CHECK (("boost_id" IN ( SELECT "boosts_crmecoup"."id"
   FROM "public"."boosts_crmecoup"
  WHERE "public"."user_has_org_access_crmecoup"("auth"."uid"(), "boosts_crmecoup"."org_id"))));



CREATE POLICY "boost_leads_select" ON "public"."boost_leads_crmecoup" FOR SELECT USING (("boost_id" IN ( SELECT "boosts_crmecoup"."id"
   FROM "public"."boosts_crmecoup"
  WHERE "public"."user_has_org_access_crmecoup"("auth"."uid"(), "boosts_crmecoup"."org_id"))));



CREATE POLICY "boost_leads_update" ON "public"."boost_leads_crmecoup" FOR UPDATE USING (("boost_id" IN ( SELECT "boosts_crmecoup"."id"
   FROM "public"."boosts_crmecoup"
  WHERE "public"."user_has_org_access_crmecoup"("auth"."uid"(), "boosts_crmecoup"."org_id"))));



ALTER TABLE "public"."boosts_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "boosts_delete_role_check" ON "public"."boosts_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "boosts_insert" ON "public"."boosts_crmecoup" FOR INSERT WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "boosts_select" ON "public"."boosts_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "boosts_update_role_check" ON "public"."boosts_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."campaign_filters_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."campaign_stats_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."campaigns_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "campaigns_delete" ON "public"."campaigns_crmecoup" FOR DELETE USING ("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]));



CREATE POLICY "campaigns_insert" ON "public"."campaigns_crmecoup" FOR INSERT WITH CHECK ("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]));



CREATE POLICY "campaigns_reseller_sees_children" ON "public"."campaigns_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



CREATE POLICY "campaigns_select" ON "public"."campaigns_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "campaigns_update" ON "public"."campaigns_crmecoup" FOR UPDATE USING ("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]));



ALTER TABLE "public"."channels_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "channels_delete_role_check" ON "public"."channels_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "channels_insert_role_check" ON "public"."channels_crmecoup" FOR INSERT WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()) OR "public"."user_is_reseller_parent_of"("org_id")));



COMMENT ON POLICY "channels_insert_role_check" ON "public"."channels_crmecoup" IS 'SEC: criar canal só owner/admin (+super +reseller pai). Era qualquer membro (policy legada permissiva anulava a admin-only).';



CREATE POLICY "channels_reseller_sees_children" ON "public"."channels_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



CREATE POLICY "channels_select_policy" ON "public"."channels_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



COMMENT ON POLICY "channels_select_policy" ON "public"."channels_crmecoup" IS 'Permite que usuários vejam apenas canais da sua organização';



CREATE POLICY "channels_update_role_check" ON "public"."channels_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."client_payments_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "client_payments_no_insert" ON "public"."client_payments_crmecoup" FOR INSERT TO "authenticated" WITH CHECK (false);



CREATE POLICY "client_payments_no_update" ON "public"."client_payments_crmecoup" FOR UPDATE TO "authenticated" USING (false);



CREATE POLICY "client_payments_reseller_children" ON "public"."client_payments_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



CREATE POLICY "client_payments_select_org" ON "public"."client_payments_crmecoup" FOR SELECT TO "authenticated" USING (("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")));



ALTER TABLE "public"."clientes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."clientes_chatwoot_uazapi" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."contact_tags_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "contact_tags_delete_role_check" ON "public"."contact_tags_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "contact_tags_insert" ON "public"."contact_tags_crmecoup" FOR INSERT WITH CHECK ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "contact_tags_select" ON "public"."contact_tags_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "contact_tags_update_role_check" ON "public"."contact_tags_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."contacts_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "contacts_delete" ON "public"."contacts_crmecoup" FOR DELETE USING ("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]));



CREATE POLICY "contacts_insert" ON "public"."contacts_crmecoup" FOR INSERT WITH CHECK ("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]));



CREATE POLICY "contacts_reseller_sees_children" ON "public"."contacts_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



CREATE POLICY "contacts_select" ON "public"."contacts_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "contacts_update" ON "public"."contacts_crmecoup" FOR UPDATE USING ("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]));



CREATE POLICY "conv_reads_self" ON "public"."conversation_reads_crmecoup" USING (("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND ("user_id" = "auth"."uid"()))) WITH CHECK (("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND ("user_id" = "auth"."uid"())));



ALTER TABLE "public"."conversation_reads_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."conversation_sla_config_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."conversation_tags_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "conversation_tags_delete_role_check" ON "public"."conversation_tags_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "conversation_tags_insert" ON "public"."conversation_tags_crmecoup" FOR INSERT WITH CHECK ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "conversation_tags_select" ON "public"."conversation_tags_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "conversation_tags_update_role_check" ON "public"."conversation_tags_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."conversation_views_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."conversations_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "conversations_delete" ON "public"."conversations_crmecoup" FOR DELETE USING ("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]));



CREATE POLICY "conversations_insert" ON "public"."conversations_crmecoup" FOR INSERT WITH CHECK ("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]));



CREATE POLICY "conversations_reseller_sees_children" ON "public"."conversations_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



CREATE POLICY "conversations_select" ON "public"."conversations_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "conversations_update" ON "public"."conversations_crmecoup" FOR UPDATE USING ("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]));



ALTER TABLE "public"."crm_activities_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "crm_activities_delete_role_check" ON "public"."crm_activities_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "crm_activities_insert" ON "public"."crm_activities_crmecoup" FOR INSERT WITH CHECK ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "crm_activities_select" ON "public"."crm_activities_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "crm_activities_update_role_check" ON "public"."crm_activities_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."crm_rules_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "crm_rules_delete_role_check" ON "public"."crm_rules_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "crm_rules_insert" ON "public"."crm_rules_crmecoup" FOR INSERT WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "crm_rules_select" ON "public"."crm_rules_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "crm_rules_update_role_check" ON "public"."crm_rules_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "csat_org_delete" ON "public"."csat_responses_crmecoup" FOR DELETE USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "csat_org_insert" ON "public"."csat_responses_crmecoup" FOR INSERT WITH CHECK ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "csat_org_select" ON "public"."csat_responses_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



ALTER TABLE "public"."csat_responses_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "csc_delete_role_check" ON "public"."conversation_sla_config_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "csc_insert" ON "public"."conversation_sla_config_crmecoup" FOR INSERT WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "csc_select" ON "public"."conversation_sla_config_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "csc_update_role_check" ON "public"."conversation_sla_config_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."custom_ai_tools_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "custom_ai_tools_delete_role_check" ON "public"."custom_ai_tools_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "custom_ai_tools_insert" ON "public"."custom_ai_tools_crmecoup" FOR INSERT WITH CHECK (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE ("memberships_crmecoup"."user_id" = "auth"."uid"()))));



CREATE POLICY "custom_ai_tools_update_role_check" ON "public"."custom_ai_tools_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."custom_fields_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "custom_fields_delete_super_admin" ON "public"."custom_fields_crmecoup" FOR DELETE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "custom_fields_delete_tenant" ON "public"."custom_fields_crmecoup" FOR DELETE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "custom_fields_insert_super_admin" ON "public"."custom_fields_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "custom_fields_insert_tenant" ON "public"."custom_fields_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "custom_fields_select" ON "public"."custom_fields_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "custom_fields_update_super_admin" ON "public"."custom_fields_crmecoup" FOR UPDATE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "custom_fields_update_tenant" ON "public"."custom_fields_crmecoup" FOR UPDATE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]))) WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



ALTER TABLE "public"."custom_tool_executions_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "deal_attachments_access" ON "public"."deal_attachments_crmecoup" TO "authenticated" USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id")) WITH CHECK ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



ALTER TABLE "public"."deal_attachments_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "deal_products_access" ON "public"."deal_products_crmecoup" TO "authenticated" USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id")) WITH CHECK ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



ALTER TABLE "public"."deal_products_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."deal_tags_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "deal_tags_delete_role_check" ON "public"."deal_tags_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "deal_tags_insert" ON "public"."deal_tags_crmecoup" FOR INSERT WITH CHECK ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "deal_tags_select" ON "public"."deal_tags_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "deal_tags_update_role_check" ON "public"."deal_tags_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."deals_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "deals_delete_role_check" ON "public"."deals_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



COMMENT ON POLICY "deals_delete_role_check" ON "public"."deals_crmecoup" IS 'Fase 34-03: viewer/agent nao podem DELETE. owner/admin + super_admin + reseller_pai.';



CREATE POLICY "deals_insert" ON "public"."deals_crmecoup" FOR INSERT WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text", 'reseller_admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



COMMENT ON POLICY "deals_insert" ON "public"."deals_crmecoup" IS 'SEC/drift: INSERT de deal por owner/admin/agent/reseller_admin (+super). Consolidou a policy permissiva legada Users-can-insert-org-deals (any-member) que o 20260430000001 ja tentava dropar.';



CREATE POLICY "deals_reseller_sees_children" ON "public"."deals_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



CREATE POLICY "deals_select" ON "public"."deals_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "deals_update_role_check" ON "public"."deals_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



COMMENT ON POLICY "deals_update_role_check" ON "public"."deals_crmecoup" IS 'Fase 34-03: viewer nao pode UPDATE. owner/admin/agent + super_admin + reseller_pai.';



ALTER TABLE "public"."departments_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "departments_delete_super_admin" ON "public"."departments_crmecoup" FOR DELETE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "departments_delete_tenant" ON "public"."departments_crmecoup" FOR DELETE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "departments_insert_super_admin" ON "public"."departments_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "departments_insert_tenant" ON "public"."departments_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "departments_select" ON "public"."departments_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "departments_update_super_admin" ON "public"."departments_crmecoup" FOR UPDATE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "departments_update_tenant" ON "public"."departments_crmecoup" FOR UPDATE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]))) WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



ALTER TABLE "public"."discount_rules_ecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "draft_edges_org" ON "public"."automation_draft_edges_crmecoup" USING ((EXISTS ( SELECT 1
   FROM "public"."automations_crmecoup" "a"
  WHERE (("a"."id" = "automation_draft_edges_crmecoup"."automation_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "a"."org_id")))));



CREATE POLICY "draft_nodes_org" ON "public"."automation_draft_nodes_crmecoup" USING ((EXISTS ( SELECT 1
   FROM "public"."automations_crmecoup" "a"
  WHERE (("a"."id" = "automation_draft_nodes_crmecoup"."automation_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "a"."org_id")))));



ALTER TABLE "public"."export_jobs_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "export_jobs_insert_org" ON "public"."export_jobs_crmecoup" FOR INSERT TO "authenticated" WITH CHECK (("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")));



CREATE POLICY "export_jobs_no_delete" ON "public"."export_jobs_crmecoup" FOR DELETE TO "authenticated" USING (false);



CREATE POLICY "export_jobs_no_update" ON "public"."export_jobs_crmecoup" FOR UPDATE TO "authenticated" USING (false);



CREATE POLICY "export_jobs_select_org" ON "public"."export_jobs_crmecoup" FOR SELECT TO "authenticated" USING (("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")));



CREATE POLICY "export_jobs_super_admin" ON "public"."export_jobs_crmecoup" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."super_admins_crmecoup" "s"
  WHERE (("s"."user_id" = "auth"."uid"()) AND ("s"."is_active" = true)))));



CREATE POLICY "gupshup_events_select_admin" ON "public"."gupshup_webhook_events_crmecoup" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."memberships_crmecoup" "m"
  WHERE (("m"."org_id" = "gupshup_webhook_events_crmecoup"."org_id") AND ("m"."user_id" = "auth"."uid"()) AND ("m"."role" = ANY (ARRAY['owner'::"text", 'admin'::"text"]))))));



ALTER TABLE "public"."gupshup_templates_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "gupshup_templates_select_members" ON "public"."gupshup_templates_crmecoup" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."memberships_crmecoup" "m"
  WHERE (("m"."org_id" = "gupshup_templates_crmecoup"."org_id") AND ("m"."user_id" = "auth"."uid"())))));



ALTER TABLE "public"."gupshup_webhook_events_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."handover_logs_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "handover_logs_delete_role_check" ON "public"."handover_logs_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "handover_logs_insert" ON "public"."handover_logs_crmecoup" FOR INSERT WITH CHECK (("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")));



CREATE POLICY "handover_logs_select" ON "public"."handover_logs_crmecoup" FOR SELECT USING (("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")));



CREATE POLICY "handover_logs_update_role_check" ON "public"."handover_logs_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."interactions_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "interactions_delete_role_check" ON "public"."interactions_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "interactions_update_role_check" ON "public"."interactions_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."knowledge_base_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."lists_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "lists_delete_super_admin" ON "public"."lists_crmecoup" FOR DELETE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "lists_delete_tenant" ON "public"."lists_crmecoup" FOR DELETE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "lists_insert_super_admin" ON "public"."lists_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "lists_insert_tenant" ON "public"."lists_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "lists_select" ON "public"."lists_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "lists_update_super_admin" ON "public"."lists_crmecoup" FOR UPDATE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "lists_update_tenant" ON "public"."lists_crmecoup" FOR UPDATE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]))) WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "loss_reasons_access" ON "public"."loss_reasons_crmecoup" TO "authenticated" USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id")) WITH CHECK ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



ALTER TABLE "public"."loss_reasons_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "loss_reasons_delete_super_admin" ON "public"."loss_reasons_crmecoup" FOR DELETE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "loss_reasons_delete_tenant" ON "public"."loss_reasons_crmecoup" FOR DELETE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "loss_reasons_insert_super_admin" ON "public"."loss_reasons_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "loss_reasons_insert_tenant" ON "public"."loss_reasons_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "loss_reasons_update_super_admin" ON "public"."loss_reasons_crmecoup" FOR UPDATE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "loss_reasons_update_tenant" ON "public"."loss_reasons_crmecoup" FOR UPDATE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]))) WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



ALTER TABLE "public"."macros_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "macros_delete_role_check" ON "public"."macros_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "macros_insert" ON "public"."macros_crmecoup" FOR INSERT WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "macros_select" ON "public"."macros_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "macros_update_role_check" ON "public"."macros_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."memberships_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "memberships_delete_super_admin" ON "public"."memberships_crmecoup" FOR DELETE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "memberships_delete_tenant" ON "public"."memberships_crmecoup" FOR DELETE TO "authenticated" USING (("public"."current_org_matches"("org_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "memberships_insert_super_admin" ON "public"."memberships_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "memberships_insert_tenant" ON "public"."memberships_crmecoup" FOR INSERT TO "authenticated" WITH CHECK (("public"."current_org_matches"("org_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "memberships_select_self" ON "public"."memberships_crmecoup" FOR SELECT TO "authenticated" USING (("user_id" = ( SELECT "auth"."uid"() AS "uid")));



CREATE POLICY "memberships_select_super_admin" ON "public"."memberships_crmecoup" FOR SELECT TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "memberships_self_update" ON "public"."memberships_crmecoup" FOR UPDATE TO "authenticated" USING ((("auth"."uid"() = "user_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"))) WITH CHECK ((("auth"."uid"() = "user_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id")));



COMMENT ON POLICY "memberships_self_update" ON "public"."memberships_crmecoup" IS 'Self-update de membership (ex: toggle is_available). Sem GUC, padrao user_has_org_access_crmecoup (SECURITY DEFINER, le memberships diretamente). Fase 66-01 bug 12.';



CREATE POLICY "memberships_update_super_admin" ON "public"."memberships_crmecoup" FOR UPDATE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "memberships_update_tenant" ON "public"."memberships_crmecoup" FOR UPDATE TO "authenticated" USING (("public"."current_org_matches"("org_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]))) WITH CHECK (("public"."current_org_matches"("org_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



ALTER TABLE "public"."message_templates_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "message_templates_delete_role_check" ON "public"."message_templates_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "message_templates_update_role_check" ON "public"."message_templates_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."messages_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "messages_delete" ON "public"."messages_crmecoup" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."conversations_crmecoup" "c"
  WHERE (("c"."id" = "messages_crmecoup"."conversation_id") AND "public"."user_has_org_role_crmecoup"("c"."org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"])))));



CREATE POLICY "messages_insert" ON "public"."messages_crmecoup" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."conversations_crmecoup" "c"
  WHERE (("c"."id" = "messages_crmecoup"."conversation_id") AND "public"."user_has_org_role_crmecoup"("c"."org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"])))));



CREATE POLICY "messages_reseller_sees_children" ON "public"."messages_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



CREATE POLICY "messages_select" ON "public"."messages_crmecoup" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."conversations_crmecoup" "c"
  WHERE (("c"."id" = "messages_crmecoup"."conversation_id") AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "c"."org_id")))));



CREATE POLICY "messages_update" ON "public"."messages_crmecoup" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."conversations_crmecoup" "c"
  WHERE (("c"."id" = "messages_crmecoup"."conversation_id") AND "public"."user_has_org_role_crmecoup"("c"."org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"])))));



ALTER TABLE "public"."metricas_criativos_meta" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."metricas_google_ads" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."metricas_meta_ads" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."org_webhooks_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "organizations_admin_update" ON "public"."organizations_crmecoup" FOR UPDATE TO "authenticated" USING (("public"."user_has_org_access_crmecoup"("auth"."uid"(), "id") AND (EXISTS ( SELECT 1
   FROM "public"."memberships_crmecoup" "m"
  WHERE (("m"."org_id" = "organizations_crmecoup"."id") AND ("m"."user_id" = "auth"."uid"()) AND ("m"."role" = ANY (ARRAY['owner'::"text", 'admin'::"text"]))))))) WITH CHECK (("public"."user_has_org_access_crmecoup"("auth"."uid"(), "id") AND (EXISTS ( SELECT 1
   FROM "public"."memberships_crmecoup" "m"
  WHERE (("m"."org_id" = "organizations_crmecoup"."id") AND ("m"."user_id" = "auth"."uid"()) AND ("m"."role" = ANY (ARRAY['owner'::"text", 'admin'::"text"])))))));



ALTER TABLE "public"."organizations_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "organizations_select_members" ON "public"."organizations_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_has_org_access_crmecoup"(( SELECT "auth"."uid"() AS "uid"), "id"));



CREATE POLICY "organizations_select_super_admin" ON "public"."organizations_crmecoup" FOR SELECT TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



ALTER TABLE "public"."pedidos_donvicente" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."permissions_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "permissions_select_authenticated" ON "public"."permissions_crmecoup" FOR SELECT TO "authenticated" USING (true);



COMMENT ON POLICY "permissions_select_authenticated" ON "public"."permissions_crmecoup" IS 'Phase 21-03: catalogo global de permissions; restrito a authenticated (antes era public).';



ALTER TABLE "public"."pipeline_rules_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "pipeline_rules_delete_role_check" ON "public"."pipeline_rules_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "pipeline_rules_insert" ON "public"."pipeline_rules_crmecoup" FOR INSERT WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "pipeline_rules_select" ON "public"."pipeline_rules_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "pipeline_rules_update_role_check" ON "public"."pipeline_rules_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."pipelines_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "pipelines_delete_role_check" ON "public"."pipelines_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "pipelines_insert" ON "public"."pipelines_crmecoup" FOR INSERT WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "pipelines_reseller_sees_children" ON "public"."pipelines_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



COMMENT ON POLICY "pipelines_reseller_sees_children" ON "public"."pipelines_crmecoup" IS 'Fase 38: reseller pai enxerga pipelines de child orgs';



CREATE POLICY "pipelines_select" ON "public"."pipelines_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "pipelines_update_role_check" ON "public"."pipelines_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."plans_ecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "plans_select_authenticated" ON "public"."plans_ecoup" FOR SELECT TO "authenticated" USING (("is_active" = true));



CREATE POLICY "plans_super_admin_all" ON "public"."plans_ecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "products_access" ON "public"."products_crmecoup" TO "authenticated" USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id")) WITH CHECK ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



ALTER TABLE "public"."products_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "products_delete_super_admin" ON "public"."products_crmecoup" FOR DELETE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "products_delete_tenant" ON "public"."products_crmecoup" FOR DELETE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "products_insert_super_admin" ON "public"."products_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "products_insert_tenant" ON "public"."products_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "products_update_super_admin" ON "public"."products_crmecoup" FOR UPDATE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "products_update_tenant" ON "public"."products_crmecoup" FOR UPDATE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]))) WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



ALTER TABLE "public"."profiles_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."profiles_ecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."proposal_items_ecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."proposals_ecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."quota_warnings_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "quota_warnings_reseller_children" ON "public"."quota_warnings_crmecoup" FOR SELECT TO "authenticated" USING (("org_id" IN ( SELECT "organizations_crmecoup"."id"
   FROM "public"."organizations_crmecoup"
  WHERE ("organizations_crmecoup"."parent_org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")))));



CREATE POLICY "quota_warnings_select_org" ON "public"."quota_warnings_crmecoup" FOR SELECT TO "authenticated" USING (("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")));



ALTER TABLE "public"."rate_limit_counters_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "rate_limit_counters_select_org" ON "public"."rate_limit_counters_crmecoup" FOR SELECT TO "authenticated" USING (("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



COMMENT ON POLICY "rate_limit_counters_select_org" ON "public"."rate_limit_counters_crmecoup" IS 'Membros da org observam counters da propria org. Super admin ve tudo. Fase 36-02.';



CREATE POLICY "rate_limit_counters_write_super_admin" ON "public"."rate_limit_counters_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



COMMENT ON POLICY "rate_limit_counters_write_super_admin" ON "public"."rate_limit_counters_crmecoup" IS 'Write bloqueado pra authenticated. Service_role bypassa RLS; check_rate_limit() RPC eh SECURITY DEFINER. Fase 36-02.';



ALTER TABLE "public"."reseller_impersonation_log_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "reseller_intents_no_authenticated" ON "public"."reseller_signup_intents_crmecoup" AS RESTRICTIVE FOR SELECT TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "reseller_intents_super_admin" ON "public"."reseller_signup_intents_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



ALTER TABLE "public"."reseller_master_payments_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."reseller_signup_intents_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "rimp_actor_select" ON "public"."reseller_impersonation_log_crmecoup" FOR SELECT TO "authenticated" USING (("actor_user_id" = "auth"."uid"()));



CREATE POLICY "rmp_no_delete" ON "public"."reseller_master_payments_crmecoup" AS RESTRICTIVE FOR DELETE TO "authenticated" USING (false);



CREATE POLICY "rmp_no_insert" ON "public"."reseller_master_payments_crmecoup" AS RESTRICTIVE FOR INSERT TO "authenticated" WITH CHECK (false);



CREATE POLICY "rmp_no_update" ON "public"."reseller_master_payments_crmecoup" AS RESTRICTIVE FOR UPDATE TO "authenticated" USING (false);



CREATE POLICY "rmp_reseller_owner_select" ON "public"."reseller_master_payments_crmecoup" FOR SELECT TO "authenticated" USING (("org_id" IN ( SELECT "memberships_crmecoup"."org_id"
   FROM "public"."memberships_crmecoup"
  WHERE (("memberships_crmecoup"."user_id" = "auth"."uid"()) AND ("memberships_crmecoup"."role" = 'owner'::"text") AND ("memberships_crmecoup"."expires_at" IS NULL)))));



ALTER TABLE "public"."role_permissions_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "role_permissions_select_scoped" ON "public"."role_permissions_crmecoup" FOR SELECT USING ("public"."role_permission_visible_crmecoup"("role_id", "auth"."uid"()));



ALTER TABLE "public"."scheduled_messages_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "scheduled_messages_delete_role_check" ON "public"."scheduled_messages_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "scheduled_messages_update_role_check" ON "public"."scheduled_messages_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."scraping_instagram_post" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."services_ecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."sla_policies_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "sla_policies_delete_role_check" ON "public"."sla_policies_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "sla_policies_insert" ON "public"."sla_policies_crmecoup" FOR INSERT WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "sla_policies_select" ON "public"."sla_policies_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "sla_policies_update_role_check" ON "public"."sla_policies_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



ALTER TABLE "public"."stages_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "stages_delete_role_check" ON "public"."stages_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "stages_insert" ON "public"."stages_crmecoup" FOR INSERT WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "stages_reseller_sees_children" ON "public"."stages_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



COMMENT ON POLICY "stages_reseller_sees_children" ON "public"."stages_crmecoup" IS 'Fase 38: reseller pai enxerga stages de child orgs';



CREATE POLICY "stages_select" ON "public"."stages_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "stages_update_role_check" ON "public"."stages_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "sub_webhooks_no_insert" ON "public"."asaas_subaccount_webhooks_crmecoup" FOR INSERT TO "authenticated" WITH CHECK (false);



CREATE POLICY "sub_webhooks_select_org" ON "public"."asaas_subaccount_webhooks_crmecoup" FOR SELECT TO "authenticated" USING (("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")));



CREATE POLICY "super_admin_full_access" ON "public"."activities_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."activity_types_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."ai_agent_inheritance_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."ai_agent_nodes_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."ai_agents_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."ai_configurations_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."ai_conversation_history_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."ai_custom_tools_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."ai_execution_logs_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."ai_function_calls_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."ai_tool_executions_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."ai_tools_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."asaas_subaccount_webhooks_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."asaas_webhook_events_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."assignment_log_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."audit_log_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."automation_executions_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."automations_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."boosts_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."campaigns_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."channels_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."client_payments_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."contact_tags_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."contacts_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."conversation_sla_config_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."conversation_tags_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."conversation_views_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."conversations_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."crm_activities_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."crm_rules_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."custom_ai_tools_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."custom_fields_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."custom_tool_executions_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."deal_tags_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."deals_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."departments_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."export_jobs_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."handover_logs_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."interactions_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."knowledge_base_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."lists_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."loss_reasons_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."macros_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."memberships_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."message_templates_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."messages_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."organizations_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."pipeline_rules_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."pipelines_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."products_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."profiles_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."quota_warnings_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."reseller_impersonation_log_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."reseller_master_payments_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."scheduled_messages_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."sla_policies_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."stages_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."tags_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."tasks_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."usage_counters_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."user_permissions_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."whatsapp_cloud_templates_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "super_admin_full_access" ON "public"."working_hours_crmecoup" TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



ALTER TABLE "public"."super_admins_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "suppression_delete" ON "public"."suppression_list_crmecoup" FOR DELETE USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "suppression_insert" ON "public"."suppression_list_crmecoup" FOR INSERT WITH CHECK ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



ALTER TABLE "public"."suppression_list_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "suppression_select" ON "public"."suppression_list_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



ALTER TABLE "public"."sync_control_meta" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."sync_history_meta" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."tags_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "tags_delete" ON "public"."tags_crmecoup" FOR DELETE USING ("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]));



CREATE POLICY "tags_insert" ON "public"."tags_crmecoup" FOR INSERT WITH CHECK ("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]));



CREATE POLICY "tags_reseller_sees_children" ON "public"."tags_crmecoup" FOR SELECT TO "authenticated" USING ("public"."user_is_reseller_parent_of"("org_id"));



COMMENT ON POLICY "tags_reseller_sees_children" ON "public"."tags_crmecoup" IS 'Fase 38: reseller pai enxerga tags de child orgs';



CREATE POLICY "tags_select" ON "public"."tags_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "tags_update" ON "public"."tags_crmecoup" FOR UPDATE USING ("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]));



ALTER TABLE "public"."tasks_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "tasks_delete_role_check" ON "public"."tasks_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "tasks_update_role_check" ON "public"."tasks_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



COMMENT ON POLICY "tasks_update_role_check" ON "public"."tasks_crmecoup" IS 'Fase 34-X: viewer nao pode UPDATE. owner/admin/agent + super_admin + reseller_pai.';



ALTER TABLE "public"."uazapi_webhook_events_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."usage_counters_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "usage_counters_no_write" ON "public"."usage_counters_crmecoup" FOR INSERT TO "authenticated" WITH CHECK (false);



CREATE POLICY "usage_counters_reseller_children" ON "public"."usage_counters_crmecoup" FOR SELECT TO "authenticated" USING (("org_id" IN ( SELECT "organizations_crmecoup"."id"
   FROM "public"."organizations_crmecoup"
  WHERE ("organizations_crmecoup"."parent_org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")))));



CREATE POLICY "usage_counters_select_org" ON "public"."usage_counters_crmecoup" FOR SELECT TO "authenticated" USING (("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")));



ALTER TABLE "public"."user_context_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."user_permissions_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."user_roles_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."user_roles_ecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "versions_org" ON "public"."automation_versions_crmecoup" USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "views_delete_role_check" ON "public"."conversation_views_crmecoup" FOR DELETE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "views_insert" ON "public"."conversation_views_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "views_select" ON "public"."conversation_views_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "views_update_role_check" ON "public"."conversation_views_crmecoup" FOR UPDATE USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text", 'agent'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"())));



CREATE POLICY "wacl_templates_select_members" ON "public"."whatsapp_cloud_templates_crmecoup" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."memberships_crmecoup" "m"
  WHERE (("m"."org_id" = "whatsapp_cloud_templates_crmecoup"."org_id") AND ("m"."user_id" = "auth"."uid"())))));



CREATE POLICY "webhook_events_org_read" ON "public"."uazapi_webhook_events_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "webhooks_role_check" ON "public"."org_webhooks_crmecoup" USING (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()) OR "public"."user_is_reseller_parent_of"("org_id"))) WITH CHECK (("public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]) OR "public"."is_super_admin_crmecoup"("auth"."uid"()) OR "public"."user_is_reseller_parent_of"("org_id")));



COMMENT ON POLICY "webhooks_role_check" ON "public"."org_webhooks_crmecoup" IS 'Fase 76-08 SEC: gere webhooks de saída só owner/admin (+super +reseller pai). Era org-wide (exfiltração).';



ALTER TABLE "public"."whatsapp_cloud_templates_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."whatsapp_cloud_webhook_events_crmecoup" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."working_hours_crmecoup" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "working_hours_delete_super_admin" ON "public"."working_hours_crmecoup" FOR DELETE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "working_hours_delete_tenant" ON "public"."working_hours_crmecoup" FOR DELETE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "working_hours_insert_super_admin" ON "public"."working_hours_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "working_hours_insert_tenant" ON "public"."working_hours_crmecoup" FOR INSERT TO "authenticated" WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));



CREATE POLICY "working_hours_select" ON "public"."working_hours_crmecoup" FOR SELECT USING ("public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id"));



CREATE POLICY "working_hours_update_super_admin" ON "public"."working_hours_crmecoup" FOR UPDATE TO "authenticated" USING ("public"."is_super_admin_crmecoup"("auth"."uid"())) WITH CHECK ("public"."is_super_admin_crmecoup"("auth"."uid"()));



CREATE POLICY "working_hours_update_tenant" ON "public"."working_hours_crmecoup" FOR UPDATE TO "authenticated" USING ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"]))) WITH CHECK ((("org_id" = ( SELECT "public"."get_current_org_id"() AS "get_current_org_id")) AND "public"."user_has_org_access_crmecoup"("auth"."uid"(), "org_id") AND "public"."user_has_org_role_crmecoup"("org_id", ARRAY['owner'::"text", 'admin'::"text"])));





ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";






ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."boosts_crmecoup";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."campaigns_crmecoup";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."conversations_crmecoup";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."deals_crmecoup";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."messages_crmecoup";









GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_in"("cstring") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_in"("cstring") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_in"("cstring") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_in"("cstring") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_out"("public"."gtrgm") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_out"("public"."gtrgm") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_out"("public"."gtrgm") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_out"("public"."gtrgm") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_in"("cstring", "oid", integer) TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_in"("cstring", "oid", integer) TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_in"("cstring", "oid", integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_in"("cstring", "oid", integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_out"("public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_out"("public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_out"("public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_out"("public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_recv"("internal", "oid", integer) TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_recv"("internal", "oid", integer) TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_recv"("internal", "oid", integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_recv"("internal", "oid", integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_send"("public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_send"("public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_send"("public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_send"("public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_typmod_in"("cstring"[]) TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_typmod_in"("cstring"[]) TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_typmod_in"("cstring"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_typmod_in"("cstring"[]) TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_in"("cstring", "oid", integer) TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_in"("cstring", "oid", integer) TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_in"("cstring", "oid", integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_in"("cstring", "oid", integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_out"("public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_out"("public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_out"("public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_out"("public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_recv"("internal", "oid", integer) TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_recv"("internal", "oid", integer) TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_recv"("internal", "oid", integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_recv"("internal", "oid", integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_send"("public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_send"("public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_send"("public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_send"("public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_typmod_in"("cstring"[]) TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_typmod_in"("cstring"[]) TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_typmod_in"("cstring"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_typmod_in"("cstring"[]) TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_in"("cstring", "oid", integer) TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_in"("cstring", "oid", integer) TO "anon";
GRANT ALL ON FUNCTION "public"."vector_in"("cstring", "oid", integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_in"("cstring", "oid", integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_out"("public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_out"("public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_out"("public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_out"("public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_recv"("internal", "oid", integer) TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_recv"("internal", "oid", integer) TO "anon";
GRANT ALL ON FUNCTION "public"."vector_recv"("internal", "oid", integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_recv"("internal", "oid", integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_send"("public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_send"("public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_send"("public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_send"("public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_typmod_in"("cstring"[]) TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_typmod_in"("cstring"[]) TO "anon";
GRANT ALL ON FUNCTION "public"."vector_typmod_in"("cstring"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_typmod_in"("cstring"[]) TO "service_role";



GRANT ALL ON FUNCTION "public"."array_to_halfvec"(real[], integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."array_to_halfvec"(real[], integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."array_to_halfvec"(real[], integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."array_to_halfvec"(real[], integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(real[], integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(real[], integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(real[], integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(real[], integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."array_to_vector"(real[], integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."array_to_vector"(real[], integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."array_to_vector"(real[], integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."array_to_vector"(real[], integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."array_to_halfvec"(double precision[], integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."array_to_halfvec"(double precision[], integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."array_to_halfvec"(double precision[], integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."array_to_halfvec"(double precision[], integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(double precision[], integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(double precision[], integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(double precision[], integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(double precision[], integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."array_to_vector"(double precision[], integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."array_to_vector"(double precision[], integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."array_to_vector"(double precision[], integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."array_to_vector"(double precision[], integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."array_to_halfvec"(integer[], integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."array_to_halfvec"(integer[], integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."array_to_halfvec"(integer[], integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."array_to_halfvec"(integer[], integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(integer[], integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(integer[], integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(integer[], integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(integer[], integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."array_to_vector"(integer[], integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."array_to_vector"(integer[], integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."array_to_vector"(integer[], integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."array_to_vector"(integer[], integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."array_to_halfvec"(numeric[], integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."array_to_halfvec"(numeric[], integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."array_to_halfvec"(numeric[], integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."array_to_halfvec"(numeric[], integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(numeric[], integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(numeric[], integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(numeric[], integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."array_to_sparsevec"(numeric[], integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."array_to_vector"(numeric[], integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."array_to_vector"(numeric[], integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."array_to_vector"(numeric[], integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."array_to_vector"(numeric[], integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_to_float4"("public"."halfvec", integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_to_float4"("public"."halfvec", integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_to_float4"("public"."halfvec", integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_to_float4"("public"."halfvec", integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec"("public"."halfvec", integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec"("public"."halfvec", integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec"("public"."halfvec", integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec"("public"."halfvec", integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_to_sparsevec"("public"."halfvec", integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_to_sparsevec"("public"."halfvec", integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_to_sparsevec"("public"."halfvec", integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_to_sparsevec"("public"."halfvec", integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_to_vector"("public"."halfvec", integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_to_vector"("public"."halfvec", integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_to_vector"("public"."halfvec", integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_to_vector"("public"."halfvec", integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_to_halfvec"("public"."sparsevec", integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_to_halfvec"("public"."sparsevec", integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_to_halfvec"("public"."sparsevec", integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_to_halfvec"("public"."sparsevec", integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec"("public"."sparsevec", integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec"("public"."sparsevec", integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec"("public"."sparsevec", integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec"("public"."sparsevec", integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_to_vector"("public"."sparsevec", integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_to_vector"("public"."sparsevec", integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_to_vector"("public"."sparsevec", integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_to_vector"("public"."sparsevec", integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_to_float4"("public"."vector", integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_to_float4"("public"."vector", integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."vector_to_float4"("public"."vector", integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_to_float4"("public"."vector", integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_to_halfvec"("public"."vector", integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_to_halfvec"("public"."vector", integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."vector_to_halfvec"("public"."vector", integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_to_halfvec"("public"."vector", integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_to_sparsevec"("public"."vector", integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_to_sparsevec"("public"."vector", integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."vector_to_sparsevec"("public"."vector", integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_to_sparsevec"("public"."vector", integer, boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."vector"("public"."vector", integer, boolean) TO "postgres";
GRANT ALL ON FUNCTION "public"."vector"("public"."vector", integer, boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."vector"("public"."vector", integer, boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector"("public"."vector", integer, boolean) TO "service_role";




































































































































































































































GRANT ALL ON FUNCTION "public"."activities_set_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."activities_set_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."activities_set_updated_at"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."admin_audit_log_retention"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."admin_audit_log_retention"() TO "service_role";



GRANT ALL ON FUNCTION "public"."admin_audit_log_sync_columns"() TO "anon";
GRANT ALL ON FUNCTION "public"."admin_audit_log_sync_columns"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_audit_log_sync_columns"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."ai_usage_summary"("p_org_id" "uuid", "p_from" timestamp with time zone, "p_to" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ai_usage_summary"("p_org_id" "uuid", "p_from" timestamp with time zone, "p_to" timestamp with time zone) TO "authenticated";
GRANT ALL ON FUNCTION "public"."ai_usage_summary"("p_org_id" "uuid", "p_from" timestamp with time zone, "p_to" timestamp with time zone) TO "service_role";



GRANT ALL ON FUNCTION "public"."asaas_subaccount_webhooks_touch"() TO "anon";
GRANT ALL ON FUNCTION "public"."asaas_subaccount_webhooks_touch"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."asaas_subaccount_webhooks_touch"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."assign_next_attendant"("p_org_id" "uuid", "p_conversation_id" "uuid", "p_channel" "text", "p_reason" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."assign_next_attendant"("p_org_id" "uuid", "p_conversation_id" "uuid", "p_channel" "text", "p_reason" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."assign_next_attendant"("p_org_id" "uuid", "p_conversation_id" "uuid", "p_channel" "text", "p_reason" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."audit_log_write"() TO "anon";
GRANT ALL ON FUNCTION "public"."audit_log_write"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."audit_log_write"() TO "service_role";



GRANT ALL ON FUNCTION "public"."auto_create_deal_from_conversation"() TO "anon";
GRANT ALL ON FUNCTION "public"."auto_create_deal_from_conversation"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."auto_create_deal_from_conversation"() TO "service_role";



GRANT ALL ON FUNCTION "public"."auto_set_first_org"() TO "anon";
GRANT ALL ON FUNCTION "public"."auto_set_first_org"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."auto_set_first_org"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."automation_can_run_for_contact"("p_automation_id" "uuid", "p_contact_id" "uuid", "p_once" boolean, "p_cooldown" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."automation_can_run_for_contact"("p_automation_id" "uuid", "p_contact_id" "uuid", "p_once" boolean, "p_cooldown" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."automation_can_run_for_contact"("p_automation_id" "uuid", "p_contact_id" "uuid", "p_once" boolean, "p_cooldown" integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."automation_trigger_matches"("p_trigger_type" "text", "p_config" "jsonb", "p_trigger_data" "jsonb") TO "anon";
GRANT ALL ON FUNCTION "public"."automation_trigger_matches"("p_trigger_type" "text", "p_config" "jsonb", "p_trigger_data" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."automation_trigger_matches"("p_trigger_type" "text", "p_config" "jsonb", "p_trigger_data" "jsonb") TO "service_role";



GRANT ALL ON FUNCTION "public"."binary_quantize"("public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."binary_quantize"("public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."binary_quantize"("public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."binary_quantize"("public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."binary_quantize"("public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."binary_quantize"("public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."binary_quantize"("public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."binary_quantize"("public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."build_system_prompt"("p_role" "text", "p_persona" "text", "p_skills" "text"[], "p_constraints" "text"[], "p_fallback_system_prompt" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."build_system_prompt"("p_role" "text", "p_persona" "text", "p_skills" "text"[], "p_constraints" "text"[], "p_fallback_system_prompt" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."build_system_prompt"("p_role" "text", "p_persona" "text", "p_skills" "text"[], "p_constraints" "text"[], "p_fallback_system_prompt" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."call_automation_executor"("p_automation_id" "uuid", "p_execution_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."call_automation_executor"("p_automation_id" "uuid", "p_execution_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."call_automation_executor_simple"("p_automation_id" "uuid", "p_execution_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."call_automation_executor_simple"("p_automation_id" "uuid", "p_execution_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."cancel_boost"("p_boost_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cancel_boost"("p_boost_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."cancel_campaign_messages"("p_campaign_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cancel_campaign_messages"("p_campaign_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."cancel_scheduled_message"("p_scheduled_message_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cancel_scheduled_message"("p_scheduled_message_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."cancel_scheduled_message"("p_scheduled_message_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."cancel_sync_history"("sync_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cancel_sync_history"("sync_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."cancel_sync_history"("sync_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."channels_quota_check_trigger"() TO "anon";
GRANT ALL ON FUNCTION "public"."channels_quota_check_trigger"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."channels_quota_check_trigger"() TO "service_role";



GRANT ALL ON FUNCTION "public"."check_automation_cron_status"() TO "anon";
GRANT ALL ON FUNCTION "public"."check_automation_cron_status"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_automation_cron_status"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_org_quota"("p_org_id" "uuid", "p_metric" "text", "p_delta" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_org_quota"("p_org_id" "uuid", "p_metric" "text", "p_delta" integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."check_pipeline_unique_default"("org_id_param" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."check_pipeline_unique_default"("org_id_param" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_pipeline_unique_default"("org_id_param" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_rate_limit"("p_org_id" "uuid", "p_endpoint" "text", "p_limit" integer, "p_window_seconds" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_rate_limit"("p_org_id" "uuid", "p_endpoint" "text", "p_limit" integer, "p_window_seconds" integer) TO "service_role";



GRANT ALL ON TABLE "public"."boost_leads_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."boost_leads_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."boost_leads_crmecoup" TO "service_role";



REVOKE ALL ON FUNCTION "public"."claim_boost_leads"("p_boost_id" "uuid", "p_batch" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."claim_boost_leads"("p_boost_id" "uuid", "p_batch" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."claim_export_job"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."claim_export_job"() TO "anon";
GRANT ALL ON FUNCTION "public"."claim_export_job"() TO "service_role";



GRANT ALL ON TABLE "public"."messages_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."messages_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."messages_crmecoup" TO "service_role";



REVOKE ALL ON FUNCTION "public"."claim_next_campaign_message"("p_campaign_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."claim_next_campaign_message"("p_campaign_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."clean_expired_contact_cache"() TO "anon";
GRANT ALL ON FUNCTION "public"."clean_expired_contact_cache"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."clean_expired_contact_cache"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."cleanup_expired_memberships"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cleanup_expired_memberships"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."cleanup_gupshup_webhook_events"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cleanup_gupshup_webhook_events"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."cleanup_impersonation_log"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cleanup_impersonation_log"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."cleanup_old_interactions"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cleanup_old_interactions"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."cleanup_old_scheduled_messages"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cleanup_old_scheduled_messages"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."cleanup_webhook_events"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cleanup_webhook_events"() TO "service_role";



GRANT ALL ON FUNCTION "public"."client_payments_touch"() TO "anon";
GRANT ALL ON FUNCTION "public"."client_payments_touch"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."client_payments_touch"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."clone_automation"("p_automation_id" "uuid", "p_new_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."clone_automation"("p_automation_id" "uuid", "p_new_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."clone_automation"("p_automation_id" "uuid", "p_new_name" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."contacts_quota_check_trigger"() TO "anon";
GRANT ALL ON FUNCTION "public"."contacts_quota_check_trigger"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."contacts_quota_check_trigger"() TO "service_role";



GRANT ALL ON FUNCTION "public"."conversation_tags_sync_org_id"() TO "anon";
GRANT ALL ON FUNCTION "public"."conversation_tags_sync_org_id"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."conversation_tags_sync_org_id"() TO "service_role";



GRANT ALL ON FUNCTION "public"."cosine_distance"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."cosine_distance"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."cosine_distance"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."cosine_distance"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."cosine_distance"("public"."sparsevec", "public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."cosine_distance"("public"."sparsevec", "public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."cosine_distance"("public"."sparsevec", "public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."cosine_distance"("public"."sparsevec", "public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."cosine_distance"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."cosine_distance"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."cosine_distance"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."cosine_distance"("public"."vector", "public"."vector") TO "service_role";



REVOKE ALL ON FUNCTION "public"."count_tasks_by_status"("p_org_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."count_tasks_by_status"("p_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."count_tasks_by_status"("p_org_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_api_key"("p_org_id" "uuid", "p_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_api_key"("p_org_id" "uuid", "p_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_api_key"("p_org_id" "uuid", "p_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_audit_partition"("p_month_start" "date") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_audit_partition"("p_month_start" "date") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_first_super_admin"("admin_email" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_first_super_admin"("admin_email" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_organization_full_crmecoup"("org_name" "text", "owner_email" "text", "org_timezone" "text", "org_industry" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_organization_full_crmecoup"("org_name" "text", "owner_email" "text", "org_timezone" "text", "org_industry" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_organization_full_crmecoup"("org_name" "text", "owner_email" "text", "org_timezone" "text", "org_industry" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_organization_with_owner_id"("org_name" "text", "p_owner_id" "uuid", "org_timezone" "text", "org_industry" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_organization_with_owner_id"("org_name" "text", "p_owner_id" "uuid", "org_timezone" "text", "org_industry" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."create_profile_crmecoup"() TO "anon";
GRANT ALL ON FUNCTION "public"."create_profile_crmecoup"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_profile_crmecoup"() TO "service_role";



GRANT ALL ON FUNCTION "public"."current_org_matches"("org_id_param" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."current_org_matches"("org_id_param" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."current_org_matches"("org_id_param" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."deal_tags_validate_org_id"() TO "anon";
GRANT ALL ON FUNCTION "public"."deal_tags_validate_org_id"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."deal_tags_validate_org_id"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."dispatch_due_scheduled_campaigns"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."dispatch_due_scheduled_campaigns"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."dispatch_org_webhooks_http"("p_org_id" "uuid", "p_event" "text", "p_payload" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."dispatch_org_webhooks_http"("p_org_id" "uuid", "p_event" "text", "p_payload" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."dispatch_org_webhooks_http"("p_org_id" "uuid", "p_event" "text", "p_payload" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."drop_old_audit_partitions"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."drop_old_audit_partitions"() TO "service_role";



GRANT ALL ON FUNCTION "public"."enforce_membership_field_permissions"() TO "anon";
GRANT ALL ON FUNCTION "public"."enforce_membership_field_permissions"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."enforce_membership_field_permissions"() TO "service_role";



GRANT ALL ON FUNCTION "public"."enforce_org_hierarchy_depth"() TO "anon";
GRANT ALL ON FUNCTION "public"."enforce_org_hierarchy_depth"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."enforce_org_hierarchy_depth"() TO "service_role";



GRANT ALL ON FUNCTION "public"."enforce_org_privileged_columns"() TO "anon";
GRANT ALL ON FUNCTION "public"."enforce_org_privileged_columns"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."enforce_org_privileged_columns"() TO "service_role";



GRANT ALL ON FUNCTION "public"."evaluate_pipeline_rules"("org_id_param" "uuid", "channel_type_param" "text", "channel_provider_param" "text", "message_body_param" "text", "contact_attributes_param" "jsonb", "contact_phone_param" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."evaluate_pipeline_rules"("org_id_param" "uuid", "channel_type_param" "text", "channel_provider_param" "text", "message_body_param" "text", "contact_attributes_param" "jsonb", "contact_phone_param" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."evaluate_pipeline_rules"("org_id_param" "uuid", "channel_type_param" "text", "channel_provider_param" "text", "message_body_param" "text", "contact_attributes_param" "jsonb", "contact_phone_param" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."execute_automation_immediately"("p_automation_id" "uuid", "p_org_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."execute_automation_immediately"("p_automation_id" "uuid", "p_org_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."fail_stale_boost_leads"("p_boost_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."fail_stale_boost_leads"("p_boost_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."fail_stale_campaign_messages"("p_campaign_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."fail_stale_campaign_messages"("p_campaign_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."find_or_create_conversation"("p_contact_id" "uuid", "p_channel_id" "uuid", "p_org_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."find_or_create_conversation"("p_contact_id" "uuid", "p_channel_id" "uuid", "p_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."find_or_create_conversation"("p_contact_id" "uuid", "p_channel_id" "uuid", "p_org_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."find_user_by_email"("p_email" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."find_user_by_email"("p_email" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."find_user_by_email_crmecoup"("target_email" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."find_user_by_email_crmecoup"("target_email" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."find_user_by_email_crmecoup"("target_email" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."fn_channels_quota_decrement"() TO "anon";
GRANT ALL ON FUNCTION "public"."fn_channels_quota_decrement"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."fn_channels_quota_decrement"() TO "service_role";



GRANT ALL ON FUNCTION "public"."fn_contacts_quota_decrement"() TO "anon";
GRANT ALL ON FUNCTION "public"."fn_contacts_quota_decrement"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."fn_contacts_quota_decrement"() TO "service_role";



GRANT ALL ON FUNCTION "public"."fn_increment_unread_count"() TO "anon";
GRANT ALL ON FUNCTION "public"."fn_increment_unread_count"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."fn_increment_unread_count"() TO "service_role";



GRANT ALL ON FUNCTION "public"."fn_message_unread_undelete"() TO "anon";
GRANT ALL ON FUNCTION "public"."fn_message_unread_undelete"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."fn_message_unread_undelete"() TO "service_role";



GRANT ALL ON FUNCTION "public"."fn_pipeline_single_default"() TO "anon";
GRANT ALL ON FUNCTION "public"."fn_pipeline_single_default"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."fn_pipeline_single_default"() TO "service_role";



GRANT ALL ON FUNCTION "public"."get_active_automations_by_trigger"("p_org_id" "uuid", "p_trigger_type" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."get_active_automations_by_trigger"("p_org_id" "uuid", "p_trigger_type" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_active_automations_by_trigger"("p_org_id" "uuid", "p_trigger_type" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_admin_mrr_timeseries"("p_months" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_admin_mrr_timeseries"("p_months" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_admin_mrr_timeseries"("p_months" integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."get_all_organization_stats"() TO "anon";
GRANT ALL ON FUNCTION "public"."get_all_organization_stats"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_all_organization_stats"() TO "service_role";



GRANT ALL ON TABLE "public"."conversations_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."conversations_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."conversations_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."handover_logs_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."handover_logs_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."handover_logs_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."memberships_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."memberships_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."memberships_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."organizations_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."organizations_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."organizations_crmecoup" TO "service_role";



GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."v_attendance_metrics" TO "anon";
GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."v_attendance_metrics" TO "authenticated";
GRANT ALL ON TABLE "public"."v_attendance_metrics" TO "service_role";



GRANT ALL ON FUNCTION "public"."get_attendance_metrics"("p_org_id" "uuid", "p_days" integer) TO "anon";
GRANT ALL ON FUNCTION "public"."get_attendance_metrics"("p_org_id" "uuid", "p_days" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_attendance_metrics"("p_org_id" "uuid", "p_days" integer) TO "service_role";



GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."v_attendant_workload" TO "anon";
GRANT ALL ON TABLE "public"."v_attendant_workload" TO "authenticated";
GRANT ALL ON TABLE "public"."v_attendant_workload" TO "service_role";



GRANT ALL ON FUNCTION "public"."get_attendant_workload"("p_org_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."get_attendant_workload"("p_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_attendant_workload"("p_org_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_automation_daily_stats"("p_automation_id" "uuid", "p_days" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_automation_daily_stats"("p_automation_id" "uuid", "p_days" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_automation_daily_stats"("p_automation_id" "uuid", "p_days" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_automation_full_data"("p_automation_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_automation_full_data"("p_automation_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_automation_full_data"("p_automation_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."get_campaign_contacts"("campaign_id_param" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."get_campaign_contacts"("campaign_id_param" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_campaign_contacts"("campaign_id_param" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_campaign_recipients"("p_campaign_id" "uuid", "p_limit" integer, "p_cursor_created_at" timestamp with time zone, "p_cursor_id" "uuid", "p_status" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_campaign_recipients"("p_campaign_id" "uuid", "p_limit" integer, "p_cursor_created_at" timestamp with time zone, "p_cursor_id" "uuid", "p_status" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_campaign_recipients"("p_campaign_id" "uuid", "p_limit" integer, "p_cursor_created_at" timestamp with time zone, "p_cursor_id" "uuid", "p_status" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_contact_facets"("p_org_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_contact_facets"("p_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_contact_facets"("p_org_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_conversation_counts"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_conversation_counts"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_conversation_counts"() TO "service_role";



GRANT ALL ON FUNCTION "public"."get_conversation_last_messages"("p_conversation_ids" "uuid"[]) TO "anon";
GRANT ALL ON FUNCTION "public"."get_conversation_last_messages"("p_conversation_ids" "uuid"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_conversation_last_messages"("p_conversation_ids" "uuid"[]) TO "service_role";



GRANT ALL ON FUNCTION "public"."get_current_org_id"() TO "anon";
GRANT ALL ON FUNCTION "public"."get_current_org_id"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_current_org_id"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_messages_ready_to_send"("p_limit" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_messages_ready_to_send"("p_limit" integer) TO "service_role";



GRANT ALL ON TABLE "public"."ai_conversation_history_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."ai_conversation_history_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_conversation_history_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."campaigns_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."campaigns_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."campaigns_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."contacts_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."contacts_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."contacts_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."deals_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."deals_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."deals_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."rate_limit_counters_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."rate_limit_counters_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."rate_limit_counters_crmecoup" TO "service_role";



GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."v_org_usage_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."v_org_usage_crmecoup" TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_org_usage"("p_org_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_org_usage"("p_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_org_usage"("p_org_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."get_organization_stats"("p_org_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."get_organization_stats"("p_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_organization_stats"("p_org_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."get_overdue_tasks"("p_org_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."get_overdue_tasks"("p_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_overdue_tasks"("p_org_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."get_pending_handover_conversations"("p_org_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."get_pending_handover_conversations"("p_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_pending_handover_conversations"("p_org_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."get_recent_executions"("p_org_id" "uuid", "p_limit" integer) TO "anon";
GRANT ALL ON FUNCTION "public"."get_recent_executions"("p_org_id" "uuid", "p_limit" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_recent_executions"("p_org_id" "uuid", "p_limit" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_sla_metrics"("p_org_id" "uuid", "p_since" timestamp with time zone, "p_until" timestamp with time zone, "p_assignee_id" "uuid", "p_channel_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_sla_metrics"("p_org_id" "uuid", "p_since" timestamp with time zone, "p_until" timestamp with time zone, "p_assignee_id" "uuid", "p_channel_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_sla_metrics"("p_org_id" "uuid", "p_since" timestamp with time zone, "p_until" timestamp with time zone, "p_assignee_id" "uuid", "p_channel_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_unread_counts"("p_conversation_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_unread_counts"("p_conversation_ids" "uuid"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_unread_counts"("p_conversation_ids" "uuid"[]) TO "service_role";



GRANT ALL ON FUNCTION "public"."get_user_display_name_crmecoup"("user_uuid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."get_user_display_name_crmecoup"("user_uuid" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_user_display_name_crmecoup"("user_uuid" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_user_permissions_crmecoup"("user_id" "uuid", "org_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_user_permissions_crmecoup"("user_id" "uuid", "org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_user_permissions_crmecoup"("user_id" "uuid", "org_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."gin_extract_query_trgm"("text", "internal", smallint, "internal", "internal", "internal", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gin_extract_query_trgm"("text", "internal", smallint, "internal", "internal", "internal", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gin_extract_query_trgm"("text", "internal", smallint, "internal", "internal", "internal", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gin_extract_query_trgm"("text", "internal", smallint, "internal", "internal", "internal", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gin_extract_value_trgm"("text", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gin_extract_value_trgm"("text", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gin_extract_value_trgm"("text", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gin_extract_value_trgm"("text", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gin_trgm_consistent"("internal", smallint, "text", integer, "internal", "internal", "internal", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gin_trgm_consistent"("internal", smallint, "text", integer, "internal", "internal", "internal", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gin_trgm_consistent"("internal", smallint, "text", integer, "internal", "internal", "internal", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gin_trgm_consistent"("internal", smallint, "text", integer, "internal", "internal", "internal", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gin_trgm_triconsistent"("internal", smallint, "text", integer, "internal", "internal", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gin_trgm_triconsistent"("internal", smallint, "text", integer, "internal", "internal", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gin_trgm_triconsistent"("internal", smallint, "text", integer, "internal", "internal", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gin_trgm_triconsistent"("internal", smallint, "text", integer, "internal", "internal", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_compress"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_compress"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_compress"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_compress"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_consistent"("internal", "text", smallint, "oid", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_consistent"("internal", "text", smallint, "oid", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_consistent"("internal", "text", smallint, "oid", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_consistent"("internal", "text", smallint, "oid", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_decompress"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_decompress"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_decompress"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_decompress"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_distance"("internal", "text", smallint, "oid", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_distance"("internal", "text", smallint, "oid", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_distance"("internal", "text", smallint, "oid", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_distance"("internal", "text", smallint, "oid", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_options"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_options"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_options"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_options"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_penalty"("internal", "internal", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_penalty"("internal", "internal", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_penalty"("internal", "internal", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_penalty"("internal", "internal", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_picksplit"("internal", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_picksplit"("internal", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_picksplit"("internal", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_picksplit"("internal", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_same"("public"."gtrgm", "public"."gtrgm", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_same"("public"."gtrgm", "public"."gtrgm", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_same"("public"."gtrgm", "public"."gtrgm", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_same"("public"."gtrgm", "public"."gtrgm", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."gtrgm_union"("internal", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."gtrgm_union"("internal", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."gtrgm_union"("internal", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gtrgm_union"("internal", "internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_accum"(double precision[], "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_accum"(double precision[], "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_accum"(double precision[], "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_accum"(double precision[], "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_add"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_add"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_add"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_add"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_avg"(double precision[]) TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_avg"(double precision[]) TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_avg"(double precision[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_avg"(double precision[]) TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_cmp"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_cmp"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_cmp"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_cmp"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_combine"(double precision[], double precision[]) TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_combine"(double precision[], double precision[]) TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_combine"(double precision[], double precision[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_combine"(double precision[], double precision[]) TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_concat"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_concat"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_concat"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_concat"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_eq"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_eq"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_eq"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_eq"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_ge"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_ge"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_ge"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_ge"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_gt"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_gt"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_gt"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_gt"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_l2_squared_distance"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_l2_squared_distance"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_l2_squared_distance"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_l2_squared_distance"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_le"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_le"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_le"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_le"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_lt"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_lt"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_lt"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_lt"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_mul"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_mul"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_mul"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_mul"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_ne"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_ne"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_ne"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_ne"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_negative_inner_product"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_negative_inner_product"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_negative_inner_product"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_negative_inner_product"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_spherical_distance"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_spherical_distance"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_spherical_distance"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_spherical_distance"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."halfvec_sub"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."halfvec_sub"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."halfvec_sub"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."halfvec_sub"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."hamming_distance"(bit, bit) TO "postgres";
GRANT ALL ON FUNCTION "public"."hamming_distance"(bit, bit) TO "anon";
GRANT ALL ON FUNCTION "public"."hamming_distance"(bit, bit) TO "authenticated";
GRANT ALL ON FUNCTION "public"."hamming_distance"(bit, bit) TO "service_role";



GRANT ALL ON FUNCTION "public"."handle_new_organization_crm"() TO "anon";
GRANT ALL ON FUNCTION "public"."handle_new_organization_crm"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."handle_new_organization_crm"() TO "service_role";



GRANT ALL ON FUNCTION "public"."handle_new_user_ecoup"() TO "anon";
GRANT ALL ON FUNCTION "public"."handle_new_user_ecoup"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."handle_new_user_ecoup"() TO "service_role";



GRANT ALL ON FUNCTION "public"."has_role_ecoup"("_user_id" "uuid", "_role" "public"."app_role_ecoup") TO "anon";
GRANT ALL ON FUNCTION "public"."has_role_ecoup"("_user_id" "uuid", "_role" "public"."app_role_ecoup") TO "authenticated";
GRANT ALL ON FUNCTION "public"."has_role_ecoup"("_user_id" "uuid", "_role" "public"."app_role_ecoup") TO "service_role";



GRANT ALL ON FUNCTION "public"."hnsw_bit_support"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."hnsw_bit_support"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."hnsw_bit_support"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."hnsw_bit_support"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."hnsw_halfvec_support"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."hnsw_halfvec_support"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."hnsw_halfvec_support"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."hnsw_halfvec_support"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."hnsw_sparsevec_support"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."hnsw_sparsevec_support"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."hnsw_sparsevec_support"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."hnsw_sparsevec_support"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."hnswhandler"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."hnswhandler"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."hnswhandler"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."hnswhandler"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."import_contacts_batch"("rows" "jsonb") TO "anon";
GRANT ALL ON FUNCTION "public"."import_contacts_batch"("rows" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."import_contacts_batch"("rows" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."import_contacts_batch_v2"("rows" "jsonb", "p_strategy" "text", "p_dedup_key" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."import_contacts_batch_v2"("rows" "jsonb", "p_strategy" "text", "p_dedup_key" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."import_contacts_batch_v2"("rows" "jsonb", "p_strategy" "text", "p_dedup_key" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."increment_automation_stats"("p_automation_id" "uuid", "p_success" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."increment_automation_stats"("p_automation_id" "uuid", "p_success" boolean) TO "service_role";



REVOKE ALL ON FUNCTION "public"."increment_custom_tool_execution"("p_org_id" "uuid", "p_tool_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."increment_custom_tool_execution"("p_org_id" "uuid", "p_tool_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."increment_template_usage"("p_template_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."increment_template_usage"("p_template_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."increment_template_usage"("p_template_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."increment_tool_execution"("p_org_id" "uuid", "p_tool_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."increment_tool_execution"("p_org_id" "uuid", "p_tool_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."increment_tool_execution"("p_org_id" "uuid", "p_tool_name" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."inner_product"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."inner_product"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."inner_product"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."inner_product"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."inner_product"("public"."sparsevec", "public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."inner_product"("public"."sparsevec", "public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."inner_product"("public"."sparsevec", "public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."inner_product"("public"."sparsevec", "public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."inner_product"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."inner_product"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."inner_product"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."inner_product"("public"."vector", "public"."vector") TO "service_role";



REVOKE ALL ON FUNCTION "public"."invoke_wacl_refresh_tokens"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."invoke_wacl_refresh_tokens"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."invoke_wacl_retry_failed_events"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."invoke_wacl_retry_failed_events"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."invoke_wacl_templates_sync_cron"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."invoke_wacl_templates_sync_cron"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_phone_suppressed"("p_org_id" "uuid", "p_phone" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_phone_suppressed"("p_org_id" "uuid", "p_phone" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."is_super_admin_crmecoup"("user_id_param" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."is_super_admin_crmecoup"("user_id_param" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_super_admin_crmecoup"("user_id_param" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."is_within_business_hours"("p_org_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."is_within_business_hours"("p_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_within_business_hours"("p_org_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."ivfflat_bit_support"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."ivfflat_bit_support"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."ivfflat_bit_support"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."ivfflat_bit_support"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."ivfflat_halfvec_support"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."ivfflat_halfvec_support"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."ivfflat_halfvec_support"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."ivfflat_halfvec_support"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."ivfflathandler"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."ivfflathandler"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."ivfflathandler"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."ivfflathandler"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."jaccard_distance"(bit, bit) TO "postgres";
GRANT ALL ON FUNCTION "public"."jaccard_distance"(bit, bit) TO "anon";
GRANT ALL ON FUNCTION "public"."jaccard_distance"(bit, bit) TO "authenticated";
GRANT ALL ON FUNCTION "public"."jaccard_distance"(bit, bit) TO "service_role";



GRANT ALL ON FUNCTION "public"."l1_distance"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."l1_distance"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."l1_distance"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."l1_distance"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."l1_distance"("public"."sparsevec", "public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."l1_distance"("public"."sparsevec", "public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."l1_distance"("public"."sparsevec", "public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."l1_distance"("public"."sparsevec", "public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."l1_distance"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."l1_distance"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."l1_distance"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."l1_distance"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."l2_distance"("public"."halfvec", "public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."l2_distance"("public"."halfvec", "public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."l2_distance"("public"."halfvec", "public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."l2_distance"("public"."halfvec", "public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."l2_distance"("public"."sparsevec", "public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."l2_distance"("public"."sparsevec", "public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."l2_distance"("public"."sparsevec", "public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."l2_distance"("public"."sparsevec", "public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."l2_distance"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."l2_distance"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."l2_distance"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."l2_distance"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."l2_norm"("public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."l2_norm"("public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."l2_norm"("public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."l2_norm"("public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."l2_norm"("public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."l2_norm"("public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."l2_norm"("public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."l2_norm"("public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."l2_normalize"("public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."l2_normalize"("public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."l2_normalize"("public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."l2_normalize"("public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."l2_normalize"("public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."l2_normalize"("public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."l2_normalize"("public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."l2_normalize"("public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."l2_normalize"("public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."l2_normalize"("public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."l2_normalize"("public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."l2_normalize"("public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."list_agents"("p_org_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."list_agents"("p_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."list_agents"("p_org_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."list_conversations_page"("p_status" "text", "p_channel_id" "uuid", "p_assignee" "text", "p_read" "text", "p_waiting" boolean, "p_priority" "text", "p_tag_ids" "uuid"[], "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_cursor_ts" timestamp with time zone, "p_cursor_id" "uuid", "p_limit" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."list_conversations_page"("p_status" "text", "p_channel_id" "uuid", "p_assignee" "text", "p_read" "text", "p_waiting" boolean, "p_priority" "text", "p_tag_ids" "uuid"[], "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_cursor_ts" timestamp with time zone, "p_cursor_id" "uuid", "p_limit" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."list_conversations_page"("p_status" "text", "p_channel_id" "uuid", "p_assignee" "text", "p_read" "text", "p_waiting" boolean, "p_priority" "text", "p_tag_ids" "uuid"[], "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_cursor_ts" timestamp with time zone, "p_cursor_id" "uuid", "p_limit" integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."list_super_admins_crmecoup"() TO "anon";
GRANT ALL ON FUNCTION "public"."list_super_admins_crmecoup"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."list_super_admins_crmecoup"() TO "service_role";



GRANT ALL ON FUNCTION "public"."lock_user_role_scope_crmecoup"() TO "anon";
GRANT ALL ON FUNCTION "public"."lock_user_role_scope_crmecoup"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."lock_user_role_scope_crmecoup"() TO "service_role";



GRANT ALL ON FUNCTION "public"."log_admin_action"("action_param" "text", "resource_type_param" "text", "resource_id_param" "uuid", "old_value_param" "jsonb", "new_value_param" "jsonb", "metadata_param" "jsonb", "p_target_org_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."log_admin_action"("action_param" "text", "resource_type_param" "text", "resource_id_param" "uuid", "old_value_param" "jsonb", "new_value_param" "jsonb", "metadata_param" "jsonb", "p_target_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."log_admin_action"("action_param" "text", "resource_type_param" "text", "resource_id_param" "uuid", "old_value_param" "jsonb", "new_value_param" "jsonb", "metadata_param" "jsonb", "p_target_org_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."log_ai_tools_change"() TO "anon";
GRANT ALL ON FUNCTION "public"."log_ai_tools_change"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."log_ai_tools_change"() TO "service_role";



GRANT ALL ON FUNCTION "public"."log_automation_created"() TO "anon";
GRANT ALL ON FUNCTION "public"."log_automation_created"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."log_automation_created"() TO "service_role";



GRANT ALL ON FUNCTION "public"."log_automation_toggled"() TO "anon";
GRANT ALL ON FUNCTION "public"."log_automation_toggled"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."log_automation_toggled"() TO "service_role";



GRANT ALL ON FUNCTION "public"."log_campaign_created"() TO "anon";
GRANT ALL ON FUNCTION "public"."log_campaign_created"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."log_campaign_created"() TO "service_role";



GRANT ALL ON FUNCTION "public"."log_contact_created"() TO "anon";
GRANT ALL ON FUNCTION "public"."log_contact_created"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."log_contact_created"() TO "service_role";



GRANT ALL ON FUNCTION "public"."log_conversation_created"() TO "anon";
GRANT ALL ON FUNCTION "public"."log_conversation_created"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."log_conversation_created"() TO "service_role";



GRANT ALL ON FUNCTION "public"."log_deal_created"() TO "anon";
GRANT ALL ON FUNCTION "public"."log_deal_created"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."log_deal_created"() TO "service_role";



GRANT ALL ON FUNCTION "public"."log_deal_moved"() TO "anon";
GRANT ALL ON FUNCTION "public"."log_deal_moved"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."log_deal_moved"() TO "service_role";



GRANT ALL ON FUNCTION "public"."log_handover_changes"() TO "anon";
GRANT ALL ON FUNCTION "public"."log_handover_changes"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."log_handover_changes"() TO "service_role";



GRANT ALL ON FUNCTION "public"."manage_automation_cron_lifecycle"() TO "anon";
GRANT ALL ON FUNCTION "public"."manage_automation_cron_lifecycle"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."manage_automation_cron_lifecycle"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."mark_conversation_read"("p_conversation_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."mark_conversation_read"("p_conversation_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."mark_conversation_read"("p_conversation_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."mark_first_attendant_message"() TO "anon";
GRANT ALL ON FUNCTION "public"."mark_first_attendant_message"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."mark_first_attendant_message"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."mark_message_as_failed"("p_scheduled_message_id" "uuid", "p_error_message" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."mark_message_as_failed"("p_scheduled_message_id" "uuid", "p_error_message" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."mark_message_as_sent"("p_scheduled_message_id" "uuid", "p_message_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."mark_message_as_sent"("p_scheduled_message_id" "uuid", "p_message_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."merge_contacts"("p_org_id" "uuid", "p_keep_id" "uuid", "p_remove_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."merge_contacts"("p_org_id" "uuid", "p_keep_id" "uuid", "p_remove_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."merge_contacts"("p_org_id" "uuid", "p_keep_id" "uuid", "p_remove_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."normalize_phone_e164"("p_raw" "text", "p_default_ddi" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."normalize_phone_e164"("p_raw" "text", "p_default_ddi" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."normalize_phone_e164"("p_raw" "text", "p_default_ddi" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."org_feature_enabled"("p_org_id" "uuid", "p_key" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."org_feature_enabled"("p_org_id" "uuid", "p_key" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."org_feature_enabled"("p_org_id" "uuid", "p_key" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."pause_ai_on_human_outbound"() TO "anon";
GRANT ALL ON FUNCTION "public"."pause_ai_on_human_outbound"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."pause_ai_on_human_outbound"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."process_graceful_cancellations"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."process_graceful_cancellations"() TO "service_role";



GRANT ALL ON FUNCTION "public"."process_message_template"("template" "text", "contact_data" "jsonb") TO "anon";
GRANT ALL ON FUNCTION "public"."process_message_template"("template" "text", "contact_data" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."process_message_template"("template" "text", "contact_data" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."publish_automation_draft"("p_automation_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."publish_automation_draft"("p_automation_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."publish_automation_draft"("p_automation_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."purge_ai_tools_change_log_cron"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."purge_ai_tools_change_log_cron"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."purge_assignment_log_old"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."purge_assignment_log_old"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."reassign_stale_conversations"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reassign_stale_conversations"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."recalculate_reseller_subscriptions"("p_window_days" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."recalculate_reseller_subscriptions"("p_window_days" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."recalculate_storage_bytes"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."recalculate_storage_bytes"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."record_automation_contact_run"("p_org_id" "uuid", "p_automation_id" "uuid", "p_contact_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."record_automation_contact_run"("p_org_id" "uuid", "p_automation_id" "uuid", "p_contact_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."record_automation_contact_run"("p_org_id" "uuid", "p_automation_id" "uuid", "p_contact_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."recount_boost_progress"("p_boost_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."recount_boost_progress"("p_boost_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."reevaluate_pipeline_rules_on_message"() TO "anon";
GRANT ALL ON FUNCTION "public"."reevaluate_pipeline_rules_on_message"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."reevaluate_pipeline_rules_on_message"() TO "service_role";



GRANT ALL ON FUNCTION "public"."replace_template_variables"("p_template_content" "text", "p_variables" "jsonb") TO "anon";
GRANT ALL ON FUNCTION "public"."replace_template_variables"("p_template_content" "text", "p_variables" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."replace_template_variables"("p_template_content" "text", "p_variables" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."reprocess_real_messages_automation"("p_org_id" "uuid", "p_limit" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reprocess_real_messages_automation"("p_org_id" "uuid", "p_limit" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."request_handover_to_human"("p_conversation_id" "uuid", "p_reason" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."request_handover_to_human"("p_conversation_id" "uuid", "p_reason" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."request_handover_to_human"("p_conversation_id" "uuid", "p_reason" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."resolve_agent_config"("p_org_id" "uuid", "p_agent_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."resolve_agent_config"("p_org_id" "uuid", "p_agent_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."resolve_agent_config"("p_org_id" "uuid", "p_agent_name" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."resolve_agent_tools"("p_org_id" "uuid", "p_agent_name" "text", "p_enabled_tools" "text"[]) TO "anon";
GRANT ALL ON FUNCTION "public"."resolve_agent_tools"("p_org_id" "uuid", "p_agent_name" "text", "p_enabled_tools" "text"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."resolve_agent_tools"("p_org_id" "uuid", "p_agent_name" "text", "p_enabled_tools" "text"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."resolve_api_key"("p_key_hash" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."resolve_api_key"("p_key_hash" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."resume_ai_conversation"("p_conversation_id" "uuid", "p_user_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."resume_ai_conversation"("p_conversation_id" "uuid", "p_user_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."resume_ai_conversation"("p_conversation_id" "uuid", "p_user_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."resume_paused_executions"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."resume_paused_executions"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."retry_failed_boost_leads"("p_boost_id" "uuid", "p_max_attempts" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."retry_failed_boost_leads"("p_boost_id" "uuid", "p_max_attempts" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."retry_failed_campaign_messages"("p_campaign_id" "uuid", "p_max_attempts" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."retry_failed_campaign_messages"("p_campaign_id" "uuid", "p_max_attempts" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."retry_stuck_executions"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."retry_stuck_executions"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."return_to_ai"("p_conversation_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."return_to_ai"("p_conversation_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."return_to_ai"("p_conversation_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."revert_automation_version"("p_automation_id" "uuid", "p_version" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."revert_automation_version"("p_automation_id" "uuid", "p_version" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."revert_automation_version"("p_automation_id" "uuid", "p_version" integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."rmp_set_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."rmp_set_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."rmp_set_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."role_permission_manageable_crmecoup"("p_role_id" "uuid", "p_uid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."role_permission_manageable_crmecoup"("p_role_id" "uuid", "p_uid" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."role_permission_manageable_crmecoup"("p_role_id" "uuid", "p_uid" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."role_permission_visible_crmecoup"("p_role_id" "uuid", "p_uid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."role_permission_visible_crmecoup"("p_role_id" "uuid", "p_uid" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."role_permission_visible_crmecoup"("p_role_id" "uuid", "p_uid" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."schedule_automation_cron"("p_automation_id" "uuid", "p_cron" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."schedule_automation_cron"("p_automation_id" "uuid", "p_cron" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."search_contacts"("p_org_id" "uuid", "p_search" "text", "p_limit" integer, "p_offset" integer, "p_tag_ids" "uuid"[], "p_source" "text", "p_created_after" timestamp with time zone, "p_created_before" timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."search_contacts"("p_org_id" "uuid", "p_search" "text", "p_limit" integer, "p_offset" integer, "p_tag_ids" "uuid"[], "p_source" "text", "p_created_after" timestamp with time zone, "p_created_before" timestamp with time zone) TO "authenticated";
GRANT ALL ON FUNCTION "public"."search_contacts"("p_org_id" "uuid", "p_search" "text", "p_limit" integer, "p_offset" integer, "p_tag_ids" "uuid"[], "p_source" "text", "p_created_after" timestamp with time zone, "p_created_before" timestamp with time zone) TO "service_role";



REVOKE ALL ON FUNCTION "public"."search_conversations"("p_query" "text", "p_channel_id" "uuid", "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_limit" integer, "p_offset" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."search_conversations"("p_query" "text", "p_channel_id" "uuid", "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_limit" integer, "p_offset" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."search_conversations"("p_query" "text", "p_channel_id" "uuid", "p_date_from" timestamp with time zone, "p_date_to" timestamp with time zone, "p_limit" integer, "p_offset" integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."search_knowledge_base"("query_embedding" "public"."vector", "match_threshold" double precision, "match_count" integer, "filter_org_id" "uuid", "filter_embedding_model" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."search_knowledge_base"("query_embedding" "public"."vector", "match_threshold" double precision, "match_count" integer, "filter_org_id" "uuid", "filter_embedding_model" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."search_knowledge_base"("query_embedding" "public"."vector", "match_threshold" double precision, "match_count" integer, "filter_org_id" "uuid", "filter_embedding_model" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."set_current_org_id"("org_id_param" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."set_current_org_id"("org_id_param" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_current_org_id"("org_id_param" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."set_limit"(real) TO "postgres";
GRANT ALL ON FUNCTION "public"."set_limit"(real) TO "anon";
GRANT ALL ON FUNCTION "public"."set_limit"(real) TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_limit"(real) TO "service_role";



GRANT ALL ON FUNCTION "public"."set_task_completed_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_task_completed_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_task_completed_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."setup_initial_crm_data"("org_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."setup_initial_crm_data"("org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."setup_initial_crm_data"("org_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."show_limit"() TO "postgres";
GRANT ALL ON FUNCTION "public"."show_limit"() TO "anon";
GRANT ALL ON FUNCTION "public"."show_limit"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."show_limit"() TO "service_role";



GRANT ALL ON FUNCTION "public"."show_trgm"("text") TO "postgres";
GRANT ALL ON FUNCTION "public"."show_trgm"("text") TO "anon";
GRANT ALL ON FUNCTION "public"."show_trgm"("text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."show_trgm"("text") TO "service_role";



GRANT ALL ON FUNCTION "public"."similarity"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."similarity"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."similarity"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."similarity"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."similarity_dist"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."similarity_dist"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."similarity_dist"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."similarity_dist"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."similarity_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."similarity_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."similarity_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."similarity_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_cmp"("public"."sparsevec", "public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_cmp"("public"."sparsevec", "public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_cmp"("public"."sparsevec", "public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_cmp"("public"."sparsevec", "public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_eq"("public"."sparsevec", "public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_eq"("public"."sparsevec", "public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_eq"("public"."sparsevec", "public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_eq"("public"."sparsevec", "public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_ge"("public"."sparsevec", "public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_ge"("public"."sparsevec", "public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_ge"("public"."sparsevec", "public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_ge"("public"."sparsevec", "public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_gt"("public"."sparsevec", "public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_gt"("public"."sparsevec", "public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_gt"("public"."sparsevec", "public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_gt"("public"."sparsevec", "public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_l2_squared_distance"("public"."sparsevec", "public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_l2_squared_distance"("public"."sparsevec", "public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_l2_squared_distance"("public"."sparsevec", "public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_l2_squared_distance"("public"."sparsevec", "public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_le"("public"."sparsevec", "public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_le"("public"."sparsevec", "public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_le"("public"."sparsevec", "public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_le"("public"."sparsevec", "public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_lt"("public"."sparsevec", "public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_lt"("public"."sparsevec", "public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_lt"("public"."sparsevec", "public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_lt"("public"."sparsevec", "public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_ne"("public"."sparsevec", "public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_ne"("public"."sparsevec", "public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_ne"("public"."sparsevec", "public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_ne"("public"."sparsevec", "public"."sparsevec") TO "service_role";



GRANT ALL ON FUNCTION "public"."sparsevec_negative_inner_product"("public"."sparsevec", "public"."sparsevec") TO "postgres";
GRANT ALL ON FUNCTION "public"."sparsevec_negative_inner_product"("public"."sparsevec", "public"."sparsevec") TO "anon";
GRANT ALL ON FUNCTION "public"."sparsevec_negative_inner_product"("public"."sparsevec", "public"."sparsevec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."sparsevec_negative_inner_product"("public"."sparsevec", "public"."sparsevec") TO "service_role";



REVOKE ALL ON FUNCTION "public"."start_automation_draft"("p_automation_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."start_automation_draft"("p_automation_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."start_automation_draft"("p_automation_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."strict_word_similarity"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."strict_word_similarity"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."strict_word_similarity"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."strict_word_similarity"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."strict_word_similarity_commutator_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_commutator_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_commutator_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_commutator_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_commutator_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_commutator_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_commutator_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_commutator_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_dist_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."strict_word_similarity_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."strict_word_similarity_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."subvector"("public"."halfvec", integer, integer) TO "postgres";
GRANT ALL ON FUNCTION "public"."subvector"("public"."halfvec", integer, integer) TO "anon";
GRANT ALL ON FUNCTION "public"."subvector"("public"."halfvec", integer, integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."subvector"("public"."halfvec", integer, integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."subvector"("public"."vector", integer, integer) TO "postgres";
GRANT ALL ON FUNCTION "public"."subvector"("public"."vector", integer, integer) TO "anon";
GRANT ALL ON FUNCTION "public"."subvector"("public"."vector", integer, integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."subvector"("public"."vector", integer, integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."suspend_overdue_resellers"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."suspend_overdue_resellers"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."test_new_message_trigger"("p_org_id" "uuid", "p_contact_id" "uuid", "p_conversation_id" "uuid", "p_message_body" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."test_new_message_trigger"("p_org_id" "uuid", "p_contact_id" "uuid", "p_conversation_id" "uuid", "p_message_body" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."tg_webhook_contacts"() TO "anon";
GRANT ALL ON FUNCTION "public"."tg_webhook_contacts"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."tg_webhook_contacts"() TO "service_role";



GRANT ALL ON FUNCTION "public"."tg_webhook_conversations"() TO "anon";
GRANT ALL ON FUNCTION "public"."tg_webhook_conversations"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."tg_webhook_conversations"() TO "service_role";



GRANT ALL ON FUNCTION "public"."tg_webhook_deals"() TO "anon";
GRANT ALL ON FUNCTION "public"."tg_webhook_deals"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."tg_webhook_deals"() TO "service_role";



GRANT ALL ON FUNCTION "public"."tg_webhook_messages"() TO "anon";
GRANT ALL ON FUNCTION "public"."tg_webhook_messages"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."tg_webhook_messages"() TO "service_role";



GRANT ALL ON FUNCTION "public"."touch_ai_tool_org_overrides_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."touch_ai_tool_org_overrides_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."touch_ai_tool_org_overrides_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."trg_fn_conversation_resolved_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."trg_fn_conversation_resolved_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trg_fn_conversation_resolved_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."trg_fn_messages_sla_tracking"() TO "anon";
GRANT ALL ON FUNCTION "public"."trg_fn_messages_sla_tracking"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trg_fn_messages_sla_tracking"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."trigger_automation"("p_trigger_type" "text", "p_org_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."trigger_automation"("p_trigger_type" "text", "p_org_id" "uuid", "p_trigger_data" "jsonb", "p_context" "jsonb") TO "service_role";



GRANT ALL ON FUNCTION "public"."trigger_automation_on_deal_stage_change"() TO "anon";
GRANT ALL ON FUNCTION "public"."trigger_automation_on_deal_stage_change"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trigger_automation_on_deal_stage_change"() TO "service_role";



GRANT ALL ON FUNCTION "public"."trigger_automation_on_new_contact"() TO "anon";
GRANT ALL ON FUNCTION "public"."trigger_automation_on_new_contact"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trigger_automation_on_new_contact"() TO "service_role";



GRANT ALL ON FUNCTION "public"."trigger_automation_on_new_message"() TO "anon";
GRANT ALL ON FUNCTION "public"."trigger_automation_on_new_message"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trigger_automation_on_new_message"() TO "service_role";



GRANT ALL ON FUNCTION "public"."trigger_automation_on_tag_added"() TO "anon";
GRANT ALL ON FUNCTION "public"."trigger_automation_on_tag_added"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trigger_automation_on_tag_added"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."trigger_automation_webhook"("p_webhook_id" "uuid", "p_payload" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."trigger_automation_webhook"("p_webhook_id" "uuid", "p_payload" "jsonb") TO "service_role";



GRANT ALL ON FUNCTION "public"."trigger_on_handover_request"() TO "anon";
GRANT ALL ON FUNCTION "public"."trigger_on_handover_request"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trigger_on_handover_request"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."trigger_scheduled_messages"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."trigger_scheduled_messages"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trigger_scheduled_messages"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."try_advisory_lock_message"("p_key" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."try_advisory_lock_message"("p_key" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."try_advisory_lock_message"("p_key" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."try_advisory_lock_message"("p_key" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."try_complete_campaign"("p_campaign_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."try_complete_campaign"("p_campaign_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."unschedule_automation_cron"("p_automation_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."unschedule_automation_cron"("p_automation_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."unsnooze_due_conversations"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."unsnooze_due_conversations"() TO "service_role";



GRANT ALL ON FUNCTION "public"."update_ai_agent_nodes_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."update_ai_agent_nodes_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_ai_agent_nodes_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."update_automation_execution_stats"("p_automation_id" "uuid", "p_success" boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."update_automation_execution_stats"("p_automation_id" "uuid", "p_success" boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_automation_execution_stats"("p_automation_id" "uuid", "p_success" boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."update_campaign_stats"("campaign_id_param" "uuid", "stat_type" "text", "increment" integer) TO "anon";
GRANT ALL ON FUNCTION "public"."update_campaign_stats"("campaign_id_param" "uuid", "stat_type" "text", "increment" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_campaign_stats"("campaign_id_param" "uuid", "stat_type" "text", "increment" integer) TO "service_role";



GRANT ALL ON FUNCTION "public"."update_conversation_last_inbound"() TO "anon";
GRANT ALL ON FUNCTION "public"."update_conversation_last_inbound"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_conversation_last_inbound"() TO "service_role";



GRANT ALL ON FUNCTION "public"."update_deal_on_new_message"() TO "anon";
GRANT ALL ON FUNCTION "public"."update_deal_on_new_message"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_deal_on_new_message"() TO "service_role";



GRANT ALL ON FUNCTION "public"."update_profiles_crmecoup_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."update_profiles_crmecoup_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_profiles_crmecoup_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."update_sync_history_meta_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."update_sync_history_meta_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_sync_history_meta_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."update_updated_at_column"() TO "anon";
GRANT ALL ON FUNCTION "public"."update_updated_at_column"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_updated_at_column"() TO "service_role";



GRANT ALL ON FUNCTION "public"."update_updated_at_column_crmecoup"() TO "anon";
GRANT ALL ON FUNCTION "public"."update_updated_at_column_crmecoup"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_updated_at_column_crmecoup"() TO "service_role";



GRANT ALL ON FUNCTION "public"."update_updated_at_column_ecoup"() TO "anon";
GRANT ALL ON FUNCTION "public"."update_updated_at_column_ecoup"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_updated_at_column_ecoup"() TO "service_role";



GRANT ALL ON FUNCTION "public"."user_has_org_access_crmecoup"("user_id" "uuid", "org_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."user_has_org_access_crmecoup"("user_id" "uuid", "org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."user_has_org_access_crmecoup"("user_id" "uuid", "org_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."user_has_org_role_crmecoup"("org_id_param" "uuid", "allowed_roles" "text"[]) TO "anon";
GRANT ALL ON FUNCTION "public"."user_has_org_role_crmecoup"("org_id_param" "uuid", "allowed_roles" "text"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."user_has_org_role_crmecoup"("org_id_param" "uuid", "allowed_roles" "text"[]) TO "service_role";



GRANT ALL ON FUNCTION "public"."user_has_permission_crmecoup"("user_id" "uuid", "org_id" "uuid", "permission_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."user_has_permission_crmecoup"("user_id" "uuid", "org_id" "uuid", "permission_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."user_has_permission_crmecoup"("user_id" "uuid", "org_id" "uuid", "permission_name" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."user_is_reseller_parent_of"("p_child_org_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."user_is_reseller_parent_of"("p_child_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."user_is_reseller_parent_of"("p_child_org_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."v_admin_reseller_mrr_monthly_refresh"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."v_admin_reseller_mrr_monthly_refresh"() TO "service_role";



GRANT ALL ON FUNCTION "public"."validate_membership_custom_role_crmecoup"() TO "anon";
GRANT ALL ON FUNCTION "public"."validate_membership_custom_role_crmecoup"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."validate_membership_custom_role_crmecoup"() TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_accum"(double precision[], "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_accum"(double precision[], "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_accum"(double precision[], "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_accum"(double precision[], "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_add"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_add"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_add"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_add"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_avg"(double precision[]) TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_avg"(double precision[]) TO "anon";
GRANT ALL ON FUNCTION "public"."vector_avg"(double precision[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_avg"(double precision[]) TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_cmp"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_cmp"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_cmp"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_cmp"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_combine"(double precision[], double precision[]) TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_combine"(double precision[], double precision[]) TO "anon";
GRANT ALL ON FUNCTION "public"."vector_combine"(double precision[], double precision[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_combine"(double precision[], double precision[]) TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_concat"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_concat"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_concat"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_concat"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_dims"("public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_dims"("public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_dims"("public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_dims"("public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_dims"("public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_dims"("public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_dims"("public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_dims"("public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_eq"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_eq"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_eq"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_eq"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_ge"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_ge"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_ge"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_ge"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_gt"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_gt"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_gt"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_gt"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_l2_squared_distance"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_l2_squared_distance"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_l2_squared_distance"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_l2_squared_distance"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_le"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_le"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_le"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_le"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_lt"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_lt"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_lt"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_lt"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_mul"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_mul"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_mul"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_mul"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_ne"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_ne"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_ne"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_ne"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_negative_inner_product"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_negative_inner_product"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_negative_inner_product"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_negative_inner_product"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_norm"("public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_norm"("public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_norm"("public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_norm"("public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_spherical_distance"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_spherical_distance"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_spherical_distance"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_spherical_distance"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."vector_sub"("public"."vector", "public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."vector_sub"("public"."vector", "public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."vector_sub"("public"."vector", "public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."vector_sub"("public"."vector", "public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."word_similarity"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."word_similarity"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."word_similarity"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."word_similarity"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."word_similarity_commutator_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."word_similarity_commutator_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."word_similarity_commutator_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."word_similarity_commutator_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."word_similarity_dist_commutator_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."word_similarity_dist_commutator_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."word_similarity_dist_commutator_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."word_similarity_dist_commutator_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."word_similarity_dist_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."word_similarity_dist_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."word_similarity_dist_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."word_similarity_dist_op"("text", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."word_similarity_op"("text", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."word_similarity_op"("text", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."word_similarity_op"("text", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."word_similarity_op"("text", "text") TO "service_role";












GRANT ALL ON FUNCTION "public"."avg"("public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."avg"("public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."avg"("public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."avg"("public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."avg"("public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."avg"("public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."avg"("public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."avg"("public"."vector") TO "service_role";



GRANT ALL ON FUNCTION "public"."sum"("public"."halfvec") TO "postgres";
GRANT ALL ON FUNCTION "public"."sum"("public"."halfvec") TO "anon";
GRANT ALL ON FUNCTION "public"."sum"("public"."halfvec") TO "authenticated";
GRANT ALL ON FUNCTION "public"."sum"("public"."halfvec") TO "service_role";



GRANT ALL ON FUNCTION "public"."sum"("public"."vector") TO "postgres";
GRANT ALL ON FUNCTION "public"."sum"("public"."vector") TO "anon";
GRANT ALL ON FUNCTION "public"."sum"("public"."vector") TO "authenticated";
GRANT ALL ON FUNCTION "public"."sum"("public"."vector") TO "service_role";















GRANT ALL ON TABLE "public"."activities_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."activities_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."activities_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."activity_types_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."activity_types_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."activity_types_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."admin_audit_log_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."admin_audit_log_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."admin_audit_log_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."ai_agent_inheritance_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."ai_agent_inheritance_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_agent_inheritance_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."ai_agent_nodes_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."ai_agent_nodes_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_agent_nodes_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."ai_agents_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."ai_agents_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_agents_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."ai_configurations_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."ai_configurations_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_configurations_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."ai_custom_tools_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."ai_custom_tools_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_custom_tools_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."ai_execution_logs_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."ai_execution_logs_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_execution_logs_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."ai_function_calls_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."ai_function_calls_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_function_calls_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."ai_tool_executions_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."ai_tool_executions_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_tool_executions_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."ai_tool_org_overrides_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."ai_tool_org_overrides_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_tool_org_overrides_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."ai_tools_change_log_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."ai_tools_change_log_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_tools_change_log_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."ai_tools_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."ai_tools_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."ai_tools_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."api_credentials_meta" TO "anon";
GRANT ALL ON TABLE "public"."api_credentials_meta" TO "authenticated";
GRANT ALL ON TABLE "public"."api_credentials_meta" TO "service_role";



GRANT ALL ON TABLE "public"."api_keys_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."api_keys_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."api_keys_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."app_config_internal" TO "anon";
GRANT ALL ON TABLE "public"."app_config_internal" TO "authenticated";
GRANT ALL ON TABLE "public"."app_config_internal" TO "service_role";



GRANT ALL ON TABLE "public"."asaas_subaccount_webhooks_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."asaas_subaccount_webhooks_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."asaas_subaccount_webhooks_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."asaas_webhook_events_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."asaas_webhook_events_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."asaas_webhook_events_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."assignment_log_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."assignment_log_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."assignment_log_crmecoup" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."audit_log_crmecoup" TO "service_role";



GRANT ALL ON SEQUENCE "public"."audit_log_crmecoup_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."audit_log_crmecoup_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."audit_log_crmecoup_id_seq" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup_202604" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup_202604" TO "authenticated";
GRANT ALL ON TABLE "public"."audit_log_crmecoup_202604" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup_202605" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup_202605" TO "authenticated";
GRANT ALL ON TABLE "public"."audit_log_crmecoup_202605" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup_202606" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup_202606" TO "authenticated";
GRANT ALL ON TABLE "public"."audit_log_crmecoup_202606" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup_202607" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup_202607" TO "authenticated";
GRANT ALL ON TABLE "public"."audit_log_crmecoup_202607" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup_202608" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup_202608" TO "authenticated";
GRANT ALL ON TABLE "public"."audit_log_crmecoup_202608" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup_202609" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE "public"."audit_log_crmecoup_202609" TO "authenticated";
GRANT ALL ON TABLE "public"."audit_log_crmecoup_202609" TO "service_role";



GRANT ALL ON TABLE "public"."automation_contact_runs_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."automation_contact_runs_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."automation_contact_runs_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."automation_draft_edges_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."automation_draft_edges_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."automation_draft_edges_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."automation_draft_nodes_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."automation_draft_nodes_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."automation_draft_nodes_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."automation_edges_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."automation_edges_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."automation_edges_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."automation_executions_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."automation_executions_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."automation_executions_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."automation_node_executions_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."automation_node_executions_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."automation_node_executions_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."automation_nodes_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."automation_nodes_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."automation_nodes_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."automation_templates_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."automation_templates_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."automation_templates_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."automation_versions_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."automation_versions_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."automation_versions_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."automations_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."automations_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."automations_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."boosts_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."boosts_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."boosts_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."campaign_filters_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."campaign_filters_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."campaign_filters_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."campaign_stats_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."campaign_stats_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."campaign_stats_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."channels_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."channels_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."channels_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."client_payments_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."client_payments_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."client_payments_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."clientes" TO "anon";
GRANT ALL ON TABLE "public"."clientes" TO "authenticated";
GRANT ALL ON TABLE "public"."clientes" TO "service_role";



GRANT ALL ON TABLE "public"."clientes_chatwoot_uazapi" TO "anon";
GRANT ALL ON TABLE "public"."clientes_chatwoot_uazapi" TO "authenticated";
GRANT ALL ON TABLE "public"."clientes_chatwoot_uazapi" TO "service_role";



GRANT ALL ON TABLE "public"."contact_tags_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."contact_tags_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."contact_tags_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."conversation_reads_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."conversation_reads_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."conversation_reads_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."conversation_sla_config_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."conversation_sla_config_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."conversation_sla_config_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."conversation_tags_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."conversation_tags_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."conversation_tags_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."conversation_views_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."conversation_views_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."conversation_views_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."crm_activities_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."crm_activities_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."crm_activities_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."crm_rules_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."crm_rules_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."crm_rules_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."csat_responses_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."csat_responses_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."csat_responses_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."custom_ai_tools_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."custom_ai_tools_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."custom_ai_tools_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."custom_fields_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."custom_fields_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."custom_fields_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."custom_tool_executions_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."custom_tool_executions_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."custom_tool_executions_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."deal_attachments_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."deal_attachments_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."deal_attachments_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."deal_products_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."deal_products_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."deal_products_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."deal_tags_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."deal_tags_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."deal_tags_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."departments_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."departments_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."departments_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."discount_rules_ecoup" TO "anon";
GRANT ALL ON TABLE "public"."discount_rules_ecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."discount_rules_ecoup" TO "service_role";



GRANT ALL ON TABLE "public"."export_jobs_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."export_jobs_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."export_jobs_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."gupshup_templates_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."gupshup_templates_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."gupshup_templates_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."gupshup_webhook_events_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."gupshup_webhook_events_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."gupshup_webhook_events_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."interactions_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."interactions_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."interactions_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."knowledge_base_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."knowledge_base_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."knowledge_base_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."lists_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."lists_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."lists_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."loss_reasons_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."loss_reasons_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."loss_reasons_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."macros_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."macros_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."macros_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."message_templates_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."message_templates_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."message_templates_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."metricas_criativos_meta" TO "anon";
GRANT ALL ON TABLE "public"."metricas_criativos_meta" TO "authenticated";
GRANT ALL ON TABLE "public"."metricas_criativos_meta" TO "service_role";



GRANT ALL ON TABLE "public"."metricas_google_ads" TO "anon";
GRANT ALL ON TABLE "public"."metricas_google_ads" TO "authenticated";
GRANT ALL ON TABLE "public"."metricas_google_ads" TO "service_role";



GRANT ALL ON TABLE "public"."metricas_meta_ads" TO "anon";
GRANT ALL ON TABLE "public"."metricas_meta_ads" TO "authenticated";
GRANT ALL ON TABLE "public"."metricas_meta_ads" TO "service_role";



GRANT ALL ON TABLE "public"."org_webhooks_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."org_webhooks_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."org_webhooks_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."pipelines_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."pipelines_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."pipelines_crmecoup" TO "service_role";



GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."organization_stats_view" TO "anon";
GRANT ALL ON TABLE "public"."organization_stats_view" TO "authenticated";
GRANT ALL ON TABLE "public"."organization_stats_view" TO "service_role";



GRANT ALL ON TABLE "public"."pedidos_donvicente" TO "anon";
GRANT ALL ON TABLE "public"."pedidos_donvicente" TO "authenticated";
GRANT ALL ON TABLE "public"."pedidos_donvicente" TO "service_role";



GRANT ALL ON TABLE "public"."permissions_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."permissions_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."permissions_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."pipeline_rules_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."pipeline_rules_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."pipeline_rules_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."plans_ecoup" TO "anon";
GRANT ALL ON TABLE "public"."plans_ecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."plans_ecoup" TO "service_role";



GRANT ALL ON TABLE "public"."products_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."products_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."products_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."profiles_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."profiles_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."profiles_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."profiles_ecoup" TO "anon";
GRANT ALL ON TABLE "public"."profiles_ecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."profiles_ecoup" TO "service_role";



GRANT ALL ON TABLE "public"."proposal_items_ecoup" TO "anon";
GRANT ALL ON TABLE "public"."proposal_items_ecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."proposal_items_ecoup" TO "service_role";



GRANT ALL ON TABLE "public"."proposals_ecoup" TO "anon";
GRANT ALL ON TABLE "public"."proposals_ecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."proposals_ecoup" TO "service_role";



GRANT ALL ON TABLE "public"."quota_warnings_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."quota_warnings_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."quota_warnings_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."reseller_impersonation_log_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."reseller_impersonation_log_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."reseller_impersonation_log_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."reseller_master_payments_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."reseller_master_payments_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."reseller_master_payments_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."reseller_signup_intents_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."reseller_signup_intents_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."reseller_signup_intents_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."role_permissions_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."role_permissions_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."role_permissions_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."scheduled_messages_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."scheduled_messages_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."scheduled_messages_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."scraping_instagram_post" TO "anon";
GRANT ALL ON TABLE "public"."scraping_instagram_post" TO "authenticated";
GRANT ALL ON TABLE "public"."scraping_instagram_post" TO "service_role";



GRANT ALL ON TABLE "public"."services_ecoup" TO "anon";
GRANT ALL ON TABLE "public"."services_ecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."services_ecoup" TO "service_role";



GRANT ALL ON TABLE "public"."sla_policies_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."sla_policies_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."sla_policies_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."stages_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."stages_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."stages_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."super_admins_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."super_admins_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."super_admins_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."suppression_list_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."suppression_list_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."suppression_list_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."sync_control_meta" TO "anon";
GRANT ALL ON TABLE "public"."sync_control_meta" TO "authenticated";
GRANT ALL ON TABLE "public"."sync_control_meta" TO "service_role";



GRANT ALL ON TABLE "public"."sync_history_meta" TO "anon";
GRANT ALL ON TABLE "public"."sync_history_meta" TO "authenticated";
GRANT ALL ON TABLE "public"."sync_history_meta" TO "service_role";



GRANT ALL ON TABLE "public"."tags_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."tags_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."tags_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."tasks_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."tasks_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."tasks_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."uazapi_webhook_events_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."uazapi_webhook_events_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."uazapi_webhook_events_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."usage_counters_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."usage_counters_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."usage_counters_crmecoup" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."user_context_crmecoup" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."user_context_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."user_context_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."user_permissions_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."user_permissions_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."user_permissions_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."user_roles_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."user_roles_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."user_roles_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."user_roles_ecoup" TO "anon";
GRANT ALL ON TABLE "public"."user_roles_ecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."user_roles_ecoup" TO "service_role";



GRANT ALL ON TABLE "public"."v_admin_reseller_mrr_monthly" TO "service_role";



GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."v_ai_conversations" TO "anon";
GRANT ALL ON TABLE "public"."v_ai_conversations" TO "authenticated";
GRANT ALL ON TABLE "public"."v_ai_conversations" TO "service_role";



GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."v_delayed_messages" TO "anon";
GRANT ALL ON TABLE "public"."v_delayed_messages" TO "authenticated";
GRANT ALL ON TABLE "public"."v_delayed_messages" TO "service_role";



GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."v_manual_conversations" TO "anon";
GRANT ALL ON TABLE "public"."v_manual_conversations" TO "authenticated";
GRANT ALL ON TABLE "public"."v_manual_conversations" TO "service_role";



GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."v_tasks_pending" TO "anon";
GRANT ALL ON TABLE "public"."v_tasks_pending" TO "authenticated";
GRANT ALL ON TABLE "public"."v_tasks_pending" TO "service_role";



GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE "public"."v_unified_dispatch_queue" TO "anon";
GRANT ALL ON TABLE "public"."v_unified_dispatch_queue" TO "authenticated";
GRANT ALL ON TABLE "public"."v_unified_dispatch_queue" TO "service_role";



GRANT ALL ON TABLE "public"."whatsapp_cloud_templates_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."whatsapp_cloud_templates_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."whatsapp_cloud_templates_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."whatsapp_cloud_webhook_events_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."whatsapp_cloud_webhook_events_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."whatsapp_cloud_webhook_events_crmecoup" TO "service_role";



GRANT ALL ON TABLE "public"."working_hours_crmecoup" TO "anon";
GRANT ALL ON TABLE "public"."working_hours_crmecoup" TO "authenticated";
GRANT ALL ON TABLE "public"."working_hours_crmecoup" TO "service_role";









ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";































