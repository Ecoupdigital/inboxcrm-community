-- ============================================================================
-- Migration: contacts_crmecoup — UNIQUE(org_id, phone)
-- ============================================================================
-- Previne a duplicação de contatos com mesmo phone dentro da mesma org.
--
-- Contexto (BUG-001): findOrCreateContact faz SELECT + INSERT sem atomicidade.
-- Em chamadas concorrentes, ambas chegam "no existing" e ambas inserem —
-- gerando múltiplos contatos com o mesmo phone. Com UNIQUE, a segunda
-- INSERT falha e a função pode usar ON CONFLICT pra tratar.
--
-- Data: 2026-04-16
-- ============================================================================

-- Índice parcial: só exige unicidade quando phone NOT NULL E não vazio.
-- Permite múltiplos contatos sem phone (ex: contatos só com e-mail ou instagram_id).
CREATE UNIQUE INDEX IF NOT EXISTS contacts_crmecoup_org_phone_unique
  ON public.contacts_crmecoup (org_id, phone)
  WHERE phone IS NOT NULL AND phone <> '';

-- Comentário descritivo
COMMENT ON INDEX public.contacts_crmecoup_org_phone_unique IS
  'Garante 1 contato por (org_id, phone). Phones NULL/vazios são ignorados. Ref: BUG-001 em tests/FINDINGS.md.';
