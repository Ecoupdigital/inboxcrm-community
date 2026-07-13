/* eslint-disable react-refresh/only-export-components -- arquivo exporta componente + helpers; afeta so HMR */
/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './AuthContext';
import { useToast } from '@/hooks/use-toast';
import { devLog } from '@/lib/devLog';
import { clearSignedMediaCache } from '@/hooks/useSignedMediaUrl';

export interface Organization {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  lead_creation_mode?: 'automatic' | 'manual';
  timezone?: string;
  industry?: string;
  feature_flags?: Record<string, boolean>; // ONDA0 69-01
}

interface Membership {
  id: string;
  org_id: string;
  user_id: string;
  role: 'owner' | 'admin' | 'agent' | 'viewer';
  created_at: string;
}

interface OrganizationContextType {
  organizations: Organization[];
  currentOrganization: Organization | null;
  currentMembership: Membership | null;
  loading: boolean;
  switchOrganization: (orgId: string) => Promise<boolean>;
  refreshOrganizations: () => Promise<void>;
}

const OrganizationContext = createContext<OrganizationContextType | undefined>(undefined);

export function OrganizationProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [currentOrganization, setCurrentOrganization] = useState<Organization | null>(null);
  const [currentMembership, setCurrentMembership] = useState<Membership | null>(null);
  const [loading, setLoading] = useState(true);

  // Buscar organizações do usuário
  const fetchOrganizations = async () => {
    if (!user) {
      devLog('🔍 [OrganizationContext] No user, clearing state');
      setOrganizations([]);
      setCurrentOrganization(null);
      setCurrentMembership(null);
      setLoading(false);
      return;
    }

    try {
      // Only show full-screen loader on initial load, not on background refreshes
      if (organizations.length === 0) {
        setLoading(true);
      }
      devLog('🚀 [OrganizationContext] fetchOrganizations: Start', { userId: user.id });

      // PERF-002: memberships e super_admin sao queries INDEPENDENTES — rodar em
      // paralelo (o OrganizationProvider bloqueia o render ate concluir, entao
      // cada RTT extra atrasa o boot de toda pagina).
      const [
        { data: memberships, error: membershipsError },
        { data: superAdmin },
      ] = await Promise.all([
        supabase
          .from('memberships_crmecoup')
          .select('*, organizations_crmecoup(*)')
          .eq('user_id', user.id),
        supabase
          .from('super_admins_crmecoup')
          .select('id')
          .eq('user_id', user.id)
          .eq('is_active', true)
          .maybeSingle(),
      ]);

      if (membershipsError) {
        console.error('❌ [OrganizationContext] fetchOrganizations: Memberships error', membershipsError);
        throw membershipsError;
      }

      devLog('✅ [OrganizationContext] fetchOrganizations: Memberships found', memberships?.length || 0);

      // Extrair organizações das memberships
      const orgs = (memberships || []).map((m: any) => m.organizations_crmecoup).filter(Boolean);

      if (superAdmin) {
        const { data: allOrgs } = await supabase
          .from('organizations_crmecoup')
          .select('*')
          .order('name');

        if (allOrgs) {
          // Merge: manter orgs com membership + adicionar as sem membership
          const memberOrgIds = new Set(orgs.map((o: any) => o.id));
          for (const org of allOrgs) {
            if (!memberOrgIds.has(org.id)) {
              orgs.push(org);
            }
          }
        }
      }

      setOrganizations(orgs);

      // Verificar se há uma organização salva no localStorage
      const savedOrgId = localStorage.getItem('currentOrganizationId');
      let selectedOrg: Organization | null = null;
      let selectedMembership: Membership | null = null;

      // Helper: build membership object or virtual super admin membership
      const buildMembership = (membership: any, orgId: string): Membership => {
        if (membership) {
          return {
            id: membership.id,
            org_id: membership.org_id,
            user_id: membership.user_id,
            role: membership.role,
            created_at: membership.created_at
          };
        }
        // Super admin virtual membership
        return {
          id: 'super-admin-virtual',
          org_id: orgId,
          user_id: user.id,
          role: 'owner',
          created_at: new Date().toISOString()
        };
      };

      if (savedOrgId) {
        const membership = memberships?.find((m: any) => m.org_id === savedOrgId);
        const savedOrg = orgs.find((o: any) => o.id === savedOrgId);
        if (membership) {
          selectedOrg = membership.organizations_crmecoup as unknown as Organization;
          selectedMembership = buildMembership(membership, savedOrgId);
        } else if (savedOrg && superAdmin) {
          // Super admin sem membership nessa org
          selectedOrg = savedOrg;
          selectedMembership = buildMembership(null, savedOrgId);
        }
      }

      if (!selectedOrg && orgs.length > 0) {
        selectedOrg = orgs[0];
        const membership = memberships?.find((m: any) => m.org_id === selectedOrg?.id);
        selectedMembership = buildMembership(membership, selectedOrg!.id);
        localStorage.setItem('currentOrganizationId', selectedOrg!.id);
      }

      if (selectedOrg) {
        devLog('🔗 [OrganizationContext] fetchOrganizations: Setting session org_id', selectedOrg.id);
        const ok = await setSessionOrgId(selectedOrg.id);
        if (!ok) {
          console.error('❌ [OrganizationContext] fetchOrganizations: setSessionOrgId failed, aborting org selection');
          toast({
            title: 'Erro ao configurar organização',
            description: 'Não foi possível ativar sua organização. Tente recarregar a página.',
            variant: 'destructive'
          });
          return;
        }
        // Transição null → org no load inicial: limpar cache do React Query para
        // forçar refetch com a nova session var (RLS escopa por org_id).
        // removeQueries garante que nenhum dado stale é exibido enquanto refetch ocorre.
        queryClient.removeQueries({ predicate: () => true });
      }

      setCurrentOrganization(selectedOrg);
      setCurrentMembership(selectedMembership);
      devLog('🎉 [OrganizationContext] fetchOrganizations: Success');
    } catch (error) {
      console.error('💥 [OrganizationContext] fetchOrganizations: Fatal error', error);
      toast({
        title: 'Erro ao carregar organizações',
        description: 'Não foi possível carregar suas organizações. Tente recarregar a página.',
        variant: 'destructive'
      });
    } finally {
      setLoading(false);
      devLog('🏁 [OrganizationContext] fetchOrganizations: Loading finished');
    }
  };

  // Setar organização ativa na session variable do Supabase
  const setSessionOrgId = async (orgId: string) => {
    try {
      devLog('🔍 [OrganizationContext] setSessionOrgId called with:', orgId);
      
      // Setar a session variable
      const { error } = await supabase.rpc('set_current_org_id', { org_id_param: orgId });
      
      if (error) {
        console.error('❌ [OrganizationContext] Error setting session org_id:', error);
        return false;
      }

      // Verificar se foi realmente setado
      const { data: verifyOrgId, error: verifyError } = await supabase.rpc('get_current_org_id');
      
      if (verifyError) {
        console.error('❌ [OrganizationContext] Error verifying session org_id:', verifyError);
        return false;
      }

      if (verifyOrgId !== orgId) {
        console.error('❌ [OrganizationContext] Session org_id verification failed. Expected:', orgId, 'Got:', verifyOrgId);
        return false;
      }

      devLog('✅ [OrganizationContext] Session org_id set and verified successfully:', orgId);
      return true;
    } catch (err) {
      console.error('❌ [OrganizationContext] Error calling set_current_org_id:', err);
      // Não lançar erro, apenas retornar false para não bloquear o carregamento
      return false;
    }
  };

  // Trocar organização — retorna boolean: true=sucesso, false=falha honesta
  const switchOrganization = async (orgId: string): Promise<boolean> => {
    let org = organizations.find(o => o.id === orgId);
    if (!org) {
      // Org fora da lista local (ex: membership recem-criada por impersonacao).
      // Busca no banco; RLS so retorna se o user tiver acesso.
      const { data: fetched } = await supabase
        .from('organizations_crmecoup')
        .select('*')
        .eq('id', orgId)
        .maybeSingle();
      if (fetched) {
        org = fetched as Organization;
        setOrganizations(prev => prev.some(o => o.id === orgId) ? prev : [...prev, fetched as Organization]);
      }
    }
    if (!org) {
      toast({
        title: 'Erro ao trocar organização',
        description: 'Organização não encontrada ou sem acesso. Recarregue a página e tente novamente.',
        variant: 'destructive',
      });
      return false;
    }

    try {
      // Setar session variable no Supabase E verificar persistência (set + get).
      // Sem verificação, hooks podem re-renderizar com nova org antes do DB ter
      // persistido a session var, causando queries com RLS da org anterior.
      const ok = await setSessionOrgId(orgId);

      if (!ok) {
        console.error('Error switching organization: setSessionOrgId verification failed');
        toast({
          title: 'Erro ao trocar organização',
          description: 'Não foi possível mudar para a organização selecionada.',
          variant: 'destructive'
        });
        return false;
      }

      // Limpar cache do React Query: hooks sem orgId no queryKey continuariam
      // servindo dados da org anterior. removeQueries força refetch com a nova
      // session var (e evita exibir dados stale enquanto refetch ocorre).
      queryClient.removeQueries({ predicate: () => true });

      // Fase 83-01: limpar cache de signed URLs de mídia da org anterior.
      clearSignedMediaCache();

      // Atualizar estado local
      setCurrentOrganization(org);
      localStorage.setItem('currentOrganizationId', orgId);

      // Atualizar membership
      const { data: membershipData } = await supabase
        .from('memberships_crmecoup')
        .select('*')
        .eq('user_id', user!.id)
        .eq('org_id', orgId)
        .maybeSingle();

      if (membershipData) {
        setCurrentMembership({
          id: membershipData.id,
          org_id: membershipData.org_id,
          user_id: membershipData.user_id,
          role: membershipData.role as 'admin' | 'owner' | 'agent' | 'viewer',
          created_at: membershipData.created_at
        });
      } else {
        // Super admin sem membership — virtual owner access
        setCurrentMembership({
          id: 'super-admin-virtual',
          org_id: orgId,
          user_id: user?.id || '',
          role: 'owner',
          created_at: new Date().toISOString()
        });
      }

      toast({
        title: 'Organização alterada',
        description: `Agora você está visualizando: ${org.name}`
      });

      // NÃO recarregar a página - hooks com dependencies do currentOrganization
      // vão re-executar automaticamente quando o estado mudar
      return true;
    } catch (err) {
      console.error('Error switching organization:', err);
      toast({
        title: 'Erro',
        description: 'Ocorreu um erro ao trocar de organização.',
        variant: 'destructive'
      });
      return false;
    }
  };

  // Carregar organizações quando o usuário mudar (usar user.id para evitar re-renders)
  useEffect(() => {
    devLog('🔍 [OrganizationContext] useEffect triggered', { 
      authLoading, 
      userId: user?.id,
      hasUser: !!user 
    });

    // Aguardar o AuthContext terminar de carregar
    if (authLoading) {
      devLog('⏳ [OrganizationContext] Auth still loading, waiting...');
      return;
    }

    // Se não há usuário após o auth terminar de carregar, desligar loading
    if (!user) {
      devLog('ℹ️ [OrganizationContext] No user after auth loaded, clearing state');
      setOrganizations([]);
      setCurrentOrganization(null);
      setCurrentMembership(null);
      setLoading(false);
      return;
    }

    // Se há usuário, buscar organizações
    if (user?.id) {
      devLog('🚀 [OrganizationContext] User found, fetching organizations');
      fetchOrganizations();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, authLoading]); // Re-executar quando authLoading mudar ou user.id mudar

  const value: OrganizationContextType = {
    organizations,
    currentOrganization,
    currentMembership,
    loading,
    switchOrganization,
    refreshOrganizations: fetchOrganizations
  };

  return (
    <OrganizationContext.Provider value={value}>
      {/* Só renderizar children quando loading for false */}
      {/* Isso garante que a session variable está configurada antes de qualquer hook executar */}
      {loading ? (
        <div className="flex h-screen w-screen items-center justify-center">
          <div className="text-center">
            <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-current border-r-transparent align-[-0.125em] motion-reduce:animate-[spin_1.5s_linear_infinite]" role="status">
              <span className="!absolute !-m-px !h-px !w-px !overflow-hidden !whitespace-nowrap !border-0 !p-0 ![clip:rect(0,0,0,0)]">Carregando...</span>
            </div>
            <p className="mt-4 text-sm text-muted-foreground">Carregando organização...</p>
          </div>
        </div>
      ) : children}
    </OrganizationContext.Provider>
  );
}

export function useOrganizationContext() {
  const context = useContext(OrganizationContext);
  if (context === undefined) {
    throw new Error('useOrganizationContext must be used within an OrganizationProvider');
  }
  return context;
}
