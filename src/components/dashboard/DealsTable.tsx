import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Skeleton } from '@/components/ui/skeleton';
import { FileText } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { RecentDeal } from '@/hooks/useDashboardChartData';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';

interface DealsTableProps {
  deals: RecentDeal[];
  loading?: boolean;
  formatCurrency: (value: number) => string;
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .map(w => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

function StageProgress({ position, total }: { position: number; total: number }) {
  return (
    <div className="flex items-center gap-1" role="progressbar" aria-valuenow={position} aria-valuemax={total} aria-label={`Progresso do deal: etapa ${position} de ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <div
          key={i}
          className={cn(
            'w-2 h-2 rounded-full transition-colors',
            i < position ? 'bg-primary' : 'bg-muted',
          )}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

export function DealsTable({ deals, loading, formatCurrency }: DealsTableProps) {
  if (loading) {
    return <DealsTableSkeleton />;
  }

  return (
    <Card variant="hud">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
          negócios recentes
        </CardTitle>
      </CardHeader>
      <CardContent>
        {deals.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <FileText className="w-10 h-10 mb-3 opacity-40" aria-hidden="true" />
            <p className="text-sm font-mono">// nenhum negócio no período</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Lead</TableHead>
                  <TableHead className="hidden md:table-cell">Valor</TableHead>
                  <TableHead className="hidden lg:table-cell">Atendente</TableHead>
                  <TableHead>Etapa</TableHead>
                  <TableHead className="hidden sm:table-cell">Dados</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deals.map(deal => (
                  <TableRow key={deal.id} className="group">
                    <TableCell>
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar className="w-8 h-8 flex-shrink-0">
                          <AvatarFallback className="text-xs bg-primary/10 text-primary-accessible">
                            {getInitials(deal.contactName)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground truncate max-w-[140px] md:max-w-[200px]">
                            {deal.contactName}
                          </p>
                          <p className="text-xs text-muted-foreground truncate max-w-[140px] md:max-w-[200px]">
                            {deal.title}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <span className="text-sm font-semibold text-foreground font-mono tabular-nums">
                        {formatCurrency(deal.value)}
                      </span>
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <span className="text-sm text-muted-foreground">{deal.assigneeName}</span>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">{deal.stageName}</span>
                        <StageProgress position={deal.stagePosition} total={deal.totalStages} />
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <div className="flex flex-col gap-0.5">
                        <span className={cn(
                          "badge-uppercase w-fit",
                          deal.isOpen ? "bg-primary/10 text-primary-accessible" : "bg-muted text-muted-foreground"
                        )}>
                          {deal.isOpen ? 'EM ABERTO' : 'FECHADO'}
                        </span>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          {formatDistanceToNow(new Date(deal.createdAt), {
                            addSuffix: true,
                            locale: ptBR,
                          })}
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DealsTableSkeleton() {
  return (
    <Card variant="hud">
      <CardHeader className="pb-2">
        <Skeleton className="h-4 w-40" />
      </CardHeader>
      <CardContent>
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="w-8 h-8 rounded-full flex-shrink-0" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-16 hidden md:block" />
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
