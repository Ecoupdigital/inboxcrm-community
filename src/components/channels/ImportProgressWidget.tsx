import { useImportContext } from '@/contexts/ImportContext';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
import { CheckCircle2, Download, Loader2, X, AlertCircle } from 'lucide-react';

export function ImportProgressWidget() {
  const { status, progress, result, errorMessage, dismiss } = useImportContext();

  if (status === 'idle') return null;

  const progressPercent = progress.total > 0
    ? Math.round((progress.current / progress.total) * 100)
    : 0;

  return (
    <div
      className="fixed bottom-4 right-4 z-50 w-80 animate-in slide-in-from-bottom-4 fade-in duration-300"
      role="status"
      aria-live="polite"
      aria-label="progresso da importacao"
    >
      <Card variant="hud" className="border-border/60 shadow-lg shadow-black/20">
        <CardContent className="p-4 space-y-3">
          {/* Listing chats phase */}
          {status === 'listing' && (
            <div className="flex items-center gap-3">
              <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground tracking-tight">
                  buscando conversas...
                </p>
                <p className="text-xs text-muted-foreground">
                  listando chats recentes
                </p>
              </div>
            </div>
          )}

          {/* Syncing phase: instancia ainda sincronizando historico do WhatsApp Web */}
          {status === 'syncing' && (
            <div className="flex items-center gap-3">
              <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground tracking-tight">
                  sincronizando WhatsApp...
                </p>
                <p className="text-xs text-muted-foreground">
                  aguardando o historico sincronizar, isso pode levar alguns instantes
                </p>
              </div>
            </div>
          )}

          {/* Importing phase */}
          {status === 'importing' && (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Download className="h-4 w-4 text-primary shrink-0" />
                  <span className="text-sm font-medium text-foreground tracking-tight truncate">
                    importando historico
                  </span>
                </div>
                <span className="text-xs font-mono text-muted-foreground tabular-nums shrink-0">
                  {progress.current}/{progress.total}
                </span>
              </div>

              <Progress
                value={progressPercent}
                className="h-1.5"
                aria-label={`progresso: ${progressPercent}%`}
              />

              <div className="space-y-0.5">
                {progress.currentChatName && (
                  <p className="text-xs text-muted-foreground truncate">
                    {progress.currentChatName}
                  </p>
                )}
                <p className="text-xs font-mono text-muted-foreground tabular-nums">
                  {progress.importedMessages} mensagens importadas
                </p>
              </div>
            </>
          )}

          {/* Done phase */}
          {status === 'done' && result && (
            <>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
                <span className="text-sm font-medium text-success tracking-tight">
                  importacao concluida
                </span>
              </div>

              <p className="text-xs text-muted-foreground">
                {result.imported_chats} conversas, {result.imported_messages} mensagens importadas
              </p>

              <div className="flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={dismiss}
                  className="h-7 text-xs"
                  aria-label="fechar notificacao de importacao"
                >
                  fechar
                </Button>
              </div>
            </>
          )}

          {/* Error phase */}
          {status === 'error' && (
            <>
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-destructive shrink-0" />
                <span className="text-sm font-medium text-destructive tracking-tight">
                  erro na importacao
                </span>
              </div>

              {errorMessage && (
                <p className="text-xs text-muted-foreground">
                  {errorMessage}
                </p>
              )}

              <div className="flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={dismiss}
                  className="h-7 text-xs"
                  aria-label="fechar notificacao de erro"
                >
                  <X className="h-3 w-3 mr-1" />
                  fechar
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
