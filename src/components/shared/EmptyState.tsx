import { ReactNode } from 'react';
import { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface EmptyStateAction {
  label: string;
  onClick: () => void;
  icon?: LucideIcon;
}

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  className?: string;
  /** data-testid pra ancorar provas. */
  'data-testid'?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  secondaryAction,
  className,
  ...rest
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center px-4 py-12 max-w-md mx-auto',
        className
      )}
      data-testid={rest['data-testid'] ?? 'empty-state'}
    >
      {Icon && (
        <Icon className="h-12 w-12 mb-4 text-muted-foreground/60" aria-hidden="true" />
      )}
      <h2 className="text-xl font-semibold tracking-tight mb-2">{title}</h2>
      {description && (
        <p className="text-sm text-muted-foreground mb-6">{description}</p>
      )}
      {(action || secondaryAction) && (
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          {action && (
            <Button onClick={action.onClick} className="w-full sm:w-auto">
              {action.icon && <action.icon className="h-4 w-4 mr-2" />}
              {action.label}
            </Button>
          )}
          {secondaryAction && (
            <Button variant="outline" onClick={secondaryAction.onClick} className="w-full sm:w-auto">
              {secondaryAction.icon && <secondaryAction.icon className="h-4 w-4 mr-2" />}
              {secondaryAction.label}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
