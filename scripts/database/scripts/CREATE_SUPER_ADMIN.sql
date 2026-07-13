-- =====================================================
-- CRIAR SUPER ADMIN
-- =====================================================
-- INSTRUÇÕES:
-- 1. Abra o Supabase Studio (https://supabase.com/dashboard)
-- 2. Vá em "SQL Editor"
-- 3. Cole este arquivo completo
-- 4. SUBSTITUA o email abaixo pelo SEU email de usuário
-- 5. Execute (clique em "Run" ou Ctrl+Enter)
-- =====================================================

-- OPÇÃO 1: Se você JÁ tem uma conta no sistema
-- Substitua 'seu-email@exemplo.com' pelo seu email real
SELECT create_first_super_admin('seu-email@exemplo.com');

-- =====================================================
-- OPÇÃO 2: Se a função acima não existir (erro)
-- Use este método alternativo:
-- =====================================================

-- Descomentar as linhas abaixo (remover o --) se a OPÇÃO 1 não funcionar:

-- INSERT INTO super_admins_crmecoup (user_id, is_active, notes)
-- SELECT
--     id,
--     true,
--     'Super admin criado manualmente'
-- FROM auth.users
-- WHERE email = 'seu-email@exemplo.com'
-- ON CONFLICT (user_id) DO UPDATE SET is_active = true;

-- =====================================================
-- VERIFICAÇÃO: Confirmar que você é super admin
-- =====================================================

-- Ver todos os super admins cadastrados
SELECT
    sa.id,
    u.email,
    sa.is_active,
    sa.created_at
FROM super_admins_crmecoup sa
JOIN auth.users u ON sa.user_id = u.id;

-- =====================================================
-- RESULTADO ESPERADO:
-- Deve aparecer uma linha com o seu email e is_active = true
-- =====================================================
