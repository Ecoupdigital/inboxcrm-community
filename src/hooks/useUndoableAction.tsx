import { useRef, useCallback } from 'react';
import { useToast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';

interface UndoableOptions {
  /** Mensagem do toast (ex: 'Contato excluído'). */
  message: string;
  /** Texto do botão (default 'Desfazer'). */
  undoLabel?: string;
  /** Janela em ms antes de efetivar (default 10000). */
  windowMs?: number;
  /** Executado de fato após a janela (ex: delete no banco). */
  commit: () => Promise<void> | void;
  /** Opcional: revert otimista visual (ex: re-mostrar item) ao desfazer. */
  onUndo?: () => void;
  /** Opcional: chamado se o commit falhar. */
  onCommitError?: (err: unknown) => void;
}

/**
 * Executa uma ação destrutiva de forma reversível:
 * 1. dispara o efeito otimista imediato (responsabilidade do caller — ex: esconder o item)
 * 2. mostra toast com botão Desfazer por windowMs (default 10s)
 * 3. se o usuário NÃO desfizer, chama commit() (ex: delete real no banco)
 * 4. se desfizer, cancela o commit e chama onUndo()
 *
 * LIMITAÇÕES CONHECIDAS (dívida de fundação, ondas futuras — RV-002/RV-003):
 * - Unmount durante a janela NÃO cancela o timer de propósito: o commit ainda
 *   roda (delete intencional do usuário não some por navegação). Trade-off aceito;
 *   se uma onda precisar de cancelamento no unmount, tratar caso a caso.
 * - `use-toast` tem TOAST_LIMIT=1: undo de MÚLTIPLOS itens em sequência rápida
 *   mostra só o último toast (os timers anteriores seguem válidos, mas sem botão
 *   Desfazer visível). Bulk-undo robusto exigirá fila de toasts (onda que precisar).
 */
export function useUndoableAction() {
  const { toast } = useToast();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const run = useCallback(
    (opts: UndoableOptions) => {
      const windowMs = opts.windowMs ?? 10000;
      let undone = false;

      const undo = () => {
        undone = true;
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = null;
        opts.onUndo?.();
      };

      timerRef.current = setTimeout(async () => {
        if (undone) return;
        try {
          await opts.commit();
        } catch (err) {
          opts.onCommitError?.(err);
        } finally {
          timerRef.current = null;
        }
      }, windowMs);

      toast({
        title: opts.message,
        duration: windowMs,
        action: (
          <ToastAction altText={opts.undoLabel ?? 'Desfazer'} onClick={undo}>
            {opts.undoLabel ?? 'Desfazer'}
          </ToastAction>
        ),
      });
    },
    [toast]
  );

  return { run };
}
