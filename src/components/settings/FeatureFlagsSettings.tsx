import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';
import { usePermissions } from '@/hooks/usePermissions';
import { supabase } from '@/integrations/supabase/client';
import { FEATURE_FLAGS, FEATURE_FLAG_KEYS } from '@/lib/featureFlags';

export function FeatureFlagsSettings() {
  const { currentOrganization, refreshOrganizations } = useOrganizationContext();
  const { toast } = useToast();
  const { isOwner, isAdmin } = usePermissions();
  const canEdit = isOwner || isAdmin;

  const [savingKey, setSavingKey] = useState<string | null>(null);

  if (!currentOrganization) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-muted-foreground">
          <p>Nenhuma organização selecionada</p>
        </CardContent>
      </Card>
    );
  }

  const handleToggle = async (key: string, value: boolean) => {
    if (!currentOrganization || !canEdit) return;
    setSavingKey(key);
    try {
      const nextFlags = { ...(currentOrganization.feature_flags || {}), [key]: value };
      const { data, error } = await supabase
        .from('organizations_crmecoup')
        .update({ feature_flags: nextFlags } as never)
        .eq('id', currentOrganization.id)
        .select('id');
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('Nenhuma linha atualizada — você precisa ser owner/admin desta organização.');
      }
      await refreshOrganizations();
      toast({
        title: value ? 'Recurso ativado' : 'Recurso desativado',
        description: FEATURE_FLAGS[key as keyof typeof FEATURE_FLAGS]?.label,
      });
    } catch (err) {
      toast({
        title: 'Erro ao salvar',
        description: err instanceof Error ? err.message : 'Erro desconhecido',
        variant: 'destructive',
      });
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recursos</CardTitle>
        <CardDescription>
          Ative ou desative recursos beta da sua organização. Apenas owner e admin podem alterar estas configurações.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {FEATURE_FLAG_KEYS.map((key) => {
          const def = FEATURE_FLAGS[key];
          const current = currentOrganization.feature_flags?.[key] === true;
          return (
            <div
              key={key}
              className="flex items-center justify-between gap-4"
              data-testid={`feature-flag-row-${key}`}
            >
              <div className="flex-1 space-y-1">
                <Label htmlFor={`flag-${key}`} className="text-sm font-medium">
                  {def.label}
                </Label>
                <p className="text-xs text-muted-foreground">{def.description}</p>
              </div>
              <Switch
                id={`flag-${key}`}
                checked={current}
                disabled={!canEdit || savingKey === key}
                onCheckedChange={(v) => handleToggle(key, v)}
                data-testid={`feature-flag-switch-${key}`}
              />
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
