import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Mail,
  Phone,
  Building,
  User,
  Calendar,
  Tag,
  MapPin,
  Globe,
  Briefcase,
} from "lucide-react";
import { Contact } from "@/hooks/useContacts";
import { useFeatureFlag } from "@/hooks/useFeatureFlag";
import { useContactTags, Tag as TagType } from "@/hooks/useTags";
import { formatCnpj } from "@/lib/cnpj";

/** 92-05: coluna cnpj criada em contacts_crmecoup (92-01), ainda fora dos types gerados. */
type ContactWithCnpj = Contact & { cnpj?: string | null };

interface ContactDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: Contact | null;
}

/**
 * 92-05: attributes_json.address pode ser string (legado, texto livre) ou o
 * objeto estruturado retornado pela consulta cadastral de CNPJ. Renderiza os dois.
 */
function formatAddressDisplay(address: unknown): string {
  if (typeof address === 'string') return address;
  if (address && typeof address === 'object') {
    const a = address as Record<string, string | null | undefined>;
    return [
      [a.logradouro, a.numero].filter(Boolean).join(', '),
      a.complemento,
      a.bairro,
      [a.municipio, a.uf].filter(Boolean).join('/'),
      a.cep,
    ]
      .filter(Boolean)
      .join(' - ');
  }
  return '';
}

export function ContactDetailsDialog({
  open,
  onOpenChange,
  contact,
}: ContactDetailsDialogProps) {
  const unifiedTags = useFeatureFlag('contacts_unified_tags');
    // 72-04: flag ON → tags relacionais; flag OFF → legado (attributes_json.tags)
  const { data: relationalTags = [] } = useContactTags(
    unifiedTags && contact ? contact.id : null
  );

  if (!contact) return null;

  const contactCnpj = (contact as ContactWithCnpj).cnpj;

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
  };

  const getContactTags = (): string[] => {
    if (!contact.attributes_json || !contact.attributes_json.tags) return [];
    return Array.isArray(contact.attributes_json.tags) ? contact.attributes_json.tags : [];
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-4 mb-2">
            <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center">
              <User className="w-8 h-8 text-primary" />
            </div>
            <div>
              <DialogTitle className="text-2xl">{contact.name || 'Sem nome'}</DialogTitle>
              <DialogDescription>
                {contact.attributes_json?.position || 'Posição não informada'}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-6">
          {/* Informações de Contato */}
          <div>
            <h3 className="text-sm font-semibold text-muted-foreground uppercase mb-3">
              Informações de Contato
            </h3>
            <div className="space-y-3">
              {contact.email && (
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-primary/10 rounded-lg flex items-center justify-center">
                    <Mail className="w-4 h-4 text-primary" />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">E-mail</p>
                    <p className="text-sm font-medium">{contact.email}</p>
                  </div>
                </div>
              )}

              {contact.phone && (
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-success/10 rounded-lg flex items-center justify-center">
                    <Phone className="w-4 h-4 text-success" />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Telefone</p>
                    <p className="text-sm font-medium">{contact.phone}</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {(contact.attributes_json?.company || contact.attributes_json?.position || (ordersModule && contactCnpj)) && (
            <>
              <Separator />

              {/* Informações Profissionais */}
              <div>
                <h3 className="text-sm font-semibold text-muted-foreground uppercase mb-3">
                  Informações Profissionais
                </h3>
                <div className="space-y-3">
                  {contact.attributes_json?.company && (
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-warning/10 rounded-lg flex items-center justify-center">
                        <Building className="w-4 h-4 text-warning" />
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Empresa</p>
                        <p className="text-sm font-medium">{contact.attributes_json.company}</p>
                      </div>
                    </div>
                  )}

                  {/* 92-05: CNPJ formatado, so quando presente e flag community ON */}
                  {ordersModule && contactCnpj && (
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-warning/10 rounded-lg flex items-center justify-center">
                        <Building className="w-4 h-4 text-warning" />
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">CNPJ</p>
                        <p className="text-sm font-medium font-mono">{formatCnpj(contactCnpj)}</p>
                      </div>
                    </div>
                  )}

                  {contact.attributes_json?.position && (
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-primary/10 rounded-lg flex items-center justify-center">
                        <Briefcase className="w-4 h-4 text-primary" />
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Cargo</p>
                        <p className="text-sm font-medium">{contact.attributes_json.position}</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Informações Adicionais */}
          {(contact.attributes_json?.address || contact.attributes_json?.website) && (
            <>
              <Separator />
              <div>
                <h3 className="text-sm font-semibold text-muted-foreground uppercase mb-3">
                  Informações Adicionais
                </h3>
                <div className="space-y-3">
                  {contact.attributes_json?.address && (
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-primary/10 rounded-lg flex items-center justify-center">
                        <MapPin className="w-4 h-4 text-primary" />
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Endereço</p>
                        <p className="text-sm font-medium">{formatAddressDisplay(contact.attributes_json.address)}</p>
                      </div>
                    </div>
                  )}

                  {contact.attributes_json?.website && (
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-primary/10 rounded-lg flex items-center justify-center">
                        <Globe className="w-4 h-4 text-primary" />
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Website</p>
                        <p className="text-sm font-medium">
                          <a
                            href={contact.attributes_json.website}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline"
                          >
                            {contact.attributes_json.website}
                          </a>
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Tags — 72-04: flag ON usa tags relacionais com cor real; flag OFF usa legado */}
          {(unifiedTags ? relationalTags.length > 0 : getContactTags().length > 0) && (
            <>
              <Separator />
              <div>
                <h3 className="text-sm font-semibold text-muted-foreground uppercase mb-3 flex items-center gap-2">
                  <Tag className="w-4 h-4" />
                  Tags
                </h3>
                <div className="flex flex-wrap gap-2">
                  {unifiedTags
                    ? relationalTags.map((tag: TagType) => (
                        <Badge
                          key={tag.id}
                          variant="secondary"
                          className="px-3 py-1"
                          style={{
                            backgroundColor: tag.color ? `${tag.color}25` : undefined,
                            borderColor: tag.color ? `${tag.color}60` : undefined,
                            color: tag.color || undefined,
                          }}
                        >
                          {tag.name}
                        </Badge>
                      ))
                    : getContactTags().map((tag: string, index: number) => (
                        <Badge key={index} variant="secondary" className="px-3 py-1">
                          {tag}
                        </Badge>
                      ))}
                </div>
              </div>
            </>
          )}

          <Separator />

          {/* Metadados */}
          <div>
            <h3 className="text-sm font-semibold text-muted-foreground uppercase mb-3">
              Metadados
            </h3>
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-muted rounded-lg flex items-center justify-center">
                  <Calendar className="w-4 h-4 text-muted-foreground" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Data de Criação</p>
                  <p className="text-sm font-medium">{formatDate(contact.created_at)}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-muted rounded-lg flex items-center justify-center">
                  <Calendar className="w-4 h-4 text-muted-foreground" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Última Atualização</p>
                  <p className="text-sm font-medium">{formatDate(contact.updated_at)}</p>
                </div>
              </div>

              {contact.attributes_json?.source && (
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-muted rounded-lg flex items-center justify-center">
                    <Globe className="w-4 h-4 text-muted-foreground" />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Fonte</p>
                    <p className="text-sm font-medium capitalize">{contact.attributes_json.source}</p>
                  </div>
                </div>
              )}

              {contact.external_id && (
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-muted rounded-lg flex items-center justify-center">
                    <User className="w-4 h-4 text-muted-foreground" />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">ID Externo</p>
                    <p className="text-sm font-medium font-mono">{contact.external_id}</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
