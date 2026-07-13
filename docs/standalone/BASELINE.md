# Baseline de schema replayável (Fase 91-01)

## O que é

Um "squash" do schema `public` do banco de produção (project ref
`YOUR_PROJECT_REF`) gerado em **2026-07-04** via `pg_dump --schema-only`
(por baixo do `supabase db dump`), versionado em `supabase/baseline/`.

**Por quê existe:** o repo tem 314 migrations em `supabase/migrations/`, mas
o prod tem **histórico de drift** (162 migrations com drift + repairs manuais,
ver memória `project_supabase_migration_drift`). Replayar a chain inteira de
migrations do zero num banco virgem provavelmente quebra em algum ponto do
meio da história (migrations que dependiam de estado intermediário que só
existia naquele momento). Decisão do dono do projeto (sessão 2026-07-04,
ver `CONTEXT.md`): em vez de tentar consertar/replayar as 314 migrations,
gerar um baseline squashed direto do estado atual e real do prod. Instâncias
novas partem desse baseline; só migrations **futuras** (posteriores ao corte)
entram via `supabase db push` normal.

## Arquivos

| Arquivo | Conteúdo | Fonte |
|---|---|---|
| `00-prelude.sql` | Extensões (pg_trgm, vector, pg_cron, pg_net, pgcrypto) + publication `supabase_realtime` (criação idempotente) | Escrito à mão |
| `01-schema.sql` | Schema `public` completo (tabelas, functions, triggers, RLS policies, grants) | `supabase db dump --db-url $PROD_DB_URL` |
| `02-seeds-globais.sql` | Carrega os 5 CSVs de `seeds/` de forma idempotente (`ON CONFLICT ... DO NOTHING`) | Escrito à mão |
| `03-storage.sql` | `INSERT INTO storage.buckets` (7 buckets) + policies de `storage.objects` | `psql -c "\copy..."` + `pg_dump -t storage.objects` |
| `seeds/*.csv` | Dados de 5 tabelas de catálogo global (ver seção própria) | `psql -c "\copy (SELECT...) TO ..."` |
| `replay-only-shims.sql` | Shims que só existem pra rodar em docker self-host (ver seção própria). **NÃO faz parte do que o INSTALL.md manda aplicar num projeto Supabase web real.** | Escrito à mão |

## Como foi gerado (read-only, zero writes no prod)

```bash
export PROD_DB_URL="<connection string do pooler, ver memória supabase_credentials.md>"
bash scripts/standalone/gen-baseline.sh
```

O script:
1. Confirma `PROD_DB_URL` setado e `docker` disponível.
2. Descobre a versão do servidor prod (`SHOW server_version`) -- no momento
   da geração, **PostgreSQL 17.4**. `pg_dump` local é major 16 (não
   compatível), então o script usa **Caminho A**: `supabase db dump`, que
   baixa e roda `pg_dump` **dockerizado na versão certa**
   (`public.ecr.aws/supabase/postgres:17.4.1.064`) internamente. Isso já:
   - Faz `--schema-only` automaticamente.
   - Exclui os schemas gerenciados (`auth`, `storage`, `realtime`, `cron`,
     `extensions`, `vault`, `graphql`, etc. -- só dumpa `public`).
   - Neutraliza `CREATE PUBLICATION supabase_realtime` (comentada, não
     reproduzida) e `CREATE EVENT TRIGGER` (idem).
   - Converte `CREATE TABLE`/`CREATE SEQUENCE`/`CREATE SCHEMA` em
     `IF NOT EXISTS`, e `CREATE FUNCTION`/`CREATE VIEW`/`CREATE TRIGGER` em
     `OR REPLACE` -- já vem parcialmente idempotente.
   - Caminho B (fallback se A falhar): `docker run postgres:<major>
     pg_dump --schema-only --schema=public --no-owner` (mantém GRANTs, não
     usa `--no-privileges`).
3. Gera `03-storage.sql`: buckets via `\copy (SELECT ... FROM
   storage.buckets) TO ...` formatado como `INSERT ... ON CONFLICT DO
   UPDATE`; policies de `storage.objects` via `pg_dump -t storage.objects`
   + `gawk` extraindo só os blocos `CREATE POLICY ...;` e prefixando com
   `DROP POLICY IF EXISTS "<nome>"` (nome capturado tanto com aspas quanto
   sem, ver seção de sanitização).
4. Exporta os 5 CSVs de seeds globais via `\copy`.

Script nunca usa `set -x` e nunca imprime a connection string.

## Como regenerar

```bash
export PROD_DB_URL="<connection string do pooler>"
bash scripts/standalone/gen-baseline.sh
```

