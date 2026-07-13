import {
  MessageSquare,
  Users,
  BarChart3,
  Zap,
  Shield,
  Globe,
  Clock,
  Target,
  Bot
} from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

const features = [
  {
    icon: MessageSquare,
    title: "inbox unificado",
    description: "Centralize WhatsApp, Instagram, Email e mais em uma única interface intuitiva.",
    color: "text-primary",
    bgColor: "bg-primary/10"
  },
  {
    icon: BarChart3,
    title: "crm kanban",
    description: "Visualize e gerencie seu pipeline de vendas com arrastar e soltar.",
    color: "text-success",
    bgColor: "bg-success/10"
  },
  {
    icon: Zap,
    title: "automação inteligente",
    description: "Regras personalizadas que movem leads automaticamente pelo funil.",
    color: "text-warning",
    bgColor: "bg-warning/10"
  },
  {
    icon: Users,
    title: "gestão de equipes",
    description: "Controle de acesso por função e distribuição automática de conversas.",
    color: "text-primary-light",
    bgColor: "bg-primary-light/10"
  },
  {
    icon: Shield,
    title: "segurança avançada",
    description: "Proteção de dados com criptografia e backup automático.",
    color: "text-destructive",
    bgColor: "bg-destructive/10"
  },
  {
    icon: Clock,
    title: "sla e métricas",
    description: "Monitore tempo de resposta e performance da equipe em tempo real.",
    color: "text-info",
    bgColor: "bg-info/10"
  },
  {
    icon: Bot,
    title: "ia integrada",
    description: "Classificação automática de intenções e sugestões de resposta.",
    color: "text-primary",
    bgColor: "bg-primary/10"
  },
  {
    icon: Globe,
    title: "integrações nativas",
    description: "Conecte-se com ferramentas como n8n, Zapier e APIs personalizadas.",
    color: "text-muted-foreground",
    bgColor: "bg-muted/50"
  },
  {
    icon: Target,
    title: "analytics detalhado",
    description: "Relatórios completos de conversão, ROI e performance de canais.",
    color: "text-warning",
    bgColor: "bg-warning/10"
  }
];

export const Features = () => {
  return (
    <section id="features" className="py-20 bg-background relative">
      {/* Subtle glow */}
      <div
        className="absolute inset-0 pointer-events-none opacity-60"
        style={{ background: "var(--gradient-glow)" }}
        aria-hidden="true"
      />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="text-center mb-16 space-y-4">
          <div className="inline-flex items-center gap-2 badge-uppercase border border-[hsl(var(--border-visible))] bg-muted/50 text-primary-light">
            RECURSOS · PLATFORM
          </div>
          <h2 className="text-3xl md:text-4xl lg:text-5xl font-semibold text-foreground tracking-tight leading-[1.1]">
            tudo que você precisa para{" "}
            <span className="bg-gradient-primary bg-clip-text text-transparent">
              vender mais
            </span>
          </h2>
          <p className="text-base md:text-lg text-muted-foreground max-w-3xl mx-auto leading-relaxed">
            Uma plataforma completa que une atendimento excepcional e gestão de vendas
            inteligente. Cada recurso foi pensado para acelerar seus resultados.
          </p>
        </div>

        {/* Features Grid — card-hud */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {features.map((feature, index) => {
            const IconComponent = feature.icon;
            return (
              <div
                key={index}
                className="card-hud p-6 group transition-all duration-200 hover:-translate-y-0.5"
              >
                <div
                  className={`w-11 h-11 ${feature.bgColor} rounded-md flex items-center justify-center mb-4 group-hover:scale-105 transition-transform duration-200`}
                >
                  <IconComponent className={`w-5 h-5 ${feature.color}`} aria-hidden="true" />
                </div>

                <h3 className="text-lg font-semibold text-foreground mb-2 tracking-tight">
                  {feature.title}
                </h3>

                <p className="text-sm text-muted-foreground leading-relaxed">
                  {feature.description}
                </p>
              </div>
            );
          })}
        </div>

        {/* CTA Section */}
        <div className="mt-16">
          <div className="card-hud p-8 md:p-10 text-center">
            <h3 className="text-2xl md:text-3xl font-semibold text-foreground mb-3 tracking-tight">
              pronto para transformar suas vendas?
            </h3>
            <p className="text-muted-foreground mb-6 max-w-2xl mx-auto">
              Junte-se a centenas de empresas que já aumentaram suas vendas em até 40%
              com nossa plataforma integrada.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Button size="lg" variant="hero" asChild>
                <Link to="/login">acessar plataforma</Link>
              </Button>
              <Button size="lg" variant="outline" asChild>
                <a href="mailto:contato@inboxcrm.com.br?subject=Agendar%20Demonstração">
                  agendar demonstração
                </a>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
