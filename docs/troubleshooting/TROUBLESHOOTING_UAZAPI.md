# 🔧 Guia de Troubleshooting - UazAPI

## 📋 Problemas Comuns e Soluções

### 🚨 Erro: "Configuração do canal incompleta"

**Sintomas:**
- Mensagem não é enviada
- Error 400 na Edge Function
- Log: "Missing configuration"

**Soluções:**
1. **Verificar Configurações do Canal**
   - Acesse `/app/channels`
   - Edite o canal UazAPI
   - Confirme que todos os campos estão preenchidos:
     - ✅ **Token**: Token da instância UazAPI
     - ✅ **Base URL**: URL base (ex: https://subdomain.uazapi.com)
     - ✅ **Nome da Instância**: Nome da instância criada no painel

2. **Formato Correto da Base URL**
   ```
   ✅ Correto: https://api.uazapi.com
   ✅ Correto: https://meusubdominio.uazapi.com
   ❌ Incorreto: api.uazapi.com (sem https://)
   ❌ Incorreto: https://api.uazapi.com/ (com barra final)
   ```

---

### 🚨 Erro: "Canal não encontrado ou inativo"

**Sintomas:**
- Error 404 na Edge Function
- Canal existe mas não funciona

**Soluções:**
1. **Verificar Status do Canal**
   - Canal deve estar **ativo** (toggle ligado)
   - Tipo deve ser **"whatsapp"**
   - Provider deve ser **"UazAPI"**

2. **Verificar Organização**
   - Canal deve pertencer à mesma organização do usuário
   - Verificar se não há problemas de permissão

---

### 🚨 Erro: "Todas as tentativas falharam"

**Sintomas:**
- Error 502 na Edge Function
- Múltiplas tentativas de endpoint falharam

**Análise dos Endpoints Testados:**

#### 1️⃣ **Endpoint Principal**: `/sendText`
```bash
POST https://api.uazapi.com/instance-name/sendText
Authorization: Bearer YOUR_TOKEN
Content-Type: application/json

{
  "chatId": "5511999999999@c.us",
  "text": "Sua mensagem aqui",
  "session": "instance-name"
}
```

#### 2️⃣ **Endpoint Alternativo**: `/sendMessage`
```bash
POST https://api.uazapi.com/instance-name/sendMessage
Authorization: Bearer YOUR_TOKEN
Content-Type: application/json

{
  "chatId": "5511999999999@c.us",
  "message": "Sua mensagem aqui",
  "session": "instance-name"
}
```

#### 3️⃣ **Endpoint Legacy**: `/send/text`
```bash
POST https://api.uazapi.com/instance-name/send/text
token: YOUR_TOKEN
Content-Type: application/json

{
  "phone": "5511999999999",
  "message": "Sua mensagem aqui"
}
```

**Soluções por Status Code:**

| Status | Problema | Solução |
|--------|----------|---------|
| **401** | Token inválido | Verificar token no painel UazAPI |
| **403** | Sem permissão | Verificar se instância está ativa |
| **404** | Endpoint não existe | Verificar base_url e nome da instância |
| **422** | Dados inválidos | Verificar formato do telefone |
| **500** | Erro interno | Problema no servidor UazAPI |

---

### 🚨 Problemas com Números de Telefone

**Processamento do Telefone:**

1. **Formato Original**: `(11) 99999-9999`
2. **Limpeza**: `11999999999` (remove caracteres especiais)
3. **E.164**: `5511999999999` (adiciona código do país)
4. **Chat ID**: `5511999999999@c.us` (formato WhatsApp)

**Formatos Aceitos:**
```
✅ (11) 99999-9999
✅ 11999999999
✅ 5511999999999
✅ +55 11 99999-9999
```

**Problemas Comuns:**
- ❌ Número sem DDD
- ❌ Código de país incorreto
- ❌ Número com menos de 10 dígitos

---

### 🚨 Problemas de Conectividade

**Verificar Conexão da Instância:**

1. **Status no Painel UazAPI**
   - Acesse: https://dashboard.uazapi.com
   - Status deve ser: **"Connected"** 
   - QR Code deve estar **conectado**

2. **Teste Manual da API**
   ```bash
   curl -X POST "https://api.uazapi.com/sua-instancia/sendText" \
     -H "Authorization: Bearer SEU_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{
       "chatId": "5511999999999@c.us",
       "text": "Teste",
       "session": "sua-instancia"
     }'
   ```

3. **Verificar Logs da Edge Function**
   - Acesse: Supabase Dashboard → Edge Functions → Logs
   - Procure por erros detalhados

---

### 🚨 Problemas de Webhook

**Configuração do Webhook:**

1. **URL do Webhook**
   ```
   https://seu-projeto.supabase.co/functions/v1/uazapi-webhook
   ```

2. **Eventos para Configurar**
   - ✅ `message.received`
   - ✅ `message.status`
   - ✅ `connection.status`

3. **Headers Necessários**
   ```
   Authorization: Bearer SEU_SUPABASE_ANON_KEY
   Content-Type: application/json
   ```

---

## 🔍 Como Debugar

### 1. **Verificar Logs da Edge Function**
```typescript
// Logs detalhados são gerados automaticamente:
console.log('Channel configuration:', { hasToken, hasBaseUrl, hasInstanceName });
console.log('Phone processing:', { original, cleaned, e164 });
console.log('UazAPI Attempt:', { description, url, headers, body });
console.log('UazAPI Attempt Response:', { status, data });
```

### 2. **Testar Configurações**
1. Acesse `/app/channels`
2. Edite o canal UazAPI
3. Clique em "Testar Configuração" (se disponível)
4. Ou envie uma mensagem de teste

### 3. **Verificar Mensagens Falhadas**
```sql
-- Query para ver mensagens falhadas
SELECT 
  m.*,
  c.name as contact_name,
  ch.provider,
  ch.config_json
FROM messages_crmecoup m
JOIN conversations_crmecoup conv ON m.conversation_id = conv.id
JOIN contacts_crmecoup c ON conv.contact_id = c.id
JOIN channels_crmecoup ch ON conv.channel_id = ch.id
WHERE m.status = 'failed'
ORDER BY m.created_at DESC;
```

---

## ✅ Checklist de Verificação

### Configuração Básica
- [ ] Canal está ativo
- [ ] Token está correto
- [ ] Base URL está correta
- [ ] Nome da instância está correto
- [ ] Instância está conectada no painel UazAPI

### Conectividade
- [ ] Edge Function está deployada
- [ ] Logs não mostram erros de rede
- [ ] Teste manual da API funciona
- [ ] Webhook está configurado (opcional)

### Formato de Dados
- [ ] Telefone está em formato válido
- [ ] Mensagem não está vazia
- [ ] Contato existe e tem telefone

### Permissões
- [ ] RLS permite acesso ao canal
- [ ] Usuário pertence à organização correta
- [ ] Token do Supabase está correto

---

## 🆘 Quando Pedir Ajuda

Se após seguir este guia o problema persistir, colete as seguintes informações:

1. **Configuração do Canal** (sem expor o token)
2. **Logs da Edge Function** (últimos 10 minutos)
3. **Exemplo de telefone que não funciona**
4. **Status da instância no painel UazAPI**
5. **Resultado do teste manual da API**

---

## 📚 Links Úteis

- [📖 Documentação UazAPI](https://docs.uazapi.com/)
- [🏠 Painel de Controle](https://dashboard.uazapi.com/)
- [🔧 Supabase Edge Functions](https://supabase.com/docs/guides/functions)
- [📞 Formato E.164](https://en.wikipedia.org/wiki/E.164)

---

*Guia atualizado em: 16 de setembro de 2025*
*Baseado na documentação oficial da UazAPI*
