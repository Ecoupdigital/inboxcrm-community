-- =====================================================================
-- Fase 60: Cargos customizados por organização (#28 A8/P1, #48 B9/P3)
-- Causa-raiz E (cargos/permissões sem teto de tenant).
-- Origem: auditoria epic #17 — docs/audit/RELATORIO-CACA-BUGS-2026-06-01.md
--
-- PROBLEMA:
--   user_roles_crmecoup e role_permissions_crmecoup eram GLOBAIS (sem org_id).
--   #28: policy de escrita usava (SELECT org_id ... LIMIT 1) arbitrário →
--        admin da org A apagava/renomeava cargo da org B; FK SET NULL zerava
--        o cargo de membros de outra org.
--   #48: role_permissions_crmecoup só tinha policy de SELECT; escrita negada →
--        admin não-super-admin criava cargo "vazio" e dava erro no meio.
--
-- CONTEXTO PROD (verificado 2026-06-02): 0 cargos custom (só 4 system roles,
--   nenhum custom_role_id em uso). NÃO há backfill ambíguo — migração limpa.
--
-- HARDENING (review adversarial multi-agente pré-deploy, 7 must-fix):
--   F1 role_permissions SELECT era USING(true) (vazava mapa role→perm de TODAS
--      as orgs); trocado por SELECT escopado via helper SECURITY DEFINER.
--   F2 user_has_permission_crmecoup nunca conferia o org do custom role →
--      write cross-tenant + leak por stale-link; patch com guarda de org.
--   F3 branch legacy juntava user_roles por NOME sem is_system → custom role
--      "administrator" herdava permissões do system role; patch + CHECK de
--      nomes reservados.
--   F4 is_system era nullable (NULL escapava do CHECK e dos índices parciais);
--      SET NOT NULL.
--   F5 sem carve-out super_admin nas write policies → staff EcoUp tomava 403;
--      policies *_super_admin pareadas (padrão Fase 21).
--   F6 org_id mutável permitia re-parentear cargo A→B; trigger de imutabilidade.
--   F7 (frontend) !inner escondia cargo com 0 permissões — corrigido no hook.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- F4. is_system NOT NULL (antes do CHECK/índices, senão NULL escapa)
-- ---------------------------------------------------------------------
ALTER TABLE public.user_roles_crmecoup ALTER COLUMN is_system SET DEFAULT false;
UPDATE public.user_roles_crmecoup SET is_system = false WHERE is_system IS NULL;
ALTER TABLE public.user_roles_crmecoup ALTER COLUMN is_system SET NOT NULL;

-- ---------------------------------------------------------------------
-- 1. Coluna org_id
--    NULL  = cargo de sistema (global, compartilhado por todas as orgs)
--    setado = cargo customizado, pertence a UMA org
--    ON DELETE CASCADE: apagar a org apaga seus cargos custom.
-- ---------------------------------------------------------------------
ALTER TABLE public.user_roles_crmecoup
  ADD COLUMN IF NOT EXISTS org_id uuid
  REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE;

UPDATE public.user_roles_crmecoup SET org_id = NULL WHERE is_system = true;

-- ---------------------------------------------------------------------
-- 2. Invariantes + unicidade por escopo
-- ---------------------------------------------------------------------
-- system role NUNCA tem org_id; custom role SEMPRE tem.
ALTER TABLE public.user_roles_crmecoup
  DROP CONSTRAINT IF EXISTS user_roles_org_scope_chk;
ALTER TABLE public.user_roles_crmecoup
  ADD CONSTRAINT user_roles_org_scope_chk
  CHECK (
    (is_system = true  AND org_id IS NULL) OR
    (is_system = false AND org_id IS NOT NULL)
  );

-- F3b. custom role não pode reusar nome reservado de system role (defesa extra
-- contra resolução por nome no branch legacy).
ALTER TABLE public.user_roles_crmecoup
  DROP CONSTRAINT IF EXISTS user_roles_reserved_name_chk;
ALTER TABLE public.user_roles_crmecoup
  ADD CONSTRAINT user_roles_reserved_name_chk
  CHECK (
    is_system = true OR
    lower(name) NOT IN ('administrator','agent_full','agent_basic','viewer','owner','admin','agent','member','reseller_admin')
  );

-- UNIQUE(name) global impedia 2 orgs de terem cargos de mesmo nome.
-- Troca por: nome único entre system; nome único POR org entre custom.
ALTER TABLE public.user_roles_crmecoup
  DROP CONSTRAINT IF EXISTS user_roles_crmecoup_name_key;

DROP INDEX IF EXISTS public.uq_user_roles_system_name;
CREATE UNIQUE INDEX uq_user_roles_system_name
  ON public.user_roles_crmecoup (name) WHERE is_system = true;

DROP INDEX IF EXISTS public.uq_user_roles_org_name;
CREATE UNIQUE INDEX uq_user_roles_org_name
  ON public.user_roles_crmecoup (org_id, name) WHERE is_system = false;

CREATE INDEX IF NOT EXISTS idx_user_roles_org_id
  ON public.user_roles_crmecoup (org_id) WHERE org_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- 3. Helpers SECURITY DEFINER (desacoplam policies da RLS de user_roles)
-- ---------------------------------------------------------------------
-- Visibilidade de role_permissions: system world-readable; custom só p/ org dona.
CREATE OR REPLACE FUNCTION public.role_permission_visible_crmecoup(p_role_id uuid, p_uid uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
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

-- Gerenciamento de role_permissions: só admin (settings.users) da org dona do cargo.
CREATE OR REPLACE FUNCTION public.role_permission_manageable_crmecoup(p_role_id uuid, p_uid uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles_crmecoup r
    WHERE r.id = p_role_id
      AND r.is_system = false
      AND r.org_id IS NOT NULL
      AND public.user_has_permission_crmecoup(p_uid, r.org_id, 'settings.users')
  );
$$;

-- ---------------------------------------------------------------------
-- 4. RLS user_roles_crmecoup — escopo por org
-- ---------------------------------------------------------------------
-- Remove a policy buggada (subquery LIMIT 1 arbitrária = bug do #28).
DROP POLICY IF EXISTS "Org members can manage custom roles" ON public.user_roles_crmecoup;

-- "Anyone can view system roles" (is_system=true) já existe e permanece.

-- SELECT: membros da org enxergam os cargos custom da PRÓPRIA org
-- (user_has_org_access_crmecoup já inclui bypass de super_admin).
DROP POLICY IF EXISTS "Org members view own custom roles" ON public.user_roles_crmecoup;
CREATE POLICY "Org members view own custom roles" ON public.user_roles_crmecoup
FOR SELECT USING (
  is_system = false
  AND public.user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- WRITE (INSERT/UPDATE/DELETE): só quem tem settings.users NAQUELA org.
DROP POLICY IF EXISTS "Org admins manage own custom roles" ON public.user_roles_crmecoup;
CREATE POLICY "Org admins manage own custom roles" ON public.user_roles_crmecoup
FOR ALL USING (
  is_system = false
  AND org_id IS NOT NULL
  AND public.user_has_permission_crmecoup(auth.uid(), org_id, 'settings.users')
) WITH CHECK (
  is_system = false
  AND org_id IS NOT NULL
  AND public.user_has_permission_crmecoup(auth.uid(), org_id, 'settings.users')
);

-- F5. super_admin (staff EcoUp) gerencia cargos de qualquer org (suporte).
DROP POLICY IF EXISTS "Super admin manage user roles" ON public.user_roles_crmecoup;
CREATE POLICY "Super admin manage user roles" ON public.user_roles_crmecoup
FOR ALL USING (public.is_super_admin_crmecoup(auth.uid()))
WITH CHECK (public.is_super_admin_crmecoup(auth.uid()));

-- ---------------------------------------------------------------------
-- 5. RLS role_permissions_crmecoup — escrita escopada (fecha #48) + SELECT escopado (F1)
-- ---------------------------------------------------------------------
-- F1: a policy antiga "role_permissions_select_authenticated" (USING true)
-- vazava o mapa role→permission de TODAS as orgs. Removida.
DROP POLICY IF EXISTS "role_permissions_select_authenticated" ON public.role_permissions_crmecoup;
DROP POLICY IF EXISTS "Anyone can view role permissions" ON public.role_permissions_crmecoup;

DROP POLICY IF EXISTS "role_permissions_select_scoped" ON public.role_permissions_crmecoup;
CREATE POLICY "role_permissions_select_scoped" ON public.role_permissions_crmecoup
FOR SELECT USING (
  public.role_permission_visible_crmecoup(role_id, auth.uid())
);

DROP POLICY IF EXISTS "Org admins manage own role permissions" ON public.role_permissions_crmecoup;
CREATE POLICY "Org admins manage own role permissions" ON public.role_permissions_crmecoup
FOR ALL USING (
  public.role_permission_manageable_crmecoup(role_id, auth.uid())
) WITH CHECK (
  public.role_permission_manageable_crmecoup(role_id, auth.uid())
);

-- F5. super_admin gerencia role_permissions de qualquer org.
DROP POLICY IF EXISTS "Super admin manage role permissions" ON public.role_permissions_crmecoup;
CREATE POLICY "Super admin manage role permissions" ON public.role_permissions_crmecoup
FOR ALL USING (public.is_super_admin_crmecoup(auth.uid()))
WITH CHECK (public.is_super_admin_crmecoup(auth.uid()));

-- ---------------------------------------------------------------------
-- 6. F2 + F3a: blindar resolução de permissão contra org desalinhada
-- ---------------------------------------------------------------------
-- custom-role branch: o cargo precisa ser system OU pertencer à MESMA org da
--   membership (fecha cross-tenant write + stale-link leak).
-- legacy branch: junta user_roles só por system role (r.is_system=true), senão
--   um custom role chamado 'administrator' herdaria permissões do system.
CREATE OR REPLACE FUNCTION public.user_has_permission_crmecoup(user_id uuid, org_id uuid, permission_name text)
RETURNS boolean
LANGUAGE sql SECURITY DEFINER
AS $function$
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
$function$;

-- Mesmo hardening em get_user_permissions_crmecoup (UNIONs custom_role + legacy)
CREATE OR REPLACE FUNCTION public.get_user_permissions_crmecoup(user_id uuid, org_id uuid)
RETURNS TABLE(permission_name text, category text, granted_via text)
LANGUAGE sql SECURITY DEFINER
AS $function$
    SELECT p.name, p.category, 'super_admin'
    FROM public.permissions_crmecoup p
    WHERE is_super_admin_crmecoup(get_user_permissions_crmecoup.user_id)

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

    -- F3a: legacy só por system role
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
    AND up.granted = true;
$function$;

-- ---------------------------------------------------------------------
-- 7. Triggers defense-in-depth
-- ---------------------------------------------------------------------
-- 7a. membership.custom_role_id deve apontar p/ cargo da MESMA org (ou system).
--     RLS impede SELECT cross-org, mas FK não checa RLS.
CREATE OR REPLACE FUNCTION public.validate_membership_custom_role_crmecoup()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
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

DROP TRIGGER IF EXISTS trg_validate_membership_custom_role ON public.memberships_crmecoup;
CREATE TRIGGER trg_validate_membership_custom_role
  BEFORE INSERT OR UPDATE OF custom_role_id, org_id ON public.memberships_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.validate_membership_custom_role_crmecoup();

-- 7b. F6: org_id e is_system de cargo custom são IMUTÁVEIS (sem re-parentear).
CREATE OR REPLACE FUNCTION public.lock_user_role_scope_crmecoup()
RETURNS trigger
LANGUAGE plpgsql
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

DROP TRIGGER IF EXISTS trg_lock_user_role_scope ON public.user_roles_crmecoup;
CREATE TRIGGER trg_lock_user_role_scope
  BEFORE UPDATE ON public.user_roles_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.lock_user_role_scope_crmecoup();

COMMENT ON COLUMN public.user_roles_crmecoup.org_id IS
  'Fase 60: NULL = cargo de sistema (global); setado = cargo customizado da org. RLS escopa por este valor (imutável após criação).';

COMMIT;
