/**
 * MergeContactsDialog — UI de merge de contatos duplicados.
 * Fase 72-05 Tarefa 2
 *
 * Fluxo:
 *  1. Buscar contato duplicado (candidato B) via useContactsSearch
 *  2. Painel comparativo A (mantido) vs B (removido)
 *  3. Confirmar merge → RPC merge_contacts (72-01)
 *  4. FKs reapontam para A; B é removido; caches invalidados
 */
import { useState, useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  User,
  Search,
  ArrowRight,
  Trash2,
  CheckCircle2,
  Loader2,
  AlertTriangle,
  Phone,
  Mail,
  Building,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useContactsSearch } from "@/hooks/useContactsSearch";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useQuery } from "@tanstack/react-query";
import { Contact } from "@/hooks/useContacts";

interface MergeContactsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Contato principal que SERÁ MANTIDO (A) */
  primaryContact: Contact;
  orgId: string;
  onMerged?: () => void;
}

function ContactInfoCard({
  contact,
  label,
  variant,
}: {
  contact: Contact;
  label: string;
  variant: "keep" | "remove";
}) {
  const attrs = contact.attributes_json || {};
  return (
    <div
      className={`rounded-lg border p-4 space-y-3 ${
        variant === "keep"
          ? "border-primary/40 bg-primary/5"
          : "border-destructive/30 bg-destructive/5"
      }`}
    >
      <div className="flex items-center gap-2">
        <div
          className={`h-8 w-8 rounded-full flex items-center justify-center shrink-0 ${
            variant === "keep" ? "bg-primary/20" : "bg-destructive/20"
          }`}
        >
          {variant === "keep" ? (
            <CheckCircle2 className="h-4 w-4 text-primary" />
          ) : (
            <Trash2 className="h-4 w-4 text-destructive" />
          )}
        </div>
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
            {label}
          </p>
          <p className="font-semibold truncate">{contact.name || "Sem nome"}</p>
        </div>
      </div>
      <Separator />
      <div className="space-y-1.5 text-sm">
        {contact.email && (
          <div className="flex items-center gap-2 min-w-0">
            <Mail className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span className="truncate text-muted-foreground">{contact.email}</span>
          </div>
        )}
        {contact.phone && (
          <div className="flex items-center gap-2">
            <Phone className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span className="font-mono text-muted-foreground">{contact.phone}</span>
          </div>
        )}
        {attrs.company && (
          <div className="flex items-center gap-2">
            <Building className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span className="text-muted-foreground">{attrs.company}</span>
          </div>
        )}
        {!contact.email && !contact.phone && !attrs.company && (
          <p className="text-xs text-muted-foreground italic">sem dados adicionais</p>
        )}
      </div>
    </div>
  );
}

function ContactCountBadges({ contactId }: { contactId: string }) {
  const { data } = useQuery({
    queryKey: ["merge-counts", contactId],
    enabled: !!contactId,
    staleTime: 30_000,
    queryFn: async () => {
      const [convs, dls] = await Promise.all([
        supabase
          .from("conversations_crmecoup")
          .select("id", { count: "exact", head: true })
          .eq("contact_id", contactId),
        supabase
          .from("deals_crmecoup")
          .select("id", { count: "exact", head: true })
          .eq("contact_id", contactId),
      ]);
      return { conversations: convs.count ?? 0, deals: dls.count ?? 0 };
    },
  });

  if (!data) return null;

  return (
    <div className="flex gap-1.5 flex-wrap mt-1">
      <Badge variant="outline" className="text-xs font-mono">
        {data.conversations} conv.
      </Badge>
      <Badge variant="outline" className="text-xs font-mono">
        {data.deals} deals
      </Badge>
    </div>
  );
}

