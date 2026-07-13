import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

export default function PrivacyPolicy() {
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
        <h1 className="text-3xl font-bold mb-2">Politica de Privacidade</h1>
        <p className="text-sm text-muted-foreground mb-8">Ultima atualizacao: 06 de maio de 2026</p>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">1. Quem somos</h2>
          <p>
            InboxCRM e uma plataforma SaaS de CRM com atendimento via WhatsApp, Instagram e outros canais de mensageria,
            operada pela <strong>EcoUp Digital LTDA</strong>, CNPJ 37.283.718/0001-42, com sede em Novo Hamburgo, RS, Brasil.
          </p>
          <p>
            Esta politica descreve como coletamos, usamos, armazenamos e protegemos seus dados pessoais, em conformidade
            com a Lei Geral de Protecao de Dados (LGPD - Lei 13.709/2018) e o General Data Protection Regulation (GDPR).
          </p>
          <p>
            Contato do encarregado (DPO): <a href="mailto:dpo@inboxcrm.com.br">dpo@inboxcrm.com.br</a>
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">2. Quem sao os titulares dos dados</h2>
          <p>Tratamos dados de tres categorias de titulares:</p>
          <ul className="list-disc pl-6">
            <li><strong>Usuarios da plataforma</strong> (clientes B2B que contratam o InboxCRM): operadores, gestores e administradores das organizacoes que usam nosso software.</li>
            <li><strong>Contatos finais</strong>: pessoas que se comunicam com nossos clientes via WhatsApp, Instagram ou outros canais (ex: clientes finais das empresas que usam o InboxCRM).</li>
            <li><strong>Visitantes do site institucional</strong>: pessoas que acessam <a href="https://inboxcrm.com.br">inboxcrm.com.br</a> sem login.</li>
          </ul>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">3. Quais dados coletamos</h2>

          <h3 className="text-xl font-semibold mt-4 mb-2">3.1 De usuarios da plataforma</h3>
          <ul className="list-disc pl-6">
            <li>Nome completo, email, telefone</li>
            <li>Credenciais de acesso (senha hash)</li>
            <li>Dados da organizacao (razao social, CNPJ, endereco)</li>
            <li>Dados de pagamento (processados via Asaas, nao armazenamos cartao)</li>
            <li>Logs de acesso (IP, user agent, timestamps)</li>
            <li>Tokens de integracao (WhatsApp, Instagram, Asaas) - criptografados em repouso (AES-256-GCM)</li>
          </ul>

          <h3 className="text-xl font-semibold mt-4 mb-2">3.2 De contatos finais (mensageria)</h3>
          <p>
            Quando uma empresa cliente do InboxCRM conecta seu WhatsApp Business Platform (Meta Cloud API) ou outro canal,
            recebemos e armazenamos:
          </p>
          <ul className="list-disc pl-6">
            <li>Numero de telefone do contato (formato E.164)</li>
            <li>Nome de perfil declarado pelo contato no WhatsApp</li>
            <li>Conteudo das mensagens trocadas (texto, audio, imagem, video, documento, sticker, localizacao)</li>
            <li>Metadados das mensagens (timestamp, status de entrega, leitura, reaction)</li>
            <li>ID do Instagram (quando aplicavel)</li>
          </ul>
          <p>
            <strong>Importante:</strong> nos atuamos como <strong>operador</strong> (processor) destes dados.
            A empresa cliente do InboxCRM e o <strong>controlador</strong> (controller) e e responsavel por obter o
            consentimento dos contatos finais conforme a LGPD/GDPR e os Termos do Meta WhatsApp Business.
          </p>

          <h3 className="text-xl font-semibold mt-4 mb-2">3.3 De visitantes do site</h3>
          <ul className="list-disc pl-6">
            <li>IP, user agent, paginas visitadas</li>
            <li>Cookies tecnicos e de analytics (com consentimento)</li>
          </ul>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">4. Por que tratamos seus dados (bases legais LGPD)</h2>
          <ul className="list-disc pl-6">
            <li><strong>Execucao de contrato</strong> (art. 7, V LGPD): prestacao do servico SaaS aos clientes</li>
            <li><strong>Consentimento</strong> (art. 7, I): comunicacoes de marketing, cookies nao-essenciais</li>
            <li><strong>Cumprimento de obrigacao legal</strong> (art. 7, II): retencao fiscal, ordens judiciais</li>
            <li><strong>Legitimo interesse</strong> (art. 7, IX): seguranca da plataforma, prevencao de fraude</li>
          </ul>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">5. Compartilhamento e sub-processadores</h2>
          <p>
            Para operar a plataforma, compartilhamos dados estritamente necessarios com os seguintes sub-processadores:
          </p>
          <table className="w-full border-collapse my-4">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left py-2 px-2">Sub-processador</th>
                <th className="text-left py-2 px-2">Finalidade</th>
                <th className="text-left py-2 px-2">Localizacao</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-border">
                <td className="py-2 px-2">Supabase (Stripe, Inc.)</td>
                <td className="py-2 px-2">Banco de dados, autenticacao, storage, edge functions</td>
                <td className="py-2 px-2">South America (sa-east-1)</td>
              </tr>
              <tr className="border-b border-border">
                <td className="py-2 px-2">Vercel Inc.</td>
                <td className="py-2 px-2">Hospedagem do frontend</td>
                <td className="py-2 px-2">Global CDN</td>
              </tr>
              <tr className="border-b border-border">
                <td className="py-2 px-2">Meta Platforms Inc.</td>
                <td className="py-2 px-2">WhatsApp Business Platform, Instagram Graph API</td>
                <td className="py-2 px-2">EUA / Irlanda</td>
              </tr>
              <tr className="border-b border-border">
                <td className="py-2 px-2">Anthropic / OpenAI / Google</td>
                <td className="py-2 px-2">Processamento de IA (apenas se cliente habilitar agente IA)</td>
                <td className="py-2 px-2">EUA</td>
              </tr>
              <tr className="border-b border-border">
                <td className="py-2 px-2">Asaas Gestao Financeira S.A.</td>
                <td className="py-2 px-2">Processamento de pagamentos</td>
                <td className="py-2 px-2">Brasil</td>
              </tr>
              <tr className="border-b border-border">
                <td className="py-2 px-2">Resend Inc.</td>
                <td className="py-2 px-2">Envio de emails transacionais</td>
                <td className="py-2 px-2">EUA</td>
              </tr>
            </tbody>
          </table>
          <p>
            Transferencia internacional de dados ocorre com base em Standard Contractual Clauses (SCCs) e/ou decisoes de
            adequacao da ANPD/UE. Lista completa atualizada em <a href="mailto:dpo@inboxcrm.com.br">dpo@inboxcrm.com.br</a>.
          </p>
          <p>
            <strong>Nao vendemos seus dados</strong> e nao compartilhamos com terceiros para fins de marketing.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">6. Retencao</h2>
          <ul className="list-disc pl-6">
            <li>Mensagens e conversas: enquanto a conta cliente estiver ativa + 90 dias apos cancelamento</li>
            <li>Logs de acesso: 6 meses</li>
            <li>Dados fiscais: 5 anos (obrigacao legal)</li>
            <li>Backups criptografados: 30 dias</li>
          </ul>
          <p>
            Apos esses prazos, dados sao apagados permanentemente ou anonimizados.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">7. Seus direitos (LGPD/GDPR)</h2>
          <p>Voce tem direito a:</p>
          <ul className="list-disc pl-6">
            <li>Confirmar a existencia de tratamento</li>
            <li>Acessar seus dados</li>
            <li>Corrigir dados incompletos, inexatos ou desatualizados</li>
            <li>Anonimizar, bloquear ou eliminar dados desnecessarios ou tratados em desconformidade</li>
            <li>Portar dados a outro fornecedor</li>
            <li>Eliminar dados tratados com base em consentimento</li>
            <li>Revogar consentimento</li>
            <li>Opor-se a tratamento</li>
            <li>Reclamar a ANPD</li>
          </ul>
          <p>
            Para exercer seus direitos: <a href="mailto:dpo@inboxcrm.com.br">dpo@inboxcrm.com.br</a> ou
            via formulario em <Link to="/data-deletion">/data-deletion</Link>.
          </p>
          <p>Resposta em ate 15 dias (LGPD) ou 30 dias (GDPR).</p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">8. Seguranca</h2>
          <ul className="list-disc pl-6">
            <li>Tokens de API criptografados em repouso (AES-256-GCM)</li>
            <li>HTTPS/TLS 1.3 em transito</li>
            <li>Row-Level Security (RLS) Postgres por organizacao</li>
            <li>Webhook signatures HMAC SHA-256 (Meta X-Hub-Signature-256)</li>
            <li>Rate limiting e DDoS protection</li>
            <li>Auditoria de acesso administrativo</li>
            <li>Backups criptografados e versionados</li>
          </ul>
          <p>
            Em caso de incidente de seguranca com risco a titulares, comunicaremos a ANPD e voce em ate 72h.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">9. WhatsApp Business Platform (Meta)</h2>
          <p>
            Quando uma empresa cliente conecta o WhatsApp oficial via Meta Cloud API atraves do Embedded Signup:
          </p>
          <ul className="list-disc pl-6">
            <li>Recebemos um token de acesso da Meta autorizado pelo cliente, criptografado e armazenado em nossos servidores</li>
            <li>Recebemos webhooks da Meta com eventos do WABA do cliente (mensagens, status, qualidade do numero)</li>
            <li>Operamos sob os <a href="https://www.whatsapp.com/legal/business-policy" target="_blank" rel="noopener noreferrer">Termos da WhatsApp Business</a> e <a href="https://developers.facebook.com/devpolicy/" target="_blank" rel="noopener noreferrer">Plataform Terms da Meta</a></li>
            <li>Cliente pode revogar acesso a qualquer momento desconectando o canal em /app/channels ou removendo a permissao no Business Manager Meta</li>
            <li>Apos desconexao, dados de mensagem sao retidos pelo prazo da secao 6, depois eliminados</li>
          </ul>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">10. Cookies</h2>
          <p>
            Usamos cookies estritamente necessarios (sessao de login) e, com seu consentimento, cookies de analytics
            anonimizados. Voce pode gerenciar preferencias no banner de cookies ou nas configuracoes do navegador.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">11. Criancas e adolescentes</h2>
          <p>
            O InboxCRM nao e direcionado a menores de 18 anos. Nao coletamos dados de menores conscientemente.
            Se voce e responsavel e identificou tratamento indevido, contate <a href="mailto:dpo@inboxcrm.com.br">dpo@inboxcrm.com.br</a>.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">12. Atualizacoes</h2>
          <p>
            Esta politica pode ser atualizada. Mudancas materiais serao notificadas via email e/ou banner na plataforma
            com 15 dias de antecedencia.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">13. Lei aplicavel e foro</h2>
          <p>
            Esta politica e regida pelas leis da Republica Federativa do Brasil. Foro da comarca de Novo Hamburgo, RS,
            ressalvado direito de consumidores conforme legislacao aplicavel.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-3">14. Contato</h2>
          <p>
            EcoUp Digital LTDA<br />
            CNPJ 37.283.718/0001-42<br />
            Novo Hamburgo, RS, Brasil<br />
            Email: <a href="mailto:contato@inboxcrm.com.br">contato@inboxcrm.com.br</a><br />
            DPO: <a href="mailto:dpo@inboxcrm.com.br">dpo@inboxcrm.com.br</a>
          </p>
        </section>
      </main>
    </div>
  );
}
