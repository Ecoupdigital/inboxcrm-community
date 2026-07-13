# Tests — Inbox Deal Flow

Plano detalhado em [`../TEST-PLAN.md`](../TEST-PLAN.md). Este arquivo é o **runbook**.

## ⚠️ Filosofia — testes em PRODUÇÃO com dados reais

Por decisão do dono, esta suite **não usa seeds nem mocks**. Roda contra:
- **Banco de produção** (`YOUR_PROJECT_REF`)
- **Login real** (`e2e@example.com`)
- **Organização real** (`jonathanrenan.ia`)
- **Instância UazAPI real** enviando mensagens entre seus dois números
- **OpenAI / Anthropic real** (se testes de AI rodarem)

### Regras de segurança

1. **Prefixo obrigatório `[E2E]`** — todo objeto criado por teste leva esse prefixo no nome
2. **Cleanup só apaga o que começa com `[E2E]`** — zero risco pra dados reais
3. **Sem DELETE em PROD sem prefixo** — scripts recusam executar
4. **Sem disparo de campanha real** — campanhas ficam em `draft`
5. **Credenciais em `tests/.env.test`** — ignorado pelo git, `chmod 600`

## Estrutura

```
tests/
├── .env.test              # Credenciais reais (gitignored)
├── .env.example           # Template
├── mocks/                 # (vazio — não usamos mocks)
├── fixtures/              # Arquivos pra upload (xlsx, pdf)
├── utils/
│   ├── uazapi.mjs         # Cliente UazAPI (envio, recepção, presença)
│   └── cleanup.mjs        # Remove objetos [E2E] após testes
├── rls/                   # Suite SQL read-only
├── functions/             # curl pras 27 Edge Functions
└── e2e/
    ├── auth.setup.ts      # Login salva storageState
    ├── 00-smoke/          # Rota carrega sem crash
    ├── 10-inbox/          # CRUD + UI do Inbox
    ├── 20-crm/            # Kanban, deals [E2E]
    ├── 30-contacts/       # Contatos [E2E]
    ├── 40-campaigns/      # Draft only — não dispara
    ├── 50-channels/       # READ ONLY — não mexe em canais reais
    ├── 60-automations/    # READ ONLY (cria só [E2E])
    ├── 70-ai/             # Playground real
    ├── 80-settings/       # CRUD de items triviais ([E2E])
    └── 90-journeys/       # Jornadas 100% reais com UazAPI
        ├── 01-lead-to-deal.spec.ts       # UazAPI→Inbox→Reply→CRM
        ├── 02-whatsapp-media.spec.ts     # Envio/recebimento de mídia real
        ├── 03-manual-incoming.spec.ts    # Você envia do celular, teste valida
        ├── 04-ai-knowledge-real.spec.ts  # Agent real respondendo
        └── 05-campaign-draft.spec.ts     # Campanha em draft (sem dispatch)
```

## Setup (uma vez)

```bash
# 1. Instalar deps
npm install
npx playwright install chromium

# 2. Preencher .env.test
# Já criado em 2026-04-16 com as credenciais do Jonathan.
# Verifica: cat tests/.env.test | grep E2E_EMAIL

# 3. Garantir app rodando na porta 8082
npm run dev
```

## Rodar

### Tudo (contra prod, com confirmação)
```bash
bash tests/run-all.sh
```

### Apenas uma camada
```bash
bash tests/rls/run.sh                             # RLS read-only
bash tests/functions/run.sh                       # Edge Functions
npm run test:e2e -- tests/e2e/90-journeys         # Jornadas reais
npm run test:e2e -- tests/e2e/10-inbox            # Inbox CRUD
```

### Só um spec
```bash
npm run test:e2e -- tests/e2e/90-journeys/01-lead-to-deal.spec.ts
npm run test:e2e:headed -- tests/e2e/90-journeys/01-lead-to-deal.spec.ts   # ver browser
npm run test:e2e:ui                                                         # modo debug
```

### Recebimento manual (pede pra enviar do celular)
```bash
E2E_MANUAL=true npm run test:e2e -- tests/e2e/90-journeys/03-manual-incoming.spec.ts
```

## Utilitários

### Enviar mensagem pelo CLI (via UazAPI real)
```bash
# Texto
node tests/utils/uazapi.mjs send 5551997129135 "Oi do E2E CLI"

# Status da instância
node tests/utils/uazapi.mjs status

# Últimas 10 mensagens de um chat
node tests/utils/uazapi.mjs find 5551997129135

# Aguardar nova mensagem chegar (60s)
node tests/utils/uazapi.mjs wait 5551997129135 60
```

### Cleanup — lista tudo com `[E2E]`
```bash
# Dry-run (só lista):
node tests/utils/cleanup.mjs

# Apaga (com confirmação y/N):
node tests/utils/cleanup.mjs --delete
```

## Troubleshooting

### "Login falhou"
- Abre `tests/.env.test`, confere `E2E_EMAIL` e `E2E_PASSWORD`
- Tenta login manual no browser em `http://127.0.0.1:8082/login`
- Se sessão persiste, apaga `.playwright/.auth/user.json` e roda de novo

### "Conversation Jonathan Renan não encontrada"
- Confere no Inbox que existe uma conversation com o número `5551997129135`
- Pode ser que o nome do contato seja diferente — edita os locators em `90-journeys/01-lead-to-deal.spec.ts` linha 40-48

### "UazAPI retornou 401"
- Token em `UAZAPI_INSTANCE_TOKEN` expirou ou instância foi desconectada
- Checa: `node tests/utils/uazapi.mjs status`

### Testes deixaram dados sujos
- Lista: `node tests/utils/cleanup.mjs`
- Apaga: `node tests/utils/cleanup.mjs --delete`

## Critério de release

Ver seção 10 de [`../TEST-PLAN.md`](../TEST-PLAN.md).
