/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import type {
  AutomationNode,
  AutomationEdge,
  CreateNodeInput,
  UpdateNodeInput,
  CreateEdgeInput,
} from '@/types/automation';

export function useAutomationNodes(automationId: string, opts?: { draft?: boolean }) {
  const { toast } = useToast();
  const [nodes, setNodes] = useState<AutomationNode[]>([]);
  const [edges, setEdges] = useState<AutomationEdge[]>([]);
  const [loading, setLoading] = useState(false);

  // Fase 77: persistência draft-aware. Com draft=false (default) usa as tabelas ATIVAS —
  // comportamento byte-idêntico ao anterior (backward-compat para orgs sem a flag).
  // Com draft=true, todo CRUD atinge as tabelas espelho (estrutura idêntica via LIKE).
  const draft = opts?.draft === true;
  const NODES_TABLE = draft ? 'automation_draft_nodes_crmecoup' : 'automation_nodes_crmecoup';
  const EDGES_TABLE = draft ? 'automation_draft_edges_crmecoup' : 'automation_edges_crmecoup';

  // Fetch nodes and edges
  const fetchNodesAndEdges = useCallback(async () => {
    if (!automationId) {
      return { nodes: [], edges: [] };
    }

    try {
      setLoading(true);

      // Fetch nodes
      const { data: nodesData, error: nodesError } = await supabase
        .from(NODES_TABLE as 'automation_nodes_crmecoup')
        .select('*')
        .eq('automation_id', automationId)
        .order('created_at');

      if (nodesError) {
        throw nodesError;
      }

      // Fetch edges
      const { data: edgesData, error: edgesError } = await supabase
        .from(EDGES_TABLE as 'automation_edges_crmecoup')
        .select('*')
        .eq('automation_id', automationId)
        .order('created_at');

      if (edgesError) {
        throw edgesError;
      }

      const nodesArray = nodesData || [];
      const edgesArray = edgesData || [];
      
      setNodes(nodesArray as unknown as AutomationNode[]);
      setEdges(edgesArray as unknown as AutomationEdge[]);
      
      return { nodes: nodesArray, edges: edgesArray };
    } catch (error: any) {
      toast({
        title: 'Erro ao carregar workflow',
        description: error.message,
        variant: 'destructive',
      });
      return { nodes: [], edges: [] };
    } finally {
      setLoading(false);
    }
  }, [automationId, toast, NODES_TABLE, EDGES_TABLE]);

  // Create node
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const createNode = async (input: CreateNodeInput) => {
    try {
      const { data, error } = await supabase
        .from(NODES_TABLE as 'automation_nodes_crmecoup')
        .insert({
          // Fase 107-04: preserva o id quando fornecido (import/instalação de template).
          ...(input.id ? { id: input.id } : {}),
          automation_id: input.automation_id,
          node_type: input.node_type,
          node_subtype: input.node_subtype,
          label: input.label,
          config: input.config,
          position_x: input.position_x,
          position_y: input.position_y,
        })
        .select()
        .single();

      if (error) throw error;

      setNodes((prev) => [...prev, data as unknown as AutomationNode]);
      return data as unknown as AutomationNode;
    } catch (error: any) {
      console.error('Error creating node:', error);
      toast({
        title: 'Erro ao criar nó',
        description: error.message,
        variant: 'destructive',
      });
      return null;
    }
  };

  // Update node
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const updateNode = async (id: string, input: UpdateNodeInput) => {
    try {
      const { data, error } = await supabase
        .from(NODES_TABLE as 'automation_nodes_crmecoup')
        .update(input)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      setNodes((prev) => prev.map((n) => (n.id === id ? (data as unknown as AutomationNode) : n)));
      return data as unknown as AutomationNode;
    } catch (error: any) {
      console.error('Error updating node:', error);
      toast({
        title: 'Erro ao atualizar nó',
        description: error.message,
        variant: 'destructive',
      });
      return null;
    }
  };

  // Update node position
  const updateNodePosition = async (id: string, x: number, y: number) => {
    try {
      const { data, error } = await supabase
        .from(NODES_TABLE as 'automation_nodes_crmecoup')
        .update({ position_x: x, position_y: y })
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      setNodes((prev) => prev.map((n) => (n.id === id ? (data as unknown as AutomationNode) : n)));
    } catch (error: any) {
      console.error('Error updating node position:', error);
      // Silently fail for position updates to avoid annoying the user
    }
  };

  // Update multiple node positions (bulk update)
  const updateNodePositions = async (updates: Array<{ id: string; x: number; y: number }>) => {
    try {
      // Batch update no banco de dados
      const promises = updates.map(({ id, x, y }) =>
        supabase
          .from(NODES_TABLE as 'automation_nodes_crmecoup')
          .update({ position_x: x, position_y: y })
          .eq('id', id)
      );

      const results = await Promise.all(promises);

      // supabase-js NÃO rejeita em erro de DB — resolve com `{ error }`. Sem checar cada
      // resultado, falhas de persistência (ex: RLS) sumiam sem nem log. Mantém o no-toast
      // intencional (posição é cosmética), mas ao menos torna o erro debugável no console.
      const failed = results.filter((r) => r.error);
      if (failed.length > 0) {
        console.error(
          `Error updating ${failed.length}/${updates.length} node positions:`,
          failed[0].error,
        );
      }

      // NÃO atualizar o estado local aqui - deixar o React Flow gerenciar durante o drag
      // O estado será sincronizado quando necessário através de fetchNodesAndEdges
    } catch (error: any) {
      console.error('Error updating node positions:', error);
    }
  };

  // Delete node
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const deleteNode = async (id: string) => {
    try {
      const { error } = await supabase
        .from(NODES_TABLE as 'automation_nodes_crmecoup')
        .delete()
        .eq('id', id);

      if (error) throw error;

      setNodes((prev) => prev.filter((n) => n.id !== id));

      // Also remove connected edges
      setEdges((prev) =>
        prev.filter((e) => e.source_node_id !== id && e.target_node_id !== id)
      );

      toast({
        title: 'Nó removido',
        description: 'O nó foi excluído do workflow.',
      });
    } catch (error: any) {
      console.error('Error deleting node:', error);
      toast({
        title: 'Erro ao remover nó',
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  // Create edge (connection)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const createEdge = async (input: CreateEdgeInput) => {
    try {
      const { data, error } = await supabase
        .from(EDGES_TABLE as 'automation_edges_crmecoup')
        .insert({
          automation_id: input.automation_id,
          source_node_id: input.source_node_id,
          target_node_id: input.target_node_id,
          source_handle: input.source_handle || null, // null para handle padrão
          target_handle: input.target_handle || null, // null para handle padrão
          condition_type: input.condition_type || 'default',
          label: input.label,
        })
        .select()
        .single();

      if (error) {
        throw error;
      }

      setEdges((prev) => [...prev, data as AutomationEdge]);
      return data as AutomationEdge;
    } catch (error: any) {
      console.error('Error creating edge:', error);
      toast({
        title: 'Erro ao criar conexão',
        description: error.message,
        variant: 'destructive',
      });
      return null;
    }
  };

  // Delete edge
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const deleteEdge = async (id: string) => {
    try {
      const { error } = await supabase
        .from(EDGES_TABLE as 'automation_edges_crmecoup')
        .delete()
        .eq('id', id);

      if (error) throw error;

      setEdges((prev) => prev.filter((e) => e.id !== id));
    } catch (error: any) {
      console.error('Error deleting edge:', error);
      toast({
        title: 'Erro ao remover conexão',
        description: error.message,
        variant: 'destructive',
      });
    }
  };


  // Update edge label
  const updateEdgeLabel = async (id: string, label: string) => {
    try {
      const { data, error } = await supabase
        .from(EDGES_TABLE as 'automation_edges_crmecoup')
        .update({ label })
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      setEdges((prev) => prev.map((e) => (e.id === id ? (data as AutomationEdge) : e)));
    } catch (error: any) {
      console.error('Error updating edge label:', error);
      toast({
        title: 'Erro ao atualizar conexão',
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  // Aplicar estado completo (para undo/redo)
  const applyState = useCallback(async (stateNodes: AutomationNode[], stateEdges: AutomationEdge[]) => {
    if (!automationId) return;
    
    try {
      setLoading(true);

      // Buscar nodes e edges atuais do banco
      const { data: currentNodes } = await supabase
        .from(NODES_TABLE as 'automation_nodes_crmecoup')
        .select('*')
        .eq('automation_id', automationId);

      const { data: currentEdges } = await supabase
        .from(EDGES_TABLE as 'automation_edges_crmecoup')
        .select('*')
        .eq('automation_id', automationId);

      if (!currentNodes || !currentEdges) return;

      // Identificar diferenças
      const stateNodeIds = new Set(stateNodes.map(n => n.id));

      // Deletar nodes que não estão no estado
      for (const node of currentNodes) {
        if (!stateNodeIds.has(node.id)) {
          await deleteNode(node.id);
        }
      }

      // Criar ou atualizar nodes do estado
      for (const stateNode of stateNodes) {
        const existingNode = currentNodes.find(n => n.id === stateNode.id);
        if (!existingNode) {
          // Criar novo node
          await createNode({
            automation_id: stateNode.automation_id,
            node_type: stateNode.node_type,
            node_subtype: stateNode.node_subtype,
            label: stateNode.label,
            config: stateNode.config,
            position_x: stateNode.position_x,
            position_y: stateNode.position_y,
          });
        } else {
          // Atualizar node existente
          await updateNode(stateNode.id, {
            label: stateNode.label,
            config: stateNode.config,
            position_x: stateNode.position_x,
            position_y: stateNode.position_y,
          });
        }
      }

      // Aplicar edges
      const stateEdgeIds = new Set(stateEdges.map(e => e.id));

      // Deletar edges que não estão no estado
      for (const edge of currentEdges) {
        if (!stateEdgeIds.has(edge.id)) {
          await deleteEdge(edge.id);
        }
      }

      // Criar edges que não existem
      for (const stateEdge of stateEdges) {
        const existingEdge = currentEdges.find(e => e.id === stateEdge.id);
        if (!existingEdge) {
          await createEdge({
            automation_id: stateEdge.automation_id,
            source_node_id: stateEdge.source_node_id,
            target_node_id: stateEdge.target_node_id,
            source_handle: stateEdge.source_handle || undefined,
            target_handle: stateEdge.target_handle || undefined,
            condition_type: stateEdge.condition_type || 'default',
            label: stateEdge.label,
          });
        }
      }

      // Recarregar para sincronizar
      await fetchNodesAndEdges();
    } catch (error: any) {
      console.error('Error applying state:', error);
      toast({
        title: 'Erro ao aplicar estado',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [automationId, deleteNode, createNode, updateNode, deleteEdge, createEdge, fetchNodesAndEdges, toast, NODES_TABLE, EDGES_TABLE]);

  return {
    nodes,
    edges,
    loading,
    fetchNodesAndEdges,
    createNode,
    updateNode,
    updateNodePosition,
    updateNodePositions,
    deleteNode,
    createEdge,
    deleteEdge,
    updateEdgeLabel,
    applyState,
  };
}
