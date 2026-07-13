-- Fase 12: Macros e Custom Views

-- 1. Tabela de macros
CREATE TABLE IF NOT EXISTS macros_crmecoup (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  user_id UUID NULL,  -- NULL = macro global (org-wide)
  name TEXT NOT NULL,
  description TEXT NULL,
  actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- actions format: [{"type": "assign", "params": {"assignee_id": "..."}}, {"type": "set_status", "params": {"status": "closed"}}, {"type": "add_tag", "params": {"tag": "resolved"}}, {"type": "send_message", "params": {"body": "Obrigado!"}}]
  visibility TEXT NOT NULL DEFAULT 'personal' CHECK (visibility IN ('personal', 'shared')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_macros_org_id ON macros_crmecoup(org_id);
CREATE INDEX IF NOT EXISTS idx_macros_user_id ON macros_crmecoup(user_id) WHERE user_id IS NOT NULL;

-- RLS para macros
ALTER TABLE macros_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "macros_org_isolation" ON macros_crmecoup
  FOR ALL USING (
    org_id::text = current_setting('app.current_org_id', true)
  );

-- 2. Tabela de custom views
CREATE TABLE IF NOT EXISTS conversation_views_crmecoup (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  user_id UUID NULL,  -- NULL = view global (org-wide)
  name TEXT NOT NULL,
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- filters format: {"status": ["open","pending"], "priority": ["high","urgent"], "channel_id": "...", "assignee_id": "...", "has_deal": true}
  sort_field TEXT NULL DEFAULT 'last_message_at',
  sort_direction TEXT NULL DEFAULT 'desc',
  visibility TEXT NOT NULL DEFAULT 'personal' CHECK (visibility IN ('personal', 'shared')),
  position INTEGER NOT NULL DEFAULT 0,  -- para ordenar as abas
  icon TEXT NULL,  -- emoji ou lucide icon name
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversation_views_org_id ON conversation_views_crmecoup(org_id);
CREATE INDEX IF NOT EXISTS idx_conversation_views_user_id ON conversation_views_crmecoup(user_id) WHERE user_id IS NOT NULL;

-- RLS para views
ALTER TABLE conversation_views_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "views_org_isolation" ON conversation_views_crmecoup
  FOR ALL USING (
    org_id::text = current_setting('app.current_org_id', true)
  );

-- Comentarios
COMMENT ON TABLE macros_crmecoup IS 'Macros: acoes compostas 1-click para atendentes. Actions e um array JSONB de steps sequenciais.';
COMMENT ON TABLE conversation_views_crmecoup IS 'Views customizadas: filtros salvos como abas na lista de conversas.';
