-- =====================================================
-- TESTE: Confirmar Comportamento Multi-Tenant
-- =====================================================
-- Execute este arquivo para entender como RLS está funcionando
-- =====================================================

-- STEP 1: Ver suas organizações e memberships
-- =====================================================
SELECT
  m.id as membership_id,
  m.org_id,
  o.name as org_name,
  m.role,
  m.created_at
FROM memberships_crmecoup m
JOIN organizations_crmecoup o ON m.org_id = o.id
WHERE m.user_id = auth.uid()
ORDER BY m.created_at ASC;

-- RESULTADO ESPERADO:
-- Se você ver MÚLTIPLAS linhas, você pertence a múltiplas organizações
-- =====================================================

-- STEP 2: Ver quantos deals você tem acesso
-- =====================================================
SELECT
  d.id,
  d.title,
  d.org_id,
  o.name as org_name,
  d.created_at
FROM deals_crmecoup d
JOIN organizations_crmecoup o ON d.org_id = o.id
ORDER BY d.created_at DESC
LIMIT 20;

-- RESULTADO ESPERADO:
-- Se você ver deals de MÚLTIPLAS org_id, confirmamos o problema!
-- RLS está retornando dados de TODAS as suas organizações
-- =====================================================

-- STEP 3: Contar deals por organização
-- =====================================================
SELECT
  o.id as org_id,
  o.name as org_name,
  COUNT(d.id) as total_deals
FROM organizations_crmecoup o
LEFT JOIN deals_crmecoup d ON o.id = d.org_id
WHERE EXISTS (
  SELECT 1 FROM memberships_crmecoup m
  WHERE m.org_id = o.id AND m.user_id = auth.uid()
)
GROUP BY o.id, o.name
ORDER BY o.name;

-- RESULTADO ESPERADO:
-- Ver quantos deals existem em cada organização que você tem acesso
-- =====================================================

-- STEP 4: Verificar política RLS de deals
-- =====================================================
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual as using_expression,
  with_check as with_check_expression
FROM pg_policies
WHERE tablename = 'deals_crmecoup'
ORDER BY policyname;

-- RESULTADO ESPERADO:
-- Ver a política RLS atual de deals_crmecoup
-- Procurar por "user_has_org_access_crmecoup" na coluna using_expression
-- =====================================================

-- STEP 5: Testar função helper diretamente
-- =====================================================
-- Substitua os UUIDs pelos valores reais das suas organizações
/*
SELECT
  org_id,
  name,
  public.user_has_org_access_crmecoup(auth.uid(), org_id) as has_access
FROM organizations_crmecoup
ORDER BY name;
*/

-- RESULTADO ESPERADO:
-- Ver TRUE para TODAS as organizações que você pertence
-- =====================================================

-- STEP 6: Ver contatos por organização
-- =====================================================
SELECT
  o.id as org_id,
  o.name as org_name,
  COUNT(c.id) as total_contacts
FROM organizations_crmecoup o
LEFT JOIN contacts_crmecoup c ON o.id = c.org_id
WHERE EXISTS (
  SELECT 1 FROM memberships_crmecoup m
  WHERE m.org_id = o.id AND m.user_id = auth.uid()
)
GROUP BY o.id, o.name
ORDER BY o.name;

-- =====================================================
-- STEP 7: Ver conversas por organização
-- =====================================================
SELECT
  o.id as org_id,
  o.name as org_name,
  COUNT(conv.id) as total_conversations
FROM organizations_crmecoup o
LEFT JOIN conversations_crmecoup conv ON o.id = conv.org_id
WHERE EXISTS (
  SELECT 1 FROM memberships_crmecoup m
  WHERE m.org_id = o.id AND m.user_id = auth.uid()
)
GROUP BY o.id, o.name
ORDER BY o.name;

-- =====================================================
-- ANÁLISE DOS RESULTADOS
-- =====================================================

/*
🔍 O QUE PROCURAR:

1. STEP 1 - Memberships:
   - Quantas organizações você pertence?
   - Se > 1, você tem acesso a múltiplas orgs

2. STEP 2 - Deals:
   - Os deals mostrados são de ORG_IDs diferentes?
   - Se SIM, confirmamos que RLS retorna TODOS os dados

3. STEP 3 - Contagem:
   - Há deals em múltiplas organizações?
   - Números batem com o que você vê no frontend?

4. STEP 4 - RLS Policy:
   - A política usa "user_has_org_access_crmecoup"?
   - Isso explica por que retorna múltiplas orgs

5. STEP 5 - Função Helper:
   - Retorna TRUE para TODAS as suas orgs?
   - Confirma que RLS não sabe qual org está "ativa"

📊 CONCLUSÃO ESPERADA:

Se você pertence a 3 organizações:
- STEP 2 mostrará deals das 3 organizações
- Isso explica por que trocar de org não muda os dados
- RLS está funcionando CORRETAMENTE (filtra por memberships)
- Mas não há conceito de "organização ativa"

🎯 PRÓXIMO PASSO:

Se confirmado o problema, precisamos implementar:
- Session Variable para "current_org_id"
- Modificar RLS para usar essa variável
- Atualizar frontend para setar a variável ao trocar org
*/

-- =====================================================
-- EXPORT DOS RESULTADOS
-- =====================================================
-- Salve os resultados deste teste para documentar o comportamento atual
-- Isso será útil para comparar depois da implementação da solução
