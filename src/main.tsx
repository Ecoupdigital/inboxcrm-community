import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { installChunkReloadHandlers } from "./lib/chunk-reload";

installChunkReloadHandlers();

// Fase 23 gap fix: Supabase trunca redirect_to pra raiz ao emitir magic link,
// entao o hash auth cai em "/". Aqui redirecionamos pra /auth/accept ANTES do
// Supabase SDK consumir/limpar o hash, preservando o tipo=signup/magiclink +
// tokens pra validacao e UX consistente.
if (typeof window !== "undefined") {
  const h = window.location.hash;
  const atRoot = window.location.pathname === "/" || window.location.pathname === "";
  const hasAuthPayload =
    h.includes("access_token=") || h.includes("error=") || h.includes("type=magiclink") || h.includes("type=signup");
  if (atRoot && hasAuthPayload) {
    window.history.replaceState(null, "", `/auth/accept${h}`);
  }
}

createRoot(document.getElementById("root")!).render(<App />);
