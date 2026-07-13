import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { Link, useNavigate } from "react-router-dom";

export default function Login() {
  useDocumentTitle('Login');
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const { toast } = useToast();
  const navigate = useNavigate();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        toast({
          title: "Erro ao fazer login",
          description: error.message,
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "Login realizado com sucesso!",
        description: "Redirecionando para o dashboard...",
      });

      navigate("/app");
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

      <div className="w-full max-w-md relative">
        {/* Back to Home */}
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary transition-smooth mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          voltar ao início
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
                bem-vindo de volta
              </h1>
              <p className="text-sm text-muted-foreground">
                Entre na sua conta para acessar o dashboard
              </p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email" className="text-xs uppercase tracking-[0.08em] text-muted-foreground">
                email
              </Label>
              <Input
                id="email"
                type="email"
                placeholder="> seu@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                autoFocus
                disabled={isLoading}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="password" className="text-xs uppercase tracking-[0.08em] text-muted-foreground">
                senha
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="> ••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  disabled={isLoading}
                  className="pr-10"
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

            <Button
              type="submit"
              className="w-full"
              size="lg"
              disabled={isLoading || !email || !password}
            >
              {isLoading ? "entrando..." : "entrar"}
            </Button>
          </form>

          <div className="text-center space-y-3 pt-2">
            <Link
              to="/forgot-password"
              className="text-sm text-primary-light hover:text-primary transition-smooth inline-block"
            >
              esqueceu sua senha?
            </Link>

          </div>
        </div>
      </div>
    </div>
  );
}
