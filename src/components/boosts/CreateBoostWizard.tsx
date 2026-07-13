import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Settings2,
  MessageSquare,
  Search,
  ChevronLeft,
  ChevronRight,
  Zap,
  Users,
  Loader2,
  Check,
} from 'lucide-react';
import { useAutomations } from '@/hooks/useAutomations';
import { useContacts } from '@/hooks/useContacts';
import { useBoosts } from '@/hooks/useBoosts';

interface CreateBoostWizardProps {
  open: boolean;
  onClose: () => void;
  onCreated?: () => void;
}

type Step = 1 | 2 | 3 | 4;

export function CreateBoostWizard({ open, onClose, onCreated }: CreateBoostWizardProps) {
  const [step, setStep] = useState<Step>(1);
  const [boostType, setBoostType] = useState<string>('automation');
  const [selectedAutomation, setSelectedAutomation] = useState<string>('');
  const [selectedContacts, setSelectedContacts] = useState<string[]>([]);
  const [contactSearch, setContactSearch] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [delayMs, setDelayMs] = useState(2000);
  const [creating, setCreating] = useState(false);

  const { automations, loading: loadingAutomations } = useAutomations();
  // PERF-03 (Fase 79): carrega contatos só com o wizard aberto (recipients), em vez
  // de baixar todos no mount.
  const { contacts, loading: loadingContacts } = useContacts({ enabled: open });
  const { createBoost } = useBoosts();

  const activeAutomations = automations.filter(a => a.is_active);

  const filteredContacts = contacts.filter(c =>
    (c.name || '').toLowerCase().includes(contactSearch.toLowerCase()) ||
    (c.phone || '').toLowerCase().includes(contactSearch.toLowerCase()) ||
    (c.email || '').toLowerCase().includes(contactSearch.toLowerCase())
  );

  const toggleContact = (id: string) => {
    setSelectedContacts(prev =>
      prev.includes(id) ? prev.filter(c => c !== id) : [...prev, id]
    );
  };

  const selectAll = () => {
    if (selectedContacts.length === filteredContacts.length) {
      setSelectedContacts([]);
    } else {
      setSelectedContacts(filteredContacts.map(c => c.id));
    }
  };

  const canNext = () => {
    switch (step) {
      case 1: return !!boostType;
      case 2: return !!selectedAutomation;
      case 3: return selectedContacts.length > 0;
      case 4: return name.trim().length > 0;
    }
  };

  const handleCreate = async () => {
    setCreating(true);
    const result = await createBoost({
      name,
      description: description || undefined,
      boost_type: boostType,
      automation_id: selectedAutomation,
      contact_ids: selectedContacts,
      config: { delay_between_ms: delayMs, batch_size: 10 },
    });
    setCreating(false);
    if (result) {
      onCreated?.();
      resetAndClose();
    }
  };

  const resetAndClose = () => {
    setStep(1);
    setBoostType('automation');
    setSelectedAutomation('');
    setSelectedContacts([]);
    setName('');
    setDescription('');
    setDelayMs(2000);
    onClose();
  };

  const steps = [
    { num: 1, label: 'Selecionar tipo de impulso' },
    { num: 2, label: 'Selecionar automação' },
    { num: 3, label: 'Selecionar leads' },
    { num: 4, label: 'Configurar impulso' },
  ];

  return (
    <Dialog open={open} onOpenChange={() => resetAndClose()}>
      <DialogContent className="sm:max-w-3xl w-[calc(100vw-2rem)] sm:w-full max-h-[85dvh] p-0 overflow-hidden">
        <div className="flex flex-col md:flex-row h-full max-h-[85dvh] min-h-0">
          {/* Stepper Sidebar — oculta no mobile */}
          <div className="hidden md:block md:w-56 bg-muted/30 border-r p-6 flex-shrink-0">
            <nav className="space-y-2">
              {steps.map(s => (
                <div
                  key={s.num}
                  className={`flex items-center gap-3 p-2 rounded-lg text-sm transition-colors ${
                    step === s.num
                      ? 'bg-primary text-primary-foreground'
                      : step > s.num
                      ? 'text-green-600'
                      : 'text-muted-foreground'
                  }`}
                >
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0 ${
                    step === s.num ? 'bg-primary-foreground text-primary' :
                    step > s.num ? 'bg-green-100 text-green-600' :
                    'bg-muted text-muted-foreground'
                  }`}>
                    {step > s.num ? <Check className="w-3 h-3" /> : s.num}
                  </div>
                  <span className="font-medium">{s.label}</span>
                </div>
              ))}
            </nav>
          </div>

          {/* Content */}
          <div className="flex-1 flex flex-col min-h-0">
            {/* Header mobile: titulo + passo atual (oculto no desktop pois sidebar cobre) */}
            <DialogHeader className="p-4 pb-2 border-b md:border-b-0">
              <DialogTitle className="text-lg">Criar Impulso</DialogTitle>
              <div className="md:hidden text-xs text-muted-foreground font-mono">
                Passo {step}/4 — {steps[step - 1].label}
              </div>
            </DialogHeader>
            <div className="flex-1 p-4 sm:p-6 overflow-y-auto min-h-0">
              {/* Step 1: Type Selection */}
              {step === 1 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-lg font-semibold">Selecione o tipo de impulso</h3>
                    <p className="text-sm text-muted-foreground">Escolha o tipo de impulso que deseja criar.</p>
                  </div>
                  <RadioGroup value={boostType} onValueChange={setBoostType} className="space-y-3">
                    <label className={`flex items-start gap-4 p-4 border rounded-lg cursor-pointer transition-colors ${
                      boostType === 'automation' ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'
                    }`}>
                      <RadioGroupItem value="automation" className="mt-1" />
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <Settings2 className="w-5 h-5 text-primary" />
                          <span className="font-semibold">Impulso de automação</span>
                        </div>
                        <p className="text-sm text-muted-foreground mt-1">
                          Execute automações completas para nutrir e engajar seus leads de forma eficaz.
                        </p>
                      </div>
                    </label>
                    <label className="flex items-start gap-4 p-4 border rounded-lg opacity-50 cursor-not-allowed">
                      <RadioGroupItem value="template" disabled className="mt-1" />
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <MessageSquare className="w-5 h-5 text-muted-foreground" />
                          <span className="font-semibold">Impulso de templates</span>
                          <Badge variant="secondary" className="text-xs">Em breve</Badge>
                        </div>
                        <p className="text-sm text-muted-foreground mt-1">
                          Envie templates do WhatsApp personalizados para seus leads usando modelos pré-aprovados.
                        </p>
                      </div>
                    </label>
                  </RadioGroup>
                </div>
              )}

              {/* Step 2: Select Automation */}
              {step === 2 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-lg font-semibold">Selecione a automação</h3>
                    <p className="text-sm text-muted-foreground">Escolha qual automação será executada para cada lead.</p>
                  </div>
                  {loadingAutomations ? (
                    <div className="flex justify-center py-8">
                      <Loader2 className="w-6 h-6 animate-spin" />
                    </div>
                  ) : activeAutomations.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground">
                      <Zap className="w-12 h-12 mx-auto mb-2 opacity-50" />
                      <p>Nenhuma automação ativa encontrada.</p>
                      <p className="text-sm">Crie e ative uma automação primeiro.</p>
                    </div>
                  ) : (
                    <RadioGroup value={selectedAutomation} onValueChange={setSelectedAutomation} className="space-y-2">
                      {activeAutomations.map(a => (
                        <label key={a.id} className={`flex items-center gap-3 p-3 border rounded-lg cursor-pointer transition-colors ${
                          selectedAutomation === a.id ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'
                        }`}>
                          <RadioGroupItem value={a.id} />
                          <Zap className="w-4 h-4 text-primary flex-shrink-0" />
                          <div>
                            <span className="font-medium">{a.name}</span>
                            {a.description && (
                              <p className="text-sm text-muted-foreground">{a.description}</p>
                            )}
                          </div>
                        </label>
                      ))}
                    </RadioGroup>
                  )}
                </div>
              )}

              {/* Step 3: Select Leads */}
              {step === 3 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-lg font-semibold">Selecione os leads</h3>
                    <p className="text-sm text-muted-foreground">
                      Escolha quais leads receberão este impulso.
                      {selectedContacts.length > 0 && (
                        <Badge variant="secondary" className="ml-2">{selectedContacts.length} selecionados</Badge>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                      <Input
                        placeholder="Buscar leads..."
                        value={contactSearch}
                        onChange={e => setContactSearch(e.target.value)}
                        className="pl-9"
                      />
                    </div>
                    <Button variant="outline" size="sm" onClick={selectAll}>
                      {selectedContacts.length === filteredContacts.length ? 'Desmarcar todos' : 'Selecionar todos'}
                    </Button>
                  </div>
                  {loadingContacts ? (
                    <div className="flex justify-center py-8">
                      <Loader2 className="w-6 h-6 animate-spin" />
                    </div>
                  ) : (
                    <ScrollArea className="h-[38dvh] sm:h-[340px] border rounded-lg">
                      <div className="p-2 space-y-1">
                        {filteredContacts.map(c => (
                          <label
                            key={c.id}
                            className={`flex items-center gap-3 p-2.5 rounded-md cursor-pointer transition-colors ${
                              selectedContacts.includes(c.id) ? 'bg-primary/5' : 'hover:bg-muted/50'
                            }`}
                          >
                            <Checkbox
                              checked={selectedContacts.includes(c.id)}
                              onCheckedChange={() => toggleContact(c.id)}
                            />
                            <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-xs font-semibold text-primary-accessible flex-shrink-0">
                              {(c.name || '?')[0].toUpperCase()}
                            </div>
                            <div className="flex-1 min-w-0">
                              <span className="font-medium text-sm">{c.name || 'Sem nome'}</span>
                              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                {c.phone && <span>{c.phone}</span>}
                                {c.email && <span>{c.email}</span>}
                              </div>
                            </div>
                          </label>
                        ))}
                        {filteredContacts.length === 0 && (
                          <div className="text-center py-8 text-muted-foreground">
                            <Users className="w-8 h-8 mx-auto mb-2 opacity-50" />
                            <p className="text-sm">Nenhum lead encontrado</p>
                          </div>
                        )}
                      </div>
                    </ScrollArea>
                  )}
                </div>
              )}

              {/* Step 4: Configure */}
              {step === 4 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-lg font-semibold">Configurar impulso</h3>
                    <p className="text-sm text-muted-foreground">Defina o nome e as configurações do impulso.</p>
                  </div>
                  <div className="space-y-4">
                    <div>
                      <Label>Nome do impulso *</Label>
                      <Input
                        value={name}
                        onChange={e => setName(e.target.value)}
                        placeholder="Ex: Follow-up leads de março"
                      />
                    </div>
                    <div>
                      <Label>Descrição</Label>
                      <Textarea
                        value={description}
                        onChange={e => setDescription(e.target.value)}
                        placeholder="Descrição opcional..."
                        rows={3}
                      />
                    </div>
                    <div>
                      <Label>Intervalo entre execuções (ms)</Label>
                      <Select value={String(delayMs)} onValueChange={v => setDelayMs(Number(v))}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1000">1 segundo</SelectItem>
                          <SelectItem value="2000">2 segundos</SelectItem>
                          <SelectItem value="5000">5 segundos</SelectItem>
                          <SelectItem value="10000">10 segundos</SelectItem>
                          <SelectItem value="30000">30 segundos</SelectItem>
                          <SelectItem value="60000">1 minuto</SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground mt-1">
                        Tempo de espera entre o processamento de cada lead.
                      </p>
                    </div>
                    <div className="bg-muted/50 rounded-lg p-4 space-y-2 text-sm">
                      <h4 className="font-semibold">Resumo</h4>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Tipo:</span>
                        <span>Impulso de automação</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Automação:</span>
                        <span>{activeAutomations.find(a => a.id === selectedAutomation)?.name || '-'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Leads selecionados:</span>
                        <span>{selectedContacts.length}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Tempo estimado:</span>
                        <span>{Math.ceil((selectedContacts.length * delayMs) / 60000)} min</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer — shrink-0 garante que nao seja comprimido no flex col mobile */}
            <div className="border-t p-4 flex items-center justify-between gap-2 shrink-0">
              <Button
                variant="outline"
                onClick={() => step > 1 ? setStep((step - 1) as Step) : resetAndClose()}
                disabled={creating}
              >
                <ChevronLeft className="w-4 h-4 mr-1" />
                {step === 1 ? 'Cancelar' : 'Voltar'}
              </Button>
              {step < 4 ? (
                <Button onClick={() => setStep((step + 1) as Step)} disabled={!canNext()}>
                  Próximo
                  <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              ) : (
                <Button onClick={handleCreate} disabled={!canNext() || creating}>
                  {creating ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Zap className="w-4 h-4 mr-2" />}
                  Criar impulso
                </Button>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
