import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { interpolateTemplate, type TemplateContext } from '@/lib/template-interpolation';
import { Button } from '@/components/ui/button';
import {
  Popover, PopoverContent, PopoverTrigger,
} from '@/components/ui/popover';
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from '@/components/ui/command';
import { FileText, Paperclip } from 'lucide-react';

interface MessageTemplate {
  id: string;
  name: string;
  content: string;
  media_url: string | null;
  media_type: string | null;
  media_mime: string | null;
  media_filename: string | null;
  media_size: number | null;
}

// ECO-124: descritor de mídia de template para envio (já está no bucket media-files).
export interface TemplateMediaPick {
  media_url: string;
  media_type: 'image' | 'video' | 'audio' | 'document';
  media_mime: string;
  media_filename: string | null;
  media_size: number | null;
  /** legenda já interpolada (content com {{var}} resolvidos) */
  caption: string;
}

interface TemplatePickerProps {
  /** Insere o texto interpolado no composer (NÃO envia). */
  onInsert: (text: string) => void;
  /** ECO-124: dispara o envio de um template COM mídia pelo canal da conversa. */
  onPickMedia?: (pick: TemplateMediaPick) => void;
  /** Dados da conversa para interpolar {{contact.name}} etc. */
  context: TemplateContext;
  disabled?: boolean;
}

/**
 * Fase 75-04: picker de message templates no composer do inbox. Interpola com os
 * dados da conversa (dot-path) e insere no input — REGRA DE OURO: nunca envia.
 */
export function TemplatePicker({ onInsert, onPickMedia, context, disabled }: TemplatePickerProps) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const [open, setOpen] = useState(false);

  const { data: templates = [] } = useQuery({
    queryKey: ['message-templates', orgId],
    enabled: !!orgId && open,
    queryFn: async (): Promise<MessageTemplate[]> => {
      const { data, error } = await supabase
        .from('message_templates_crmecoup')
        .select('id, name, content, media_url, media_type, media_mime, media_filename, media_size')
        .eq('org_id', orgId ?? '')
        .eq('is_active', true)
        .order('name');
      if (error) throw error;
      return (data as MessageTemplate[]) || [];
    },
  });

  const handleSelect = (t: MessageTemplate) => {
    const caption = interpolateTemplate(t.content, context);
    // Template COM mídia: dispara envio pelo canal (valida no consumidor). Sem handler
    // de mídia disponível, cai pro insert de texto (degrada com graça).
    if (t.media_url && t.media_type && t.media_mime && onPickMedia) {
      onPickMedia({
        media_url: t.media_url,
        media_type: t.media_type as TemplateMediaPick['media_type'],
        media_mime: t.media_mime,
        media_filename: t.media_filename,
        media_size: t.media_size,
        caption,
      });
    } else {
      onInsert(caption);
    }
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0"
          disabled={disabled}
          title="Inserir template de mensagem"
          aria-label="Inserir template"
        >
          <FileText className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <Command>
          <CommandInput placeholder="Buscar template..." />
          <CommandList>
            <CommandEmpty>Nenhum template ativo.</CommandEmpty>
            <CommandGroup>
              {templates.map((t) => {
                const preview = interpolateTemplate(t.content, context);
                return (
                  <CommandItem
                    key={t.id}
                    value={t.name}
                    onSelect={() => handleSelect(t)}
                  >
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="text-sm font-medium truncate flex items-center gap-1.5">
                        {t.media_url && <Paperclip className="h-3 w-3 shrink-0 text-muted-foreground" />}
                        {t.name}
                      </span>
                      <span className="text-xs text-muted-foreground line-clamp-2">{preview || (t.media_url ? `[${t.media_type}]` : '')}</span>
                    </div>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
