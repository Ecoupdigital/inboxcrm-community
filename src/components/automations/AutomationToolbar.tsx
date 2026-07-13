import { Button } from '@/components/ui/button';
import { Save, Play, Power, PowerOff, History, Settings, MoreVertical, Trash2, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import type { Automation } from '@/types/automation';

interface AutomationToolbarProps {
  automation: Automation | null;
  onSave?: () => void;
  onTest?: () => void;
  onManualTrigger?: () => void;
  onToggleActive?: () => void;
  onOpenHistory?: () => void;
  onOpenSettings?: () => void;
  onDelete?: () => void;
  hasUnsavedChanges?: boolean;
  isSaving?: boolean;
}

export function AutomationToolbar({
  automation,
  onSave,
  onTest,
  onManualTrigger,
  onToggleActive,
  onOpenHistory,
  onOpenSettings,
  onDelete,
  hasUnsavedChanges = false,
  isSaving = false,
}: AutomationToolbarProps) {
  return (
    <div className="h-14 border-b bg-background flex items-center justify-between px-4">
      {/* Esquerda - Título e status */}
      <div className="flex items-center gap-3">
        <div>
          <h2 className="font-semibold text-lg">{automation?.name || 'Nova Automação'}</h2>
          <p className="text-xs text-muted-foreground">
            {automation?.description || 'Configure sua automação'}
          </p>
        </div>
        {automation && (
          <Badge variant={automation.is_active ? 'default' : 'secondary'}>
            {automation.is_active ? 'Ativa' : 'Inativa'}
          </Badge>
        )}
        {hasUnsavedChanges && (
          <Badge variant="outline" className="text-xs">
            Não salvo
          </Badge>
        )}
      </div>

      {/* Direita - Ações */}
      <div className="flex items-center gap-2">
        {/* Salvar */}
        <Button
          variant="outline"
          size="sm"
          onClick={onSave}
          disabled={!hasUnsavedChanges || isSaving}
        >
          <Save className="h-4 w-4 mr-2" />
          {isSaving ? 'Salvando...' : 'Salvar'}
        </Button>

        {/* Testar (dry-run) */}
        <Button variant="outline" size="sm" onClick={onTest}>
          <Play className="h-4 w-4 mr-2" />
          Testar
        </Button>

        {/* Disparar Manualmente */}
        <Button variant="outline" size="sm" onClick={onManualTrigger}>
          <Zap className="h-4 w-4 mr-2" />
          Disparar
        </Button>

        {/* Ativar/Desativar */}
        {automation && (
          <Button
            variant={automation.is_active ? 'destructive' : 'default'}
            size="sm"
            onClick={onToggleActive}
          >
            {automation.is_active ? (
              <>
                <PowerOff className="h-4 w-4 mr-2" />
                Desativar
              </>
            ) : (
              <>
                <Power className="h-4 w-4 mr-2" />
                Ativar
              </>
            )}
          </Button>
        )}

        {/* Histórico */}
        <Button variant="ghost" size="sm" onClick={onOpenHistory}>
          <History className="h-4 w-4" />
        </Button>

        {/* Menu Mais Opções */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onOpenSettings}>
              <Settings className="mr-2 h-4 w-4" />
              Configurações
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive"
              onClick={onDelete}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Excluir Automação
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
