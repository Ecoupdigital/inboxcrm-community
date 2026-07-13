import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { ChevronDown, Copy, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PayloadVariable } from '@/lib/automation/flattenPayload';
import type { UpstreamOutput } from '@/lib/automation/nodeOutputs';
import type { CustomField } from '@/hooks/useCustomFields';

interface Variable {
  label: string;
  value: string;
  description?: string;
  category: string;
}

interface VariablePickerProps {
  onSelect: (variable: string) => void;
  /** Fase 84-02: variáveis do payload registradas no trigger webhook da automação */
  webhookVariables?: PayloadVariable[];
  /** Fase 100-02 (S2): saídas dos nós upstream (BFS reverso), computadas por computeUpstreamOutputs */
  upstreamVariables?: UpstreamOutput[];
  /** Fase 104-03b: campos personalizados da org (repassados por prop — zero fetch novo aqui) */
  customFields?: CustomField[];
  className?: string;
}

// Definir variáveis disponíveis por categoria
const AVAILABLE_VARIABLES: Variable[] = [
  // Contato
  {
    label: 'Nome do Contato',
    value: '{{contact.name}}',
    description: 'Nome completo do contato',
    category: 'Contato'
  },
  {
    label: 'Telefone do Contato',
    value: '{{contact.phone}}',
    description: 'Número de telefone',
    category: 'Contato'
  },
  {
    label: 'Email do Contato',
    value: '{{contact.email}}',
    description: 'Endereço de email',
    category: 'Contato'
  },
  {
    label: 'ID do Contato',
    value: '{{contact.id}}',
    description: 'Identificador único',
    category: 'Contato'
  },

  // Mensagem
  {
    label: 'Corpo da Mensagem',
    value: '{{message.body}}',
    description: 'Texto da mensagem recebida',
    category: 'Mensagem'
  },
  {
    label: 'Data/Hora da Mensagem',
    value: '{{message.created_at}}',
    description: 'Quando a mensagem foi recebida',
    category: 'Mensagem'
  },
  {
    label: 'Direção da Mensagem',
    value: '{{message.direction}}',
    description: 'in (recebida) ou out (enviada)',
    category: 'Mensagem'
  },
  {
    label: 'URL de Mídia',
    value: '{{message.media_url}}',
    description: 'Link da mídia (se houver)',
    category: 'Mensagem'
  },

  // Canal
  // F2/F3 (100-02): a variável falsa de nome de canal (executor não resolve — context
  // não tem `channel` aninhado) foi removida, e o tipo do canal agora usa channel_type
  // na raiz do context, que é o que o executor de fato grava.
  {
    label: 'Tipo do Canal',
    value: '{{channel_type}}',
    description: 'whatsapp, whatsapp_cloud, ig',
    category: 'Canal'
  },

  // Conversa
  {
    label: 'Status da Conversa',
    value: '{{conversation.status}}',
    description: 'open, closed, etc',
    category: 'Conversa'
  },
  {
    label: 'Última Mensagem Em',
    value: '{{conversation.last_message_at}}',
    description: 'Data da última mensagem',
    category: 'Conversa'
  },

  // Negócio (Deal)
  {
    label: 'Título do Negócio',
    value: '{{deal.title}}',
    description: 'Nome do negócio',
    category: 'Negócio'
  },
  {
    label: 'Valor do Negócio',
    value: '{{deal.value}}',
    description: 'Valor monetário',
    category: 'Negócio'
  },
  {
    label: 'Estágio do Negócio',
    value: '{{deal.stage}}',
    description: 'Estágio atual no pipeline',
    category: 'Negócio'
  },

  // Usuário
  {
    label: 'Nome do Usuário',
    value: '{{user.name}}',
    description: 'Nome do usuário responsável',
    category: 'Usuário'
  },
  {
    label: 'Email do Usuário',
    value: '{{user.email}}',
    description: 'Email do usuário',
    category: 'Usuário'
  },

  // F2/F3 (100-02): 'Resposta da IA'/'Variável Customizada' removidas — eram fixas e
  // fantasiosas (nome hardcoded que só existe se o nó upstream usar o default). A
  // categoria "Saídas de nós anteriores" (buildVariableCategories/upstreamVariables)
  // substitui isso com o nome REAL configurado em cada nó.

  // Data/Hora
  {
    label: 'Data de Hoje',
    value: '{{trigger_data.timestamp}}',
    description: 'Data/hora do disparo',
    category: 'Sistema'
  },
];