export function MergeContactsDialog({
  open,
  onOpenChange,
  primaryContact,
  orgId,
  onMerged,
}: MergeContactsDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebouncedValue(searchTerm, 300);
  const [selectedCandidate, setSelectedCandidate] = useState<Contact | null>(null);
  const [merging, setMerging] = useState(false);
  const [step, setStep] = useState<"search" | "confirm">("search");

  const searchParams = useMemo(
    () => ({
      search: debouncedSearch,
      page: 1,
      pageSize: 10,
    }),
    [debouncedSearch]
  );

  const { data: searchResult, isLoading: searchLoading } = useContactsSearch(
    open && step === "search" ? searchParams : { search: "", page: 1, pageSize: 0 }
  );

  // Excluir o próprio contato primário da lista de candidatos
  const candidates = useMemo(
    () => (searchResult?.rows || []).filter((c) => c.id !== primaryContact.id),
    [searchResult?.rows, primaryContact.id]
  );

  const handleSelectCandidate = (c: Contact) => {
    setSelectedCandidate(c);
    setStep("confirm");
  };

  const handleBack = () => {
    setStep("search");
    setSelectedCandidate(null);
  };

  const handleMerge = async () => {
    if (!selectedCandidate || !orgId) return;
    setMerging(true);
    try {
      const { error } = await supabase.rpc("merge_contacts", {
        p_org_id: orgId,
        p_keep_id: primaryContact.id,
        p_remove_id: selectedCandidate.id,
      });

      if (error) {
        throw error;
      }

      // Invalidar todos os caches relevantes
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["contacts"] }),
        queryClient.invalidateQueries({ queryKey: ["contacts-search"] }),
        queryClient.invalidateQueries({ queryKey: ["deals"] }),
        queryClient.invalidateQueries({ queryKey: ["conversations"] }),
        queryClient.invalidateQueries({ queryKey: ["contact-tags"] }),
        queryClient.invalidateQueries({ queryKey: ["contact", primaryContact.id] }),
        queryClient.invalidateQueries({ queryKey: ["contact-conversations", primaryContact.id] }),
      ]);

      toast({
        title: "Contatos mesclados",
        description: `"${selectedCandidate.name || "Duplicado"}" foi mesclado em "${primaryContact.name || "Contato"}" e removido.`,
      });

      onMerged?.();
    } catch (e: unknown) {
      toast({
        title: "Erro ao mesclar",
        description: e instanceof Error ? e.message : "Não foi possível mesclar os contatos. Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setMerging(false);
    }
  };

  const handleClose = useCallback(() => {
    if (!merging) {
      setStep("search");
      setSearchTerm("");
      setSelectedCandidate(null);
      onOpenChange(false);
    }
  }, [merging, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <User className="h-5 w-5 text-muted-foreground" />
            Mesclar contato duplicado
          </DialogTitle>
          <DialogDescription>
            {step === "search"
              ? "Busque o contato duplicado que será mesclado com o atual e removido."
              : "Confirme a mesclagem. Esta ação não pode ser desfeita."}
          </DialogDescription>
        </DialogHeader>

        {step === "search" && (
          <div className="space-y-4">
            {/* Contato mantido (referência) */}
            <div className="rounded-lg border p-3 bg-muted/30">
              <p className="text-xs text-muted-foreground mb-1 uppercase tracking-wide font-medium">
                Contato principal (mantido)
              </p>
              <p className="font-semibold">{primaryContact.name || "Sem nome"}</p>
              {primaryContact.email && (
                <p className="text-xs text-muted-foreground">{primaryContact.email}</p>
              )}
              {primaryContact.phone && (
                <p className="text-xs text-muted-foreground font-mono">{primaryContact.phone}</p>
              )}
            </div>

            {/* Busca de duplicado */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                autoFocus
                className="pl-9"
                placeholder="Buscar duplicado por nome, email ou telefone..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>

            {searchTerm.length < 2 ? (
              <p className="text-sm text-muted-foreground text-center py-4">
                Digite ao menos 2 caracteres para buscar.
              </p>
            ) : searchLoading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">
                Nenhum candidato encontrado para "{searchTerm}".
              </p>
            ) : (
              <ScrollArea className="max-h-64">
                <div className="space-y-1.5 pr-1">
                  {candidates.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="w-full text-left rounded-md border p-3 hover:bg-muted/50 transition-colors flex items-start justify-between gap-2 group"
                      onClick={() => handleSelectCandidate(c)}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-medium truncate">
                          {c.name || "Sem nome"}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {[c.email, c.phone].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <Badge
                        variant="outline"
                        className="text-xs shrink-0 group-hover:border-primary group-hover:text-primary transition-colors"
                      >
                        Selecionar
                      </Badge>
                    </button>
                  ))}
                </div>
              </ScrollArea>
            )}
          </div>
        )}

        {step === "confirm" && selectedCandidate && (
          <div className="space-y-4">
            {/* Aviso */}
            <div className="flex items-start gap-2 rounded-md bg-amber-500/10 border border-amber-500/20 p-3 text-sm">
              <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
              <span className="text-amber-700 dark:text-amber-400">
                <strong>A</strong> será mantido. <strong>B</strong> será removido. Conversas, deals,
                atividades, interações e tags de <strong>B</strong> passam para <strong>A</strong>.
                Esta ação não pode ser desfeita.
              </span>
            </div>

            {/* Comparativo */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <ContactInfoCard
                  contact={primaryContact}
                  label="A — Mantido"
                  variant="keep"
                />
                <ContactCountBadges contactId={primaryContact.id} />
              </div>
              <div className="relative">
                <div className="absolute -left-2 top-1/2 -translate-y-1/2 z-10 hidden sm:flex h-6 w-6 items-center justify-center bg-background border rounded-full shadow-sm">
                  <ArrowRight className="h-3 w-3 text-muted-foreground" />
                </div>
                <ContactInfoCard
                  contact={selectedCandidate}
                  label="B — Removido"
                  variant="remove"
                />
                <ContactCountBadges contactId={selectedCandidate.id} />
              </div>
            </div>

            <p className="text-xs text-muted-foreground text-center">
              Os dados de A serão preservados. Os dados exclusivos de B (campo vazio em A) serão copiados.
            </p>
          </div>
        )}

        <DialogFooter className="gap-2">
          {step === "confirm" && (
            <Button variant="outline" onClick={handleBack} disabled={merging}>
              Voltar
            </Button>
          )}
          <Button variant="outline" onClick={handleClose} disabled={merging}>
            Cancelar
          </Button>
          {step === "confirm" && (
            <Button
              variant="destructive"
              onClick={handleMerge}
              disabled={merging || !selectedCandidate}
            >
              {merging ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Mesclando...
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4 mr-2" />
                  Mesclar e remover B
                </>
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
