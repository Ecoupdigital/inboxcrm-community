# 🚀 InboxCRM Deal Flow

<div align="center">

![InboxCRM Logo](src/assets/hero-crm.jpg)

**Sistema CRM Completo com Inbox Unificado e Pipeline de Vendas**

[![React](https://img.shields.io/badge/React-18.3.1-blue.svg)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8.3-blue.svg)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Latest-green.svg)](https://supabase.com/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4.17-38B2AC.svg)](https://tailwindcss.com/)
[![License](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[Demo](https://lovable.dev/projects/325fd213-b3de-4a62-96c1-1595f98a8861) • [Documentação](#-documentação) • [Contribuir](#-contribuindo)

</div>

---

## 📋 Sobre o Projeto

O **InboxCRM Deal Flow** é uma aplicação CRM moderna e completa que unifica comunicação multi-canal, gestão de contatos, pipeline de vendas e automação em uma única plataforma. Desenvolvido com as mais recentes tecnologias web, oferece uma experiência fluida e escalável para equipes de vendas e atendimento.

### ✨ Principais Funcionalidades

🔥 **Inbox Unificado**
- WhatsApp, Instagram, Email e WebChat em um só lugar
- Mensagens em tempo real com WebSockets
- Gravação e envio de áudio
- Suporte completo a mídia (imagens, vídeos, documentos)

💼 **CRM Kanban**
- Pipeline visual com drag & drop
- Gestão completa de deals e oportunidades
- Automação baseada em regras
- Relatórios e métricas em tempo real

👥 **Gestão de Contatos**
- Base unificada de contatos
- Histórico completo de interações
- Campos customizáveis
- Segmentação avançada

⚙️ **Canais Integrados**
- UazAPI (WhatsApp Business)
- Configuração simplificada
- Webhooks automáticos
- Fallback e retry inteligente

📊 **Dashboard Inteligente**
- Métricas em tempo real
- Gráficos interativos
- Atividades recentes
- KPIs personalizáveis

---

## 🛠️ Stack Tecnológica

### Frontend
- **React 18.3.1** - Framework principal
- **TypeScript 5.8.3** - Tipagem estática
- **Vite 5.4.19** - Build tool ultra-rápido
- **Tailwind CSS 3.4.17** - Framework CSS utilitário
- **shadcn/ui** - Componentes acessíveis e customizáveis

### Estado & Dados
- **React Query 5.83.0** - Gerenciamento de estado servidor
- **React Hook Form 7.61.1** - Formulários performáticos
- **Zod 3.25.76** - Validação de esquemas

### Backend & Database
- **Supabase** - Backend-as-a-Service completo
- **PostgreSQL** - Banco de dados relacional
- **Row Level Security** - Segurança multi-tenant
- **Edge Functions** - Serverless functions

### Funcionalidades Especiais
- **@dnd-kit** - Drag and drop para pipeline
- **Real-time WebSockets** - Atualizações instantâneas
- **PWA Ready** - Instalável como app nativo
- **Responsive Design** - Funciona em qualquer dispositivo

---

## 🚀 Início Rápido

### Pré-requisitos
- Node.js 18+ e npm/yarn
- Conta no [Supabase](https://supabase.com)
- Conta na [UazAPI](https://uazapi.com) (para WhatsApp)

### Instalação

1. **Clone o repositório**
```bash
git clone https://github.com/seu-usuario/inbox-deal-flow.git
cd inbox-deal-flow
```

2. **Instale as dependências**
```bash
npm install
# ou
yarn install
```

3. **Configure as variáveis de ambiente**
```bash
cp .env.example .env
```

Edite o arquivo `.env`:
```env
VITE_SUPABASE_URL=https://seu-projeto.supabase.co
VITE_SUPABASE_ANON_KEY=sua_chave_publica_aqui
```

4. **Execute o projeto**
```bash
npm run dev
# ou
yarn dev
```

5. **Acesse no navegador**
```
http://localhost:5173
```

### Setup do Banco de Dados

1. **Crie um projeto no Supabase**
2. **Execute as migrações**
```bash
# Instale a CLI do Supabase
npm install -g supabase

# Faça login
supabase login

# Link o projeto
supabase link --project-ref seu-project-ref

# Execute as migrações
supabase db push
```

3. **Configure as Edge Functions**
```bash
# Deploy das functions
supabase functions deploy uazapi-send
supabase functions deploy uazapi-webhook
```

---

## 📖 Documentação

### 📚 Documentação Completa
- **[Arquitetura do Sistema](doc/ARQUITETURA_SISTEMA.md)** - Visão geral técnica e padrões
- **[APIs e Integrações](doc/APIs_INTEGRACOES.md)** - Documentação de todas as APIs
- **[Estrutura de Componentes](doc/COMPONENTES_ESTRUTURA.md)** - Guia dos componentes React
- **[Esquema do Banco de Dados](doc/BANCO_DADOS_ESQUEMA.md)** - Documentação completa do BD

### 🔧 Guias Técnicos
- **[Documentação Técnica](doc/DOCUMENTACAO_TECNICA.md)** - Guia técnico completo
- **[Troubleshooting UazAPI](doc/TROUBLESHOOTING_UAZAPI.md)** - Resolução de problemas
- **[Debug UazAPI](doc/DEBUG_UAZAPI.md)** - Guia de debug local

### 🎯 Guias Rápidos
- [Configuração de Canais](#configuração-de-canais)
- [Personalizando o Pipeline](#personalizando-o-pipeline)
- [Integrações Webhook](#integrações-webhook)

---

## 🎨 Screenshots

<div align="center">

### Dashboard Principal
![Dashboard](src/assets/hero-crm.jpg)

### Inbox Unificado
*Interface de chat em tempo real com suporte a múltiplos canais*

### Pipeline CRM
*Kanban board com drag & drop para gestão de deals*

### Gestão de Contatos
*Base completa de contatos com histórico de interações*

</div>

---

## ⚙️ Configuração Avançada

### Configuração de Canais

#### WhatsApp (UazAPI)
1. Acesse `/app/channels`
2. Clique em "Adicionar Canal"
3. Selecione "WhatsApp (UazAPI)"
4. Configure:
   - **Token**: Sua API key da UazAPI
   - **Base URL**: `https://api.uazapi.com`
   - **Nome da Instância**: Nome da sua instância

#### Webhook Configuration
Configure o webhook na UazAPI:
```
URL: https://seu-projeto.supabase.co/functions/v1/uazapi-webhook
Eventos: messages, message_status, connection
```

### Personalizando o Pipeline

1. **Acesse** `/app/crm`
2. **Clique** em "Configurar Pipeline"
3. **Adicione/Edite** estágios conforme sua necessidade
4. **Configure** automações baseadas em tags e intenções

### Variáveis de Ambiente

```env
# Supabase
VITE_SUPABASE_URL=https://seu-projeto.supabase.co
VITE_SUPABASE_ANON_KEY=sua_chave_publica

# UazAPI (configurado via interface)
# Cada canal tem sua própria configuração

# Opcional: Analytics
VITE_GOOGLE_ANALYTICS_ID=GA_MEASUREMENT_ID
```

---

## 🏗️ Arquitetura

### Visão Geral
```mermaid
graph TB
    subgraph "Frontend"
        REACT[React App]
        COMPONENTS[Components]
        HOOKS[Custom Hooks]
        PAGES[Pages]
    end
    
    subgraph "Backend"
        SUPABASE[Supabase]
        POSTGRES[PostgreSQL]
        AUTH[Supabase Auth]
        STORAGE[Storage]
        EDGES[Edge Functions]
    end
    
    subgraph "External"
        UAZAPI[UazAPI]
        WEBHOOKS[Webhooks]
    end
    
    REACT --> HOOKS
    HOOKS --> SUPABASE
    SUPABASE --> POSTGRES
    SUPABASE --> AUTH
    SUPABASE --> STORAGE
    EDGES --> UAZAPI
    UAZAPI --> WEBHOOKS
    WEBHOOKS --> EDGES
```

### Principais Padrões
- **Multi-tenancy**: Isolamento por organização via RLS
- **Real-time**: WebSockets para atualizações instantâneas
- **Component-driven**: Arquitetura baseada em componentes
- **Hook-based**: Lógica de negócio encapsulada em hooks
- **Type-safe**: TypeScript em todo o codebase

---

## 🧪 Testes

### Executar Testes
```bash
# Testes unitários
npm run test

# Testes com coverage
npm run test:coverage

# Testes e2e (Cypress)
npm run test:e2e
```

### Estrutura de Testes
```
tests/
├── unit/           # Testes unitários (Jest + Testing Library)
├── integration/    # Testes de integração
├── e2e/           # Testes end-to-end (Cypress)
└── fixtures/      # Dados de teste
```

---

## 🚀 Deploy

### Supabase + Vercel (Recomendado)

1. **Deploy do Backend**
```bash
# Deploy das Edge Functions
supabase functions deploy

# Aplicar migrações em produção
supabase db push --linked
```

2. **Deploy do Frontend**
```bash
# Build de produção
npm run build

# Deploy no Vercel
vercel --prod
```

### Variáveis de Ambiente (Produção)
```env
VITE_SUPABASE_URL=https://seu-projeto.supabase.co
VITE_SUPABASE_ANON_KEY=sua_chave_publica_producao
```

### Docker (Opcional)
```bash
# Build da imagem
docker build -t inbox-crm .

# Executar container
docker run -p 3000:3000 inbox-crm
```

---

## 🔧 Desenvolvimento

### Scripts Disponíveis
```bash
npm run dev          # Servidor de desenvolvimento
npm run build        # Build de produção
npm run preview      # Preview da build
npm run lint         # Linting com ESLint
npm run type-check   # Verificação de tipos
```

### Estrutura do Projeto
```
src/
├── components/     # Componentes React organizados por domínio
├── hooks/         # Hooks customizados
├── pages/         # Páginas da aplicação
├── lib/           # Utilitários e configurações
├── integrations/  # Integrações externas
└── contexts/      # Contextos React
```

### Convenções de Código
- **Componentes**: PascalCase (`ContactCard.tsx`)
- **Hooks**: camelCase com prefixo `use` (`useContacts.ts`)
- **Utilitários**: camelCase (`formatPhone.ts`)
- **Constantes**: UPPER_SNAKE_CASE (`API_ENDPOINTS`)

---

## 📊 Performance

### Métricas de Performance
- **First Contentful Paint**: < 1.5s
- **Largest Contentful Paint**: < 2.5s
- **Time to Interactive**: < 3.0s
- **Cumulative Layout Shift**: < 0.1

### Otimizações Implementadas
- ✅ Code splitting por rota
- ✅ Lazy loading de componentes
- ✅ Memoização de componentes pesados
- ✅ Otimização de imagens
- ✅ Service Worker para cache
- ✅ Bundle analysis

### Monitoramento
- **Web Vitals**: Métricas de performance
- **Error Tracking**: Sentry (opcional)
- **Analytics**: Google Analytics (opcional)

---

## 🤝 Contribuindo

### Como Contribuir

1. **Fork** o projeto
2. **Crie** uma branch para sua feature (`git checkout -b feature/AmazingFeature`)
3. **Commit** suas mudanças (`git commit -m 'Add some AmazingFeature'`)
4. **Push** para a branch (`git push origin feature/AmazingFeature`)
5. **Abra** um Pull Request

### Diretrizes
- Siga as convenções de código estabelecidas
- Adicione testes para novas funcionalidades
- Atualize a documentação quando necessário
- Use commits semânticos ([Conventional Commits](https://conventionalcommits.org/))

### Reportar Bugs
Use o [GitHub Issues](https://github.com/seu-usuario/inbox-deal-flow/issues) para reportar bugs. Inclua:
- Descrição clara do problema
- Passos para reproduzir
- Comportamento esperado vs atual
- Screenshots (se aplicável)
- Informações do ambiente

---

## 📈 Roadmap

### v2.1.0 (Em Desenvolvimento)
- [ ] Sistema de notificações push
- [ ] Integração com Instagram Direct
- [ ] Relatórios avançados com filtros
- [ ] API pública para integrações

### v2.2.0 (Planejado)
- [ ] Integração com Telegram
- [ ] Chatbot com IA
- [ ] Sistema de templates de mensagem
- [ ] Integração com CRMs externos

### v3.0.0 (Futuro)
- [ ] Mobile app (React Native)
- [ ] Sistema de campanhas
- [ ] Integração com e-commerce
- [ ] Analytics avançado com ML

---

## 🔐 Segurança

### Práticas de Segurança
- ✅ **Row Level Security** no banco de dados
- ✅ **Autenticação JWT** via Supabase
- ✅ **HTTPS** obrigatório em produção
- ✅ **Sanitização** de inputs do usuário
- ✅ **Rate limiting** nas APIs
- ✅ **Validação** de dados com Zod

### Reportar Vulnerabilidades
Para vulnerabilidades de segurança, envie um email para: security@seudominio.com

---

## 📄 Licença

Este projeto está licenciado sob a Licença MIT - veja o arquivo [LICENSE](LICENSE) para detalhes.

---

## 🙏 Agradecimentos

- **[Supabase](https://supabase.com)** - Backend-as-a-Service incrível
- **[shadcn/ui](https://ui.shadcn.com)** - Sistema de componentes elegante
- **[Lucide](https://lucide.dev)** - Ícones consistentes e bonitos
- **[UazAPI](https://uazapi.com)** - API confiável para WhatsApp
- **[Vercel](https://vercel.com)** - Deploy e hosting fantástico

---

## 📞 Suporte

### Canais de Suporte
- **Documentação**: Consulte os [docs completos](doc/)
- **Issues**: [GitHub Issues](https://github.com/seu-usuario/inbox-deal-flow/issues)
- **Discussões**: [GitHub Discussions](https://github.com/seu-usuario/inbox-deal-flow/discussions)
- **Email**: suporte@seudominio.com

### FAQ
**Q: Como configurar o WhatsApp?**
A: Siga o guia em [Configuração de Canais](#configuração-de-canais)

**Q: O sistema é gratuito?**
A: O código é open-source, mas você precisa de contas no Supabase e UazAPI

**Q: Posso usar outros provedores de WhatsApp?**
A: Sim, o sistema é extensível. Veja [APIs e Integrações](doc/APIs_INTEGRACOES.md)

---

<div align="center">

**Feito com ❤️ para revolucionar a gestão de relacionamento com clientes**

[⭐ Deixe uma estrela](https://github.com/seu-usuario/inbox-deal-flow) • [🐛 Reportar Bug](https://github.com/seu-usuario/inbox-deal-flow/issues) • [💡 Sugerir Feature](https://github.com/seu-usuario/inbox-deal-flow/discussions)

</div>