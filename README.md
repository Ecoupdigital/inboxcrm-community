# InboxCRM Community

CRM open-source multi-tenant com **Inbox unificado** (WhatsApp + Instagram), **pipeline Kanban**, **automações visuais**, **campanhas** e **AI Hub**.

Este repositório é a edição **Community** do motor InboxCRM (base do produto da [EcoUp](https://ecoup.digital)): código pronto para alunos e makers **clonarem, subirem a própria instância e customizarem**.

> **Licença:** MIT — use, estude, modifique e construa o seu.

---

## O que vem na caixa

| Módulo | O que faz |
|--------|-----------|
| **Inbox** | Conversas WhatsApp (UazAPI / Cloud API / Gupshup) e Instagram DM, atribuição, SLA, snooze, mídia |
| **CRM** | Pipelines e estágios, deals Kanban, valor, atividades, produtos no deal |
| **Contatos** | Cadastro, tags, import/export, perfil unificado |
| **Campanhas & Impulsos** | Disparo em massa e sequências |
| **Automações** | Editor visual (React Flow): gatilhos, condições, ações, IA, webhooks |
| **AI Hub** | Agentes, tools, base de conhecimento (RAG), testes |
| **Canais** | Conexão e templates oficiais |
| **Gestão** | Membros, permissões, pipelines, flags por organização |

### O que **não** entra nesta edição

Para manter o repo didático e genérico, **não** incluímos:

- Módulos B2B de cliente (pedidos ERP/Omie, RFM comercial custom)
- Painel Super Admin / reseller / white-label / billing Asaas da operação EcoUp
- Documentação e planos internos de produção da EcoUp

Você sobe **uma instância sua** (Supabase + frontend) e manda no seu projeto.

---

## Stack

- **Frontend:** React 18 + TypeScript + Vite + TanStack Query + Tailwind + shadcn/ui + React Flow  
- **Backend:** Supabase (PostgreSQL + RLS multi-tenant + Edge Functions Deno + Auth + Storage + pgvector)  
- **Mensageria:** UazAPI, WhatsApp Cloud API, Gupshup, Instagram  

---

## Quick start

### 1. Clonar e instalar

```bash
git clone https://github.com/Ecoupdigital/inboxcrm-community.git
cd inboxcrm-community
npm install
```

### 2. Projeto Supabase

1. Crie um projeto em [supabase.com](https://supabase.com)
2. Copie URL e anon key
3. Configure o CLI e rode as migrations (veja [INSTALL.md](./INSTALL.md) e [docs/getting-started](./docs/getting-started/README.md))

```bash
cp .env.example .env
# edite VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY

npx supabase link --project-ref SEU_PROJECT_REF
# Aplique migrations com o fluxo documentado em INSTALL.md
# (preferir psql + schema_migrations em instâncias sérias; db push só se souber o risco)
```

### 3. Edge Functions

```bash
npx supabase functions deploy
# ou faça deploy função a função — lista em docs/
```

### 4. Frontend

```bash
npm run dev
```

Abra o app, faça login e configure a organização, um canal WhatsApp e um pipeline.

Guia completo e honesto (bootstrap de org, secrets, crons): **[INSTALL.md](./INSTALL.md)**.

---

## Scripts

```bash
npm run dev       # dev server
npm run build     # build de produção
npm run preview   # preview do build
npm run lint      # ESLint
```

---

## Estrutura

```
src/
  pages/          # rotas (inbox, crm, contacts, automations, ai-hub...)
  components/     # UI por domínio
  hooks/          # React Query + domínio
  contexts/       # Auth + Organization (RLS session)
  lib/            # utilitários, feature flags, automation
supabase/
  migrations/     # schema PostgreSQL + RLS
  functions/      # Edge Functions (webhooks, IA, campanhas, automações)
docs/             # arquitetura, setup, guias
INSTALL.md        # instalação standalone passo a passo
```

Multi-tenant: tudo escopado por `org_id` com **Row Level Security**. O `OrganizationProvider` define a sessão antes de carregar dados.

---

## Documentação

| Doc | Conteúdo |
|-----|----------|
| [INSTALL.md](./INSTALL.md) | Subir instância do zero |
| [docs/getting-started](./docs/getting-started/README.md) | Roteiro para alunos |
| [docs/architecture](./docs/architecture/) | Arquitetura e banco |
| [docs/guides](./docs/guides/) | Automações, campanhas, etc. |
| [docs/setup](./docs/setup/) | Edge functions, Instagram, deploys |
| [docs/standalone/FLAGS.md](./docs/standalone/FLAGS.md) | Feature flags por org |

---

## Para alunos (ideias de projeto)

1. **White-label da sua marca** — landing, cores, nome  
2. **SDR com IA** — agente no AI Hub + automação no WhatsApp  
3. **Novo canal** — adaptar webhook/send no padrão das Edge Functions  
4. **Novos nós de automação** — catálogo + executor  
5. **CRM de nicho** — campos custom, pipelines e dashboards  

Faça fork, suba no **seu** Supabase e itere. PRs de melhoria genérica são bem-vindos.

---

## Segurança

- **Nunca** commite `.env`, service role key ou tokens de canal  
- Rotacione qualquer credencial se vazou em histórico  
- Em produção: HTTPS, secrets no Supabase, RLS sempre ligado  

---

## Origem e comunidade

Mantido pela **EcoUp Digital** para a comunidade de quem constrói com IA e automação.

- Site: https://ecoup.digital  
- Issues: use o GitHub Issues deste repo  

---

## Licença

[MIT](./LICENSE) © EcoUp Digital
