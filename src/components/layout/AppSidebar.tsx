import { useState } from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
} from "@/components/ui/sidebar";
import {
  Inbox,
  Users,
  BarChart3,
  Settings,
  LogOut,
  ChevronDown,
  Building2,
  Zap,
  Activity,
  Workflow,
  User,
  Home,
  Megaphone,
  Check,
  Brain,
  BookOpen,
  FileText,
  Bot,
  ListChecks,

} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganizationContext } from "@/contexts/OrganizationContext";
import { Link, useNavigate } from "react-router-dom";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { UserProfileDialog } from "@/components/layout/UserProfileDialog";
import { AttendantStatusToggle } from "@/components/layout/AttendantStatusToggle";

export function AppSidebar() {
  const { user, signOut } = useAuth();
  const { organizations, currentOrganization, switchOrganization } = useOrganizationContext();
  const navigate = useNavigate();
  const [profileDialogOpen, setProfileDialogOpen] = useState(false);


  const navigation = [
    {
      title: "Principal",
      items: [
        {
          title: "Dashboard",
          url: "/app/dashboard",
          icon: Home,
        },
        {
          title: "Inbox",
          url: "/app/inbox",
          icon: Inbox,
        },
        {
          title: "CRM",
          url: "/app/crm",
          icon: BarChart3,
        },
        {
          title: "Contatos",
          url: "/app/contacts",
          icon: Users,
        },
        {
          title: "Tarefas",
          url: "/app/tasks",
          icon: ListChecks,
        },
        {
          title: "Campanhas",
          url: "/app/campaigns",
          icon: Megaphone,
        },
        {
          title: "Impulsos",
          url: "/app/boosts",
          icon: Zap,
        },
        {
          title: "Automações",
          url: "/app/automations",
          icon: Workflow,
        },
      ],
    },
    {
      title: "Inteligência Artificial",
      items: [
        {
          title: "AI Hub",
          url: "/app/ai-hub",
          icon: Bot,
        },
        {
          title: "Configurações AI",
          url: "/app/ai-settings",
          icon: Brain,
        },
        {
          title: "Base de Conhecimento",
          url: "/app/knowledge-base",
          icon: BookOpen,
        },
        {
          title: "AI Tools",
          url: "/app/ai-tools",
          icon: Wrench,
        },
      ],
    },
    {
      title: "Gestão",
      items: [
        {
          title: "Canais",
          url: "/app/channels",
          icon: Zap,
        },
        {
          // Respostas prontas (canned responses) — não é IA, é produtividade de atendimento.
          // Fica no topo (atendente gerencia a sua) e não em Configurações (admin-only).
          title: "Respostas rápidas",
          url: "/app/message-templates",
          icon: FileText,
        },
        {
          title: "Atividades",
          url: "/app/activities",
          icon: Activity,
        },
        {
          title: "SLA",
          url: "/app/sla-metrics",
          icon: Shield,
        },
        {
          title: "Configurações",
          url: "/app/settings",
          icon: Settings,
        },
      ],
    },
  ];

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        {/* Brand wordmark */}
        <div className="flex items-center h-12 px-2 group-data-[collapsible=icon]:justify-center">
          <Link to="/app/dashboard" className="flex items-center gap-2 min-w-0">
            <span className="text-lg font-semibold tracking-tight text-primary group-data-[collapsible=icon]:hidden">
              inboxcrm
            </span>
            <span className="hidden group-data-[collapsible=icon]:inline text-lg font-semibold text-primary">
              i
            </span>
          </Link>
        </div>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  size="lg"
                  className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                >
                  <div className="flex aspect-square size-8 items-center justify-center rounded-md bg-sidebar-accent text-sidebar-accent-foreground border border-sidebar-border">
                    <Building2 className="size-4" />
                  </div>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-semibold">
                      {currentOrganization?.name || 'Sem Organização'}
                    </span>
                    <span className="truncate text-xs text-sidebar-foreground/80">
                      {organizations.length} {organizations.length === 1 ? 'organização' : 'organizações'}
                    </span>
                  </div>
                  <ChevronDown className="ml-auto" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg"
                side="bottom"
                align="start"
                sideOffset={4}
              >
                {organizations.length > 0 && (
                  <>
                    <DropdownMenuLabel>Minhas Organizações</DropdownMenuLabel>
                    {organizations.map((org) => (
                      <DropdownMenuItem
                        key={org.id}
                        onClick={() => switchOrganization(org.id)}
                        className="flex items-center justify-between"
                      >
                        <div className="flex items-center">
                          <Building2 className="mr-2 h-4 w-4" />
                          <span>{org.name}</span>
                        </div>
                        {currentOrganization?.id === org.id && (
                          <Check className="h-4 w-4 text-primary" />
                        )}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem asChild>
                  <Link to="/app/settings/organization">
                    <Settings className="mr-2 h-4 w-4" />
                    <span>Configurações da Organização</span>
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {navigation.map((group) => (
          <SidebarGroup key={group.title}>
            <SidebarGroupLabel>{group.title}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton asChild>
                      {/* aria-label: ao colapsar a sidebar (icon-only) o <span> do
                          texto e escondido por CSS, deixando o link sem nome
                          acessivel (axe link-name, WCAG 4.1.2 / A11Y-001). */}
                      <Link to={item.url} aria-label={item.title}>
                        <item.icon className="!size-4" />
                        <span className="flex-1">{item.title}</span>
                        {"badge" in item && item.badge !== undefined && (
                          <span className="flex items-center justify-center min-w-[1.25rem] h-5 px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-semibold">
                            {item.badge}
                          </span>
                        )}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  size="lg"
                  className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                >
                  <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                    <span className="text-sm font-medium">
                      {user?.user_metadata?.name?.charAt(0) || user?.email?.charAt(0) || 'U'}
                    </span>
                  </div>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-semibold">
                      {user?.user_metadata?.name || 'Usuário'}
                    </span>
                    <span className="truncate text-xs text-sidebar-foreground/80">
                      {user?.email}
                    </span>
                  </div>
                  <ChevronDown className="ml-auto size-4" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg"
                side="top"
                align="start"
                sideOffset={4}
              >
                <DropdownMenuLabel>Atendimento</DropdownMenuLabel>
                <AttendantStatusToggle />
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setProfileDialogOpen(true)}>
                  <User className="mr-2 h-4 w-4" />
                  <span>Meu Perfil</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={signOut}>
                  <LogOut className="mr-2 h-4 w-4" />
                  <span>Sair</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      {/* User Profile Dialog */}
      <UserProfileDialog 
        open={profileDialogOpen} 
        onOpenChange={setProfileDialogOpen} 
      />
    </Sidebar>
  );
}