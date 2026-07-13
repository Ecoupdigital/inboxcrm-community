/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from 'react';
import { format } from 'date-fns';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle,
  DialogDescription,
  DialogFooter 
} from '@/components/ui/dialog';
import { 
  Form, 
  FormControl, 
  FormField, 
  FormItem, 
  FormLabel, 
  FormMessage 
} from '@/components/ui/form';
import { 
  Tabs, 
  TabsContent, 
  TabsList, 
  TabsTrigger 
} from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Image,
  Video,
  FileText,
  Music,
  X,
  Eye,
  Users,
  Send,
  Tag
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useChannels } from '@/hooks/useChannels';
import { usePipelines } from '@/hooks/usePipelines';
import { useStages } from '@/hooks/useStages';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useTagsQuery } from '@/hooks/useTags';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { CampaignAudienceCsvImport } from './CampaignAudienceCsvImport';
import { CampaignTemplateConfigurator, SAMPLE_CONTACT_DATA } from './CampaignTemplateConfigurator';
import {
  parseTemplateParams,
  validateMappingCompleteness,
  resolveMappingToParamValues,
  buildSendComponents,
  type TemplateComponent,
} from '@/lib/wacl-template-send';
import type {
  Campaign,
  CampaignFormData,
  CampaignTemplateConfig,
  FilterConfig,
  StageSelection,
  MediaType
} from '@/types/campaigns';
import { AVAILABLE_PLACEHOLDERS } from '@/types/campaigns';

// Fase 99 (Gap 1 da auditoria): message_template perde o `min(1)` incondicional.
// No modo cloud a Textarea que popula esse campo não é renderizada e o campo RHF
// fica '' — min(1) faria o zodResolver desviar pro onInvalid, nunca rodando o
// handleSubmit. A exigência de mensagem/template vira condicional ao tipo de
// canal DENTRO do handleSubmit (ver passo 2 do handleSubmit).
export const campaignSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  description: z.string().optional(),
  channel_id: z.string().min(1, 'Canal é obrigatório'),
  message_template: z.string(),
  media_file: z.any().optional(),
  media_type: z.enum(['image', 'video', 'document', 'audio']).optional(),
  delay_min_seconds: z.number().min(1, 'Delay mínimo deve ser pelo menos 1 segundo'),
  delay_max_seconds: z.number().min(1, 'Delay máximo deve ser pelo menos 1 segundo'),
  scheduled_at: z.string().optional(),
  is_template: z.boolean().optional().default(false),
  send_window_enabled: z.boolean().optional().default(false),
  send_window_hour_start: z.string().optional(),
  send_window_hour_end: z.string().optional(),
  send_window_days: z.array(z.number()).optional(),
  filter_type: z.enum(['deals', 'contacts', 'tags', 'custom', 'custom_field']),
  filter_config: z.any()
}).refine((data) => {
  if (data.delay_max_seconds < data.delay_min_seconds) {
    return false;
  }
  return true;
}, {
  message: 'Delay máximo deve ser maior ou igual ao mínimo',
  path: ['delay_max_seconds']
});

interface CampaignFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: CampaignFormData) => Promise<void>;
  campaign?: Campaign;
  loading?: boolean;
}

