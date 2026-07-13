# RLS Test Suite

Valida isolamento multi-tenant do banco (Row-Level Security) em todas as tabelas
`_crmecoup`/`_ecoup`. Roda contra o banco de producao.

## Pre-requisitos

Exporte a URL do banco (via pooler Supabase -- usa a senha real em URL-encoded):

```bash
export SUPABASE_DB_URL="postgresql://postgres.YOUR_PROJECT_REF:<senha>@aws-0-sa-east-1.pooler.supabase.com:5432/postgres"
```

Ou adicione em `tests/.env.test` (gitignored):

```
SUPABASE_DB_URL=postgresql://postgres.YOUR_PROJECT_REF:<senha>@aws-0-sa-east-1.pooler.supabase.com:5432/postgres
```

## Rodar suite completa

```bash
bash tests/rls/run.sh
```

Saida de sucesso:

```
━━━ RLS Test Suite ━━━
  01-tables-exist                          ✓
  02-rls-enabled                           ✓
  03-cross-org-pen-test                    ✓
  05-rpc-functions-exist                   ✓

✅ RLS OK
```

Qualquer `FAIL:` detectado faz o script retornar exit 1 e printa as
linhas de falha antes do resumo.

## Modo audit (discovery, nao falha)

```bash
RLS_AUDIT_ONLY=1 bash tests/rls/run.sh
```

Roda `audit.sql` e escreve `/tmp/rls-audit-raw.txt` com todas as findings
classificadas (CRITICAL/HIGH/MEDIUM/INFO). Nao bloqueia CI.

## Multi-Persona Matrix (Fase 33)

Pen test multi-persona end-to-end: 9 personas (super_admin, reseller_owner,
reseller_user, org_owner, org_admin, org_member, org_viewer, anon, malicious)
x 84 tabelas x 4 ops (SELECT/INSERT/UPDATE/DELETE) + edge functions admin/reseller/asaas
+ RPCs sensiveis + webhooks forjados (asaas/instagram/uazapi) + auditoria pg_cron.

```bash
# Local (requer tests/.env.test com SUPABASE_URL + SUPABASE_DB_URL + SUPABASE_SERVICE_ROLE_KEY)
bash tests/rls/run-matrix.sh

# CI (GitHub Actions — schedule diario 06:00 UTC ou on-demand)
gh workflow run rls-audit.yml
```

Pipeline: wave 0 (seed personas) -> wave 1 (5 scripts em paralelo) -> wave 2
(reporter gera report + abre issues). Tempo alvo <5min. Teardown garantido
via trap EXIT (fixtures prefixo `pentest_matrix_`).

Outputs:
- `/tmp/rls-matrix-<ts>/*.out` — log bruto de cada um dos 5 scripts
- `tests/rls/report/RLS_AUDIT_REPORT.md` — sumario consolidado (severidade,
  tabela, persona, op, evidencia)

Cada `FAIL:` detectado vira GitHub issue automatica (label `rls-audit`)
quando rodado em CI com `GH_TOKEN` setado. No GitHub Actions o workflow
[`.github/workflows/rls-audit.yml`](../../.github/workflows/rls-audit.yml)
faz upload dos outputs + report como artifacts (30d/90d de retention).

Secrets exigidos pela CI (repo settings):
- `SUPABASE_URL`
- `SUPABASE_DB_URL` (pooler com senha real)
- `SUPABASE_SERVICE_ROLE_KEY`
- `GITHUB_TOKEN` (fornecido automaticamente pelo runner)

Workflow roda com `continue-on-error: true` — falhas viram artefatos +
issues, nunca bloqueiam PR (informational only). Para limpeza manual de
fixtures orfas: `node tests/rls/fixtures/teardown-personas.mjs --all`.

## Testes incluidos

