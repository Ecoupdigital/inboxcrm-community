-- Fase 74-08: draft/publish (versionamento) de automações, atrás de feature flag.
-- Arquitetura de menor blast-radius: o EXECUTOR não muda (sempre lê automation_nodes/edges
-- = versão ATIVA). O draft vive em tabelas-espelho. Publish = swap atômico (RPC transacional).
-- Aditiva e backward-compat: has_draft=false por padrão.

ALTER TABLE automations_crmecoup
  ADD COLUMN IF NOT EXISTS has_draft BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS active_version INTEGER NOT NULL DEFAULT 1;

-- Espelho do grafo em rascunho (mesma estrutura das tabelas ativas).
CREATE TABLE IF NOT EXISTS automation_draft_nodes_crmecoup (LIKE automation_nodes_crmecoup INCLUDING DEFAULTS);
CREATE TABLE IF NOT EXISTS automation_draft_edges_crmecoup (LIKE automation_edges_crmecoup INCLUDING DEFAULTS);

-- Snapshots de versões publicadas (para rollback).
CREATE TABLE IF NOT EXISTS automation_versions_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id UUID NOT NULL REFERENCES automations_crmecoup(id) ON DELETE CASCADE,
  org_id UUID NOT NULL,
  version INTEGER NOT NULL,
  graph JSONB NOT NULL, -- { nodes:[...], edges:[...] }
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_by UUID,
  UNIQUE (automation_id, version)
);

ALTER TABLE automation_draft_nodes_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_draft_edges_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_versions_crmecoup ENABLE ROW LEVEL SECURITY;

-- RLS: mesma convenção das tabelas-base (via automation_id -> org).
DROP POLICY IF EXISTS draft_nodes_org ON automation_draft_nodes_crmecoup;
CREATE POLICY draft_nodes_org ON automation_draft_nodes_crmecoup
  USING (EXISTS (SELECT 1 FROM automations_crmecoup a WHERE a.id = automation_draft_nodes_crmecoup.automation_id AND user_has_org_access_crmecoup(auth.uid(), a.org_id)));
DROP POLICY IF EXISTS draft_edges_org ON automation_draft_edges_crmecoup;
CREATE POLICY draft_edges_org ON automation_draft_edges_crmecoup
  USING (EXISTS (SELECT 1 FROM automations_crmecoup a WHERE a.id = automation_draft_edges_crmecoup.automation_id AND user_has_org_access_crmecoup(auth.uid(), a.org_id)));
