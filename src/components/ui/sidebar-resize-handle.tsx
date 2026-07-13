import { useRef, useEffect } from 'react';
import { cn } from '@/lib/utils';

interface SidebarResizeHandleProps {
  onStartResizing: () => void;
  onStopResizing: () => void;
  onResize: (clientX: number, sidebarElement: HTMLElement) => void;
  isResizing: boolean;
  className?: string;
}

export function SidebarResizeHandle({
  onStartResizing,
  onStopResizing,
  onResize,
  isResizing,
  className
}: SidebarResizeHandleProps) {
  const handleRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const handle = handleRef.current;
    if (!handle) return;

    // Encontrar o elemento sidebar pai
    sidebarRef.current = handle.closest('[data-sidebar="sidebar"]') as HTMLElement;

    const handleMouseDown = (e: MouseEvent) => {
      e.preventDefault();
      onStartResizing();
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (sidebarRef.current) {
        onResize(e.clientX, sidebarRef.current);
      }
    };

    const handleMouseUp = () => {
      onStopResizing();
    };

    handle.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      handle.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [onStartResizing, onStopResizing, onResize]);

  return (
    <div
      ref={handleRef}
      className={cn(
        "absolute top-0 right-0 w-1 h-full cursor-col-resize group hover:w-2 transition-all duration-200",
        "bg-transparent hover:bg-border/50",
        "flex items-center justify-center",
        "opacity-0 group-hover:opacity-100",
        isResizing && "opacity-100 bg-primary/20 w-2",
        className
      )}
      title="Redimensionar sidebar"
    >
      <div className="w-0.5 h-8 bg-muted-foreground/30 rounded-full group-hover:bg-muted-foreground/60" />
    </div>
  );
}
