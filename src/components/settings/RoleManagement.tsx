import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { 
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { 
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { 
  Shield, 
  Plus, 
  MoreHorizontal, 
  Edit3, 
  Trash2,
  Lock,
  Settings
} from 'lucide-react';
import { usePermissions } from '@/hooks/usePermissions';
import { CreateRoleDialog } from './CreateRoleDialog';
import { EditRoleDialog } from './EditRoleDialog';
import { PermissionsList } from './PermissionsList';
import type { UserRole } from '@/types/permissions';
import { PERMISSION_CATEGORIES } from '@/types/permissions';

export function RoleManagement() {
  const { 
    userRoles, 
    loading, 
    deleteUserRole, 
    isAdmin, 
    isOwner 
  } = usePermissions();
  
  const [createRoleDialogOpen, setCreateRoleDialogOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<UserRole | null>(null);
  const [viewingPermissions, setViewingPermissions] = useState<UserRole | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<UserRole | null>(null);

  const handleDeleteRole = async (role: UserRole) => {
    if (confirmDelete && confirmDelete.id === role.id) {
      try {
        await deleteUserRole(role.id);
        setConfirmDelete(null);
      } catch (error) {
        // Error já tratado no hook
      }
    } else {
      setConfirmDelete(role);
    }
  };

  const canManageRoles = isAdmin || isOwner;

  if (loading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map((i) => (
          <Card key={i}>
            <CardContent className="p-6">
              <div className="space-y-2">
                <div className="h-6 bg-muted rounded w-1/3 animate-pulse" />
                <div className="h-4 bg-muted rounded w-2/3 animate-pulse" />
                <div className="h-3 bg-muted rounded w-1/4 animate-pulse" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold">Funções do Sistema</h2>
          <p className="text-muted-foreground">
            Configure funções e permissões para diferentes tipos de usuário.
          </p>
        </div>
        
        {canManageRoles && (
          <Dialog open={createRoleDialogOpen} onOpenChange={setCreateRoleDialogOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="h-4 w-4 mr-2" />
                Nova Função
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
              <CreateRoleDialog onClose={() => setCreateRoleDialogOpen(false)} />
            </DialogContent>
          </Dialog>
        )}
      </div>

      <div className="grid gap-4">
        {userRoles.map((role) => (
          <Card key={role.id}>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <Shield className="h-5 w-5 text-primary" />
                  <div>
                    <div className="flex items-center space-x-2">
                      <CardTitle className="text-lg">{role.display_name}</CardTitle>
                      {role.is_system && (
                        <Badge variant="outline" className="text-xs">
                          <Lock className="h-3 w-3 mr-1" />
                          Sistema
                        </Badge>
                      )}
                    </div>
                    <CardDescription className="mt-1">
                      {role.description || 'Função personalizada'}
                    </CardDescription>
                  </div>
                </div>

                <div className="flex items-center space-x-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setViewingPermissions(role)}
                  >
                    <Settings className="h-4 w-4 mr-2" />
                    Ver Permissões
                  </Button>

                  {canManageRoles && !role.is_system && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuLabel>Ações</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem 
                          onClick={() => setEditingRole(role)}
                        >
                          <Edit3 className="h-4 w-4 mr-2" />
                          Editar Função
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem 
                          onClick={() => handleDeleteRole(role)}
                          className="text-destructive"
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          {confirmDelete?.id === role.id ? 'Confirmar Exclusão' : 'Excluir Função'}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </div>
            </CardHeader>
            
            <CardContent className="pt-0">
              <div className="space-y-3">
                {/* Resumo das permissões por categoria */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {Object.entries(PERMISSION_CATEGORIES).map(([category, info]) => {
                    const categoryPermissions = role.permissions?.filter(p => p.category === category) || [];
                    const hasPermissions = categoryPermissions.length > 0;
                    
                    return (
                      <div
                        key={category}
                        className={`p-3 rounded-lg border ${
                          hasPermissions 
                            ? 'bg-primary/5 border-primary/20' 
                            : 'bg-muted/50 border-muted'
                        }`}
                      >
                        <div className="text-sm font-medium">{info.label}</div>
                        <div className="text-xs text-muted-foreground">
                          {hasPermissions 
                            ? `${categoryPermissions.length} permissões`
                            : 'Sem acesso'
                          }
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="text-sm text-muted-foreground">
                  <span className="font-medium">Total:</span> {role.permissions?.length || 0} permissões
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {userRoles.length === 0 && (
        <Card>
          <CardContent className="p-12 text-center">
            <Shield className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
            <h3 className="text-lg font-semibold mb-2">Nenhuma função encontrada</h3>
            <p className="text-muted-foreground mb-4">
              Crie funções personalizadas para organizar as permissões dos usuários.
            </p>
            {canManageRoles && (
              <Button onClick={() => setCreateRoleDialogOpen(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Criar Primeira Função
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Dialog de edição de função */}
      {editingRole && (
        <Dialog open={!!editingRole} onOpenChange={() => setEditingRole(null)}>
          <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
            <EditRoleDialog 
              role={editingRole} 
              onClose={() => setEditingRole(null)} 
            />
          </DialogContent>
        </Dialog>
      )}

      {/* Dialog de visualização de permissões */}
      {viewingPermissions && (
        <Dialog open={!!viewingPermissions} onOpenChange={() => setViewingPermissions(null)}>
          <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Permissões: {viewingPermissions.display_name}</DialogTitle>
              <DialogDescription>
                Lista completa de permissões desta função
              </DialogDescription>
            </DialogHeader>
            <PermissionsList 
              permissions={viewingPermissions.permissions || []} 
              readOnly={true}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
