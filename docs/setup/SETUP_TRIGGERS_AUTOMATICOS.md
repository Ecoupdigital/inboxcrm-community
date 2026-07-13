# 🤖 Setup de Triggers Automáticos

## Problema

Você conseguiu **disparar automações manualmente** ✅, mas quando uma **mensagem chega**, a automação não executa automaticamente.

**Por quê?** O trigger SQL cria a execução com status `pending`, mas não tem ninguém processando a fila.

---

## ✅ Solução Simples (Recomendada)

Vou te dar **2 opções**: uma super simples (webhook) e outra mais robusta (database webhook).

---

## Opção 1: Webhook Periódico (MAIS SIMPLES) ⭐

Esta é a solução mais fácil e recomendada para começar.

### Como Funciona

1. Quando uma mensagem chega → Trigger SQL cria execução `pending`
2. A cada X segundos → Webhook chama `automation-process-queue`
3. `automation-process-queue` → Processa execuções pending chamando `automation-executor`

### Deploy

**1. Deploy da Edge Function `automation-process-queue`**

```bash
cd /Users/jonathanouteiro/crm-ecoup/inbox-deal-flow
supabase functions deploy automation-process-queue
```

**2. Configurar Cron Job**

Use qualquer serviço de cron gratuito:

**Opção A: Supabase Cron (Recomendado se disponível no seu plano)**

No dashboard do Supabase:
- Database → Cron Jobs → New Cron Job
- Schedule: `*/10 * * * *` (a cada 10 segundos use: `* * * * *` mas pode sobrecarregar)
- SQL Command:
```sql
SELECT net.http_post(
    url := 'https://SEU-PROJETO.supabase.co/functions/v1/automation-process-queue',
    headers := jsonb_build_object('Authorization', 'Bearer SEU_ANON_KEY'),
    body := jsonb_build_object('source', 'cron')
);
```

**Opção B: Cron-job.org (Gratuito, Externo)**

1. Vá em https://cron-job.org/
2. Crie conta grátis
3. Create New Cron Job:
   - Title: "Automation Queue Processor"
   - URL: `https://SEU-PROJETO.supabase.co/functions/v1/automation-process-queue`
   - Schedule: `Every 10 seconds` (ou `Every minute` para economia)
   - Headers: Adicione `Authorization: Bearer SEU_ANON_KEY`

**Opção C: EasyCron (Gratuito, até 1 minuto de intervalo)**

1. Vá em https://www.easycron.com/
2. Crie conta grátis
3. Add Cron Job:
   - URL: `https://SEU-PROJETO.supabase.co/functions/v1/automation-process-queue`
   - Cron Expression: `* * * * *` (a cada minuto)

**Opção D: GitHub Actions (Gratuito, 5 min min)**

Crie `.github/workflows/automation-queue.yml`:

```yaml
name: Process Automation Queue

on:
  schedule:
    - cron: '*/5 * * * *'  # A cada 5 minutos
  workflow_dispatch:  # Permite trigger manual

jobs:
  process:
    runs-on: ubuntu-latest
    steps:
      - name: Call automation queue processor
        run: |
          curl -X POST \
            -H "Authorization: Bearer ${{ secrets.SUPABASE_ANON_KEY }}" \
            https://SEU-PROJETO.supabase.co/functions/v1/automation-process-queue
```

E adicione `SUPABASE_ANON_KEY` nos Secrets do repositório.

### ✅ Vantagens
- ✅ Super simples de configurar
- ✅ Não precisa de worker rodando 24/7
- ✅ Funciona com serviços gratuitos
- ✅ Fácil de debugar (veja logs na Edge Function)

### ❌ Desvantagens
- ⏱️ Delay de até X segundos (depende do intervalo do cron)
- 🔄 Processa em lote (até 10 por vez)

---

## Opção 2: Database Webhook (MAIS RÁPIDO)

Executa **imediatamente** quando a mensagem chega.

### Como Funciona

1. Mensagem chega → Trigger SQL cria execução E chama webhook
2. Webhook → Chama `automation-process-queue` imediatamente
3. Processa em tempo real (< 1 segundo)

### Deploy

**1. Habilitar extensão `http` no Supabase**

No Supabase Dashboard:
- Database → Extensions
- Procure por `http`
- Clique em **Enable**

**2. Aplicar Migration**

Execute no SQL Editor:

```sql
-- supabase/migrations/20250118000002_automation_direct_execution.sql
-- (Cole o conteúdo do arquivo aqui)
```

**3. Configurar variáveis do banco**

