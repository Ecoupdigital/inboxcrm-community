import { Component, ErrorInfo, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { AlertCircle, RotateCcw, Home } from "lucide-react";
import { tryReloadOnChunkError, isChunkLoadError } from "@/lib/chunk-reload";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    if (isChunkLoadError(error)) {
      tryReloadOnChunkError(error);
      return { hasError: false, error: null };
    }
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    if (isChunkLoadError(error)) {
      tryReloadOnChunkError(error);
      return;
    }
    console.error("Uncaught error:", error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  private handleGoHome = () => {
    this.setState({ hasError: false, error: null });
    window.location.href = "/";
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-background text-foreground">
          <div className="w-full max-w-md space-y-8 text-center">
            <div className="flex justify-center">
              <div className="p-4 bg-destructive/10 rounded-full text-destructive">
                <AlertCircle className="h-12 w-12" />
              </div>
            </div>
            
            <div className="space-y-2">
              <h1 className="text-3xl font-semibold tracking-tight">Algo deu errado</h1>
              <p className="text-muted-foreground text-lg">
                Desculpe o transtorno. Ocorreu um erro inesperado na aplicação.
              </p>
            </div>

            {this.state.error && (
              <details className="p-4 bg-muted rounded-lg text-left overflow-auto max-h-64 text-xs font-mono">
                <summary className="cursor-pointer font-semibold text-destructive">
                  {this.state.error.name}: {this.state.error.message}
                </summary>
                {this.state.error.stack && (
                  <p className="whitespace-pre mt-2 text-muted-foreground">{this.state.error.stack}</p>
                )}
              </details>
            )}

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Button 
                variant="default" 
                size="lg" 
                onClick={this.handleReset}
                className="w-full sm:w-auto"
              >
                <RotateCcw className="mr-2 h-4 w-4" />
                Tentar Novamente
              </Button>
              <Button 
                variant="outline" 
                size="lg" 
                onClick={this.handleGoHome}
                className="w-full sm:w-auto"
              >
                <Home className="mr-2 h-4 w-4" />
                Ir para o Início
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
