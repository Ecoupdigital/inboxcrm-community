// Tipos para o sistema de permissões de usuários

export interface Permission {
  id: string;
  name: string;
  display_name: string;
  description?: string;
  category: PermissionCategory;
  created_at: string;
}

export interface UserRole {
  id: string;
  name: string;
  display_name: string;
  description?: string;
  is_system: boolean;
  created_at: string;
  updated_at: string;
  permissions?: Permission[];
}

export interface RolePermission {
  role_id: string;
  permission_id: string;
}

export interface UserPermission {
  id: string;
  user_id: string;
  org_id: string;
  permission_id: string;
  granted: boolean;
  granted_by?: string;
  created_at: string;
  permission?: Permission;
}

export interface MembershipExtended {
  id: string;
  org_id: string;
  user_id: string;
  role: LegacyRole;
  custom_role_id?: string;
  created_at: string;
  
  // Dados derivados
  nome?: string;
  email?: string;
  custom_role?: UserRole;
  permissions?: Permission[];
}

export type PermissionCategory = 
  | 'dashboard'
  | 'conversations'
  | 'contacts'
  | 'deals'
  | 'pipelines'
  | 'channels'
  | 'campaigns'
  | 'settings';

export type LegacyRole = 'owner' | 'admin' | 'agent' | 'viewer';

export type PermissionName =
  // Dashboard
  | 'dashboard.view'
  
  // Conversas
  | 'conversations.view'
  | 'conversations.assign'
  | 'conversations.delete'
  | 'conversations.create'
  | 'conversations.edit'
  
  // Contatos
  | 'contacts.view'
  | 'contacts.create'
  | 'contacts.edit'
  | 'contacts.delete'
  
  // Deals
  | 'deals.view'
  | 'deals.create'
  | 'deals.edit'
  | 'deals.move'
  | 'deals.delete'
  
  // Pipelines
  | 'pipelines.view'
  | 'pipelines.create'
  | 'pipelines.edit'
  | 'pipelines.delete'
  | 'pipelines.rules'
  
  // Canais
  | 'channels.view'
  | 'channels.create'
  | 'channels.edit'
  | 'channels.delete'
  
  // Campanhas
  | 'campaigns.view'
  | 'campaigns.create'
  | 'campaigns.edit'
  | 'campaigns.delete'
  | 'campaigns.send'
  | 'campaigns.pause'
  | 'campaigns.resume'
  | 'campaigns.stats'
  
  // Configurações
  | 'settings.view'
  | 'settings.organization'
  | 'settings.users'
  | 'settings.billing';

// Interfaces para formulários
export interface CreateUserRoleData {
  name: string;
  display_name: string;
  description?: string;
  permission_ids: string[];
}

export type UpdateUserRoleData = Partial<CreateUserRoleData>;

export interface CreateUserData {
  email: string;
  password?: string;
  role?: LegacyRole;
  custom_role_id?: string;
  send_invitation?: boolean;
}

export interface UpdateMembershipData {
  role?: LegacyRole;
  custom_role_id?: string;
}

export interface GrantPermissionData {
  user_id: string;
  permission_id: string;
  granted: boolean;
}

// Utilitários para permissões
export interface PermissionCheck {
  hasPermission: (permission: PermissionName) => boolean;
  hasAnyPermission: (permissions: PermissionName[]) => boolean;
  hasAllPermissions: (permissions: PermissionName[]) => boolean;
  canAccess: (category: PermissionCategory) => boolean;
  isOwner: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
}

// Constantes para roles do sistema
export const SYSTEM_ROLES = {
  ADMINISTRATOR: 'administrator',
  AGENT_FULL: 'agent_full',
  AGENT_BASIC: 'agent_basic',
  VIEWER: 'viewer'
} as const;

export const LEGACY_ROLES = {
  OWNER: 'owner',
  ADMIN: 'admin',
  AGENT: 'agent',
  VIEWER: 'viewer'
} as const;

