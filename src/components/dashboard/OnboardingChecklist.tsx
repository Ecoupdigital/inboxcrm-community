import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { CheckCircle2, Circle, X, Rocket } from 'lucide-react';
import { useOnboardingChecklist } from '@/hooks/useOnboardingChecklist';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

/**
 * Fase 76-01: checklist de onboarding no Dashboard. Aparece para orgs que ainda não
 * completaram o setup; some quando tudo está pronto ou quando o usuário fecha (por org).
 */
export function OnboardingChecklist() {
  const { currentOrganization } = useOrganizationContext();
  const { steps, completed, total, allDone, loading } = useOnboardingChecklist();
  const dismissKey = `onboarding-dismissed-${currentOrganization?.id ?? ''}`;
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && localStorage.getItem(dismissKey) === '1';
    } catch {
      return false;
    }
  });

  if (loading || dismissed || allDone || total === 0) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(dismissKey, '1');
    } catch {
      /* ignore */
    }
    setDismissed(true);
  };

  const pct = Math.round((completed / total) * 100);

  return (
    <Card variant="hud" className="border-t-2 border-t-primary">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Rocket className="h-5 w-5 text-primary" />
            Primeiros passos ({completed}/{total})
          </CardTitle>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={dismiss} aria-label="Dispensar">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <Progress value={pct} aria-label={`Progresso dos primeiros passos: ${pct}%`} className="h-2 mt-2" />
      </CardHeader>
      <CardContent className="space-y-2">
        {steps.map((step) => (
          <Link
            key={step.key}
            to={step.href}
            className={`flex items-start gap-3 rounded-md p-2 transition-colors ${
              step.done ? '' : 'hover:bg-muted/50'
            }`}
          >
            {step.done ? (
              <CheckCircle2 className="h-5 w-5 text-success shrink-0 mt-0.5" />
            ) : (
              <Circle className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <div className={`text-sm font-medium ${step.done ? 'line-through' : ''}`}>{step.label}</div>
              <div className="text-xs text-muted-foreground">{step.description}</div>
            </div>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}
