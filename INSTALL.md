# INSTALL.md — Subindo uma instância standalone do Inbox Deal Flow

Guia completo e honesto para subir uma instância **nova e dedicada** do
Inbox Deal Flow (CRM multi-tenant com automações e IA), do zero até um
smoke test que prova que funciona. Público-alvo: um dev que nunca viu este
projeto.

Convenção do repositório: **trunk único (`main`)**, instâncias seguem
releases por tag (ex: `sua-instancia-v1`). Nenhuma pasta nem branch divergente por
cliente — a diferença entre instâncias é 100% env vars + feature flags por
organização + dados no banco.

---

## 1. O que você vai ter no final

Uma instância completamente isolada, com banco de dados próprio, Edge
Functions próprias e frontend próprio, sem nenhuma dependência do projeto
Supabase da EcoUp (o SaaS original):

```
┌─────────────────────┐        ┌──────────────────────────────┐
│  Frontend (Vite/SPA) │──────▶ │  Projeto Supabase da instância │
│  localhost OU        │        │  - Postgres (schema + RLS)    │
│  VPS/Coolify (dist/) │◀────── │  - Edge Functions (Deno)      │
└─────────────────────┘        │  - Auth, Storage, pg_cron     │
                                └──────────────────────────────┘
```

Ao final deste guia: banco com o schema completo, cron jobs rodando,
Edge Functions deployadas, 1 organização + 1 usuário admin criados, e o
frontend rodando (localhost e/ou build de produção numa VPS via Coolify).

---

## 2. Pré-requisitos

| Ferramenta | Versão mínima | Verificar com |
|---|---|---|
| Node.js | 18+ | `node --version` |
| npm | (vem com Node) | `npm --version` |
| Supabase CLI | >= 2.98 | `supabase --version` |
| psql (cliente Postgres) | qualquer versão recente | `psql --version` |
| git | qualquer | `git --version` |
| Docker (só se for rodar o replay de teste local, opcional) | qualquer | `docker --version` |

Você também precisa de:
- Uma conta em https://supabase.com (plano free serve para testar).
- Acesso de leitura ao repositório (git clone).
- Um token de acesso pessoal do Supabase (`SUPABASE_ACCESS_TOKEN`), gerado em
  https://supabase.com/dashboard/account/tokens — usado por `supabase link`,
  `supabase functions deploy` e `supabase secrets`.

> **Instalação executada por agente de IA (sem navegador)?** Este guia tem
> alguns passos descritos via dashboard (seções 3 e 8). Todos têm
> equivalente por CLI/Management API, mapeados em
> [`docs/standalone/AI-AGENT-INSTALL.md`](docs/standalone/AI-AGENT-INSTALL.md),
> que também define o **handoff**: a lista exata de credenciais e
> autorizações que o humano entrega ao agente antes de começar.

---

## 3. Criar o projeto Supabase (web)

1. Acesse https://supabase.com/dashboard → **New project**.
2. Escolha a organização Supabase (ou crie uma), dê um nome ao projeto
   (ex: `nome-do-cliente-prod`), escolha a região mais próxima dos usuários
   finais, e defina uma **senha do banco de dados forte** — guarde-a num
   password manager, ela nunca mais é mostrada em texto puro.
3. Aguarde o provisionamento (1-2 minutos).
4. Colete os 4 dados que você vai usar no resto deste guia (todos em
   **Project Settings**, ícone de engrenagem no menu lateral):
   - **Project ref**: em Settings → General → "Reference ID" (também
     aparece na URL do dashboard: `https://supabase.com/dashboard/project/<project-ref>`).
   - **anon key**: Settings → API → "Project API keys" → `anon` `public`.
   - **service role key**: Settings → API → "Project API keys" → `service_role`
     (secreta — nunca exponha no frontend).
   - **DB URL (pooler, modo Session)**: Settings → Database → "Connection
     string" → aba **URI** → seletor de modo **Session** (não "Transaction" —
     o modo Session é necessário para os comandos deste guia, que dependem de
     sessão persistente para `SET`/extensões/transações longas). Substitua o
     placeholder de senha pela senha definida no passo 2.

