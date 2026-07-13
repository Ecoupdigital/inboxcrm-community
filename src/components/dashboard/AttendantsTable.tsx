import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Skeleton } from '@/components/ui/skeleton';
import { UserCheck } from 'lucide-react';
import type { AttendantDealStats } from '@/hooks/useDashboardChartData';

interface AttendantsTableProps {
  attendants: AttendantDealStats[];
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

export function AttendantsTable({ attendants, loading, formatCurrency }: AttendantsTableProps) {
  if (loading) {
    return <AttendantsTableSkeleton />;
  }

  return (
    <Card variant="hud">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
          atendentes com mais negócios
        </CardTitle>
      </CardHeader>
      <CardContent>
        {attendants.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <UserCheck className="w-10 h-10 mb-3 opacity-40" aria-hidden="true" />
            <p className="text-sm font-mono">// nenhum atendente no período</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>atendente</TableHead>
                  <TableHead className="text-center">negócios</TableHead>
                  <TableHead className="text-right hidden sm:table-cell">ticket médio</TableHead>
                  <TableHead className="text-right">total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {attendants.map((att) => (
                  <TableRow key={att.userId}>
                    <TableCell>
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar className="w-8 h-8 flex-shrink-0">
                          <AvatarFallback className="text-xs bg-primary/10 text-primary-accessible">
                            {getInitials(att.name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground truncate max-w-[120px] md:max-w-[180px]">
                            {att.name}
                          </p>
                          <p className="text-xs text-muted-foreground truncate max-w-[120px] md:max-w-[180px] font-mono">
                            {att.email}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-center">
                      <span className="text-sm font-semibold text-foreground font-mono tabular-nums">
                        {att.dealsCount}
                      </span>
                    </TableCell>
                    <TableCell className="text-right hidden sm:table-cell">
                      <span className="text-sm text-muted-foreground font-mono tabular-nums">
                        {formatCurrency(att.averageTicket)}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <span className="text-sm font-semibold text-foreground font-mono tabular-nums">
                        {formatCurrency(att.totalValue)}
                      </span>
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

function AttendantsTableSkeleton() {
  return (
    <Card variant="hud">
      <CardHeader className="pb-2">
        <Skeleton className="h-4 w-52" />
      </CardHeader>
      <CardContent>
        <div className="space-y-3">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="w-8 h-8 rounded-full flex-shrink-0" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
