/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import ReactFlow, {
  Background,
  Controls,
  MiniMap,
  Node,
  Edge,
  Connection,
  useNodesState,
  useEdgesState,
  NodeChange,
  EdgeChange,
  applyNodeChanges,
  applyEdgeChanges,
  ReactFlowProvider,
  BackgroundVariant,
  useReactFlow,
  ConnectionLineType,
  ConnectionMode,
  OnConnectStart,
} from 'reactflow';
import 'reactflow/dist/style.css';

import BaseNode from './nodes/BaseNode';
import DeletableEdge from './edges/DeletableEdge';
import { useAutomationNodes } from '@/hooks/useAutomationNodes';
import { getNodeByType } from '@/lib/automation/nodeTypes';
import { useNodeStatistics } from '@/hooks/useNodeStatistics';
import { getHandleKind, getHandleColor } from '@/lib/automation/handleVisuals';
import type { AutomationNode, AutomationEdge } from '@/types/automation';

interface AutomationCanvasProps {
  automationId: string;
  onNodeClick?: (nodeId: string) => void;
  onEdgeClick?: (edgeId: string) => void;
  onAddElement?: (nodeId: string, elementType: string) => void;
  onTest?: (nodeId: string) => void;
  onNodeDuplicate?: (nodeId: string) => Promise<void>;
  onNodeDelete?: (nodeId: string) => Promise<void>;
  onEdgeCreate?: () => Promise<void>;
  onEdgeDelete?: () => Promise<void>;
  onSelectionChange?: (selectedNodeIds: Set<string>) => void;
  onNodesMoved?: () => void; // Callback quando nodes são movidos
  nodesHook?: ReturnType<typeof useAutomationNodes>; // Hook compartilhado
  onReactFlowInstanceReady?: (instance: ReturnType<typeof useReactFlow>) => void;
  savedViewport?: { x: number; y: number; zoom: number } | null; // Viewport salvo para restaurar
  onViewportChange?: (viewport: { x: number; y: number; zoom: number }) => void; // Callback quando viewport muda
  onConnectEnd?: (params: {
    sourceNodeId: string;
    sourceHandle: string | null;
    position: { x: number; y: number };
  }) => void; // Callback quando conexão é arrastada e solta em área vazia
}

// Tipos de nós customizados para React Flow
const nodeTypes = {
  automation: BaseNode,
};

// Tipos de edge customizados: 'deletable' adiciona botão X + suporte a Delete/Backspace
const edgeTypes = {
  deletable: DeletableEdge,
};

