-- RV-010 (onda 1, follow-up): RLS das 2 tabelas novas usava get_current_org_id() (depende da
-- session var app.current_org_id). Padrão hardened do projeto (migrations 20260428000001 /
-- 20260430000000) é user_has_org_access_crmecoup(auth.uid(), org_id), que checa membership real
-- — defense-in-depth contra session var stale/forjada ou membership revogada.
-- Aditivo e backward-compat: mesmas tabelas, mesmas operações, predicado mais estrito-correto.

-- conversation_reads: mantém o escopo "só o próprio registro do usuário" (user_id = auth.uid()).
DROP POLICY IF EXISTS conv_reads_self ON public.conversation_reads_crmecoup;
CREATE POLICY conv_reads_self ON public.conversation_reads_crmecoup
  FOR ALL
  USING (public.user_has_org_access_crmecoup(auth.uid(), org_id) AND user_id = auth.uid())
  WITH CHECK (public.user_has_org_access_crmecoup(auth.uid(), org_id) AND user_id = auth.uid());

-- uazapi_webhook_events: leitura por membros da org.
DROP POLICY IF EXISTS webhook_events_org_read ON public.uazapi_webhook_events_crmecoup;
CREATE POLICY webhook_events_org_read ON public.uazapi_webhook_events_crmecoup
  FOR SELECT
  USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));
