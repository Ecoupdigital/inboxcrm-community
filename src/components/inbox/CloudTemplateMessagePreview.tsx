import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, ExternalLink } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

// Converte o *negrito* do WhatsApp em <strong> (só o marcador simples de asterisco).
function renderWhatsAppBold(text: string): React.ReactNode {
  return text.split(/(\*[^*\n]+\*)/g).map((part, i) =>
    part.length > 2 && part.startsWith('*') && part.endsWith('*')
      ? <strong key={i}>{part.slice(1, -1)}</strong>
      : part,
  );
}

/**
 * Renderiza no inbox o CONTEÚDO de uma mensagem enviada como template WhatsApp Cloud,
 * no lugar do marcador interno `[template:nome]` que fica gravado em messages.body.
 *
 * O texto real do template não viaja na mensagem (a Meta renderiza o template aprovado
 * pelo name+language no envio) e os components do metadata são consumidos no envio, então
 * buscamos o template pelo nome na tabela local pra reconstruir header/body/footer/botões.
 */

interface TplButton {
  type?: string;
  text?: string;
  url?: string;
}
interface TplComponent {
  type?: string;
  format?: string;
  text?: string;
  buttons?: TplButton[];
}

export function CloudTemplateMessagePreview({
  templateName,
}: {
  templateName: string;
}) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  const { data: tpl, isLoading } = useQuery({
    queryKey: ['wacl-template-preview', orgId, templateName],
    enabled: !!orgId && !!templateName,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data } = await supabase
        .from('whatsapp_cloud_templates_crmecoup')
        .select('name, components')
        .eq('org_id', orgId as string)
        .eq('name', templateName)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      return data as { name: string; components: TplComponent[] } | null;
    },
  });

  const components = tpl?.components ?? null;

  // Fallback: template não encontrado (sumiu / outra org) ou ainda carregando.
  if (!components) {
    return (
      <p className="text-sm italic opacity-70 flex items-center gap-1.5">
        <FileText className="w-3.5 h-3.5 flex-shrink-0" />
        {isLoading ? 'Carregando modelo…' : `Modelo: ${templateName}`}
      </p>
    );
  }

  const header = components.find(
    (c) => (c.type || '').toUpperCase() === 'HEADER' && (c.format || 'TEXT').toUpperCase() === 'TEXT',
  )?.text;
  const body = components.find((c) => (c.type || '').toUpperCase() === 'BODY')?.text;
  const footer = components.find((c) => (c.type || '').toUpperCase() === 'FOOTER')?.text;
  const buttons = components.find((c) => (c.type || '').toUpperCase() === 'BUTTONS')?.buttons ?? [];

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide opacity-60">
        <FileText className="w-3 h-3" />
        Modelo oficial
      </div>
      {header && <p className="text-sm font-semibold">{header}</p>}
      {body && <p className="text-sm whitespace-pre-wrap">{renderWhatsAppBold(body)}</p>}
      {footer && <p className="text-xs opacity-60">{footer}</p>}
      {buttons.length > 0 && (
        <div className="flex flex-col gap-1 pt-1">
          {buttons.map((b, i) => {
            const isUrl = (b.type || '').toUpperCase() === 'URL' && !!b.url;
            return (
              <div
                key={`${b.text}-${i}`}
                className="text-xs text-center rounded border border-current/20 py-1 px-2 opacity-80"
              >
                {isUrl ? (
                  <a
                    href={b.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {b.text}
                  </a>
                ) : (
                  <span>{b.text}</span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
