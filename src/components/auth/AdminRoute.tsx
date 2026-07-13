import { ReactNode, useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ShieldAlert } from 'lucide-react';

interface AdminRouteProps {
  children: ReactNode;
}

export function AdminRoute({ children }: AdminRouteProps) {
  const { user, loading: authLoading } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    async function checkRole() {
      if (!user || !currentOrganization?.id) {
        setChecking(false);
        return;
      }

      try {
        // Check super admin first — they have access to everything
        const { data: superAdmin } = await supabase
          .from('super_admins_crmecoup')
          .select('id')
          .eq('user_id', user.id)
          .eq('is_active', true)
          .maybeSingle();

        if (superAdmin) {
          setIsAdmin(true);
          return;
        }

        // Check org membership role
        const { data, error } = await supabase
          .from('memberships_crmecoup')
          .select('role')
          .eq('user_id', user.id)
          .eq('org_id', currentOrganization.id)
          .maybeSingle();

        if (error) {
          console.error('AdminRoute: error checking role', error);
          setIsAdmin(false);
        } else {
          setIsAdmin(data?.role === 'owner' || data?.role === 'admin');
        }
      } catch (err) {
        console.error('AdminRoute: unexpected error', err);
        setIsAdmin(false);
      } finally {
        setChecking(false);
      }
    }

    // Only show loading spinner on first check, not on background re-checks
    if (isAdmin === null) {
      setChecking(true);
    }
    checkRole();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, currentOrganization?.id]);

  if (authLoading || checking) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-background">
        <div className="text-center space-y-4">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-primary border-t-transparent mx-auto" />
          <p className="text-sm text-muted-foreground font-mono">verificando permissões...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="max-w-md">
          <CardHeader className="text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-destructive/10">
              <ShieldAlert className="h-8 w-8 text-destructive" />
            </div>
            <CardTitle className="tracking-tight">Acesso restrito</CardTitle>
            <CardDescription>
              Esta área requer permissões de administrador
            </CardDescription>
          </CardHeader>
          <CardContent className="text-center space-y-4">
            <p className="text-sm text-muted-foreground">
              Você não tem permissão para acessar esta página.
              Entre em contato com o administrador da sua organização.
            </p>
            <Button
              onClick={() => { window.location.href = '/app'; }}
              className="w-full"
              aria-label="voltar ao dashboard"
            >
              voltar ao dashboard
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
