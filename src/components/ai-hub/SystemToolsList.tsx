// Lista de system tools globais (org_id IS NULL) com flag visual de overrides
// per-org. Botao "Configurar" abre o ToolOverrideDialog (47-02).

import { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Code, Globe, Settings2, AlertTriangle } from 'lucide-react';
import {
  useSystemTools,
  useToolOverrides,
  type SystemTool,
} from '@/hooks/useToolOverrides';
import {
  computeOverrideStatus,
  overrideStatusBadgeClasses,
  overrideStatusLabel,
  type ToolOverride,
  type OverrideStatus,
} from '@/lib/aiTools/overrides';
import { useCanManageOverrides } from '@/lib/aiTools/permissions';
import { ToolOverrideDialog } from './ToolOverrideDialog';

interface SystemToolWithOverride extends SystemTool {
  override: ToolOverride | undefined;
  status: OverrideStatus;
  effectiveDescription: string;
}

function getCategoryTokenClasses(category: string) {
  switch (category) {
    case 'crm':
      return 'bg-info/15 text-info border border-info/30';
    case 'communication':
      return 'bg-success/15 text-success border border-success/30';
    case 'task':
      return 'bg-primary/15 text-primary-accessible border border-primary/30';
    case 'automation':
      return 'bg-warning/15 text-warning border border-warning/30';
    default:
      return 'bg-muted text-muted-foreground border border-border/40';
  }
}

interface SystemToolsListProps {
  // Callback futuro para abrir modal CRUD (sera conectado em 47-02).
  // Por hora um stub que apenas loga no console.
  onConfigure?: (tool: SystemToolWithOverride) => void;
}

export function SystemToolsList({ onConfigure }: SystemToolsListProps) {
  const {
    data: systemTools,
    isLoading: loadingTools,
    error: errorTools,
  } = useSystemTools();
  const {
    data: overrides,
    isLoading: loadingOverrides,
    error: errorOverrides,
  } = useToolOverrides();

  // Tool atualmente em edicao no modal CRUD (47-02).
  const [dialogTool, setDialogTool] = useState<SystemToolWithOverride | null>(null);

  // Guard: viewer/agent veem o botao desabilitado com tooltip (47-04).
  // RLS backend ja blinda, mas UX precisa de feedback antes do clique.
  const canManage = useCanManageOverrides();

  const tools: SystemToolWithOverride[] = useMemo(() => {
    if (!systemTools) return [];
    return systemTools.map((t) => {
      const override = overrides?.get(t.name);
      return {
        ...t,
        override,
        status: computeOverrideStatus(override),
        effectiveDescription: override?.description_override ?? t.description,
      };
    });
  }, [systemTools, overrides]);

  const isLoading = loadingTools || loadingOverrides;
  const error = errorTools ?? errorOverrides;

  // Loading state — skeleton grid
  if (isLoading) {
    return (
      <div className="grid gap-4 md:grid-cols-2">
        {[1, 2, 3, 4].map((i) => (
          <Card key={i} variant="hud">
            <CardHeader>
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-3 w-full mt-2" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-9 w-full" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <Card variant="hud" className="border-destructive/40">
        <CardContent className="flex items-center gap-3 py-6">
          <AlertTriangle className="h-5 w-5 text-destructive shrink-0" />
          <div>
            <p className="text-sm text-destructive font-mono">
              // erro ao carregar system tools
            </p>
            <p className="text-xs text-muted-foreground font-mono mt-1">
              {error instanceof Error ? error.message : String(error)}
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (tools.length === 0) {
    return (
      <Card variant="hud">
        <CardContent className="text-center py-12">
          <Globe className="h-8 w-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-sm text-muted-foreground font-mono">
            // nenhuma system tool global cadastrada
          </p>
          <p className="text-xs text-muted-foreground/70 font-mono mt-1">
            Super-admin precisa promover tools para o catalogo global
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
    <div className="grid gap-4 md:grid-cols-2">
      {tools.map((tool) => (
        <Card
          key={tool.id}
          variant="hud"
          className={`transition-colors hover:border-primary/40 ${
            tool.status === 'disabled' ? 'opacity-70' : ''
          }`}
        >
          <CardHeader>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Code className="h-5 w-5 text-primary flex-shrink-0" />
                <div className="min-w-0">
                  <div className="text-base text-foreground tracking-tight truncate font-mono">
                    {tool.name}
                  </div>
                  <p
                    className={`text-xs mt-0.5 truncate ${
                      tool.override?.description_override
                        ? 'text-warning'
                        : 'text-muted-foreground'
                    }`}
                    title={tool.effectiveDescription}
                  >
                    {tool.effectiveDescription}
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-1 items-end shrink-0">
                <span
                  className={`badge-uppercase ${getCategoryTokenClasses(tool.category)}`}
                >
                  {tool.category}
                </span>
                <span className="badge-uppercase bg-info/15 text-info border border-info/30">
                  global
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {/* Status do override */}
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-muted-foreground uppercase tracking-[0.12em]">
                  Status nesta org:
                </span>
                <span
                  className={`badge-uppercase ${overrideStatusBadgeClasses(tool.status)}`}
                >
                  {overrideStatusLabel(tool.status)}
                </span>
              </div>

              {/* Reason do override (se houver) */}
              {tool.override?.reason && (
                <div className="text-[11px] font-mono text-muted-foreground border-l-2 border-warning/40 pl-2 italic">
                  &ldquo;{tool.override.reason}&rdquo;
                </div>
              )}

              {/* Acoes */}
              <div className="flex items-center gap-2 pt-2 border-t border-border/40">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!canManage}
                  title={
                    !canManage
                      ? 'Apenas owners/admins podem configurar overrides'
                      : undefined
                  }
                  onClick={() => {
                    if (onConfigure) {
                      onConfigure(tool);
                    } else {
                      setDialogTool(tool);
                    }
                  }}
                >
                  <Settings2 className="h-4 w-4 mr-2" />
                  Configurar
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>

    <ToolOverrideDialog
      open={!!dialogTool}
      onOpenChange={(open) => !open && setDialogTool(null)}
      systemTool={dialogTool}
      existingOverride={dialogTool?.override}
    />
    </>
  );
}

export default SystemToolsList;
