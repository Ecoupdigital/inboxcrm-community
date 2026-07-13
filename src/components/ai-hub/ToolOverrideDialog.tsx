// Modal CRUD para overrides per-org de system tools globais (fase 47-02).
// RHF + Zod. Valida parameters_schema_override como JSON parseavel.
// Preview do effective tool (override merged com global) em coluna lateral.

import React, { useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { CodeBlock } from '@/components/ui/code-block';
import { Trash2, Save, Loader2, Lock } from 'lucide-react';
import {
  useUpsertOverride,
  useDeleteOverride,
} from '@/hooks/useToolOverrides';
import {
  ToolOverrideInputSchema,
  type ToolOverride,
  type OverrideStatus,
  computeOverrideStatus,
  overrideStatusBadgeClasses,
  overrideStatusLabel,
} from '@/lib/aiTools/overrides';
import { useCanManageOverrides } from '@/lib/aiTools/permissions';

// Form schema extende o input do hook adicionando um campo string para o JSON,
// que e parseado on submit. parameters_schema_override do tipo JSON nao eh editavel
// diretamente no form (textarea recebe a versao serializada).
const FormSchema = z
  .object({
    is_disabled: z.boolean(),
    description_override: z.string(),
    parameters_schema_text: z.string(),
    reason: z
      .string()
      .min(5, 'Justificativa deve ter pelo menos 5 caracteres')
      .max(200, 'Justificativa nao pode exceder 200 caracteres'),
  })
  .superRefine((data, ctx) => {
    // description_override: vazia OK (vira null no submit). Se preenchida, 10-500 chars.
    const desc = data.description_override.trim();
    if (desc.length > 0) {
      if (desc.length < 10) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['description_override'],
          message: 'Descricao deve ter pelo menos 10 caracteres (ou deixe vazia)',
        });
      }
      if (desc.length > 500) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['description_override'],
          message: 'Descricao nao pode exceder 500 caracteres',
        });
      }
    }

    // parameters_schema_text: vazio OK (vira null). Se preenchido, deve ser JSON valido.
    const schemaText = data.parameters_schema_text.trim();
    if (schemaText.length > 0) {
      try {
        const parsed = JSON.parse(schemaText);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['parameters_schema_text'],
            message: 'JSON deve ser um objeto (ex: {"type":"object","properties":{}})',
          });
        }
      } catch (e) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['parameters_schema_text'],
          message: 'JSON invalido: ' + (e as Error).message,
        });
      }
    }
  });

type FormValues = z.infer<typeof FormSchema>;

interface SystemToolBasic {
  id: string;
  name: string;
  description: string;
  parameters_schema: Record<string, unknown> | null;
  category: string;
}

interface ToolOverrideDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  systemTool: SystemToolBasic | null;
  existingOverride?: ToolOverride;
}

function prettyJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function ToolOverrideDialog({
  open,
  onOpenChange,
  systemTool,
  existingOverride,
}: ToolOverrideDialogProps) {
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const upsert = useUpsertOverride();
  const remove = useDeleteOverride();

  // Defesa em profundidade: mesmo que o botao Configurar ja esteja disabled em
  // SystemToolsList para viewer/agent, abrir o modal via URL/state hack ainda
  // cairia aqui. Render read-only quando role nao permite CRUD.
  const canManage = useCanManageOverrides();

  const form = useForm<FormValues>({
    resolver: zodResolver(FormSchema),
    defaultValues: {
      is_disabled: false,
      description_override: '',
      parameters_schema_text: '',
      reason: '',
    },
  });

  // Sincroniza form com override existente quando muda systemTool/existingOverride.
  useEffect(() => {
    if (!open) return;
    form.reset({
      is_disabled: existingOverride?.is_disabled ?? false,
      description_override: existingOverride?.description_override ?? '',
      parameters_schema_text: existingOverride?.parameters_schema_override
        ? prettyJson(existingOverride.parameters_schema_override)
        : '',
      reason: existingOverride?.reason ?? '',
    });
  }, [open, existingOverride, form]);

  const watched = form.watch();

  // Effective preview = override aplicado sobre o global.
  const effectivePreview = useMemo(() => {
    if (!systemTool) {
      return {
        description: '',
        schema: null as Record<string, unknown> | null,
        disabled: false,
        status: 'none' as OverrideStatus,
      };
    }

    const trimmedDesc = watched.description_override.trim();
    const trimmedSchemaText = watched.parameters_schema_text.trim();

    let schemaOverride: Record<string, unknown> | null = null;
    if (trimmedSchemaText.length > 0) {
      try {
        const parsed = JSON.parse(trimmedSchemaText);
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          schemaOverride = parsed as Record<string, unknown>;
        }
      } catch {
        schemaOverride = null;
      }
    }

    const description = trimmedDesc.length > 0 ? trimmedDesc : systemTool.description;
    const schema = schemaOverride ?? systemTool.parameters_schema ?? null;
    const disabled = watched.is_disabled;
    // Calcula status visual sem precisar de objeto ToolOverride completo.
    const synthetic: ToolOverride = {
      id: '00000000-0000-0000-0000-000000000000',
      org_id: '00000000-0000-0000-0000-000000000000',
      tool_name: systemTool.name,
      description_override: trimmedDesc.length > 0 ? trimmedDesc : null,
      parameters_schema_override: schemaOverride,
      is_disabled: disabled,
      reason: null,
      created_at: '',
      updated_at: '',
    };

    return {
      description,
      schema,
      disabled,
      status: computeOverrideStatus(synthetic),
    };
  }, [watched, systemTool]);

  if (!systemTool) return null;

  const onSubmit = form.handleSubmit(async (values) => {
    const trimmedDesc = values.description_override.trim();
    const trimmedSchemaText = values.parameters_schema_text.trim();

    let schemaPayload: Record<string, unknown> | null = null;
    if (trimmedSchemaText.length > 0) {
      try {
        schemaPayload = JSON.parse(trimmedSchemaText);
      } catch (e) {
        // Defensive — Zod ja validou, mas evitar crash.
        form.setError('parameters_schema_text', {
          message: 'JSON invalido: ' + (e as Error).message,
        });
        return;
      }
    }

    const payload = ToolOverrideInputSchema.parse({
      tool_name: systemTool.name,
      description_override: trimmedDesc.length > 0 ? trimmedDesc : null,
      parameters_schema_override: schemaPayload,
      is_disabled: values.is_disabled,
      reason: values.reason.trim(),
    });

    try {
      await upsert.mutateAsync(payload);
      toast.success('Override salvo', {
        description: `Tool "${systemTool.name}" atualizada para esta organizacao.`,
      });
      onOpenChange(false);
    } catch (err) {
      toast.error('Erro ao salvar override', {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  });

  const handleDelete = async () => {
    try {
      await remove.mutateAsync(systemTool.name);
      toast.success('Override removido', {
        description: `Tool "${systemTool.name}" voltou ao comportamento global default.`,
      });
      setConfirmDelete(false);
      onOpenChange(false);
    } catch (err) {
      toast.error('Erro ao remover override', {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const isSubmitting = upsert.isPending;
  const isDeleting = remove.isPending;
  const isBusy = isSubmitting || isDeleting;

  const globalSchemaText = prettyJson(systemTool.parameters_schema ?? {});

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !isBusy && onOpenChange(o)}>
        <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <DialogTitle className="font-mono">
                {existingOverride ? 'Editar' : 'Criar'} override:{' '}
                <span className="text-primary">{systemTool.name}</span>
              </DialogTitle>
              <span
                className={`badge-uppercase ${
                  systemTool.category === 'crm'
                    ? 'bg-info/15 text-info border border-info/30'
                    : systemTool.category === 'communication'
                      ? 'bg-success/15 text-success border border-success/30'
                      : systemTool.category === 'task'
                        ? 'bg-primary/15 text-primary-accessible border border-primary/30'
                        : systemTool.category === 'automation'
                          ? 'bg-warning/15 text-warning border border-warning/30'
                          : 'bg-muted text-muted-foreground border border-border/40'
                }`}
              >
                {systemTool.category}
              </span>
            </div>
            <DialogDescription>
              Customize comportamento desta system tool global apenas para sua organizacao.
              Outras orgs continuam usando o default.
            </DialogDescription>
          </DialogHeader>

          {!canManage && (
            <div className="md:col-span-2 mt-2 flex items-start gap-2 rounded-md border border-info/30 bg-info/10 px-3 py-2.5">
              <Lock className="h-4 w-4 text-info shrink-0 mt-0.5" />
              <p className="text-xs font-mono text-info">
                visualizacao apenas. Owners/admins podem editar este override.
              </p>
            </div>
          )}

          <form onSubmit={onSubmit} className="grid gap-6 md:grid-cols-2 mt-2">
            {/* Coluna esquerda — configuracao */}
            <fieldset disabled={!canManage} className="space-y-4 disabled:opacity-70">
              <h3 className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
                // configuracao
              </h3>

              {/* is_disabled */}
              <div className="flex items-start justify-between gap-4 p-3 rounded-md border border-border/40 bg-muted/20">
                <div className="space-y-0.5">
                  <Label htmlFor="is_disabled" className="font-mono text-sm">
                    Desabilitar tool para esta org
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Quando ativado, a tool nao aparece nas chamadas de AI agents desta organizacao.
                  </p>
                </div>
                <Switch
                  id="is_disabled"
                  checked={watched.is_disabled}
                  onCheckedChange={(v) => form.setValue('is_disabled', v, { shouldDirty: true })}
                  disabled={!canManage}
                />
              </div>

              {/* description_override */}
              <div className="space-y-2">
                <Label htmlFor="description_override" className="font-mono text-sm">
                  Descricao customizada{' '}
                  <span className="text-muted-foreground font-normal">(opcional)</span>
                </Label>
                <Textarea
                  id="description_override"
                  rows={3}
                  placeholder={systemTool.description}
                  className="font-mono text-xs"
                  {...form.register('description_override')}
                />
                {form.formState.errors.description_override && (
                  <p className="text-xs text-destructive font-mono">
                    {form.formState.errors.description_override.message}
                  </p>
                )}
                <p className="text-[10px] text-muted-foreground/70 font-mono">
                  Deixe vazio para herdar a descricao global.
                </p>
              </div>

              {/* parameters_schema_text */}
              <div className="space-y-2">
                <Label htmlFor="parameters_schema_text" className="font-mono text-sm">
                  Parameters schema (JSON){' '}
                  <span className="text-muted-foreground font-normal">(opcional)</span>
                </Label>
                <Textarea
                  id="parameters_schema_text"
                  rows={8}
                  placeholder={globalSchemaText}
                  className="font-mono text-[11px] leading-relaxed"
                  {...form.register('parameters_schema_text')}
                />
                {form.formState.errors.parameters_schema_text && (
                  <p className="text-xs text-destructive font-mono">
                    {form.formState.errors.parameters_schema_text.message}
                  </p>
                )}
                <p className="text-[10px] text-muted-foreground/70 font-mono">
                  Deixe vazio para herdar o schema global. Deve ser JSON Schema (object).
                </p>
              </div>

              {/* reason — obrigatorio */}
              <div className="space-y-2">
                <Label htmlFor="reason" className="font-mono text-sm">
                  Justificativa <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="reason"
                  placeholder="Ex: cliente nao usa Instagram, desabilitar instagram_send"
                  className="font-mono text-xs"
                  {...form.register('reason')}
                />
                {form.formState.errors.reason && (
                  <p className="text-xs text-destructive font-mono">
                    {form.formState.errors.reason.message}
                  </p>
                )}
              </div>
            </fieldset>

            {/* Coluna direita — preview */}
            <div className="space-y-4">
              <h3 className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
                // preview effective config
              </h3>

              <div className="rounded-md border border-border/40 bg-muted/20 p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                    Status apos salvar:
                  </span>
                  <span
                    className={`badge-uppercase ${overrideStatusBadgeClasses(effectivePreview.status)}`}
                  >
                    {overrideStatusLabel(effectivePreview.status)}
                  </span>
                </div>

                <div className="space-y-1">
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                    Description
                  </p>
                  <p
                    className={`text-xs font-mono ${
                      watched.description_override.trim()
                        ? 'text-warning'
                        : 'text-foreground'
                    }`}
                  >
                    {effectivePreview.description || (
                      <span className="text-muted-foreground italic">vazia</span>
                    )}
                  </p>
                </div>

                {effectivePreview.disabled && (
                  <div className="rounded-sm bg-destructive/10 border border-destructive/30 px-2 py-1.5">
                    <p className="font-mono text-[11px] text-destructive">
                      tool desabilitada — nao sera oferecida a AI agents
                    </p>
                  </div>
                )}

                <div className="space-y-1">
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                    Parameters schema
                  </p>
                  <CodeBlock
                    code={prettyJson(effectivePreview.schema ?? {})}
                    language="json"
                    maxHeight="240px"
                  />
                </div>
              </div>
            </div>

            <DialogFooter className="md:col-span-2 flex items-center gap-2">
              {existingOverride && canManage && (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => setConfirmDelete(true)}
                  className="mr-auto"
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Remover override
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isBusy}
              >
                {canManage ? 'Cancelar' : 'Fechar'}
              </Button>
              {canManage && (
                <Button type="submit" disabled={isBusy}>
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Salvando...
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4 mr-2" />
                      Salvar
                    </>
                  )}
                </Button>
              )}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover override?</AlertDialogTitle>
            <AlertDialogDescription>
              A tool <span className="font-mono">{systemTool.name}</span> voltara ao comportamento
              global default para esta organizacao. Esta acao nao pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleDelete();
              }}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Removendo...
                </>
              ) : (
                'Confirmar remocao'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default ToolOverrideDialog;
