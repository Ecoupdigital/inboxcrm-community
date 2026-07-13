-- PERF (multiple_permissive_policies, jeito seguro): remove 9 policies RLS LITERALMENTE duplicadas.
--
-- Multiplas policies PERMISSIVE pro mesmo (role, comando) sao avaliadas TODAS e OR-adas pelo planner
-- (custo por linha). 8 tabelas tinham uma policy table-specific de super_admin IDENTICA a generica
-- super_admin_full_access (mesma qual is_super_admin_crmecoup(auth.uid()), mesmo cmd ALL, mesmo role,
-- mesmo withcheck), e deals tinha 2 policies SELECT identicas. Duplicata exata = OR redundante.
--
-- Dropa a redundante de cada par mantendo a canonica (super_admin_full_access generica / deals_select).
-- Verificado par a par: qual+withcheck+roles+cmd identicos -> dropar nao muda o acesso (a policy
-- mantida concede exatamente o mesmo). Validado pelo pen-test matrix (07 cross-org deny + 12 positive).

DROP POLICY IF EXISTS sub_webhooks_super_admin       ON public.asaas_subaccount_webhooks_crmecoup;
DROP POLICY IF EXISTS asaas_events_super_admin        ON public.asaas_webhook_events_crmecoup;
DROP POLICY IF EXISTS client_payments_super_admin     ON public.client_payments_crmecoup;
DROP POLICY IF EXISTS handover_logs_super_admin       ON public.handover_logs_crmecoup;
DROP POLICY IF EXISTS quota_warnings_super_admin      ON public.quota_warnings_crmecoup;
DROP POLICY IF EXISTS rimp_super_admin_all            ON public.reseller_impersonation_log_crmecoup;
DROP POLICY IF EXISTS rmp_super_admin_all             ON public.reseller_master_payments_crmecoup;
DROP POLICY IF EXISTS usage_counters_super_admin      ON public.usage_counters_crmecoup;
DROP POLICY IF EXISTS "Users can select org deals"    ON public.deals_crmecoup;
