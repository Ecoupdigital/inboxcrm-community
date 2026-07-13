// Exemplo de como usar o sistema de permissões nos componentes

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PermissionGuard, PermissionButton } from '@/components/permissions/PermissionGuard';
import { usePermissions } from '@/hooks/usePermissions';

export function PermissionsExample() {
  const { hasPermission, canAccess } = usePermissions();

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-semibold">Exemplos de Uso de Permissões</h2>

      {/* Exemplo 1: Proteger seção inteira */}
      <PermissionGuard permission="settings.users">
        <Card>
          <CardHeader>
            <CardTitle>Gerenciamento de Usuários</CardTitle>
          </CardHeader>
          <CardContent>
            <p>Esta seção só é visível para usuários com permissão 'settings.users'</p>
          </CardContent>
        </Card>
      </PermissionGuard>

      {/* Exemplo 2: Proteger botões */}
      <div className="flex space-x-2">
        <PermissionButton permission="deals.create">
          <Button>Criar Deal</Button>
        </PermissionButton>

        <PermissionButton permission="conversations.delete">
          <Button variant="destructive">Excluir Conversa</Button>
        </PermissionButton>

        <PermissionButton permissions={["contacts.create", "contacts.edit"]} requireAll={false}>
          <Button variant="outline">Gerenciar Contatos</Button>
        </PermissionButton>
      </div>

      {/* Exemplo 3: Verificação condicional */}
      <Card>
        <CardHeader>
          <CardTitle>Dashboard</CardTitle>
        </CardHeader>
        <CardContent>
          {canAccess('dashboard') ? (
            <p>Você pode ver as métricas do dashboard.</p>
          ) : (
            <p>Você não tem acesso às métricas do dashboard.</p>
          )}
        </CardContent>
      </Card>

      {/* Exemplo 4: Múltiplas permissões */}
      <PermissionGuard 
        permissions={["pipelines.create", "pipelines.edit"]} 
        requireAll={true}
        fallback={
          <Card>
            <CardContent className="p-6 text-center text-muted-foreground">
              <p>Você precisa de permissões de criação E edição de pipelines para acessar esta área.</p>
            </CardContent>
          </Card>
        }
      >
        <Card>
          <CardHeader>
            <CardTitle>Configuração Avançada de Pipelines</CardTitle>
          </CardHeader>
          <CardContent>
            <p>Área para usuários com permissões completas de pipelines.</p>
          </CardContent>
        </Card>
      </PermissionGuard>

      {/* Exemplo 5: Verificação por categoria */}
      <PermissionGuard category="settings">
        <Card>
          <CardHeader>
            <CardTitle>Configurações</CardTitle>
          </CardHeader>
          <CardContent>
            <p>Qualquer permissão na categoria 'settings' permite acesso aqui.</p>
          </CardContent>
        </Card>
      </PermissionGuard>

      {/* Exemplo 6: Uso programático */}
      <Card>
        <CardHeader>
          <CardTitle>Status das Permissões</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <p>Pode criar deals: {hasPermission('deals.create') ? '✅' : '❌'}</p>
          <p>Pode excluir conversas: {hasPermission('conversations.delete') ? '✅' : '❌'}</p>
          <p>Pode acessar configurações: {canAccess('settings') ? '✅' : '❌'}</p>
        </CardContent>
      </Card>
    </div>
  );
}

/*
COMO USAR EM OUTROS COMPONENTES:

1. Importar os hooks/componentes necessários:
```tsx
import { PermissionGuard, PermissionButton } from '@/components/permissions/PermissionGuard';
import { usePermissions } from '@/hooks/usePermissions';
```

2. Proteger componentes inteiros:
```tsx
<PermissionGuard permission="deals.create">
  <CreateDealForm />
</PermissionGuard>
```

3. Proteger botões:
```tsx
<PermissionButton permission="conversations.delete">
  <Button variant="destructive">Excluir</Button>
</PermissionButton>
```

4. Verificações condicionais:
```tsx
const { hasPermission } = usePermissions();

return (
  <div>
    {hasPermission('dashboard.view') && <DashboardMetrics />}
  </div>
);
```

5. Múltiplas permissões:
```tsx
<PermissionGuard 
  permissions={["contacts.create", "contacts.edit"]} 
  requireAll={false} // OU (qualquer uma) vs AND (todas)
>
  <ContactManager />
</PermissionGuard>
```
*/
