/* eslint-disable react-refresh/only-export-components -- provider + hook no mesmo arquivo (contrato de navegação), mesmo padrão de useFeatureFlag.tsx */
// Fase 104-03c: navegação em pilha do NodeConfigPanel (painel progressivo, padrão
// DataCrazy). Contrato pro form filho (ex.: ConversationConfigForm): ao entrar numa
// sub-tela, chamar `push({ id, title })`; a renderização do form lê `current?.id`
// pra decidir qual tela mostrar; `pop` volta um nível. O CONTAINER (NodeConfigPanel)
// é dono do chrome (botão voltar + breadcrumb) e faz `reset()` quando o nó muda —
// o form nunca renderiza o próprio "voltar".
//
// Fora do provider (form testado isolado, sem <ConfigPanelNavProvider>) o hook
// retorna uma API INERTE: push/pop/reset viram no-op e `current` fica sempre null,
// então o form renderiza só a raiz.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export interface PanelScreen {
  id: string;
  title: string;
  subtitle?: string;
}

export interface ConfigPanelNavApi {
  /** Pilha completa (raiz = pilha vazia). */
  stack: PanelScreen[];
  /** Topo da pilha; null = tela raiz do form. */
  current: PanelScreen | null;
  push: (screen: PanelScreen) => void;
  pop: () => void;
  reset: () => void;
}

const INERT_API: ConfigPanelNavApi = {
  stack: [],
  current: null,
  push: () => {},
  pop: () => {},
  reset: () => {},
};

const ConfigPanelNavContext = createContext<ConfigPanelNavApi>(INERT_API);

export function useConfigPanelNav(): ConfigPanelNavApi {
  return useContext(ConfigPanelNavContext);
}

export function ConfigPanelNavProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<PanelScreen[]>([]);

  const push = useCallback((screen: PanelScreen) => {
    setStack((prev) => [...prev, screen]);
  }, []);

  const pop = useCallback(() => {
    setStack((prev) => prev.slice(0, -1));
  }, []);

  const reset = useCallback(() => {
    setStack([]);
  }, []);

  const api = useMemo<ConfigPanelNavApi>(
    () => ({ stack, current: stack[stack.length - 1] ?? null, push, pop, reset }),
    [stack, push, pop, reset]
  );

  return <ConfigPanelNavContext.Provider value={api}>{children}</ConfigPanelNavContext.Provider>;
}
