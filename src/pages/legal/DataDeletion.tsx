/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";

export default function DataDeletion() {
  const { toast } = useToast();
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    email: "",
    name: "",
    phone: "",
    organization: "",
    reason: "",
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.email) {
      toast({ title: "Email obrigatorio", variant: "destructive" });
      return;
    }
    setLoading(true);
    try {
      const subject = encodeURIComponent("Solicitacao de exclusao de dados - InboxCRM");
      const body = encodeURIComponent(
        `Solicitacao de exclusao de dados\n\n` +
          `Email: ${form.email}\n` +
          `Nome: ${form.name}\n` +
          `Telefone: ${form.phone}\n` +
          `Organizacao: ${form.organization}\n\n` +
          `Motivo:\n${form.reason}\n\n` +
          `---\n` +
          `Solicitacao enviada via formulario em https://app.inboxcrm.com.br/data-deletion\n` +
          `Data: ${new Date().toISOString()}`
      );
      window.location.href = `mailto:dpo@inboxcrm.com.br?subject=${subject}&body=${body}`;
      setSubmitted(true);
    } catch (err: any) {
      toast({ title: "Erro ao enviar", description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 text-sm text-muted-foreground hover:text-primary transition-colors">
            <ArrowLeft className="w-4 h-4" />
            voltar
          </Link>
          <Link to="/" className="text-xl font-semibold tracking-tight text-primary">
            inboxcrm
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <h1 className="text-3xl font-bold mb-2">Exclusao de Dados</h1>
        <p className="text-sm text-muted-foreground mb-8">
          Conforme LGPD (art. 18, VI) e GDPR (art. 17 - direito ao apagamento), voce pode solicitar a exclusao dos seus
          dados pessoais a qualquer momento.
        </p>

        <div className="prose prose-slate dark:prose-invert max-w-none mb-8">
          <h2 className="text-2xl font-semibold mb-3">Como funciona</h2>
          <ol className="list-decimal pl-6">
            <li>Preencha o formulario abaixo (ou envie email direto pra <a href="mailto:dpo@inboxcrm.com.br">dpo@inboxcrm.com.br</a>)</li>
            <li>Voce recebera confirmacao em ate 48h uteis</li>
            <li>Validamos sua identidade (apenas titular ou representante legal pode pedir exclusao)</li>
            <li>Processamos a exclusao em ate 15 dias (LGPD) ou 30 dias (GDPR)</li>
            <li>Confirmacao final por email apos conclusao</li>
          </ol>

          <h2 className="text-2xl font-semibold mb-3 mt-6">O que sera excluido</h2>
          <ul className="list-disc pl-6">
            <li>Dados de cadastro (nome, email, telefone)</li>
            <li>Mensagens trocadas em conversas onde voce e o titular</li>
            <li>Dados de contatos finais (se voce e cliente B2B controlador)</li>
            <li>Logs de acesso vinculados ao seu usuario</li>
            <li>Tokens de integracao (WhatsApp, Instagram, etc)</li>
          </ul>

          <h2 className="text-2xl font-semibold mb-3 mt-6">O que pode ser retido (obrigacao legal)</h2>
          <ul className="list-disc pl-6">
            <li>Dados fiscais (notas, faturas) - 5 anos por exigencia da Receita Federal</li>
            <li>Logs de seguranca em caso de incidente sob investigacao</li>
            <li>Backups criptografados ate completar ciclo de retencao (30 dias)</li>
            <li>Dados anonimizados que nao identificam mais o titular (estatisticas agregadas)</li>
          </ul>

          <h2 className="text-2xl font-semibold mb-3 mt-6">Exclusao via plataforma (auto-servico)</h2>
          <p>
            Se voce tem conta ativa, pode tambem:
          </p>
          <ul className="list-disc pl-6">
            <li>Acessar <strong>Configuracoes &rarr; Conta &rarr; Excluir conta</strong></li>
            <li>Desconectar canais individuais em <strong>/app/channels</strong></li>
            <li>Exportar seus dados antes de excluir (LGPD art. 18, V) em <strong>Configuracoes &rarr; Dados &rarr; Exportar</strong></li>
          </ul>

          <h2 className="text-2xl font-semibold mb-3 mt-6">Exclusao de dados do WhatsApp/Meta</h2>
          <p>
            Apos exclusao do canal WhatsApp Business Platform no nosso sistema, recomendamos tambem revogar a permissao
            no Business Manager da Meta:
          </p>
          <ol className="list-decimal pl-6">
            <li>Acesse <a href="https://business.facebook.com/settings/system-users" target="_blank" rel="noopener noreferrer">business.facebook.com/settings/system-users</a></li>
            <li>Encontre o System User do InboxCRM</li>
            <li>Remova permissoes ou delete o System User</li>
            <li>Acesse <strong>Apps Connected to Business</strong> e remova InboxCRM</li>
          </ol>
        </div>

        {submitted ? (
          <div className="border border-green-500/30 bg-green-500/5 rounded-lg p-6 flex items-start gap-4">
            <CheckCircle2 className="w-6 h-6 text-green-500 flex-shrink-0 mt-0.5" />
            <div>
              <h3 className="font-semibold text-lg mb-1">Solicitacao enviada</h3>
              <p className="text-sm text-muted-foreground">
                Seu cliente de email abriu com a solicitacao. Envie pra dpo@inboxcrm.com.br pra concluir.
                Voce recebera confirmacao em ate 48h uteis.
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 border border-border rounded-lg p-6">
            <h2 className="text-xl font-semibold mb-4">Formulario de solicitacao</h2>

            <div>
              <Label htmlFor="email">Email <span className="text-red-500">*</span></Label>
              <Input
                id="email"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="seu@email.com"
              />
              <p className="text-xs text-muted-foreground mt-1">Email cadastrado na plataforma</p>
            </div>

            <div>
              <Label htmlFor="name">Nome completo</Label>
              <Input
                id="name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>

            <div>
              <Label htmlFor="phone">Telefone</Label>
              <Input
                id="phone"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+55 11 99999-9999"
              />
            </div>

            <div>
              <Label htmlFor="organization">Organizacao (se aplicavel)</Label>
              <Input
                id="organization"
                value={form.organization}
                onChange={(e) => setForm({ ...form, organization: e.target.value })}
              />
            </div>

            <div>
              <Label htmlFor="reason">Motivo (opcional)</Label>
              <Textarea
                id="reason"
                rows={4}
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="Descreva o motivo da solicitacao (opcional)"
              />
            </div>

            <Button type="submit" disabled={loading} className="w-full">
              {loading ? "Enviando..." : "Enviar solicitacao"}
            </Button>

            <p className="text-xs text-muted-foreground text-center">
              Ao enviar, voce sera redirecionado pro seu cliente de email com os dados preenchidos.
              Confirmacao manual em ate 48h uteis.
            </p>
          </form>
        )}

        <div className="mt-8 text-sm text-muted-foreground">
          <p>
            <strong>Contato direto:</strong> <a href="mailto:dpo@inboxcrm.com.br" className="text-primary">dpo@inboxcrm.com.br</a>
          </p>
          <p className="mt-2">
            <strong>Encarregado de Dados (DPO):</strong> EcoUp Digital LTDA, CNPJ 37.283.718/0001-42, Novo Hamburgo, RS
          </p>
          <p className="mt-2">
            <strong>Reclamacao:</strong> Voce tambem pode reclamar a Autoridade Nacional de Protecao de Dados em{" "}
            <a href="https://www.gov.br/anpd/" target="_blank" rel="noopener noreferrer" className="text-primary">gov.br/anpd</a>.
          </p>
        </div>
      </main>
    </div>
  );
}
