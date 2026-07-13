# InboxCRM Community

CRM open-source multi-tenant com **Inbox unificado** (WhatsApp + Instagram), **pipeline Kanban**, **automações visuais**, **campanhas** e **AI Hub**.

Este repositório é a edição **Community** do motor InboxCRM (base do produto da [EcoUp](https://ecoup.digital)): código pronto para alunos e makers **clonarem, subirem a própria instância e customizarem**.

> **Licença:** MIT — use, estude, modifique e construa o seu.

---


## Para alunos: instalar com ajuda de IA

1. Abra o Claude Code (ou outra IA de código).  
2. Use o prompt pronto: **[docs/getting-started/PROMPT-PARA-IA.md](./docs/getting-started/PROMPT-PARA-IA.md)**  
3. Cole também o link deste repo: `https://github.com/Ecoupdigital/inboxcrm-community`  

A IA recebe o roteiro completo (Supabase, secrets, Edge Functions, frontend, bootstrap, WhatsApp com os cuidados SaaS ≠ sua instância).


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

Cada pasta em `supabase/functions/` (exceto `_shared/`) é uma function. Deploy de todas:

```bash
export SUPABASE_ACCESS_TOKEN=sbp_...   # https://supabase.com/dashboard/account/tokens
npx supabase link --project-ref SEU_PROJECT_REF
npx supabase secrets set --project-ref SEU_PROJECT_REF --env-file supabase/secrets.env
npx supabase functions deploy --project-ref SEU_PROJECT_REF
```

Uma function só (ex.: depois de editar o webhook):

```bash
npx supabase functions deploy whatsapp-cloud-webhook --project-ref SEU_PROJECT_REF
```

O script `scripts/standalone/deploy-instance.sh` (ver [INSTALL.md](./INSTALL.md)) já roda o deploy de todas. Lista real: `ls supabase/functions`.

### 4. Frontend

```bash
npm run dev
```

Abra o app, faça login e configure a organização, um canal WhatsApp e um pipeline.

Guia completo e honesto (bootstrap de org, secrets, crons): **[INSTALL.md](./INSTALL.md)**.

---

## WhatsApp oficial: SaaS EcoUp ≠ instância Community

O **código** do canal WhatsApp Cloud API no Community é o mesmo motor do produto EcoUp. A **configuração Meta e o webhook não vêm plugados** no app da EcoUp — cada deploy (seu notebook, VPS do aluno, white-label) precisa do **próprio** pacote de credenciais.

Se você copiar env/secrets do SaaS de produção para uma instância Community, o fluxo pode apontar para o app Meta errado, misturar WABA/números ou quebrar assinatura de webhook.

### O que é igual (código)

- Edge Functions `whatsapp-cloud-*` (webhook, send, oauth, templates, media…)
- UI: **Embedded Signup** + conexão **manual**
- Canais paralelos: UazAPI (não-oficial) e Gupshup (não misture secrets)

### O que é por instância (config)

| Camada | Onde | Exemplo |
|--------|------|---------|
| Projeto Supabase | Dashboard Supabase | `YOUR_PROJECT_REF` |
| URL do webhook Meta | Meta → WhatsApp → Configuration | `https://YOUR_PROJECT_REF.supabase.co/functions/v1/whatsapp-cloud-webhook` |
| App Meta | [developers.facebook.com](https://developers.facebook.com/apps) | App ID + App Secret **desta** instalação (ou app de turma controlado por você) |
| Secrets backend | `supabase secrets set` | ver `supabase/secrets.example` (seção Meta) |
| Frontend Vite | `.env` | `VITE_META_WA_APP_ID`, `VITE_META_WHATSAPP_CONFIG_ID` |
| CORS / URL pública | secrets `CORS_ALLOWED_ORIGINS`, `APP_URL` | domínio **deste** frontend |

### Dois caminhos no app

1. **Embedded Signup** (“Conectar com Facebook”)  
   - Frontend: `VITE_META_WA_APP_ID` + `VITE_META_WHATSAPP_CONFIG_ID` (nome exato — **não** `VITE_META_WA_CONFIG_ID`)  
   - Backend: `META_APP_ID`, `META_APP_SECRET`, `META_WHATSAPP_GLOBAL_VERIFY_TOKEN`, `META_OAUTH_REDIRECT_URI`  
   - Sem os VITE_*, o botão fica desabilitado; o fluxo manual continua.

2. **Manual** (Phone Number ID + token + WABA)  
   - Não depende do Embedded Signup  
   - Ainda exige secrets Meta no backend + webhook no painel apontando para **esta** instância

### Checklist (instância nova com WhatsApp oficial)

1. Criar (ou reutilizar com cuidado) um **app Meta** com produto WhatsApp  
2. Configurar webhook → URL do **Supabase desta instância** + o mesmo `META_WHATSAPP_GLOBAL_VERIFY_TOKEN`  
3. `supabase secrets set` com a seção Meta de `supabase/secrets.example`  
4. Setar `CORS_ALLOWED_ORIGINS` e `APP_URL` para o frontend desta instância  
5. Preencher `.env` do frontend (`VITE_SUPABASE_*` + opcional `VITE_META_WA_*`)  
6. Deploy das Edge Functions (`supabase functions deploy`)  
7. Em **Canais**, conectar via Embedded Signup **ou** manual  
8. **Não** reutilizar `META_APP_SECRET` / verify token / webhook do SaaS EcoUp em ambientes de aluno sem intenção explícita  

Guia detalhado do app Meta: [`docs/setup/META_APP_SETUP_GUIDE.md`](./docs/setup/META_APP_SETUP_GUIDE.md).  
Secrets e install completo: [`INSTALL.md`](./INSTALL.md) + [`supabase/secrets.example`](./supabase/secrets.example).

### UazAPI (não-oficial)

Caminho separado (QR / servidor UazAPI). Secrets: `UAZAPI_*` em `secrets.example`. Não usa App Meta nem `whatsapp-cloud-webhook`.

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
