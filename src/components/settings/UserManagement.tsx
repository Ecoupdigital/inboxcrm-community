import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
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
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { 
  Users, 
  Plus, 
  MoreHorizontal, 
  UserCog, 
  Trash2,
  Shield,
  Crown,
  User,
  Eye
} from 'lucide-react';
import { useMembers } from '@/hooks/useMembers';
import { usePermissions } from '@/hooks/usePermissions';
import { AddUserDialog } from './AddUserDialog';
import { EditUserDialog } from './EditUserDialog';
import type { Member } from '@/hooks/useMembers';
import type { LegacyRole } from '@/types/permissions';

// Mapear ícones para roles
const getRoleIcon = (role: LegacyRole, isCustom: boolean = false) => {
  if (isCustom) return <UserCog className="h-4 w-4" />;
  
  switch (role) {
    case 'owner':
      return <Crown className="h-4 w-4" />;
    case 'admin':
      return <Shield className="h-4 w-4" />;
    case 'agent':
      return <User className="h-4 w-4" />;
    case 'viewer':
      return <Eye className="h-4 w-4" />;
    default:
      return <User className="h-4 w-4" />;
  }
};

// Mapear cores para roles
const getRoleBadgeVariant = (role: LegacyRole, isCustom: boolean = false) => {
  if (isCustom) return 'outline' as const;
  
  switch (role) {
    case 'owner':
      return 'default' as const;
    case 'admin':
      return 'destructive' as const;
    case 'agent':
      return 'secondary' as const;
    case 'viewer':
      return 'outline' as const;
    default:
      return 'secondary' as const;
  }
};

// Obter nome da role para exibição
const getRoleDisplayName = (member: Member) => {
  if (member.custom_role) {
    return member.custom_role.display_name;
  }
  
  switch (member.role) {
    case 'owner':
      return 'Proprietário';
    case 'admin':
      return 'Administrador';
    case 'agent':
      return 'Agente';
    case 'viewer':
      return 'Visualizador';
    default:
      return 'Usuário';
  }
};

export function UserManagement() {
  const { members, loading, removeMember, fetchMembers, addMember } = useMembers();
  const { isAdmin, isOwner } = usePermissions();
  const [addUserDialogOpen, setAddUserDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<Member | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Member | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);

  const handleConfirmRemove = async () => {
    if (!confirmDelete) return;
    try {
      setIsRemoving(true);
      await removeMember(confirmDelete.id);
      setConfirmDelete(null);
    } catch (error) {
      // Error já tratado no hook
    } finally {
      setIsRemoving(false);
    }
  };

  const canManageUser = (member: Member) => {
    // Owner pode gerenciar todos
    if (isOwner) return true;
    
    // Admin pode gerenciar agents e viewers
    if (isAdmin && !['owner', 'admin'].includes(member.role)) return true;
    
    return false;
  };

  if (loading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map((i) => (
          <Card key={i}>
            <CardContent className="p-6">
              <div className="flex items-center space-x-4">
                <div className="w-10 h-10 bg-muted rounded-full animate-pulse" />
                <div className="space-y-2 flex-1">
                  <div className="h-4 bg-muted rounded w-1/4 animate-pulse" />
                  <div className="h-3 bg-muted rounded w-1/3 animate-pulse" />
                </div>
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
          <h2 className="text-2xl font-semibold">Usuários do Sistema</h2>
          <p className="text-muted-foreground">
            Gerencie usuários e suas permissões na organização.
          </p>
        </div>
        
        {(isAdmin || isOwner) && (
          <Dialog open={addUserDialogOpen} onOpenChange={setAddUserDialogOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="h-4 w-4 mr-2" />
                Adicionar Usuário
              </Button>
            </DialogTrigger>
            <DialogContent>
              <AddUserDialog onClose={() => setAddUserDialogOpen(false)} addMember={addMember} onSuccess={fetchMembers} />
            </DialogContent>
          </Dialog>
        )}
      </div>

      <div className="grid gap-4">
        {members.map((member) => (
          <Card key={member.id}>
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-4">
                  <Avatar>
                    <AvatarFallback>
                      {member.nome?.charAt(0)?.toUpperCase() || 'U'}
                    </AvatarFallback>
                  </Avatar>
                  
                  <div>
                    <div className="flex items-center space-x-2">
                      <h3 className="font-medium">{member.nome}</h3>
                      <Badge 
                        variant={getRoleBadgeVariant(member.role, !!member.custom_role)}
                        className="flex items-center space-x-1"
                      >
                        {getRoleIcon(member.role, !!member.custom_role)}
                        <span>{getRoleDisplayName(member)}</span>
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {member.email}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Membro desde {new Date(member.created_at).toLocaleDateString('pt-BR')}
                    </p>
                  </div>
                </div>

                {canManageUser(member) && (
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
                        onClick={() => setEditingUser(member)}
                      >
                        <UserCog className="h-4 w-4 mr-2" />
                        Editar Permissões
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => setConfirmDelete(member)}
                        className="text-destructive"
                      >
                        <Trash2 className="h-4 w-4 mr-2" />
                        Remover Usuário
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {members.length === 0 && (
        <Card>
          <CardContent className="p-12 text-center">
            <Users className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
            <h3 className="text-lg font-semibold mb-2">Nenhum usuário encontrado</h3>
            <p className="text-muted-foreground mb-4">
              Adicione usuários à sua organização para começar.
            </p>
            {(isAdmin || isOwner) && (
              <Button onClick={() => setAddUserDialogOpen(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Adicionar Primeiro Usuário
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Dialog de edição de usuário */}
      {editingUser && (
        <Dialog open={!!editingUser} onOpenChange={() => setEditingUser(null)}>
          <DialogContent>
            <EditUserDialog
              user={editingUser}
              onClose={() => setEditingUser(null)}
            />
          </DialogContent>
        </Dialog>
      )}

      {/* Dialog de confirmação de remoção */}
      <AlertDialog open={!!confirmDelete} onOpenChange={(open) => { if (!open) setConfirmDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover usuário</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja remover o usuário &quot;{confirmDelete?.nome || confirmDelete?.email}&quot; da organização? Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isRemoving}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmRemove}
              disabled={isRemoving}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isRemoving ? 'Removendo...' : 'Remover'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