DROP POLICY IF EXISTS versions_org ON automation_versions_crmecoup;
CREATE POLICY versions_org ON automation_versions_crmecoup
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- =========================================================================
-- RPC: iniciar/recriar o draft a partir da versão ativa.
-- =========================================================================
CREATE OR REPLACE FUNCTION start_automation_draft(p_automation_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org UUID;
BEGIN
  SELECT org_id INTO v_org FROM automations_crmecoup WHERE id = p_automation_id;
  IF v_org IS NULL THEN RAISE EXCEPTION 'automation not found'; END IF;
  IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  DELETE FROM automation_draft_nodes_crmecoup WHERE automation_id = p_automation_id;
  DELETE FROM automation_draft_edges_crmecoup WHERE automation_id = p_automation_id;
  INSERT INTO automation_draft_nodes_crmecoup SELECT * FROM automation_nodes_crmecoup WHERE automation_id = p_automation_id;
  INSERT INTO automation_draft_edges_crmecoup SELECT * FROM automation_edges_crmecoup WHERE automation_id = p_automation_id;
  UPDATE automations_crmecoup SET has_draft = true WHERE id = p_automation_id;
END; $$;

-- =========================================================================
-- RPC: publicar o draft de forma ATÔMICA (transação implícita da função).
--   1. snapshot da versão ATIVA atual em automation_versions
--   2. troca automation_nodes/edges pelo conteúdo do draft (mesmos ids)
--   3. limpa draft; has_draft=false; active_version++
-- =========================================================================
CREATE OR REPLACE FUNCTION publish_automation_draft(p_automation_id UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org UUID;
  v_cur INTEGER;
  v_graph JSONB;
BEGIN
  SELECT org_id, active_version INTO v_org, v_cur FROM automations_crmecoup WHERE id = p_automation_id;
  IF v_org IS NULL THEN RAISE EXCEPTION 'automation not found'; END IF;
  IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  -- snapshot do estado ATIVO atual (para rollback) — idempotente por (automation, version)
  v_graph := jsonb_build_object(
    'nodes', COALESCE((SELECT jsonb_agg(to_jsonb(n)) FROM automation_nodes_crmecoup n WHERE n.automation_id = p_automation_id), '[]'::jsonb),
    'edges', COALESCE((SELECT jsonb_agg(to_jsonb(e)) FROM automation_edges_crmecoup e WHERE e.automation_id = p_automation_id), '[]'::jsonb)
  );
  INSERT INTO automation_versions_crmecoup (automation_id, org_id, version, graph)
  VALUES (p_automation_id, v_org, v_cur, v_graph)
  ON CONFLICT (automation_id, version) DO UPDATE SET graph = EXCLUDED.graph, published_at = now();

  -- swap: ativo <- draft (mesmos ids preservam as referências das edges)
  DELETE FROM automation_edges_crmecoup WHERE automation_id = p_automation_id;
  DELETE FROM automation_nodes_crmecoup WHERE automation_id = p_automation_id;
  INSERT INTO automation_nodes_crmecoup SELECT * FROM automation_draft_nodes_crmecoup WHERE automation_id = p_automation_id;
  INSERT INTO automation_edges_crmecoup SELECT * FROM automation_draft_edges_crmecoup WHERE automation_id = p_automation_id;

  DELETE FROM automation_draft_nodes_crmecoup WHERE automation_id = p_automation_id;
  DELETE FROM automation_draft_edges_crmecoup WHERE automation_id = p_automation_id;

  UPDATE automations_crmecoup SET has_draft = false, active_version = v_cur + 1 WHERE id = p_automation_id;
  RETURN v_cur + 1;
END; $$;

-- =========================================================================
-- RPC: reverter para uma versão publicada (restaura graph -> tabelas ativas).
-- =========================================================================
CREATE OR REPLACE FUNCTION revert_automation_version(p_automation_id UUID, p_version INTEGER)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_graph JSONB; v_org UUID;
BEGIN
  SELECT org_id INTO v_org FROM automations_crmecoup WHERE id = p_automation_id;
  IF v_org IS NULL THEN RAISE EXCEPTION 'automation not found'; END IF;
  IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  SELECT graph INTO v_graph FROM automation_versions_crmecoup
    WHERE automation_id = p_automation_id AND version = p_version;
  IF v_graph IS NULL THEN RAISE EXCEPTION 'version % not found', p_version; END IF;

  DELETE FROM automation_edges_crmecoup WHERE automation_id = p_automation_id;
  DELETE FROM automation_nodes_crmecoup WHERE automation_id = p_automation_id;

  INSERT INTO automation_nodes_crmecoup (id, automation_id, node_type, node_subtype, label, config, position_x, position_y, created_at, updated_at)
  SELECT (n->>'id')::uuid, p_automation_id, n->>'node_type', n->>'node_subtype', n->>'label',
         COALESCE(n->'config','{}'::jsonb), (n->>'position_x')::real, (n->>'position_y')::real, now(), now()
  FROM jsonb_array_elements(COALESCE(v_graph->'nodes','[]'::jsonb)) n;

  INSERT INTO automation_edges_crmecoup (id, automation_id, source_node_id, target_node_id, source_handle, target_handle, condition_type, label, created_at)
  SELECT (e->>'id')::uuid, p_automation_id, (e->>'source_node_id')::uuid, (e->>'target_node_id')::uuid,
         e->>'source_handle', e->>'target_handle', e->>'condition_type', e->>'label', now()
  FROM jsonb_array_elements(COALESCE(v_graph->'edges','[]'::jsonb)) e;
END; $$;

REVOKE EXECUTE ON FUNCTION start_automation_draft(UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION publish_automation_draft(UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION revert_automation_version(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION start_automation_draft(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION publish_automation_draft(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION revert_automation_version(UUID, INTEGER) TO authenticated, service_role;

COMMENT ON TABLE automation_versions_crmecoup IS 'Fase 74-08: snapshots de versões publicadas para rollback.';
