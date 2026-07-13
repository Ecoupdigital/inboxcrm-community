import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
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
import { Loader2, Plus, Trash2, ShieldOff, Phone } from 'lucide-react';
import { useSuppression } from '@/hooks/useSuppression';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

interface SuppressionManagerProps {
  open: boolean;
  onClose: () => void;
}

const reasonLabel: Record<string, string> = {
  manual: 'Manual',
  opt_out_keyword: 'Opt-out (palavra-chave)',
  admin: 'Admin',
};

const sourceChip = (source: string | null) => {
  if (!source) return null;
  if (source.startsWith('inbound:')) {
    const word = source.replace('inbound:', '');
    return (
      <Badge className="text-[10px] font-mono bg-amber-500/15 text-amber-700 border-amber-300/40">
        inbound: {word}
      </Badge>
    );
  }
  return (
    <Badge className="text-[10px] font-mono" variant="outline">
      {source}
    </Badge>
  );
};

export function SuppressionManager({ open, onClose }: SuppressionManagerProps) {
  const { entries, loading, addSuppression, removeSuppression } = useSuppression();
  const [phone, setPhone] = useState('');
  const [adding, setAdding] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);

  const handleAdd = async () => {
    if (!phone.trim()) return;
    setAdding(true);
    try {
      await addSuppression(phone.trim());
      setPhone('');
    } finally {
      setAdding(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleAdd();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
        <DialogContent className="sm:max-w-2xl max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 tracking-tight">
              <ShieldOff className="w-5 h-5 text-muted-foreground" />
              Lista de supressao
            </DialogTitle>
          </DialogHeader>

          {/* Adicionar numero */}
          <div className="flex gap-2 mt-2">
            <div className="relative flex-1">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="55 11 9XXXX-XXXX (somente digitos)"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                onKeyDown={handleKeyDown}
                className="pl-9 font-mono"
                autoFocus
              />
            </div>
            <Button onClick={handleAdd} disabled={adding || !phone.trim()}>
              {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Adicionar
            </Button>
          </div>

          {/* Lista */}
          <div className="flex-1 overflow-y-auto min-h-0 mt-3 space-y-1">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              </div>
            ) : entries.length === 0 ? (
              <div className="text-center py-12 space-y-2">
                <ShieldOff className="w-12 h-12 mx-auto text-muted-foreground/30" />
                <div className="text-sm font-mono text-muted-foreground">// Lista de supressao vazia</div>
                <p className="text-xs text-muted-foreground">
                  Numeros nesta lista nao recebem mensagens de campanha.
                </p>
              </div>
            ) : (
              entries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between px-3 py-2 rounded-md border border-border/40 bg-card/40 hover:bg-card/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Phone className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                    <span className="font-mono text-sm tabular-nums">{entry.phone}</span>
                    <span className="text-[11px] text-muted-foreground">
                      {reasonLabel[entry.reason ?? ''] ?? entry.reason}
                    </span>
                    {sourceChip(entry.source)}
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0 ml-2">
                    <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                      {format(new Date(entry.created_at), 'dd/MM/yy HH:mm', { locale: ptBR })}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => setRemoveTarget(entry.id)}
                      aria-label="remover da supressao"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-muted-foreground hover:text-destructive transition-colors" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>

          {entries.length > 0 && (
            <div className="text-[11px] text-muted-foreground font-mono pt-2 border-t border-border/40">
              {entries.length} numero(s) na lista
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirmacao de remocao */}
      <AlertDialog open={!!removeTarget} onOpenChange={() => setRemoveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="tracking-tight">Remover da lista de supressao?</AlertDialogTitle>
            <AlertDialogDescription>
              Este numero voltara a receber mensagens de campanhas. A remocao e imediata.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (removeTarget) removeSuppression(removeTarget);
                setRemoveTarget(null);
              }}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
