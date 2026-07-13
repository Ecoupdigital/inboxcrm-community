-- PERF-03 (Fase 79): facets de contatos (contagens + fontes distintas) server-side,
-- para a pagina Contatos nao precisar baixar TODOS os contatos so para stats/filtro.
-- Espelha o padrao do search_contacts: SECURITY DEFINER + checagem manual de acesso +
-- filtro por p_org_id (escopa pela org ATUAL, nao por toda a visibilidade RLS — senao
-- super_admins veriam a contagem de todas as orgs, divergindo da lista paginada).
DROP FUNCTION IF EXISTS public.get_contact_facets();

CREATE OR REPLACE FUNCTION public.get_contact_facets(p_org_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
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

REVOKE ALL ON FUNCTION public.get_contact_facets(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_contact_facets(uuid) TO authenticated;
