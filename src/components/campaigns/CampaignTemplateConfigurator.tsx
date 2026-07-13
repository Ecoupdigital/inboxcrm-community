/**
 * Configurador de template de campanha oficial (whatsapp_cloud), inline na aba
 * Mensagem do CampaignForm (Fase 99). Diferente do WhatsAppCloudTemplatePicker
 * (modal de envio avulso, fase 96): aqui o valor de cada slot pode vir de um
 * VALOR FIXO (mesmo para todos os contatos) ou de um CAMPO DO CONTATO (resolvido
 * por destinatário no enqueue da campanha, D3). Componente CONTROLADO — sem
 * estado próprio de seleção, tudo vive em `value`/`onChange` (CampaignForm).
 *
 * Ver .plano/fases/99-campanhas-oficial-template/99-03-PLAN.md (task 2) e
 * CONTEXT.md D2/D6/D8.
 */
import { useWhatsAppCloudTemplates } from '@/hooks/useWhatsAppCloudTemplates';
import {
  parseTemplateParams,
  resolveMappingToParamValues,
  validateMappingCompleteness,
  type TemplateComponent,
  type MappingValue,
} from '@/lib/wacl-template-send';
import type { CampaignTemplateConfig } from '@/types/campaigns';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, Check } from 'lucide-react';

interface Props {
  channelId: string;
  value: CampaignTemplateConfig | null;
  onChange: (v: CampaignTemplateConfig | null) => void;
  // Fase 97: quando true (uso na automação), cada slot ganha a opção "Expressão /
  // variável" ({{contact.name}}, {{webhook_payload.x}}...), resolvida server-side.
  allowExpression?: boolean;
}

/** Contato de exemplo fixo para o preview do mapeamento (Fase 99). Reusado pelo
 *  CampaignForm no "Enviar teste" cloud, pra manter preview e teste consistentes. */
export const SAMPLE_CONTACT_DATA: Record<string, unknown> = {
  name: 'João Silva',
  phone: '(11) 99999-9999',
  email: 'joao@exemplo.com',
  attributes: { company: 'Tech Corp', position: 'CTO' },
};

function interpolate(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{(\d+|[a-z][a-z0-9_]*)\}\}/gi, (_, name: string) => vars[name] || `[${name}]`);
}

function buttonLabel(subType: 'url' | 'quick_reply' | 'copy_code'): string {
  if (subType === 'url') return 'Sufixo da URL';
  if (subType === 'copy_code') return 'Código do cupom';
  return 'Payload (opcional)';
}

const ATTR_PREFIX = 'attributes_json.';

/** Par "fonte do valor" (fixo | campo do contato) + input/select correspondente,
 *  reaproveitando a ordem/labels visuais do WhatsAppCloudTemplatePicker mas
 *  trocando o Input único por este controle de mapeamento. */
