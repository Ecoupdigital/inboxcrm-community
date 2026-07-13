import { useState, useCallback, useRef } from 'react';
import type { AutomationNode, AutomationEdge } from '@/types/automation';

interface AutomationState {
  nodes: AutomationNode[];
  edges: AutomationEdge[];
}

interface HistoryEntry {
  state: AutomationState;
  timestamp: number;
}

const MAX_HISTORY_SIZE = 50;

export function useAutomationHistory(initialNodes: AutomationNode[], initialEdges: AutomationEdge[]) {
  const [history, setHistory] = useState<HistoryEntry[]>(() => {
    const initialEntry = { 
      state: { 
        nodes: initialNodes.map(n => ({ ...n })), 
        edges: initialEdges.map(e => ({ ...e })) 
      }, 
      timestamp: Date.now() 
    };
    return [initialEntry];
  });
  const [currentIndex, setCurrentIndex] = useState(0);
  const isUndoingRef = useRef(false);
  const isResettingRef = useRef(false);
  
  // Refs para acessar valores mais recentes
  const historyRef = useRef(history);
  const currentIndexRef = useRef(currentIndex);
  
  // Atualizar refs quando state mudar
  historyRef.current = history;
  currentIndexRef.current = currentIndex;

  const currentState = history[currentIndex]?.state || { nodes: initialNodes, edges: initialEdges };

  const canUndo = currentIndex > 0;
  const canRedo = currentIndex < history.length - 1;

  const saveState = useCallback((nodes: AutomationNode[], edges: AutomationEdge[]) => {
    // Não salvar se estiver desfazendo/refazendo ou resetando
    if (isUndoingRef.current || isResettingRef.current) {
      return;
    }

    // Validar que temos dados válidos
    if (!nodes || !edges) {
      return;
    }

    // Criar cópia profunda do estado para evitar referências
    const nodesCopy = nodes.map(n => ({ ...n }));
    const edgesCopy = edges.map(e => ({ ...e }));
    const newState: AutomationState = { nodes: nodesCopy, edges: edgesCopy };
    const newEntry: HistoryEntry = { state: newState, timestamp: Date.now() };

    setHistory((prev) => {
      const currentIdx = currentIndexRef.current;
      // Remover entradas futuras se houver (quando fazemos nova ação após undo)
      const trimmedHistory = prev.slice(0, currentIdx + 1);
      
      // Verificar se o novo estado é diferente do último estado salvo
      const lastState = trimmedHistory[trimmedHistory.length - 1]?.state;
      if (lastState) {
        const nodesChanged = JSON.stringify(lastState.nodes) !== JSON.stringify(newState.nodes);
        const edgesChanged = JSON.stringify(lastState.edges) !== JSON.stringify(newState.edges);
        if (!nodesChanged && !edgesChanged) {
          // Estado não mudou, não adicionar ao histórico
          return prev;
        }
      }
      
      // Adicionar novo estado
      const updatedHistory = [...trimmedHistory, newEntry];
      
      // Limitar tamanho do histórico
      const finalHistory = updatedHistory.length > MAX_HISTORY_SIZE 
        ? updatedHistory.slice(-MAX_HISTORY_SIZE)
        : updatedHistory;
      
      // Atualizar índice para apontar para o último elemento
      const newIndex = finalHistory.length - 1;
      setCurrentIndex(newIndex);
      
      return finalHistory;
    });
  }, []);

  const undo = useCallback((): AutomationState | null => {
    const idx = currentIndexRef.current;
    const hist = historyRef.current;
    
    if (idx <= 0) {
      return null;
    }

    // Garantir que o índice não está fora dos limites
    if (idx >= hist.length) {
      const correctedIdx = hist.length - 1;
      setCurrentIndex(correctedIdx);
      return null;
    }

    isUndoingRef.current = true;
    
    // Obter o estado anterior antes de atualizar o índice
    const previousState = hist[idx - 1]?.state || null;
    
    // Atualizar o índice
    setCurrentIndex(idx - 1);
    
    // Resetar flag após um delay
    setTimeout(() => {
      isUndoingRef.current = false;
    }, 100);

    return previousState;
  }, []);

  const redo = useCallback((): AutomationState | null => {
    const idx = currentIndexRef.current;
    const hist = historyRef.current;
    
    if (idx >= hist.length - 1) {
      return null;
    }

    // Garantir que o índice não está fora dos limites
    if (idx < 0) {
      setCurrentIndex(0);
      return null;
    }

    isUndoingRef.current = true;
    
    // Obter o próximo estado antes de atualizar o índice
    const nextState = hist[idx + 1]?.state || null;
    
    // Atualizar o índice
    setCurrentIndex(idx + 1);
    
    // Resetar flag após um delay
    setTimeout(() => {
      isUndoingRef.current = false;
    }, 100);

    return nextState;
  }, []);

  const reset = useCallback((nodes: AutomationNode[], edges: AutomationEdge[]) => {
    isResettingRef.current = true;
    const nodesCopy = nodes.map(n => ({ ...n }));
    const edgesCopy = edges.map(e => ({ ...e }));
    setHistory([{ state: { nodes: nodesCopy, edges: edgesCopy }, timestamp: Date.now() }]);
    setCurrentIndex(0);
    setTimeout(() => {
      isResettingRef.current = false;
    }, 100);
  }, []);

  return {
    currentState,
    canUndo,
    canRedo,
    saveState,
    undo,
    redo,
    reset,
  };
}
