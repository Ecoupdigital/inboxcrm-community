import * as React from "react";
import { cn } from "@/lib/utils";

interface TerminalCardProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
  /**
   * If false, hides the body padding (useful when embedding a CodeBlock).
   */
  padded?: boolean;
}

/**
 * Terminal-styled card with macOS-style dots header.
 * Used to wrap logs, debug output, JSON previews, etc.
 * Dots are NOT pure red/yellow/green — they use destructive/warning/success tokens
 * so they remain on-brand in light/dark modes.
 */
export function TerminalCard({
  title,
  children,
  className,
  padded = true,
  ...props
}: TerminalCardProps) {
  return (
    <div
      className={cn("card-terminal overflow-hidden", className)}
      role="group"
      aria-label={title ? `terminal: ${title}` : "terminal"}
      {...props}
    >
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border/60 bg-muted/30">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="w-2.5 h-2.5 rounded-full bg-destructive/80" />
          <span className="w-2.5 h-2.5 rounded-full bg-warning/80" />
          <span className="w-2.5 h-2.5 rounded-full bg-success/80" />
        </div>
        {title && (
          <span className="ml-2 font-mono text-[11px] text-muted-foreground tracking-tight truncate">
            {title}
          </span>
        )}
      </div>

      {/* Body */}
      <div className={cn(padded && "p-3", "font-mono text-[12px] leading-relaxed")}>
        {children}
      </div>
    </div>
  );
}
