-- RLS policies pra super_admin gerenciar outros super_admins.
-- Sem essas policies, painel /admin/super-admins falhava com:
-- "new row violates row-level security policy for table super_admins_crmecoup"
-- ao tentar INSERT, e SELECT/UPDATE limitado a propria linha.

-- Permite super_admin ativo ler todos os super admins
DROP POLICY IF EXISTS "Super admins can view all" ON super_admins_crmecoup;
CREATE POLICY "Super admins can view all"
  ON super_admins_crmecoup
  FOR SELECT
  USING (is_super_admin_crmecoup(auth.uid()));

-- Permite super_admin ativo inserir novos super admins
DROP POLICY IF EXISTS "Super admins can insert" ON super_admins_crmecoup;
CREATE POLICY "Super admins can insert"
  ON super_admins_crmecoup
  FOR INSERT
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- Permite super_admin ativo atualizar qualquer super admin (toggle active/notes)
DROP POLICY IF EXISTS "Super admins can update all" ON super_admins_crmecoup;
CREATE POLICY "Super admins can update all"
  ON super_admins_crmecoup
  FOR UPDATE
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- Permite super_admin ativo deletar super admins
DROP POLICY IF EXISTS "Super admins can delete" ON super_admins_crmecoup;
CREATE POLICY "Super admins can delete"
  ON super_admins_crmecoup
  FOR DELETE
  USING (is_super_admin_crmecoup(auth.uid()));