---

## 4. Habilitar extensões

Normalmente **nenhuma ação manual é necessária aqui**: o arquivo
`supabase/baseline/00-prelude.sql` (aplicado automaticamente pelo
`scripts/standalone/deploy-instance.sh` na seção 5 abaixo) já roda
`CREATE EXTENSION IF NOT EXISTS` para as 5 extensões necessárias:
`pg_trgm`, `vector` (pgvector), `pg_cron`, `pg_net`, `pgcrypto`.

Se preferir conferir/habilitar manualmente antes (ou se sua conta tiver
alguma restrição), vá em **Database → Extensions** no dashboard e habilite
as 5 acima, ou rode o SQL do arquivo diretamente no **SQL Editor** do
dashboard.

---

## 5. Aplicar o baseline

1. Clone o repositório:
   ```bash
   git clone <url-do-repo> inbox-deal-flow
   cd inbox-deal-flow
   ```
2. Instâncias seguem releases por tag (`git tag -l` lista as disponíveis).
   Se já existir uma tag de release para a versão que você quer instalar,
   faça `git checkout <tag>`. Se nenhuma tag ainda foi publicada, use
   `main` (branch trunk) — é o estado suportado até a primeira tag de
   release sair.
3. Instale as dependências do frontend (necessário para os scripts Node de
   `scripts/standalone/`): `npm ci`.
4. Exporte o token de acesso: `export SUPABASE_ACCESS_TOKEN=<seu token pessoal>`.
5. Rode o script de deploy, apontando para o projeto novo:
   ```bash
   bash scripts/standalone/deploy-instance.sh \
     --project-ref <project-ref-do-passo-3> \
     --db-url "<DB URL pooler modo Session do passo 3>"
   ```

   O que o script faz, em ordem (cada passo loga `==> passo`):
   1. Confirma que `supabase`, `psql`, `node` estão no PATH.
   2. `supabase link --project-ref <ref>` (linka o CLI local a este projeto —
      isso reescreve o link do repo; para voltar a apontar para outro
      projeto depois, rode `supabase link --project-ref <outro-ref>`).
   3. Aplica `supabase/baseline/00-prelude.sql`, `01-schema.sql`,
      `02-seeds-globais.sql`, `03-storage.sql`, `04-cron-jobs.sql` via
      `psql` (pula se detectar que já foi aplicado, ou se você passar
      `--skip-baseline`).
   4. Marca todas as migrations existentes do repo como já aplicadas em
      `supabase_migrations.schema_migrations` (convenção go-forward: só
      migrations **futuras**, posteriores a este corte, entram via
      `supabase db push` normal) e aplica quaisquer migrations novas.
   5. `supabase functions deploy --project-ref <ref>` (todas as Edge
      Functions; `supabase/config.toml` controla `verify_jwt` por função).
   6. Confere se os secrets obrigatórios já foram setados (ver seção 7 —
      na primeira execução ainda não estarão, e o script avisa com
      `WARNING`, sem travar).
   7. Roda `scripts/standalone/verify-instance.sql` e falha (`exit 1`) se
      encontrar qualquer `FAIL`.

> **Esperado na primeira execução:** o script termina com `exit 1` no
> passo 7, com `FAIL` em `app_config_internal` e `vault secret cron_secret`.
> Isso é normal: esses valores só são preenchidos na seção 6 (que depende
> do baseline recém-aplicado). Complete as seções 6 e 7 e rode o script de
> novo — na segunda passada o verify deve fechar 100% `PASS`.

Se um passo falhar no meio: **corrija o problema e rode o script de novo**
— ele é idempotente (detecta o que já foi aplicado e pula), então re-rodar
é sempre seguro. `deploy-instance.sh --dry-run --project-ref <ref> --db-url <url>`
imprime o plano de ação sem executar nada, útil para conferir antes.

