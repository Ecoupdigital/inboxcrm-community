# Instalação por agente de IA (handoff + caminho 100% executável)

Este documento existe porque o instalador típico de uma instância standalone
é um **agente de IA** (ex: Claude Code numa pasta de projeto do cliente).
O `INSTALL.md` da raiz continua sendo a fonte da verdade do processo; este
arquivo resolve as duas coisas que travam um agente:

1. **Handoff**: o que o humano entrega ANTES do agente começar (sem isso o
   agente para no meio pedindo credencial).
2. **Equivalentes CLI/API** para todo passo que o INSTALL descreve como
   "no dashboard": nenhum passo exige navegador.

---

## 1. Handoff — o que o humano entrega ao agente

Entregar via variáveis de ambiente da sessão ou arquivo local fora do git
(ex: `~/.config/instancia-<cliente>.env`). NUNCA colar em arquivo versionado.

| Item | Formato | Pra quê | Obrigatório |
|---|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | `sbp_...` (criado em supabase.com/dashboard/account/tokens) | Criar projeto, link, deploy de functions, secrets, config de Auth via Management API | SIM |
| ID da organização Supabase | slug ou id (o agente descobre com `supabase orgs list` se tiver o token) | `supabase projects create --org-id` | SIM |
| Nome da instância | ex: `crm-example-corp` | nome do projeto Supabase | SIM |
| Região | ex: `sa-east-1` (São Paulo) | criação do projeto | SIM (default: `sa-east-1`) |
| Senha do banco | o humano define OU autoriza o agente a gerar (`openssl rand -base64 24`) e diz ONDE guardar (gerenciador de senhas/arquivo local) | criação do projeto + `DB_URL` | SIM |
| Domínio do frontend | ex: `https://crm.example.com` (ou "localhost por enquanto") | `APP_URL`, `CORS_ALLOWED_ORIGINS`, Auth config | SIM |
| Destino do deploy do frontend | acesso ao Coolify (URL + API token) OU "só localhost nesta etapa" | seção 10 do INSTALL | SIM |
| Email + nome do admin inicial | ex: `juliana@example.com` | bootstrap da organização | SIM |
| Credenciais de canal | Meta: App ID + App Secret (+ config ID WhatsApp); UazAPI: URL + admin token; Resend: API key | secrets POR FEATURE | só dos canais que a instância vai usar |
| Autorização explícita de criação | "pode criar o projeto Supabase na org X" | projeto novo = recurso cobrável na conta | SIM |

**Regras de segurança para o agente:**
- `SUPABASE_ACCESS_TOKEN` dá poder sobre a conta Supabase inteira: nunca
  ecoar o valor em log/output, nunca commitar, exportar só na sessão.
- Segredos gerados (`API_KEY_ENCRYPTION_SECRET`, `CRON_SECRET`, senha do
  banco) devem ser reportados ao humano UMA vez (ou gravados no local
  combinado) e nunca escritos em arquivo dentro do repo.
- `scripts/standalone/deploy-instance.sh` já recusa o project-ref de
  produção da EcoUp; o agente não deve tentar contornar essa guarda.

---

## 2. Sequência executável (mapeada às seções do INSTALL.md)

### Seção 3 do INSTALL — criar o projeto (CLI, sem navegador)

```bash
export SUPABASE_ACCESS_TOKEN=sbp_...   # do handoff

supabase orgs list                     # descobre o org-id se não veio no handoff
supabase projects create "crm-<cliente>" \
  --org-id <org-id> --region sa-east-1 --db-password "$DB_PASS"

# aguardar ficar saudável (status ACTIVE_HEALTHY):
supabase projects list                 # repetir até o status do ref novo mudar

# chaves de API (anon + service_role):
supabase projects api-keys --project-ref <ref>
```

`DB_URL` (pooler, modo Session — usado por todos os scripts):

```
postgres://postgres.<ref>:<DB_PASS>@aws-0-sa-east-1.pooler.supabase.com:5432/postgres
```

(host exato aparece em `supabase projects list`/painel; o padrão é
`aws-0-<região>.pooler.supabase.com`, porta 5432 = Session mode.)

### Seções 4-5 — extensões + baseline

Já são script: `bash scripts/standalone/deploy-instance.sh --project-ref <ref> --db-url "$DB_URL"`.
Primeira execução termina com `exit 1` esperado no verify (documentado na
seção 5 do INSTALL) — seguir para GUCs/secrets e re-rodar.

### Seção 6 — GUCs (via psql, sem SQL Editor)

```bash
cp supabase/baseline/05-gucs.sql.template /tmp/gucs-filled.sql   # fora do repo
# preencher __PROJECT_REF__, __SERVICE_ROLE_KEY__, __CRON_SECRET__ no arquivo
psql "$DB_URL" -f /tmp/gucs-filled.sql && rm /tmp/gucs-filled.sql
```

### Seção 7 — secrets (CLI)

```bash
cp supabase/secrets.example supabase/secrets.env   # gitignored
# preencher OBRIGATORIOS + POR FEATURE conforme handoff
supabase secrets set --project-ref <ref> --env-file supabase/secrets.env
supabase secrets list --project-ref <ref>
```

### Seção 8 — Auth config (Management API, sem dashboard)

```bash
curl -sf -X PATCH "https://api.supabase.com/v1/projects/<ref>/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "site_url": "https://crm.<cliente>.com.br",
    "uri_allow_list": "https://crm.<cliente>.com.br,http://localhost:5173",
    "disable_signup": true
  }'
# conferir:
curl -sf "https://api.supabase.com/v1/projects/<ref>/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" | head -c 2000
```

`disable_signup: true` = instância fechada (usuários só via bootstrap/convite),
o default recomendado para instância dedicada de cliente.

### Seção 9 — bootstrap (já é script)

```bash
BOOTSTRAP_SUPABASE_URL=https://<ref>.supabase.co \
BOOTSTRAP_SERVICE_ROLE_KEY=<service-role> \
BOOTSTRAP_DB_URL="$DB_URL" \
BOOTSTRAP_ORG_NAME="<Cliente>" \
BOOTSTRAP_ADMIN_EMAIL=<email do handoff> \
BOOTSTRAP_ADMIN_PASSWORD=<gerada, reportar ao humano> \
node scripts/standalone/bootstrap-instance.mjs
```

### Seção 10 — frontend

- **Localhost**: `.env` com as 4 `VITE_*` do projeto novo + `npm run dev`.
- **Coolify (padrão EcoUp)**: criar app via API/painel do Coolify apontando
  pro repo + branch/tag, com as `VITE_*` como build envs. Exige o acesso
  Coolify do handoff; se não veio, parar e reportar (não é bloqueio do
  Supabase, é decisão de hosting).

### Seção 11 — prova final (obrigatória antes de declarar pronto)

```bash
psql "$DB_URL" -Atf scripts/standalone/verify-instance.sql   # 11/11 PASS
```

Mais o smoke test da UI (login com o admin do bootstrap + criar contato/deal).
Sem essas duas evidências, o agente NÃO declara instalação concluída.

---

## 3. O que o agente reporta ao humano no final

1. project-ref + URLs (Supabase, frontend)
2. Credenciais geradas e ONDE foram guardadas (nunca no repo)
3. Saída do verify-instance (11 PASS) + evidência do login
4. O que ficou pendente por falta de handoff (ex: canal Meta sem App Secret)
