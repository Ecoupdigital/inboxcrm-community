/* eslint-disable react-refresh/only-export-components -- arquivo exporta componente + helpers; afeta so HMR */
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * StatusDot — indicador colorido de estado com bolinha + label opcional.
 *
 * Usa a classe utilitária `.status-dot-base` (definida em src/index.css
 * @layer components) que renderiza a bolinha via ::before usando currentColor.
 *
 * Variantes:
 *  - connected    — success green (opcional pulse animation)
 *  - disconnected — muted (cinza)
 *  - error        — destructive red
 *  - warning      — amber
 *  - info         — code blue
 *  - neutral      — muted
 *
 * @example
 *   <StatusDot status="connected" label="whatsapp conectado" pulse />
 *   <StatusDot status="error" label="erro de autenticacao" />
 *   <StatusDot status="info" size="sm" />
 */

const statusDotVariants = cva("status-dot-base inline-flex items-center font-medium", {
  variants: {
    status: {
      connected: "text-success",
      disconnected: "text-muted-foreground",
      error: "text-destructive",
      warning: "text-warning",
      info: "text-info",
      neutral: "text-muted-foreground",
    },
    size: {
      sm: "text-xs",
      md: "text-sm",
      lg: "text-base",
    },
  },
  defaultVariants: {
    status: "neutral",
    size: "md",
  },
});

export interface StatusDotProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children">,
    VariantProps<typeof statusDotVariants> {
  /** Texto opcional exibido ao lado da bolinha (renderizado em). */
  label?: string;
  /** Adiciona animacao pulse — tipicamente para status "connected" live. */
  pulse?: boolean;
}

const StatusDot = React.forwardRef<HTMLSpanElement, StatusDotProps>(
  ({ className, status, size, label, pulse = false, ...props }, ref) => {
    const ariaLabel = props["aria-label"] ?? label ?? status ?? undefined;

    return (
      <span
        ref={ref}
        role="status"
        aria-label={ariaLabel}
        className={cn(statusDotVariants({ status, size }), pulse && "animate-pulse", className)}
        {...props}
      >
        {label ? <span className="tracking-tight">{label}</span> : null}
      </span>
    );
  },
);
StatusDot.displayName = "StatusDot";

export { StatusDot, statusDotVariants };
export default StatusDot;
