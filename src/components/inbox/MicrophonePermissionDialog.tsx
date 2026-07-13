import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Mic, Settings, RefreshCw } from "lucide-react";

interface MicrophonePermissionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRetry: () => void;
}

export function MicrophonePermissionDialog({
  open,
  onOpenChange,
  onRetry
}: MicrophonePermissionDialogProps) {
  const getBrowserInstructions = () => {
    const userAgent = navigator.userAgent;
    
    if (userAgent.includes('Chrome')) {
      return {
        browser: 'Chrome',
        steps: [
          'Clique no ícone de cadeado 🔒 na barra de endereços',
          'Selecione "Permitir" para Microfone',
          'Recarregue a página se necessário'
        ]
      };
    } else if (userAgent.includes('Firefox')) {
      return {
        browser: 'Firefox',
        steps: [
          'Clique no ícone de microfone 🎤 na barra de endereços',
          'Selecione "Permitir" ou "Sempre permitir"',
          'Clique em "Lembrar desta decisão"'
        ]
      };
    } else if (userAgent.includes('Safari')) {
      return {
        browser: 'Safari',
        steps: [
          'Vá em Safari → Preferências → Sites',
          'Clique em "Microfone" na barra lateral',
          'Defina este site como "Permitir"'
        ]
      };
    } else {
      return {
        browser: 'Navegador',
        steps: [
          'Procure pelo ícone de microfone na barra de endereços',
          'Clique e selecione "Permitir"',
          'Recarregue a página se necessário'
        ]
      };
    }
  };

  const instructions = getBrowserInstructions();

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-12 h-12 bg-red-100 dark:bg-red-900/20 rounded-full flex items-center justify-center">
              <Mic className="w-6 h-6 text-red-600 dark:text-red-400" />
            </div>
            <div>
              <AlertDialogTitle className="text-left">
                Permissão do Microfone Necessária
              </AlertDialogTitle>
            </div>
          </div>
          <AlertDialogDescription className="text-left">
            Para gravar mensagens de áudio, precisamos acessar o seu microfone.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4">
          <div className="bg-blue-50 dark:bg-blue-950/20 p-4 rounded-lg">
            <h4 className="font-medium text-blue-900 dark:text-blue-100 flex items-center gap-2 mb-2">
              <Settings className="w-4 h-4" />
              Como permitir no {instructions.browser}:
            </h4>
            <ol className="text-sm text-blue-800 dark:text-blue-200 space-y-1">
              {instructions.steps.map((step, index) => (
                <li key={index} className="flex gap-2">
                  <span className="font-medium">{index + 1}.</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="bg-amber-50 dark:bg-amber-950/20 p-3 rounded-lg">
            <p className="text-sm text-amber-800 dark:text-amber-200">
              💡 <strong>Dica:</strong> Após conceder a permissão, clique em "Tentar Novamente" abaixo.
            </p>
          </div>
        </div>

        <AlertDialogFooter className="gap-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancelar
          </Button>
          <AlertDialogAction asChild>
            <Button
              onClick={() => {
                onRetry();
                onOpenChange(false);
              }}
              className="bg-green-600 hover:bg-green-700"
            >
              <RefreshCw className="w-4 h-4 mr-2" />
              Tentar Novamente
            </Button>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
