# 🛠️ Scripts - Inbox Deal Flow

Esta pasta contém todos os scripts auxiliares do projeto, organizados por categoria.

## 📂 Estrutura

### `database/`
Scripts SQL para manutenção e debug do banco de dados.

**Subpastas:**
- `scripts/` - Scripts principais (criar super admin, permissões, fixes)
- `utilities/` - Scripts utilitários (verificação, limpeza, testes)

**Exemplos:**
```bash
# Criar super admin
psql -f scripts/database/scripts/CREATE_SUPER_ADMIN.sql

# Verificar org_id em todas as tabelas
psql -f scripts/database/utilities/CHECK_ORG_ID_COLUMNS.sql
```

### `debug-sql/`
Scripts SQL temporários de debug e troubleshooting.

**Conteúdo típico:**
- Queries de debug de automações
- Verificações de triggers
- Scripts de teste pontuais
- Fixes temporários

⚠️ **Nota**: Estes scripts são temporários e podem ser deletados após uso.

### `test/` *(não criado ainda)*
Scripts de teste automatizado (`.mjs`, Playwright, etc)

**Planejado para:**
- `test-automations.mjs`
- `test-browser-automation.mjs`
- `test-comprehensive.mjs`
- Etc.

### `deploy/` *(não criado ainda)*
Scripts de deployment e CI/CD

**Planejado para:**
- Scripts de deploy de Edge Functions
- Scripts de aplicação de migrations
- Scripts de build e release

---

## 🚀 Uso Geral

### Scripts SQL
```bash
# Via psql local
psql -U postgres -d your_db -f scripts/database/scripts/script.sql

# Via Supabase CLI
supabase db execute --file scripts/database/scripts/script.sql
```

### Scripts Node/Deno
```bash
# Scripts .mjs
node scripts/test/test-automations.mjs

# Scripts Deno
deno run --allow-all scripts/test/script.ts
```

---

## ⚠️ Convenções

1. **Naming**: Use nomes descritivos em kebab-case ou UPPER_CASE
2. **Documentação**: Sempre adicione comentários explicando o propósito
3. **Organização**: Coloque na pasta apropriada por categoria
4. **Temporários**: Scripts de debug devem ir em `debug-sql/`
5. **Permanentes**: Scripts úteis devem ir em `database/scripts/` ou `database/utilities/`

---

## 📝 Adicionando Novos Scripts

### Script SQL permanente
```bash
# Adicionar em database/scripts/ se for ação principal
# Adicionar em database/utilities/ se for utilitário/investigação
vim scripts/database/scripts/novo-script.sql
```

### Script de debug temporário
```bash
# Adicionar em debug-sql/ (pode ser deletado depois)
vim scripts/debug-sql/debug-issue-123.sql
```

---

**Última atualização**: 2025-10-25 (Reorganização do projeto)
