/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { X, Loader2, AlertTriangle } from 'lucide-react';
import { Contact } from '@/hooks/useContacts';
import { normalizePhoneE164 } from '@/lib/phone';
import { normalizeCnpj, isValidCnpj, formatCnpj } from '@/lib/cnpj';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { ContactTagsField } from './ContactTagsField';

/** 92-05: coluna cnpj criada em contacts_crmecoup (92-01), ainda fora dos types gerados. */
type ContactWithCnpj = Contact & { cnpj?: string | null };

interface CnpjLookupSuccess {
  success: true;
  cnpj: string;
  razao_social: string | null;
  nome_fantasia: string | null;
  situacao: string | null;
  endereco: Record<string, string | null>;
  telefone: string | null;
}

interface ContactFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (contactData: any) => Promise<void | Contact>;
  contact?: Contact | null;
  orgId: string;
  /** 72-04: callback chamado após criar contato com flag ON, para vincular tags */
  onCreated?: (contactId: string, tagIds: string[]) => void;
}

export function ContactForm({ open, onOpenChange, onSubmit, contact, orgId, onCreated }: ContactFormProps) {
  // 72-04: flag de tags unificadas
  const unifiedTags = useFeatureFlag('contacts_unified_tags');
  // 92-05: campo CNPJ + validacao/consulta cadastral gated por community
    const { toast } = useToast();
  // Seleção local de tagIds para criação (flag ON, contactId null até o contato ser criado)
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    company: '',
    position: '',
    source: 'manual',
    industry: '',
    revenue: 'none',
    employees: 'none',
    notes: '',
    tags: [] as string[],
    cnpj: '',
  });

  const [newTag, setNewTag] = useState('');
  const [loading, setLoading] = useState(false);

  // 92-05: estado da validacao/consulta de CNPJ
  const [cnpjError, setCnpjError] = useState<string | null>(null);
  const [cnpjLookupLoading, setCnpjLookupLoading] = useState(false);
  const [cnpjAlert, setCnpjAlert] = useState<string | null>(null);
  // Guarda endereco/situacao retornados pela consulta, pra ir no attributes_json no submit
  const [cnpjLookupExtras, setCnpjLookupExtras] = useState<{
    address?: Record<string, string | null>;
    situacao?: string | null;
  } | null>(null);

  // Update form data when contact prop changes
  useEffect(() => {
    if (contact) {
      const contactCnpj = (contact as ContactWithCnpj).cnpj;
      setFormData({
        name: contact.name || '',
        email: contact.email || '',
        phone: contact.phone || '',
        company: contact.attributes_json?.company || '',
        position: contact.attributes_json?.position || '',
        source: contact.attributes_json?.source || 'manual',
        industry: contact.attributes_json?.industry || '',
        revenue: contact.attributes_json?.revenue || 'none',
        employees: contact.attributes_json?.employees || 'none',
        notes: contact.attributes_json?.notes || '',
        tags: contact.attributes_json?.tags || [],
        cnpj: contactCnpj ? formatCnpj(contactCnpj) : '',
      });
    } else {
      // Reset form for new contact
      setFormData({
        name: '',
        email: '',
        phone: '',
        company: '',
        position: '',
        source: 'manual',
        industry: '',
        revenue: 'none',
        employees: 'none',
        notes: '',
        tags: [],
        cnpj: '',
      });
    }
    setCnpjError(null);
    setCnpjAlert(null);
    setCnpjLookupExtras(null);
  }, [contact]);

  /** 92-05: no blur, valida DV; se valido dispara consulta cadastral server-side. */
  const handleCnpjBlur = async () => {
    const raw = formData.cnpj.trim();
    if (!raw) {
      setCnpjError(null);
      return;
    }
    if (!isValidCnpj(raw)) {
      setCnpjError('CNPJ inválido (dígito verificador não confere)');
      return;
    }
    setCnpjError(null);
    const normalized = normalizeCnpj(raw);
    if (!normalized) return;
    setFormData(prev => ({ ...prev, cnpj: formatCnpj(normalized) }));

    setCnpjLookupLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('cnpj-lookup', {
        body: { org_id: orgId, cnpj: normalized },
      });

      if (error) {
        // FunctionsHttpError esconde o body; ler o JSON real do 4xx/5xx (padrao do repo)
        let message = error.message;
        try {
          const ctx: any = (error as any).context;
          if (ctx && typeof ctx.json === 'function') {
            const errBody = await ctx.json();
            if (errBody?.error) message = errBody.error;
          }
        } catch { /* mantém a mensagem padrão */ }
        toast({ title: 'Consulta cadastral', description: message });
        return;
      }

      const result = data as CnpjLookupSuccess;
      if (!result?.success) return;

      const razaoSocial = (result.razao_social || '').trim();
      const nomeFantasia = (result.nome_fantasia || razaoSocial).trim();

      setFormData(prev => {
        const companyEmpty = !prev.company.trim();
        const nameEmpty = !prev.name.trim();

        // Divergencia (clausula 01.d): campo ja preenchido E diferente do que a Receita retorna
        const companyDiverges =
          !companyEmpty && razaoSocial &&
          prev.company.trim().toLowerCase() !== razaoSocial.toLowerCase();
        const nameDiverges =
          !nameEmpty && nomeFantasia &&
          prev.name.trim().toLowerCase() !== nomeFantasia.toLowerCase();

        const situacaoAtiva = !result.situacao || result.situacao.toUpperCase() === 'ATIVA';
        if (companyDiverges || nameDiverges) {
          const atual = !companyEmpty ? prev.company : prev.name;
          let msg = `Divergência cadastral: a Receita registra "${razaoSocial}" para este CNPJ, mas o cadastro diz "${atual}". Confira antes de salvar.`;
          if (!situacaoAtiva) msg += ` Situação cadastral: ${result.situacao}.`;
          setCnpjAlert(msg);
        } else {
          setCnpjAlert(situacaoAtiva ? null : `Situação cadastral: ${result.situacao}.`);
        }

        return {
          ...prev,
          company: companyEmpty ? razaoSocial : prev.company,
          name: nameEmpty ? nomeFantasia : prev.name,
        };
      });

      setCnpjLookupExtras({ address: result.endereco, situacao: result.situacao });
    } catch (err) {
      console.error('❌ [ContactForm] erro na consulta de CNPJ:', err);
      toast({ title: 'Consulta cadastral', description: 'Não foi possível consultar o CNPJ agora.' });
    } finally {
      setCnpjLookupLoading(false);
    }
  };

  const sources = [
    { value: 'manual', label: 'Manual' },
    { value: 'website', label: 'Site' },
    { value: 'linkedin', label: 'LinkedIn' },
    { value: 'referral', label: 'Indicação' },
    { value: 'email', label: 'E-mail' },
    { value: 'phone', label: 'Telefone' },
    { value: 'event', label: 'Evento' },
  ];

  const revenueRanges = [
    { value: 'none', label: 'Não informado' },
    { value: 'R$ 0-100K', label: 'R$ 0-100K' },
    { value: 'R$ 100K-500K', label: 'R$ 100K-500K' },
    { value: 'R$ 500K-1M', label: 'R$ 500K-1M' },
    { value: 'R$ 1M-5M', label: 'R$ 1M-5M' },
    { value: 'R$ 5M+', label: 'R$ 5M+' },
  ];

  const employeeRanges = [
    { value: 'none', label: 'Não informado' },
    { value: '1-10', label: '1-10' },
    { value: '11-50', label: '11-50' },
    { value: '51-100', label: '51-100' },
    { value: '101-500', label: '101-500' },
    { value: '500+', label: '500+' },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.name) {
      return;
    }

    // 92-05: bloqueia submit se CNPJ preenchido e invalido (campo continua opcional)
    if (ordersModule && formData.cnpj.trim() && cnpjError) {
      return;
    }

    setLoading(true);
    try {
      // 72-04: com flag ON, NÃO gravar attributes_json.tags (evitar divergência nova).
      // Os valores legados em attributes_json.tags são PRESERVADOS (não apagados, merge via spread).
      const contactData: Record<string, unknown> = {
        name: formData.name,
        email: formData.email || null,
        // Normaliza para E.164 antes de gravar (ex: '(51) 98888-7777' → '5551988887777')
        phone: normalizePhoneE164(formData.phone),
        org_id: orgId,
        attributes_json: {
          ...(contact?.attributes_json ?? {}),
          company: formData.company,
          position: formData.position,
          source: formData.source,
          industry: formData.industry,
          revenue: formData.revenue === 'none' ? '' : formData.revenue,
          employees: formData.employees === 'none' ? '' : formData.employees,
          notes: formData.notes,
          // Com flag OFF: grava tags legadas; com flag ON: NÃO escreve (ContactTagsField persiste direto)
          ...(unifiedTags ? {} : { tags: formData.tags }),
          // 92-05: preenchimento automatico da consulta cadastral (so quando houve consulta nesta sessao)
          ...(cnpjLookupExtras?.address ? { address: cnpjLookupExtras.address } : {}),
          ...(cnpjLookupExtras?.situacao ? { cnpj_situacao: cnpjLookupExtras.situacao } : {}),
        },
      };

      // 92-05: coluna aditiva (92-01), gated por community, flag OFF nao grava nada novo
      if (ordersModule) {
        contactData.cnpj = normalizeCnpj(formData.cnpj) ?? null;
      }

      const result = await onSubmit(contactData);

      // 72-04: Com flag ON em criação nova, vincular as tagIds via callback
      if (unifiedTags && !contact && selectedTagIds.length > 0 && onCreated) {
        const createdId = (result as Contact)?.id;
        if (createdId) {
          onCreated(createdId, selectedTagIds);
        }
      }

      setSelectedTagIds([]);
      onOpenChange(false);

      // Form will be reset by useEffect when contact becomes null
    } catch (error) {
      console.error('Error submitting contact:', error);
    } finally {
      setLoading(false);
    }
  };

  const addTag = () => {
    if (newTag.trim() && !formData.tags.includes(newTag.trim())) {
      setFormData(prev => ({
        ...prev,
        tags: [...prev.tags, newTag.trim()]
      }));
      setNewTag('');
    }
  };

  const removeTag = (tagToRemove: string) => {
    setFormData(prev => ({
      ...prev,
      tags: prev.tags.filter(tag => tag !== tagToRemove)
    }));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{contact ? 'Editar Contato' : 'Novo Contato'}</DialogTitle>
          <DialogDescription>
            {contact ? 'Atualize as informações do contato.' : 'Adicione um novo contato à sua base de dados.'}
          </DialogDescription>
        </DialogHeader>
        
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Informações Básicas */}
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="name">Nome *</Label>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="Nome completo"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">E-mail</Label>
                <Input
                  id="email"
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
                  placeholder="email@exemplo.com"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="phone">Telefone</Label>
                <Input
                  id="phone"
                  value={formData.phone}
                  onChange={(e) => setFormData(prev => ({ ...prev, phone: e.target.value }))}
                  placeholder="(11) 99999-9999"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="company">Empresa</Label>
                <Input
                  id="company"
                  value={formData.company}
                  onChange={(e) => setFormData(prev => ({ ...prev, company: e.target.value }))}
                  placeholder="Nome da empresa"
                />
              </div>
            </div>

            {/* 92-05: CNPJ com validacao de DV + consulta cadastral automatica (gated por community) */}
            {ordersModule && (
              <div className="space-y-2">
                <Label htmlFor="cnpj">CNPJ</Label>
                <div className="relative">
                  <Input
                    id="cnpj"
                    value={formData.cnpj}
                    onChange={(e) => {
                      setFormData(prev => ({ ...prev, cnpj: e.target.value }));
                      setCnpjError(null);
                    }}
                    onBlur={handleCnpjBlur}
                    placeholder="00.000.000/0000-00"
                    aria-invalid={!!cnpjError}
                  />
                  {cnpjLookupLoading && (
                    <Loader2 className="w-4 h-4 animate-spin absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  )}
                </div>
                {cnpjError && (
                  <p className="text-sm text-destructive">{cnpjError}</p>
                )}
                {cnpjAlert && (
                  <Alert variant="destructive">
                    <AlertTriangle className="w-4 h-4" />
                    <AlertDescription>{cnpjAlert}</AlertDescription>
                  </Alert>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="position">Cargo</Label>
                <Input
                  id="position"
                  value={formData.position}
                  onChange={(e) => setFormData(prev => ({ ...prev, position: e.target.value }))}
                  placeholder="Cargo na empresa"
                />
              </div>
              <div className="space-y-2">
                <Label>Fonte</Label>
                <Select value={formData.source} onValueChange={(value) => setFormData(prev => ({ ...prev, source: value }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sources.map((source) => (
                      <SelectItem key={source.value} value={source.value}>
                        {source.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Informações da Empresa */}
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="industry">Setor</Label>
                <Input
                  id="industry"
                  value={formData.industry}
                  onChange={(e) => setFormData(prev => ({ ...prev, industry: e.target.value }))}
                  placeholder="Tecnologia, Saúde..."
                />
              </div>
              <div className="space-y-2">
                <Label>Faturamento</Label>
                <Select value={formData.revenue} onValueChange={(value) => setFormData(prev => ({ ...prev, revenue: value }))}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecionar" />
                  </SelectTrigger>
                  <SelectContent>
                    {revenueRanges.map((range) => (
                      <SelectItem key={range.value} value={range.value}>
                        {range.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Funcionários</Label>
                <Select value={formData.employees} onValueChange={(value) => setFormData(prev => ({ ...prev, employees: value }))}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecionar" />
                  </SelectTrigger>
                  <SelectContent>
                    {employeeRanges.map((range) => (
                      <SelectItem key={range.value} value={range.value}>
                        {range.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Tags, 72-04: flag ON usa ContactTagsField (relacional); flag OFF usa legado */}
            {unifiedTags ? (
              <ContactTagsField
                contactId={contact?.id ?? null}
                orgId={orgId}
                value={selectedTagIds}
                onChange={setSelectedTagIds}
              />
            ) : (
              <div className="space-y-2">
                <Label>Tags</Label>
                <div className="flex gap-2">
                  <Input
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    placeholder="Adicionar tag"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addTag();
                      }
                    }}
                  />
                  <Button type="button" variant="outline" onClick={addTag}>
                    Adicionar
                  </Button>
                </div>
                {formData.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {formData.tags.map((tag) => (
                      <Badge key={tag} variant="secondary" className="flex items-center gap-1">
                        {tag}
                        <X
                          className="w-3 h-3 cursor-pointer"
                          onClick={() => removeTag(tag)}
                        />
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Observações */}
            <div className="space-y-2">
              <Label htmlFor="notes">Observações</Label>
              <Textarea
                id="notes"
                value={formData.notes}
                onChange={(e) => setFormData(prev => ({ ...prev, notes: e.target.value }))}
                placeholder="Observações sobre o contato..."
                rows={3}
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={loading || (ordersModule && !!cnpjError)}>
              {loading ? 'Salvando...' : contact ? 'Atualizar' : 'Criar Contato'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}