-- ============================================
-- CRIAÇÃO DA TABELA profiles_crmecoup
-- Sistema de perfis específico para o CRM
-- ============================================

-- 1. Criar tabela de perfis
CREATE TABLE IF NOT EXISTS profiles_crmecoup (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID NOT NULL,
    org_id UUID REFERENCES organizations_crmecoup(id) ON DELETE CASCADE NOT NULL,
    
    -- Informações básicas
    nome TEXT NOT NULL,
    nome_usuario TEXT, -- Nome de usuário/apelido opcional
    email TEXT NOT NULL,
    telefone TEXT,
    cargo TEXT,
    
    -- Avatar/Foto
    avatar_url TEXT,
    
    -- Timestamps
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    
    -- Índices únicos
    UNIQUE(user_id, org_id)
);

-- 2. Criar índices para performance
CREATE INDEX IF NOT EXISTS profiles_crmecoup_user_id_idx ON profiles_crmecoup(user_id);
CREATE INDEX IF NOT EXISTS profiles_crmecoup_org_id_idx ON profiles_crmecoup(org_id);
CREATE INDEX IF NOT EXISTS profiles_crmecoup_email_idx ON profiles_crmecoup(email);

-- 3. RLS (Row Level Security)
ALTER TABLE profiles_crmecoup ENABLE ROW LEVEL SECURITY;

-- Remover políticas existentes se houver
DROP POLICY IF EXISTS "Users can view profiles from same organization" ON profiles_crmecoup;
DROP POLICY IF EXISTS "Users can update their own profile" ON profiles_crmecoup;
DROP POLICY IF EXISTS "Admins can insert profiles" ON profiles_crmecoup;
DROP POLICY IF EXISTS "Admins can delete profiles" ON profiles_crmecoup;

-- Policy: Usuários podem ver perfis da mesma organização
CREATE POLICY "Users can view profiles from same organization"
ON profiles_crmecoup FOR SELECT
USING (
    org_id IN (
        SELECT org_id 
        FROM memberships_crmecoup 
        WHERE user_id = auth.uid()
    )
);

-- Policy: Usuários podem atualizar apenas seu próprio perfil
CREATE POLICY "Users can update their own profile"
ON profiles_crmecoup FOR UPDATE
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

-- Policy: Administradores podem inserir perfis
CREATE POLICY "Admins can insert profiles"
ON profiles_crmecoup FOR INSERT
WITH CHECK (
    EXISTS (
        SELECT 1 FROM memberships_crmecoup 
        WHERE user_id = auth.uid() 
        AND role IN ('owner', 'admin')
        AND org_id = profiles_crmecoup.org_id
    )
);

-- Policy: Administradores podem deletar perfis
CREATE POLICY "Admins can delete profiles"
ON profiles_crmecoup FOR DELETE
USING (
    EXISTS (
        SELECT 1 FROM memberships_crmecoup 
        WHERE user_id = auth.uid() 
        AND role IN ('owner', 'admin')
        AND org_id = profiles_crmecoup.org_id
    )
);

-- 4. Trigger para updated_at
CREATE OR REPLACE FUNCTION update_profiles_crmecoup_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS profiles_crmecoup_updated_at ON profiles_crmecoup;
CREATE TRIGGER profiles_crmecoup_updated_at
    BEFORE UPDATE ON profiles_crmecoup
    FOR EACH ROW
    EXECUTE FUNCTION update_profiles_crmecoup_updated_at();

-- 5. Função para criar perfil automaticamente
CREATE OR REPLACE FUNCTION create_profile_crmecoup()
RETURNS TRIGGER AS $$
DECLARE
    user_org_id UUID;
    user_email TEXT;
BEGIN
    -- Buscar org_id do usuário
    SELECT org_id INTO user_org_id
    FROM memberships_crmecoup
    WHERE user_id = NEW.user_id
    LIMIT 1;
    
    -- Buscar email do usuário
    SELECT email INTO user_email
    FROM auth.users
    WHERE id = NEW.user_id;
    
    -- Criar perfil se org_id foi encontrado
    IF user_org_id IS NOT NULL THEN
        INSERT INTO profiles_crmecoup (user_id, org_id, nome, email)
        VALUES (
            NEW.user_id,
            user_org_id,
            COALESCE(user_email, 'Usuário ' || SUBSTRING(NEW.user_id::TEXT, 1, 8)),
            COALESCE(user_email, 'usuario@empresa.com')
        )
        ON CONFLICT (user_id, org_id) DO NOTHING;
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 6. Trigger para criar perfil quando membership é criado
DROP TRIGGER IF EXISTS create_profile_on_membership ON memberships_crmecoup;
CREATE TRIGGER create_profile_on_membership
    AFTER INSERT ON memberships_crmecoup
    FOR EACH ROW
    EXECUTE FUNCTION create_profile_crmecoup();

-- 7. Migrar dados existentes (criar perfis apenas para usuários que existem no auth.users)
DO $$
DECLARE
    member_record RECORD;
    user_email TEXT;
BEGIN
    FOR member_record IN 
        SELECT DISTINCT m.user_id, m.org_id
        FROM memberships_crmecoup m
        INNER JOIN auth.users au ON au.id = m.user_id  -- Apenas usuários que existem
        LEFT JOIN profiles_crmecoup p ON p.user_id = m.user_id AND p.org_id = m.org_id
        WHERE p.id IS NULL
    LOOP
        -- Buscar email do usuário
        SELECT email INTO user_email
        FROM auth.users
        WHERE id = member_record.user_id;
        
        -- Criar perfil
        INSERT INTO profiles_crmecoup (user_id, org_id, nome, email)
        VALUES (
            member_record.user_id,
            member_record.org_id,
            COALESCE(user_email, 'Usuário ' || SUBSTRING(member_record.user_id::TEXT, 1, 8)),
            COALESCE(user_email, 'usuario@empresa.com')
        )
        ON CONFLICT (user_id, org_id) DO NOTHING;
    END LOOP;
END $$;

-- 8. Comentários para documentação
COMMENT ON TABLE profiles_crmecoup IS 'Perfis de usuários específicos do sistema CRM';
COMMENT ON COLUMN profiles_crmecoup.nome IS 'Nome completo do usuário';
COMMENT ON COLUMN profiles_crmecoup.nome_usuario IS 'Nome de usuário/apelido opcional';
COMMENT ON COLUMN profiles_crmecoup.email IS 'Email do usuário';
COMMENT ON COLUMN profiles_crmecoup.telefone IS 'Telefone de contato';
COMMENT ON COLUMN profiles_crmecoup.cargo IS 'Cargo/função na empresa';
COMMENT ON COLUMN profiles_crmecoup.avatar_url IS 'URL da foto de perfil';

SELECT 'Tabela profiles_crmecoup criada com sucesso!' as status;
