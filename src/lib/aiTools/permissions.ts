// Permission helpers para fluxo de overrides de system tools (fase 47-04).
//
// Apesar de RLS no backend ja blindar overrides (UPDATE/DELETE/INSERT em
// ai_tool_org_overrides_crmecoup exigem role owner/admin), o frontend precisa
// de feedback visual: viewer/agent ve botoes desabilitados em vez de receber
// erro generico apos clique.
//
// Single source of truth para "pode gerenciar overrides nesta org?". Usado em:
// - SystemToolsList (guard do botao Configurar)
// - ToolOverrideDialog (modo read-only se nao admin)

import { useOrganizationContext } from '@/contexts/OrganizationContext';

export type ManageableRole = 'owner' | 'admin';

/**
 * Retorna true se o usuario corrente tem permissao para criar/editar/remover
 * overrides de system tools na organizacao corrente.
 *
 * Roles permitidas: `owner`, `admin`.
 * Roles bloqueadas: `agent`, `viewer`.
 *
 * Super_admins recebem `currentMembership.role = 'owner'` virtual mesmo sem
 * membership real (ver OrganizationContext.tsx:124), entao tambem passam.
 */
export function useCanManageOverrides(): boolean {
  const { currentMembership } = useOrganizationContext();
  const role = currentMembership?.role;
  return role === 'owner' || role === 'admin';
}
