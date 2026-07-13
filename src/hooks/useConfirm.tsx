import { useCallback, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface ConfirmOptions {
  title?: string;
  description?: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
}

/**
 * Substituto promise-based do window.confirm() nativo, usando o AlertDialog do
 * design system (shadcn/Radix). O confirm() nativo nao pode ser estilizado,
 * quebra em iframes/PWA e ignora o tema. (Achado UX-001 do up-auditor.)
 *
 * Uso:
 *   const { confirm, ConfirmDialog } = useConfirm();
 *   const onDelete = async () => {
 *     if (!(await confirm({ title: "Excluir X?", destructive: true }))) return;
 *     // ... prossegue
 *   };
 *   // no JSX do componente: {ConfirmDialog}
 */
export function useConfirm() {
  const [open, setOpen] = useState(false);
  const [opts, setOpts] = useState<ConfirmOptions>({});
  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback((options: ConfirmOptions) => {
    setOpts(options);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  const settle = useCallback((value: boolean) => {
    setOpen(false);
    resolverRef.current?.(value);
    resolverRef.current = null;
  }, []);

  const ConfirmDialog = (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        // Fechar por ESC/clique-fora = cancelar (resolve false).
        if (!next) settle(false);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{opts.title ?? "Confirmar"}</AlertDialogTitle>
          {opts.description ? (
            <AlertDialogDescription className="whitespace-pre-wrap">
              {opts.description}
            </AlertDialogDescription>
          ) : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => settle(false)}>
            {opts.cancelText ?? "Cancelar"}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={() => settle(true)}
            className={
              opts.destructive
                ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                : undefined
            }
          >
            {opts.confirmText ?? "Confirmar"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { confirm, ConfirmDialog };
}
