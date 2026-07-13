/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Loader2,
  CheckCircle,
  XCircle,
  Clock,
  Zap,
  AlertCircle,
} from 'lucide-react';
import { type Boost, type BoostLead } from '@/hooks/useBoosts';

interface BoostDetailDialogProps {
  boost: Boost;
  open: boolean;
  onClose: () => void;
  getBoostLeads: (boostId: string) => Promise<BoostLead[]>;
}

const leadStatusConfig: Record<string, { label: string; color: string; icon: React.ComponentType<any> }> = {
  pending: { label: 'Pendente', color: 'bg-gray-100 text-gray-700', icon: Clock },
  processing: { label: 'Processando', color: 'bg-blue-100 text-blue-700', icon: Loader2 },
  success: { label: 'Sucesso', color: 'bg-green-100 text-green-700', icon: CheckCircle },
  failed: { label: 'Falhou', color: 'bg-red-100 text-red-700', icon: XCircle },
  skipped: { label: 'Ignorado', color: 'bg-yellow-100 text-yellow-700', icon: AlertCircle },
};

export function BoostDetailDialog({ boost, open, onClose, getBoostLeads }: BoostDetailDialogProps) {
  const [leads, setLeads] = useState<BoostLead[]>([]);
  const [loadingLeads, setLoadingLeads] = useState(true);

  useEffect(() => {
    if (open && boost.id) {
      setLoadingLeads(true);
      getBoostLeads(boost.id).then(data => {
        setLeads(data);
        setLoadingLeads(false);
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, boost.id]);

  const progress = boost.total_leads > 0 ? (boost.processed_leads / boost.total_leads) * 100 : 0;

  const formatDate = (date: string | null) => {
    if (!date) return '-';
    return new Date(date).toLocaleString('pt-BR');
  };

  return (
    <Dialog open={open} onOpenChange={() => onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Zap className="w-5 h-5 text-primary" />
            {boost.name}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-6">
          {/* Summary */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-muted/50 rounded-lg p-3 text-center">
              <div className="text-2xl font-semibold">{boost.total_leads}</div>
              <div className="text-xs text-muted-foreground">Total</div>
            </div>
            <div className="bg-green-50 rounded-lg p-3 text-center">
              <div className="text-2xl font-semibold text-green-600">{boost.successful_leads}</div>
              <div className="text-xs text-muted-foreground">Sucesso</div>
            </div>
            <div className="bg-red-50 rounded-lg p-3 text-center">
              <div className="text-2xl font-semibold text-red-600">{boost.failed_leads}</div>
              <div className="text-xs text-muted-foreground">Falhas</div>
            </div>
            <div className="bg-blue-50 rounded-lg p-3 text-center">
              <div className="text-2xl font-semibold text-blue-600">{boost.processed_leads}</div>
              <div className="text-xs text-muted-foreground">Processados</div>
            </div>
          </div>

          {/* Progress */}
          <div>
            <div className="flex items-center justify-between text-sm mb-1">
              <span className="text-muted-foreground">Progresso</span>
              <span className="font-medium">{progress.toFixed(0)}%</span>
            </div>
            <Progress value={progress} className="h-2" />
          </div>

          {/* Info */}
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <span className="text-muted-foreground">Automação:</span>
              <span className="ml-2 font-medium">{boost.automation_name || '-'}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Status:</span>
              <Badge variant="secondary" className="ml-2">{boost.status}</Badge>
            </div>
            <div>
              <span className="text-muted-foreground">Iniciado:</span>
              <span className="ml-2">{formatDate(boost.started_at)}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Concluído:</span>
              <span className="ml-2">{formatDate(boost.completed_at)}</span>
            </div>
          </div>

          {/* Leads Table */}
          <div>
            <h4 className="font-semibold mb-2">Leads ({leads.length})</h4>
            {loadingLeads ? (
              <div className="flex justify-center py-8">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            ) : (
              <ScrollArea className="h-[300px] border rounded-lg">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Lead</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Processado em</TableHead>
                      <TableHead>Erro</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {leads.map(lead => {
                      const statusCfg = leadStatusConfig[lead.status] || leadStatusConfig.pending;
                      const StatusIcon = statusCfg.icon;
                      return (
                        <TableRow key={lead.id}>
                          <TableCell>
                            <div>
                              <div className="font-medium">{lead.contact_name || 'Sem nome'}</div>
                              {lead.contact_phone && (
                                <div className="text-xs text-muted-foreground">{lead.contact_phone}</div>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary" className={statusCfg.color}>
                              <StatusIcon className="w-3 h-3 mr-1" />
                              {statusCfg.label}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {formatDate(lead.processed_at)}
                          </TableCell>
                          <TableCell className="text-sm text-red-500 max-w-[200px] truncate">
                            {lead.error_message || '-'}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {leads.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                          Nenhum lead encontrado
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </ScrollArea>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
