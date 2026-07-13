/* eslint-disable react-refresh/only-export-components */
import { ReactNode } from 'react';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

/**
 * Lê uma feature flag da organização ATUAL direto do OrganizationContext.
 * Sem query extra (o contexto já carrega feature_flags via select('*')).
 * Default OFF: chave ausente/null/org não carregada => false.
 */
export function useFeatureFlag(key: string): boolean {
  const { currentOrganization } = useOrganizationContext();
  const flags = currentOrganization?.feature_flags;
  return flags?.[key] === true;
}

/** Renderiza children apenas se a flag estiver ON. */
export function FeatureGate({
  flag,
  children,
  fallback = null,
}: {
  flag: string;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const enabled = useFeatureFlag(flag);
  return <>{enabled ? children : fallback}</>;
}