**Nunca rode este script apontando para o project-ref de produção da
EcoUp** — o script recusa automaticamente se detectar esse ref, mas a
regra vale para qualquer projeto que já esteja servindo usuários reais:
este é um script de **instalação de instância nova**, não de reaplicação.

---

## 6. GUCs de banco (passo manual OBRIGATÓRIO)

> **AVISO CRÍTICO — SEM ESTE PASSO, AS AUTOMAÇÕES DISPARAM E FALHAM EM
> SILÊNCIO.** Não há erro visível na UI, nem email, nem log de erro do
> usuário: o trigger dispara, a função lê uma credencial vazia, e retorna
> sem fazer nada.

1. Copie `supabase/baseline/05-gucs.sql.template` para um arquivo local
   temporário (NUNCA commite com valores reais) e preencha os placeholders:
   - `__PROJECT_REF__` → o project ref do passo 3.
   - `__SERVICE_ROLE_KEY__` → a service role key do passo 3.
   - `__CRON_SECRET__` → um valor novo gerado com `openssl rand -hex 32`
     (o **mesmo** valor que você vai setar como secret `CRON_SECRET` na
     seção 7 — os dois precisam bater).
2. Rode o arquivo preenchido no **SQL Editor** do dashboard (ou via
   `psql "$DB_URL" -f <arquivo-preenchido>`). O arquivo tem 4 seções:
   - **Seção A (obrigatória)**: tabela `app_config_internal` —
     mecanismo crítico usado por toda automação disparada por evento
     (novo contato, novo deal, mudança de estágio, tag adicionada,
     webhook, disparo manual) e pelos jobs de resume/retry de execuções.
   - **Seção B (obrigatória)**: Supabase Vault, secret `cron_secret` —
     usado pelos 9 jobs de cron que chamam Edge Functions via HTTP.
   - **Seção C (opcional)**: só necessária se for usar a feature de
     mensagens agendadas (`scheduled_send`), hoje OFF por padrão em toda
     organização nova.
   - **Seção D**: código morto, documentada só por completude — não
     precisa preencher.
3. Verificação: rode `psql "$DB_URL" -Atf scripts/standalone/verify-instance.sql`
   e confira que as linhas de `app_config_internal` e `vault secret
   cron_secret` aparecem como `PASS` (o script nunca imprime o valor do
   secret, só presença/ausência).

Contexto completo dos 4 mecanismos de credencial (incluindo por que a
Seção D existe mas está morta) está em `docs/standalone/CRON_JOBS.md`.

---

## 7. Secrets

1. Copie o manifest: `cp supabase/secrets.example supabase/secrets.env`
   (`supabase/secrets.env` já está no `.gitignore` — nunca commitar).
2. Preencha os secrets da seção **OBRIGATORIOS** de `supabase/secrets.example`:
   - `API_KEY_ENCRYPTION_SECRET` — gerar novo: `openssl rand -hex 32`
     (usado para criptografar em repouso as API keys de IA da organização;
     **nunca reusar entre instâncias**).
   - `CRON_SECRET` — o **mesmo** valor usado como `__CRON_SECRET__` na
     seção 6 acima (gerar com `openssl rand -hex 32`).
   - `APP_URL` — a URL pública do frontend desta instância (ex:
     `https://crm.suaempresa.com`, ou `http://localhost:5173` em dev).
   - `CORS_ALLOWED_ORIGINS` — os domínios do frontend, separados por
     vírgula (mesmo domínio de `APP_URL` mais qualquer outro que vá
     chamar as Edge Functions).
3. Preencha as seções **POR FEATURE** (UazAPI, Meta/Instagram, Resend) só
   se a instância for usar esses canais. Deixe em branco o que não for
   usar — as Edge Functions correspondentes ficam simplesmente inertes.
4. Aplique:
   ```bash
   supabase secrets set --project-ref <project-ref> --env-file supabase/secrets.env
   ```
