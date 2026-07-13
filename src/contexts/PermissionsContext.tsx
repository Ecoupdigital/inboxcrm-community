/* eslint-disable react-refresh/only-export-components -- arquivo exporta componente + helpers; afeta so HMR */
import { createContext, useContext, ReactNode } from 'react';
import { usePermissions } from '@/hooks/usePermissions';
import type { PermissionCheck } from '@/types/permissions';

interface PermissionsContextType extends PermissionCheck {
  loading: boolean;
  error: string | null;
}

const PermissionsContext = createContext<PermissionsContextType | undefined>(undefined);

export function PermissionsProvider({ children }: { children: ReactNode }) {
  const {
    hasPermission,
    hasAnyPermission,
    hasAllPermissions,
    canAccess,
    isOwner,
    isAdmin,
    isSuperAdmin,
    loading,
    error
  } = usePermissions();

  const value: PermissionsContextType = {
    hasPermission,
    hasAnyPermission,
    hasAllPermissions,
    canAccess,
    isOwner,
    isAdmin,
    isSuperAdmin,
    loading,
    error
  };

  return (
    <PermissionsContext.Provider value={value}>
      {children}
    </PermissionsContext.Provider>
  );
}

export function usePermissionsContext() {
  const context = useContext(PermissionsContext);
  if (context === undefined) {
    throw new Error('usePermissionsContext must be used within a PermissionsProvider');
  }
  return context;
}