Isso sobrescreve `01-schema.sql`, `03-storage.sql` e `seeds/*.csv`. Depois de
regenerar:
1. Reaplicar as sanitizações desta doc que não sobrevivem à regeneração
   (nenhuma edita `01-schema.sql` diretamente hoje -- as correções vivem em
   `00-prelude.sql`/`replay-only-shims.sql`, que **não** são sobrescritos
   pelo script. Se uma sanitização futura precisar editar `01-schema.sql`
   na mão, documentar aqui E marcar no cabeçalho do arquivo).
2. Atualizar o cabeçalho de `01-schema.sql` (data, commit, corte de
   migration).
3. Rodar `bash scripts/standalone/replay-test.sh` até `REPLAY OK`.

## Sanitizações aplicadas

Registro de cada erro real encontrado no loop de correção (tarefa 5),
causa e correção aplicada -- nenhum "erro conhecido ignorado":

### 1. `permission denied for schema auth` (auth.jwt ausente)

- **Erro:** `ERROR: function auth.jwt() does not exist` ao aplicar
  `01-schema.sql` (RLS policies como `"Only service role can access
  api_credentials_meta"` chamam `auth.jwt()`).
- **Causa:** a imagem `supabase/postgres` (self-host puro, sem os serviços
  GoTrue/PostgREST rodando) só instala `auth.uid()`/`auth.role()`/
  `auth.email()` via init-scripts. `auth.jwt()` só existe de fábrica na
  plataforma hospedada (Supabase web).
- **Correção:** `replay-only-shims.sql` cria `auth.jwt()` com a MESMA
  implementação usada pela plataforma (lê `current_setting
  ('request.jwt.claims', true)::jsonb`). Aplicado só pelo
  `replay-test.sh`, conectado como `supabase_admin` (schema `auth` é owned
  por `supabase_admin`; a role `postgres` não tem `CREATE` lá --
  `permission denied for schema auth` foi o segundo erro, ao tentar criar a
  função como `postgres`). **Não entra no que o INSTALL.md manda rodar num
  projeto Supabase web real** -- lá a função já existe.

### 2. `column "public" of relation "buckets" does not exist`

- **Erro:** `03-storage.sql` falha no primeiro `INSERT INTO
  storage.buckets (id, name, public, file_size_limit, allowed_mime_types)`.
- **Causa:** o `storage.buckets` da imagem self-host só tem as colunas
  mínimas (`id, name, owner, created_at, updated_at`). As colunas
  `public`/`file_size_limit`/`allowed_mime_types` são adicionadas pelas
  migrations do serviço `storage-api` real, que não roda no container de
  teste (só Postgres puro).
- **Correção:** `replay-only-shims.sql` adiciona as 3 colunas via `ALTER
  TABLE storage.buckets ADD COLUMN IF NOT EXISTS ...` (rodado como
  `supabase_admin`, mesmo motivo do item 1). Num projeto Supabase web real
  essas colunas já existem (a plataforma roda o `storage-api` de verdade).

### 3. `DROP POLICY IF EXISTS  ON storage.objects;` (nome vazio)

- **Erro (não do replay, achado na revisão do `03-storage.sql` gerado):**
  policies com nome sem aspas no `pg_dump` (ex: `deal_att_delete_org`,
  `kyc_docs_delete_deny`) geravam `DROP POLICY IF EXISTS  ON
  storage.objects;` com o nome vazio, porque o `awk` original só capturava
  nomes entre aspas duplas.
- **Causa:** bug no `gen-baseline.sh` (regex do awk só cobria `CREATE
  POLICY "Nome com espaço"`, não `CREATE POLICY nome_sem_aspas`).
- **Correção:** trocado `awk` por `gawk` com `match(...)` de dois padrões
  (com/sem aspas), sempre citando o nome capturado no `DROP POLICY`.
  Corrigido em `scripts/standalone/gen-baseline.sh`, `03-storage.sql`
  regenerado (23/23 `CREATE POLICY` com `DROP POLICY` correspondente).

### 4. Smoke de RLS original do plano não correspondia ao comportamento real

- **Ajuste (não um erro do baseline, mas do critério de prova original):**
  o plano previa `SELECT set_current_org_id(gen_random_uuid());` seguido
  de `SELECT count(*) FROM deals_crmecoup;` esperando 0 linhas **sem
  erro**. Na prática, `set_current_org_id()` é `SECURITY DEFINER` com
  checagem real de acesso (`user_has_org_access_crmecoup`) e **corretamente
  levanta exceção** para qualquer `org_id` sem membership -- numa base
  virgem (sem organizações/memberships/super admin), isso vale para
  qualquer UUID aleatório. Não é um bug do schema, é o controle de acesso
  funcionando como desenhado.