5. Confira: `supabase secrets list --project-ref <project-ref>` deve
   listar todos os nomes setados (nunca os valores).

---

## 8. Auth config (dashboard, manual)

> Sem navegador? O mesmo ajuste via Management API está em
> `docs/standalone/AI-AGENT-INSTALL.md` (seção 8).

Estes ajustes não vivem em migration nem em Edge Function — são
configuração da plataforma de Auth do Supabase, feitos no dashboard:

1. **Authentication → URL Configuration**:
   - **Site URL**: a URL pública do frontend desta instância (mesma de
     `APP_URL`, ex: `https://crm.suaempresa.com`).
   - **Redirect URLs**: adicione a URL do frontend (e `http://localhost:5173`
     se for testar em dev local) — necessário para fluxos de OAuth/reset de
     senha funcionarem sem erro de "redirect not allowed".
2. **Authentication → Providers** (ou **Auth → Settings**, dependendo da
   versão do dashboard): se esta for uma instância fechada (só usuários
   convidados pelo bootstrap, sem cadastro público), desabilite "Allow new
   users to sign up" / signups públicos.
3. **Email templates** (opcional): personalize os templates de confirmação/
   reset de senha se quiser a marca do cliente nos emails — não é
   obrigatório para a instância funcionar.

---

## 9. Bootstrap

Cria o usuário admin (via Admin API) e a organização (org + membership
`owner` + pipeline default com 5 stages), tudo num único comando idempotente:

```bash
export BOOTSTRAP_SUPABASE_URL="https://<project-ref>.supabase.co"
export BOOTSTRAP_SERVICE_ROLE_KEY="<service role key do passo 3>"
export BOOTSTRAP_DB_URL="<DB URL pooler modo Session>"
export BOOTSTRAP_ADMIN_EMAIL="admin@suaempresa.com"
export BOOTSTRAP_ADMIN_PASSWORD="<senha forte>"
export BOOTSTRAP_ORG_NAME="Nome da Organização"

# opcional: ver o plano de ação sem executar nada
node scripts/standalone/bootstrap-instance.mjs --dry-run

# execução real
node scripts/standalone/bootstrap-instance.mjs
```

O script:
1. Cria o usuário admin via `auth.admin.createUser` (ou reaproveita se já
   existir, buscando por email).
2. Roda `scripts/standalone/bootstrap-org.sql` (via `psql`), que cria a
   organização, a membership `owner` do admin, e confirma que a organização
   tem um pipeline default com stages (o trigger
   `on_organization_created_setup_crm` já cria isso automaticamente ao
   inserir a org; o script tem uma checagem defensiva redundante).
3. Verifica o resultado via Supabase client (org + membership + pipeline)
   e imprime um resumo com os IDs (nunca com senha/service key/db url).

Onde ver o resultado: **Table Editor** do dashboard
(`organizations_crmecoup`, `memberships_crmecoup`, `pipelines_crmecoup`,
`stages_crmecoup`), ou fazendo login no frontend (seção 10) com o email/
senha do admin.

Rodar o comando 2x é seguro — nada duplica.

---

## 10. Frontend

### Configuração

```bash
cp .env.example .env
```

Preencha a seção **OBRIGATORIAS** de `.env`:
- `VITE_SUPABASE_URL` — `https://<project-ref>.supabase.co`.
- `VITE_SUPABASE_ANON_KEY` — a anon key do passo 3.
- `VITE_SUPABASE_PUBLISHABLE_KEY` — mesmo valor de `VITE_SUPABASE_ANON_KEY`
  (mantido por compatibilidade com código legado).
- `VITE_SUPABASE_PROJECT_ID` — o project ref do passo 3.

Preencha a seção **POR FEATURE: Meta** só se for usar WhatsApp Cloud API
(Embedded Signup) e/ou Instagram DM.

### Dev local

```bash
npm ci
npm run dev
```

