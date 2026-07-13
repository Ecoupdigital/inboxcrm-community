import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowLeft, Mail, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { Link } from "react-router-dom";

export default function ForgotPassword() {
  useDocumentTitle('Recuperar senha');
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;

    setIsLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/reset`,
      });

      if (error) {
        toast({
          title: "Erro ao enviar email",
          description: error.message,
          variant: "destructive",
        });
        return;
      }

      setEmailSent(true);
      toast({
        title: "Email enviado!",
        description: "Verifique sua caixa de entrada para redefinir a senha.",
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
                {emailSent ? "email enviado" : "recuperar senha"}
              </h1>
              <p className="text-sm text-muted-foreground">
                {emailSent
                  ? "Verifique sua caixa de entrada e spam para redefinir sua senha."
                  : "Informe seu email e enviaremos um link para redefinir sua senha."}
              </p>
            </div>
          </div>

          {emailSent ? (
            <div className="text-center space-y-4">
              <div className="mx-auto w-14 h-14 rounded-full bg-success/10 flex items-center justify-center">
                <CheckCircle2 className="w-7 h-7 text-success" aria-hidden="true" />
              </div>
              <p className="text-sm text-muted-foreground">
                Se o email <strong className="text-foreground font-mono">{email}</strong> está cadastrado,
                você receberá instruções para redefinir sua senha em alguns minutos.
              </p>
              <div className="flex flex-col gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setEmailSent(false);
                    setEmail("");
                  }}
                >
                  enviar para outro email
                </Button>
                <Button variant="ghost" className="w-full" asChild>
                  <Link to="/login">voltar ao login</Link>
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email" className="text-xs uppercase tracking-[0.08em] text-muted-foreground">
                  email
                </Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
                  <Input
                    id="email"
                    type="email"
                    placeholder="> seu@email.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="pl-10"
                    required
                    autoComplete="email"
                    autoFocus
                    disabled={isLoading}
                  />
                </div>
              </div>

              <Button
                type="submit"
                className="w-full"
                size="lg"
                disabled={isLoading || !email}
              >
                {isLoading ? "enviando..." : "enviar link de recuperação"}
              </Button>

              <div className="text-center text-sm text-muted-foreground">
                lembrou sua senha?{" "}
                <Link
                  to="/login"
                  className="text-primary hover:text-primary-light font-medium transition-smooth"
                >
                  fazer login
                </Link>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