// Mapeamento de roles legadas para novas
export const LEGACY_TO_SYSTEM_ROLE_MAP: Record<LegacyRole, string> = {
  owner: 'owner', // Owner permanece especial
  admin: SYSTEM_ROLES.ADMINISTRATOR,
  agent: SYSTEM_ROLES.AGENT_FULL,
  viewer: SYSTEM_ROLES.VIEWER
};

// Descrições das categorias de permissões
export const PERMISSION_CATEGORIES: Record<PermissionCategory, { label: string; description: string }> = {
  dashboard: {
    label: 'Dashboard',
    description: 'Visualização de métricas e relatórios'
  },
  conversations: {
    label: 'Conversas',
    description: 'Gerenciamento de conversas e mensagens'
  },
  contacts: {
    label: 'Contatos',
    description: 'Gerenciamento da base de contatos'
  },
  deals: {
    label: 'Deals',
    description: 'Gerenciamento de oportunidades de venda'
  },
  pipelines: {
    label: 'Pipelines',
    description: 'Configuração de pipelines e regras'
  },
  channels: {
    label: 'Canais',
    description: 'Configuração de canais de comunicação'
  },
  campaigns: {
    label: 'Campanhas',
    description: 'Criação e gestão de campanhas de marketing'
  },
  settings: {
    label: 'Configurações',
    description: 'Configurações do sistema e organização'
  }
};

// Roles predefinidas com suas permissões
export const PREDEFINED_ROLES: Record<string, { 
  display_name: string; 
  description: string; 
  permissions: PermissionName[] 
}> = {
  [SYSTEM_ROLES.ADMINISTRATOR]: {
    display_name: 'Administrador',
    description: 'Acesso completo ao sistema, exceto cobrança',
    permissions: [
      'dashboard.view',
      'conversations.view', 'conversations.assign', 'conversations.create', 'conversations.edit',
      'contacts.view', 'contacts.create', 'contacts.edit', 'contacts.delete',
      'deals.view', 'deals.create', 'deals.edit', 'deals.move', 'deals.delete',
      'pipelines.view', 'pipelines.create', 'pipelines.edit', 'pipelines.delete', 'pipelines.rules',
      'channels.view', 'channels.create', 'channels.edit', 'channels.delete',
      'campaigns.view', 'campaigns.create', 'campaigns.edit', 'campaigns.delete', 'campaigns.send', 'campaigns.pause', 'campaigns.resume', 'campaigns.stats',
      'settings.view', 'settings.organization', 'settings.users'
    ]
  },
  [SYSTEM_ROLES.AGENT_FULL]: {
    display_name: 'Agente Completo',
    description: 'Acesso a conversas, deals, contatos e dashboard',
    permissions: [
      'dashboard.view',
      'conversations.view', 'conversations.assign', 'conversations.create', 'conversations.edit',
      'contacts.view', 'contacts.create', 'contacts.edit',
      'deals.view', 'deals.create', 'deals.edit', 'deals.move',
      'pipelines.view',
      'channels.view',
      'campaigns.view', 'campaigns.create', 'campaigns.edit', 'campaigns.send', 'campaigns.pause', 'campaigns.resume', 'campaigns.stats'
    ]
  },
  [SYSTEM_ROLES.AGENT_BASIC]: {
    display_name: 'Agente Básico',
    description: 'Acesso apenas a conversas atribuídas',
    permissions: [
      'dashboard.view',
      'conversations.view', 'conversations.edit',
      'contacts.view',
      'deals.view'
    ]
  },
  [SYSTEM_ROLES.VIEWER]: {
    display_name: 'Visualizador',
    description: 'Apenas visualização de dados',
    permissions: [
      'dashboard.view',
      'conversations.view',
      'contacts.view',
      'deals.view',
      'pipelines.view',
      'channels.view',
      'campaigns.view', 'campaigns.stats'
    ]
  }
};
