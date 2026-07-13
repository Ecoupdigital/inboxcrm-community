import type { AutomationNode, AutomationEdge } from '@/types/automation';

export interface ClipboardData {
  nodes: AutomationNode[];
  edges: AutomationEdge[];
  timestamp: number;
}

const CLIPBOARD_KEY = 'automation_clipboard';

/**
 * Copia nodes e edges para o clipboard
 */
export function copyToClipboard(nodes: AutomationNode[], edges: AutomationEdge[]): void {
  // Filtrar edges que conectam apenas os nodes selecionados
  const nodeIds = new Set(nodes.map(n => n.id));
  const relevantEdges = edges.filter(
    edge => nodeIds.has(edge.source_node_id) && nodeIds.has(edge.target_node_id)
  );

  const clipboardData: ClipboardData = {
    nodes: nodes.map(node => ({ ...node })),
    edges: relevantEdges.map(edge => ({ ...edge })),
    timestamp: Date.now(),
  };

  try {
    localStorage.setItem(CLIPBOARD_KEY, JSON.stringify(clipboardData));
  } catch (error) {
    console.error('Error saving to clipboard:', error);
  }
}

/**
 * Lê dados do clipboard
 */
export function readFromClipboard(): ClipboardData | null {
  try {
    const data = localStorage.getItem(CLIPBOARD_KEY);
    if (!data) return null;

    const clipboardData = JSON.parse(data) as ClipboardData;
    
    // Verificar se os dados não são muito antigos (24 horas)
    const maxAge = 24 * 60 * 60 * 1000; // 24 horas em ms
    if (Date.now() - clipboardData.timestamp > maxAge) {
      localStorage.removeItem(CLIPBOARD_KEY);
      return null;
    }

    return clipboardData;
  } catch (error) {
    console.error('Error reading from clipboard:', error);
    return null;
  }
}

/**
 * Limpa o clipboard
 */
export function clearClipboard(): void {
  try {
    localStorage.removeItem(CLIPBOARD_KEY);
  } catch (error) {
    console.error('Error clearing clipboard:', error);
  }
}

/**
 * Verifica se há dados no clipboard
 */
export function hasClipboardData(): boolean {
  return readFromClipboard() !== null;
}

