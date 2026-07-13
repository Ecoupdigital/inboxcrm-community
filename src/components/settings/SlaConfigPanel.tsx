import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/hooks/use-toast';
import { useConversationSlaConfig } from '@/hooks/useConversationSlaConfig';
import { Loader2, Clock, Shield } from 'lucide-react';

export function SlaConfigPanel() {
  const { config, effectiveConfig, isLoading, upsert } = useConversationSlaConfig();
  const { toast } = useToast();
  const [form, setForm] = useState(effectiveConfig);

  useEffect(() => {
    setForm(effectiveConfig);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);

  const handleSave = async () => {
    if (form.first_response_warning_minutes >= form.first_response_breach_minutes) {
      toast({ title: 'Erro', description: 'Alerta de 1a resposta deve ser menor que violação.', variant: 'destructive' });
      return;
    }
    if (form.resolution_warning_minutes >= form.resolution_breach_minutes) {
      toast({ title: 'Erro', description: 'Alerta de resolução deve ser menor que violação.', variant: 'destructive' });
      return;
    }
    try {
      await upsert.mutateAsync({
        first_response_warning_minutes: form.first_response_warning_minutes,
        first_response_breach_minutes: form.first_response_breach_minutes,
        resolution_warning_minutes: form.resolution_warning_minutes,
        resolution_breach_minutes: form.resolution_breach_minutes,
        business_hours_only: form.business_hours_only,
        enabled: form.enabled,
      });
      toast({ title: 'SLA salvo', description: 'Configuração de SLA atualizada.' });
    } catch (e) {
      toast({ title: 'Erro ao salvar SLA', description: String(e), variant: 'destructive' });
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-5 w-5" />
                SLA de Conversas
              </CardTitle>
              <CardDescription>
                Configure os tempos limites para primeira resposta e resolução
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor="sla-enabled" className="text-sm">Habilitado</Label>
              <Switch
                id="sla-enabled"
                checked={form.enabled}
                onCheckedChange={(v) => setForm(prev => ({ ...prev, enabled: v }))}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Primeira Resposta */}
          <div className="space-y-3">
            <Label className="text-sm font-medium flex items-center gap-2">
              <Clock className="h-4 w-4 text-warning" />
              Primeira Resposta
            </Label>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label htmlFor="fr-warning" className="text-xs text-muted-foreground">Alerta (minutos)</Label>
                <Input
                  id="fr-warning"
                  type="number"
                  min={1}
                  max={9999}
                  value={form.first_response_warning_minutes}
                  onChange={(e) => setForm(prev => ({ ...prev, first_response_warning_minutes: parseInt(e.target.value) || 1 }))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="fr-breach" className="text-xs text-muted-foreground">Violacao (minutos)</Label>
                <Input
                  id="fr-breach"
                  type="number"
                  min={1}
                  max={9999}
                  value={form.first_response_breach_minutes}
                  onChange={(e) => setForm(prev => ({ ...prev, first_response_breach_minutes: parseInt(e.target.value) || 1 }))}
                />
              </div>
            </div>
          </div>

          <Separator />

          {/* Resolucao */}
          <div className="space-y-3">
            <Label className="text-sm font-medium flex items-center gap-2">
              <Clock className="h-4 w-4 text-destructive" />
              Resolucao da Conversa
            </Label>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label htmlFor="res-warning" className="text-xs text-muted-foreground">Alerta (minutos)</Label>
                <Input
                  id="res-warning"
                  type="number"
                  min={1}
                  max={9999}
                  value={form.resolution_warning_minutes}
                  onChange={(e) => setForm(prev => ({ ...prev, resolution_warning_minutes: parseInt(e.target.value) || 1 }))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="res-breach" className="text-xs text-muted-foreground">Violacao (minutos)</Label>
                <Input
                  id="res-breach"
                  type="number"
                  min={1}
                  max={9999}
                  value={form.resolution_breach_minutes}
                  onChange={(e) => setForm(prev => ({ ...prev, resolution_breach_minutes: parseInt(e.target.value) || 1 }))}
                />
              </div>
            </div>
          </div>

          <Separator />

          {/* Horario Comercial */}
          {/* Fase 68-03 GESTAO-18: toggle desabilitado — cálculo por horário comercial não implementado */}
          <div className="flex items-center justify-between opacity-60">
            <div>
              <Label className="text-sm font-medium text-muted-foreground">Apenas horario comercial</Label>
              <p className="text-xs text-muted-foreground">Em breve: cálculo por horário comercial ainda não é aplicado às métricas.</p>
            </div>
            <Switch
              checked={form.business_hours_only}
              onCheckedChange={(v) => setForm(prev => ({ ...prev, business_hours_only: v }))}
              disabled
            />
          </div>

          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => setForm(effectiveConfig)}
              disabled={upsert.isPending}
            >
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={upsert.isPending}>
              {upsert.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Salvando...
                </>
              ) : (
                'Salvar SLA'
              )}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
