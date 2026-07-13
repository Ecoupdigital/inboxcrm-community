/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';
import type { 
  Permission, 
  UserRole, 
  MembershipExtended,
  PermissionName,
  PermissionCategory,
  PermissionCheck,
  CreateUserRoleData,
  UpdateUserRoleData,
  UpdateMembershipData,
  GrantPermissionData
} from '@/types/permissions';

export function usePermissions() {
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [userRoles, setUserRoles] = useState<UserRole[]>([]);
  const [members, setMembers] = useState<MembershipExtended[]>([]);
  const [currentUserPermissions, setCurrentUserPermissions] = useState<Permission[]>([]);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  // Check super admin status
  const checkSuperAdmin = async () => {
    if (!user?.id) {
      setIsSuperAdmin(false);
      return;
    }
    try {
      const { data } = await supabase
        .from('super_admins_crmecoup')
        .select('id')
        .eq('user_id', user.id)
        .eq('is_active', true)
        .maybeSingle();
      setIsSuperAdmin(!!data);
    } catch (err) {
      console.error('Error checking super admin status:', err);
      setIsSuperAdmin(false);
    }
  };

  // Carregar dados iniciais
  useEffect(() => {
    if (user?.id && currentOrganization?.id) {
      setLoading(true);
      Promise.all([
        fetchPermissions(),
        fetchUserRoles(),
        fetchMembers(),
        fetchCurrentUserPermissions(),
        checkSuperAdmin()
      ]).finally(() => setLoading(false));
    } else if (!user) {
      setPermissions([]);
      setUserRoles([]);
      setMembers([]);
      setCurrentUserPermissions([]);
      setIsSuperAdmin(false);
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, currentOrganization?.id]);

  // Buscar todas as permissões disponíveis
  const fetchPermissions = async () => {
    try {
      const { data, error } = await supabase
        .from('permissions_crmecoup')
        .select('*')
        .order('category', { ascending: true })
        .order('display_name', { ascending: true });

      if (error) throw error;
      setPermissions((data || []) as unknown as Permission[]);
    } catch (err) {
      console.error('Error fetching permissions:', err);
      setError(err instanceof Error ? err.message : 'Error fetching permissions');
    }
  };

  // Buscar todas as roles disponíveis
  const fetchUserRoles = async () => {
    if (!currentOrganization?.id) {
      setUserRoles([]);
      return;
    }
    try {
      // Fase 60 F7: left join (não !inner) — cargo custom com 0 permissões
      // continua aparecendo na lista (senão some mas ainda ocupa o nome único).
      // ISOLAMENTO MULTI-TENANT: a RLS de user_roles_crmecoup é permissiva p/
      // super_admin/usuário multi-org (vê roles custom de várias orgs). Filtra
      // app-level: roles de sistema globais (org_id NULL) + custom da org ATUAL.
      const { data, error } = await supabase
        .from('user_roles_crmecoup')
        .select(`
          *,
          role_permissions_crmecoup(
            permission_id,
            permissions_crmecoup(*)
          )
        `)
        .or(`org_id.is.null,org_id.eq.${currentOrganization.id}`)
        .order('is_system', { ascending: false })
        .order('display_name', { ascending: true });

      if (error) throw error;
      
      // Processar dados para incluir permissões
      const rolesWithPermissions = (data || []).map(role => ({
        ...role,
        permissions: role.role_permissions_crmecoup?.map((rp: any) => rp.permissions_crmecoup) || []
      }));
      
      setUserRoles(rolesWithPermissions as unknown as UserRole[]);
    } catch (err) {
      console.error('Error fetching user roles:', err);
      setError(err instanceof Error ? err.message : 'Error fetching user roles');
    }
  };

  // Buscar membros da organização
  const fetchMembers = async () => {
    if (!currentOrganization?.id) {
      setMembers([]);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('memberships_crmecoup')
        .select(`
          *,
          custom_role:user_roles_crmecoup(*)
        `)
        .eq('org_id', currentOrganization.id)
        .order('created_at', { ascending: false });

      if (error) throw error;

      // Processar dados dos membros
      const membersWithProfile = (data || []).map((member) => {
        const shortId = member.user_id.slice(0, 8);
        
        let nome = `Funcionário ${shortId}`;
        let email = `funcionario-${shortId}@empresa.com`;
        
        if (member.user_id === user?.id) {
          nome = "Você";
          email = user?.email || email;
        } else {
          switch (member.role) {
            case 'owner':
              nome = `Proprietário ${shortId}`;
              break;
            case 'admin':
              nome = `Administrador ${shortId}`;
              break;
            case 'agent':
              nome = `Agente ${shortId}`;
              break;
            case 'viewer':
              nome = `Visualizador ${shortId}`;
              break;
            default:
              nome = `Funcionário ${shortId}`;
          }
        }

        return {
          ...member,
          nome,
          email
        };
      });

      setMembers(membersWithProfile as unknown as MembershipExtended[]);
    } catch (err) {
      console.error('Error fetching members:', err);
      setError(err instanceof Error ? err.message : 'Error fetching members');
    }
  };

  // Buscar permissões do usuário atual
  const fetchCurrentUserPermissions = async () => {
    if (!user || !currentOrganization?.id) {
      setCurrentUserPermissions([]);
      return;
    }

    try {
      const { data, error } = await supabase
        .rpc('get_user_permissions_crmecoup', {
          user_id: user.id,
          org_id: currentOrganization.id
        });

      if (error) throw error;

      // Buscar detalhes das permissões
      if (data && data.length > 0) {
        const permissionNames = data.map((p: any) => p.permission_name);
        const { data: permissionDetails, error: permError } = await supabase
          .from('permissions_crmecoup')
          .select('*')
          .in('name', permissionNames);

        if (permError) throw permError;
        setCurrentUserPermissions((permissionDetails || []) as unknown as Permission[]);
      } else {
        setCurrentUserPermissions([]);
      }
    } catch (err) {
      console.error('Error fetching current user permissions:', err);
    }
  };

  // Verificar se usuário tem permissão específica
  const hasPermission = useCallback((permissionName: PermissionName): boolean => {
    if (isSuperAdmin) return true;
    return currentUserPermissions.some(p => p.name === permissionName);
  }, [currentUserPermissions, isSuperAdmin]);

  // Verificar se usuário tem qualquer uma das permissões
  const hasAnyPermission = useCallback((permissionNames: PermissionName[]): boolean => {
    if (isSuperAdmin) return true;
    return permissionNames.some(name => hasPermission(name));
  }, [hasPermission, isSuperAdmin]);

  // Verificar se usuário tem todas as permissões
  const hasAllPermissions = useCallback((permissionNames: PermissionName[]): boolean => {
    if (isSuperAdmin) return true;
    return permissionNames.every(name => hasPermission(name));
  }, [hasPermission, isSuperAdmin]);

  // Verificar se usuário pode acessar categoria
  const canAccess = useCallback((category: PermissionCategory): boolean => {
    if (isSuperAdmin) return true;
    return currentUserPermissions.some(p => p.category === category);
  }, [currentUserPermissions, isSuperAdmin]);

  // Verificar se é owner (super admins are treated as owners)
  const isOwner = useCallback((): boolean => {
    if (isSuperAdmin) return true;
    return members.some(m => m.user_id === user?.id && m.role === 'owner');
  }, [members, user, isSuperAdmin]);

  // Verificar se é admin (super admins are treated as admins)
  const isAdmin = useCallback((): boolean => {
    if (isSuperAdmin) return true;
    return members.some(m => m.user_id === user?.id && ['owner', 'admin'].includes(m.role));
  }, [members, user, isSuperAdmin]);

  // Objeto com funções de verificação de permissão
  const permissionCheck: PermissionCheck = {
    hasPermission,
    hasAnyPermission,
    hasAllPermissions,
    canAccess,
    isOwner: isOwner(),
    isAdmin: isAdmin(),
    isSuperAdmin
  };

  // Criar nova role customizada
  const createUserRole = async (data: CreateUserRoleData) => {
    try {
      setLoading(true);

      // Fase 60: cargos customizados são escopados por org. Sem org ativa não há
      // como criar (e o RLS bloquearia INSERT sem settings.users naquela org).
      if (!currentOrganization?.id) {
        throw new Error('Organização ativa não encontrada para criar a função.');
      }

      // Criar a role amarrada à org atual (escopo multi-tenant — fecha #28)
      const { data: newRole, error: roleError } = await supabase
        .from('user_roles_crmecoup')
        .insert({
          name: data.name,
          display_name: data.display_name,
          description: data.description,
          is_system: false,
          org_id: currentOrganization.id
        })
        .select()
        .single();

      if (roleError) throw roleError;

      // Associar permissões
      if (data.permission_ids.length > 0) {
        const rolePermissions = data.permission_ids.map(permissionId => ({
          role_id: newRole.id,
          permission_id: permissionId
        }));

        const { error: permError } = await supabase
          .from('role_permissions_crmecoup')
          .insert(rolePermissions);

        if (permError) throw permError;
      }

      await fetchUserRoles();
      toast({
        title: "Função criada com sucesso!",
        description: `A função "${data.display_name}" foi criada.`
      });

      return newRole;
    } catch (err) {
      console.error('Error creating user role:', err);
      toast({
        title: "Erro ao criar função",
        description: err instanceof Error ? err.message : "Erro inesperado",
        variant: "destructive"
      });
      throw err;
    } finally {
      setLoading(false);
    }
  };

  // Atualizar role existente
  const updateUserRole = async (roleId: string, data: UpdateUserRoleData) => {
    try {
      setLoading(true);

      // Atualizar dados básicos da role
      const { error: roleError } = await supabase
        .from('user_roles_crmecoup')
        .update({
          display_name: data.display_name,
          description: data.description
        })
        .eq('id', roleId);

      if (roleError) throw roleError;

      // Se permissões foram fornecidas, atualizar
      if (data.permission_ids) {
        // Remover permissões antigas
        await supabase
          .from('role_permissions_crmecoup')
          .delete()
          .eq('role_id', roleId);

        // Adicionar novas permissões
        if (data.permission_ids.length > 0) {
          const rolePermissions = data.permission_ids.map(permissionId => ({
            role_id: roleId,
            permission_id: permissionId
          }));

          const { error: permError } = await supabase
            .from('role_permissions_crmecoup')
            .insert(rolePermissions);

          if (permError) throw permError;
        }
      }

      await fetchUserRoles();
      toast({
        title: "Função atualizada com sucesso!",
        description: "As alterações foram salvas."
      });
    } catch (err) {
      console.error('Error updating user role:', err);
      toast({
        title: "Erro ao atualizar função",
        description: err instanceof Error ? err.message : "Erro inesperado",
        variant: "destructive"
      });
      throw err;
    } finally {
      setLoading(false);
    }
  };

  // Excluir role customizada
  const deleteUserRole = async (roleId: string) => {
    try {
      setLoading(true);

      const { error } = await supabase
        .from('user_roles_crmecoup')
        .delete()
        .eq('id', roleId)
        .eq('is_system', false); // Só permite deletar roles customizadas

      if (error) throw error;

      await fetchUserRoles();
      toast({
        title: "Função excluída com sucesso!",
        description: "A função foi removida do sistema."
      });
    } catch (err) {
      console.error('Error deleting user role:', err);
      toast({
        title: "Erro ao excluir função",
        description: err instanceof Error ? err.message : "Erro inesperado",
        variant: "destructive"
      });
      throw err;
    } finally {
      setLoading(false);
    }
  };

  // Atualizar membership de usuário
  const updateMembership = async (membershipId: string, data: UpdateMembershipData) => {
    try {
      setLoading(true);

      const { error } = await supabase
        .from('memberships_crmecoup')
        .update(data)
        .eq('id', membershipId);

      if (error) throw error;

      await fetchMembers();
      toast({
        title: "Usuário atualizado com sucesso!",
        description: "As permissões foram atualizadas."
      });
    } catch (err) {
      console.error('Error updating membership:', err);
      toast({
        title: "Erro ao atualizar usuário",
        description: err instanceof Error ? err.message : "Erro inesperado",
        variant: "destructive"
      });
      throw err;
    } finally {
      setLoading(false);
    }
  };

  // Conceder/revogar permissão individual
  const grantPermission = async (data: GrantPermissionData) => {
    try {
      const orgId = currentOrganization?.id;
      if (!orgId) throw new Error('Organização não encontrada');

      const { error } = await supabase
        .from('user_permissions_crmecoup')
        .upsert({
          user_id: data.user_id,
          org_id: orgId,
          permission_id: data.permission_id,
          granted: data.granted,
          granted_by: user?.id
        });

      if (error) throw error;

      await fetchMembers();
      toast({
        title: data.granted ? "Permissão concedida!" : "Permissão revogada!",
        description: "A alteração foi aplicada."
      });
    } catch (err) {
      console.error('Error granting permission:', err);
      toast({
        title: "Erro ao alterar permissão",
        description: err instanceof Error ? err.message : "Erro inesperado",
        variant: "destructive"
      });
      throw err;
    }
  };

  return {
    // Estado
    permissions,
    userRoles,
    members,
    currentUserPermissions,
    loading,
    error,

    // Verificações de permissão
    ...permissionCheck,

    // Ações
    fetchPermissions,
    fetchUserRoles,
    fetchMembers,
    fetchCurrentUserPermissions,
    createUserRole,
    updateUserRole,
    deleteUserRole,
    updateMembership,
    grantPermission,

    // Utilitários
    getPermissionsByCategory: (category: PermissionCategory) => 
      permissions.filter(p => p.category === category),
    
    getRoleById: (roleId: string) => 
      userRoles.find(r => r.id === roleId),
    
    getMemberById: (userId: string) => 
      members.find(m => m.user_id === userId)
  };
}
