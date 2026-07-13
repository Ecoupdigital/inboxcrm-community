/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { Loader2, PlayCircle } from 'lucide-react';
import type { Automation } from '@/types/automation';

interface ManualTriggerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automation: Automation;
}

export function ManualTriggerDialog({
  open,
  onOpenChange,
  automation,
}: ManualTriggerDialogProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [triggerData, setTriggerData] = useState(
    JSON.stringify(
      {
        message_id: 'manual-test',
        body: 'Teste manual de automação',
        timestamp: new Date().toISOString(),
      },
      null,
      2
    )
  );
  const [contextData, setContextData] = useState(
    JSON.stringify(
      {
        channel_id: 'COLE_SEU_CHANNEL_ID_AQUI',
        channel_type: 'whatsapp',
        contact: {
          name: 'Contato de Teste',
          phone: '+5511999999999',
        },
        message: {
          body: 'Teste manual de automação',
          direction: 'in',
        },
      },
      null,
      2
    )
  );

  const handleTrigger = async () => {
    setLoading(true);

    try {
      // Parse JSON
      let parsedTriggerData;
      let parsedContextData;

      try {
        parsedTriggerData = JSON.parse(triggerData);
        parsedContextData = JSON.parse(contextData);
      } catch (e) {
        toast({
          title: 'JSON inválido',
          description: 'Verifique o formato dos dados JSON',
          variant: 'destructive',
        });
        setLoading(false);
        return;
      }

      // Chamar automation-executor Edge Function DIRETAMENTE
      // Isso evita depender do worker que precisa estar rodando
      const { data, error } = await supabase.functions.invoke('automation-executor', {
        body: {
          automation_id: automation.id,
          trigger_data: parsedTriggerData,
          context: parsedContextData,
        },
      });

      if (error) {
        console.error('Error executing automation:', error);
        toast({
          title: 'Erro ao executar automação',
          description: error.message,
          variant: 'destructive',
        });
        return;
      }

      if (data?.success) {
        toast({
          title: 'Automação executada!',
          description: `Execução concluída com sucesso. ${data.completed_nodes ?? data.completedNodes ?? 0} nodes executados. Verifique a aba "Logs de Execução".`,
        });
      } else {
        toast({
          title: 'Execução completada com erros',
          description: data?.error || 'Verifique os logs para mais detalhes.',
          variant: 'destructive',
        });
      }

      onOpenChange(false);
    } catch (error: any) {
      console.error('Error:', error);
      toast({
        title: 'Erro',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Disparar Automação Manualmente</DialogTitle>
          <DialogDescription>
            Teste a automação "{automation.name}" disparando-a manualmente com dados customizados.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label>Trigger Data (JSON)</Label>
            <Textarea
              value={triggerData}
              onChange={(e) => setTriggerData(e.target.value)}
              className="font-mono text-sm h-32"
              placeholder='{"message_id": "...", "body": "..."}'
            />
            <p className="text-xs text-muted-foreground">
              Dados do evento que disparou a automação
            </p>
          </div>

          <div className="space-y-2">
            <Label>Context Data (JSON)</Label>
            <Textarea
              value={contextData}
              onChange={(e) => setContextData(e.target.value)}
              className="font-mono text-sm h-32"
              placeholder='{"contact": {...}, "message": {...}}'
            />
            <p className="text-xs text-muted-foreground">
              Contexto completo disponível para os nodes. <strong>Obrigatório:</strong> forneça <code className="bg-muted text-primary-accessible px-1 rounded font-mono text-xs">channel_id</code> e <code className="bg-muted text-primary-accessible px-1 rounded font-mono text-xs">channel_type</code> para envio de mensagens funcionar.
            </p>
          </div>

          <div className="p-3 bg-info/10 border border-info/30 rounded text-sm">
            <strong className="text-info">// como pegar o channel_id:</strong>
            <p className="text-foreground/80 mt-1">
              Execute o arquivo <code className="bg-background text-info px-1 rounded font-mono text-xs">GET_CHANNEL_FOR_TEST.sql</code> no Supabase SQL Editor para listar seus channels ativos. Cole o <code className="bg-background text-info px-1 rounded font-mono text-xs">channel_id</code> no contexto acima.
            </p>
          </div>

          <div className="p-3 bg-warning/10 border border-warning/30 rounded text-sm">
            <strong className="text-warning">// atenção:</strong>
            <p className="text-foreground/80 mt-1">
              Isso irá executar a automação <strong>de verdade</strong>, não é um dry-run. Mensagens
              serão enviadas, deals criados, etc.
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            Cancelar
          </Button>
          <Button onClick={handleTrigger} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Disparando...
              </>
            ) : (
              <>
                <PlayCircle className="h-4 w-4 mr-2" />
                Disparar Agora
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
