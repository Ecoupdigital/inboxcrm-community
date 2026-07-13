import { Button } from '@/components/ui/button';
import {
  Save,
  Play,
  Power,
  PowerOff,
  History,
  Settings,
  MoreVertical,
  Trash2,
  Zap,
  Undo2,
  Redo2,
  Scissors,
  Copy,
  Clipboard,
  Download,
  Upload,
  Sparkles,
  Edit,
  Copy as CopyIcon,
  ShieldCheck,
  ArrowLeft,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import type { Automation } from '@/types/automation';

interface AutomationHeaderProps {
  automation: Automation | null;
  // Ações principais
  onBack?: () => void;
  onSave?: () => void;
  onTest?: () => void;
  onManualTrigger?: () => void;
  onToggleActive?: () => void;
  onValidate?: () => void;
  onOpenHistory?: () => void;
  onOpenSettings?: () => void;
  onDelete?: () => void;
  onEdit?: () => void;
  onDuplicate?: () => void;
  onExport?: () => void;
  onImport?: () => void;
  onCreateTemplate?: () => void;
  // Ações de edição
  onUndo?: () => void;
  onRedo?: () => void;
  onCut?: () => void;
  onCopy?: () => void;
  onPaste?: () => void;
  // Estados
  hasUnsavedChanges?: boolean;
  isSaving?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  canPaste?: boolean;
  hasSelection?: boolean;
}

export function AutomationHeader({
  automation,
  onBack,
  onSave,
  onTest,
  onManualTrigger,
  onToggleActive,
  onValidate,
  onOpenHistory,
  onOpenSettings,
  onDelete,
  onEdit,
  onDuplicate,
  onExport,
  onImport,
  onCreateTemplate,
  onUndo,
  onRedo,
  onCut,
  onCopy,
  onPaste,
  hasUnsavedChanges = false,
  isSaving = false,
  canUndo = false,
  canRedo = false,
  canPaste = false,
  hasSelection = false,
}: AutomationHeaderProps) {
  return (
    <TooltipProvider>
      <div className="border-b bg-background">
        {/* Linha superior - Título e ações principais */}
        <div className="h-14 flex items-center justify-between px-4 gap-2">
          {/* Esquerda - Botão Voltar, Título e status */}
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {onBack && (
              <Button variant="ghost" size="sm" onClick={onBack} className="mr-2 shrink-0">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Voltar
              </Button>
            )}
            <div className="min-w-0">
              <h2 className="font-semibold text-lg truncate">{automation?.name || 'Nova Automação'}</h2>
              <p className="text-xs text-muted-foreground truncate hidden sm:block">
                {automation?.description || 'Configure sua automação'}
              </p>
            </div>
            {automation && (
              <Badge variant={automation.is_active ? 'default' : 'secondary'} className="shrink-0 hidden sm:inline-flex">
                {automation.is_active ? 'Ativa' : 'Inativa'}
              </Badge>
            )}
            {hasUnsavedChanges && (
              <Badge variant="outline" className="text-xs shrink-0 hidden sm:inline-flex">
                Não salvo
              </Badge>
            )}
          </div>

          {/* Direita - Ações principais */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Salvar - sempre visível */}
            <Button
              variant="outline"
              size="sm"
              onClick={onSave}
              disabled={!hasUnsavedChanges || isSaving}
            >
              <Save className="h-4 w-4 mr-2" />
              {isSaving ? 'Salvando...' : 'Salvar'}
            </Button>

            {/* Testar - somente lg+ */}
            <Button variant="outline" size="sm" onClick={onTest} className="hidden lg:inline-flex">
              <Play className="h-4 w-4 mr-2" />
              Testar
            </Button>

            {/* Disparar Manualmente - somente lg+ */}
            <Button variant="outline" size="sm" onClick={onManualTrigger} className="hidden lg:inline-flex">
              <Zap className="h-4 w-4 mr-2" />
              Disparar
            </Button>

            {/* Validar - somente lg+ */}
            {onValidate && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="outline" size="sm" onClick={onValidate} className="hidden lg:inline-flex">
                    <ShieldCheck className="h-4 w-4 mr-2" />
                    Validar
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Validar Automação</TooltipContent>
              </Tooltip>
            )}

            {/* Ativar/Desativar - somente lg+ */}
            {automation && (
              <Button
                variant={automation.is_active ? 'destructive' : 'default'}
                size="sm"
                onClick={onToggleActive}
                className="hidden lg:inline-flex"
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

            {/* Histórico - somente lg+ */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="sm" onClick={onOpenHistory} className="hidden lg:inline-flex">
                  <History className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Histórico de Execuções</TooltipContent>
            </Tooltip>

            {/* Menu Mais Opções - sempre visível */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {/* Ações secundárias para <lg (mobile/tablet) */}
                <DropdownMenuItem onClick={onTest} className="lg:hidden">
                  <Play className="mr-2 h-4 w-4" />
                  Testar
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onManualTrigger} className="lg:hidden">
                  <Zap className="mr-2 h-4 w-4" />
                  Disparar
                </DropdownMenuItem>
                {onValidate && (
                  <DropdownMenuItem onClick={onValidate} className="lg:hidden">
                    <ShieldCheck className="mr-2 h-4 w-4" />
                    Validar
                  </DropdownMenuItem>
                )}
                {automation && (
                  <DropdownMenuItem onClick={onToggleActive} className="lg:hidden">
                    {automation.is_active ? <PowerOff className="mr-2 h-4 w-4" /> : <Power className="mr-2 h-4 w-4" />}
                    {automation.is_active ? 'Desativar' : 'Ativar'}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={onOpenHistory} className="lg:hidden">
                  <History className="mr-2 h-4 w-4" />
                  Histórico de Execuções
                </DropdownMenuItem>
                <DropdownMenuSeparator className="lg:hidden" />

                {/* Itens sempre visíveis */}
                <DropdownMenuItem onClick={onEdit}>
                  <Edit className="mr-2 h-4 w-4" />
                  Editar automação
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onDuplicate}>
                  <CopyIcon className="mr-2 h-4 w-4" />
                  Duplicar automação
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onExport}>
                  <Download className="mr-2 h-4 w-4" />
                  Exportar automação
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onImport}>
                  <Upload className="mr-2 h-4 w-4" />
                  Importar automação
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onCreateTemplate}>
                  <Sparkles className="mr-2 h-4 w-4" />
                  Criar Template
                </DropdownMenuItem>
                <DropdownMenuSeparator />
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
                  Remover automação
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Linha inferior - Ações de edição */}
        <div className="h-12 border-t flex items-center gap-1 px-4">
          {/* Desfazer */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                onClick={onUndo}
                disabled={!canUndo}
              >
                <Undo2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Desfazer</TooltipContent>
          </Tooltip>

          {/* Refazer */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                onClick={onRedo}
                disabled={!canRedo}
              >
                <Redo2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Refazer</TooltipContent>
          </Tooltip>

          <div className="w-px h-6 bg-border mx-1" />

          {/* Recortar */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                onClick={onCut}
                disabled={!hasSelection}
              >
                <Scissors className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Recortar</TooltipContent>
          </Tooltip>

          {/* Copiar */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                onClick={onCopy}
                disabled={!hasSelection}
              >
                <Copy className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Copiar</TooltipContent>
          </Tooltip>

          {/* Colar */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                onClick={onPaste}
                disabled={!canPaste}
              >
                <Clipboard className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Colar</TooltipContent>
          </Tooltip>

          <div className="w-px h-6 bg-border mx-1" />

          {/* Download */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                onClick={onExport}
              >
                <Download className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Exportar Automação (JSON)</TooltipContent>
          </Tooltip>

          {/* Excluir Selecionados */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 text-destructive hover:text-destructive"
                onClick={onDelete}
                disabled={!hasSelection}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Excluir Selecionados</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </TooltipProvider>
  );
}
