import { useState, useEffect } from 'react';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import {
  useAttendanceSettings,
  type BusinessHoursConfig,
} from '@/hooks/useAttendanceSettings';
import { BusinessHoursEditor } from './BusinessHoursEditor';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

const DEFAULT_CONFIG: BusinessHoursConfig = {
  timezone: 'America/Sao_Paulo',
  days: [
    { day: 'mon', active: true,  ranges: [{ start: '09:00', end: '18:00' }] },
    { day: 'tue', active: true,  ranges: [{ start: '09:00', end: '18:00' }] },
    { day: 'wed', active: true,  ranges: [{ start: '09:00', end: '18:00' }] },
    { day: 'thu', active: true,  ranges: [{ start: '09:00', end: '18:00' }] },
    { day: 'fri', active: true,  ranges: [{ start: '09:00', end: '18:00' }] },
    { day: 'sat', active: false, ranges: [] },
    { day: 'sun', active: false, ranges: [] },
  ],
  auto_assign_only_in_hours: false,
  outside_hours_action: 'ai_continues',
  outside_hours_message: '',
};

export function BusinessHoursSection() {
  const { orgConfig, orgConfigLoading, updateOrgConfig } = useAttendanceSettings();
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  const [draft, setDraft] = useState<BusinessHoursConfig>(DEFAULT_CONFIG);
  const [statusNow, setStatusNow] = useState<boolean | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Sync draft from loaded config
  useEffect(() => {
    if (orgConfig) {
      setDraft(orgConfig.business_hours_config || DEFAULT_CONFIG);
    }
  }, [orgConfig]);

  // Preview: check current business hours status
  useEffect(() => {
    if (!currentOrganization?.id) return;
    supabase
      .rpc('is_within_business_hours', { p_org_id: currentOrganization.id })
      .then(({ data }) => setStatusNow(data as boolean));
  }, [currentOrganization?.id]);

  if (orgConfigLoading || !orgConfig) return null;

  const dirty =
    JSON.stringify(draft) !==
    JSON.stringify(orgConfig.business_hours_config || DEFAULT_CONFIG);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await updateOrgConfig({ business_hours_config: draft });
      // Refresh preview status after save
      if (currentOrganization?.id) {
        const { data } = await supabase.rpc('is_within_business_hours', {
          p_org_id: currentOrganization.id,
        });
        setStatusNow(data as boolean);
      }
      toast({ title: 'Horario comercial salvo' });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro desconhecido';
      toast({ title: 'Erro ao salvar', description: msg, variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle>Horario comercial</CardTitle>
            <CardDescription>
              Configure quando atendentes humanos estao disponiveis.
            </CardDescription>
          </div>
          {statusNow !== null && (
            <Badge
              className={
                statusNow
                  ? 'bg-green-500 hover:bg-green-600 text-white shrink-0'
                  : 'bg-orange-500 hover:bg-orange-600 text-white shrink-0'
              }
            >
              Status agora: {statusNow ? 'Dentro do horario' : 'Fora do horario'}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <BusinessHoursEditor value={draft} onChange={setDraft} />

        <div className="flex items-center justify-between rounded-lg border p-4">
          <div>
            <Label className="text-base font-medium">
              Aplicar auto-assignment apenas dentro do horario
            </Label>
            <p className="text-sm text-muted-foreground mt-0.5">
              Fora do horario, conversas vao para a fila ate o proximo horario comercial.
            </p>
          </div>
          <Switch
            checked={draft.auto_assign_only_in_hours || false}
            onCheckedChange={(v) =>
              setDraft({ ...draft, auto_assign_only_in_hours: v })
            }
          />
        </div>

        <div className="space-y-3">
          <Label className="text-base font-medium">
            Quando cliente envia mensagem fora do horario:
          </Label>
          <RadioGroup
            value={draft.outside_hours_action || 'ai_continues'}
            onValueChange={(v) =>
              setDraft({
                ...draft,
                outside_hours_action: v as BusinessHoursConfig['outside_hours_action'],
              })
            }
            className="space-y-2"
          >
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="ai_continues" id="oh-ai" />
              <Label htmlFor="oh-ai" className="font-normal cursor-pointer">
                IA continua respondendo (se configurada)
              </Label>
            </div>
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="send_auto_message" id="oh-msg" />
              <Label htmlFor="oh-msg" className="font-normal cursor-pointer">
                Enviar mensagem automatica
              </Label>
            </div>
          </RadioGroup>

          {draft.outside_hours_action === 'send_auto_message' && (
            <Textarea
              placeholder="Voltamos amanha as 9h. Sua mensagem ja esta na fila."
              value={draft.outside_hours_message || ''}
              onChange={(e) =>
                setDraft({ ...draft, outside_hours_message: e.target.value })
              }
              rows={3}
              className="mt-2"
            />
          )}

          <p className="text-xs text-muted-foreground">
            A mensagem automatica e enviada no maximo uma vez por dia por conversa,
            equilibrando entre nao spam e cobertura de multiplos dias.
          </p>
        </div>

        <div className="flex justify-end">
          <Button onClick={handleSave} disabled={!dirty || isSaving}>
            {isSaving ? 'Salvando...' : 'Salvar horario'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
