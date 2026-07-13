-- create_api_key RPC (gen_random_bytes/digest em extensions). Ver 20260613222300.
CREATE OR REPLACE FUNCTION public.create_api_key(p_org_id uuid, p_name text)
 RETURNS TABLE(api_key text, key_prefix text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_key text; v_prefix text; v_hash text;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  v_key := 'sk_' || encode(extensions.gen_random_bytes(24), 'hex');
  v_prefix := substr(v_key,1,11);
  v_hash := encode(extensions.digest(v_key,'sha256'),'hex');
  INSERT INTO api_keys_crmecoup(org_id,name,key_prefix,key_hash,created_by) VALUES(p_org_id,p_name,v_prefix,v_hash,auth.uid());
  RETURN QUERY SELECT v_key, v_prefix;
END; $function$

;
REVOKE EXECUTE ON FUNCTION create_api_key(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION create_api_key(uuid,text) TO authenticated, service_role;