function SlotMappingControl({
  label,
  mv,
  onChangeValue,
  placeholder,
  allowExpression,
}: {
  label: string;
  mv: MappingValue | undefined;
  onChangeValue: (mv: MappingValue) => void;
  placeholder?: string;
  // Fase 97: em automação, além de fixo/campo-do-contato, o valor pode ser uma
  // EXPRESSÃO {{...}} resolvida contra o contexto (contato, webhook, deal, etc).
  allowExpression?: boolean;
}) {
  const kind = mv?.kind ?? 'fixed';
  const isCustomField = mv?.kind === 'contact_field' && !!mv.field && mv.field.startsWith(ATTR_PREFIX);
  const fieldSelectValue = mv?.kind === 'contact_field' ? (isCustomField ? '__custom__' : mv.field || 'name') : 'name';
  const customKey = isCustomField ? (mv!.field as string).slice(ATTR_PREFIX.length) : '';

  return (
    <div className="space-y-1.5 border rounded-md p-3">
      <label className="text-xs font-medium">{label}</label>
      <div className="grid grid-cols-2 gap-2">
        <Select
          value={kind}
          onValueChange={(v) => {
            if (v === 'fixed') onChangeValue({ kind: 'fixed', value: '' });
            else if (v === 'template') onChangeValue({ kind: 'template', value: '' });
            else onChangeValue({ kind: 'contact_field', field: 'name' });
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="Fonte do valor" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="fixed">Valor fixo</SelectItem>
            <SelectItem value="contact_field">Campo do contato</SelectItem>
            {allowExpression && <SelectItem value="template">Expressão / variável</SelectItem>}
          </SelectContent>
        </Select>

        {kind === 'fixed' ? (
          <Input
            value={mv?.kind === 'fixed' ? mv.value || '' : ''}
            onChange={(e) => onChangeValue({ kind: 'fixed', value: e.target.value })}
            placeholder={placeholder}
          />
        ) : kind === 'template' ? (
          <Input
            value={mv?.kind === 'template' ? mv.value || '' : ''}
            onChange={(e) => onChangeValue({ kind: 'template', value: e.target.value })}
            placeholder="{{contact.name}}"
          />
        ) : (
          <Select
            value={fieldSelectValue}
            onValueChange={(v) => {
              if (v === '__custom__') onChangeValue({ kind: 'contact_field', field: ATTR_PREFIX });
              else onChangeValue({ kind: 'contact_field', field: v });
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Campo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="name">Nome</SelectItem>
              <SelectItem value="phone">Telefone</SelectItem>
              <SelectItem value="email">Email</SelectItem>
              <SelectItem value="__custom__">Atributo personalizado...</SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>
      {kind === 'contact_field' && isCustomField && (
        <Input
          value={customKey}
          onChange={(e) => onChangeValue({ kind: 'contact_field', field: `${ATTR_PREFIX}${e.target.value}` })}
          placeholder="Chave do atributo (ex: company)"
        />
      )}
    </div>
  );
}

export function CampaignTemplateConfigurator({ channelId, value, onChange, allowExpression }: Props) {
  const { approved, loading } = useWhatsAppCloudTemplates(channelId);

  // ===== Tela 1 — lista de templates APPROVED (sem carrossel/autenticação, D8) =====
  if (!value || !value.template) {
    if (loading) {
      return (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      );
    }

    const selectable = approved.filter((t) => {
      const spec = parseTemplateParams(t.category, t.components as unknown as TemplateComponent[]);
      return !spec.isAuth && spec.cards.length === 0;
    });

    return (
      <div className="space-y-2">
        {approved.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhum template APPROVED disponível para este canal. Cadastre templates em Canais → WhatsApp Oficial.
          </p>
        ) : selectable.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Só templates simples (sem carrossel/autenticação) podem ser usados em campanhas por enquanto.
          </p>
        ) : (
          selectable.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() =>
                onChange({
                  template: {
                    id: t.id,
                    name: t.name,
                    language: t.language,
                    category: t.category,
                    components: t.components as unknown as Array<Record<string, unknown>>,
                  },
                  mapping: { body: {}, buttons: {} },
                })
              }
              className="w-full text-left border rounded p-3 hover:bg-muted/50 transition"
            >
              <div className="flex items-center gap-2 mb-1">
                <span className="font-mono font-medium">{t.name}</span>
                <Badge variant="outline">{t.language}</Badge>
                <Badge variant="outline">{t.category}</Badge>
              </div>
              <div className="text-xs text-muted-foreground line-clamp-2">
                {t.components.find((c) => c.type === 'BODY')?.text || ''}
              </div>
            </button>
          ))
        )}
      </div>
    );
  }

  // ===== Tela 2 — mapeamento por slot (valor fixo | campo do contato) + preview =====
  const rawComponents = value.template.components as unknown as TemplateComponent[];
  const spec = parseTemplateParams(value.template.category, rawComponents);
  const mapping = value.mapping;
  const errors = validateMappingCompleteness(spec, mapping);
  const resolvedValues = resolveMappingToParamValues(spec, mapping, SAMPLE_CONTACT_DATA);

  const headerRawText = rawComponents.find(
    (c) => (c.type || '').toUpperCase() === 'HEADER' && (c.format || '').toUpperCase() === 'TEXT',
  )?.text;

  function updateMapping(patch: Partial<typeof mapping>) {
    onChange({ ...value!, mapping: { ...mapping, ...patch } });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between border rounded p-3 bg-muted/40">
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm font-medium">{value.template.name}</span>
          <Badge variant="outline">{value.template.language}</Badge>
          <Badge variant="outline">{value.template.category}</Badge>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange(null)}>
          Trocar template
        </Button>
      </div>

      {spec.headerTextVar && (
        <SlotMappingControl
          label={`Cabeçalho {{${spec.headerTextVar}}}`}
          mv={mapping.headerText}
          onChangeValue={(mv) => updateMapping({ headerText: mv })}
          placeholder={`Valor para {{${spec.headerTextVar}}}`}
          allowExpression={allowExpression}
        />
      )}

      {spec.headerMediaFormat && (
        <div className="space-y-1.5 border rounded-md p-3">
          <label className="text-xs font-medium">Mídia do cabeçalho (URL fixa)</label>
          <Input
            value={mapping.headerMedia?.value || ''}
            onChange={(e) => updateMapping({ headerMedia: { mode: 'link', value: e.target.value } })}
            placeholder="https://..."
          />
          <p className="text-xs text-muted-foreground">
            A Meta busca a mídia nesta URL no momento do envio, igual para todos os contatos (sem upload por campanha).
          </p>
        </div>
      )}

      {spec.bodyVars.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Variáveis do corpo:</p>
          {spec.bodyVars.map((name) => (
            <SlotMappingControl
              key={name}
              label={`Corpo {{${name}}}`}
              mv={mapping.body[name]}
              onChangeValue={(mv) => updateMapping({ body: { ...mapping.body, [name]: mv } })}
              placeholder={`Valor para {{${name}}}`}
              allowExpression={allowExpression}
            />
          ))}
        </div>
      )}

      {spec.buttons.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Botões:</p>
          {spec.buttons.map((btn) => (
            <SlotMappingControl
              key={btn.index}
              label={`${buttonLabel(btn.subType)} — ${btn.label}`}
              mv={mapping.buttons[btn.index]}
              onChangeValue={(mv) => updateMapping({ buttons: { ...mapping.buttons, [btn.index]: mv } })}
              placeholder={buttonLabel(btn.subType)}
              allowExpression={allowExpression}
            />
          ))}
        </div>
      )}

      {/* Pré-visualização interpolada com o contato de exemplo (SAMPLE_CONTACT_DATA) */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Pré-visualização (contato de exemplo)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {spec.headerTextVar && headerRawText && (
            <p className="font-semibold">
              {interpolate(headerRawText, { [spec.headerTextVar]: resolvedValues.headerText || '' })}
            </p>
          )}
          {spec.headerMediaFormat && (
            <div className="inline-flex items-center gap-1 text-xs bg-muted rounded px-2 py-1 mb-1">
              {spec.headerMediaFormat === 'IMAGE' ? 'Imagem' : spec.headerMediaFormat === 'VIDEO' ? 'Vídeo' : 'Documento'}
              {resolvedValues.headerMedia?.value ? ` — ${resolvedValues.headerMedia.value.slice(0, 32)}` : ' (pendente)'}
            </div>
          )}
          <p className="whitespace-pre-wrap">{interpolate(spec.bodyText, resolvedValues.body)}</p>
          {spec.footerText && <p className="text-xs text-muted-foreground">{spec.footerText}</p>}
          {spec.allButtons.length > 0 && (
            <div className="pt-1 space-y-1 border-t mt-1">
              {spec.allButtons.map((b, i) => {
                const paramSpec = spec.buttons.find((bb) => bb.index === i);
                let extra = '';
                if (paramSpec?.subType === 'url' && resolvedValues.buttons[i]) extra = ` (…/${resolvedValues.buttons[i]})`;
                if (paramSpec?.subType === 'copy_code' && resolvedValues.buttons[i]) extra = `: ${resolvedValues.buttons[i]}`;
                return (
                  <p key={`${b.type}-${i}`} className="text-xs text-blue-600">
                    {b.text}
                    {extra}
                  </p>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {errors.length > 0 ? (
        <p className="text-xs text-muted-foreground">Faltando: {errors.join(', ')}</p>
      ) : (
        <p className="text-xs text-green-600 flex items-center gap-1">
          <Check className="w-3 h-3" /> Mapeamento completo
        </p>
      )}
    </div>
  );
}
