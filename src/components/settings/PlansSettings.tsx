import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { CreditCard, Star } from 'lucide-react';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useContactsSearch } from '@/hooks/useContactsSearch';
import { useAutomations } from '@/hooks/useAutomations';
import { usePipelines } from '@/hooks/usePipelines';
import { useChannels } from '@/hooks/useChannels';
import { useMembers } from '@/hooks/useMembers';

interface PlanLimit {
  name: string;
  current: number;
  max: number;
  color: string;
}

export function PlansSettings() {
  const { currentOrganization } = useOrganizationContext();
  // PERF-03 (Fase 79): só precisamos da CONTAGEM de contatos para o medidor de uso.
  // useContactsSearch(pageSize:1) traz `total` via RPC carregando 1 linha, em vez de
  // baixar TODOS os contatos (o que o useContacts fazia).
  const { data: contactsCount } = useContactsSearch({ page: 1, pageSize: 1 });
  const { automations } = useAutomations();
  const { pipelines } = usePipelines();
  const { channels } = useChannels();
  const { members } = useMembers();

  const planLimits: PlanLimit[] = [
    { name: 'Leads', current: contactsCount?.total ?? 0, max: 50, color: 'bg-blue-500' },
    { name: 'Membros', current: members.length, max: 2, color: 'bg-green-500' },
    { name: 'Conexões', current: channels.length, max: 1, color: 'bg-purple-500' },
    { name: 'Integrações', current: 1, max: 1, color: 'bg-orange-500' },
    { name: 'Automações', current: automations.length, max: 5, color: 'bg-pink-500' },
    { name: 'Pipelines', current: pipelines.length, max: 5, color: 'bg-cyan-500' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 mb-1">
          <CreditCard className="h-5 w-5" />
          <h2 className="text-2xl font-semibold">Planos e pagamentos</h2>
        </div>
        <p className="text-muted-foreground">
          Controle seus planos, pagamentos e uso do sistema
        </p>
      </div>

      {/* Organization info */}
      <Card>
        <CardContent className="p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center font-semibold text-primary-accessible">
            {(currentOrganization?.name || 'O')[0].toUpperCase()}
          </div>
          <div>
            <div className="font-semibold">{currentOrganization?.name || 'Organização'}</div>
            <div className="text-sm text-muted-foreground">Plano atual</div>
          </div>
        </CardContent>
      </Card>

      {/* Plan Card */}
      <Card>
        <CardContent className="p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <div className="text-3xl font-semibold text-primary">Free</div>
              <div className="text-sm text-muted-foreground mt-1">Plano gratuito</div>
            </div>
            <div className="flex gap-2">
              <Button className="bg-primary">
                <Star className="w-4 h-4 mr-2" />
                Upgrade
              </Button>
              <Button variant="outline">Gerenciar plano</Button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-4 text-sm border-t pt-4">
            <div>
              <span className="text-muted-foreground">Renova em:</span>
              <div className="font-medium">-</div>
            </div>
            <div>
              <span className="text-muted-foreground">Valor:</span>
              <div className="font-medium">R$ 0,00</div>
            </div>
            <div>
              <span className="text-muted-foreground">Método de pagamento:</span>
              <div className="font-medium flex items-center gap-1">
                <CreditCard className="w-4 h-4" />
                Nenhum cadastrado
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Benefits / Usage */}
      <div>
        <h3 className="text-lg font-semibold mb-4">Benefícios do plano</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {planLimits.map(limit => {
            const percentage = Math.min((limit.current / limit.max) * 100, 100);
            const isNearLimit = percentage >= 80;
            return (
              <Card key={limit.name}>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-medium">{limit.name}</span>
                    <span className={`text-sm font-semibold ${isNearLimit ? 'text-red-500' : 'text-muted-foreground'}`}>
                      {limit.current} / {limit.max}
                    </span>
                  </div>
                  <Progress value={percentage} className="h-2" />
                  {isNearLimit && (
                    <p className="text-xs text-red-500 mt-1">Próximo do limite</p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
