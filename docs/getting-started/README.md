# Getting started — alunos

## Atalho: deixar a IA te guiar

Cole no Claude Code / Cursor / outra IA o arquivo:

**[PROMPT-PARA-IA.md](./PROMPT-PARA-IA.md)**

+ o link do repo: https://github.com/Ecoupdigital/inboxcrm-community  

A IA segue o roteiro completo de instalação.

---

# Getting started — alunos

Roteiro mínimo para ter o InboxCRM Community rodando e entender o sistema.

## 1. Contas e ferramentas

- Node.js 18+
- Conta [Supabase](https://supabase.com) (plano free serve para estudar)
- (Opcional) número WhatsApp + provedor (UazAPI ou Cloud API) para testar inbox de verdade
- Git + editor (Cursor / VS Code / Claude Code)

## 2. Subir o backend

Siga o **[INSTALL.md](../../INSTALL.md)** na raiz. Resumo:

1. Criar projeto Supabase  
2. Aplicar `supabase/migrations/`  
3. Configurar secrets das Edge Functions  
4. Deploy das functions  
5. Bootstrap: 1 organização + 1 usuário admin  

## 3. Subir o frontend

```bash
cp .env.example .env
# preencha URL + anon key do SEU projeto
npm install
npm run dev
```

## 4. Primeiro uso

1. Login com o admin criado no bootstrap  
2. **Settings → Organização / Membros** — convide colegas se quiser  
3. **Canais** — conecte WhatsApp (ou deixe para depois e explore CRM a seco)  
4. **Pipelines** — crie estágios (Novo → Qualificação → Proposta → Ganho/Perdido)  
5. **Contatos + CRM** — crie um contato e um deal  
6. **Automações** — monte um fluxo simples (ex.: deal criado → notificar)  
7. **AI Hub** — configure uma API key de LLM e um agente de teste  

## 5. Mapa mental do código

```
Mensagem chega (webhook Edge Function)
  → grava message + conversation (RLS por org)
  → pode disparar automação / IA
  → aparece no Inbox (React Query + realtime)

Deal no Kanban
  → stages/pipelines
  → automações por mudança de estágio
```

Arquivos âncora:

- `src/App.tsx` — rotas  
- `src/contexts/OrganizationContext.tsx` — tenant atual  
- `src/hooks/useConversations.ts` / `useDeals.ts` — dados  
- `supabase/functions/uazapi-webhook` — entrada WhatsApp  
- `supabase/functions/automation-executor` — motor de fluxos  
- `src/lib/automation/nodeTypes.ts` — catálogo de nós  

## 6. Feature flags

Flags nascem **OFF** por organização (`feature_flags` jsonb). Veja `docs/standalone/FLAGS.md` e Settings → Recursos.

## 7. Boas práticas na customização

- Não quebre RLS: toda query sensível respeita `org_id`  
- Novas tabelas: migration + policy  
- Nova Edge Function: auth JWT / cron secret como as existentes  
- Commits pequenos; mantenha `npm run build` verde  

## 8. Onde pedir ajuda

- Issues neste repositório  
- Comunidade / mentoria EcoUp (se você é aluno do programa)  
