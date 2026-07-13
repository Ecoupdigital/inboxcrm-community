/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AppLayout } from '@/components/layout/AppLayout';
import {
  Building2,
  Users,
  Shield,
  Zap,
  Settings as SettingsIcon,
  Bell,
  ChevronRight,
  Workflow,
  CreditCard,
  HardDrive,
  Server,
  Tag,
  Package,
  FileX,
  List,
  FormInput,
  Building,
  Clock,
  CheckSquare,
  FileDown,
  Headphones,
  ToggleRight,
} from 'lucide-react';
import AttendanceSettings from './AttendanceSettings';
import { UserManagement } from '@/components/settings/UserManagement';
import { RoleManagement } from '@/components/settings/RoleManagement';
import { PipelineSettings } from '@/components/settings/PipelineSettings';
import { OrganizationSettings } from '@/components/settings/OrganizationSettings';
import { usePermissions } from '@/hooks/usePermissions';
import { PlansSettings } from '@/components/settings/PlansSettings';
import { StorageSettings } from '@/components/settings/StorageSettings';
import { MCPServerSettings } from '@/components/settings/MCPServerSettings';
import { TagsSettings } from '@/components/settings/TagsSettings';
import { ProductsSettings } from '@/components/settings/ProductsSettings';
import { LossReasonsSettings } from '@/components/settings/LossReasonsSettings';
import { ListsSettings } from '@/components/settings/ListsSettings';
import { CustomFieldsSettings } from '@/components/settings/CustomFieldsSettings';
import { DepartmentsSettings } from '@/components/settings/DepartmentsSettings';
import { WorkingHoursSettings } from '@/components/settings/WorkingHoursSettings';
import { ActivityTypesSettings } from '@/components/settings/ActivityTypesSettings';
import { DataExportSection } from '@/components/settings/DataExportSection';
import { SlaConfigPanel } from '@/components/settings/SlaConfigPanel';
import { FeatureFlagsSettings } from '@/components/settings/FeatureFlagsSettings';

type SettingsSection =
  | 'overview'
  | 'profile'
  | 'organization'
  | 'users'
  | 'roles'
  | 'pipelines'
  | 'integrations'
  | 'notifications'
  | 'billing'
  | 'storage'
  | 'mcp_server'
  | 'tags'
  | 'products'
  | 'loss_reasons'
  | 'lists'
  | 'custom_fields'
  | 'departments'
  | 'working_hours'
  | 'activity_types'
  | 'data_export'
  | 'sla'
  | 'attendance'
  | 'feature_flags';

interface SettingsMenuItem {
  id: SettingsSection;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  requiresPermission?: string;
}

const validSections: SettingsSection[] = [
  'overview', 'profile', 'organization', 'users', 'roles', 'pipelines',
  'integrations', 'notifications', 'billing', 'storage', 'mcp_server',
  'tags', 'products', 'loss_reasons', 'lists', 'custom_fields',
  'departments', 'working_hours', 'activity_types', 'data_export', 'sla',
  'attendance', 'feature_flags'
];