// Fase 100-02 (S2/F1): função PURA de categorização — testável sem montar o componente.
// Ordem: saídas de nós upstream (mais relevante — o que o dono pediu), depois webhook,
// depois as fixas, depois campos personalizados (Fase 104-03b).
export function buildVariableCategories(
  upstreamVariables?: UpstreamOutput[],
  webhookVariables?: PayloadVariable[],
  customFields?: CustomField[]
): Record<string, Variable[]> {
  // Upstream primeiro; value {{variables.<nome>}} (namespace inequívoco, não colide com a raiz do contexto).
  const upstreamCat: Variable[] = (upstreamVariables || []).map((v) => ({
    label: `${v.nodeLabel} · ${v.name}`,
    value: `{{variables.${v.name}}}`,
    description: v.note ? `${v.note} (tipo: ${v.sampleType})` : `tipo: ${v.sampleType}`,
    category: 'Saídas de nós anteriores',
  }));
  // Fase 84-02: variáveis dinâmicas do webhook (registradas no trigger) entram
  // ANTES das fixas — são as mais relevantes quando a automação é disparada por webhook.
  const webhookCat: Variable[] = (webhookVariables || []).map((v) => ({
    label: v.label || v.path,
    value: `{{webhook_payload.${v.path}}}`,
    description: v.sample !== undefined ? `ex: ${v.sample}` : 'Campo do payload do webhook',
    category: 'Webhook',
  }));
  // Fase 104-03b: campos personalizados (custom_fields_crmecoup) com o path real de leitura
  // (convenção do fieldCatalog.ts: contact.attributes_json.<nome> / deal.attributes_json.<nome>).
  // Chave com '.' não resolve no getValueFromContext (split('.') quebra o segmento) — excluída
  // com honestidade em vez de oferecer uma variável que nunca interpola.
  const customCat: Variable[] = (customFields || [])
    .filter((f) => !f.name.includes('.'))
    .map((f) => {
      const base = f.description
        ? `${f.description} (campo personalizado)`
        : `Campo personalizado (${f.field_type})`;
      return {
        label: `${f.entity_type === 'deal' ? 'Negócio' : 'Contato'} · ${f.name}`,
        value: f.entity_type === 'deal'
          ? `{{deal.attributes_json.${f.name}}}`
          : `{{contact.attributes_json.${f.name}}}`,
        description: f.entity_type === 'deal'
          ? `${base}, disponível quando o negócio está no contexto`
          : base,
        category: 'Campos personalizados',
      };
    });
  return [...upstreamCat, ...webhookCat, ...AVAILABLE_VARIABLES, ...customCat].reduce(
    (acc, variable) => {
      (acc[variable.category] ||= []).push(variable);
      return acc;
    },
    {} as Record<string, Variable[]>
  );
}

// Fase 104-03b: função PURA de busca sobre as categorias já montadas — usada pela coluna
// direita do layout 2 colunas. Filtra por label/value/description, case-insensitive.
export function filterVariableCategories(
  categories: Record<string, Variable[]>,
  query: string
): Record<string, Variable[]> {
  const q = query.trim().toLowerCase();
  if (!q) return categories;
  const out: Record<string, Variable[]> = {};
  for (const [cat, vars] of Object.entries(categories)) {
    const hit = vars.filter(
      (v) =>
        v.label.toLowerCase().includes(q) ||
        v.value.toLowerCase().includes(q) ||
        (v.description || '').toLowerCase().includes(q)
    );
    if (hit.length > 0) out[cat] = hit;
  }
  return out;
}

