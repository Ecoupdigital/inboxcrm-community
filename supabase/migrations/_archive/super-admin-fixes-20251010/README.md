# Migrations Arquivadas - Super Admin RLS Fixes (10/Out/2025)

## Motivo do Arquivamento

Estas migrations foram criadas sequencialmente no mesmo dia (10/Out/2025) para resolver um problema de recursão infinita nas políticas RLS da tabela `super_admins_crmecoup`.

## Problema Original

A função `is_super_admin_crmecoup()` causava recursão infinita quando usada em políticas RLS, pois a própria tabela `super_admins_crmecoup` tinha RLS habilitado.

## Tentativas Arquivadas

1. **20251010000003_fix_super_admin_rls.sql** - Primeira tentativa: políticas baseadas em auth.uid()
2. **20251010000004_fix_super_admin_rls_v2.sql** - Segunda tentativa: simplificação das políticas
3. **20251010000005_fix_recursion_final.sql** - Terceira tentativa: SECURITY DEFINER na função

## Solução Final (Mantida)

A migration **20251010000007_fix_all_final.sql** consolida todas as tentativas anteriores e implementa a solução completa:

- Função `is_super_admin_crmecoup()` com `SECURITY DEFINER` para evitar RLS
- Políticas RLS simplificadas e não recursivas
- Aplicação em todas as tabelas afetadas (organizations, memberships, audit_log, super_admins)

## Data de Arquivamento

2025-10-25 (Reorganização do projeto)

## Observação

Estas migrations NÃO devem ser reaplicadas. A solução final (`20251010000007_fix_all_final.sql`) já contém todas as mudanças necessárias.
