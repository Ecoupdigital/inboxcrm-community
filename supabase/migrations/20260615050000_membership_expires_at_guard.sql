-- SECURITY: protege memberships_crmecoup.expires_at contra self-extension (bypass do auto-revoke).
--
-- BUG (persistência de privilégio): o trigger enforce_membership_field_permissions bloqueava
-- self-update de is_attendant/max_concurrent_chats/attendant_channels/role por não-admin, MAS
-- esqueceu `expires_at`. O cron cleanup_expired_memberships DELETA memberships com
-- `expires_at IS NOT NULL AND expires_at < now_ms` (epoch ms). Um membro com acesso TEMPORÁRIO
-- (Fase 21: expires_at setado pelo admin/super-admin) podia, via PostgREST direto, setar o
-- próprio expires_at p/ futuro distante OU NULL → nunca revogado → acesso PERMANENTE, derrotando
-- o auto-revoke. Comprovado ao vivo: agent (não-admin) mudou o próprio expires_at.
--
-- FIX: adiciona expires_at à lista de campos protegidos do mesmo trigger (não-admin não pode
-- mudar no próprio membership). Mantém a semântica existente (admin/owner pode — mesma exceção
-- dos outros campos). Recria a função preservando a lógica atual + expires_at.

CREATE OR REPLACE FUNCTION public.enforce_membership_field_permissions()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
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
$function$;
