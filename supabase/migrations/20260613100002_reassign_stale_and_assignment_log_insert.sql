-- Fase 68-02: GESTAO-19 + GESTAO-13
-- 1) reassign_stale_conversations: Caso A agora usa COALESCE(last_attendant_message_at, updated_at)
--    Remove o IS NOT NULL check que excluia conversas sem nenhuma resposta do atendente
-- 2) assignment_log INSERT policy para authenticated users

-- ============================================================
-- 1) Recriar reassign_stale_conversations com COALESCE no Caso A
-- ============================================================
CREATE OR REPLACE FUNCTION public.reassign_stale_conversations()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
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

-- ============================================================
-- 2) RLS INSERT policy para assignment_log_crmecoup
-- ============================================================
DROP POLICY IF EXISTS assignment_log_insert ON public.assignment_log_crmecoup;
CREATE POLICY assignment_log_insert ON public.assignment_log_crmecoup
  FOR INSERT TO authenticated
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));
