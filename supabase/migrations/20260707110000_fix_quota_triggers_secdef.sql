-- FIX regressao: import/criacao de contatos quebrou com "permission denied for function check_org_quota"
--
-- Causa: a migration 20260615350000 (sweep de seguranca fase 76) revogou EXECUTE de
--   public.check_org_quota(uuid,text,integer) para anon/authenticated, deixando so service_role,
--   sob a premissa de que a funcao so era chamada por service_role/trigger. A premissa errou:
--   os triggers BEFORE INSERT de quota (contacts_quota_check_trigger / channels_quota_check_trigger)
--   sao SECURITY INVOKER, entao ao inserir um contato/canal como authenticated eles rodam com o
--   privilegio do authenticated e tentam chamar check_org_quota -> permission denied -> todo INSERT
--   de contato/canal por usuario autenticado falha (import de contatos rejeita 100% das linhas).
--
-- Correcao: tornar as duas funcoes de trigger SECURITY DEFINER (rodam como owner postgres, que
--   retem EXECUTE em check_org_quota). O REVOKE de authenticated em check_org_quota PERMANECE ->
--   o IDOR direto que o sweep fechou (authenticated chamar check_org_quota(<org alheia>, ...))
--   continua bloqueado. O trigger usa NEW.org_id da linha inserida, cuja RLS (WITH CHECK) ja
--   garante que a org pertence ao usuario -> nao ha como inflar quota de org alheia pelo trigger.
--   SET search_path = public evita hijack de search_path na funcao SECURITY DEFINER.
--
-- Aditiva/ACL+secdef. Sem mudanca de comportamento funcional (enforcement de quota identico).

CREATE OR REPLACE FUNCTION public.contacts_quota_check_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Envelope defensivo: check_org_quota pode levantar EXCEPTION (hard block) -- comportamento desejado
  PERFORM public.check_org_quota(NEW.org_id, 'contacts', 1);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.channels_quota_check_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.check_org_quota(NEW.org_id, 'channels', 1);
  RETURN NEW;
END;
$$;
