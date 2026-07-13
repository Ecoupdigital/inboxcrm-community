/* eslint-disable react-refresh/only-export-components -- arquivo exporta componente + helpers; afeta so HMR */
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-sm border px-2.5 py-0.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary/25 text-primary-accessible hover:bg-primary/35",
        secondary: "border-transparent bg-secondary/25 text-secondary-foreground hover:bg-secondary/35",
        destructive: "border-transparent bg-destructive/25 text-destructive hover:bg-destructive/35",
        outline: "text-foreground border-border",
        success: "border-transparent bg-success/25 text-success hover:bg-success/35",
        warning: "border-transparent bg-warning/25 text-warning hover:bg-warning/35",
        info: "border-transparent bg-info/25 text-info hover:bg-info/35",
        // Uppercase pill — categorias (ABERTO/GANHO/BUILD/TUTORIAL)
        // Usa classe utilitaria definida em index.css @layer components
        uppercase:
          "badge-uppercase border-transparent bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground",
      },
      size: {
        sm: "px-1.5 py-0 text-[10px]",
        default: "px-2.5 py-0.5 text-xs",
        lg: "px-3 py-1 text-sm",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, size, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant, size }), className)} {...props} />;
}

export { Badge, badgeVariants };
