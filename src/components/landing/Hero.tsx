import { Button } from "@/components/ui/button";
import { ArrowRight, MessageCircle, Users, BarChart3 } from "lucide-react";
import { StatusDot } from "@/components/ui/status-dot";
import heroImage from "@/assets/hero-crm.jpg";
import { Link } from "react-router-dom";

export const Hero = () => {
  return (
    <section
      className="relative pt-24 pb-20 overflow-hidden"
      style={{ background: "var(--gradient-hero)" }}
    >
      {/* Glow elements */}
      <div className="absolute top-20 left-10 w-72 h-72 rounded-full blur-3xl pointer-events-none"
           style={{ background: "hsl(var(--primary) / 0.12)" }} />
      <div className="absolute bottom-20 right-10 w-96 h-96 rounded-full blur-3xl pointer-events-none"
           style={{ background: "hsl(var(--primary-glow) / 0.10)" }} />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center lg:min-h-[80vh]">
          {/* Content */}
          <div className="space-y-8">
            <div className="space-y-6">
              {/* Eyebrow badge */}
              <div className="inline-flex items-center gap-2 badge-uppercase border border-[hsl(var(--border-visible))] bg-muted/50 text-primary-light">
                <MessageCircle className="w-3 h-3" aria-hidden="true" />
                NOVO · WHATSAPP BUSINESS
              </div>

              {/* H1 — Inter 600 tracking tight */}
              <h1 className="text-4xl md:text-5xl lg:text-6xl font-semibold text-foreground tracking-tight leading-[1.05]">
                unifique suas{" "}
                <span className="bg-gradient-primary bg-clip-text text-transparent">
                  conversas
                </span>
                <br />
                e acelere suas{" "}
                <span className="bg-gradient-primary bg-clip-text text-transparent">
                  vendas
                </span>
              </h1>

              <p className="text-lg md:text-xl text-muted-foreground leading-relaxed max-w-xl">
                A plataforma completa que integra inbox inteligente e CRM poderoso.
                Gerencie todas as suas conversas e acelere suas vendas em um só lugar.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-4">
              <Button size="xl" variant="hero" asChild>
                <Link to="/login" className="group">
                  acessar plataforma
                  <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                </Link>
              </Button>
              <Button size="xl" variant="outline" asChild>
                <a href="#features">ver demonstração</a>
              </Button>
            </div>

            {/* Stats — cards-hud */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-8">
              <div className="card-hud p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-md flex items-center justify-center bg-success/10 text-success flex-shrink-0">
                  <Users className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-2xl font-semibold text-foreground font-mono tabular-nums">500+</div>
                  <div className="text-xs text-muted-foreground tracking-wide">empresas ativas</div>
                </div>
              </div>

              <div className="card-hud p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-md flex items-center justify-center bg-warning/10 text-warning flex-shrink-0">
                  <MessageCircle className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-2xl font-semibold text-foreground font-mono tabular-nums">1M+</div>
                  <div className="text-xs text-muted-foreground tracking-wide">mensagens/mês</div>
                </div>
              </div>

              <div className="card-hud p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-md flex items-center justify-center bg-primary/10 text-primary-accessible flex-shrink-0">
                  <BarChart3 className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-2xl font-semibold text-foreground font-mono tabular-nums">+40%</div>
                  <div className="text-xs text-muted-foreground tracking-wide">aumento em vendas</div>
                </div>
              </div>
            </div>
          </div>

          {/* Hero Image */}
          <div className="relative">
            <div className="relative rounded-md overflow-hidden border border-[hsl(var(--border-accent))] shadow-glow">
              <img
                src={heroImage}
                alt="InboxCRM Dashboard"
                className="w-full h-auto object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-tr from-[hsl(var(--primary)/0.25)] via-transparent to-transparent" />
            </div>

            {/* Floating HUD cards */}
            <div className="absolute -top-4 -left-4 card-hud p-4 shadow-medium hidden lg:block min-w-[140px]">
              <StatusDot status="connected" label="online" pulse size="sm" />
              <div className="text-2xl font-semibold text-foreground mt-2 font-mono tabular-nums">247</div>
              <div className="text-[11px] text-muted-foreground tracking-wide">conversas ativas</div>
            </div>

            <div className="absolute -bottom-4 -right-4 card-hud p-4 shadow-medium hidden lg:block min-w-[140px]">
              <StatusDot status="info" label="vendas" size="sm" />
              <div className="text-2xl font-semibold text-foreground mt-2 font-mono tabular-nums">R$ 45k</div>
              <div className="text-[11px] text-muted-foreground tracking-wide">este mês</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