Abre em `http://localhost:5173` (porta padrão do Vite).

### Produção — VPS/Coolify

```bash
npm run build
```

Gera o build estático em `dist/`. No Coolify (ou qualquer serviço de
static site):
- **Build command**: `npm run build`
- **Publish/output directory**: `dist`
- **Rewrite/fallback**: configure fallback de todas as rotas para
  `index.html` (SPA client-side routing via React Router — sem isso,
  recarregar a página numa rota como `/app/crm` retorna 404 do servidor
  estático em vez de deixar o React Router assumir).
- Sirva sob o domínio final (HTTPS) e use **esse mesmo domínio** para:
  - `Site URL`/`Redirect URLs` da seção 8.
  - `APP_URL`/`CORS_ALLOWED_ORIGINS` (secrets da seção 7 — sem isso as
    Edge Functions bloqueiam as chamadas do frontend por CORS).

---

## 11. Smoke test: como sei que funcionou

Checklist com o resultado esperado de cada item:

| Verificação | Comando/ação | Resultado esperado |
|---|---|---|
| Schema + config runtime | `psql "$DB_URL" -Atf scripts/standalone/verify-instance.sql` | Só linhas `PASS` (nenhum `FAIL`) |
| Login | Abrir o frontend, logar com o email/senha do bootstrap (seção 9) | Entra em `/app` (dashboard) |
| CRM básico | Criar um contato e um deal manualmente pela UI | Ambos aparecem nas telas de Contatos e CRM |
| Automação | Automations → criar automação com trigger "manual" + nó `send_message` → "Test Automation" (dry-run) | Dry-run completa sem erro |
| Cron jobs | `psql "$DB_URL" -Atc "SELECT jobname FROM cron.job LIMIT 5;"` | Retorna nomes de jobs (não vazio) |
| Feature flags | Settings → Recursos | Flags visíveis na tela, todas OFF |

---

## 12. Atualizando a instância (go-forward)

Quando uma nova tag de release sair:

```bash
git pull
git checkout <tag-nova>
bash scripts/standalone/deploy-instance.sh --project-ref <ref> --db-url "<DB URL>"
```

Rodar o mesmo `deploy-instance.sh` de novo é seguro: ele detecta que o
baseline já foi aplicado (pula 00-04), aplica só as migrations **novas**
(criadas depois do corte do baseline, via `supabase db push`), e redeploya
as Edge Functions. Detalhes da convenção de baseline + go-forward em
`docs/standalone/BASELINE.md`.

---

## 13. Troubleshooting

| Sintoma | Causa provável | Diagnóstico | Fix |
|---|---|---|---|
| Automação dispara mas nada acontece (sem erro na UI) | GUC/config runtime ausente (seção 6) | `psql "$DB_URL" -Atf scripts/standalone/verify-instance.sql` mostra `FAIL` em `app_config_internal` ou `vault secret cron_secret` | Preencher `supabase/baseline/05-gucs.sql.template` (Seções A e B) |
| Frontend não consegue chamar Edge Functions (erro de rede/CORS no console do navegador) | `CORS_ALLOWED_ORIGINS` não inclui o domínio do frontend | Ver a mensagem de erro no console (`blocked by CORS policy`); conferir `supabase secrets list --project-ref <ref>` | `supabase secrets set CORS_ALLOWED_ORIGINS=https://seu-dominio.com --project-ref <ref>` |
| `01-schema.sql` falha com `extension "..." does not exist` | Extensão não habilitada antes do schema | Ver a mensagem de erro do `psql` (nome da extensão) | Rodar `supabase/baseline/00-prelude.sql` antes, ou habilitar manualmente em Database → Extensions |
| Edge Function retorna 500 genérico | Secret obrigatório ausente (`API_KEY_ENCRYPTION_SECRET`, `CRON_SECRET` etc.) | `supabase functions logs <nome-da-function> --project-ref <ref>` mostra `Deno.env.get(...)` retornando `undefined`/erro de crypto | Conferir `supabase secrets list --project-ref <ref>` contra `supabase/secrets.example` e completar o que faltar |
| Login funciona mas redireciona para página de erro/branca | `Site URL`/`Redirect URLs` da seção 8 não batem com o domínio real do frontend | Ver mensagem no navegador (`redirect_uri mismatch` ou tela em branco pós-login) | Corrigir Authentication → URL Configuration com o domínio exato (incluindo `https://` e sem barra final) |

