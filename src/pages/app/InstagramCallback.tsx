import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { Loader2, CheckCircle2, XCircle } from 'lucide-react';

export default function InstagramCallback() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { toast } = useToast();
  const [status, setStatus] = useState<'processing' | 'success' | 'error'>('processing');
  const [message, setMessage] = useState('Processando autenticação...');
  const [hasProcessed, setHasProcessed] = useState(false);

  useEffect(() => {
    // Evitar processamento duplicado
    if (hasProcessed) {
      console.log('⏭️ Callback já processado, ignorando...');
      return;
    }

    const handleCallback = async () => {
      setHasProcessed(true); // Marcar como processado IMEDIATAMENTE

      // Cleanup helper — remove ambas as chaves (legacy + nova) em qualquer desfecho
      const cleanupStorage = () => {
        localStorage.removeItem('instagram_oauth_state');
        localStorage.removeItem('instagram_oauth_user_id'); // chave legada
      };

      try {
        // Pegar parâmetros OAuth da URL
        const code = searchParams.get('code');
        const error = searchParams.get('error');
        const errorDescription = searchParams.get('error_description');
        const stateParam = searchParams.get('state');

        // Verificar se houve erro vindo do Instagram
        if (error) {
          cleanupStorage();
          throw new Error(errorDescription || 'Autenticação cancelada pelo usuário');
        }

        if (!code) {
          cleanupStorage();
          throw new Error('Código de autorização não recebido');
        }

        // Validar CSRF: decodificar state e comparar com o csrf salvo (GESTAO-15, fase 66)
        const storedCsrf = localStorage.getItem('instagram_oauth_state');
        let stateOrgId: string | null = null;
        try {
          const parsed = JSON.parse(atob(stateParam ?? ''));
          if (!storedCsrf || parsed.csrf !== storedCsrf) throw new Error('state mismatch');
          stateOrgId = parsed.org_id ?? null;
        } catch {
          cleanupStorage();
          throw new Error('Validação de segurança falhou (state OAuth inválido). Tente conectar novamente.');
        }
        if (!stateOrgId) {
          cleanupStorage();
          throw new Error('Organização não identificada no fluxo OAuth. Tente conectar novamente.');
        }

        // Exigir sessão real — não aceitar fallback de localStorage (fase 66 bug 4)
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) {
          cleanupStorage();
          throw new Error('Sessão expirada. Faça login e tente novamente.');
        }

        console.log('👤 User ID (JWT):', session.user?.id);
        console.log('🏢 Org ID (state):', stateOrgId);

        setMessage('Processando autenticação com Instagram...');

        // Chamar Edge Function para fazer token exchange (evita CORS e protege App Secret).
        // org_id vem do state validado; user_id é resolvido pelo JWT no backend (fase 66 bug 4).
        const oauthResponse = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/instagram-oauth`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({
              code: code,
              redirect_uri: import.meta.env.VITE_META_REDIRECT_URI,
              org_id: stateOrgId
            })
          }
        );

        if (!oauthResponse.ok) {
          const errorData = await oauthResponse.json();
          cleanupStorage();
          throw new Error(errorData.error || 'Erro ao processar autenticação do Instagram');
        }

        const result = await oauthResponse.json();

        console.log('✅ Instagram conectado:', result);

        // Limpar dados do localStorage após uso bem-sucedido
        cleanupStorage();

        setStatus('success');
        setMessage(`Instagram @${result.instagram_username} conectado com sucesso!`);

        toast({
          title: 'Instagram conectado!',
          description: `Conta @${result.instagram_username} conectada com sucesso.`,
        });

        // Redirecionar para página de canais após 2 segundos
        setTimeout(() => {
          navigate('/app/channels');
        }, 2000);

      } catch (error) {
        console.error('❌ Erro no callback OAuth:', error);
        // Garantir cleanup mesmo em erros não tratados acima
        localStorage.removeItem('instagram_oauth_state');
        localStorage.removeItem('instagram_oauth_user_id');
        setStatus('error');
        setMessage(error instanceof Error ? error.message : 'Erro desconhecido');

        toast({
          title: 'Erro ao conectar Instagram',
          description: error instanceof Error ? error.message : 'Erro desconhecido',
          variant: 'destructive',
        });

        // Redirecionar para canais após 3 segundos
        setTimeout(() => {
          navigate('/app/channels');
        }, 3000);
      }
    };

    handleCallback();
  }, [searchParams, navigate, user, toast, hasProcessed]);

  return (
    <div className="flex items-center justify-center min-h-screen bg-background">
      <div className="max-w-md w-full card-hud p-8">
        <div className="text-center">
          {status === 'processing' && (
            <>
              <Loader2 className="w-16 h-16 mx-auto mb-4 text-primary animate-spin" />
              <h2 className="text-2xl font-semibold text-foreground mb-2 tracking-tight">
                conectando instagram
              </h2>
              <p className="text-muted-foreground font-mono text-xs">&gt; {message}</p>
            </>
          )}

          {status === 'success' && (
            <>
              <CheckCircle2 className="w-16 h-16 mx-auto mb-4 text-success" />
              <h2 className="text-2xl font-semibold text-foreground mb-2 tracking-tight">
                sucesso
              </h2>
              <p className="text-muted-foreground font-mono text-xs">&gt; {message}</p>
              <p className="text-[10px] text-muted-foreground/70 mt-4 font-mono">
                // redirecionando...
              </p>
            </>
          )}

          {status === 'error' && (
            <>
              <XCircle className="w-16 h-16 mx-auto mb-4 text-destructive" />
              <h2 className="text-2xl font-semibold text-foreground mb-2 tracking-tight">
                erro na conexão
              </h2>
              <p className="text-muted-foreground font-mono text-xs">&gt; {message}</p>
              <p className="text-[10px] text-muted-foreground/70 mt-4 font-mono">
                // redirecionando para canais...
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
