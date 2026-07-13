/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useCallback, useMemo } from 'react';
import ReactFlow, {
  Node,
  Edge,
  Controls,
  Background,
  useNodesState,
  useEdgesState,
  addEdge,
  Connection,
  MarkerType,
  BackgroundVariant,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { CustomToolStep, CustomToolConnection } from '@/hooks/useCustomTools';

// Node types customizados (vamos criar componentes específicos depois)
import StepNode from './nodes/StepNode';

const nodeTypes = {
  step: StepNode,
};

interface CustomToolFlowEditorProps {
  steps: CustomToolStep[];
  connections: CustomToolConnection[];
  onStepsChange: (steps: CustomToolStep[]) => void;
  onConnectionsChange: (connections: CustomToolConnection[]) => void;
  readonly?: boolean;
}

export function CustomToolFlowEditor({
  steps,
  connections,
  onStepsChange,
  onConnectionsChange,
  readonly = false,
}: CustomToolFlowEditorProps) {
  // Converter steps para nodes do React Flow.
  // Tools antigas (pré-fase 49) podem ter steps salvos sem `position` no JSONB.
  // React Flow crasha em `setNodes` se position for undefined — fallback pra grid layout.
  const initialNodes: Node[] = useMemo(() => {
    return steps.map((step, idx) => ({
      id: step.id,
      type: 'step',
      position: step.position ?? { x: 100 + (idx % 3) * 280, y: 100 + Math.floor(idx / 3) * 160 },
      data: {
        label: step.label ?? step.type ?? step.id,
        type: step.type,
        config: step.config,
      },
    }));
  }, [steps]);

  // Converter connections para edges do React Flow
  const initialEdges: Edge[] = useMemo(() => {
    return connections.map((conn) => ({
      id: conn.id,
      source: conn.source,
      target: conn.target,
      sourceHandle: conn.sourceHandle,
      targetHandle: conn.targetHandle,
      markerEnd: {
        type: MarkerType.ArrowClosed,
      },
      animated: true,
    }));
  }, [connections]);

  const [nodes, , onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  // Atualizar steps quando nodes mudarem
  const handleNodesChange = useCallback(
    (changes: any) => {
      onNodesChange(changes);

      // Atualizar steps com novas posições
      const updatedSteps = nodes.map((node) => ({
        id: node.id,
        type: node.data.type,
        label: node.data.label,
        config: node.data.config,
        position: node.position,
      }));
      onStepsChange(updatedSteps);
    },
    [nodes, onNodesChange, onStepsChange]
  );

  // Adicionar conexão
  const onConnect = useCallback(
    (connection: Connection) => {
      if (readonly) return;

      const newEdge = {
        id: `${connection.source}-${connection.target}`,
        source: connection.source!,
        target: connection.target!,
        sourceHandle: connection.sourceHandle || undefined,
        targetHandle: connection.targetHandle || undefined,
        markerEnd: {
          type: MarkerType.ArrowClosed,
        },
        animated: true,
      };

      setEdges((eds) => addEdge(newEdge, eds));

      // Atualizar connections
      const newConnection: CustomToolConnection = {
        id: newEdge.id,
        source: newEdge.source,
        target: newEdge.target,
        sourceHandle: newEdge.sourceHandle,
        targetHandle: newEdge.targetHandle,
      };

      onConnectionsChange([...connections, newConnection]);
    },
    [connections, onConnectionsChange, readonly, setEdges]
  );

  // Atualizar edges quando mudarem
  const handleEdgesChange = useCallback(
    (changes: any) => {
      onEdgesChange(changes);

      // Atualizar connections
      const updatedConnections = edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        sourceHandle: edge.sourceHandle,
        targetHandle: edge.targetHandle,
      }));
      onConnectionsChange(updatedConnections as unknown as CustomToolConnection[]);
    },
    [edges, onEdgesChange, onConnectionsChange]
  );

  return (
    <div className="w-full h-[500px] border rounded-lg bg-muted/30">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={handleNodesChange}
        onEdgesChange={handleEdgesChange}
        onConnect={onConnect}
        nodeTypes={nodeTypes}
        fitView
        attributionPosition="bottom-left"
      >
        <Controls />
        <Background variant={BackgroundVariant.Dots} gap={12} size={1} />
      </ReactFlow>
    </div>
  );
}
