interface TypingIndicatorProps {
  contactName?: string;
  isVisible: boolean;
}

export function TypingIndicator({ contactName, isVisible }: TypingIndicatorProps) {
  if (!isVisible) return null;

  return (
    <div className="flex items-center gap-2 px-4 py-2" role="status" aria-live="polite">
      <div className="flex items-center gap-2 bg-muted/60 border border-border/50 rounded-md px-3 py-1.5">
        <span className="flex gap-1" aria-hidden="true">
          <span
            className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce"
            style={{ animationDelay: '0ms', animationDuration: '1.2s' }}
          />
          <span
            className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce"
            style={{ animationDelay: '200ms', animationDuration: '1.2s' }}
          />
          <span
            className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce"
            style={{ animationDelay: '400ms', animationDuration: '1.2s' }}
          />
        </span>
        <span className="text-[11px] tracking-tight text-muted-foreground">
          {contactName ? `${contactName} est` : 'est'}a digitando
        </span>
      </div>
    </div>
  );
}
