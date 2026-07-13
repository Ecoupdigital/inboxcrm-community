import { useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

interface AudioTranscribeButtonProps {
  audioUrl: string;
}

/**
 * Fase 76-06: botão para transcrever um áudio (Whisper) sob demanda + resumo.
 * Chama a edge function transcribe-audio. Custo só quando o usuário clica.
 */
export function AudioTranscribeButton({ audioUrl }: AudioTranscribeButtonProps) {
  const { currentOrganization } = useOrganizationContext();
  const [loading, setLoading] = useState(false);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const transcribe = async () => {
    if (!currentOrganization?.id) return;
    setLoading(true);
    setError(null);
    try {
      const { data, error: fnErr } = await supabase.functions.invoke('transcribe-audio', {
        body: { audioUrl, orgId: currentOrganization.id, summarize: true },
      });
      if (fnErr || data?.success === false) {
        throw new Error(fnErr?.message || data?.error || 'Falha ao transcrever');
      }
      setTranscript(data.transcript || '(sem fala detectada)');
      setSummary(data.summary || null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  if (transcript) {
    return (
      <div className="mt-1 rounded-md bg-muted/40 p-2 text-xs space-y-1">
        {summary && <div className="font-medium">📝 {summary}</div>}
        <div className="text-muted-foreground">{transcript}</div>
      </div>
    );
  }

  return (
    <div className="mt-1">
      <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={transcribe} disabled={loading}>
        {loading ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <FileText className="h-3 w-3 mr-1" />}
        Transcrever
      </Button>
      {error && <div className="text-xs text-destructive mt-1">{error}</div>}
    </div>
  );
}
