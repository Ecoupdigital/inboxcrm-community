import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface ShortcutEntry {
  keys: string;       // e.g. "Ctrl+F"
  description: string;
}

interface ShortcutCategory {
  name: string;
  shortcuts: ShortcutEntry[];
}

const SHORTCUT_CATEGORIES: ShortcutCategory[] = [
  {
    name: 'Navegacao',
    shortcuts: [
      { keys: 'Alt+Up', description: 'conversa anterior' },
      { keys: 'Alt+Down', description: 'proxima conversa' },
    ],
  },
  {
    name: 'Chat',
    shortcuts: [
      { keys: 'Ctrl+F', description: 'buscar na conversa' },
      { keys: 'Enter', description: 'enviar mensagem' },
      { keys: 'Shift+Enter', description: 'nova linha' },
      { keys: '/', description: 'respostas rapidas (no input)' },
    ],
  },
  {
    name: 'Geral',
    shortcuts: [
      { keys: 'Ctrl+/', description: 'abrir atalhos de teclado' },
      { keys: 'Escape', description: 'fechar modal/busca/picker' },
    ],
  },
];

interface KeyboardShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function KeyboardShortcutsDialog({ open, onOpenChange }: KeyboardShortcutsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="tracking-tight">atalhos de teclado</DialogTitle>
        </DialogHeader>
        <div className="space-y-6 py-2">
          {SHORTCUT_CATEGORIES.map((cat) => (
            <div key={cat.name}>
              <h3 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground mb-2 font-mono">
                {cat.name}
              </h3>
              <div className="space-y-1">
                {cat.shortcuts.map((s) => (
                  <div key={s.keys} className="flex items-center justify-between py-1.5">
                    <span className="text-sm">{s.description}</span>
                    <kbd className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-mono bg-muted border border-border rounded-md tabular-nums">
                      {s.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
