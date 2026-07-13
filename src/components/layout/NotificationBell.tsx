import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Popover, PopoverContent, PopoverTrigger,
} from '@/components/ui/popover';
import { useInAppNotifications } from '@/hooks/useInAppNotifications';

/**
 * Fase 76-03: sino de notificações na topbar. Mostra o contador de mensagens novas
 * não-vistas; ao abrir, zera e lista as últimas. Pede permissão de Notification.
 */
export function NotificationBell() {
  const navigate = useNavigate();
  const { items, unseen, markSeen, requestPermission } = useInAppNotifications();

  return (
    <Popover onOpenChange={(open) => { if (open) { markSeen(); requestPermission(); } }}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative h-9 w-9" aria-label="Notificações">
          <Bell className="h-5 w-5" />
          {unseen > 0 && (
            <Badge className="absolute -top-1 -right-1 h-5 min-w-5 px-1 flex items-center justify-center text-[10px] tabular-nums">
              {unseen > 9 ? '9+' : unseen}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="end">
        <div className="border-b px-3 py-2 text-sm font-semibold">Notificações</div>
        <div className="max-h-80 overflow-auto">
          {items.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-muted-foreground">Sem novas mensagens.</div>
          ) : (
            items.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => navigate(`/app/inbox?conversation=${n.conversationId}`)}
                className="w-full text-left px-3 py-2 border-b hover:bg-muted/50 transition-colors"
              >
                <div className="text-sm truncate">{n.body}</div>
                <div className="text-xs text-muted-foreground">
                  {new Date(n.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                </div>
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
