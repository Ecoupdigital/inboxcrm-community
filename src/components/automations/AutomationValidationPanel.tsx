import { AlertCircle, CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import type { AutomationValidationResult, ValidationError } from '@/lib/automation/validator';

interface AutomationValidationPanelProps {
  validation: AutomationValidationResult;
  onClose?: () => void;
  onNodeClick?: (nodeId: string) => void;
}

export function AutomationValidationPanel({
  validation,
  onClose,
  onNodeClick,
}: AutomationValidationPanelProps) {
  const renderError = (error: ValidationError, index: number) => {
    const Icon = error.type === 'error' ? AlertCircle : AlertTriangle;
    const color = error.type === 'error' ? 'text-destructive' : 'text-warning';

    return (
      <div
        key={index}
        className={`flex items-start gap-3 p-3 rounded border ${
          error.type === 'error' ? 'border-destructive/40 bg-destructive/5' : 'border-warning/40 bg-warning/5'
        }`}
      >
        <Icon className={`h-5 w-5 mt-0.5 flex-shrink-0 ${color}`} />
        <div className="flex-1 min-w-0">
          <p className={`text-sm ${error.type === 'error' ? 'text-destructive' : 'text-warning'}`}>
            {error.message}
          </p>
          {error.nodeId && (
            <Button
              variant="link"
              className="h-auto p-0 mt-1 text-xs"
              onClick={() => onNodeClick?.(error.nodeId!)}
            >
              ver nó →
            </Button>
          )}
        </div>
      </div>
    );
  };

  return (
    <Card variant="hud" className="w-[400px] flex flex-col h-full rounded-none border-l border-r-0 border-t-0 border-b-0">
      {/* Header */}
      <div className="p-4 border-b border-border/60 flex items-center justify-between">
        <div className="flex items-center gap-2">
          {validation.valid ? (
            <>
              <CheckCircle2 className="h-5 w-5 text-success" />
              <h3 className="font-semibold text-lg tracking-tight">validação aprovada</h3>
            </>
          ) : (
            <>
              <AlertCircle className="h-5 w-5 text-destructive" />
              <h3 className="font-semibold text-lg tracking-tight">erros encontrados</h3>
            </>
          )}
        </div>
        {onClose && (
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="fechar painel">
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Content */}
      <ScrollArea className="flex-1">
        <div className="p-4 space-y-4">
          {/* Resumo */}
          <div className="flex items-center gap-2 flex-wrap">
            {validation.errors.length > 0 && (
              <span className="badge-uppercase gap-1 bg-destructive/15 text-destructive border border-destructive/30 inline-flex items-center">
                <AlertCircle className="h-3 w-3" />
                {validation.errors.length} erro(s)
              </span>
            )}
            {validation.warnings.length > 0 && (
              <span className="badge-uppercase gap-1 bg-warning/15 text-warning border border-warning/30 inline-flex items-center">
                <AlertTriangle className="h-3 w-3" />
                {validation.warnings.length} aviso(s)
              </span>
            )}
            {validation.valid && validation.warnings.length === 0 && (
              <span className="badge-uppercase gap-1 bg-success/15 text-success border border-success/30 inline-flex items-center">
                <CheckCircle2 className="h-3 w-3" />
                tudo ok
              </span>
            )}
          </div>

          {/* Erros */}
          {validation.errors.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-destructive">erros</h4>
              <div className="space-y-2">
                {validation.errors.map((error, index) => renderError(error, index))}
              </div>
            </div>
          )}

          {/* Avisos */}
          {validation.warnings.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-warning">avisos</h4>
              <div className="space-y-2">
                {validation.warnings.map((warning, index) => renderError(warning, validation.errors.length + index))}
              </div>
            </div>
          )}

          {/* Mensagem de sucesso */}
          {validation.valid && validation.warnings.length === 0 && (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <CheckCircle2 className="h-12 w-12 text-success mb-4" />
              <p className="text-sm text-muted-foreground">
                // a automação está pronta para ser ativada
              </p>
            </div>
          )}
        </div>
      </ScrollArea>
    </Card>
  );
}

