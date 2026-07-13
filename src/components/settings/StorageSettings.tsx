/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { MessageSquare, Workflow, Users, Briefcase, MoreHorizontal } from 'lucide-react';

interface StorageCategory {
  name: string;
  icon: React.ComponentType<any>;
  size: number; // in GB
  color: string;
  bgColor: string;
}

export function StorageSettings() {
  const totalStorage = 1; // 1 GB free plan
  const additionalStorage = 0;

  const categories: StorageCategory[] = [
    { name: 'Mensagens', icon: MessageSquare, size: 0.12, color: 'bg-blue-500', bgColor: 'text-blue-500' },
    { name: 'Flow', icon: Workflow, size: 0.02, color: 'bg-orange-500', bgColor: 'text-orange-500' },
    { name: 'Lead', icon: Users, size: 0.05, color: 'bg-green-500', bgColor: 'text-green-500' },
    { name: 'Negócios', icon: Briefcase, size: 0.01, color: 'bg-amber-600', bgColor: 'text-amber-600' },
    { name: 'Outros', icon: MoreHorizontal, size: 0.24, color: 'bg-purple-500', bgColor: 'text-purple-500' },
  ];

  const usedStorage = categories.reduce((sum, c) => sum + c.size, 0);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">Armazenamento</h2>
        <p className="text-muted-foreground">
          Gerencie o armazenamento da sua conta e contrate armazenamento extra quando necessário
        </p>
      </div>

      <Button variant="outline" className="mb-4">Gerenciar planos e uso</Button>

      {/* Summary Card */}
      <Card>
        <CardContent className="p-6">
          <div className="grid grid-cols-3 gap-6 text-center">
            <div>
              <div className="text-sm text-muted-foreground">Total de armazenamento</div>
              <div className="text-3xl font-semibold mt-1">{totalStorage}GB</div>
            </div>
            <div>
              <div className="text-sm text-muted-foreground">Armazenamento do plano</div>
              <div className="text-3xl font-semibold mt-1">Free / {totalStorage}GB</div>
            </div>
            <div>
              <div className="text-sm text-muted-foreground">Armazenamento adicional</div>
              <div className="text-3xl font-semibold mt-1">{additionalStorage}GB</div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Usage Breakdown */}
      <Card>
        <CardContent className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">Consumo por categoria</h3>
            <span className="text-sm text-muted-foreground">
              {usedStorage.toFixed(3)}GB / {totalStorage}GB
            </span>
          </div>

          {/* Stacked progress bar */}
          <div className="w-full h-4 bg-muted rounded-full overflow-hidden flex">
            {categories.map(cat => {
              const width = (cat.size / totalStorage) * 100;
              return (
                <div
                  key={cat.name}
                  className={`${cat.color} h-full transition-all`}
                  style={{ width: `${width}%` }}
                />
              );
            })}
          </div>

          {/* Category List */}
          <div className="space-y-3 mt-4">
            {categories.map(cat => {
              const Icon = cat.icon;
              const percentage = totalStorage > 0 ? (cat.size / usedStorage) * 100 : 0;
              return (
                <div key={cat.name} className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className={`w-3 h-3 rounded-full ${cat.color}`} />
                    <Icon className={`w-4 h-4 ${cat.bgColor}`} />
                    <span className="font-medium">{cat.name}</span>
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {cat.size.toFixed(3)} GB - {percentage.toFixed(0)}%
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground text-center">
        Em breve você poderá gerenciar o armazenamento e efetuar a limpeza.
      </p>
    </div>
  );
}
