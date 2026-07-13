import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Smile, TrendingUp } from 'lucide-react';
import { useCsat } from '@/hooks/useCsat';
import { useToast } from '@/hooks/use-toast';

/**
 * Fase 76-04: relatório de CSAT/NPS + registro rápido (sem envio externo).
 */
export function CsatReport() {
  const { responses, avgCsat, npsScore, csatCount, npsCount, submit } = useCsat();
  const { toast } = useToast();
  const [type, setType] = useState<'csat' | 'nps'>('csat');
  const [score, setScore] = useState('');
  const [comment, setComment] = useState('');

  const handleSubmit = async () => {
    const n = Number(score);
    // Valida faixa por tipo: CSAT 1-5, NPS 0-10. Sem isto, uma nota fora da faixa
    // (typo: 55 em vez de 5) era inserida e CORROMPIA a média CSAT / o NPS para sempre.
    const min = type === 'csat' ? 1 : 0;
    const max = type === 'csat' ? 5 : 10;
    if (!Number.isInteger(n) || n < min || n > max) {
      toast({
        title: `Nota inválida — ${type === 'csat' ? 'CSAT de 1 a 5' : 'NPS de 0 a 10'} (inteiro)`,
        variant: 'destructive',
      });
      return;
    }
    const ok = await submit({ survey_type: type, score: n, comment: comment || undefined });
    if (ok) {
      toast({ title: 'Avaliação registrada' });
      setScore('');
      setComment('');
    } else {
      toast({ title: 'Erro ao registrar', variant: 'destructive' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card>
          <CardContent className="pt-4 flex items-center gap-3">
            <Smile className="h-5 w-5 text-success" />
            <div>
              <div className="text-2xl font-bold tabular-nums">{csatCount ? avgCsat.toFixed(1) : '—'}</div>
              <div className="text-xs text-muted-foreground">CSAT médio ({csatCount})</div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 flex items-center gap-3">
            <TrendingUp className="h-5 w-5 text-info" />
            <div>
              <div className="text-2xl font-bold tabular-nums">{npsCount ? npsScore : '—'}</div>
              <div className="text-xs text-muted-foreground">NPS ({npsCount})</div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <div className="text-2xl font-bold tabular-nums">{responses.length}</div>
            <div className="text-xs text-muted-foreground">Respostas totais</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Registrar avaliação</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-end gap-2">
          <Select value={type} onValueChange={(v) => setType(v as 'csat' | 'nps')}>
            <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="csat">CSAT (1-5)</SelectItem>
              <SelectItem value="nps">NPS (0-10)</SelectItem>
            </SelectContent>
          </Select>
          <Input type="number" placeholder="Nota" className="w-24" value={score} onChange={(e) => setScore(e.target.value)} />
          <Input placeholder="Comentário (opcional)" className="flex-1 min-w-[160px]" value={comment} onChange={(e) => setComment(e.target.value)} />
          <Button onClick={handleSubmit}>Registrar</Button>
        </CardContent>
      </Card>
    </div>
  );
}
