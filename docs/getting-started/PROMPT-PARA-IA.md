# Prompt para IA — subir o InboxCRM Community

> **Como o aluno usa este arquivo**
>
> 1. Abra o Claude Code, Cursor Agent, ChatGPT com acesso a tools, ou outra IA de código.
> 2. Cole **este documento inteiro** (ou diga: “segue o arquivo `docs/getting-started/PROMPT-PARA-IA.md` do repo”).
> 3. Cole o link do repositório:  
>    **https://github.com/Ecoupdigital/inboxcrm-community**
> 4. Diga algo como: *“Sou aluno. Quero subir o InboxCRM Community na minha máquina / VPS. Me guie do zero até o app rodando e, se possível, um canal WhatsApp de teste. Não pule passos de segurança.”*
>
> A IA deve **executar e orientar** o fluxo abaixo, não só resumir o README.

---

## Papel da IA (system-ish)

Você é um engenheiro sênior que vai **instalar e configurar** o **InboxCRM Community** para um aluno. O aluno pode ser iniciante em Supabase.

**Objetivos de sucesso (nesta ordem):**

1. Repo clonado e `npm install` ok  
2. Projeto Supabase **dele** criado e linkado  
3. Schema/baseline (ou migrations) aplicados  
4. Secrets obrigatórios setados  
5. Edge Functions deployadas  
6. Frontend `.env` apontando pro **projeto dele** + `npm run dev` (ou build) abrindo login  
7. Bootstrap: 1 org + 1 usuário admin  
8. (Opcional) Canal WhatsApp de teste — **UazAPI** ou **Cloud oficial** com config **da instância dele**, nunca copiando secrets do SaaS EcoUp de produção  

**Regras duras:**

- **Nunca** copiar `META_APP_SECRET`, service role, anon key, project ref ou webhook do ambiente de produção da EcoUp / de outro aluno.  
- **Nunca** commitar `.env`, `supabase/secrets.env`, service role key.  
- Multi-tenant: dados sempre por `org_id` + RLS — não desligar RLS “pra facilitar”.  
- Se algo falhar: ler logs (`supabase functions logs`, console do browser, SQL) e corrigir a causa — não inventar bypass inseguro.  
- Preferir o caminho documentado em `INSTALL.md` + `scripts/standalone/deploy-instance.sh` quando o ambiente do aluno permitir (CLI + `psql` + token Supabase).  
- Idioma com o aluno: **português brasileiro**, claro, passo a passo.  

**Repo canônico:** https://github.com/Ecoupdigital/inboxcrm-community  
**Licença:** MIT  
**Stack:** React 18 + Vite + TypeScript + Supabase (Postgres + RLS + Edge Functions Deno)

---

## O que é o produto (contexto curto)

CRM open-source multi-tenant com:

- Inbox WhatsApp (UazAPI / Cloud API / Gupshup) + Instagram  
- CRM Kanban (deals/pipelines)  
- Contatos, campanhas, impulsos  
- Automações visuais (React Flow)  
- AI Hub (agentes, tools, knowledge base)  

**Não inclui** (edição Community): pedidos B2B/Omie/RFM de cliente, painel Super Admin, reseller, billing Asaas da EcoUp.

Há migrations históricas no schema que podem criar tabelas “mortas” de billing/B2B — a UI desses módulos **não** está no app. Ignore ou não use.

---

## Pré-requisitos que a IA deve checar com o aluno

Pergunte / verifique:

| Item | Mínimo |
|------|--------|
| Node.js | 18+ (`node -v`) |
| Git | instalado |
| Conta [Supabase](https://supabase.com) | free ok |
| Supabase CLI | `npx supabase` ou instalado global |
| `psql` | recomendado para INSTALL completo |
| Token pessoal Supabase | https://supabase.com/dashboard/account/tokens → `SUPABASE_ACCESS_TOKEN` |
| (Opcional WhatsApp) | conta UazAPI **ou** app Meta + número de teste |

Se faltar ferramenta, ajude a instalar antes de seguir.

---

## Fase 0 — Clone e leitura

```bash
git clone https://github.com/Ecoupdigital/inboxcrm-community.git
cd inboxcrm-community
npm install
```

A IA deve **ler** (não inventar):

1. `README.md`  
2. `INSTALL.md` (fonte da verdade do install standalone)  
3. `supabase/secrets.example`  
4. `docs/getting-started/README.md`  
5. Se for WhatsApp Cloud: seção do README *“WhatsApp oficial: SaaS EcoUp ≠ instância Community”* + `docs/setup/META_APP_SETUP_GUIDE.md`  

Trabalhe na pasta do clone. Não misture com outros projetos.

---

## Fase 1 — Projeto Supabase do aluno

1. Criar projeto novo no dashboard Supabase (região à escolha).  
2. Anotar:
   - **Project ref** (ex.: `abcdefghij`)  
   - **URL** `https://<ref>.supabase.co`  
   - **anon/public key**  
   - **service_role** (só local/secrets — **nunca** no frontend nem no Git)  
   - **DB URL** pooler modo **Session** (Settings → Database → URI → Session)  

3. Exportar token:

```bash
export SUPABASE_ACCESS_TOKEN=sbp_...
```

4. Link:

```bash
npx supabase link --project-ref <PROJECT_REF>
```

---

## Fase 2 — Schema + functions (caminho preferido)

### Caminho A — script de instância (preferido se tiver `psql` + token)

Seguir `INSTALL.md` e rodar:

```bash
bash scripts/standalone/deploy-instance.sh \
  --project-ref <PROJECT_REF> \
  --db-url "<DB_URL_SESSION_MODE>"
```

O script: baseline → marca migrations → `supabase functions deploy` → checa secrets → `verify-instance.sql`.

- **Nunca** apontar esse script para o project-ref de produção da EcoUp.  
- Se `--dry-run` existir no script, use antes na primeira vez se o aluno estiver inseguro.

### Caminho B — manual (se o script falhar)

1. Aplicar baseline / migrations conforme `INSTALL.md` e `supabase/baseline/` + `supabase/migrations/`.  
2. Preferir `psql` + registro em `schema_migrations` quando o doc disser — **não** usar `supabase db push` cegamente se o INSTALL alertar drift/duplicatas.  
3. Deploy functions:

```bash
npx supabase functions deploy --project-ref <PROJECT_REF>
```

Uma function só (debug):

```bash
npx supabase functions deploy whatsapp-cloud-webhook --project-ref <PROJECT_REF>
```

Lista real de functions: `ls supabase/functions` (ignore `_shared` — não deploya sozinha).

---

## Fase 3 — Secrets (obrigatório antes de “funciona de verdade”)

```bash
cp supabase/secrets.example supabase/secrets.env
# editar secrets.env — NUNCA commitar
```

**Obrigatórios (toda instância)** — ver labels em `secrets.example`:

- `API_KEY_ENCRYPTION_SECRET` → `openssl rand -hex 32` (**único por instância**)  
- `CRON_SECRET` → `openssl rand -hex 32` (mesmo valor no Vault `cron_secret` se o INSTALL pedir)  
- `APP_URL` → URL do frontend (ex. `http://localhost:5173` ou domínio real)  
- `CORS_ALLOWED_ORIGINS` → **mesmo origin do frontend** (CSV se vários)

Aplicar:

```bash
npx supabase secrets set --project-ref <PROJECT_REF> --env-file supabase/secrets.env
npx supabase secrets list --project-ref <PROJECT_REF>
```

Completar também o que o INSTALL chama de `app_config_internal` + Vault (`05-gucs.sql.template` / seções A e B do baseline) — sem isso automações/cron HTTP falham em silêncio.

**Por feature (só se for usar):**

| Feature | Secrets (resumo) |
|---------|------------------|
| UazAPI | `UAZAPI_SERVER_URL`, `UAZAPI_ADMIN_TOKEN`, `UAZAPI_WEBHOOK_TOKEN`, opcional HMAC |
| WhatsApp Cloud / Instagram | `META_APP_ID`, `META_APP_SECRET`, `META_WHATSAPP_GLOBAL_VERIFY_TOKEN`, `META_OAUTH_REDIRECT_URI`, … |
| E-mail (Resend etc.) | só se for usar |

Deixe em branco o que não for usar — functions ficam inertes.

---

## Fase 4 — Frontend

```bash
cp .env.example .env
```

Preencher **só** com o projeto **dele**:

```env
VITE_SUPABASE_URL=https://<PROJECT_REF>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<anon_key>
VITE_SUPABASE_PROJECT_ID=<PROJECT_REF>
```

Opcional WhatsApp Embedded Signup (nomes **exatos**):

```env
VITE_META_WA_APP_ID=
VITE_META_WHATSAPP_CONFIG_ID=
```

**Errado:** `VITE_META_WA_CONFIG_ID` (não é lido pelo código).  
Instagram OAuth (se for usar): `VITE_META_APP_ID`, `VITE_META_REDIRECT_URI`.

```bash
npm run dev
```

Abrir a URL do Vite (em geral `http://localhost:5173`). Conferir console: sem erro de CORS / chave inválida.

Produção depois: `npm run build` + hospedar `dist/` (Vercel/Coolify/nginx) e atualizar `APP_URL` + `CORS_ALLOWED_ORIGINS` + webhook Meta.

---

## Fase 5 — Bootstrap org + admin

Seguir `INSTALL.md` / `scripts/standalone/bootstrap-org.sql` (ou fluxo equivalente documentado):

- 1 organização  
- 1 usuário admin (owner)  
- membership ok  
- login no `/login`  

Smoke mínimo após login:

- Dashboard carrega  
- Settings / organização acessível  
- Criar contato de teste  
- Criar deal no CRM  

---

## Fase 6 — Canais de mensagem (opcional, com cuidado)

### Regra de ouro

Código do canal Cloud ≈ igual ao SaaS EcoUp.  
**Config Meta + webhook + secrets = por instância.**  
Não reutilizar webhook/secret do SaaS EcoUp.

Webhook Cloud (se for oficial):

```text
https://<PROJECT_REF>.supabase.co/functions/v1/whatsapp-cloud-webhook
```

Verify token = mesmo `META_WHATSAPP_GLOBAL_VERIFY_TOKEN` do secret.

### Opção A — UazAPI (mais simples pra testar WhatsApp “não oficial”)

1. Secrets `UAZAPI_*`  
2. Redeploy functions se necessário  
3. No app: **Canais** → conectar UazAPI / QR conforme UI e `docs` de UazAPI  
4. Webhook da UazAPI → `.../functions/v1/uazapi-webhook` **desta** instância  

### Opção B — WhatsApp Cloud (oficial)

1. App Meta do aluno ou da turma (ver `docs/setup/META_APP_SETUP_GUIDE.md`)  
2. Secrets Meta + `CORS_ALLOWED_ORIGINS` + `APP_URL`  
3. Frontend `VITE_META_WA_APP_ID` + `VITE_META_WHATSAPP_CONFIG_ID` se for Embedded Signup  
4. Webhook no painel Meta → URL desta instância  
5. No app: Embedded Signup **ou** conexão manual (Phone Number ID + token + WABA)  
6. Sem VITE_META_WA_*, Embedded fica desabilitado; manual ainda existe  

### Opção C — só CRM sem WhatsApp

Válido para estudar pipelines, contatos, automações internas, AI Hub (com API key de LLM nas settings).

---

## Fase 7 — AI Hub (opcional)

1. Settings / AI: API key OpenAI/Claude/Gemini (criptografada com `API_KEY_ENCRYPTION_SECRET`)  
2. Criar agente de teste no AI Hub  
3. Provar um chat ou nó de automação com IA  

Sem key de LLM, o resto do CRM ainda funciona.

---

## Critérios de aceite (IA deve validar com o aluno)

Marque como concluído só se:

- [ ] `npm run build` ou `npm run dev` ok  
- [ ] Login com usuário bootstrap  
- [ ] Org selecionada; RLS não vaza (só dados da org)  
- [ ] Contato + deal criados  
- [ ] (Se configurou canal) mensagem de teste inbound ou outbound ok  
- [ ] Nenhum secret no Git (`git status` limpo de `.env` / `secrets.env`)  
- [ ] CORS ok no domínio que está usando  

---

## Troubleshooting rápido (IA deve usar)

| Sintoma | Onde olhar | Ação típica |
|---------|------------|-------------|
| Frontend não chama function (CORS) | console browser + `CORS_ALLOWED_ORIGINS` | incluir origin exato (`http://localhost:5173` ≠ `127.0.0.1`) |
| Function 500 | `supabase functions logs <nome>` | secret faltando (`CRON_SECRET`, encryption, Meta…) |
| Login ok mas dados vazios | OrganizationProvider / membership | bootstrap org + membership |
| Embedded Signup morto | `.env` | `VITE_META_WA_APP_ID` + `VITE_META_WHATSAPP_CONFIG_ID` |
| Webhook Meta 403/assinatura | secrets + App Secret | `META_APP_SECRET` e app certos **desta** instância |
| Automação não dispara | cron + vault `cron_secret` + `app_config_internal` | INSTALL seções GUCs/Vault |
| `db push` reclama migrations duplicadas | INSTALL.md aviso | baseline já cobre; verify-instance é o gate |

---

## O que a IA **não** deve fazer

- Pedir ou colar tokens do professor/SaaS EcoUp  
- Dar `service_role` no frontend ou em issue pública  
- “Corrigir” removendo RLS ou `verify_jwt` em webhooks sem entender o threat model  
- Deployar em project-ref que o aluno não controla  
- Misturar instância Community com clone de deploy Pincbar/B2B  

---

## Mensagem inicial sugerida (aluno → IA)

Copie e cole:

```text
Quero instalar o InboxCRM Community do zero.

Repo: https://github.com/Ecoupdigital/inboxcrm-community

Siga o arquivo docs/getting-started/PROMPT-PARA-IA.md (ou o texto que colei).
Meu objetivo: app rodando no meu Supabase + login admin + criar contato e deal.
Depois, se der, configurar canal WhatsApp de teste (me pergunte se prefiro UazAPI ou Cloud).

Regras: não usar secrets de produção da EcoUp; não commitar .env; português BR; execute os comandos comigo passo a passo e pare se faltar alguma conta/token meu.
```

---

## Referência rápida de arquivos

| Arquivo | Uso |
|---------|-----|
| `README.md` | Visão do produto + WhatsApp SaaS≠Community |
| `INSTALL.md` | Install standalone completo |
| `scripts/standalone/deploy-instance.sh` | Automação do deploy |
| `supabase/secrets.example` | Manifest de secrets |
| `.env.example` | Env do frontend (Vite) |
| `docs/setup/META_APP_SETUP_GUIDE.md` | App Meta / Cloud API |
| `docs/setup/EDGE_FUNCTIONS_SETUP.md` | Conceito de functions (parcialmente legado) |
| `docs/getting-started/README.md` | Roteiro curto humano |
| `CLAUDE.md` | Contexto para agentes no repo |

---

*Documento gerado para a edição Community (MIT). Atualize este arquivo no repo se o INSTALL mudar de forma breaking.*