- **Correção:** o sanity check em `replay-test.sh` foi ajustado para
  provar as duas coisas honestamente: (1) `set_current_org_id` REJEITA
  org sem membership (prova que o controle de acesso está de pé); (2)
  `SELECT count(*) FROM deals_crmecoup` roda sem erro e retorna 0 (base
  virgem). Um teste comportamental completo de RLS com org/membership
  reais é escopo do bootstrap de instância, fora deste plano.

## Convenção go-forward (migrations novas)

- **Corte do baseline:** última migration incluída é
  `20260703170000_ai_function_calls_conversation_id.sql` (a mais recente em
  `supabase/migrations/` no momento da geração, 2026-07-04). O histórico
  completo de migrations até esse arquivo está representado (squashed) em
  `01-schema.sql`.
- **Instância nova:** aplica `00-prelude.sql` → `01-schema.sql` →
  `02-seeds-globais.sql` → `03-storage.sql` (nessa ordem). Depois disso, o
  script `deploy-instance.sh` (plano 91-05) marca TODAS as migrations até o
  corte como já aplicadas em `supabase_migrations.schema_migrations`
  (`INSERT INTO supabase_migrations.schema_migrations (version) VALUES
  ('20260703170000'), ...` para cada uma, sem executar o SQL de novo --
  já está no baseline).
- **Migrations NOVAS** (timestamp POSTERIOR ao corte, ex:
  `2026070400000_algo_novo.sql`) aplicam **normalmente** via `supabase db
  push` -- o CLI vê que as anteriores já estão marcadas como aplicadas e só
  roda as novas.
- Quando o baseline for regenerado no futuro (ex: antes de uma nova
  instância, se o drift do prod justificar um novo squash), o corte muda
  para a migration mais recente naquele momento -- atualizar esta seção.

## O que o baseline NÃO cobre

| Item | Onde é tratado |
|---|---|
| Auth config (site URL, redirect URLs, providers, email templates) | Manual, via dashboard do Supabase web -- documentar passo a passo no `INSTALL.md` (fase 91-05) |
| GUCs `app.settings.supabase_url` / `app.settings.supabase_anon_key` / `app.settings.service_role_key` (usados por `net.http_post` em 20 migrations) | Plano 91-03 |
| pg_cron jobs (agendados, `resume-paused-executions`, `retry-stuck-executions`, etc.) | Plano 91-03 |
| Secrets de Edge Functions (`ENCRYPTION_KEY`, `CRON_SECRET`, tokens de canal) | Plano 91-04 |
| Bootstrap de organização (org + admin + membership + pipeline default) | Plano 91-04 (`scripts/bootstrap-instance.ts`) |
| Deploy de Edge Functions | Plano 91-05 (`scripts/deploy-instance.sh` + `INSTALL.md`) |

## Proibições

- **NUNCA** `supabase db push` contra o prod EcoUp (`YOUR_PROJECT_REF`)
  -- ver memória `project_supabase_migration_drift`. Este baseline é gerado
  por leitura (`pg_dump`/`SELECT`/`\copy TO`), nunca por escrita.
- Este baseline **não substitui backup**. É um artefato de bootstrap de
  schema, não um mecanismo de disaster recovery do prod (que já tem backup
  gerenciado pelo Supabase).
- `replay-only-shims.sql` é exclusivo do `replay-test.sh` (prova em docker
  local). Nunca incluir esse arquivo no que o `INSTALL.md`/
  `deploy-instance.sh` aplicam num projeto Supabase web real -- lá as
  funções/colunas que ele adiciona já existem nativamente, e sobrescrevê-
  las poderia mascarar diferenças de comportamento da plataforma real.

## Prova de pronto

```
$ bash scripts/standalone/replay-test.sh
...
REPLAY OK
```

Container docker descartável (`f91-replay`, imagem
`public.ecr.aws/supabase/postgres:17.4.1.064`), baseline completo aplicado
com `ON_ERROR_STOP=1`, 7 sanity checks passando (>=80 tabelas, 6 funções-
chave, publication realtime com 5 tabelas, >=6 buckets, seeds de
permissions/ai_tools presentes, controle de acesso de `set_current_org_id`
ativo). Container removido ao final (`--keep` disponível para inspeção
manual, usado pelos planos 91-03/91-04).

### Limitação conhecida (não sanitizada de propósito)

`recalculate_reseller_subscriptions` (em `01-schema.sql`) chega do dump
com a URL do projeto de origem hardcoded num `net.http_post` para
`asaas-sync`. Ficou como está porque: (a) é dormante em instância
standalone (só processa orgs de reseller com assinatura Asaas, inexistentes
com o perfil de flags padrão) e (b) o fix certo é migration no upstream
(ler de `app_config_internal`, como os jobs do `04-cron-jobs.sql`), que
entra no próximo ciclo normal de migrations e será herdada pelo go-forward.
Registrado também em `INSTALL.md` seção 14.
