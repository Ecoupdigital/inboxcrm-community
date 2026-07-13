import { useState } from 'react';
import { Button } from '@/components/ui/button';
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
import { useMembers } from '@/hooks/useMembers';
import type { Member } from '@/hooks/useMembers';
import type { LegacyRole } from '@/types/permissions';

interface EditUserDialogProps {
  user: Member;
  onClose: () => void;
}

export function EditUserDialog({ user, onClose }: EditUserDialogProps) {
  const { updateMemberRole, loading } = useMembers();
  const [selectedRole, setSelectedRole] = useState<LegacyRole>(user.role);

  const handleSave = async () => {
    try {
      await updateMemberRole(user.id, selectedRole);
      onClose();
    } catch (error) {
      // Error já tratado no hook
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Editar Usuário: {user.nome}</DialogTitle>
        <DialogDescription>
          Altere a função e permissões deste usuário.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <div className="p-4 bg-muted rounded-lg">
          <h4 className="font-medium mb-2">Informações do Usuário</h4>
          <div className="space-y-1 text-sm">
            <p><strong>Nome:</strong> {user.nome}</p>
            <p><strong>Email:</strong> {user.email}</p>
            <p><strong>Função Atual:</strong> {
              user.role === 'owner' ? 'Proprietário' :
              user.role === 'admin' ? 'Administrador' :
              user.role === 'agent' ? 'Agente' :
              user.role === 'viewer' ? 'Visualizador' : 'Desconhecido'
            }</p>
            <p><strong>Membro desde:</strong> {new Date(user.created_at).toLocaleDateString('pt-BR')}</p>
          </div>
        </div>

        <div className="space-y-2">
          <Label>Nova Função</Label>
          <Select
            value={selectedRole}
            onValueChange={(value) => setSelectedRole(value as LegacyRole)}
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
            {selectedRole === 'admin' && (
              <ul className="list-disc list-inside space-y-1">
                <li>Acesso completo ao sistema</li>
                <li>Gerenciar usuários e configurações</li>
                <li>Todas as funcionalidades disponíveis</li>
              </ul>
            )}
            {selectedRole === 'agent' && (
              <ul className="list-disc list-inside space-y-1">
                <li>Visualizar e gerenciar conversas</li>
                <li>Criar e editar contatos e deals</li>
                <li>Acessar dashboard e relatórios</li>
              </ul>
            )}
            {selectedRole === 'viewer' && (
              <ul className="list-disc list-inside space-y-1">
                <li>Apenas visualização de dados</li>
                <li>Não pode editar ou excluir</li>
                <li>Acesso limitado ao sistema</li>
              </ul>
            )}
          </div>
        </div>

        {selectedRole !== user.role && (
          <div className="bg-yellow-50 border border-yellow-200 p-4 rounded-lg">
            <p className="text-sm text-yellow-800">
              <strong>Atenção:</strong> As alterações de permissão entrarão em vigor imediatamente. 
              O usuário pode precisar fazer logout e login novamente para ver todas as mudanças.
            </p>
          </div>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancelar
        </Button>
        <Button 
          onClick={handleSave} 
          disabled={loading || selectedRole === user.role}
        >
          {loading ? 'Salvando...' : 'Salvar Alterações'}
        </Button>
      </DialogFooter>
    </>
  );
}
