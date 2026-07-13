-- Migration: Adicionar Permissões de Campanhas
-- Description: Adiciona permissões de campanhas ao sistema e as associa aos roles existentes
-- Date: 2025-01-20

-- =======================
-- 1. INSERIR PERMISSÕES DE CAMPANHAS
-- =======================

-- Inserir permissões de campanhas
INSERT INTO public.permissions_crmecoup (name, display_name, description, category) VALUES
-- Campanhas
('campaigns.view', 'Visualizar Campanhas', 'Pode visualizar campanhas de marketing', 'campaigns'),
('campaigns.create', 'Criar Campanhas', 'Pode criar novas campanhas de marketing', 'campaigns'),
('campaigns.edit', 'Editar Campanhas', 'Pode editar campanhas existentes', 'campaigns'),
('campaigns.delete', 'Excluir Campanhas', 'Pode excluir campanhas permanentemente', 'campaigns'),
('campaigns.send', 'Enviar Campanhas', 'Pode iniciar e enviar campanhas', 'campaigns'),
('campaigns.pause', 'Pausar Campanhas', 'Pode pausar campanhas em execução', 'campaigns'),
('campaigns.resume', 'Retomar Campanhas', 'Pode retomar campanhas pausadas', 'campaigns'),
('campaigns.stats', 'Ver Estatísticas', 'Pode visualizar estatísticas de campanhas', 'campaigns')
ON CONFLICT (name) DO NOTHING;

-- =======================
-- 2. ASSOCIAR PERMISSÕES AOS ROLES EXISTENTES
-- =======================

-- Administrador: Todas as permissões de campanhas
INSERT INTO public.role_permissions_crmecoup (role_id, permission_id)
SELECT 
    r.id,
    p.id
FROM user_roles_crmecoup r
CROSS JOIN permissions_crmecoup p
WHERE r.name = 'administrator'
AND p.category = 'campaigns'
ON CONFLICT DO NOTHING;

-- Agente Completo: Todas as permissões de campanhas exceto delete
INSERT INTO public.role_permissions_crmecoup (role_id, permission_id)
SELECT 
    r.id,
    p.id
FROM user_roles_crmecoup r
CROSS JOIN permissions_crmecoup p
WHERE r.name = 'agent_full'
AND p.category = 'campaigns'
AND p.name != 'campaigns.delete'
ON CONFLICT DO NOTHING;

-- Agente Básico: Apenas visualização e estatísticas
INSERT INTO public.role_permissions_crmecoup (role_id, permission_id)
SELECT 
    r.id,
    p.id
FROM user_roles_crmecoup r
CROSS JOIN permissions_crmecoup p
WHERE r.name = 'agent_basic'
AND p.name IN ('campaigns.view', 'campaigns.stats')
ON CONFLICT DO NOTHING;

-- Visualizador: Apenas visualização
INSERT INTO public.role_permissions_crmecoup (role_id, permission_id)
SELECT 
    r.id,
    p.id
FROM user_roles_crmecoup r
CROSS JOIN permissions_crmecoup p
WHERE r.name = 'viewer'
AND p.name IN ('campaigns.view', 'campaigns.stats')
ON CONFLICT DO NOTHING;

-- =======================
-- 3. COMENTÁRIOS
-- =======================

COMMENT ON TABLE campaigns_crmecoup IS 'Sistema de campanhas de marketing com envio em massa e delay configurável';
COMMENT ON TABLE campaign_messages_crmecoup IS 'Mensagens individuais de cada campanha com status de envio';
COMMENT ON TABLE campaign_filters_crmecoup IS 'Filtros para seleção de contatos em campanhas (deals, tags, custom)';
COMMENT ON TABLE campaign_stats_crmecoup IS 'Estatísticas detalhadas de campanhas por data/hora';
