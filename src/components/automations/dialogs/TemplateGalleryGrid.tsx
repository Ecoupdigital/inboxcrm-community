import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { AUTOMATION_TEMPLATES, type AutomationTemplate } from '@/lib/automation/templates';

interface TemplateGalleryGridProps {
  onInstall: (template: AutomationTemplate) => Promise<void> | void;
  /** Desabilita os botões enquanto uma instalação está em andamento. */
  busy?: boolean;
}

/** Fase 107-04b: grid da galeria de seeds hardcoded (extraído do antigo dialog standalone
 *  da 74-05), agora presentational para viver dentro do wizard de criação (modo Modelo). */
export function TemplateGalleryGrid({ onInstall, busy }: TemplateGalleryGridProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {AUTOMATION_TEMPLATES.map((t) => (
        <div key={t.id} className="rounded-lg border p-4 flex flex-col gap-2">
          <div className="flex items-start justify-between gap-2">
            <div className="text-2xl">{t.icon}</div>
            <Badge variant="outline" className="text-xs">{t.category}</Badge>
          </div>
          <h3 className="font-semibold text-sm">{t.name}</h3>
          <p className="text-xs text-muted-foreground flex-1">{t.description}</p>
          <Button size="sm" className="mt-1" disabled={busy} onClick={() => onInstall(t)}>
            Instalar
          </Button>
        </div>
      ))}
    </div>
  );
}
