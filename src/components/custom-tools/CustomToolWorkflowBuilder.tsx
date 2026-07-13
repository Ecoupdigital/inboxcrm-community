/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useCallback } from 'react';
import { ReactFlowProvider } from 'reactflow';
import { CustomToolStep, CustomToolConnection } from '@/hooks/useCustomTools';
import { CustomToolFlowEditor } from './CustomToolFlowEditor';
import { StepTypesSidebar, StepType } from './StepTypesSidebar';
import { Button } from '@/components/ui/button';
import { Trash2, } from 'lucide-react';
import { toast } from 'sonner';

interface CustomToolWorkflowBuilderProps {
  steps: CustomToolStep[];
  connections: CustomToolConnection[];
  onStepsChange: (steps: CustomToolStep[]) => void;
  onConnectionsChange: (connections: CustomToolConnection[]) => void;
  readonly?: boolean;
}

export function CustomToolWorkflowBuilder({
  steps,
  connections,
  onStepsChange,
  onConnectionsChange,
  readonly = false,
}: CustomToolWorkflowBuilderProps) {
  const [selectedNodes, setSelectedNodes] = useState<string[]>([]);

  // Adicionar novo step
  const handleAddStep = useCallback(
    (stepType: StepType) => {
      if (readonly) return;

      const newStep: CustomToolStep = {
        id: `step_${Date.now()}`,
        type: stepType.type as any,
        label: stepType.label,
        config: stepType.defaultConfig,
        position: {
          x: Math.random() * 400 + 50,
          y: Math.random() * 300 + 50,
        },
      };

      onStepsChange([...steps, newStep]);
      toast.success(`Step "${stepType.label}" adicionado!`);
    },
    [steps, onStepsChange, readonly]
  );

  // Deletar steps selecionados
  const handleDeleteSelected = useCallback(() => {
    if (readonly || selectedNodes.length === 0) return;

    const updatedSteps = steps.filter((step) => !selectedNodes.includes(step.id));
    const updatedConnections = connections.filter(
      (conn) =>
        !selectedNodes.includes(conn.source) &&
        !selectedNodes.includes(conn.target)
    );

    onStepsChange(updatedSteps);
    onConnectionsChange(updatedConnections);
    setSelectedNodes([]);

    toast.success(`${selectedNodes.length} step(s) deletado(s)`);
  }, [steps, connections, selectedNodes, onStepsChange, onConnectionsChange, readonly]);

  // Limpar tudo
  const handleClearAll = useCallback(() => {
    if (readonly) return;

    if (steps.length === 0) return;

    if (confirm('Tem certeza que deseja limpar todo o workflow?')) {
      onStepsChange([]);
      onConnectionsChange([]);
      toast.success('Workflow limpo');
    }
  }, [steps, onStepsChange, onConnectionsChange, readonly]);

  return (
    <div className="flex flex-col sm:flex-row gap-4 h-auto sm:h-[700px]">
      {/* Sidebar */}
      {!readonly && (
        <div className="w-full sm:w-80 sm:flex-shrink-0">
          <StepTypesSidebar onAddStep={handleAddStep} />
        </div>
      )}

      {/* Flow Editor */}
      <div className="flex-1 flex flex-col gap-2 min-h-[400px]">
        {/* Toolbar */}
        <div className="flex items-center justify-between p-2 border rounded-lg bg-card">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">
              {steps.length} step(s) • {connections.length} conexão(ões)
            </span>
          </div>

          {!readonly && (
            <div className="flex items-center gap-2">
              {selectedNodes.length > 0 && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleDeleteSelected}
                  className="gap-2"
                >
                  <Trash2 className="h-4 w-4" />
                  Deletar ({selectedNodes.length})
                </Button>
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={handleClearAll}
                disabled={steps.length === 0}
              >
                Limpar Tudo
              </Button>
            </div>
          )}
        </div>

        {/* Flow Canvas */}
        <ReactFlowProvider>
          <CustomToolFlowEditor
            steps={steps}
            connections={connections}
            onStepsChange={onStepsChange}
            onConnectionsChange={onConnectionsChange}
            readonly={readonly}
          />
        </ReactFlowProvider>

        {/* Empty State */}
        {steps.length === 0 && !readonly && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="text-center text-muted-foreground">
              <p className="text-lg font-medium mb-2">workflow vazio</p>
              <p className="text-sm">
                arraste ou clique nos steps da barra lateral para comecar
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
