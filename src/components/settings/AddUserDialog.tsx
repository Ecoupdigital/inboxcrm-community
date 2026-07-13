import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { CreateUserData, LegacyRole } from '@/types/permissions';

const addUserSchema = z.object({
  email: z.string().email('Email inválido'),
  password: z.string().min(6, 'Senha deve ter pelo menos 6 caracteres'),
  role: z.enum(['admin', 'agent', 'viewer']).default('agent')
});

type AddUserFormData = z.infer<typeof addUserSchema>;

interface AddUserDialogProps {
  onClose: () => void;
  addMember: (userData: CreateUserData) => Promise<void>;
  onSuccess?: () => void;
}

export function AddUserDialog({ onClose, addMember, onSuccess }: AddUserDialogProps) {
  const [loading, setLoading] = useState(false);

  const form = useForm<AddUserFormData>({
    resolver: zodResolver(addUserSchema),
    defaultValues: {
      email: '',
      password: '',
      role: 'agent'
    }
  });

  const onSubmit = async (data: AddUserFormData) => {
    try {
      setLoading(true);
      const userData: CreateUserData = {
        email: data.email,
        password: data.password,
        role: data.role as LegacyRole,
        send_invitation: false
      };

      await addMember(userData);
      onSuccess?.();
      onClose();
    } catch (error) {
      // Error já tratado no hook
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Adicionar Usuário</DialogTitle>
        <DialogDescription>
          Adicione um novo usuário à sua organização e defina suas permissões.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="usuario@empresa.com"
            {...form.register('email')}
          />
          {form.formState.errors.email && (
            <p className="text-sm text-destructive">
              {form.formState.errors.email.message}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">Senha Temporária</Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            placeholder="Senha temporária para o usuário"
            {...form.register('password')}
          />
          {form.formState.errors.password && (
            <p className="text-sm text-destructive">
              {form.formState.errors.password.message}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            O usuário poderá alterar a senha após o primeiro login.
          </p>
        </div>

        <div className="space-y-2">
          <Label>Função</Label>
          <Select
            value={form.watch('role')}
            onValueChange={(value) => form.setValue('role', value as 'admin' | 'agent' | 'viewer')}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="admin">
                <div className="flex items-center space-x-2">
                  <span>Administrador</span>
                  <span className="text-xs text-muted-foreground">
                    (Acesso completo)
                  </span>
                </div>
              </SelectItem>
              <SelectItem value="agent">
                <div className="flex items-center space-x-2">
                  <span>Agente</span>
                  <span className="text-xs text-muted-foreground">
                    (Conversas, deals, contatos)
                  </span>
                </div>
              </SelectItem>
              <SelectItem value="viewer">
                <div className="flex items-center space-x-2">
                  <span>Visualizador</span>
                  <span className="text-xs text-muted-foreground">
                    (Apenas leitura)
                  </span>
                </div>
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="bg-muted p-4 rounded-lg">
          <h4 className="font-medium mb-2">Permissões da Função Selecionada:</h4>
          <div className="text-sm text-muted-foreground">
            {form.watch('role') === 'admin' && (
              <ul className="list-disc list-inside space-y-1">
                <li>Acesso completo ao sistema</li>
                <li>Gerenciar usuários e configurações</li>
                <li>Todas as funcionalidades disponíveis</li>
              </ul>
            )}
            {form.watch('role') === 'agent' && (
              <ul className="list-disc list-inside space-y-1">
                <li>Visualizar e gerenciar conversas</li>
                <li>Criar e editar contatos e deals</li>
                <li>Acessar dashboard e relatórios</li>
              </ul>
            )}
            {form.watch('role') === 'viewer' && (
              <ul className="list-disc list-inside space-y-1">
                <li>Apenas visualização de dados</li>
                <li>Não pode editar ou excluir</li>
                <li>Acesso limitado ao sistema</li>
              </ul>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={loading}>
            {loading ? 'Adicionando...' : 'Adicionar Usuário'}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