export default function Settings() {
  const { section: urlSection } = useParams<{ section?: string }>();
  const navigate = useNavigate();
  const initialSection = urlSection && validSections.includes(urlSection as SettingsSection)
    ? (urlSection as SettingsSection)
    : 'overview';
  const [selectedSection, setSelectedSection] = useState<SettingsSection>(initialSection);
  const { hasPermission, isOwner } = usePermissions();

  useEffect(() => {
    if (urlSection && validSections.includes(urlSection as SettingsSection)) {
      setSelectedSection(urlSection as SettingsSection);
    }
  }, [urlSection]);

  const handleSectionChange = (section: SettingsSection) => {
    setSelectedSection(section);
    navigate(section === 'overview' ? '/app/settings' : `/app/settings/${section}`, { replace: true });
  };

  const breadcrumbs = [
    { title: 'Configurações' }
  ];

  const settingsMenu: SettingsMenuItem[] = [
    {
      id: 'overview',
      title: 'Visão Geral',
      description: 'Resumo das configurações do sistema',
      icon: SettingsIcon
    },
    {
      id: 'organization',
      title: 'Organização',
      description: 'Informações e configurações da empresa',
      icon: Building2,
      requiresPermission: 'settings.organization'
    },
    {
      id: 'users',
      title: 'Usuários',
      description: 'Gerencie usuários e suas permissões',
      icon: Users,
      requiresPermission: 'settings.users'
    },
    {
      id: 'roles',
      title: 'Funções',
      description: 'Configure funções e permissões personalizadas',
      icon: Shield,
      requiresPermission: 'settings.users'
    },
    {
      id: 'pipelines',
      title: 'Pipelines e Regras',
      description: 'Configure pipelines e regras de automação',
      icon: Workflow,
      requiresPermission: 'settings.pipelines'
    },
    {
      id: 'attendance',
      title: 'Atendimento',
      description: 'Auto-assignment, atendentes e horario comercial',
      icon: Headphones,
      requiresPermission: 'settings.users',
    },
    {
      id: 'integrations',
      title: 'Integrações',
      description: 'Configure integrações com serviços externos',
      icon: Zap
    },
    {
      id: 'notifications',
      title: 'Notificações',
      description: 'Preferências de notificações e alertas',
      icon: Bell
    },
    {
      id: 'billing',
      title: 'Planos e Uso',
      description: 'Planos, pagamentos e limites de uso',
      icon: CreditCard,
      requiresPermission: 'settings.billing'
    },
    {
      id: 'storage',
      title: 'Armazenamento',
      description: 'Gerencie o armazenamento da sua conta',
      icon: HardDrive,
    },
    {
      id: 'mcp_server',
      title: 'Servidor MCP',
      description: 'Ferramentas do Model Context Protocol',
      icon: Server,
    },
    {
      id: 'tags',
      title: 'Tags',
      description: 'Gerencie tags para organizar contatos e deals',
      icon: Tag,
    },
    {
      id: 'products',
      title: 'Produtos',
      description: 'Catálogo de produtos e serviços',
      icon: Package,
    },
    {
      id: 'loss_reasons',
      title: 'Motivos de Perda',
      description: 'Motivos para deals perdidos',
      icon: FileX,
    },
    {
      id: 'lists',
      title: 'Listas',
      description: 'Listas para segmentar contatos',
      icon: List,
    },
    {
      id: 'custom_fields',
      title: 'Campos Personalizados',
      description: 'Campos customizados para leads e deals',
      icon: FormInput,
    },
    {
      id: 'departments',
      title: 'Departamentos',
      description: 'Departamentos da organização',
      icon: Building,
    },
    {
      id: 'working_hours',
      title: 'Horários',
      description: 'Horários de funcionamento',
      icon: Clock,
    },
    {
      id: 'activity_types',
      title: 'Tipos de Atividade',
      description: 'Tipos de atividade do CRM',
      icon: CheckSquare,
    },
    {
      id: 'data_export',
      title: 'Dados e Privacidade',
      description: 'Exporte os dados da organização (LGPD)',
      icon: FileDown,
      requiresPermission: 'settings.organization',
    },
    {
      id: 'sla',
      title: 'SLA',
      description: 'Tempos de resposta e resolução de conversas',
      icon: Shield,
      requiresPermission: 'settings.organization',
    },
    {
      id: 'feature_flags',
      title: 'Recursos',
      description: 'Ative ou desative recursos beta da sua organização',
      icon: ToggleRight,
      requiresPermission: 'settings.organization',
    },
  ];

  // Filtrar menu baseado em permissões
  const availableMenuItems = settingsMenu.filter(item => {
    if (!item.requiresPermission) return true;
    if (isOwner) return true;
    return hasPermission(item.requiresPermission as any);
  });

  const renderContent = () => {
        switch (selectedSection) {
          case 'users':
            return <UserManagement />;

          case 'roles':
            return <RoleManagement />;

          case 'pipelines':
            return <PipelineSettings />;
      
      case 'overview':
        return (
          <div className="space-y-6">
            <div>
              <h2 className="text-[28px] leading-tight tracking-tight text-foreground">Visão geral das configurações</h2>
              <p className="text-sm text-muted-foreground tracking-tight">
                Acesse rapidamente as principais configurações do sistema
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {availableMenuItems.slice(1).map((item) => (
                <Card
                  key={item.id}
                  variant="hud"
                  className="cursor-pointer transition-colors hover:border-primary/40"
                  onClick={() => handleSectionChange(item.id)}
                >
                  <CardContent className="p-6">
                    <div className="flex items-center space-x-3">
                      <div className="w-10 h-10 rounded-md bg-muted/40 border border-border/60 flex items-center justify-center shrink-0">
                        <item.icon className="h-5 w-5 text-primary" />
                      </div>
                      <div>
                        <h3 className="text-foreground tracking-tight">{item.title}</h3>
                        <p className="text-xs text-muted-foreground font-mono">
                          // {item.description}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        );

      case 'organization':
        return <OrganizationSettings />;

      case 'integrations':
        return (
          <div className="space-y-4">
            <Card variant="hud">
              <CardHeader>
                <div className="flex items-center gap-2 text-base tracking-tight">
                  <Zap className="h-5 w-5 text-primary" />
                  Integrações
                </div>
                <p className="text-xs text-muted-foreground font-mono">
                  // Configure integrações com serviços externos e APIs
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="text-center py-12 text-muted-foreground font-mono text-sm space-y-2">
                  <Zap className="h-12 w-12 mx-auto mb-4 text-primary" />
                  <div>// em desenvolvimento</div>
                  <p>Configurações de integrações serão implementadas em breve</p>
                </div>
              </CardContent>
            </Card>
            
          </div>
        );

      case 'notifications':
        return (
          <Card variant="hud">
            <CardHeader>
              <div className="flex items-center gap-2 text-base tracking-tight">
                <Bell className="h-5 w-5 text-warning" />
                Notificações
              </div>
              <p className="text-xs text-muted-foreground font-mono">
                // Configure preferências de notificações e alertas
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="text-center py-12 text-muted-foreground font-mono text-sm space-y-2">
                <Bell className="h-12 w-12 mx-auto mb-4 text-warning" />
                <div>// em desenvolvimento</div>
                <p>Configurações de notificações serão implementadas em breve</p>
              </div>
            </CardContent>
          </Card>
        );
      
      case 'billing':
        return <PlansSettings />;

      case 'storage':
        return <StorageSettings />;

      case 'mcp_server':
        return <MCPServerSettings />;

      case 'tags':
        return <TagsSettings />;

      case 'products':
        return <ProductsSettings />;

      case 'loss_reasons':
        return <LossReasonsSettings />;

      case 'lists':
        return <ListsSettings />;

      case 'custom_fields':
        return <CustomFieldsSettings />;

      case 'departments':
        return <DepartmentsSettings />;

      case 'working_hours':
        return <WorkingHoursSettings />;

      case 'activity_types':
        return <ActivityTypesSettings />;

      case 'data_export':
        return <DataExportSection />;

      case 'sla':
        return <SlaConfigPanel />;

      case 'attendance':
        return <AttendanceSettings />;

      case 'feature_flags':
        return <FeatureFlagsSettings />;

      default:
        return null;
    }
  };

  return (
    <AppLayout title="Configurações" breadcrumbs={breadcrumbs}>
      <div className="flex h-full">
        {/* Sidebar */}
        <div className="hidden md:block w-64 border-r border-border/60 bg-muted/20 p-4 space-y-2">
          <div className="mb-6">
            <h1 className="text-xl tracking-tight text-foreground">Configurações</h1>
            <p className="text-[11px] text-muted-foreground font-mono">
              // Gerencie sua organização
            </p>
          </div>

          <nav className="space-y-0.5">
            {availableMenuItems.map((item) => {
              const Icon = item.icon;
              const isSelected = selectedSection === item.id;

              return (
                <button
                  key={item.id}
                  onClick={() => handleSectionChange(item.id)}
                  className={`w-full text-left p-2.5 rounded-md transition-colors flex items-center justify-between group ${
                    isSelected
                      ? 'bg-primary/10 border-l-2 border-primary text-foreground'
                      : 'hover:bg-accent/50 text-muted-foreground hover:text-foreground border-l-2 border-transparent'
                  }`}
                >
                  <div className="flex items-center space-x-3">
                    <Icon className={`h-4 w-4 ${isSelected ? 'text-primary' : ''}`} />
                    <span className="text-sm tracking-tight">{item.title}</span>
                  </div>
                  <ChevronRight className={`h-3 w-3 transition-opacity ${
                    isSelected ? 'opacity-100 text-primary' : 'opacity-0 group-hover:opacity-50'
                  }`} />
                </button>
              );
            })}
          </nav>
        </div>

        {/* Conteúdo principal */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <div className="md:hidden p-4 pb-0">
            <Select value={selectedSection} onValueChange={(v) => handleSectionChange(v as SettingsSection)}>
              <SelectTrigger className="w-full" aria-label="Selecionar secao de configuracoes">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {availableMenuItems.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex-1 p-4 md:p-6 overflow-auto" key={selectedSection}>
            {renderContent()}
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
