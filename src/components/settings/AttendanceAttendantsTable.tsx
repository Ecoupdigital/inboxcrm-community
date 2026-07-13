/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import { useAttendanceSettings, AttendantRow } from '@/hooks/useAttendanceSettings';
import { useChannels } from '@/hooks/useChannels';
import { ChannelMultiSelect } from './ChannelMultiSelect';

export function AttendanceAttendantsTable() {
  const { attendants, attendantsLoading, updateAttendant } = useAttendanceSettings();
  const { channels } = useChannels();
  const { toast } = useToast();

  // Canal types disponiveis na org (ex: 'whatsapp', 'ig')
  const channelTypes = Array.from(new Set((channels || []).map((c) => c.type)));

  const handleChange = async (
    m: AttendantRow,
    patch: Partial<
      Pick<AttendantRow, 'is_attendant' | 'max_concurrent_chats' | 'attendant_channels'>
    >
  ) => {
    try {
      await updateAttendant({ membership_id: m.membership_id, patch });
    } catch (e: any) {
      toast({ title: 'Erro ao salvar', description: e.message, variant: 'destructive' });
    }
  };

  if (attendantsLoading) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-4 w-64" />
        </CardHeader>
        <CardContent className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Atendentes</CardTitle>
        <CardDescription>
          Configure quais usuarios recebem conversas atribuidas, seus limites e canais. Edicoes
          salvam ao alterar.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Usuario</TableHead>
              <TableHead>Atendente?</TableHead>
              <TableHead>Limite simultaneo</TableHead>
              <TableHead>Canais</TableHead>
              <TableHead>Disponivel</TableHead>
              <TableHead>Carga atual</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {attendants.map((m) => (
              <TableRow key={m.membership_id}>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Avatar className="h-8 w-8">
                      {m.user_avatar && <AvatarImage src={m.user_avatar} alt={m.user_name} />}
                      <AvatarFallback className="text-xs">
                        {m.user_name.slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <div className="text-sm font-medium">{m.user_name}</div>
                      <div className="text-xs text-muted-foreground capitalize">{m.role}</div>
                    </div>
                  </div>
                </TableCell>

                <TableCell>
                  <Switch
                    checked={m.is_attendant}
                    onCheckedChange={(v) => handleChange(m, { is_attendant: v })}
                  />
                </TableCell>

                <TableCell>
                  {m.is_attendant ? (
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={m.max_concurrent_chats}
                      onChange={(e) =>
                        handleChange(m, {
                          max_concurrent_chats: Math.max(
                            1,
                            Math.min(50, parseInt(e.target.value || '5', 10))
                          ),
                        })
                      }
                      className="w-16 px-2 py-1 border rounded text-sm bg-background"
                    />
                  ) : (
                    <span className="text-muted-foreground">-</span>
                  )}
                </TableCell>

                <TableCell>
                  {m.is_attendant ? (
                    <ChannelMultiSelect
                      options={channelTypes}
                      value={m.attendant_channels}
                      onChange={(v) => handleChange(m, { attendant_channels: v })}
                      emptyLabel="Todos"
                    />
                  ) : (
                    <span className="text-muted-foreground">-</span>
                  )}
                </TableCell>

                <TableCell>
                  <Badge
                    variant={m.is_available ? 'default' : 'secondary'}
                    className={m.is_available ? 'bg-green-500 hover:bg-green-600' : ''}
                  >
                    {m.is_available ? 'Disponivel' : 'Indisponivel'}
                  </Badge>
                </TableCell>

                <TableCell>
                  <span
                    className={`text-sm font-mono ${
                      m.is_attendant && m.current_load >= m.max_concurrent_chats
                        ? 'text-red-500 font-bold'
                        : ''
                    }`}
                  >
                    {m.current_load}/{m.max_concurrent_chats}
                  </span>
                </TableCell>
              </TableRow>
            ))}

            {attendants.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="text-center text-muted-foreground py-8 font-mono text-sm"
                >
                  // nenhum membro na organizacao
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
