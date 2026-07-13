import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Bookmark, Loader2 } from 'lucide-react';
import { useConversationViews } from '@/hooks/useConversationViews';
import { ConversationFilter, ConversationSort } from '@/components/inbox/UnifiedFilters';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';

interface SaveViewDialogProps {
  currentFilters: ConversationFilter;
  currentSort: ConversationSort;
}

export function SaveViewDialog({ currentFilters, currentSort }: SaveViewDialogProps) {
  const [open, setOpen] = useState(false);
  const [viewName, setViewName] = useState('');
  const [isShared, setIsShared] = useState(false);
  const [saving, setSaving] = useState(false);
  const { createView } = useConversationViews();
  const { currentOrganization } = useOrganizationContext();
  const { user } = useAuth();
  const { toast } = useToast();

  const handleSave = async () => {
    if (!viewName.trim()) {
      toast({ title: 'nome obrigatorio', variant: 'destructive' });
      return;
    }

    if (!currentOrganization?.id || !user?.id) return;

    setSaving(true);
    try {
      await createView({
        org_id: currentOrganization.id,
        user_id: isShared ? null : user.id,
        name: viewName.trim(),
        filters: currentFilters as unknown as Record<string, unknown>,
        sort_field: currentSort.field || 'last_message_at',
        sort_direction: currentSort.direction || 'desc',
        visibility: isShared ? 'shared' : 'personal',
        position: 0,
        icon: null,
        is_active: true,
      });
      setOpen(false);
      setViewName('');
      setIsShared(false);
    } catch (err) {
      toast({ title: 'erro ao salvar view', description: String(err), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          title="salvar filtros como view"
          aria-label="salvar filtros como view"
          className="h-9 w-9 p-0"
        >
          <Bookmark className="w-4 h-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle>salvar view</DialogTitle>
          <DialogDescription className="text-xs">
            salvar os filtros atuais como uma aba rapida na lista de conversas.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="view-name" className="text-sm">
              nome da view
            </Label>
            <Input
              id="view-name"
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              placeholder="ex: urgentes sem resposta"
              disabled={saving}
              autoFocus
              className="text-sm"
              onKeyDown={(e) => e.key === 'Enter' && handleSave()}
            />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="view-shared" className="text-sm">
              compartilhar com equipe
            </Label>
            <Switch
              id="view-shared"
              checked={isShared}
              onCheckedChange={setIsShared}
              disabled={saving}
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setOpen(false)}
            disabled={saving}
          >
            cancelar
          </Button>
          <Button
            size="sm"
            onClick={handleSave}
            disabled={saving || !viewName.trim()}
          >
            {saving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                salvando...
              </>
            ) : (
              'salvar'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
