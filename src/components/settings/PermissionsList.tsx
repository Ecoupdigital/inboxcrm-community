import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { 
  Shield, 
  Eye, 
  Edit, 
  Trash2, 
  Plus,
  BarChart3,
  MessageSquare,
  Users,
  DollarSign,
  Workflow,
  Zap,
  Settings
} from 'lucide-react';
import type { Permission, PermissionCategory } from '@/types/permissions';
import { PERMISSION_CATEGORIES } from '@/types/permissions';

interface PermissionsListProps {
  permissions: Permission[];
  selectedPermissions?: string[];
  onPermissionChange?: (permissionId: string, checked: boolean) => void;
  readOnly?: boolean;
}

// Mapear ícones para categorias
const getCategoryIcon = (category: PermissionCategory) => {
  switch (category) {
    case 'dashboard':
      return <BarChart3 className="h-4 w-4" />;
    case 'conversations':
      return <MessageSquare className="h-4 w-4" />;
    case 'contacts':
      return <Users className="h-4 w-4" />;
    case 'deals':
      return <DollarSign className="h-4 w-4" />;
    case 'pipelines':
      return <Workflow className="h-4 w-4" />;
    case 'channels':
      return <Zap className="h-4 w-4" />;
    case 'settings':
      return <Settings className="h-4 w-4" />;
    default:
      return <Shield className="h-4 w-4" />;
  }
};

// Mapear ícones para ações
const getActionIcon = (permissionName: string) => {
  if (permissionName.includes('view')) {
    return <Eye className="h-3 w-3" />;
  } else if (permissionName.includes('create')) {
    return <Plus className="h-3 w-3" />;
  } else if (permissionName.includes('edit') || permissionName.includes('assign') || permissionName.includes('move')) {
    return <Edit className="h-3 w-3" />;
  } else if (permissionName.includes('delete')) {
    return <Trash2 className="h-3 w-3" />;
  } else {
    return <Shield className="h-3 w-3" />;
  }
};

// Mapear cores para ações
const getActionColor = (permissionName: string) => {
  if (permissionName.includes('view')) {
    return 'bg-blue-100 text-blue-800';
  } else if (permissionName.includes('create')) {
    return 'bg-green-100 text-green-800';
  } else if (permissionName.includes('edit') || permissionName.includes('assign') || permissionName.includes('move')) {
    return 'bg-yellow-100 text-yellow-800';
  } else if (permissionName.includes('delete')) {
    return 'bg-red-100 text-red-800';
  } else {
    return 'bg-gray-100 text-gray-800';
  }
};

export function PermissionsList({ 
  permissions, 
  selectedPermissions = [], 
  onPermissionChange,
  readOnly = false 
}: PermissionsListProps) {
  // Agrupar permissões por categoria
  const permissionsByCategory = permissions.reduce((acc, permission) => {
    if (!acc[permission.category]) {
      acc[permission.category] = [];
    }
    acc[permission.category].push(permission);
    return acc;
  }, {} as Record<PermissionCategory, Permission[]>);

  const handlePermissionToggle = (permissionId: string, checked: boolean) => {
    if (!readOnly && onPermissionChange) {
      onPermissionChange(permissionId, checked);
    }
  };

  if (permissions.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <Shield className="h-12 w-12 mx-auto mb-4" />
        <p>Nenhuma permissão encontrada</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {Object.entries(permissionsByCategory).map(([category, categoryPermissions]) => {
        const categoryInfo = PERMISSION_CATEGORIES[category as PermissionCategory];
        
        return (
          <Card key={category}>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center space-x-2 text-lg">
                {getCategoryIcon(category as PermissionCategory)}
                <span>{categoryInfo.label}</span>
              </CardTitle>
              <CardDescription>
                {categoryInfo.description}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-3">
                {categoryPermissions.map((permission) => {
                  const isSelected = selectedPermissions.includes(permission.id);
                  
                  return (
                    <div 
                      key={permission.id}
                      className={`flex items-center space-x-3 p-3 rounded-lg border ${
                        isSelected ? 'bg-primary/5 border-primary/20' : 'bg-background'
                      }`}
                    >
                      {!readOnly && (
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={(checked) => 
                            handlePermissionToggle(permission.id, checked as boolean)
                          }
                        />
                      )}
                      
                      <div className="flex-1 space-y-1">
                        <div className="flex items-center space-x-2">
                          <Badge 
                            variant="secondary" 
                            className={`text-xs ${getActionColor(permission.name)}`}
                          >
                            {getActionIcon(permission.name)}
                            <span className="ml-1">
                              {permission.name.split('.')[1]?.toUpperCase() || 'AÇÃO'}
                            </span>
                          </Badge>
                          <span className="font-medium">{permission.display_name}</span>
                        </div>
                        {permission.description && (
                          <p className="text-sm text-muted-foreground">
                            {permission.description}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
