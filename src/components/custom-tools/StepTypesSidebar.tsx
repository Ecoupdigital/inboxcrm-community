/* eslint-disable react-refresh/only-export-components -- arquivo exporta componente + helpers; afeta so HMR */
/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Database,
  Globe,
  GitBranch,
  Repeat,
  CheckCircle,
  Send,
  Calendar,
  Calculator,
  Type,
  Sparkles,
  Settings,
  Plus,
  Trash2,
  RefreshCw,
} from 'lucide-react';

// Fase 68-05 IA-16/23: steps não implementados no executor recebem disabled:true

export interface StepType {
  type: string;
  label: string;
  description: string;
  category: 'database' | 'http' | 'logic' | 'communication' | 'utility' | 'ai';
  icon: React.ReactNode;
  color: string;
  defaultConfig: Record<string, any>;
  disabled?: boolean;
}

export const STEP_TYPES: StepType[] = [
  // Database Operations
  {
    type: 'query_database',
    label: 'Query Database',
    description: 'Consultar dados no banco de dados',
    category: 'database',
    icon: <Database className="h-4 w-4" />,
    color: 'bg-blue-500',
    defaultConfig: {
      table: '',
      filter: {},
      select: '*',
      limit: 100,
    },
  },
  {
    type: 'insert_record',
    label: 'Insert Record',
    description: 'Inserir novo registro no banco',
    category: 'database',
    icon: <Database className="h-4 w-4" />,
    color: 'bg-green-500',
    defaultConfig: {
      table: '',
      data: {},
    },
  },
  {
    type: 'update_record',
    label: 'Update Record',
    description: 'Atualizar registro existente',
    category: 'database',
    icon: <Database className="h-4 w-4" />,
    color: 'bg-yellow-500',
    defaultConfig: {
      table: '',
      filter: {},
      data: {},
    },
  },
  {
    type: 'delete_record',
    label: 'Delete Record',
    description: 'Deletar registro do banco',
    category: 'database',
    icon: <Trash2 className="h-4 w-4" />,
    color: 'bg-red-500',
    defaultConfig: {
      table: '',
      filter: {},
    },
  },

  // HTTP Operations
  {
    type: 'http_request',
    label: 'HTTP Request',
    description: 'Fazer requisição HTTP externa',
    category: 'http',
    icon: <Globe className="h-4 w-4" />,
    color: 'bg-purple-500',
    defaultConfig: {
      method: 'GET',
      url: '',
      headers: {},
      body: {},
    },
  },

  // Logic Operations
  {
    type: 'transform',
    label: 'Transform Data',
    description: 'Transformar/mapear dados',
    category: 'logic',
    icon: <RefreshCw className="h-4 w-4" />,
    color: 'bg-indigo-500',
    defaultConfig: {
      mapping: {},
    },
  },
  {
    type: 'validate',
    label: 'Validate',
    description: 'Validar dados com schema',
    category: 'logic',
    icon: <CheckCircle className="h-4 w-4" />,
    color: 'bg-teal-500',
    disabled: true,
    defaultConfig: {
      schema: {},
    },
  },
  {
    type: 'condition',
    label: 'Condition (If/Else)',
    description: 'Executar lógica condicional',
    category: 'logic',
    icon: <GitBranch className="h-4 w-4" />,
    color: 'bg-orange-500',
    disabled: true,
    defaultConfig: {
      condition: '',
      operator: 'equals',
    },
  },
  {
    type: 'loop',
    label: 'Loop',
    description: 'Iterar sobre array/lista',
    category: 'logic',
    icon: <Repeat className="h-4 w-4" />,
    color: 'bg-pink-500',
    disabled: true,
    defaultConfig: {
      array_source: '',
      max_iterations: 100,
    },
  },

  // Communication
  {
    type: 'send_message',
    label: 'Send Message',
    description: 'Enviar mensagem para contato',
    category: 'communication',
    icon: <Send className="h-4 w-4" />,
    color: 'bg-cyan-500',
    disabled: true,
    defaultConfig: {
      contact_id: '',
      message: '',
      channel: 'whatsapp',
    },
  },

  // Utility Operations
  {
    type: 'date_time',
    label: 'Date/Time',
    description: 'Operações com datas e horários',
    category: 'utility',
    icon: <Calendar className="h-4 w-4" />,
    color: 'bg-lime-500',
    defaultConfig: {
      operation: 'now',
      format: 'ISO',
    },
  },
  {
    type: 'math',
    label: 'Math Operation',
    description: 'Operações matemáticas',
    category: 'utility',
    icon: <Calculator className="h-4 w-4" />,
    color: 'bg-amber-500',
    defaultConfig: {
      operation: 'add',
      operands: [],
    },
  },
  {
    type: 'text',
    label: 'Text Operation',
    description: 'Operações com texto',
    category: 'utility',
    icon: <Type className="h-4 w-4" />,
    color: 'bg-slate-500',
    defaultConfig: {
      operation: 'concat',
      inputs: [],
    },
  },

  // AI Operations
  {
    type: 'generate',
    label: 'AI Generate',
    description: 'Gerar conteúdo com IA',
    category: 'ai',
    icon: <Sparkles className="h-4 w-4" />,
    color: 'bg-violet-500',
    disabled: true,
    defaultConfig: {
      prompt: '',
      model: 'gpt-4',
      max_tokens: 500,
    },
  },
];

