-- Fase 70-02: contador numérico de não-lidas por conversa, por usuário (INBOX-MEL-02)
-- NÃO altera fn_message_unread_undelete (fase 62) — coexiste.

-- 1. Coluna agregada (compat com Inbox.tsx:329 e fallback). Aditiva, default 0.
ALTER TABLE public.conversations_crmecoup
  ADD COLUMN IF NOT EXISTS unread_count integer NOT NULL DEFAULT 0;

-- 2. Tabela de leituras por usuário (per-user unread).
CREATE TABLE IF NOT EXISTS public.conversation_reads_crmecoup (
  conversation_id uuid NOT NULL REFERENCES public.conversations_crmecoup(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL,
  org_id          uuid NOT NULL,
  last_read_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_conv_reads_user ON public.conversation_reads_crmecoup (user_id, org_id);

-- RLS: usuário só vê/edita suas próprias leituras, dentro da org da sessão.
ALTER TABLE public.conversation_reads_crmecoup ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS conv_reads_self ON public.conversation_reads_crmecoup;
CREATE POLICY conv_reads_self ON public.conversation_reads_crmecoup
  FOR ALL
  USING (org_id = public.get_current_org_id() AND user_id = auth.uid())
  WITH CHECK (org_id = public.get_current_org_id() AND user_id = auth.uid());

-- 3. Trigger de incremento da coluna agregada em inbound (separado do trigger da fase 62).
CREATE OR REPLACE FUNCTION public.fn_increment_unread_count()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.direction = 'in' THEN
    UPDATE conversations_crmecoup
       SET unread_count = unread_count + 1
     WHERE id = NEW.conversation_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_increment_unread_count ON messages_crmecoup;
CREATE TRIGGER trg_increment_unread_count
AFTER INSERT ON messages_crmecoup
FOR EACH ROW
WHEN (NEW.private IS NOT TRUE AND (NEW.message_type IS NULL OR NEW.message_type = 'message'))
EXECUTE FUNCTION public.fn_increment_unread_count();

-- 4. RPC: marcar conversa lida pelo usuário atual (registra last_read_at + zera agregado).
CREATE OR REPLACE FUNCTION public.mark_conversation_read(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
GRANT EXECUTE ON FUNCTION public.mark_conversation_read(uuid) TO authenticated, service_role;

-- 5. RPC: contadores por usuário para um conjunto de conversas (usado no fetch da lista).
CREATE OR REPLACE FUNCTION public.get_unread_counts(p_conversation_ids uuid[])
RETURNS TABLE (conversation_id uuid, unread_count integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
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
GRANT EXECUTE ON FUNCTION public.get_unread_counts(uuid[]) TO authenticated, service_role;

COMMENT ON TABLE public.conversation_reads_crmecoup IS 'Fase 70-02: leitura por usuário (per-user unread). last_read_at marca quando o usuário leu a conversa.';
