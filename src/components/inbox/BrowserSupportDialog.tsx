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
import { AlertTriangle, Chrome, Globe, Shield } from "lucide-react";

interface BrowserSupportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  errorType: 'BROWSER_NOT_SUPPORTED' | 'HTTPS_REQUIRED' | 'UNKNOWN';
}

export function BrowserSupportDialog({
  open,
  onOpenChange,
  errorType
}: BrowserSupportDialogProps) {
  const getErrorInfo = () => {
    switch (errorType) {
      case 'HTTPS_REQUIRED':
        return {
          title: 'HTTPS Necessário',
          description: 'A gravação de áudio requer uma conexão segura (HTTPS).',
          icon: <Shield className="w-6 h-6 text-amber-600 dark:text-amber-400" />,
          bgColor: 'bg-amber-100 dark:bg-amber-900/20',
          solutions: [
            'Use HTTPS em produção',
            'Para desenvolvimento local, use localhost (já funciona)',
            'Considere usar ngrok para testes com HTTPS'
          ],
          recommendations: [
            {
              browser: 'Para desenvolvimento',
              steps: [
                'Use "npm run dev" que roda em localhost',
                'Ou configure HTTPS no seu servidor de desenvolvimento',
                'Ou use ferramentas como ngrok para túnel HTTPS'
              ]
            }
          ]
        };
      
      case 'BROWSER_NOT_SUPPORTED':
        return {
          title: 'Navegador Não Suportado',
          description: 'Seu navegador não suporta gravação de áudio.',
          icon: <Globe className="w-6 h-6 text-red-600 dark:text-red-400" />,
          bgColor: 'bg-red-100 dark:bg-red-900/20',
          solutions: [
            'Use um navegador moderno (Chrome, Firefox, Safari, Edge)',
            'Atualize seu navegador para a versão mais recente',
            'Verifique se JavaScript está habilitado'
          ],
          recommendations: [
            {
              browser: 'Chrome (Recomendado)',
              steps: [
                'Melhor suporte para gravação de áudio',
                'Atualização automática',
                'Compatibilidade total com WebRTC'
              ]
            },
            {
              browser: 'Firefox',
              steps: [
                'Boa compatibilidade com MediaRecorder',
                'Suporte completo para getUserMedia',
                'Atualize para versão 29+'
              ]
            },
            {
              browser: 'Safari',
              steps: [
                'Suporte a partir do Safari 14.1',
                'Funciona bem no macOS e iOS',
                'Verifique se está atualizado'
              ]
            }
          ]
        };
      
      default:
        return {
          title: 'Erro de Gravação',
          description: 'Ocorreu um erro inesperado ao tentar acessar o microfone.',
          icon: <AlertTriangle className="w-6 h-6 text-gray-600 dark:text-gray-400" />,
          bgColor: 'bg-gray-100 dark:bg-gray-900/20',
          solutions: [
            'Recarregue a página',
            'Verifique sua conexão com a internet',
            'Tente usar outro navegador'
          ],
          recommendations: [
            {
              browser: 'Soluções gerais',
              steps: [
                'Limpe o cache do navegador',
                'Desabilite extensões que possam interferir',
                'Reinicie o navegador'
              ]
            }
          ]
        };
    }
  };

  const errorInfo = getErrorInfo();

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <div className="flex items-center gap-3 mb-2">
            <div className={`w-12 h-12 ${errorInfo.bgColor} rounded-full flex items-center justify-center`}>
              {errorInfo.icon}
            </div>
            <div>
              <AlertDialogTitle className="text-left">
                {errorInfo.title}
              </AlertDialogTitle>
            </div>
          </div>
          <AlertDialogDescription className="text-left">
            {errorInfo.description}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4">
          {/* Soluções rápidas */}
          <div className="bg-blue-50 dark:bg-blue-950/20 p-4 rounded-lg">
            <h4 className="font-medium text-blue-900 dark:text-blue-100 flex items-center gap-2 mb-2">
              💡 Soluções rápidas:
            </h4>
            <ul className="text-sm text-blue-800 dark:text-blue-200 space-y-1">
              {errorInfo.solutions.map((solution, index) => (
                <li key={index} className="flex gap-2">
                  <span>•</span>
                  <span>{solution}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Recomendações detalhadas */}
          <div className="space-y-3">
            {errorInfo.recommendations.map((rec, index) => (
              <div key={index} className="border border-border rounded-lg p-3">
                <h5 className="font-medium text-sm mb-2 flex items-center gap-2">
                  <Chrome className="w-4 h-4" />
                  {rec.browser}
                </h5>
                <ul className="text-xs text-muted-foreground space-y-1">
                  {rec.steps.map((step, stepIndex) => (
                    <li key={stepIndex} className="flex gap-2">
                      <span className="text-primary">→</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <AlertDialogFooter>
          <AlertDialogAction asChild>
            <Button onClick={() => onOpenChange(false)}>
              Entendi
            </Button>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
