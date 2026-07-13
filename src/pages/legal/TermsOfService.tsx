import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

export default function TermsOfService() {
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

      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 prose prose-slate dark:prose-invert max-w-none">
        <h1 className="text-3xl font-bold mb-2">Termos de Servico</h1>
        <p className="text-sm text-muted-foreground mb-8">Ultima atualizacao: 06 de maio de 2026</p>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">1. Aceitacao</h2>
          <p>
            Ao criar uma conta no InboxCRM ou usar a plataforma, voce concorda integralmente com estes Termos de Servico
            e com a <Link to="/privacy">Politica de Privacidade</Link>. Se voce nao concorda, nao use o servico.
          </p>
          <p>
            <strong>InboxCRM</strong> e operado por <strong>EcoUp Digital LTDA</strong>, CNPJ 37.283.718/0001-42,
            sede em Novo Hamburgo, RS, Brasil.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">2. Descricao do servico</h2>
          <p>
            InboxCRM e uma plataforma SaaS B2B de CRM com atendimento via WhatsApp, Instagram e outros canais de mensageria.
            Permite:
          </p>
          <ul className="list-disc pl-6">
            <li>Centralizar conversas de varios canais em um inbox unificado</li>
            <li>Gerenciar contatos, deals e funis comerciais</li>
            <li>Conectar WhatsApp Business Platform oficial (Meta Cloud API) via Embedded Signup</li>
            <li>Conectar Instagram Direct via Meta Business</li>
            <li>Conectar WhatsApp via UazAPI (alternativa nao-oficial)</li>
            <li>Criar automacoes e fluxos de atendimento</li>
            <li>Usar agentes de IA para atendimento automatizado</li>
            <li>Gerenciar templates de WhatsApp e campanhas de mensagens</li>
            <li>Atribuir conversas entre atendentes humanos</li>
          </ul>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">3. Conta e elegibilidade</h2>
          <ul className="list-disc pl-6">
            <li>Voce deve ter pelo menos 18 anos e capacidade civil</li>
            <li>Deve representar uma empresa ou profissional autonomo legalmente constituido</li>
            <li>Informacoes fornecidas devem ser verdadeiras, atuais e completas</li>
            <li>Voce e responsavel por manter credenciais seguras e por toda atividade na sua conta</li>
            <li>Notifique imediatamente <a href="mailto:contato@inboxcrm.com.br">contato@inboxcrm.com.br</a> em caso de uso nao autorizado</li>
          </ul>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">4. Planos e pagamento</h2>
          <ul className="list-disc pl-6">
            <li>Cobramos por organizacao em ciclo mensal ou anual conforme plano contratado</li>
            <li>Pagamentos processados via Asaas (cartao, boleto, Pix)</li>
            <li>Inadimplencia superior a 7 dias bloqueia acesso a plataforma</li>
            <li>Inadimplencia superior a 30 dias enseja cancelamento e exclusao de dados conforme Politica de Privacidade</li>
            <li>Reajuste anual com indice IPCA ou indice equivalente, com 30 dias de notificacao</li>
            <li>Cancelamento a qualquer tempo via /reseller/subscription, sem multa</li>
            <li>Reembolso pro-rata em caso de defeito tecnico imputavel ao InboxCRM</li>
          </ul>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">5. Uso aceitavel</h2>
          <p>Voce concorda em <strong>NAO</strong> usar o InboxCRM para:</p>
          <ul className="list-disc pl-6">
            <li>Enviar SPAM, phishing ou mensagens nao solicitadas</li>
            <li>Violar a Lei Geral de Protecao de Dados (LGPD) ou direitos de terceiros</li>
            <li>Distribuir malware, virus ou conteudo malicioso</li>
            <li>Praticar discurso de odio, assedio, fraude, golpe, esquema piramide</li>
            <li>Enviar mensagens politico-partidarias massivas em periodo eleitoral sem autorizacao do TSE</li>
            <li>Violar os <a href="https://www.whatsapp.com/legal/business-policy" target="_blank" rel="noopener noreferrer">Termos do WhatsApp Business</a></li>
            <li>Violar os <a href="https://help.instagram.com/581066165581870" target="_blank" rel="noopener noreferrer">Termos do Instagram</a></li>
            <li>Fazer reverse engineering, copiar ou redistribuir o software</li>
            <li>Contornar limites tecnicos, rate limits ou medidas de seguranca</li>
            <li>Acessar contas, organizacoes ou dados de terceiros sem autorizacao</li>
          </ul>
          <p>
            Violacao destes termos pode resultar em suspensao imediata sem reembolso e responsabilizacao civil/criminal.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">6. Conformidade WhatsApp e Instagram</h2>
          <p>
            Ao conectar canais Meta (WhatsApp Business Platform e Instagram), voce declara e garante que:
          </p>
          <ul className="list-disc pl-6">
            <li>Possui autorizacao legitima para usar o numero/conta conectado</li>
            <li>Cumprira os Termos do WhatsApp Business Platform e Plataform Terms da Meta</li>
            <li>Obteve consentimento opt-in dos contatos finais antes de enviar mensagens proativas</li>
            <li>Respeitara opt-outs (STOP, descadastrar, etc) imediatamente</li>
            <li>Usara apenas templates aprovados pela Meta para mensagens fora da janela 24h de atendimento</li>
            <li>Nao usara o canal para finalidades proibidas pela politica do WhatsApp Business (drogas, armas, vapes, etc)</li>
          </ul>
          <p>
            Voce e o <strong>controlador</strong> dos dados dos contatos finais sob a LGPD. InboxCRM atua como
            <strong> operador</strong> processando seus dados conforme suas instrucoes.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">7. Propriedade intelectual</h2>
          <ul className="list-disc pl-6">
            <li>InboxCRM (software, logo, marca, codigo) e propriedade da EcoUp Digital LTDA</li>
            <li>Voce mantem propriedade integral sobre seu conteudo (mensagens, contatos, dados de clientes finais)</li>
            <li>Concede ao InboxCRM licenca limitada para processar seu conteudo apenas para operar o servico</li>
            <li>Pode exportar seus dados a qualquer tempo via /app/settings (LGPD art. 18, V)</li>
          </ul>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">8. Limitacao de responsabilidade</h2>
          <p>
            O InboxCRM e fornecido "como esta" e "conforme disponivel". Na maxima extensao permitida por lei:
          </p>
          <ul className="list-disc pl-6">
            <li>Nao garantimos que o servico sera ininterrupto, livre de erros ou totalmente seguro</li>
            <li>Nao nos responsabilizamos por indisponibilidades de terceiros (Meta, Supabase, Vercel, Asaas)</li>
            <li>Nao nos responsabilizamos por perdas indiretas, lucros cessantes ou danos consequenciais</li>
            <li>Responsabilidade total agregada limitada ao valor pago pelo cliente nos ultimos 12 meses</li>
          </ul>
          <p>
            Estes limites nao se aplicam a dolo, fraude ou violacoes de direitos do consumidor (CDC).
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">9. SLA</h2>
          <ul className="list-disc pl-6">
            <li>Disponibilidade alvo: 99.5% mensal (excluidas janelas de manutencao programada)</li>
            <li>Janelas de manutencao programada: notificadas com 48h de antecedencia</li>
            <li>Suporte: chat in-app de seg a sex, 9h-18h (BRT). Email 24/7 com resposta em ate 24h util</li>
          </ul>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">10. Termino e suspensao</h2>
          <ul className="list-disc pl-6">
            <li>Voce pode cancelar a qualquer tempo via configuracoes da plataforma</li>
            <li>Apos cancelamento: 30 dias para exportar dados, depois sao eliminados (exceto dados de retencao legal)</li>
            <li>Podemos suspender ou encerrar contas que violarem estes Termos com aviso previo de 7 dias (ou imediato em caso grave)</li>
            <li>Em caso de descontinuacao da plataforma, daremos 90 dias de aviso para migracao</li>
          </ul>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">11. Alteracoes</h2>
          <p>
            Podemos atualizar estes Termos. Mudancas materiais serao comunicadas via email e/ou banner na plataforma com
            15 dias de antecedencia. Continuar usando o servico apos esse prazo significa aceitacao das mudancas.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">12. Lei aplicavel e foro</h2>
          <p>
            Estes Termos sao regidos pelas leis da Republica Federativa do Brasil. Disputas serao resolvidas no foro da
            comarca de Novo Hamburgo, RS, Brasil, salvo direito de consumidores conforme CDC.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">13. Contato</h2>
          <p>
            EcoUp Digital LTDA<br />
            CNPJ 37.283.718/0001-42<br />
            Novo Hamburgo, RS, Brasil<br />
            Email: <a href="mailto:contato@inboxcrm.com.br">contato@inboxcrm.com.br</a>
          </p>
        </section>
      </main>
    </div>
  );
}
