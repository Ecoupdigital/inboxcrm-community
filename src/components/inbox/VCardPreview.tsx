import { useMemo } from "react";
import { User, Phone, Mail, Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState } from "react";

interface VCardPreviewProps {
  body: string;
  isOwnBubble: boolean;
}

interface ParsedVCard {
  fullName: string;
  phones: string[];
  emails: string[];
}

function parseVCard(text: string): ParsedVCard | null {
  if (!text.includes('BEGIN:VCARD')) return null;

  const lines = text.split(/\r?\n/);
  let fullName = '';
  const phones: string[] = [];
  const emails: string[] = [];

  for (const line of lines) {
    // FN:Nome Completo
    if (line.startsWith('FN:')) {
      fullName = line.substring(3).trim();
    }
    // TEL;type=CELL:+5511999887766 ou TEL:+5511999887766
    if (line.toUpperCase().startsWith('TEL')) {
      const colonIndex = line.indexOf(':');
      if (colonIndex !== -1) {
        const phone = line.substring(colonIndex + 1).trim();
        if (phone) phones.push(phone);
      }
    }
    // EMAIL;type=INTERNET:email@example.com ou EMAIL:email@example.com
    if (line.toUpperCase().startsWith('EMAIL')) {
      const colonIndex = line.indexOf(':');
      if (colonIndex !== -1) {
        const email = line.substring(colonIndex + 1).trim();
        if (email) emails.push(email);
      }
    }
  }

  if (!fullName && phones.length === 0) return null;

  return { fullName: fullName || 'Contato', phones, emails };
}

export function VCardPreview({ body, isOwnBubble }: VCardPreviewProps) {
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);

  const parsed = useMemo(() => parseVCard(body), [body]);

  if (!parsed) return null;

  const handleCopyPhone = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedPhone(phone);
      setTimeout(() => setCopiedPhone(null), 2000);
    } catch {
      // fallback — nao fazer nada
    }
  };

  const bgColor = isOwnBubble ? 'bg-background/15' : 'bg-background/60';
  const borderColor = isOwnBubble ? 'border-primary-foreground/30' : 'border-border/60';

  return (
    <div className={`rounded-lg ${bgColor} border ${borderColor} p-3 space-y-2 min-w-[200px]`}>
      {/* Header com avatar placeholder + nome */}
      <div className="flex items-center gap-3">
        <div className={`w-10 h-10 rounded-full flex items-center justify-center ${isOwnBubble ? 'bg-primary-foreground/20' : 'bg-primary/10'}`}>
          <User className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold truncate">{parsed.fullName}</p>
          <p className="text-[10px] font-mono opacity-60">contato compartilhado</p>
        </div>
      </div>

      {/* Telefones */}
      {parsed.phones.map((phone, i) => (
        <div key={`phone-${i}`} className="flex items-center gap-2">
          <Phone className="w-3.5 h-3.5 opacity-70 flex-shrink-0" />
          <span className="text-xs font-mono flex-1 truncate">{phone}</span>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 w-6 p-0 opacity-70 hover:opacity-100"
            onClick={(e) => {
              e.stopPropagation();
              handleCopyPhone(phone);
            }}
            aria-label={`Copiar telefone ${phone}`}
          >
            {copiedPhone === phone ? (
              <Check className="w-3 h-3 text-green-400" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
          </Button>
        </div>
      ))}

      {/* Emails */}
      {parsed.emails.map((email, i) => (
        <div key={`email-${i}`} className="flex items-center gap-2">
          <Mail className="w-3.5 h-3.5 opacity-70 flex-shrink-0" />
          <span className="text-xs font-mono flex-1 truncate">{email}</span>
        </div>
      ))}
    </div>
  );
}
