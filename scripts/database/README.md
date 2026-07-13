# 📁 Migrações e Scripts SQL

Esta pasta contém todos os arquivos SQL relacionados ao banco de dados do projeto InboxCRM Deal Flow.

## 📂 Estrutura de Pastas

### `scripts/`
Scripts de migração e configuração principais:
- `add_pipeline_permission.sql` - Adiciona permissões para pipelines
- `CREATE_SUPER_ADMIN.sql` - Cria usuário super admin
- `fix_media_type.sql` - Corrige tipos de mídia

### `utilities/`
Scripts utilitários para investigação, testes e limpeza:
- `CHECK_ORG_ID_COLUMNS.sql` - Verifica colunas org_id
- `CLEAN_FAKE_ORGS.sql` - Remove organizações fake
- `INVESTIGATE_ORGS.sql` - Investiga organizações
- `TESTE_MULTI_TENANT.sql` - Testa funcionalidade multi-tenant

### `supabase/migrations/`
Migrações oficiais do Supabase (43 arquivos):
- Migrações numeradas sequencialmente
- Aplicadas automaticamente pelo Supabase CLI
- Contêm a evolução completa do schema

## 🚀 Como Usar

### Scripts Principais
```bash
# Executar script de permissões
psql -f migrations/scripts/add_pipeline_permission.sql

# Criar super admin
psql -f migrations/scripts/CREATE_SUPER_ADMIN.sql
```

### Scripts Utilitários
```bash
# Verificar integridade do multi-tenant
psql -f migrations/utilities/CHECK_ORG_ID_COLUMNS.sql

# Limpar dados de teste
psql -f migrations/utilities/CLEAN_FAKE_ORGS.sql
```

### Migrações Supabase
```bash
# Aplicar migrações
supabase db push

# Reverter migrações
supabase db reset
```

## ⚠️ Avisos Importantes

1. **SEMPRE faça backup** antes de executar scripts
2. **Teste em ambiente de desenvolvimento** primeiro
3. **Scripts utilitários** são para investigação/debug
4. **Migrações Supabase** são aplicadas automaticamente

## 📝 Convenções

- **Scripts principais**: Nome descritivo em UPPER_CASE
- **Scripts utilitários**: Prefixo com propósito (CHECK_, CLEAN_, etc.)
- **Migrações Supabase**: Formato timestamp_nome.sql
- **Comentários**: Sempre documentar o propósito do script

---

*Última atualização: 18 de outubro de 2025*