function AutomationCanvasInner({
  automationId,
  onNodeClick,
  onEdgeClick,
  onAddElement,
  onTest,
  onNodeDuplicate,
  onNodeDelete,
  onEdgeCreate,
  onEdgeDelete,
  onSelectionChange,
  onNodesMoved,
  nodesHook,
  onReactFlowInstanceReady,
  savedViewport,
  onViewportChange,
  onConnectEnd,
}: AutomationCanvasProps) {
  // Usar hook compartilhado se fornecido, senão criar novo
  const internalHook = useAutomationNodes(automationId);
  const {
    nodes: dbNodes,
    edges: dbEdges,
    loading,
    fetchNodesAndEdges,
    createNode,
    updateNodePositions,
    deleteNode,
    createEdge,
    deleteEdge,
  } = nodesHook || internalHook;

  // Buscar estatísticas dos nós
  const nodeIds = dbNodes.map(n => n.id);
  const { getNodeStatistics } = useNodeStatistics(automationId, nodeIds);

  // Hook do React Flow para converter coordenadas
  const reactFlowInstance = useReactFlow();

  // Expor instância do React Flow para controles externos e restaurar viewport
  useEffect(() => {
    if (onReactFlowInstanceReady && reactFlowInstance) {
      onReactFlowInstanceReady(reactFlowInstance);
    }
  }, [reactFlowInstance, onReactFlowInstanceReady]);

  // Restaurar viewport salvo quando disponível (apenas uma vez)
  const hasRestoredViewport = useRef(false);
  useEffect(() => {
    if (reactFlowInstance && savedViewport && !hasRestoredViewport.current) {
      // Usar setTimeout para garantir que o React Flow está pronto
      setTimeout(() => {
        // Não reabrir com um zoom gigante que ficou salvo — confunde e "prende"
        // o usuário ampliado. Acima de 1x, enquadra tudo (recentra) em vez de restaurar.
        if (savedViewport!.zoom > 1) {
          reactFlowInstance.fitView({ padding: 0.2, maxZoom: 1, duration: 0 });
        } else {
          reactFlowInstance.setViewport(savedViewport!, { duration: 0 });
        }
        hasRestoredViewport.current = true;
      }, 100);
    }
  }, [reactFlowInstance, savedViewport]);

  // Resetar flag quando automationId mudar
  useEffect(() => {
    hasRestoredViewport.current = false;
  }, [automationId]);

  const [nodes, setNodes] = useNodesState([]);
  const [edges, setEdges] = useEdgesState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [draggedNodes, setDraggedNodes] = useState<Set<string>>(new Set());
  const [pendingPositionUpdates, setPendingPositionUpdates] = useState<
    Map<string, { x: number; y: number }>
  >(new Map());
  const [recentlyMovedNodes, setRecentlyMovedNodes] = useState<Set<string>>(new Set());

  // Handler para deletar nó
  const handleDeleteNode = useCallback(
    async (nodeId: string) => {
      if (onNodeDelete) {
        await onNodeDelete(nodeId);
      } else {
        await deleteNode(nodeId);
      }
    },
    [deleteNode, onNodeDelete]
  );

  // Converter nodes do DB para formato React Flow
  const convertDBNodesToReactFlow = useCallback(
    (dbNodes: AutomationNode[]): Node[] => {
      return dbNodes.map((node) => {
        const catalogItem = getNodeByType(node.node_type, node.node_subtype);
        const statistics = getNodeStatistics(node.id);

        return {
          id: node.id,
          type: 'automation',
          position: { x: node.position_x, y: node.position_y },
          data: {
            label: node.label || catalogItem?.label || node.node_subtype,
            nodeType: node.node_type,
            nodeSubtype: node.node_subtype,
            icon: catalogItem?.icon,
            color: catalogItem?.color,
            description: catalogItem?.description,
            config: node.config,
            statistics,
            automationId,
            onEdit: onNodeClick,
            onDelete: handleDeleteNode,
            onDuplicate: onNodeDuplicate ? async (nodeId: string) => {
              await onNodeDuplicate(nodeId);
            } : undefined,
            onAddElement: onAddElement,
            onTest: onTest,
          },
        };
      });
    },
    [automationId, onNodeClick, handleDeleteNode, getNodeStatistics, onAddElement, onTest, onNodeDuplicate]
  );

  // Memoizar rfNodes para evitar re-calculo desnecessário
  const rfNodes = useMemo(() => convertDBNodesToReactFlow(dbNodes), [dbNodes, convertDBNodesToReactFlow]);

  // Converter edges do DB para formato React Flow
  const convertDBEdgesToReactFlow = useCallback((dbEdges: AutomationEdge[]): Edge[] => {
    return dbEdges.map((edge) => {
      // Determinar label baseado no source_handle
      let label = edge.label;
      if (!label) {
        if (edge.source_handle === 'true') {
          label = 'Todas as condições forem verdadeiras';
        } else if (edge.source_handle === 'false') {
          label = 'Quando não atender as condições';
        } else if (edge.condition_type) {
          // Usar condition_type como fallback
          label = edge.condition_type === 'if_true' ? 'Se SIM' : edge.condition_type === 'if_false' ? 'Se NÃO' : '';
        } else if (
          edge.source_handle &&
          edge.source_handle !== 'true' &&
          edge.source_handle !== 'false' &&
          edge.source_handle !== 'null' &&
          edge.source_handle !== 'undefined'
        ) {
          // Fallback para edges de switch/randomizer: usar o próprio handle como label legível
          label = edge.source_handle;
        }
      }

      // Determinar cor baseado no tipo de conexão — via handleVisuals (fonte única com
      // BaseNode). Comportamento preservado por construção: true=success, false=destructive,
      // default/null=border-visible; NOVO: timeout=warning, botão (btn_*)=primary.
      const strokeColor = getHandleColor(getHandleKind(edge.source_handle));

      // Converter handles: se for null, undefined ou string inválida ('null'/'undefined'/''),
      // usar undefined (handle padrão sem ID).
      // IMPORTANTE: 'default' é um handle real (switch/randomizer) — NÃO converter.
      const normalizeHandle = (handle: string | null | undefined): string | undefined => {
        // Se for null ou undefined, retornar undefined
        if (handle === null || handle === undefined) {
          return undefined;
        }

        // Se for string, verificar se é um valor inválido
        if (typeof handle === 'string') {
          const trimmed = handle.trim().toLowerCase();
          // Converter apenas strings genuinamente inválidas (não 'default')
          if (trimmed === '' || trimmed === 'null' || trimmed === 'undefined') {
            return undefined;
          }
          return handle.trim();
        }

        return undefined;
      };
      
      const sourceHandle = normalizeHandle(edge.source_handle);
      const targetHandle = normalizeHandle(edge.target_handle);

      return {
        id: edge.id,
        source: edge.source_node_id,
        target: edge.target_node_id,
        // Garantir que nunca passamos a string "undefined" - sempre undefined (valor) ou string válida
        sourceHandle: sourceHandle,
        targetHandle: targetHandle,
        label: label,
        labelStyle: {
          fill: strokeColor,
          fontWeight: 500,
          fontSize: 10,
          fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        },
        labelBgStyle: {
          fill: 'hsl(var(--card))',
          fillOpacity: 0.9,
        },
        type: 'deletable',
        animated: true,
        style: {
          stroke: strokeColor,
          strokeWidth: 2,
        },
      };
    });
  }, []);

  // Memoizar rfEdges para evitar re-calculo desnecessário
  const rfEdges = useMemo(() => convertDBEdgesToReactFlow(dbEdges), [dbEdges, convertDBEdgesToReactFlow]);

  // Carregar dados iniciais apenas quando automationId mudar
  useEffect(() => {
    fetchNodesAndEdges();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [automationId]); // Removido fetchNodesAndEdges da dependência

  // Sincronizar DB nodes com React Flow (sem sobrescrever nós existentes)
  const prevDbNodesRef = useRef<AutomationNode[]>([]);
  useEffect(() => {
    // Não sincronizar durante o drag para evitar conflitos
    if (loading || isDragging) {
      return;
    }

    // Verificar se realmente houve mudanças nos nodes do banco
    const nodesChanged = 
      prevDbNodesRef.current.length !== dbNodes.length ||
      prevDbNodesRef.current.some((prevNode, idx) => {
        const currentNode = dbNodes[idx];
        if (!currentNode || prevNode.id !== currentNode.id) return true;
        // Verificar mudanças significativas (exceto posição, que é gerenciada separadamente)
        return (
          prevNode.node_type !== currentNode.node_type ||
          prevNode.node_subtype !== currentNode.node_subtype ||
          prevNode.label !== currentNode.label ||
          JSON.stringify(prevNode.config) !== JSON.stringify(currentNode.config)
        );
      });

    // Atualizar referência
    prevDbNodesRef.current = dbNodes;

    // Se não houve mudanças reais, não sincronizar
    if (!nodesChanged && prevDbNodesRef.current.length > 0) {
      return;
    }

    // Mesclar com nós existentes, preservando posições que foram editadas localmente
    setNodes((currentNodes) => {
      // Se não há nós atuais, apenas setar os novos
      if (currentNodes.length === 0) {
        return rfNodes;
      }

      // Criar mapa de nós atuais por ID para preservar posições durante drag
      const currentNodesMap = new Map(currentNodes.map(n => [n.id, n]));

      // Para cada nó do banco - preservar posição local se o node estiver sendo arrastado ou foi movido recentemente
      const mergedNodes = rfNodes.map(dbNode => {
        const currentNode = currentNodesMap.get(dbNode.id);
        // Se o node está sendo arrastado ou foi movido recentemente, preservar a posição local
        if (currentNode && (draggedNodes.has(dbNode.id) || recentlyMovedNodes.has(dbNode.id))) {
          return {
            ...dbNode,
            position: currentNode.position, // Preservar posição local durante drag ou após movimento recente
          };
        }
        // Se há um node atual e a posição é diferente da do banco, pode ser que ainda não foi sincronizado
        // Preservar a posição local se ela for significativamente diferente (mais de 5px)
        if (currentNode) {
          const dbPosition = { x: dbNode.position.x, y: dbNode.position.y };
          const currentPosition = currentNode.position;
          const distance = Math.sqrt(
            Math.pow(dbPosition.x - currentPosition.x, 2) + 
            Math.pow(dbPosition.y - currentPosition.y, 2)
          );
          // Se a distância for maior que 5px, preservar posição local (pode estar sendo movido)
          if (distance > 5) {
            return {
              ...dbNode,
              position: currentNode.position,
            };
          }
        }
        // Caso contrário, usar posição do banco
        return dbNode;
      });

      // Adicionar nós temporários que ainda não estão no banco
      currentNodes.forEach(node => {
        if (node.id.startsWith('temp-') && !rfNodes.find(n => n.id === node.id)) {
          mergedNodes.push(node);
        }
      });

      return mergedNodes;
    });
  }, [rfNodes, dbNodes, loading, setNodes, isDragging, draggedNodes, recentlyMovedNodes]);

  // Sincronizar DB edges com React Flow
  useEffect(() => {
    // Os edges renderizados vêm de rfEdges (memoizado). A antiga limpeza de handles inválidos
    // (cleanedEdges + updateEdgeHandles) era dead code: o resultado nunca era usado e o
    // updateEdgeHandles nunca foi exportado pelo hook (sempre undefined) — removido.
    if (!loading) {
      setEdges(rfEdges);
    }
  }, [rfEdges, loading, setEdges]);

  // Handler para criar nova conexão
  const onConnect = useCallback(
    async (connection: Connection) => {
      if (!connection.source || !connection.target) return;

      // Criar edge no banco
      // Se não há handle específico, usar null (handle padrão sem ID)
      const edge = await createEdge({
        automation_id: automationId,
        source_node_id: connection.source,
        target_node_id: connection.target,
        source_handle: connection.sourceHandle || undefined,
        target_handle: connection.targetHandle || undefined,
        condition_type: connection.sourceHandle || 'default',
      });

      if (edge) {
        // Recarregar edges para garantir sincronização
        await fetchNodesAndEdges();
        
        // Notificar criação de edge para histórico
        if (onEdgeCreate) {
          await onEdgeCreate();
        }
      }
    },
    [automationId, createEdge, fetchNodesAndEdges, onEdgeCreate]
  );

  // Handler customizado para mudanças nos nós
  const handleNodesChange = useCallback(
    (changes: NodeChange[]) => {
      let hasActiveDrag = false;
      const newDraggedNodes = new Set<string>();

      // Processar mudanças de posição
      changes.forEach((change) => {
        if (change.type === 'position' && change.dragging) {
          hasActiveDrag = true;
          newDraggedNodes.add(change.id);
        }
      });

      // Detectar quando drag TERMINOU (estava arrastando mas agora não está mais)
      if (!hasActiveDrag && isDragging) {
        // Marcar nodes como recém-movidos ANTES de qualquer sincronização
        setRecentlyMovedNodes(new Set(draggedNodes));
        
        // Pegar posições finais dos nós que estavam sendo arrastados
        setNodes((currentNodes) => {
          const updates = new Map<string, { x: number; y: number }>();

          currentNodes.forEach((node) => {
            if (draggedNodes.has(node.id)) {
              updates.set(node.id, node.position);
            }
          });

          if (updates.size > 0) {
            setPendingPositionUpdates(updates);
          }

          return applyNodeChanges(changes, currentNodes);
        });

        setIsDragging(false);
        setDraggedNodes(new Set());
      } else {
        // Aplicar mudanças normalmente
        setNodes((nds) => applyNodeChanges(changes, nds));

        if (hasActiveDrag) {
          setIsDragging(true);
          setDraggedNodes(newDraggedNodes);
        }
      }

      // Seleção é gerenciada via onSelectionChange do ReactFlow
    },
    [setNodes, isDragging, draggedNodes]
  );

  // Salvar posições quando terminar de arrastar
  useEffect(() => {
    if (!isDragging && pendingPositionUpdates.size > 0) {
      const updates = Array.from(pendingPositionUpdates.entries()).map(([id, position]) => ({
        id,
        x: position.x,
        y: position.y,
      }));

      // As posições já foram marcadas como recém-movidas no handleNodesChange
      // Agora apenas salvamos no banco
      updateNodePositions(updates);
      setPendingPositionUpdates(new Map());
      
      // Notificar que nodes foram movidos (para salvar no histórico)
      if (onNodesMoved) {
        // Usar setTimeout para garantir que as posições foram atualizadas no banco
        setTimeout(() => {
          onNodesMoved();
        }, 100);
      }

      // Remover da lista de nodes recém-movidos após um delay para permitir sincronização
      // Usar um delay maior para garantir que o banco foi atualizado e a próxima sincronização pega a posição correta
      setTimeout(() => {
        setRecentlyMovedNodes(prev => {
          const updated = new Set(prev);
          updates.forEach(u => updated.delete(u.id));
          return updated;
        });
      }, 800); // Delay de 800ms para garantir que o banco foi atualizado e sincronizado
    }
  }, [isDragging, pendingPositionUpdates, updateNodePositions, onNodesMoved]);

  // Handler para mudanças nas edges
  const handleEdgesChange = useCallback(
    async (changes: EdgeChange[]) => {
      setEdges((eds) => applyEdgeChanges(changes, eds));

      // Deletar edge se foi removida
      for (const change of changes) {
        if (change.type === 'remove') {
          await deleteEdge(change.id);
          
          // Notificar deleção de edge para histórico
          if (onEdgeDelete) {
            await onEdgeDelete();
          }
        }
      }
    },
    [setEdges, deleteEdge, onEdgeDelete]
  );

  // Handler para clique em edge
  const handleEdgeClick = useCallback(
    (_event: React.MouseEvent, edge: Edge) => {
      onEdgeClick?.(edge.id);
    },
    [onEdgeClick]
  );

  // Handler para drag over (necessário para permitir drop)
  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  // Handler para drop de novos nós
  const handleDrop = useCallback(
    async (event: React.DragEvent) => {
      event.preventDefault();

      // Pegar dados do nó da sidebar
      const catalogItemJson = event.dataTransfer.getData('application/reactflow');
      if (!catalogItemJson) {
        return;
      }

      try {
        const catalogItem = JSON.parse(catalogItemJson);

        // Usar o React Flow para converter coordenadas do screen para flow
        // Isso leva em conta zoom e pan
        const position = reactFlowInstance.screenToFlowPosition({
          x: event.clientX,
          y: event.clientY,
        });

        // Criar nó DIRETAMENTE no React Flow primeiro (temporário)
        const tempNodeId = `temp-${Date.now()}`;
        const tempNode: Node = {
          id: tempNodeId,
          type: 'automation',
          position: { x: position.x, y: position.y },
          data: {
            label: catalogItem.label,
            nodeType: catalogItem.type,
            nodeSubtype: catalogItem.subtype,
            icon: catalogItem.icon,
            color: catalogItem.color,
            config: catalogItem.defaultConfig || {},
            automationId,
            onEdit: onNodeClick,
            onDelete: handleDeleteNode,
          },
        };

        // Adicionar nó temporário ao canvas IMEDIATAMENTE
        setNodes((nds) => [...nds, tempNode]);

        // Criar nó no banco em background
        const newNode = await createNode({
          automation_id: automationId,
          node_type: catalogItem.type,
          node_subtype: catalogItem.subtype,
          label: catalogItem.label,
          config: catalogItem.defaultConfig || {},
          position_x: position.x,
          position_y: position.y,
        });

        if (newNode) {
          // Remover nó temporário e adicionar o real
          setNodes((nds) => {
            const filtered = nds.filter((n) => n.id !== tempNodeId);

            const catalogItem2 = getNodeByType(newNode.node_type, newNode.node_subtype);
            const realNode: Node = {
              id: newNode.id,
              type: 'automation',
              position: { x: newNode.position_x, y: newNode.position_y },
              data: {
                label: newNode.label || catalogItem2?.label || newNode.node_subtype,
                nodeType: newNode.node_type,
                nodeSubtype: newNode.node_subtype,
                icon: catalogItem2?.icon,
                color: catalogItem2?.color,
                config: newNode.config,
                automationId,
                onEdit: onNodeClick,
                onDelete: handleDeleteNode,
              },
            };

            return [...filtered, realNode];
          });
        } else {
          // Se falhou, remover o temporário
          setNodes((nds) => nds.filter((n) => n.id !== tempNodeId));
        }
      } catch (error) {
        console.error('[AutomationCanvas] Error dropping node:', error);
      }
    },
    [automationId, createNode, reactFlowInstance, onNodeClick, handleDeleteNode, setNodes]
  );

  // Estado para rastrear conexão em andamento
  const connectingNodeId = useRef<{ nodeId: string; handleId: string | null } | null>(null);

  // Handler quando usuário inicia arraste de conexão
  const handleConnectStart = useCallback(
    (_: any, params: { nodeId: string; handleId: string | null }) => {
      connectingNodeId.current = params;
    },
    []
  );

  // Handler quando usuário solta a conexão
  const handleConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent) => {
      // Se temos um nó de origem e callback, verificar se não conectou em outro nó
      if (connectingNodeId.current && onConnectEnd) {
        // Verificar se o evento foi sobre um elemento de nó (target)
        const target = (event as MouseEvent).target as HTMLElement;
        const isOnNode = target.closest('.react-flow__node');

        // Se não soltou sobre um nó, abrir dialog
        if (!isOnNode) {
          // Converter posição do mouse para coordenadas do canvas
          const position = reactFlowInstance.screenToFlowPosition({
            x: (event as MouseEvent).clientX,
            y: (event as MouseEvent).clientY,
          });

          onConnectEnd({
            sourceNodeId: connectingNodeId.current.nodeId,
            sourceHandle: connectingNodeId.current.handleId,
            position,
          });
        }
      }

      // Limpar estado
      connectingNodeId.current = null;
    },
    [reactFlowInstance, onConnectEnd]
  );

  return (
    <div
      className="w-full h-full"
      onDrop={handleDrop}
      onDragOver={handleDragOver}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={handleNodesChange}
        onEdgesChange={handleEdgesChange}
        onConnect={onConnect}
        onConnectStart={handleConnectStart as OnConnectStart}
        onConnectEnd={handleConnectEnd}
        onEdgeClick={handleEdgeClick}
        onSelectionChange={(params) => {
          // Atualizar seleção de forma assíncrona
          if (onSelectionChange) {
            const selectedIds = new Set(params.nodes.map(n => n.id));
            setTimeout(() => {
              onSelectionChange(selectedIds);
            }, 0);
          }
        }}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        deleteKeyCode={['Backspace', 'Delete']} // Selecionar a conexão + Delete/Backspace remove só ela
        fitView={!savedViewport} // Só fazer fitView se não houver viewport salvo
        // Cap do zoom automático (fit inicial): nunca abrir além de 1x, com folga.
        // Zoom manual continua até maxZoom (2x). Sem isso, um fluxo de poucos nós
        // ampliava até 2x e abria com os blocos gigantes.
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        minZoom={0.3}
        maxZoom={2}
        defaultViewport={savedViewport || { x: 0, y: 0, zoom: 0.7 }}
        onMoveEnd={(_event, viewport) => {
          // Salvar viewport apenas quando terminar de mover (evita chamadas excessivas)
          if (onViewportChange) {
            onViewportChange(viewport);
          }
        }}
        attributionPosition="bottom-left"
        nodeExtent={undefined}
        nodesDraggable={true}
        nodesConnectable={true}
        elementsSelectable={true}
        selectNodesOnDrag={false}
        connectionLineStyle={{ strokeWidth: 2, stroke: 'hsl(var(--primary))' }}
        connectionLineType={ConnectionLineType.SmoothStep}
        defaultEdgeOptions={{
          type: 'deletable',
          animated: true,
          style: { strokeWidth: 1.5, stroke: 'hsl(var(--border-visible))' },
        }}
        connectionMode={ConnectionMode.Loose}
        snapToGrid={false}
        snapGrid={[15, 15]}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} />
        <Controls showInteractive={false} />
        {/* Fase 104-04b: maskColor removido — vira atributo `fill` no SVG e não aceita
            var(); a regra CSS `.react-flow__minimap-mask` (index.css) vence o default
            do React Flow e fica theme-aware (regra CSS > presentation attribute). */}
        <MiniMap
          className="hidden lg:block"
          nodeColor={() => 'hsl(var(--primary))'}
          nodeStrokeColor={() => 'hsl(var(--primary) / 0.5)'}
          nodeStrokeWidth={2}
          zoomable
          pannable
        />
      </ReactFlow>
    </div>
  );
}

export function AutomationCanvas(props: AutomationCanvasProps) {
  return (
    <ReactFlowProvider>
      <AutomationCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
