/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Phone,
  Calendar,
  Mail,
  MessageSquare,
  FileText,
  MoreHorizontal,
  Plus,
  Loader2,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useOrganizationContext } from "@/contexts/OrganizationContext";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";

interface Interaction {
  id: string;
  interaction_type: 'call' | 'meeting' | 'note' | 'email' | 'whatsapp' | 'other';
  title: string | null;
  notes: string;
  occurred_at: string;
  created_at: string;
  metadata: any;
}

interface ContactInteractionsTimelineProps {
  contactId: string;
}

export function ContactInteractionsTimeline({ contactId }: ContactInteractionsTimelineProps) {
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newInteraction, setNewInteraction] = useState({
    interaction_type: "note" as const,
    title: "",
    notes: "",
    occurred_at: "",
  });

  useEffect(() => {
    if (contactId && currentOrganization?.id) {
      fetchInteractions();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactId, currentOrganization]);

  const fetchInteractions = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('interactions_crmecoup')
        .select('*')
        .eq('contact_id', contactId)
        .eq('org_id', currentOrganization!.id)
        .order('occurred_at', { ascending: false });

      if (error) throw error;
      setInteractions((data || []) as unknown as Interaction[]);
    } catch (error: any) {
      console.error('Error fetching interactions:', error);
      toast({
        title: "Erro ao carregar interações",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const createInteraction = async () => {
    if (!newInteraction.notes.trim()) {
      toast({
        title: "Notas obrigatórias",
        description: "Por favor, insira as notas da interação",
        variant: "destructive",
      });
      return;
    }

    try {
      setCreating(true);
      const { error } = await supabase
        .from('interactions_crmecoup')
        .insert({
          org_id: currentOrganization!.id,
          contact_id: contactId,
          interaction_type: newInteraction.interaction_type,
          title: newInteraction.title || null,
          notes: newInteraction.notes,
          occurred_at: newInteraction.occurred_at || new Date().toISOString(),
        });

      if (error) throw error;

      toast({
        title: "Interação registrada",
        description: "Interação adicionada ao histórico do contato",
      });

      setIsCreateDialogOpen(false);
      setNewInteraction({
        interaction_type: "note",
        title: "",
        notes: "",
        occurred_at: "",
      });
      fetchInteractions();
    } catch (error: any) {
      console.error('Error creating interaction:', error);
      toast({
        title: "Erro ao registrar interação",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setCreating(false);
    }
  };

  const getInteractionIcon = (type: string) => {
    const icons = {
      call: Phone,
      meeting: Calendar,
      email: Mail,
      whatsapp: MessageSquare,
      note: FileText,
      other: MoreHorizontal,
    };
    const Icon = icons[type as keyof typeof icons] || icons.other;
    return <Icon className="h-4 w-4" />;
  };

  const getInteractionBadge = (type: string) => {
    const config: Record<string, { variant: any; label: string }> = {
      call: { variant: "default", label: "Ligação" },
      meeting: { variant: "secondary", label: "Reunião" },
      email: { variant: "outline", label: "Email" },
      whatsapp: { variant: "default", label: "WhatsApp" },
      note: { variant: "secondary", label: "Nota" },
      other: { variant: "outline", label: "Outro" },
    };
    const item = config[type] || config.other;
    return (
      <Badge variant={item.variant as any} className="gap-1">
        {getInteractionIcon(type)}
        {item.label}
      </Badge>
    );
  };

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Histórico de Interações</CardTitle>
              <CardDescription>
                Todas as interações registradas com este contato
              </CardDescription>
            </div>
            <Button onClick={() => setIsCreateDialogOpen(true)} size="sm">
              <Plus className="h-4 w-4 mr-2" />
              Adicionar
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : interactions.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>Nenhuma interação registrada</p>
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => setIsCreateDialogOpen(true)}
              >
                <Plus className="h-4 w-4 mr-2" />
                Registrar primeira interação
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              {interactions.map((interaction) => (
                <div
                  key={interaction.id}
                  className="relative pl-6 pb-4 border-l-2 border-muted last:border-transparent"
                >
                  <div className="absolute left-0 top-0 -translate-x-1/2 bg-background p-1">
                    <div className="bg-primary rounded-full p-1.5 text-primary-foreground">
                      {getInteractionIcon(interaction.interaction_type)}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1 flex-1">
                        <div className="flex items-center gap-2">
                          {getInteractionBadge(interaction.interaction_type)}
                          <span className="text-sm text-muted-foreground">
                            {format(
                              parseISO(interaction.occurred_at),
                              "dd/MM/yyyy 'às' HH:mm",
                              { locale: ptBR }
                            )}
                          </span>
                        </div>
                        {interaction.title && (
                          <h4 className="font-semibold">{interaction.title}</h4>
                        )}
                        <p className="text-sm text-muted-foreground">
                          {interaction.notes}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create Interaction Dialog */}
      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Registrar Interação</DialogTitle>
            <DialogDescription>
              Adicione uma nova interação ao histórico do contato
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Tipo de Interação *</Label>
              <Select
                value={newInteraction.interaction_type}
                onValueChange={(value: any) =>
                  setNewInteraction({ ...newInteraction, interaction_type: value })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="call">📞 Ligação</SelectItem>
                  <SelectItem value="meeting">📅 Reunião</SelectItem>
                  <SelectItem value="email">📧 Email</SelectItem>
                  <SelectItem value="whatsapp">💬 WhatsApp</SelectItem>
                  <SelectItem value="note">📝 Nota</SelectItem>
                  <SelectItem value="other">🔹 Outro</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Título (opcional)</Label>
              <Input
                placeholder="Ex: Ligação sobre proposta comercial"
                value={newInteraction.title}
                onChange={(e) =>
                  setNewInteraction({ ...newInteraction, title: e.target.value })
                }
              />
            </div>
            <div>
              <Label>Notas *</Label>
              <Textarea
                placeholder="Descreva o que aconteceu nesta interação..."
                value={newInteraction.notes}
                onChange={(e) =>
                  setNewInteraction({ ...newInteraction, notes: e.target.value })
                }
                rows={4}
              />
            </div>
            <div>
              <Label>Data e Hora</Label>
              <Input
                type="datetime-local"
                value={newInteraction.occurred_at}
                onChange={(e) =>
                  setNewInteraction({ ...newInteraction, occurred_at: e.target.value })
                }
              />
              <p className="text-xs text-muted-foreground mt-1">
                Deixe vazio para usar data/hora atual
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsCreateDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={createInteraction} disabled={creating}>
              {creating ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Registrando...
                </>
              ) : (
                "Registrar Interação"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