---

### Aprendizados da primeira instalação real (2026-07-05, instância sua instância B2B)

| Sintoma | Causa | O que fazer |
|---|---|---|
| Passo 4 (`db push`) lista 10 migrations "pendentes" e recusa | 10 pares de arquivos com o MESMO prefixo de versão no repo (herança do drift do projeto de origem) | Ignorar (o conteúdo já está no baseline; o script atual segue com aviso). NUNCA rodar `--include-all` |
| Seção C dos GUCs: `permission denied to set parameter "app.supabase_url"` | Supabase cloud não permite `ALTER DATABASE SET` de parâmetro custom pela role `postgres` | Esperado. Seção C é da feature opcional de mensagens agendadas (OFF por padrão); pular |
| Deploy de functions aborta em função inexistente | Entrada órfã em `supabase/config.toml` apontando pra pasta deletada | Corrigido no repo (wacl-debug-status); se surgir outra, remover o bloco `[functions.X]` órfão |
| Frontend dev "abre outro app" | Porta 5173 já ocupada por outro dev server na máquina | `npm run dev -- --port <livre> --strictPort` e incluir a porta em `CORS_ALLOWED_ORIGINS` + redirect URLs do Auth |
| Usuário logado consegue criar organização nova (instância vira multi-cliente) | `pg_dump` do baseline não preserva REVOKEs de função do prod | Coberto pelo `bootstrap-org.sql` atual (REVOKE das RPCs `create_organization_*`); em instância criada antes disso, rodar o bloco "Hardening standalone" do script |

---

## 14. Limites conhecidos e honestos

- **Bucket `media-files` é público hoje** (mídia recebida via WhatsApp/
  Instagram fica acessível por URL direta sem autenticação). Tornar
  privado é trabalho pendente de uma fase própria (Fase 83) — fora do
  escopo desta instalação.
- **Self-host do Supabase (Docker Compose completo) não é suportado nesta
  v1.** O caminho suportado é Supabase Cloud (web), conforme este guia.
- **Canais de mensageria exigem contas externas próprias**: WhatsApp via
  UazAPI (conta paga na UazAPI), WhatsApp Cloud API/Instagram (app Meta
  aprovado). Nenhum deles é criado por este guia — só a integração do
  lado do Inbox Deal Flow.
- **`recalculate_reseller_subscriptions` tem URL da instância de origem
  embutida** (`supabase/baseline/01-schema.sql`, herdada do dump). A
  função é **dormante em standalone** — só processa orgs de reseller com
  assinatura Asaas, que não existem no perfil de flags padrão
  (`docs/standalone/FLAGS.md`). Se um dia você habilitar billing de
  reseller nesta instância, essa função precisa antes ser migrada para
  ler a URL de `app_config_internal` (como fazem os jobs de
  `04-cron-jobs.sql`).

---

## Validação de primeira instalação (pendência conhecida)

Este guia foi escrito e revisado contra os artefatos reais da Fase 91
(baseline replayado em Postgres descartável via Docker, ver
`docs/standalone/BASELINE.md`), mas **ainda não foi seguido do zero contra
um projeto Supabase real na web** — isso exige criar um recurso numa conta
Supabase (decisão do dono do projeto, não executada nesta fase).
**Recomendação**: antes de usar este guia para uma instância que vai
servir um cliente real, rode-o uma vez contra um projeto Supabase de teste
descartável, do passo 3 ao smoke test da seção 11, e registre qualquer
ajuste necessário.
