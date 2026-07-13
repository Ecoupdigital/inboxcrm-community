# 🐛 Debug UazAPI - Ambiente Local

## Como Debugar Localmente

### 1. **Console do Navegador**
Abra as ferramentas de desenvolvedor (F12) e observe:

```javascript
// Logs do frontend (src/pages/app/Inbox.tsx)
console.log('Message sent via UazAPI:', sendResult);
console.error('Error sending via UazAPI:', sendError);
console.error('Provider error:', providerError);
```

### 2. **Network Tab**
- Monitore a requisição para a Edge Function
- URL: `/functions/v1/uazapi-send`
- Verifique payload e resposta

### 3. **Logs da Edge Function**
Se usando Supabase remoto:
- Acesse: https://supabase.com/dashboard
- Vá para Edge Functions → Logs
- Procure por logs da função `uazapi-send`

### 4. **Teste Manual da UazAPI**
```bash
# Teste direto na API da UazAPI
curl -X POST "https://api.uazapi.com/SUA_INSTANCIA/sendText" \
  -H "Authorization: Bearer SEU_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "chatId": "5511999999999@c.us",
    "text": "Teste manual",
    "session": "SUA_INSTANCIA"
  }'
```

## Problemas Comuns no Ambiente Local

### 1. **CORS Error**
Se aparecer erro de CORS:
- Verifique se a Edge Function está rodando
- Confirme que o Supabase local está ativo

### 2. **Token Inválido**
```
Error 401: Unauthorized
```
- Verifique se o token está correto
- Confirme se a instância está ativa no painel UazAPI

### 3. **Instância Desconectada**
```
Error 422: Instance not connected
```
- Vá para o painel UazAPI
- Reconecte o WhatsApp escaneando o QR Code

### 4. **Número Inválido**
```
Error: Invalid phone number format
```
- Use formato: (11) 99999-9999
- Ou: 5511999999999
- Evite: números sem DDD ou código de país

## Ferramentas de Debug

### 1. **Diálogo de Erro Detalhado**
O sistema agora mostra um diálogo com:
- Todas as tentativas de endpoint
- Respostas da API
- Sugestões específicas

### 2. **Logs Estruturados**
```typescript
// Logs automáticos na Edge Function
console.log('Phone processing:', { original, cleaned, e164 });
console.log('UazAPI Attempt:', { description, url, headers, body });
console.log('UazAPI Attempt Response:', { status, data });
```

### 3. **Estado das Mensagens**
Verifique no banco de dados:
```sql
SELECT status, error_json FROM messages_crmecoup 
WHERE direction = 'out' 
ORDER BY created_at DESC 
LIMIT 10;
```

## Checklist de Teste

- [ ] Projeto roda em `http://localhost:5173`
- [ ] Login funciona
- [ ] Canal UazAPI está configurado
- [ ] Instância está conectada no painel UazAPI
- [ ] Contato tem telefone válido
- [ ] Console não mostra erros de CORS
- [ ] Edge Function responde (sem 404)
- [ ] Logs mostram tentativas de envio
- [ ] Diálogo de erro aparece se falhar
