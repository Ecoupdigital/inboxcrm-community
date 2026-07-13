import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowLeft, Eye, EyeOff, Lock, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { Link, useNavigate } from "react-router-dom";

/**
 * Tela de definir nova senha.
 *
 * Funciona para:
 * - Recuperação de senha (link de "esqueci a senha" -> evento PASSWORD_RECOVERY).
 * - Usuários sem senha (entraram por magic link) que querem definir uma senha.
 *
 * O Supabase processa o token do link na URL (detectSessionInUrl) e estabelece
 * uma sessão. Aqui basta chamar updateUser({ password }) — NÃO exige senha atual,
 * o que destrava quem nunca teve senha.
 */
export default function ResetPassword() {
  useDocumentTitle("Definir senha");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [done, setDone] = useState(false);
  const { toast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    // O evento PASSWORD_RECOVERY pode disparar na inicialização do client
    // (antes deste componente montar), então também checamos a sessão atual.
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || session) {
        setHasSession(true);
      }
    });

    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setHasSession(true);
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      toast({
        title: "Senha muito curta",
        description: "A senha deve ter pelo menos 8 caracteres.",
        variant: "destructive",
      });
      return;
    }
    if (password !== confirm) {
      toast({
        title: "Senhas não coincidem",
        description: "Os dois campos precisam ser iguais.",
        variant: "destructive",
      });
      return;
    }

    setIsLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });

      if (error) {
        const expired = /session|missing|expired|jwt/i.test(error.message);
        toast({
          title: "Não foi possível definir a senha",
          description: expired
            ? "O link expirou ou é inválido. Volte e peça um novo link em 'esqueci a senha'."
            : error.message,
          variant: "destructive",
        });
        return;
      }

      setDone(true);
      toast({
        title: "Senha definida com sucesso!",
        description: "Agora você pode entrar com email e senha.",
      });
    } catch (error) {
      toast({
        title: "Erro inesperado",
        description: "Tente novamente em alguns instantes.",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden"
      style={{ background: "var(--gradient-hero)" }}
    >
      {/* Glow background */}
      <div
        className="absolute top-20 left-20 w-72 h-72 rounded-full blur-3xl pointer-events-none"
        style={{ background: "hsl(var(--primary) / 0.10)" }}
      />
      <div
        className="absolute bottom-20 right-20 w-96 h-96 rounded-full blur-3xl pointer-events-none"
        style={{ background: "hsl(var(--primary-glow) / 0.08)" }}
      />

      <div className="relative w-full max-w-md">
        <Link
          to="/login"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary transition-smooth mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          voltar para login
        </Link>

        <div className="card-hud p-8 space-y-6">
          {/* Wordmark */}
          <div className="text-center space-y-4">
            <Link to="/" className="inline-block">
              <span className="text-2xl font-semibold tracking-tight text-primary">
                inboxcrm
              </span>
            </Link>
            <div className="space-y-1">
              <h1 className="text-xl font-semibold text-foreground tracking-tight">
                {done ? "senha definida" : "definir nova senha"}
              </h1>
              <p className="text-sm text-muted-foreground">
                {done
                  ? "Tudo certo. Use seu email e a nova senha para entrar."
                  : "Escolha uma senha para acessar sua conta com email e senha."}
              </p>
            </div>
          </div>

          {done ? (
            <div className="text-center space-y-4">
              <div className="mx-auto w-14 h-14 rounded-full bg-success/10 flex items-center justify-center">
                <CheckCircle2 className="w-7 h-7 text-success" aria-hidden="true" />
              </div>
              <Button className="w-full" size="lg" onClick={() => navigate("/app")}>
                ir para o painel
              </Button>
              <Button variant="ghost" className="w-full" asChild>
                <Link to="/login">ir para o login</Link>
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {!hasSession && (
                <p className="text-xs text-muted-foreground bg-muted/40 rounded-md p-3">
                  Abra esta página pelo link enviado no seu email. Se você já está
                  logado por link de acesso, também pode definir sua senha aqui.
                </p>
              )}

              <div className="space-y-2">
                <Label htmlFor="password" className="text-xs uppercase tracking-[0.08em] text-muted-foreground">
                  nova senha
                </Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    placeholder="> mínimo 8 caracteres"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-10 pr-10"
                    required
                    autoComplete="new-password"
                    autoFocus
                    disabled={isLoading}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-smooth"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirm" className="text-xs uppercase tracking-[0.08em] text-muted-foreground">
                  confirmar senha
                </Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
                  <Input
                    id="confirm"
                    type={showPassword ? "text" : "password"}
                    placeholder="> repita a senha"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    className="pl-10"
                    required
                    autoComplete="new-password"
                    disabled={isLoading}
                  />
                </div>
              </div>

              <Button
                type="submit"
                className="w-full"
                size="lg"
                disabled={isLoading || !password || !confirm}
              >
                {isLoading ? "salvando..." : "definir senha"}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