interface StepTypesSidebarProps {
  onAddStep: (stepType: StepType) => void;
}

export function StepTypesSidebar({ onAddStep }: StepTypesSidebarProps) {
  const categories = [
    { key: 'database', label: 'Database', icon: <Database className="h-4 w-4" /> },
    { key: 'http', label: 'HTTP', icon: <Globe className="h-4 w-4" /> },
    { key: 'logic', label: 'Logic', icon: <GitBranch className="h-4 w-4" /> },
    { key: 'communication', label: 'Communication', icon: <Send className="h-4 w-4" /> },
    { key: 'utility', label: 'Utility', icon: <Settings className="h-4 w-4" /> },
    { key: 'ai', label: 'AI', icon: <Sparkles className="h-4 w-4" /> },
  ];

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="text-base">step types</CardTitle>
        <CardDescription>arraste ou clique para adicionar ao canvas</CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <ScrollArea className="h-[220px] sm:h-[600px]">
          <div className="space-y-4 p-4">
            {categories.map((category) => {
              const categorySteps = STEP_TYPES.filter(
                (s) => s.category === category.key
              );

              if (categorySteps.length === 0) return null;

              return (
                <div key={category.key} className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    {category.icon}
                    <span>{category.label}</span>
                    <Badge variant="secondary" className="text-xs">
                      {categorySteps.length}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-1">
                    {categorySteps.map((stepType) => (
                      <TooltipProvider key={stepType.type}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              onClick={() => !stepType.disabled && onAddStep(stepType)}
                              disabled={stepType.disabled}
                              className={`w-full text-left p-3 border rounded-lg transition-colors group ${
                                stepType.disabled
                                  ? 'opacity-50 cursor-not-allowed bg-muted/20'
                                  : 'hover:bg-muted/50'
                              }`}
                            >
                              <div className="flex items-start gap-3">
                                <div
                                  className={`w-8 h-8 rounded-lg flex items-center justify-center text-white ${stepType.color} flex-shrink-0`}
                                >
                                  {stepType.icon}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2">
                                    <h4 className="font-medium text-sm truncate">
                                      {stepType.label}
                                    </h4>
                                    {stepType.disabled ? (
                                      <Badge variant="secondary" className="text-[10px] px-1 py-0 shrink-0">Em breve</Badge>
                                    ) : (
                                      <Plus className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" />
                                    )}
                                  </div>
                                  <p className="text-xs text-muted-foreground">
                                    {stepType.description}
                                  </p>
                                </div>
                              </div>
                            </button>
                          </TooltipTrigger>
                          {stepType.disabled && (
                            <TooltipContent>
                              <p>Em breve - ainda não implementado</p>
                            </TooltipContent>
                          )}
                        </Tooltip>
                      </TooltipProvider>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  );
}
