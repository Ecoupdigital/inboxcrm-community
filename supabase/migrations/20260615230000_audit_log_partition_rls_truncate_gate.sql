-- SECURITY: fecha exposicao das particoes do audit_log_crmecoup.
--
-- audit_log_crmecoup e particionado (mensal) com RLS no parent + policies corretas (SELECT
-- org-scoped / super_admin; sem insert/update/delete pra usuarios). MAS:
--   1) A particao audit_log_crmecoup_202608 nasceu com RLS=OFF (as irmas 202604-07 tem RLS=ON).
--      Acesso DIRETO a uma particao RLS-off (SELECT * FROM audit_log_crmecoup_202608) BYPASSA as
--      policies do parent -> leitura cross-org do audit log assim que a particao receber linhas.
--   2) TRUNCATE NAO e governado por RLS. anon e authenticated tinham grant de TRUNCATE no parent E
--      em todas as particoes (default-privilege do Supabase) -> podiam TRUNCAR/destruir o audit log
--      inteiro, mesmo nas particoes RLS-on. Integridade de auditoria comprometida.
--   3) create_audit_partition (cron) so faz CREATE TABLE ... PARTITION OF; nao liga RLS nem revoga
--      TRUNCATE -> toda particao mensal nova nasce exposta (sistematico).
--
-- audit_log_crmecoup (particionado) nao e lido/escrito direto por frontend/edge (o app usa a tabela
-- SEPARADA admin_audit_log_crmecoup). E escrito so por triggers SECURITY DEFINER (owner postgres),
-- que retem privilegio. Logo ligar RLS e revogar TRUNCATE de anon/authenticated nao quebra nada.
-- SELECT/INSERT/UPDATE/DELETE seguem governados pelas policies (insert/update/delete ja bloqueados;
-- select org-scoped) -> mantidos. So TRUNCATE (que escapa RLS) e revogado.
--
-- Validado contra PROD (tx+rollback) via has_table_privilege + relrowsecurity. Limpeza legitima de
-- particoes antigas e por drop_old_audit_partitions (DROP, nao TRUNCATE; roda como postgres).

-- 1+2: liga RLS e revoga TRUNCATE em TODAS as particoes atuais (robusto: itera inhparent).
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.oid::regclass::text AS part
    FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
    WHERE i.inhparent = 'public.audit_log_crmecoup'::regclass
  LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', r.part);
    EXECUTE format('REVOKE TRUNCATE ON %s FROM anon, authenticated', r.part);
  END LOOP;
END $$;

REVOKE TRUNCATE ON public.audit_log_crmecoup FROM anon, authenticated;

-- 3: endurece a criacao de novas particoes (liga RLS + revoga TRUNCATE).
CREATE OR REPLACE FUNCTION public.create_audit_partition(p_month_start date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