export function CampaignForm({ 
  open, 
  onOpenChange, 
  onSubmit, 
  campaign, 
  loading = false 
}: CampaignFormProps) {
  // Estados para seleção de estágios (NOVO)
  const [selectedPipeline, setSelectedPipeline] = useState<string>('');
  const [selectedStages, setSelectedStages] = useState<StageSelection[]>([]);
  const [loadingStages, setLoadingStages] = useState(false);

  // Estados para filtro por tags (73-005)
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [tagMatch, setTagMatch] = useState<'any' | 'all'>('any');

  // Estados para filtro por campo customizado (73-005)
  const [cfField, setCfField] = useState<string>('');
  const [cfOp, setCfOp] = useState<'eq' | 'contains'>('eq');
  const [cfValue, setCfValue] = useState<string>('');

  // Estado para toggle CSV vs textarea (73-006)
  const [customAudienceMode, setCustomAudienceMode] = useState<'paste' | 'csv'>('paste');

  // Estado para popover de envio de teste (73-005)
  const [sendTestOpen, setSendTestOpen] = useState(false);
  const [sendTestPhone, setSendTestPhone] = useState('');
  const [sendTestLoading, setSendTestLoading] = useState(false);

  // Fase 99: configuração de template pra canal oficial (whatsapp_cloud)
  const [templateConfig, setTemplateConfig] = useState<CampaignTemplateConfig | null>(null);
  const [templateConfigError, setTemplateConfigError] = useState<string | null>(null);

  // Estados existentes
  const [previewMessage, setPreviewMessage] = useState('');
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [customPhones, setCustomPhones] = useState<string>('');
  const [validPhones, setValidPhones] = useState<string[]>([]);
  const [invalidPhones, setInvalidPhones] = useState<string[]>([]);
  
  // Estado para manter o arquivo de mídia persistente entre mudanças de aba
  const [selectedMediaFile, setSelectedMediaFile] = useState<File | null>(null);
  const [selectedMediaType, setSelectedMediaType] = useState<MediaType | null>(null);

  // Aba controlada — usado pra pular pra aba com erro de validação
  const [activeTab, setActiveTab] = useState<'basic' | 'message' | 'contacts' | 'schedule'>('basic');

  const { toast } = useToast();
  const { currentOrganization } = useOrganizationContext();
  const { channels, loading: channelsLoading } = useChannels();
  const { pipelines, loading: pipelinesLoading } = usePipelines();
  const { stages } = useStages();
  const { data: availableTags = [], isLoading: tagsLoading } = useTagsQuery();
  

  const form = useForm<CampaignFormData>({
    resolver: zodResolver(campaignSchema),
    defaultValues: {
      name: '',
      description: '',
      channel_id: '',
      message_template: '',
      delay_min_seconds: 5,
      delay_max_seconds: 15,
      is_template: false,
      send_window_enabled: false,
      send_window_hour_start: '08:00',
      send_window_hour_end: '20:00',
      send_window_days: [1, 2, 3, 4, 5],
      filter_type: 'deals',
      filter_config: {}
    }
  });

  const watchTemplate = form.watch('message_template');
  const watchFilterType = form.watch('filter_type');
  const watchMediaFile = form.watch('media_file');
  const watchChannelId = form.watch('channel_id');
  const selectedChannel = channels.find((c) => c.id === watchChannelId);

  // Fase 99: sair do modo cloud (ex: trocar de canal) limpa a config de template
  // pra não vazar mapeamento de um template pra outro canal/campanha.
  useEffect(() => {
    if (selectedChannel?.type !== 'whatsapp_cloud') {
      setTemplateConfig(null);
      setTemplateConfigError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchChannelId]);

  // Função para validar e processar números de telefone customizados
  const processCustomPhones = (text: string): { valid: string[], invalid: string[] } => {
    const lines = text.split('\n').map(line => line.trim()).filter(line => line.length > 0);
    
    // Regex para validar formato: 5[1-9][1-9]XXXXXXXX ou 5[1-9][1-9]XXXXXXXXX (8 ou 9 dígitos após DDD)
    const phoneRegex = /^55[1-9][1-9]\d{8,9}$/;
    
    const valid: string[] = [];
    const invalid: string[] = [];
    
    lines.forEach(line => {
      // Remover todos os caracteres que não sejam números
      const cleaned = line.replace(/\D/g, '');
      
      // Adicionar 55 no início se não tiver
      let formatted = cleaned;
      if (!cleaned.startsWith('55') && cleaned.length >= 10) {
        formatted = '55' + cleaned;
      }
      
      // Validar formato
      if (phoneRegex.test(formatted)) {
        // Remover duplicatas
        if (!valid.includes(formatted)) {
          valid.push(formatted);
        }
      } else {
        invalid.push(line);
      }
    });
    
    // Limitar a 1000 números
    if (valid.length > 1000) {
      const excess = valid.splice(1000);
      invalid.push(...excess.map(p => `${p} (excede limite de 1000)`));
    }
    
    return { valid, invalid };
  };

  // Atualizar validação quando o texto dos telefones mudar
  useEffect(() => {
    if (watchFilterType === 'custom' && customPhones) {
      const { valid, invalid } = processCustomPhones(customPhones);
      setValidPhones(valid);
      setInvalidPhones(invalid);
    } else {
      setValidPhones([]);
      setInvalidPhones([]);
    }
  }, [customPhones, watchFilterType]);

  // Validar números customizados quando são carregados da campanha
  useEffect(() => {
    if (watchFilterType === 'custom' && customPhones && campaign) {
      const { valid, invalid} = processCustomPhones(customPhones);
      setValidPhones(valid);
      setInvalidPhones(invalid);
    }
  }, [customPhones, watchFilterType, campaign]);

  // NOVO: Carregar estágios quando o pipeline é selecionado
  useEffect(() => {
    if (selectedPipeline && watchFilterType === 'deals') {
      loadStagesForPipeline(selectedPipeline);
    } else {
      setSelectedStages([]);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPipeline, watchFilterType]);

  // Reset form when dialog opens/closes
  useEffect(() => {
    if (open) {
      
      if (campaign) {
        const existingWindow = (campaign as any).send_window_json;
        form.reset({
          name: campaign.name,
          description: campaign.description || '',
          channel_id: campaign.channel_id,
          message_template: campaign.message_template,
          delay_min_seconds: campaign.delay_min_seconds,
          delay_max_seconds: campaign.delay_max_seconds,
          scheduled_at: campaign.scheduled_at ? format(new Date(campaign.scheduled_at), "yyyy-MM-dd'T'HH:mm") : '',
          is_template: !!campaign.is_template,
          send_window_enabled: !!existingWindow,
          send_window_hour_start: existingWindow?.hour_start ?? '08:00',
          send_window_hour_end: existingWindow?.hour_end ?? '20:00',
          send_window_days: existingWindow?.days_of_week ?? [1, 2, 3, 4, 5],
          filter_type: 'deals',
          filter_config: {}
        });
        
        // Carregar filtros da campanha (deals ou números customizados)
        loadCampaignFilters();

        // Fase 99: recarregar config de template (campanha cloud) ao editar
        setTemplateConfig((campaign as { template_config?: CampaignTemplateConfig | null }).template_config ?? null);
        setTemplateConfigError(null);
      } else {
        form.reset({
          name: '',
          description: '',
          channel_id: '',
          message_template: '',
          delay_min_seconds: 5,
          delay_max_seconds: 15,
          scheduled_at: '',
          is_template: false,
          send_window_enabled: false,
          send_window_hour_start: '08:00',
          send_window_hour_end: '20:00',
          send_window_days: [1, 2, 3, 4, 5],
          filter_type: 'deals',
          filter_config: {}
        });

        // Fase 99: nova campanha começa sem template configurado
        setTemplateConfig(null);
        setTemplateConfigError(null);

        // Limpar dados de filtros
        setCustomPhones('');
        setValidPhones([]);
        setInvalidPhones([]);
        setSelectedPipeline('');
        setSelectedStages([]);
        setSelectedTagIds([]);
        setTagMatch('any');
        setCfField('');
        setCfOp('eq');
        setCfValue('');
        setCustomAudienceMode('paste');
        
        // Limpar estados de mídia
        setSelectedMediaFile(null);
        setSelectedMediaType(null);
      }
      setPreviewMessage('');
      setMediaPreview(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]); // Removido campaign e form das dependências

  // Update preview when template changes
  useEffect(() => {
    if (watchTemplate) {
      
      let preview = watchTemplate;
      AVAILABLE_PLACEHOLDERS.forEach(placeholder => {
        const regex = new RegExp(`\\{\\{${placeholder.key}\\}\\}`, 'g');
        preview = preview.replace(regex, placeholder.example);
      });
      
      setPreviewMessage(preview);
    } else {
      setPreviewMessage('');
    }
  }, [watchTemplate]);

  // Handle media file preview
  useEffect(() => {
    if (watchMediaFile && Array.isArray(watchMediaFile) && watchMediaFile.length > 0) {
      const file = watchMediaFile[0];
      const url = URL.createObjectURL(file);
      setMediaPreview(url);
      
      return () => URL.revokeObjectURL(url);
    } else {
      setMediaPreview(null);
    }
  }, [watchMediaFile]);

  const handleSubmit = async (data: CampaignFormData) => {
    // Falha de audiencia (filter_config) acontece DEPOIS do zod passar, entao o
    // invalid-handler do form.handleSubmit NAO dispara. Sem isto, clicar "Criar"
    // com audiencia incompleta falhava em SILENCIO (dialog aberto, sem toast,
    // sem trocar de aba). Aqui replicamos a UX do invalid-handler: erro no campo
    // + troca pra aba "contacts" + toast destrutivo.
    const failAudience = (msg: string) => {
      form.setError('filter_config', { message: msg });
      setActiveTab('contacts');
      toast({
        title: 'Preencha os campos obrigatórios',
        description: `• ${msg}`,
        variant: 'destructive',
      });
    };

    // Fase 99 (Gap 1): a exigência de mensagem/template zod (min(1)) saiu do
    // schema (task 3, passo 0) e vira condicional ao tipo de canal aqui.
    if (selectedChannel?.type === 'whatsapp_cloud') {
      if (!templateConfig) {
        setTemplateConfigError('Selecione um template aprovado');
        setActiveTab('message');
        toast({ title: 'Configure o template', description: 'Selecione um template aprovado antes de salvar.', variant: 'destructive' });
        return;
      }
      const spec = parseTemplateParams(templateConfig.template.category, templateConfig.template.components as unknown as TemplateComponent[]);
      const mappingErrors = validateMappingCompleteness(spec, templateConfig.mapping);
      if (mappingErrors.length > 0) {
        setTemplateConfigError(mappingErrors.join('; '));
        setActiveTab('message');
        toast({ title: 'Mapeamento incompleto', description: `• ${mappingErrors.join('\n• ')}`, variant: 'destructive' });
        return;
      }
      setTemplateConfigError(null);
    } else if (!data.message_template?.trim()) {
      // UazAPI: exigência de mensagem saiu do zod (task 3 passo 0) e passou pra cá.
      form.setError('message_template', { message: 'Template da mensagem é obrigatório' });
      setActiveTab('message');
      toast({ title: 'Preencha os campos obrigatórios', description: '• Template da mensagem é obrigatório', variant: 'destructive' });
      return;
    }

    try {
      // Processar upload de arquivo de mídia se existir (usar estado local)
      let mediaUrl: string | undefined = undefined;
      let mediaType: string | undefined = undefined;
      
      if (selectedMediaFile && selectedMediaType) {
        
        try {
          const userOrgId = currentOrganization?.id;
          if (!userOrgId) {
            throw new Error('Usuário não possui organização associada');
          }
          
          // Gerar nome único para o arquivo
          const fileExtension = selectedMediaFile.name.split('.').pop();
          const fileName = `${Date.now()}-${Math.random().toString(36).substring(2)}.${fileExtension}`;
          const filePath = `campaigns/${userOrgId}/${fileName}`;
          
          // Upload para Supabase Storage
          const { error: uploadError } = await supabase.storage
            .from('media-files')
            .upload(filePath, selectedMediaFile, {
              contentType: selectedMediaFile.type,
              upsert: false
            });
            
          if (uploadError) {
            throw new Error(`Erro no upload: ${uploadError.message}`);
          }
          
          // Obter URL pública
          const { data: urlData } = supabase.storage
            .from('media-files')
            .getPublicUrl(filePath);
            
          mediaUrl = urlData.publicUrl;
          mediaType = selectedMediaType;
        } catch (uploadError) {
          throw new Error('Erro ao fazer upload do arquivo. Tente novamente.');
        }
      }
      
      // Preparar dados do filtro baseado no tipo selecionado
      let filterConfig: FilterConfig = {};
      
      if (data.filter_type === 'deals') {
        // NOVO: Salvar pipeline e estágios selecionados
        const selectedStageIds = selectedStages
          .filter(s => s.selected)
          .map(s => s.stage_id);
        
        if (!selectedPipeline) {
          failAudience('Selecione um pipeline');
          return;
        }

        if (selectedStageIds.length === 0) {
          failAudience('Selecione pelo menos um estágio');
          return;
        }
        
        filterConfig = {
          pipeline_id: selectedPipeline,
          stage_ids: selectedStageIds
        };
      } else if (data.filter_type === 'custom') {
        // Validar números customizados
        if (validPhones.length === 0) {
          failAudience('Adicione pelo menos um número válido');
          return;
        }

        filterConfig = {
          custom_phones: validPhones // Salvar números validados
        };
      } else if (data.filter_type === 'tags') {
        if (selectedTagIds.length === 0) {
          failAudience('Selecione pelo menos uma tag');
          return;
        }
        filterConfig = {
          tag_ids: selectedTagIds,
          match: tagMatch,
        };
      } else if ((data.filter_type as string) === 'custom_field') {
        if (!cfField || !cfValue) {
          failAudience('Informe campo e valor para filtrar');
          return;
        }
        filterConfig = {
          field: cfField,
          op: cfOp,
          value: cfValue,
        };
      }
      
      // Montar send_window_json (null se desabilitado)
      const sendWindowJson = data.send_window_enabled
        ? {
            hour_start: data.send_window_hour_start || '08:00',
            hour_end: data.send_window_hour_end || '20:00',
            days_of_week: data.send_window_days ?? [1, 2, 3, 4, 5],
          }
        : null;

      const formData: CampaignFormData = {
        ...data,
        media_url: mediaUrl, // Usar URL do upload real
        media_type: mediaType as MediaType, // Usar tipo do upload real
        filter_config: filterConfig,
        send_window_json: sendWindowJson,
        template_config: selectedChannel?.type === 'whatsapp_cloud' ? templateConfig : null,
        // Fase 99: garante o body legível [template:<name>] mesmo que
        // handleTemplateConfigChange não tenha rodado (ex: campo carregado do reset).
        message_template: selectedChannel?.type === 'whatsapp_cloud' && templateConfig
          ? `[template:${templateConfig.template.name}]`
          : data.message_template,
      };
      
      await onSubmit(formData);
      
      // Só fechar o dialog se não houver erro
      onOpenChange(false);
    } catch (error) {
      // Error handling is done in the form validation
    }
  };


  const loadCampaignFilters = async () => {
    if (!campaign) return;
    
    try {
      // Buscar todos os filtros da campanha
      const { data: filters, error } = await supabase
        .from('campaign_filters_crmecoup' as any)
        .select('filter_type, filter_config')
        .eq('campaign_id', campaign.id);

      if (error) {
        return;
      }
      
      if (filters && filters.length > 0) {
        const filter = filters[0] as any; // Pegar o primeiro filtro
        
        if (filter.filter_type === 'deals') {
          // Configurar tipo de filtro para deals
          form.setValue('filter_type', 'deals');

          // NOVO: Carregar pipeline e estágios
          if (filter.filter_config?.pipeline_id) {
            setSelectedPipeline(filter.filter_config.pipeline_id);
            // Os estágios serão carregados pelo useEffect que observa selectedPipeline
          }
        } else if (filter.filter_type === 'custom') {
          // Configurar tipo de filtro para custom e carregar números
          form.setValue('filter_type', 'custom');

          if (filter.filter_config?.custom_phones) {
            const phones = filter.filter_config.custom_phones;
            const phonesText = phones.join('\n');
            setCustomPhones(phonesText);
          }
        } else if (filter.filter_type === 'tags') {
          form.setValue('filter_type', 'tags');
          if (filter.filter_config?.tag_ids) {
            setSelectedTagIds(filter.filter_config.tag_ids);
          }
          if (filter.filter_config?.match) {
            setTagMatch(filter.filter_config.match);
          }
        } else if (filter.filter_type === 'custom_field') {
          form.setValue('filter_type', 'custom_field' as any);
          if (filter.filter_config?.field) setCfField(filter.filter_config.field);
          if (filter.filter_config?.op) setCfOp(filter.filter_config.op);
          if (filter.filter_config?.value) setCfValue(filter.filter_config.value);
        }
      }
    } catch (error) {
      // Error loading filters - fail silently
    }
  };

  // NOVA FUNÇÃO: Carregar estágios com contagem de contatos
  const loadStagesForPipeline = async (pipelineId: string) => {
    if (!pipelineId) {
      setSelectedStages([]);
      return;
    }

    try {
      setLoadingStages(true);

      // Buscar estágios do pipeline selecionado
      const pipelineStages = stages.filter(stage => stage.pipeline_id === pipelineId);

      // Buscar contagem de contatos por estágio
      const stageSelections: StageSelection[] = await Promise.all(
        pipelineStages.map(async (stage) => {
          // Contar deals (contatos únicos) neste estágio
          const { count } = await supabase
            .from('deals_crmecoup')
            .select('contact_id', { count: 'exact', head: true })
            .eq('stage_id', stage.id);

          return {
            stage_id: stage.id,
            stage_name: stage.name,
            stage_position: stage.position,
            contact_count: count || 0,
            selected: false // Inicialmente nenhum selecionado
          };
        })
      );

      // Ordenar por posição
      stageSelections.sort((a, b) => a.stage_position - b.stage_position);

      // Se estiver editando campanha, carregar estágios previamente selecionados
      if (campaign) {
        const { data: filters } = await supabase
          .from('campaign_filters_crmecoup' as any)
          .select('filter_config')
          .eq('campaign_id', campaign.id)
          .eq('filter_type', 'deals')
          .single();

        if ((filters as any)?.filter_config?.stage_ids) {
          const selectedStageIds = (filters as any).filter_config.stage_ids;
          stageSelections.forEach(stage => {
            stage.selected = selectedStageIds.includes(stage.stage_id);
          });
        }
      }

      setSelectedStages(stageSelections);
    } catch (error) {
      // Error loading stages - fail silently
    } finally {
      setLoadingStages(false);
    }
  };

  // Fase 99: mantém o campo RHF message_template sempre não-vazio quando há
  // template selecionado (defesa em profundidade contra o bloqueador do Gap 1 +
  // consistência de preview/teste com o body legível [template:<name>]).
  const handleTemplateConfigChange = (v: CampaignTemplateConfig | null) => {
    setTemplateConfig(v);
    form.setValue('message_template', v ? `[template:${v.template.name}]` : '', { shouldValidate: false });
  };

  // 73-005: Envio de teste (test_send via campaigns-process)
  const handleSendTest = async () => {
    const channelId = form.getValues('channel_id');
    const messageTemplate = form.getValues('message_template');

    // Fase 99: teste no modo cloud não depende de message_template (texto
    // livre) — resolve o template configurado com o contato de exemplo.
    if (selectedChannel?.type === 'whatsapp_cloud') {
      if (!templateConfig) { toast({ title: 'Selecione um template antes de enviar o teste', variant: 'destructive' }); return; }
      if (!sendTestPhone) { toast({ title: 'Informe o número de destino', variant: 'destructive' }); return; }
      setSendTestLoading(true);
      try {
        const spec = parseTemplateParams(templateConfig.template.category, templateConfig.template.components as unknown as TemplateComponent[]);
        const components = buildSendComponents(spec, resolveMappingToParamValues(spec, templateConfig.mapping, SAMPLE_CONTACT_DATA));
        const { data, error } = await supabase.functions.invoke('campaigns-process', {
          body: {
            action: 'test_send',
            channel_id: channelId,
            phone: sendTestPhone,
            template: { name: templateConfig.template.name, language: templateConfig.template.language, components },
          },
        });
        if (error) {
          toast({ title: 'Resultado do envio de teste', description: `Resposta do servidor: ${error.message || 'erro ao invocar função'}`, variant: 'destructive' });
          return;
        }
        toast({
          title: data?.sent ? 'Teste enviado com sucesso' : 'Teste processado',
          description: data?.sent ? `Mensagem enviada para ${sendTestPhone}` : `Servidor respondeu: ${JSON.stringify(data?.provider_response ?? data)}`,
        });
        setSendTestOpen(false);
        setSendTestPhone('');
      } catch (err) {
        toast({ title: 'Erro ao enviar teste', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
      } finally {
        setSendTestLoading(false);
      }
      return;
    }

    if (!channelId || !messageTemplate) {
      toast({ title: 'Preencha o canal e a mensagem antes de enviar o teste', variant: 'destructive' });
      return;
    }
    if (!sendTestPhone) {
      toast({ title: 'Informe o número de destino', variant: 'destructive' });
      return;
    }

    setSendTestLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('campaigns-process', {
        body: {
          action: 'test_send',
          channel_id: channelId,
          phone: sendTestPhone,
          message_template: messageTemplate,
          media_url: form.getValues('media_url') || undefined,
          media_type: form.getValues('media_type') || undefined,
        },
      });

      if (error) {
        // Erro esperado com canal fake [E2E] — reportar como resultado
        toast({
          title: 'Resultado do envio de teste',
          description: `Resposta do servidor: ${error.message || 'erro ao invocar função'}`,
          variant: 'destructive',
        });
        return;
      }

      toast({
        title: data?.sent ? 'Teste enviado com sucesso' : 'Teste processado',
        description: data?.sent
          ? `Mensagem enviada para ${sendTestPhone}`
          : `Servidor respondeu: ${JSON.stringify(data?.provider_response ?? data)}`,
      });
      setSendTestOpen(false);
      setSendTestPhone('');
    } catch (err) {
      toast({
        title: 'Erro ao enviar teste',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
    } finally {
      setSendTestLoading(false);
    }
  };

  const getMediaIcon = (type?: MediaType) => {
    switch (type) {
      case 'image': return <Image className="h-4 w-4" />;
      case 'video': return <Video className="h-4 w-4" />;
      case 'document': return <FileText className="h-4 w-4" />;
      case 'audio': return <Music className="h-4 w-4" />;
      default: return <FileText className="h-4 w-4" />;
    }
  };
  
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {campaign ? 'Editar Campanha' : 'Nova Campanha'}
          </DialogTitle>
          <DialogDescription>
            {campaign ? 'Edite as informações da campanha' : 'Crie uma nova campanha de marketing'}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(handleSubmit as never, (errors) => {
              // Mapear cada campo com erro pra sua aba
              const fieldToTab: Record<string, typeof activeTab> = {
                name: 'basic',
                description: 'basic',
                channel_id: 'basic',
                delay_min_seconds: 'basic',
                delay_max_seconds: 'basic',
                message_template: 'message',
                filter_type: 'contacts',
                filter_config: 'contacts',
                scheduled_at: 'schedule',
              };

              // Pega o primeiro campo com erro e muda pra aba correspondente
              const firstErrorField = Object.keys(errors)[0];
              const targetTab = fieldToTab[firstErrorField];
              if (targetTab && targetTab !== activeTab) {
                setActiveTab(targetTab);
              }

              // Toast com resumo dos campos faltando
              const messages = Object.entries(errors)
                .map(([field, err]) => {
                  const label = (err as { message?: string })?.message || field;
                  return `• ${label}`;
                })
                .slice(0, 5);

              toast({
                title: 'Preencha os campos obrigatórios',
                description: messages.join('\n') || 'Revise o formulário.',
                variant: 'destructive',
              });
            })}
            className="space-y-6"
          >
            <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)} className="w-full">
              <TabsList className="grid w-full grid-cols-4">
                <TabsTrigger value="basic">Básico</TabsTrigger>
                <TabsTrigger value="message">Mensagem</TabsTrigger>
                <TabsTrigger value="contacts">Contatos</TabsTrigger>
                <TabsTrigger value="schedule">Agendamento</TabsTrigger>
              </TabsList>

              {/* Aba Básico */}
              <TabsContent value="basic" className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <FormField
                    control={form.control as never}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Nome da Campanha *</FormLabel>
                        <FormControl>
                          <Input placeholder="Ex: Campanha Black Friday" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control as never}
                    name="channel_id"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Canal *</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Selecione um canal" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {channelsLoading ? (
                              <div className="px-2 py-1.5 text-sm text-muted-foreground">
                                Carregando...
                              </div>
                            ) : channels.filter(c => (c.type === 'whatsapp' || c.type === 'whatsapp_cloud') && c.is_active).length === 0 ? (
                              <div className="px-2 py-1.5 text-sm text-muted-foreground">
                                Nenhum canal WhatsApp ativo encontrado
                              </div>
                            ) : (
                              channels
                                .filter(c => (c.type === 'whatsapp' || c.type === 'whatsapp_cloud') && c.is_active)
                                .map((channel) => (
                                  <SelectItem key={channel.id} value={channel.id}>
                                    {(channel as { name?: string }).name || channel.type} ({channel.type === 'whatsapp_cloud' ? 'Oficial' : channel.provider})
                                  </SelectItem>
                                ))
                            )}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control as never}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Descrição</FormLabel>
                      <FormControl>
                        <Textarea 
                          placeholder="Descreva o objetivo da campanha..."
                          className="min-h-[80px]"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control as never}
                    name="delay_min_seconds"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Delay Mínimo (segundos) *</FormLabel>
                        <FormControl>
                          <Input 
                            type="number" 
                            min="1" 
                            max="3600"
                            {...field}
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 1)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control as never}
                    name="delay_max_seconds"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Delay Máximo (segundos) *</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min="1"
                            max="3600"
                            {...field}
                            onChange={(e) => field.onChange(parseInt(e.target.value) || 1)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {/* Fase 27-07: marcar como template (uso em automation start_campaign) */}
                <FormField
                  control={form.control as never}
                  name="is_template"
                  render={({ field }) => (
                    <FormItem className="flex items-start gap-3 rounded-md border p-3">
                      <FormControl>
                        <Checkbox
                          checked={!!field.value}
                          onCheckedChange={(v) => field.onChange(!!v)}
                          className="mt-0.5"
                        />
                      </FormControl>
                      <div className="space-y-1 leading-none">
                        <FormLabel className="cursor-pointer">
                          Salvar como template
                        </FormLabel>
                        <p className="text-xs text-muted-foreground">
                          Templates são reutilizáveis no nó <code>start_campaign</code> de
                          automações. Não disparam automaticamente.
                        </p>
                      </div>
                    </FormItem>
                  )}
                />
              </TabsContent>

              {/* Aba Mensagem */}
              <TabsContent value="message" className="space-y-4">
                {selectedChannel?.type === 'whatsapp_cloud' ? (
                  <>
                    <CampaignTemplateConfigurator
                      channelId={selectedChannel.id}
                      value={templateConfig}
                      onChange={handleTemplateConfigChange}
                    />
                    {templateConfigError && (
                      <p className="text-sm text-destructive mt-2">{templateConfigError}</p>
                    )}
                  </>
                ) : (
                  <FormField
                    control={form.control as never}
                    name="message_template"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Template da Mensagem *</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Digite sua mensagem aqui. Use {{nome}}, {{empresa}}, etc. para personalizar..."
                            className="min-h-[120px]"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                {/* Botão Enviar Teste (73-005) — visível nos dois modos de canal */}
                <div className="flex justify-end">
                  <Popover open={sendTestOpen} onOpenChange={setSendTestOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-2"
                        disabled={
                          !form.getValues('channel_id') ||
                          (selectedChannel?.type === 'whatsapp_cloud' ? !templateConfig : !form.getValues('message_template'))
                        }
                      >
                        <Send className="h-4 w-4" />
                        Enviar teste
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-72 space-y-3" align="end">
                      <div className="space-y-1">
                        <p className="text-sm font-medium">Número de destino</p>
                        <p className="text-xs text-muted-foreground">
                          Enviaremos 1 mensagem com placeholders resolvidos. Não cria campanha nem polui métricas.
                        </p>
                      </div>
                      <Input
                        placeholder="5551999999999 (com DDI)"
                        value={sendTestPhone}
                        onChange={(e) => setSendTestPhone(e.target.value)}
                        autoFocus
                      />
                      <Button
                        type="button"
                        className="w-full"
                        size="sm"
                        disabled={!sendTestPhone || sendTestLoading}
                        onClick={handleSendTest}
                      >
                        {sendTestLoading ? 'Enviando...' : 'Confirmar envio'}
                      </Button>
                    </PopoverContent>
                  </Popover>
                </div>

                {selectedChannel?.type !== 'whatsapp_cloud' && (
                  <>
                    {/* Placeholders disponíveis */}
                    <Card>
                      <CardHeader>
                        <CardTitle className="text-sm">Placeholders Disponíveis</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="flex flex-wrap gap-2">
                          {AVAILABLE_PLACEHOLDERS.map((placeholder) => (
                            <Badge
                              key={placeholder.key}
                              variant="outline"
                              className="cursor-pointer hover:bg-muted"
                              onClick={() => {
                                const currentValue = form.getValues('message_template');
                                form.setValue('message_template', currentValue + `{{${placeholder.key}}}`);
                              }}
                            >
                              {`{{${placeholder.key}}}`}
                            </Badge>
                          ))}
                        </div>
                      </CardContent>
                    </Card>

                    {/* Preview da mensagem */}
                    {previewMessage && (
                      <Card>
                        <CardHeader>
                          <CardTitle className="text-sm flex items-center gap-2">
                            <Eye className="h-4 w-4" />
                            Preview da Mensagem
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <div className="bg-muted p-3 rounded-lg">
                            <p className="whitespace-pre-wrap">{previewMessage}</p>
                          </div>
                        </CardContent>
                      </Card>
                    )}

                    {/* Upload de mídia */}
                    <div className="space-y-4">
                      <Label>Mídia (Opcional)</Label>

                      <div className="grid grid-cols-2 gap-4">
                        <FormField
                          control={form.control as never}
                          name="media_type"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Tipo de Mídia</FormLabel>
                              <Select
                                onValueChange={(value) => {
                                  field.onChange(value);
                                  setSelectedMediaType(value as MediaType);
                                }}
                                value={field.value}
                              >
                                <FormControl>
                                  <SelectTrigger>
                                    <SelectValue placeholder="Selecione o tipo" />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  <SelectItem value="image">Imagem</SelectItem>
                                  <SelectItem value="video">Vídeo</SelectItem>
                                  <SelectItem value="document">Documento</SelectItem>
                                  <SelectItem value="audio">Áudio</SelectItem>
                                </SelectContent>
                              </Select>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control as never}
                          name="media_file"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Arquivo</FormLabel>
                              <FormControl>
                                <Input
                                  type="file"
                                  accept="image/*,video/*,.pdf,.doc,.docx,.mp3,.wav"
                                  onChange={(e) => {
                                    field.onChange(e.target.files);
                                    if (e.target.files && e.target.files.length > 0) {
                                      setSelectedMediaFile(e.target.files[0]);
                                    }
                                  }}
                                />
                              </FormControl>
                              <FormMessage />
                              {selectedMediaFile && (
                                <p className="text-xs text-muted-foreground mt-1">
                                  ✅ Arquivo selecionado: {selectedMediaFile.name}
                                </p>
                              )}
                            </FormItem>
                          )}
                        />
                      </div>

                      {mediaPreview && (
                        <div className="mt-4">
                          <Label>Preview</Label>
                          <div className="mt-2 border rounded-lg p-4">
                            {form.watch('media_type') === 'image' ? (
                              <img
                                src={mediaPreview}
                                alt="Preview"
                                className="max-w-full max-h-48 object-contain"
                              />
                            ) : (
                              <div className="flex items-center gap-2 text-muted-foreground">
                                {getMediaIcon(form.watch('media_type'))}
                                <span>Arquivo selecionado</span>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </TabsContent>

              {/* Aba Contatos */}
              <TabsContent value="contacts" className="space-y-4">
                <FormField
                  control={form.control as never}
                  name="filter_type"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Tipo de Filtro</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione o tipo de filtro" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="deals">Por Deals</SelectItem>
                          <SelectItem value="contacts" disabled>Por Contatos (Em breve)</SelectItem>
                          <SelectItem value="tags">Por Tags</SelectItem>
                          <SelectItem value="custom_field">Por Campo Customizado</SelectItem>
                          <SelectItem value="custom">Números Customizados</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Filtro por Tags (73-005) */}
                {watchFilterType === 'tags' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <Label>Selecionar Tags</Label>
                      <div className="flex items-center gap-2 text-sm">
                        <span className="text-muted-foreground">Qualquer</span>
                        <Switch
                          checked={tagMatch === 'all'}
                          onCheckedChange={(checked) => setTagMatch(checked ? 'all' : 'any')}
                        />
                        <span className="text-muted-foreground">Todas</span>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {tagMatch === 'any'
                        ? 'Contatos com pelo menos uma das tags selecionadas.'
                        : 'Contatos que tenham TODAS as tags selecionadas.'}
                    </p>
                    {tagsLoading ? (
                      <div className="text-sm text-muted-foreground">Carregando tags...</div>
                    ) : availableTags.length === 0 ? (
                      <div className="text-sm text-muted-foreground">Nenhuma tag cadastrada nesta organização.</div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {availableTags.map((tag) => {
                          const selected = selectedTagIds.includes(tag.id);
                          return (
                            <button
                              key={tag.id}
                              type="button"
                              onClick={() =>
                                setSelectedTagIds((prev) =>
                                  selected ? prev.filter((id) => id !== tag.id) : [...prev, tag.id]
                                )
                              }
                              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm border transition-colors ${
                                selected
                                  ? 'bg-primary text-primary-foreground border-primary'
                                  : 'bg-background border-border hover:border-primary/60 text-foreground'
                              }`}
                            >
                              <Tag className="h-3 w-3" />
                              {tag.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {selectedTagIds.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        {selectedTagIds.length} {selectedTagIds.length === 1 ? 'tag selecionada' : 'tags selecionadas'} — público calculado no envio.
                      </p>
                    )}
                  </div>
                )}

                {/* Filtro por campo customizado (73-005) */}
                {(watchFilterType as string) === 'custom_field' && (
                  <div className="space-y-4">
                    <Label>Filtro por Campo Customizado</Label>
                    <p className="text-xs text-muted-foreground">
                      Filtra contatos pelo valor de um campo em <code>attributes_json</code> (atributos customizados do contato).
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Campo</Label>
                        <Input
                          placeholder="ex: company"
                          value={cfField}
                          onChange={(e) => setCfField(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Operador</Label>
                        <Select value={cfOp} onValueChange={(v) => setCfOp(v as 'eq' | 'contains')}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="eq">Igual a</SelectItem>
                            <SelectItem value="contains">Contém</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Valor</Label>
                        <Input
                          placeholder="ex: Acme Corp"
                          value={cfValue}
                          onChange={(e) => setCfValue(e.target.value)}
                        />
                      </div>
                    </div>
                    {cfField && cfValue && (
                      <p className="text-xs text-muted-foreground">
                        Público: contatos onde <code>{cfField}</code> {cfOp === 'eq' ? '=' : 'contém'} "{cfValue}".
                        Contagem calculada no envio.
                      </p>
                    )}
                  </div>
                )}

                {watchFilterType === 'custom' && (
                  <div className="space-y-4">
                    {/* Toggle Colar números / Importar CSV (73-006) */}
                    <div className="flex gap-1 p-1 bg-muted rounded-md w-fit">
                      <button
                        type="button"
                        onClick={() => setCustomAudienceMode('paste')}
                        className={`px-3 py-1 text-xs rounded transition-colors ${
                          customAudienceMode === 'paste'
                            ? 'bg-background shadow text-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Colar números
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomAudienceMode('csv')}
                        className={`px-3 py-1 text-xs rounded transition-colors ${
                          customAudienceMode === 'csv'
                            ? 'bg-background shadow text-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Importar CSV
                      </button>
                    </div>

                    {customAudienceMode === 'paste' && (
                    <div>
                      <Label>Números de Telefone (um por linha)</Label>
                      <p className="text-sm text-muted-foreground mb-2">
                        Cole os números no formato: 55519999999999 (DDD + número com 8 ou 9 dígitos)
                      </p>
                      <Textarea
                        placeholder="55519999999999&#10;5511988887777&#10;55219888877777"
                        className="min-h-[200px] font-mono text-sm"
                        value={customPhones}
                        onChange={(e) => setCustomPhones(e.target.value)}
                      />
                    </div>
                    )}

                    {customAudienceMode === 'csv' && (
                    <CampaignAudienceCsvImport
                      onPhonesParsed={(phones) => {
                        // Preencher o mesmo estado custom_phones que a textarea usa
                        setCustomPhones(phones.join('\n'));
                        // Voltar para modo paste para o usuário ver os números carregados
                        setCustomAudienceMode('paste');
                      }}
                      onCancel={() => setCustomAudienceMode('paste')}
                    />
                    )}

                    {/* Contador e status de validação */}
                    <div className="flex items-center justify-between p-3 bg-muted rounded-lg">
                      <div className="flex items-center gap-4">
                        <div className="flex items-center gap-2">
                          <div className="w-3 h-3 bg-green-500 rounded-full" />
                          <span className="text-sm font-medium text-green-700">
                            {validPhones.length} válidos
                          </span>
                        </div>
                        {invalidPhones.length > 0 && (
                          <div className="flex items-center gap-2">
                            <div className="w-3 h-3 bg-red-500 rounded-full" />
                            <span className="text-sm font-medium text-red-700">
                              {invalidPhones.length} inválidos
                            </span>
                          </div>
                        )}
                      </div>
                      {validPhones.length > 0 && (
                        <span className="text-sm text-muted-foreground">
                          Limite: {validPhones.length}/1000
                        </span>
                      )}
                    </div>

                    {/* Preview dos números válidos */}
                    {validPhones.length > 0 && (
                      <Card>
                        <CardHeader>
                          <CardTitle className="text-sm text-green-600">
                            📱 Números Válidos ({validPhones.length})
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <div className="space-y-1 max-h-40 overflow-y-auto">
                            {validPhones.slice(0, 10).map((phone, index) => (
                              <div key={phone} className="flex items-center gap-3 p-2 bg-green-50 rounded text-sm font-mono">
                                <span className="text-green-600 font-medium">{index + 1}.</span>
                                <span>{phone}</span>
                              </div>
                            ))}
                            {validPhones.length > 10 && (
                              <div className="text-sm text-muted-foreground text-center pt-2">
                                ... e mais {validPhones.length - 10} números
                              </div>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    )}

                    {/* Números inválidos */}
                    {invalidPhones.length > 0 && (
                      <Card className="border-red-200">
                        <CardHeader>
                          <CardTitle className="text-sm text-red-600">
                            ⚠️ Números Inválidos ({invalidPhones.length})
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <div className="space-y-1 max-h-32 overflow-y-auto">
                            {invalidPhones.slice(0, 5).map((phone, index) => (
                              <div key={index} className="flex items-center gap-3 p-2 bg-red-50 rounded text-sm">
                                <X className="h-4 w-4 text-red-500" />
                                <span className="font-mono">{phone}</span>
                              </div>
                            ))}
                            {invalidPhones.length > 5 && (
                              <div className="text-sm text-muted-foreground text-center pt-2">
                                ... e mais {invalidPhones.length - 5} números inválidos
                              </div>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    )}
                  </div>
                )}

                {watchFilterType === 'deals' && (
                  <div className="space-y-4">
                    {/* Seleção de Pipeline */}
                    <div>
                      <Label>Selecionar Pipeline *</Label>
                      <Select 
                        value={selectedPipeline} 
                        onValueChange={setSelectedPipeline}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Selecione um pipeline" />
                        </SelectTrigger>
                        <SelectContent>
                          {pipelinesLoading ? (
                            <div className="px-2 py-1.5 text-sm text-muted-foreground">
                              Carregando...
                            </div>
                          ) : pipelines.length === 0 ? (
                            <div className="px-2 py-1.5 text-sm text-muted-foreground">
                              Nenhum pipeline encontrado
                            </div>
                          ) : (
                            pipelines.map((pipeline) => (
                              <SelectItem key={pipeline.id} value={pipeline.id}>
                                {pipeline.name}
                              </SelectItem>
                            ))
                          )}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Seleção de Estágios */}
                    {selectedPipeline && selectedStages.length > 0 && (
                      <Card>
                        <CardHeader>
                          <CardTitle className="text-sm">
                            Selecionar Estágios * ({selectedStages.filter(s => s.selected).length} selecionados)
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          {loadingStages ? (
                            <div className="text-sm text-muted-foreground text-center py-4">
                              Carregando estágios...
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {selectedStages.map((stage) => (
                                <div 
                                  key={stage.stage_id}
                                  className={`flex items-center justify-between p-3 border rounded-lg cursor-pointer transition-colors ${
                                    stage.selected ? 'bg-primary/10 border-primary' : 'hover:bg-muted'
                                  }`}
                                  onClick={() => {
                                    setSelectedStages(prev => 
                                      prev.map(s => 
                                        s.stage_id === stage.stage_id 
                                          ? { ...s, selected: !s.selected }
                                          : s
                                      )
                                    );
                                  }}
                                >
                                  <div className="flex items-center gap-3">
                                    <div className={`w-5 h-5 border-2 rounded flex items-center justify-center ${
                                      stage.selected ? 'bg-primary border-primary' : 'border-gray-300'
                                    }`}>
                                      {stage.selected && (
                                        <div className="w-2 h-2 bg-white rounded-sm" />
                                      )}
                                    </div>
                                    <div>
                                      <div className="font-medium">{stage.stage_name}</div>
                                      <div className="text-sm text-muted-foreground">
                                        {stage.contact_count} {stage.contact_count === 1 ? 'contato' : 'contatos'}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    )}

                    {/* Preview dos contatos selecionados */}
                    {selectedStages.filter(s => s.selected).length > 0 && (
                      <Card className="mt-4">
                        <CardHeader>
                          <CardTitle className="text-sm text-green-600">
                            📱 Total de Contatos Selecionados
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <div className="space-y-3">
                            {selectedStages
                              .filter(stage => stage.selected)
                              .map((stage) => (
                                <div key={stage.stage_id} className="flex items-center justify-between p-3 bg-green-50 rounded-lg">
                                  <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 bg-green-100 rounded-full flex items-center justify-center">
                                      <Users className="h-5 w-5 text-green-600" />
                                    </div>
                                    <div>
                                      <div className="font-medium text-sm">{stage.stage_name}</div>
                                      <div className="text-xs text-muted-foreground">
                                        {stage.contact_count} {stage.contact_count === 1 ? 'contato' : 'contatos'}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            
                            <div className="pt-2 border-t flex items-center justify-between">
                              <span className="font-semibold text-green-700">Total:</span>
                              <span className="text-lg font-semibold text-green-700">
                                {selectedStages
                                  .filter(s => s.selected)
                                  .reduce((sum, s) => sum + s.contact_count, 0)} contatos
                              </span>
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    )}
                  </div>
                )}
              </TabsContent>

              {/* Aba Agendamento */}
              <TabsContent value="schedule" className="space-y-4">
                <FormField
                  control={form.control as never}
                  name="scheduled_at"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Agendar Envio (Opcional)</FormLabel>
                      <FormControl>
                        <Input 
                          type="datetime-local"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="text-sm text-muted-foreground space-y-1">
                  <p>Sem agendamento, a campanha fica como rascunho e você inicia manualmente pelo botão Iniciar.</p>
                  <p>Com agendamento, o envio começa automaticamente no horário definido (horário local).</p>
                </div>

                {/* Janela de envio (quiet hours) */}
                <div className="border border-border/40 rounded-md p-4 space-y-4">
                  <FormField
                    control={form.control as never}
                    name="send_window_enabled"
                    render={({ field }) => (
                      <FormItem className="flex items-center justify-between">
                        <div>
                          <FormLabel className="text-sm">Janela de envio</FormLabel>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            Restringir envio a determinados horarios e dias da semana.
                          </p>
                        </div>
                        <FormControl>
                          <input
                            type="checkbox"
                            checked={field.value}
                            onChange={field.onChange}
                            className="h-4 w-4 rounded border-border accent-primary"
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />

                  {form.watch('send_window_enabled') && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-3">
                        <FormField
                          control={form.control as never}
                          name="send_window_hour_start"
                          render={({ field }) => (
                            <FormItem className="flex-1">
                              <FormLabel className="text-xs">Inicio</FormLabel>
                              <FormControl>
                                <Input type="time" {...field} className="font-mono" />
                              </FormControl>
                            </FormItem>
                          )}
                        />
                        <span className="text-muted-foreground mt-5">ate</span>
                        <FormField
                          control={form.control as never}
                          name="send_window_hour_end"
                          render={({ field }) => (
                            <FormItem className="flex-1">
                              <FormLabel className="text-xs">Fim</FormLabel>
                              <FormControl>
                                <Input type="time" {...field} className="font-mono" />
                              </FormControl>
                            </FormItem>
                          )}
                        />
                      </div>

                      <div>
                        <FormLabel className="text-xs">Dias da semana</FormLabel>
                        <div className="flex gap-1 mt-1 flex-wrap">
                          {[
                            { day: 0, label: 'D' },
                            { day: 1, label: 'S' },
                            { day: 2, label: 'T' },
                            { day: 3, label: 'Q' },
                            { day: 4, label: 'Q' },
                            { day: 5, label: 'S' },
                            { day: 6, label: 'S' },
                          ].map(({ day, label }) => {
                            const days = form.watch('send_window_days') ?? [];
                            const active = days.includes(day);
                            return (
                              <button
                                key={day}
                                type="button"
                                onClick={() => {
                                  const current = form.getValues('send_window_days') ?? [];
                                  const next = active
                                    ? current.filter(d => d !== day)
                                    : [...current, day];
                                  form.setValue('send_window_days', next);
                                }}
                                className={`w-8 h-8 rounded text-xs font-mono transition-colors ${
                                  active
                                    ? 'bg-primary text-primary-foreground'
                                    : 'bg-muted text-muted-foreground hover:bg-muted/80'
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-1">
                          D=Dom, S=Seg, T=Ter, Q=Qua, Q=Qui, S=Sex, S=Sab
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </TabsContent>
            </Tabs>

            <DialogFooter>
              <Button 
                type="button" 
                variant="outline" 
                onClick={() => onOpenChange(false)}
                disabled={loading}
              >
                Cancelar
              </Button>
              <Button 
                type="submit" 
                disabled={loading}
                onClick={() => {
                }}
              >
                {loading ? 'Salvando...' : (campaign ? 'Atualizar' : 'Criar')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