```sql
ALTER DATABASE postgres SET app.settings.supabase_url = 'https://SEU-PROJETO.supabase.co';
ALTER DATABASE postgres SET app.settings.supabase_anon_key = 'SUA_ANON_KEY_AQUI';
```

**4. Deploy da Edge Function**

```bash
supabase functions deploy automation-process-queue
```

### ✅ Vantagens
- ⚡ Execução instantânea (< 1 segundo)
- 🎯 Processa cada mensagem individualmente
- 🔥 Mais robusto para produção

### ❌ Desvantagens
- 🛠️ Configuração mais complexa
- 🔧 Precisa habilitar extensão `http` (nem sempre disponível)
- 🐛 Mais difícil de debugar

---

## 🧪 Como Testar

Depois de configurar qualquer uma das opções:

### Teste 1: Verificar se o cron/webhook está funcionando

**Ver logs da Edge Function:**
1. Supabase Dashboard → Edge Functions → `automation-process-queue`
2. Clique em **Logs**
3. Você deve ver chamadas periódicas

**Ou teste manualmente:**
```bash
curl -X POST \
  -H "Authorization: Bearer SEU_ANON_KEY" \
  https://SEU-PROJETO.supabase.co/functions/v1/automation-process-queue
```

Resposta esperada:
```json
{
  "message": "No pending executions",
  "processed": 0
}
```

ou

```json
{
  "message": "Queue processing complete",
  "processed": 2,
  "succeeded": 2,
  "failed": 0
}
```

### Teste 2: Enviar mensagem e ver se automação executa

1. Configure uma automação com trigger **"Receber mensagem"**
2. Certifique-se que está **ativa** (toggle ligado)
3. Envie uma mensagem de teste pelo WhatsApp/Instagram
4. Aguarde até X segundos (intervalo do cron)
5. Vá em **Logs de Execução** na automação
6. Você deve ver a execução com status **completed**!

---

## 📊 Monitoramento

### Ver execuções pendentes

```sql
SELECT
  ae.id,
  ae.automation_id,
  a.name,
  ae.status,
  ae.started_at,
  NOW() - ae.started_at as pending_duration
FROM automation_executions_crmecoup ae
LEFT JOIN automations_crmecoup a ON a.id = ae.automation_id
WHERE ae.status = 'pending'
ORDER BY ae.started_at DESC;
```

### Ver estatísticas de processamento

```sql
SELECT
  status,
  COUNT(*) as total,
  AVG(EXTRACT(EPOCH FROM (completed_at - started_at))) as avg_duration_seconds
FROM automation_executions_crmecoup
WHERE started_at > NOW() - INTERVAL '24 hours'
GROUP BY status;
```

---

## 🐛 Troubleshooting

### Problema: Execuções ficam pending para sempre

**Causa:** Cron job não está rodando ou Edge Function não está deployada

**Solução:**
1. Verifique se `automation-process-queue` está deployada
2. Teste manualmente com curl (comando acima)
3. Verifique logs do cron job

### Problema: Automação não dispara quando mensagem chega

**Causa:** Trigger SQL não está criado ou automação não está ativa

**Solução:**
```sql
-- Verificar triggers
SELECT tgname FROM pg_trigger WHERE tgname LIKE 'automation%';

-- Verificar automações ativas
SELECT id, name, trigger_type, is_active
FROM automations_crmecoup
WHERE is_active = true;

-- Verificar se execuções estão sendo criadas
SELECT * FROM automation_executions_crmecoup
ORDER BY started_at DESC
LIMIT 10;
```

### Problema: Edge Function retorna erro

**Solução:**
1. Veja logs da Edge Function no dashboard
2. Verifique se `automation-executor` está deployada
3. Teste execução manual com "Disparar"

---

## 📝 Arquivos Criados

1. ✅ `supabase/functions/automation-process-queue/index.ts` - Edge Function processadora
2. ✅ `supabase/migrations/20250118000002_automation_direct_execution.sql` - SQL para webhook direto (Opção 2)
3. ✅ Este guia

---

## 🎯 Recomendação

**Para começar:** Use **Opção 1** (Webhook Periódico) com **cron-job.org** (intervalo de 1 minuto)

**Para produção:** Migre para **Opção 2** (Database Webhook) quando tiver mais volume

---

## ✅ Checklist Final

- [ ] Deploy `automation-executor` (feito anteriormente)
- [ ] Deploy `automation-process-queue`
- [ ] Configurar cron job (cron-job.org ou similar)
- [ ] Testar com curl manualmente
- [ ] Enviar mensagem de teste
- [ ] Verificar logs de execução

---

**Próximo passo:** Deploy da `automation-process-queue` e configuração do cron! 🚀
