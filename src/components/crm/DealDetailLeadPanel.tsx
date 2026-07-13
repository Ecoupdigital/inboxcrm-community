import { useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Edit,
  Plus,
  X,
  User,
  ChevronDown,
  ChevronUp,
  Save,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { DealDetail, DealTag } from "@/hooks/useDealDetail";

interface DealDetailLeadPanelProps {
  deal: DealDetail | null;
  tags: DealTag[];
  allTags: DealTag[];
  loading: boolean;
  saving: boolean;
  onUpdateContact: (updates: Record<string, unknown>) => Promise<void>;
  onAddTag: (tagId: string) => Promise<void>;
  onRemoveTag: (tagId: string) => Promise<void>;
  onShowToast: (title: string, description?: string, variant?: "default" | "destructive") => void;
}

export function DealDetailLeadPanel({
  deal,
  tags,
  allTags,
  loading,
  saving,
  onUpdateContact,
  onAddTag,
  onRemoveTag,
  onShowToast,
}: DealDetailLeadPanelProps) {
  const [notesExpanded, setNotesExpanded] = useState(true);
  const [editingNotes, setEditingNotes] = useState(false);
  const [notesValue, setNotesValue] = useState("");
  const [tagPopoverOpen, setTagPopoverOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({
    name: "",
    email: "",
    phone: "",
  });
  const [editingAddress, setEditingAddress] = useState(false);
  const [addressForm, setAddressForm] = useState({
    cep: "",
    street: "",
    number: "",
    complement: "",
    neighborhood: "",
    city: "",
    state: "",
  });

  const contact = deal?.contact;

  const getInitial = (name: string | null | undefined): string => {
    if (!name) return "?";
    return name.charAt(0).toUpperCase();
  };

  const getContactAttribute = (key: string): string => {
    const attrs = contact?.attributes_json as Record<string, unknown> | null;
    if (!attrs) return "";
    return (attrs[key] as string) || "";
  };

  const startEditingProfile = useCallback(() => {
    setProfileForm({
      name: contact?.name || "",
      email: contact?.email || "",
      phone: contact?.phone || "",
    });
    setEditingProfile(true);
  }, [contact]);

  const saveProfile = async () => {
    try {
      await onUpdateContact({
        name: profileForm.name || null,
        email: profileForm.email || null,
        phone: profileForm.phone || null,
      });
      setEditingProfile(false);
      onShowToast("Perfil atualizado", "Dados do contato salvos com sucesso.");
    } catch (err) {
      onShowToast(
        "Erro ao salvar",
        err instanceof Error ? err.message : "Tente novamente.",
        "destructive"
      );
    }
  };

  const startEditingAddress = useCallback(() => {
    const attrs = contact?.attributes_json as Record<string, unknown> | null;
    setAddressForm({
      cep: (attrs?.cep as string) || "",
      street: (attrs?.street as string) || "",
      number: (attrs?.number as string) || "",
      complement: (attrs?.complement as string) || "",
      neighborhood: (attrs?.neighborhood as string) || "",
      city: (attrs?.city as string) || "",
      state: (attrs?.state as string) || "",
    });
    setEditingAddress(true);
  }, [contact]);

  const saveAddress = async () => {
    try {
      const currentAttrs = (contact?.attributes_json as Record<string, unknown>) || {};
      await onUpdateContact({
        attributes_json: {
          ...currentAttrs,
          ...addressForm,
        },
      });
      setEditingAddress(false);
      onShowToast("Endereço atualizado", "Endereço do contato salvo com sucesso.");
    } catch (err) {
      onShowToast(
        "Erro ao salvar",
        err instanceof Error ? err.message : "Tente novamente.",
        "destructive"
      );
    }
  };

  const saveNotes = async () => {
    try {
      const currentAttrs = (contact?.attributes_json as Record<string, unknown>) || {};
      await onUpdateContact({
        attributes_json: {
          ...currentAttrs,
          notes: notesValue,
        },
      });
      setEditingNotes(false);
      onShowToast("Notas salvas", "As notas foram atualizadas.");
    } catch (err) {
      onShowToast(
        "Erro ao salvar notas",
        err instanceof Error ? err.message : "Tente novamente.",
        "destructive"
      );
    }
  };

  const handleAddTag = async (tagId: string) => {
    try {
      await onAddTag(tagId);
      setTagPopoverOpen(false);
      onShowToast("Tag adicionada");
    } catch (err) {
      onShowToast(
        "Erro ao adicionar tag",
        err instanceof Error ? err.message : "Tente novamente.",
        "destructive"
      );
    }
  };

  const handleRemoveTag = async (tagId: string) => {
    try {
      await onRemoveTag(tagId);
      onShowToast("Tag removida");
    } catch (err) {
      onShowToast(
        "Erro ao remover tag",
        err instanceof Error ? err.message : "Tente novamente.",
        "destructive"
      );
    }
  };

  const availableTags = allTags.filter(t => !tags.some(dt => dt.id === t.id));

  // Loading state
  if (loading) {
    return (
      <div className="space-y-6 p-4 md:p-6">
        <div className="flex flex-col items-center gap-4">
          <Skeleton className="w-20 h-20 rounded-full" />
          <Skeleton className="h-6 w-40" />
        </div>
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!contact) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-muted-foreground p-6">
        <User className="w-12 h-12 mb-3 opacity-50" />
        <p className="text-sm">Contato não encontrado</p>
      </div>
    );
  }

  return (
    <div className="space-y-5 p-4 md:p-6 overflow-y-auto h-full">
      {/* Header: Avatar + Name */}
      <div className="flex flex-col items-center gap-3">
        <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center text-primary text-2xl font-semibold">
          {getInitial(contact.name)}
        </div>
        <div className="text-center">
          <h2 className="text-lg font-semibold text-foreground">
            {contact.name || "Sem nome"}
          </h2>
          {contact.email && (
            <p className="text-sm text-muted-foreground">{contact.email}</p>
          )}
        </div>
      </div>

      {/* Tags */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Tags
          </span>
          <Popover open={tagPopoverOpen} onOpenChange={setTagPopoverOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="sm" className="h-6 text-xs">
                <Plus className="w-3 h-3 mr-1" />
                Adicionar
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-56 p-2" align="end">
              {availableTags.length === 0 ? (
                <p className="text-xs text-muted-foreground p-2 text-center font-mono">
                  // nenhuma tag disponivel
                </p>
              ) : (
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {availableTags.map(tag => (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => handleAddTag(tag.id)}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm hover:bg-accent transition-colors text-left"
                    >
                      <div
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: tag.color || "#6b7280" }}
                      />
                      {tag.name}
                    </button>
                  ))}
                </div>
              )}
            </PopoverContent>
          </Popover>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {tags.length === 0 ? (
            <span className="text-xs text-muted-foreground font-mono">// nenhuma tag</span>
          ) : (
            tags.map(tag => (
              <Badge
                key={tag.id}
                variant="secondary"
                className="text-xs flex items-center gap-1 pr-1"
                style={{
                  backgroundColor: tag.color ? `${tag.color}20` : undefined,
                  borderColor: tag.color || undefined,
                  color: tag.color || undefined,
                }}
              >
                {tag.name}
                <button
                  type="button"
                  onClick={() => handleRemoveTag(tag.id)}
                  className="ml-0.5 hover:bg-accent rounded-full p-0.5"
                  aria-label={`Remover tag ${tag.name}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </Badge>
            ))
          )}
        </div>
      </div>

      <Separator />

      {/* Attendant */}
      <div className="space-y-1">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
          Atendente
        </span>
        <div className="flex items-center gap-2 text-sm">
          <User className="w-4 h-4 text-muted-foreground" />
          <span className="text-muted-foreground">
            {deal?.assignee_id ? deal.assignee_id : "Sem atendente"}
          </span>
        </div>
      </div>

      <Separator />

      {/* Notes */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setNotesExpanded(!notesExpanded)}
          className="flex items-center justify-between w-full text-left"
        >
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Notas
          </span>
          {notesExpanded ? (
            <ChevronUp className="w-4 h-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          )}
        </button>

        {notesExpanded && (
          <div>
            {editingNotes ? (
              <div className="space-y-2">
                <Textarea
                  value={notesValue}
                  onChange={e => setNotesValue(e.target.value)}
                  placeholder="Escreva suas notas aqui..."
                  rows={4}
                  className="text-sm"
                  autoFocus
                  disabled={saving}
                />
                <div className="flex justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setEditingNotes(false)}
                    disabled={saving}
                  >
                    Cancelar
                  </Button>
                  <Button size="sm" onClick={saveNotes} disabled={saving}>
                    {saving ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-1" />
                    ) : (
                      <Save className="w-4 h-4 mr-1" />
                    )}
                    Salvar
                  </Button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setNotesValue(getContactAttribute("notes"));
                  setEditingNotes(true);
                }}
                className="w-full text-left p-3 rounded-md border border-dashed border-border text-sm text-muted-foreground hover:border-primary/50 hover:bg-muted/30 transition-colors min-h-[60px]"
              >
                {getContactAttribute("notes") || "Clique para adicionar notas..."}
              </button>
            )}
          </div>
        )}
      </div>

      <Separator />

      {/* Tabs: Perfil | Endereço | Campos adicionais */}
      <Tabs defaultValue="profile" className="w-full">
        <TabsList className="grid w-full grid-cols-3 h-9">
          <TabsTrigger value="profile" className="text-xs">
            Perfil
          </TabsTrigger>
          <TabsTrigger value="address" className="text-xs">
            Endereço
          </TabsTrigger>
          <TabsTrigger value="custom" className="text-xs">
            Campos adicionais
          </TabsTrigger>
        </TabsList>

        {/* Profile tab */}
        <TabsContent value="profile" className="mt-4 space-y-3">
          {editingProfile ? (
            <div className="space-y-3">
              <div>
                <Label htmlFor="contact-name" className="text-xs">
                  Nome
                </Label>
                <Input
                  id="contact-name"
                  value={profileForm.name}
                  onChange={e =>
                    setProfileForm(p => ({ ...p, name: e.target.value }))
                  }
                  disabled={saving}
                  className="h-8"
                />
              </div>
              <div>
                <Label htmlFor="contact-email" className="text-xs">
                  E-mail
                </Label>
                <Input
                  id="contact-email"
                  type="email"
                  value={profileForm.email}
                  onChange={e =>
                    setProfileForm(p => ({ ...p, email: e.target.value }))
                  }
                  disabled={saving}
                  className="h-8"
                />
              </div>
              <div>
                <Label htmlFor="contact-phone" className="text-xs">
                  Telefone
                </Label>
                <Input
                  id="contact-phone"
                  value={profileForm.phone}
                  onChange={e =>
                    setProfileForm(p => ({ ...p, phone: e.target.value }))
                  }
                  disabled={saving}
                  className="h-8"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEditingProfile(false)}
                  disabled={saving}
                >
                  Cancelar
                </Button>
                <Button size="sm" onClick={saveProfile} disabled={saving}>
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-1" />
                  ) : (
                    <Save className="w-4 h-4 mr-1" />
                  )}
                  Salvar
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex justify-end">
                <Button variant="ghost" size="sm" onClick={startEditingProfile}>
                  <Edit className="w-3 h-3 mr-1" />
                  Editar
                </Button>
              </div>
              <ProfileField label="Nome" value={contact.name} />
              <ProfileField
                label="Empresa"
                value={getContactAttribute("company")}
              />
              <ProfileField label="E-mail" value={contact.email} />
              <ProfileField label="Telefone" value={contact.phone} />
              <ProfileField
                label="Documento"
                value={getContactAttribute("document")}
              />
              <ProfileField
                label="Origem"
                value={getContactAttribute("source")}
              />
              <ProfileField
                label="Site"
                value={getContactAttribute("website")}
              />
            </div>
          )}
        </TabsContent>

        {/* Address tab */}
        <TabsContent value="address" className="mt-4 space-y-3">
          {editingAddress ? (
            <div className="space-y-3">
              <div>
                <Label htmlFor="addr-cep" className="text-xs">
                  CEP
                </Label>
                <Input
                  id="addr-cep"
                  value={addressForm.cep}
                  onChange={e =>
                    setAddressForm(p => ({ ...p, cep: e.target.value }))
                  }
                  disabled={saving}
                  className="h-8"
                  placeholder="00000-000"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <Label htmlFor="addr-street" className="text-xs">
                    Rua
                  </Label>
                  <Input
                    id="addr-street"
                    value={addressForm.street}
                    onChange={e =>
                      setAddressForm(p => ({ ...p, street: e.target.value }))
                    }
                    disabled={saving}
                    className="h-8"
                  />
                </div>
                <div>
                  <Label htmlFor="addr-number" className="text-xs">
                    Numero
                  </Label>
                  <Input
                    id="addr-number"
                    value={addressForm.number}
                    onChange={e =>
                      setAddressForm(p => ({ ...p, number: e.target.value }))
                    }
                    disabled={saving}
                    className="h-8"
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="addr-complement" className="text-xs">
                  Complemento
                </Label>
                <Input
                  id="addr-complement"
                  value={addressForm.complement}
                  onChange={e =>
                    setAddressForm(p => ({
                      ...p,
                      complement: e.target.value,
                    }))
                  }
                  disabled={saving}
                  className="h-8"
                />
              </div>
              <div>
                <Label htmlFor="addr-neighborhood" className="text-xs">
                  Bairro
                </Label>
                <Input
                  id="addr-neighborhood"
                  value={addressForm.neighborhood}
                  onChange={e =>
                    setAddressForm(p => ({
                      ...p,
                      neighborhood: e.target.value,
                    }))
                  }
                  disabled={saving}
                  className="h-8"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <Label htmlFor="addr-city" className="text-xs">
                    Cidade
                  </Label>
                  <Input
                    id="addr-city"
                    value={addressForm.city}
                    onChange={e =>
                      setAddressForm(p => ({ ...p, city: e.target.value }))
                    }
                    disabled={saving}
                    className="h-8"
                  />
                </div>
                <div>
                  <Label htmlFor="addr-state" className="text-xs">
                    Estado
                  </Label>
                  <Input
                    id="addr-state"
                    value={addressForm.state}
                    onChange={e =>
                      setAddressForm(p => ({ ...p, state: e.target.value }))
                    }
                    disabled={saving}
                    className="h-8"
                    maxLength={2}
                    placeholder="UF"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEditingAddress(false)}
                  disabled={saving}
                >
                  Cancelar
                </Button>
                <Button size="sm" onClick={saveAddress} disabled={saving}>
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-1" />
                  ) : (
                    <Save className="w-4 h-4 mr-1" />
                  )}
                  Salvar
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={startEditingAddress}
                >
                  <Edit className="w-3 h-3 mr-1" />
                  Editar
                </Button>
              </div>
              <ProfileField label="CEP" value={getContactAttribute("cep")} />
              <ProfileField
                label="Rua"
                value={getContactAttribute("street")}
              />
              <ProfileField
                label="Numero"
                value={getContactAttribute("number")}
              />
              <ProfileField
                label="Complemento"
                value={getContactAttribute("complement")}
              />
              <ProfileField
                label="Bairro"
                value={getContactAttribute("neighborhood")}
              />
              <ProfileField
                label="Cidade"
                value={getContactAttribute("city")}
              />
              <ProfileField
                label="Estado"
                value={getContactAttribute("state")}
              />
            </div>
          )}
        </TabsContent>

        {/* Custom fields tab */}
        <TabsContent value="custom" className="mt-4 space-y-3">
          {(() => {
            const attrs = contact.attributes_json as Record<string, unknown> | null;
            const excludeKeys = [
              "notes",
              "company",
              "document",
              "source",
              "website",
              "cep",
              "street",
              "number",
              "complement",
              "neighborhood",
              "city",
              "state",
            ];

            if (!attrs) {
              return (
                <p className="text-sm text-muted-foreground text-center py-4 font-mono">
                  // nenhum campo adicional
                </p>
              );
            }

            const customEntries = Object.entries(attrs).filter(
              ([key]) => !excludeKeys.includes(key)
            );

            if (customEntries.length === 0) {
              return (
                <p className="text-sm text-muted-foreground text-center py-4 font-mono">
                  // nenhum campo adicional
                </p>
              );
            }

            return customEntries.map(([key, value]) => (
              <ProfileField
                key={key}
                label={key.replace(/_/g, " ")}
                value={value !== null && value !== undefined ? String(value) : null}
              />
            ));
          })()}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ProfileField({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <span className="text-xs text-muted-foreground capitalize">{label}</span>
      <span className={cn("text-sm", value ? "text-foreground" : "text-muted-foreground")}>
        {value || "--"}
      </span>
    </div>
  );
}
