import { Mail, Phone } from "lucide-react";
import { Link } from "react-router-dom";

export const Footer = () => {
  return (
    <footer className="bg-sidebar text-sidebar-foreground border-t border-sidebar-border">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
          {/* Company Info */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="text-xl font-semibold tracking-tight text-primary">
                inboxcrm
              </span>
            </div>
            <p className="text-sm text-sidebar-foreground/70 leading-relaxed">
              A plataforma que unifica suas conversas e potencializa suas vendas.
              Simples, poderoso e feito para crescer com seu negócio.
            </p>
            <div className="flex gap-3">
              <a
                href="mailto:contato@inboxcrm.com.br"
                className="w-9 h-9 bg-sidebar-accent rounded-md flex items-center justify-center hover:bg-primary/20 hover:text-primary transition-smooth border border-sidebar-border"
                aria-label="Email"
              >
                <Mail className="w-4 h-4" />
              </a>
              <a
                href="tel:+5551999999999"
                className="w-9 h-9 bg-sidebar-accent rounded-md flex items-center justify-center hover:bg-primary/20 hover:text-primary transition-smooth border border-sidebar-border"
                aria-label="Telefone"
              >
                <Phone className="w-4 h-4" />
              </a>
            </div>
          </div>

          {/* Product */}
          <div className="space-y-4">
            <h3 className="text-xs font-semibold tracking-[0.08em] uppercase text-sidebar-foreground/90">
              produto
            </h3>
            <ul className="space-y-2 text-sm">
              <li>
                <a href="#features" className="text-sidebar-foreground/70 hover:text-primary transition-smooth">
                  recursos
                </a>
              </li>
              <li>
                <Link to="/login" className="text-sidebar-foreground/70 hover:text-primary transition-smooth">
                  entrar
                </Link>
              </li>
            </ul>
          </div>

          {/* Support */}
          <div className="space-y-4">
            <h3 className="text-xs font-semibold tracking-[0.08em] uppercase text-sidebar-foreground/90">
              suporte
            </h3>
            <ul className="space-y-2 text-sm">
              <li>
                <a href="mailto:suporte@inboxcrm.com.br" className="text-sidebar-foreground/70 hover:text-primary transition-smooth">
                  contato
                </a>
              </li>
              <li>
                <a href="mailto:suporte@inboxcrm.com.br?subject=Ajuda" className="text-sidebar-foreground/70 hover:text-primary transition-smooth">
                  central de ajuda
                </a>
              </li>
            </ul>
          </div>

          {/* Legal */}
          <div className="space-y-4">
            <h3 className="text-xs font-semibold tracking-[0.08em] uppercase text-sidebar-foreground/90">
              empresa
            </h3>
            <ul className="space-y-2 text-sm">
              <li>
                <a href="mailto:contato@inboxcrm.com.br" className="text-sidebar-foreground/70 hover:text-primary transition-smooth">
                  contato
                </a>
              </li>
              <li>
                <Link to="/privacy" className="text-sidebar-foreground/70 hover:text-primary transition-smooth">
                  privacidade
                </Link>
              </li>
              <li>
                <Link to="/terms" className="text-sidebar-foreground/70 hover:text-primary transition-smooth">
                  termos de uso
                </Link>
              </li>
              <li>
                <Link to="/data-deletion" className="text-sidebar-foreground/70 hover:text-primary transition-smooth">
                  excluir dados
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom */}
        <div className="border-t border-sidebar-border mt-12 pt-8">
          <div className="flex flex-col md:flex-row justify-between items-center gap-4">
            <div className="text-sidebar-foreground/50 text-xs font-mono">
              © {new Date().getFullYear()} inboxcrm · todos os direitos reservados
            </div>
            <div className="flex gap-4 text-xs text-sidebar-foreground/50">
              <Link to="/privacy" className="hover:text-primary transition-smooth">privacidade</Link>
              <Link to="/terms" className="hover:text-primary transition-smooth">termos</Link>
              <Link to="/data-deletion" className="hover:text-primary transition-smooth">excluir dados</Link>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};
