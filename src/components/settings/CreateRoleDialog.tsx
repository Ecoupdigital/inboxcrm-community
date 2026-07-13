import { useState } from 'react';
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
import type { CreateUserRoleData } from '@/types/permissions';

const createRoleSchema = z.object({
  name: z.string()
    .min(3, 'Nome deve ter pelo menos 3 caracteres')
    .max(50, 'Nome deve ter no máximo 50 caracteres')
    .regex(/^[a-z0-9_]+$/, 'Nome deve conter apenas letras minúsculas, números e underscore'),
  display_name: z.string()
    .min(3, 'Nome de exibição deve ter pelo menos 3 caracteres')
    .max(100, 'Nome de exibição deve ter no máximo 100 caracteres'),
  description: z.string()
    .max(500, 'Descrição deve ter no máximo 500 caracteres')
    .optional()
});

type CreateRoleFormData = z.infer<typeof createRoleSchema>;

interface CreateRoleDialogProps {
  onClose: () => void;
}

export function CreateRoleDialog({ onClose }: CreateRoleDialogProps) {
  const { permissions, createUserRole, loading } = usePermissions();
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);

  const form = useForm<CreateRoleFormData>({
    resolver: zodResolver(createRoleSchema),
    defaultValues: {
      name: '',
      display_name: '',
      description: ''
    }
  });

  const handlePermissionChange = (permissionId: string, checked: boolean) => {
    setSelectedPermissions(prev => 
      checked 
        ? [...prev, permissionId]
        : prev.filter(id => id !== permissionId)
    );
  };

  const onSubmit = async (data: CreateRoleFormData) => {
    try {
      const roleData: CreateUserRoleData = {
        name: data.name,
        display_name: data.display_name,
        description: data.description,
        permission_ids: selectedPermissions
      };

      await createUserRole(roleData);
      onClose();
    } catch (error) {
      // Error já tratado no hook
    }
  };

  // Gerar nome automaticamente baseado no display_name
  const handleDisplayNameChange = (value: string) => {
    form.setValue('display_name', value);
    
    // Gerar nome automático se não foi editado manualmente
    const autoName = value
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, '')
      .replace(/\s+/g, '_')
      .substring(0, 50);
    
    if (!form.getFieldState('name').isDirty) {
      form.setValue('name', autoName);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Criar Nova Função</DialogTitle>
        <DialogDescription>
          Crie uma função personalizada com permissões específicas para seus usuários.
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
              onChange={(e) => handleDisplayNameChange(e.target.value)}
            />
            {form.formState.errors.display_name && (
              <p className="text-sm text-destructive">
                {form.formState.errors.display_name.message}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="name">Nome Interno *</Label>
            <Input
              id="name"
              placeholder="gerente_vendas"
              {...form.register('name')}
            />
            {form.formState.errors.name && (
              <p className="text-sm text-destructive">
                {form.formState.errors.name.message}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Usado internamente. Apenas letras minúsculas, números e underscore.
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
              Selecione as permissões que esta função deve ter. 
              Você pode alterar essas permissões mais tarde.
            </p>
          </div>

          <div className="max-h-96 overflow-y-auto border rounded-lg p-4">
            <PermissionsList
              permissions={permissions}
              selectedPermissions={selectedPermissions}
              onPermissionChange={handlePermissionChange}
            />
          </div>

          <div className="text-sm text-muted-foreground">
            <strong>{selectedPermissions.length}</strong> de {permissions.length} permissões selecionadas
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
            {loading ? 'Criando...' : 'Criar Função'}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
