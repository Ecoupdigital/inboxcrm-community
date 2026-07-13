/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';
import type { MembershipExtended, LegacyRole, CreateUserData } from '@/types/permissions';

export type Member = MembershipExtended;

export function useMembers() {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  useEffect(() => {
    if (user?.id && currentOrganization?.id) {
      fetchMembers();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, currentOrganization?.id]);

  const fetchMembers = async () => {
    try {
      setLoading(true);
      setError(null);
      
      if (!currentOrganization?.id) {
        setMembers([]);
        return;
      }

      // Buscar memberships da organização atual
      const { data, error } = await supabase
        .from('memberships_crmecoup')
        .select(`
          id,
          org_id,
          user_id,
          role,
          custom_role_id,
          created_at
        `)
        .eq('org_id', currentOrganization.id)
        .order('created_at', { ascending: false });

      if (error) throw error;

      // Buscar todos os perfis de uma vez
      let allProfiles: Array<{ user_id: string; nome: string | null; nome_usuario: string | null; email: string | null; telefone: string | null; cargo: string | null; avatar_url: string | null }> = [];
      try {
        const { data: profilesData } = await supabase
          .from('profiles_crmecoup')
          .select('user_id, nome, nome_usuario, email, telefone, cargo, avatar_url')
          .in('user_id', (data || []).map(m => m.user_id));
        
        allProfiles = profilesData || [];
      } catch (profileError) {
        console.warn('Perfis não disponíveis:', profileError);
      }

      // Processar dados dos membros
      const membersWithProfile = await Promise.all(
        (data || []).map(async (member) => {
          let customRole = null;
          
          // Buscar custom role se existe
          if (member.custom_role_id) {
            try {
              const { data: roleData } = await supabase
                .from('user_roles_crmecoup')
                .select('*')
                .eq('id', member.custom_role_id)
                .single();
              customRole = roleData;
            } catch (err) {
              console.warn('Error fetching custom role:', err);
            }
          }

          // Encontrar perfil do usuário
          const profile = allProfiles.find(p => p.user_id === member.user_id);
          const shortId = member.user_id.slice(0, 8);
          
          let nome = `Usuário ${shortId}`;
          let email = `usuario-${shortId}@empresa.com`;
          
          // Se for o usuário atual, mostrar "Você"
          if (member.user_id === user?.id) {
            nome = "Você";
            email = user?.email || email;
          } else if (profile) {
            // Priorizar nome_usuario (apelido) se configurado
            if (profile.nome_usuario && profile.nome_usuario.trim() !== '') {
              nome = profile.nome_usuario;
            }
            // Senão, usar nome completo se configurado
            else if (profile.nome && profile.nome.trim() !== '' && !profile.nome.includes('@')) {
              nome = profile.nome;
            }
            // Senão, extrair nome do email se for um nome válido
            else if (profile.email && profile.email.includes('@')) {
              const emailName = profile.email.split('@')[0];
              // Se não parece ser um nome real, usar o nome completo mesmo que seja email
              if (emailName.length > 2 && !emailName.includes('.')) {
                nome = emailName;
              } else {
                nome = profile.nome || `Usuário ${shortId}`;
              }
            }
            
            email = profile.email || email;
          } else {
            // Fallback baseado no role se não tem perfil
            if (customRole) {
              nome = `${customRole.display_name} ${shortId}`;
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
          }

          return {
            ...member,
            nome,
            email,
            custom_role: customRole,
            profile: profile ? {
              nome: profile.nome,
              nome_usuario: profile.nome_usuario,
              telefone: profile.telefone,
              cargo: profile.cargo,
              avatar_url: profile.avatar_url
            } : null
          };
        })
      );

      setMembers(membersWithProfile as unknown as Member[]);
    } catch (err) {
      console.error('Error fetching members:', err);
      setError(err instanceof Error ? err.message : 'Error fetching members');
      toast({
        title: "Erro ao carregar usuários",
        description: err instanceof Error ? err.message : "Erro inesperado",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  // Adicionar usuário à organização usando Edge Function
  const addMember = async (userData: CreateUserData) => {
    try {
      setLoading(true);
      setError(null);
      
      // Validar dados
      if (!userData.email) {
        throw new Error('Email é obrigatório');
      }

      if (!userData.password && !userData.send_invitation) {
        throw new Error('Senha é obrigatória ou marque para enviar convite');
      }

      if (userData.send_invitation) {
        throw new Error('Sistema de convites ainda não implementado. Use uma senha temporária.');
      }

      // Usar Edge Function para criar usuário
      const { data: result, error: functionError } = await supabase.functions.invoke('create-user', {
        body: {
          email: userData.email,
          password: userData.password,
          role: userData.role || 'agent',
          custom_role_id: userData.custom_role_id,
          org_id: currentOrganization?.id,
        }
      });

      if (functionError) {
        console.error('Edge Function Error:', functionError);
        throw new Error(`Erro ao criar usuário: ${functionError.message}`);
      }

      if (!result?.success) {
        throw new Error(result?.error || 'Erro desconhecido ao criar usuário');
      }

      // Recarregar lista de membros
      await fetchMembers();
      
      toast({
        title: "Usuário adicionado com sucesso!",
        description: `${userData.email} foi adicionado à organização.`
      });

    } catch (err) {
      console.error('Error adding member:', err);
      const errorMessage = err instanceof Error ? err.message : "Erro inesperado";
      setError(errorMessage);
      toast({
        title: "Erro ao adicionar usuário",
        description: errorMessage,
        variant: "destructive"
      });
      throw err;
    } finally {
      setLoading(false);
    }
  };

  // Atualizar role de membro
  const updateMemberRole = async (memberId: string, role?: LegacyRole, customRoleId?: string) => {
    try {
      setLoading(true);
      setError(null);

      const updateData: any = {};
      
      if (customRoleId) {
        updateData.custom_role_id = customRoleId;
        updateData.role = 'agent'; // Role padrão quando usa custom role
      } else {
        updateData.role = role || 'agent';
        updateData.custom_role_id = null;
      }

      const { error } = await supabase
        .from('memberships_crmecoup')
        .update(updateData)
        .eq('id', memberId);

      if (error) throw error;

      await fetchMembers();
      toast({
        title: "Função atualizada com sucesso!",
        description: "As permissões do usuário foram atualizadas."
      });

    } catch (err) {
      console.error('Error updating member role:', err);
      const errorMessage = err instanceof Error ? err.message : "Erro inesperado";
      setError(errorMessage);
      toast({
        title: "Erro ao atualizar função",
        description: errorMessage,
        variant: "destructive"
      });
      throw err;
    } finally {
      setLoading(false);
    }
  };

  // Remover membro da organização
  const removeMember = async (memberId: string) => {
    try {
      setLoading(true);
      setError(null);

      const { error } = await supabase
        .from('memberships_crmecoup')
        .delete()
        .eq('id', memberId);

      if (error) throw error;

      await fetchMembers();
      toast({
        title: "Usuário removido com sucesso!",
        description: "O usuário foi removido da organização."
      });

    } catch (err) {
      console.error('Error removing member:', err);
      const errorMessage = err instanceof Error ? err.message : "Erro inesperado";
      setError(errorMessage);
      toast({
        title: "Erro ao remover usuário",
        description: errorMessage,
        variant: "destructive"
      });
      throw err;
    } finally {
      setLoading(false);
    }
  };

  return {
    members,
    loading,
    error,
    fetchMembers,
    addMember,
    updateMemberRole,
    removeMember
  };
}
