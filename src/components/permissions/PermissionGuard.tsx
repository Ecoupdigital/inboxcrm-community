/* eslint-disable react-refresh/only-export-components -- arquivo exporta componente + helpers; afeta so HMR */
import { ReactNode } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Lock } from 'lucide-react';
import { usePermissions } from '@/hooks/usePermissions';
import type { PermissionName, PermissionCategory } from '@/types/permissions';

interface PermissionGuardProps {
  children: ReactNode;
  permission?: PermissionName;
  permissions?: PermissionName[];
  category?: PermissionCategory;
  requireAll?: boolean;
  fallback?: ReactNode;
  showFallback?: boolean;
}

export function PermissionGuard({
  children,
  permission,
  permissions = [],
  category,
  requireAll = false,
  fallback,
  showFallback = true
}: PermissionGuardProps) {
  const { hasPermission, hasAnyPermission, hasAllPermissions, canAccess, isOwner } = usePermissions();

  // Owner sempre tem acesso
  if (isOwner) {
    return <>{children}</>;
  }

  let hasAccess = false;

  if (permission) {
    hasAccess = hasPermission(permission);
  } else if (permissions.length > 0) {
    hasAccess = requireAll 
      ? hasAllPermissions(permissions)
      : hasAnyPermission(permissions);
  } else if (category) {
    hasAccess = canAccess(category);
  } else {
    // Se nenhuma condição foi especificada, permitir acesso
    hasAccess = true;
  }

  if (hasAccess) {
    return <>{children}</>;
  }

  if (fallback) {
    return <>{fallback}</>;
  }

  if (!showFallback) {
    return null;
  }

  // Fallback padrão
  return (
    <Alert>
      <Lock className="h-4 w-4" />
      <AlertDescription>
        Você não tem permissão para acessar esta funcionalidade.
      </AlertDescription>
    </Alert>
  );
}

// Componente específico para botões
interface PermissionButtonProps extends PermissionGuardProps {
  children: ReactNode;
  disabled?: boolean;
}

export function PermissionButton({
  children,
  disabled = false,
  ...guardProps
}: PermissionButtonProps) {
  const { hasPermission, hasAnyPermission, hasAllPermissions, canAccess, isOwner } = usePermissions();

  // Owner sempre tem acesso
  if (isOwner) {
    return <>{children}</>;
  }

  let hasAccess = false;

  if (guardProps.permission) {
    hasAccess = hasPermission(guardProps.permission);
  } else if (guardProps.permissions && guardProps.permissions.length > 0) {
    hasAccess = guardProps.requireAll 
      ? hasAllPermissions(guardProps.permissions)
      : hasAnyPermission(guardProps.permissions);
  } else if (guardProps.category) {
    hasAccess = canAccess(guardProps.category);
  } else {
    hasAccess = true;
  }

  if (!hasAccess) {
    return null;
  }

  return <>{children}</>;
}

// Hook para usar permissões em componentes
export function usePermissionCheck() {
  const { hasPermission, hasAnyPermission, hasAllPermissions, canAccess, isOwner, isAdmin } = usePermissions();

  const checkPermission = (
    permission?: PermissionName,
    permissions?: PermissionName[],
    category?: PermissionCategory,
    requireAll: boolean = false
  ): boolean => {
    // Owner sempre tem acesso
    if (isOwner) return true;

    if (permission) {
      return hasPermission(permission);
    } else if (permissions && permissions.length > 0) {
      return requireAll 
        ? hasAllPermissions(permissions)
        : hasAnyPermission(permissions);
    } else if (category) {
      return canAccess(category);
    }

    return true;
  };

  return {
    checkPermission,
    hasPermission,
    hasAnyPermission,
    hasAllPermissions,
    canAccess,
    isOwner,
    isAdmin
  };
}
