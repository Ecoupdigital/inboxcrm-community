import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { 
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { usePermissions } from '@/hooks/usePermissions';
import { PermissionsList } from './PermissionsList';
import type { UserRole, UpdateUserRoleData } from '@/types/permissions';

const editRoleSchema = z.object({
  display_name: z.string()
    .min(3, 'Nome de exibição deve ter pelo menos 3 caracteres')
    .max(100, 'Nome de exibição deve ter no máximo 100 caracteres'),
  description: z.string()
    .max(500, 'Descrição deve ter no máximo 500 caracteres')
    .optional()
});

type EditRoleFormData = z.infer<typeof editRoleSchema>;

interface EditRoleDialogProps {
  role: UserRole;
  onClose: () => void;
}

export function EditRoleDialog({ role, onClose }: EditRoleDialogProps) {
  const { permissions, updateUserRole, loading } = usePermissions();
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);

  const form = useForm<EditRoleFormData>({
    resolver: zodResolver(editRoleSchema),
    defaultValues: {
      display_name: role.display_name,
      description: role.description || ''
    }
  });

  // Inicializar permissões selecionadas
  useEffect(() => {
    const currentPermissionIds = role.permissions?.map(p => p.id) || [];
    setSelectedPermissions(currentPermissionIds);
  }, [role.permissions]);

  const handlePermissionChange = (permissionId: string, checked: boolean) => {
    setSelectedPermissions(prev => 
      checked 
        ? [...prev, permissionId]
        : prev.filter(id => id !== permissionId)
    );
  };

  const onSubmit = async (data: EditRoleFormData) => {
    try {
      const roleData: UpdateUserRoleData = {
        display_name: data.display_name,
        description: data.description,
        permission_ids: selectedPermissions
      };

      await updateUserRole(role.id, roleData);
      onClose();
    } catch (error) {
      // Error já tratado no hook
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Editar Função: {role.display_name}</DialogTitle>
        <DialogDescription>
          Altere as informações e permissões desta função personalizada.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="display_name">Nome de Exibição *</Label>
            <Input
              id="display_name"
              placeholder="Ex: Gerente de Vendas"
              {...form.register('display_name')}
            />
            {form.formState.errors.display_name && (
              <p className="text-sm text-destructive">
                {form.formState.errors.display_name.message}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label>Nome Interno</Label>
            <Input
              value={role.name}
              disabled
              className="bg-muted"
            />
            <p className="text-xs text-muted-foreground">
              O nome interno não pode ser alterado após a criação.
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="description">Descrição</Label>
          <Textarea
            id="description"
            placeholder="Descreva as responsabilidades desta função..."
            rows={3}
            {...form.register('description')}
          />
          {form.formState.errors.description && (
            <p className="text-sm text-destructive">
              {form.formState.errors.description.message}
            </p>
          )}
        </div>

        <div className="space-y-3">
          <div>
            <Label>Permissões *</Label>
            <p className="text-sm text-muted-foreground">
              Ajuste as permissões desta função. As alterações afetarão todos os usuários 
              que possuem esta função.
            </p>
          </div>

          <div className="max-h-96 overflow-y-auto border rounded-lg p-4">
            <PermissionsList
              permissions={permissions}
              selectedPermissions={selectedPermissions}
              onPermissionChange={handlePermissionChange}
            />
          </div>

          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">
              <strong>{selectedPermissions.length}</strong> de {permissions.length} permissões selecionadas
            </span>
            
            <div className="text-muted-foreground">
              <span className="text-green-600">+{selectedPermissions.filter(id => 
                !role.permissions?.some(p => p.id === id)
              ).length}</span>
              {' '}
              <span className="text-red-600">-{role.permissions?.filter(p => 
                !selectedPermissions.includes(p.id)
              ).length || 0}</span>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button 
            type="submit" 
            disabled={loading || selectedPermissions.length === 0}
          >
            {loading ? 'Salvando...' : 'Salvar Alterações'}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