export function VariablePicker({ onSelect, webhookVariables, upstreamVariables, customFields, className }: VariablePickerProps) {
  const [open, setOpen] = useState(false);
  const [copiedVar, setCopiedVar] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  const categories = buildVariableCategories(upstreamVariables, webhookVariables, customFields);
  const categoryNames = Object.keys(categories);
  const filtered = filterVariableCategories(categories, searchQuery);

  // Categoria ativa: default = primeira do conjunto completo (não depende de busca).
  const activeCategory = selectedCategory && categoryNames.includes(selectedCategory)
    ? selectedCategory
    : categoryNames[0];

  // Se a busca zerar a categoria selecionada, pula pra primeira que ainda tem match.
  useEffect(() => {
    if (activeCategory && !filtered[activeCategory]) {
      const firstMatch = Object.keys(filtered)[0];
      if (firstMatch) setSelectedCategory(firstMatch);
    }
  }, [filtered, activeCategory]);

  const handleSelect = (variable: Variable) => {
    onSelect(variable.value);
    setCopiedVar(variable.value);

    // Reset estado de "copiado" após 2 segundos
    setTimeout(() => {
      setCopiedVar(null);
    }, 2000);
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setSearchQuery('');
      setSelectedCategory(null);
    }
  };

  const itemsToShow = (activeCategory && filtered[activeCategory]) || [];

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn("gap-2", className)}
        >
          <span>inserir variável</span>
          <ChevronDown className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[560px] max-w-[92vw] p-0" align="start">
        <div className="flex h-[380px]">
          {/* Coluna esquerda: categorias */}
          <nav
            aria-label="Categorias de variáveis"
            className="w-44 shrink-0 border-r border-border/60 bg-muted/20 overflow-y-auto p-1.5 space-y-0.5"
          >
            {categoryNames.map((category) => {
              const count = filtered[category]?.length ?? 0;
              const isActive = category === activeCategory;
              const hasMatch = count > 0;
              return (
                <button
                  key={category}
                  type="button"
                  disabled={!hasMatch}
                  aria-pressed={isActive}
                  onClick={() => setSelectedCategory(category)}
                  className={cn(
                    "w-full text-left px-2 py-1.5 rounded text-xs transition-colors",
                    isActive ? "bg-primary text-primary-foreground" : "hover:bg-accent",
                    !hasMatch && "opacity-50"
                  )}
                >
                  {category} <span className="opacity-70">({count})</span>
                </button>
              );
            })}
          </nav>

          {/* Coluna direita: busca + campos da categoria selecionada */}
          <div className="flex-1 flex flex-col min-w-0">
            <div className="p-2 border-b border-border/60">
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="> buscar variável..."
                className="h-8 text-sm"
              />
            </div>
            <div className="flex-1 overflow-y-auto">
              {itemsToShow.length === 0 ? (
                <p className="text-xs font-mono text-muted-foreground text-center py-8">
                  // nenhuma variável encontrada
                </p>
              ) : (
                <div className="divide-y divide-border/40">
                  {itemsToShow.map((variable) => (
                    <button
                      key={variable.value}
                      type="button"
                      onClick={() => handleSelect(variable)}
                      className="w-full px-3 py-2.5 text-left hover:bg-accent transition-colors group"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-sm mb-0.5 tracking-tight">
                            {variable.label}
                          </div>
                          {variable.description && (
                            <div className="text-xs text-muted-foreground mb-1">
                              {variable.description}
                            </div>
                          )}
                          <code className="text-[11px] bg-muted/60 text-primary px-1.5 py-0.5 rounded font-mono">
                            {variable.value}
                          </code>
                        </div>
                        <div className="flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                          {copiedVar === variable.value ? (
                            <Check className="h-4 w-4 text-success" />
                          ) : (
                            <Copy className="h-4 w-4 text-muted-foreground" />
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="p-2.5 border-t border-border/60 bg-muted/20">
              <p className="text-xs text-muted-foreground font-mono">
                // use <code className="bg-background text-primary px-1 py-0.5 rounded">{'{{'}variavel{'}}'}</code> com chaves duplas
              </p>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
