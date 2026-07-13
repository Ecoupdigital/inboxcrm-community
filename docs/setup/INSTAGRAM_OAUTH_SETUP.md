# 📸 Guia de Configuração OAuth - Instagram

## ✅ Checklist de Pré-requisitos

Antes de começar, certifique-se de ter:

- [ ] App criado no Meta for Developers (https://developers.facebook.com)
- [ ] Produtos adicionados: Messenger, Instagram, Webhooks
- [ ] App ID e App Secret copiados
- [ ] Conta Instagram convertida para **Business** ou **Creator**
- [ ] Instagram vinculado a uma **Página do Facebook**
- [ ] Você é Admin da Página do Facebook

---

## 🔧 Passo 1: Configurar Variáveis de Ambiente

1. Abra o arquivo `.env` na raiz do projeto
2. Preencha as variáveis do frontend:

```env
VITE_META_APP_ID="SEU_APP_ID_AQUI"
VITE_META_REDIRECT_URI="http://localhost:5173/instagram/callback"
```

3. Configure o App Secret como secret do Supabase (backend-only, NUNCA no .env do frontend):

```bash
supabase secrets set META_APP_SECRET="SEU_APP_SECRET_AQUI"
```

4. Salve o arquivo `.env`

---

## 🌐 Passo 2: Configurar URLs no Meta App

### 2.1 - Domínios Permitidos

1. Acesse: https://developers.facebook.com/apps
2. Selecione seu app
3. Vá em **Settings → Basic**
4. Em **App Domains**, adicione:
   ```
   localhost
   ```

### 2.2 - OAuth Redirect URIs

1. No menu lateral, clique em **Facebook Login → Settings**
2. Em **Valid OAuth Redirect URIs**, adicione:
   ```
   http://localhost:5173/instagram/callback
   ```
3. Clique em **Save Changes**

### 2.3 - URLs de Política

Ainda em **Settings → Basic**:

```
Privacy Policy URL: http://localhost:5173/privacy.html
Terms of Service URL: http://localhost:5173/terms.html
```

---

## 🚀 Passo 3: Testar o Fluxo OAuth

### 3.1 - Iniciar o Servidor de Desenvolvimento

```bash
npm run dev
```

O servidor deve iniciar em: http://localhost:5173

### 3.2 - Navegar até Canais

1. Faça login no CRM eCoup
2. Vá para **Canais** no menu lateral
3. Clique em **Novo Canal**

### 3.3 - Conectar Instagram

1. Selecione:
   - **Tipo:** Instagram
   - **Provedor:** Meta Business

2. Vá para a aba **Configuração Avançada**

3. Você verá um card azul com o botão **"Conectar Instagram"**

4. Clique no botão

### 3.4 - Fluxo de Autorização

Você será redirecionado para o Facebook, onde:

1. **Login** - Entre com sua conta Facebook (se não estiver logado)

2. **Selecionar Página** - Escolha a Página do Facebook conectada ao Instagram

3. **Permissões** - Será solicitado:
   - ✓ Gerenciar mensagens do Instagram
   - ✓ Acessar comentários do Instagram
   - ✓ Informações básicas da página

4. **Confirmar** - Clique em "Continuar" ou "Autorizar"

### 3.5 - Callback e Salvamento

Após autorizar:

1. Você será redirecionado para: `http://localhost:5173/instagram/callback`

2. Verá uma tela de carregamento com as etapas:
   - ✓ Trocando código por token de acesso
   - ✓ Buscando informações da conta Instagram
   - ✓ Salvando configurações no banco de dados

3. Se tudo correr bem:
   - ✓ Mensagem de sucesso
   - ✓ Redirecionamento automático para a página de Canais

4. Você verá o canal Instagram criado na lista!

---

## 🔍 Verificar se Funcionou

### No Banco de Dados

Abra o Supabase Dashboard e verifique a tabela `channels_crmecoup`:

```sql
SELECT
  id,
  type,
  provider,
  is_active,
  config_json->>'instagram_username' as username,
  created_at
FROM channels_crmecoup
WHERE type = 'instagram';
```

Deve retornar algo como:

| id | type | provider | is_active | username | created_at |
|----|------|----------|-----------|----------|------------|
| uuid... | instagram | Meta Business | true | seu_username | 2025-10-03... |

### No Console do Navegador

Abra as **DevTools** (F12) e procure por logs:

```
✅ Access token obtido: ...
✅ Página encontrada: Nome da Página
✅ Instagram Account ID: 123456789
✅ Instagram profile: {...}
✅ Canal salvo com sucesso: uuid...
```

---

## ❌ Troubleshooting

### Erro: "URL is not allowed by the Application configuration"

**Solução:**
1. Verifique se `localhost` está em **App Domains**
2. Verifique se `http://localhost:5173/instagram/callback` está em **Valid OAuth Redirect URIs**
3. Salve as alterações e tente novamente

### Erro: "Nenhuma Página do Facebook conectada a uma conta Instagram Business"

**Solução:**
1. Sua conta Instagram precisa ser Business ou Creator
2. No app Instagram (mobile):
   - Configurações → Conta → Trocar para conta profissional
3. Vincule à sua Página do Facebook:
   - Configurações → Conta → Conectar Página

### Erro: "client_id is invalid"

**Solução:**
1. Verifique se o App ID no `.env` está correto
2. Copie novamente do Meta Dashboard
3. Reinicie o servidor (`npm run dev`)

### Erro: "redirect_uri_mismatch"

**Solução:**
1. A URL de callback deve ser EXATAMENTE:
   ```
   http://localhost:5173/instagram/callback
   ```
2. Sem barra no final
3. Sem https (em desenvolvimento)

### Callback não processa (fica carregando)

**Solução:**
1. Abra o Console (F12) e veja os erros
2. Verifique se as variáveis de ambiente estão corretas
3. Verifique se `META_APP_SECRET` está configurado nas secrets do Supabase (`supabase secrets list`)

---

## 📊 Dados Salvos no Canal

Quando a conexão for bem-sucedida, o `config_json` do canal terá:

```json
{
  "access_token": "EAAxxxxx...",
  "page_id": "123456789",
  "instagram_business_account_id": "987654321",
  "instagram_username": "seu_username",
  "instagram_name": "Nome do Perfil",
  "profile_picture_url": "https://...",
  "connected_at": "2025-10-03T..."
}
```

---

## 🎯 Próximos Passos

Após conectar com sucesso:

1. ✅ **Webhook** - Configurar webhook para receber mensagens
2. ✅ **Edge Function** - Criar função para processar mensagens
3. ✅ **Envio** - Implementar envio de mensagens
4. ✅ **Comentários** - Adicionar suporte a comentários

---

## 📝 Notas Importantes

### Token de Acesso

- **Validade:** Tokens de usuário expiram em 60 dias
- **Renovação:** Implemente refresh automático (próxima etapa)
- **Segurança:** NUNCA commite o `.env` no Git

### Permissões

Em desenvolvimento, você tem acesso às permissões automaticamente se for:
- Administrador do app
- Desenvolvedor do app
- Testador do app

Para produção, você precisará de **App Review** da Meta.

### Limitações em Desenvolvimento

- Apenas contas de teste e admins podem usar
- Para outros usuários, precisa de App Review
- Rate limits aplicam (200 chamadas/hora)

---

## 🆘 Precisa de Ajuda?

Se encontrar problemas:

1. Verifique os logs do console (F12)
2. Verifique o Supabase Dashboard (tabela `channels_crmecoup`)
3. Revise as configurações no Meta for Developers
4. Certifique-se de que todas as variáveis de ambiente estão corretas

---

**Boa sorte! 🚀**
