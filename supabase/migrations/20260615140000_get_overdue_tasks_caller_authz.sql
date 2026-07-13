-- SECURITY: caller-auth em get_overdue_tasks (vazamento de task cross-org).
-- SECURITY DEFINER + anon, só WHERE t.org_id = p_org_id sem caller-auth → retornava title/
-- assigned_to/contact_id de tasks de QUALQUER org. Guard: user autenticado COM acesso à p_org_id.
CREATE OR REPLACE FUNCTION public.get_overdue_tasks(p_org_id uuid)
 RETURNS TABLE(id uuid, title text, due_date timestamp with time zone, assigned_to uuid, contact_id uuid, days_overdue integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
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
$function$;
