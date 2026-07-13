import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { useOrganization } from '@/hooks/useOrganization';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

export function LeadCreationSettings() {
  const { organization, loading, updateLeadCreationMode } = useOrganization();
  const { toast } = useToast();
  const [selectedMode, setSelectedMode] = useState<'automatic' | 'manual'>('automatic');
  const [saving, setSaving] = useState(false);

  // Sync local state with organization data
  useEffect(() => {
    if (organization?.lead_creation_mode) {
      setSelectedMode(organization.lead_creation_mode);
    }
  }, [organization]);

  const handleSave = async () => {
    try {
      setSaving(true);
      await updateLeadCreationMode(selectedMode);

      toast({
        title: 'Configuração salva',
        description: 'O modo de criação de leads foi atualizado com sucesso.',
      });
    } catch (error) {
      toast({
        title: 'Erro ao salvar',
        description: 'Ocorreu um erro ao atualizar a configuração.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Criação de Leads</CardTitle>
          <CardDescription>
            Configure como os leads são criados a partir das conversas
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        </CardContent>
      </Card>
    );
  }

  const hasChanges = organization?.lead_creation_mode !== selectedMode;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Criação de Leads</CardTitle>
        <CardDescription>
          Configure como os leads são criados a partir das conversas no Inbox
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Current Mode Alert */}
        {organization && (
          <Alert>
            <CheckCircle2 className="h-4 w-4" />
            <AlertTitle>Modo Atual</AlertTitle>
            <AlertDescription>
              {organization.lead_creation_mode === 'automatic'
                ? 'Criação automática ativada - Leads são criados automaticamente quando uma conversa é iniciada.'
                : 'Criação manual ativada - Você deve criar leads manualmente através do perfil do cliente.'}
            </AlertDescription>
          </Alert>
        )}

        {/* Mode Selection */}
        <div className="space-y-4">
          <Label className="text-base font-semibold">Modo de Criação</Label>

          <RadioGroup value={selectedMode} onValueChange={(value) => setSelectedMode(value as 'automatic' | 'manual')}>
            {/* Automatic Mode */}
            <div className="flex items-start space-x-3 space-y-0 rounded-lg border p-4 hover:bg-accent/50 transition-colors">
              <RadioGroupItem value="automatic" id="automatic" className="mt-1" />
              <div className="flex-1 space-y-1">
                <Label htmlFor="automatic" className="font-semibold cursor-pointer">
                  Criação Automática
                </Label>
                <p className="text-sm text-muted-foreground">
                  Leads são criados automaticamente quando uma nova conversa é iniciada.
                  As regras de pipeline determinam em qual pipeline e estágio o lead será criado.
                </p>
                <div className="pt-2">
                  <div className="text-xs font-medium text-green-600 dark:text-green-400">
                    ✓ Ideal para: Alto volume de conversas
                  </div>
                  <div className="text-xs font-medium text-green-600 dark:text-green-400">
                    ✓ Vantagem: Nenhum lead é perdido
                  </div>
                  <div className="text-xs font-medium text-orange-600 dark:text-orange-400">
                    ! Desvantagem: Pipeline pode ter muitos leads não qualificados
                  </div>
                </div>
              </div>
            </div>

            {/* Manual Mode */}
            <div className="flex items-start space-x-3 space-y-0 rounded-lg border p-4 hover:bg-accent/50 transition-colors">
              <RadioGroupItem value="manual" id="manual" className="mt-1" />
              <div className="flex-1 space-y-1">
                <Label htmlFor="manual" className="font-semibold cursor-pointer">
                  Criação Manual
                </Label>
                <p className="text-sm text-muted-foreground">
                  Você decide quando criar um lead. Um botão "Criar Lead" aparece no perfil do cliente
                  quando a conversa não possui um lead associado.
                </p>
                <div className="pt-2">
                  <div className="text-xs font-medium text-green-600 dark:text-green-400">
                    ✓ Ideal para: Vendas consultivas e qualificação rigorosa
                  </div>
                  <div className="text-xs font-medium text-green-600 dark:text-green-400">
                    ✓ Vantagem: Apenas leads qualificados no pipeline
                  </div>
                  <div className="text-xs font-medium text-orange-600 dark:text-orange-400">
                    ! Desvantagem: Requer ação manual da equipe
                  </div>
                </div>
              </div>
            </div>
          </RadioGroup>
        </div>

        {/* Info Alert */}
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Importante</AlertTitle>
          <AlertDescription>
            Esta configuração afeta todas as novas conversas. Conversas e leads existentes não serão alterados.
            Você pode alterar este modo a qualquer momento.
          </AlertDescription>
        </Alert>

        {/* Save Button */}
        <div className="flex justify-end gap-3">
          <Button
            onClick={handleSave}
            disabled={!hasChanges || saving}
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Salvando...
              </>
            ) : (
              'Salvar Configuração'
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
