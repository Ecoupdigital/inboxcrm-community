import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

type Phase = "loading" | "success" | "error";

export default function Accept() {
  useDocumentTitle("acessando...");
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>("loading");
  const [errorMsg, setErrorMsg] = useState<string>("");

  useEffect(() => {
    const hash = window.location.hash;
    const search = window.location.search;

    const hashError = hash.match(/error=([^&]+)/)?.[1];
    const hashErrorDesc = hash.match(/error_description=([^&]+)/)?.[1];
    if (hashError) {
      setErrorMsg(decodeURIComponent(hashErrorDesc || hashError).replace(/\+/g, " "));
      setPhase("error");
      return;
    }

    const searchError = new URLSearchParams(search).get("error");
    if (searchError) {
      setErrorMsg(new URLSearchParams(search).get("error_description") || searchError);
      setPhase("error");
      return;
    }

    let cancelled = false;
    const check = async () => {
      const { data, error } = await supabase.auth.getSession();
      if (cancelled) return;

      if (error) {
        setErrorMsg(error.message);
        setPhase("error");
        return;
      }

      if (data.session) {
        setPhase("success");
        setTimeout(() => {
          if (!cancelled) navigate("/reseller/dashboard", { replace: true });
        }, 600);
        return;
      }

      const queryCode = new URLSearchParams(search).get("code");
      if (queryCode) {
        const { error: exchErr } = await supabase.auth.exchangeCodeForSession(queryCode);
        if (cancelled) return;
        if (exchErr) {
          setErrorMsg(exchErr.message);
          setPhase("error");
          return;
        }
        setPhase("success");
        setTimeout(() => {
          if (!cancelled) navigate("/reseller/dashboard", { replace: true });
        }, 600);
        return;
      }

      setErrorMsg("Sessão não estabelecida. O link pode ter expirado ou já ter sido usado.");
      setPhase("error");
    };

    const timer = setTimeout(check, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [navigate]);

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4">
      <Card variant="hud" className="w-full max-w-md p-8">
        <div className="flex flex-col items-center text-center space-y-4">
          {phase === "loading" && (
            <>
              <Loader2 className="h-10 w-10 text-primary animate-spin" />
              <div>
                <h1 className="text-xl font-semibold tracking-tight">
                  Estabelecendo sessão
                </h1>
                <p className="text-sm text-muted-foreground font-mono mt-2">
                  // validando token do magic link...
                </p>
              </div>
            </>
          )}

          {phase === "success" && (
            <>
              <CheckCircle2 className="h-10 w-10 text-success" />
              <div>
                <h1 className="text-xl font-semibold tracking-tight">
                  Acesso liberado
                </h1>
                <p className="text-sm text-muted-foreground font-mono mt-2">
                  // redirecionando pro painel...
                </p>
              </div>
            </>
          )}

          {phase === "error" && (
            <>
              <AlertCircle className="h-10 w-10 text-destructive" />
              <div className="space-y-2">
                <h1 className="text-xl font-semibold tracking-tight">
                  Não foi possível entrar
                </h1>
                <p className="text-sm text-muted-foreground font-mono break-words">
                  {errorMsg || "erro desconhecido"}
                </p>
              </div>
              <div className="flex gap-3 pt-2">
                <Button variant="outline" onClick={() => navigate("/login")}>
                  ir para login
                </Button>
                <Button variant="ghost" onClick={() => navigate("/")}>
                  inicio
                </Button>
              </div>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
