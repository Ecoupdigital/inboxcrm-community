import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { PipelineRule, PipelineRuleConditions } from '@/hooks/usePipelineRules';
import { MoreVertical, Edit, Trash2, TestTube, ArrowUp, ArrowDown, Target, Clock, Hash, MessageSquare } from 'lucide-react';

interface PipelineRuleCardProps {
  rule: PipelineRule;
  onEdit: (rule: PipelineRule) => void;
  onDelete: (ruleId: string) => void;
  onToggleActive: (ruleId: string, isActive: boolean) => void;
  onTest: (rule: PipelineRule) => void;
  onMoveUp?: (ruleId: string) => void;
  onMoveDown?: (ruleId: string) => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
}

export function PipelineRuleCard({
  rule,
  onEdit,
  onDelete,
  onToggleActive,
  onTest,
  onMoveUp,
  onMoveDown,
  canMoveUp = false,
  canMoveDown = false
}: PipelineRuleCardProps) {
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      await onDelete(rule.id);
    } finally {
      setIsDeleting(false);
    }
  };

  const renderConditions = (conditions: PipelineRuleConditions) => {
    const badges = [];

    if (conditions.channel_type) {
      badges.push(
        <Badge key="channel" variant="secondary" className="flex items-center gap-1">
          <MessageSquare className="h-3 w-3" />
          {conditions.channel_type.toUpperCase()}
        </Badge>
      );
    }

    if (conditions.keywords && conditions.keywords.length > 0) {
      badges.push(
        <Badge key="keywords" variant="outline" className="flex items-center gap-1">
          <Hash className="h-3 w-3" />
          {conditions.keywords.length} palavra{conditions.keywords.length > 1 ? 's' : ''}
        </Badge>
      );
    }

    if (conditions.business_hours_only) {
      badges.push(
        <Badge key="hours" variant="secondary" className="flex items-center gap-1">
          <Clock className="h-3 w-3" />
          Horário comercial
        </Badge>
      );
    }

    if (conditions.contact_phone) {
      badges.push(
        <Badge key="phone" variant="outline" className="flex items-center gap-1">
          <Target className="h-3 w-3" />
          Telefone específico
        </Badge>
      );
    }

    if (conditions.contact_attributes && Object.keys(conditions.contact_attributes).length > 0) {
      badges.push(
        <Badge key="attrs" variant="outline" className="flex items-center gap-1">
          <Target className="h-3 w-3" />
          Atributos do contato
        </Badge>
      );
    }

    return badges.length > 0 ? badges : [
      <Badge key="all" variant="secondary">Todos os contatos</Badge>
    ];
  };

  return (
    <Card className={`transition-all ${rule.is_active ? 'border-l-4 border-l-primary' : 'opacity-60'}`}>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between">
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-1">
              <CardTitle className="text-base">{rule.name}</CardTitle>
              <Badge variant={rule.is_active ? "default" : "secondary"} className="text-xs">
                Prioridade {rule.priority}
              </Badge>
            </div>
            {rule.description && (
              <CardDescription className="text-sm">{rule.description}</CardDescription>
            )}
          </div>
          
          <div className="flex items-center gap-2">
            <Switch
              checked={rule.is_active}
              onCheckedChange={(checked) => onToggleActive(rule.id, checked)}
            />
            
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => onEdit(rule)}>
                  <Edit className="h-4 w-4 mr-2" />
                  Editar
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onTest(rule)}>
                  <TestTube className="h-4 w-4 mr-2" />
                  Testar regra
                </DropdownMenuItem>
                {canMoveUp && onMoveUp && (
                  <DropdownMenuItem onClick={() => onMoveUp(rule.id)}>
                    <ArrowUp className="h-4 w-4 mr-2" />
                    Mover para cima
                  </DropdownMenuItem>
                )}
                {canMoveDown && onMoveDown && (
                  <DropdownMenuItem onClick={() => onMoveDown(rule.id)}>
                    <ArrowDown className="h-4 w-4 mr-2" />
                    Mover para baixo
                  </DropdownMenuItem>
                )}
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                      <Trash2 className="h-4 w-4 mr-2" />
                      Excluir
                    </DropdownMenuItem>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Excluir regra</AlertDialogTitle>
                      <AlertDialogDescription>
                        Tem certeza que deseja excluir a regra "{rule.name}"? Esta ação não pode ser desfeita.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancelar</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleDelete}
                        disabled={isDeleting}
                        className="bg-destructive text-destructive-foreground"
                      >
                        {isDeleting ? 'Excluindo...' : 'Excluir'}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </CardHeader>
      
      <CardContent className="pt-0">
        <div className="space-y-3">
          {/* Conditions */}
          <div>
            <p className="text-sm font-medium text-muted-foreground mb-2">Condições:</p>
            <div className="flex flex-wrap gap-2">
              {renderConditions(rule.conditions)}
            </div>
          </div>

          {/* Target Pipeline */}
          <div>
            <p className="text-sm font-medium text-muted-foreground mb-1">Pipeline de destino:</p>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="flex items-center gap-1">
                <Target className="h-3 w-3" />
                {rule.pipelines_crmecoup?.name || 'Pipeline não encontrado'}
              </Badge>
              {rule.stages_crmecoup && (
                <Badge variant="secondary" className="text-xs">
                  → {rule.stages_crmecoup.name}
                </Badge>
              )}
            </div>
          </div>

          {/* Keywords detail (if any) */}
          {rule.conditions.keywords && rule.conditions.keywords.length > 0 && (
            <div>
              <p className="text-sm font-medium text-muted-foreground mb-1">Palavras-chave:</p>
              <div className="flex flex-wrap gap-1">
                {rule.conditions.keywords.map((keyword: string, index: number) => (
                  <Badge key={index} variant="outline" className="text-xs">
                    "{keyword}"
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
