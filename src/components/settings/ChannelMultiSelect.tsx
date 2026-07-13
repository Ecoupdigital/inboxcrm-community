import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';

interface Props {
  options: string[];
  value: string[];
  onChange: (v: string[]) => void;
  emptyLabel: string;
}

/** Mapa de valores de canal para labels legíveis pelo usuário. */
const CHANNEL_LABELS: Record<string, string> = {
  whatsapp: 'WhatsApp (UazAPI)',
  whatsapp_cloud: 'WhatsApp Oficial (Meta)',
  ig: 'Instagram',
  webchat: 'Web Chat',
  email: 'Email',
};

function getChannelLabel(value: string): string {
  return CHANNEL_LABELS[value] ?? value.replace(/_/g, ' ');
}

export function ChannelMultiSelect({ options, value, onChange, emptyLabel }: Props) {
  const toggle = (opt: string) => {
    onChange(value.includes(opt) ? value.filter((v) => v !== opt) : [...value, opt]);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="min-w-[120px] h-8 justify-start">
          {value.length === 0 ? (
            <Badge variant="secondary" className="text-xs">
              {emptyLabel}
            </Badge>
          ) : (
            <div className="flex flex-wrap gap-1">
              {value.map((c) => (
                <Badge key={c} variant="outline" className="text-xs">
                  {getChannelLabel(c)}
                </Badge>
              ))}
            </div>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-2">
        {options.length === 0 ? (
          <div className="text-xs text-muted-foreground py-1 px-2">
            Nenhum canal configurado
          </div>
        ) : (
          options.map((opt) => (
            <label
              key={opt}
              className="flex items-center gap-2 py-1.5 px-2 rounded cursor-pointer hover:bg-accent/50 transition-colors"
            >
              <Checkbox
                checked={value.includes(opt)}
                onCheckedChange={() => toggle(opt)}
              />
              <span className="text-sm">{getChannelLabel(opt)}</span>
            </label>
          ))
        )}
      </PopoverContent>
    </Popover>
  );
}
