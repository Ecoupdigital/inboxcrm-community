import { Button } from '@/components/ui/button';
import { Instagram } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

interface InstagramOAuthButtonProps {
  className?: string;
}

export function InstagramOAuthButton({ className }: InstagramOAuthButtonProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const { currentOrganization } = useOrganizationContext();

  const handleConnect = () => {
    // Verificar se usuário está autenticado
    if (!user) {
      toast({
        title: 'Erro de autenticação',
        description: 'Você precisa estar logado para conectar o Instagram. Por favor, faça login novamente.',
        variant: 'destructive',
      });
      return;
    }

    // Verificar se há organização ativa (fase 66 bug 4 + GESTAO-15)
    if (!currentOrganization?.id) {
      toast({
        title: 'Nenhuma organização ativa',
        description: 'Nenhuma organização ativa. Selecione uma organização antes de conectar o Instagram.',
        variant: 'destructive',
      });
      return;
    }

    // Gerar CSRF token cryptographically-secure (RFC 6749 §10.12).
    // Org ativa viaja no state; callback valida csrf (localStorage) e envia
    // org_id explicito pro edge function (fase 66 bug 4 + GESTAO-15).
    const csrf = crypto.randomUUID();
    localStorage.setItem('instagram_oauth_state', csrf);
    const state = btoa(JSON.stringify({ csrf, org_id: currentOrganization.id }));

    // Construir URL de autorização do INSTAGRAM (não Facebook!)
    // Usando Instagram API with Instagram Login (2024)
    // URL OFICIAL da documentação Meta
    const authUrl = new URL('https://www.instagram.com/oauth/authorize');

    authUrl.searchParams.append('client_id', import.meta.env.VITE_META_APP_ID);
    authUrl.searchParams.append('redirect_uri', import.meta.env.VITE_META_REDIRECT_URI);
    authUrl.searchParams.append('response_type', 'code');

    // Scopes do Instagram API with Instagram Login (2024)
    // IMPORTANTE: Alguns scopes requerem App Review da Meta antes de funcionarem
    const scopes = [
      'instagram_business_basic',                    // Sempre disponível
      'instagram_business_manage_messages',          // Requer App Review
      'instagram_business_manage_comments',          // Requer App Review
      'instagram_business_content_publish'           // Requer App Review
    ];

    authUrl.searchParams.append('scope', scopes.join(','));
    authUrl.searchParams.append('state', state);

    // Redirecionar para página de autorização
    window.location.href = authUrl.toString();
  };

  return (
    <Button
      type="button"
      onClick={handleConnect}
      className={className}
      variant="outline"
    >
      <Instagram className="w-4 h-4 mr-2" />
      Conectar Instagram
    </Button>
  );
}