| Test | O que valida |
|---|---|
| `01-tables-exist.sql` | Tabelas esperadas existem no schema `public` |
| `02-rls-enabled.sql` | Toda tabela `_crmecoup`/`_ecoup` tem `relrowsecurity=true` |
| `03-cross-org-pen-test.sql` | User da org_b nao ve/edita/apaga dados da org_a em 15 tabelas sensiveis |
| `05-rpc-functions-exist.sql` | Funcoes RPC criticas existem (`set_current_org_id`, `get_current_org_id`, `resolve_agent_tools`) |
| `audit.sql` | So roda em `RLS_AUDIT_ONLY=1` -- classifica findings por severidade |

## Pen test (03) -- como funciona

1. `fixtures/setup-fixture.sql` cria 2 orgs temporarias (`pentest_org_a_<ts>`,
   `pentest_org_b_<ts>`) + 2 usuarios em `auth.users` + 2 memberships `owner`.
   Expoe UUIDs via TEMP TABLE `pen_test_fixture_ids`.
2. Como `postgres` (bypass RLS), seeds 1 registro em cada tabela sensivel
   pra cada org. Tables com schema inesperado ou trigger quebrado
   emitem `SEED_SKIP:` e o teste continua.
3. Simula user_b autenticado:
   - `set_config('request.jwt.claim.sub', user_b, true)` -> `auth.uid()`
   - `set_config('app.current_org_id', org_b, true)` -> `current_org_matches()`
   - `SET LOCAL ROLE authenticated` -> RLS aplica
4. Como user_b, tenta:
   - **SELECT** cada tabela sensivel filtrando `org_id = org_a` -> deve retornar 0
   - **UPDATE** row de org_a -> verificado como superuser se nao afetou
   - **DELETE** row de org_a -> verificado como superuser se preservou
5. Qualquer vazamento emite `FAIL: CROSS_ORG_LEAK_{SELECT,UPDATE,DELETE}`.
6. `fixtures/teardown-fixture.sql` roda sempre ao final (mesmo em erro),
   apagando orgs (cascade) + usuarios de `auth.users`.

## Fixtures -- convencoes de nome

Todas as fixtures tem **prefixo obrigatorio** pra cleanup idempotente:

- Orgs: `pentest_org_a_<timestamp>`, `pentest_org_b_<timestamp>`
- Usuarios: `pentest_a_<ts>@e2e.test`, `pentest_b_<ts>@e2e.test`
- Contatos: `pentest_contact_{a,b}`
- Pipelines/stages/deals/channels/...: `pentest_{entity}_{a,b}`

O teardown usa `LIKE 'pentest\_%' ESCAPE '\'` pra pegar tambem fixtures
orfas de runs anteriores abortados.

### Verificar que nao sobrou lixo apos um run

```bash
psql "$SUPABASE_DB_URL" -At -c "
SELECT 'orgs='       || count(*) FROM organizations_crmecoup WHERE name LIKE 'pentest\\_%' ESCAPE '\\';
SELECT 'users='      || count(*) FROM auth.users              WHERE email LIKE 'pentest\\_%@e2e.test' ESCAPE '\\';
SELECT 'contacts='   || count(*) FROM contacts_crmecoup       WHERE name LIKE 'pentest\\_%' ESCAPE '\\';
"
```

Resultado esperado (sempre): `orgs=0`, `users=0`, `contacts=0`.

## Em caso de FAIL

1. Capturar output completo: `bash tests/rls/run.sh 2>&1 | tee /tmp/rls-fail.txt`
2. Rodar audit pra contexto: `RLS_AUDIT_ONLY=1 bash tests/rls/run.sh`
3. Ver `.plano/fases/21-hardening-multi-tenant/RLS-AUDIT.md` e
   `PENTEST-BASELINE.md` pra findings conhecidos
4. FAILs nao-conhecidos: nao commitar mudanca de RLS ate resolver

## Filosofia

Suite roda contra **banco real de producao** -- sem mocks. Fixtures usam
prefixo `pentest_` pra serem identificaveis e removiveis a qualquer
momento. Cada run e completamente autocontido: setup -> test -> teardown.
Nao acumula estado entre runs.

Ref: `tests/README.md` (filosofia geral de testes do projeto),
RESEARCH.md sec 2.4 + 3.6 (padrao OWASP multi-tenant + simulacao de
auth no Postgres).
