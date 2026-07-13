import { Button } from '@/components/ui/button';
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Maximize2,
} from 'lucide-react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

interface AutomationNavigationControlsProps {
  onNavigateLeft?: () => void;
  onNavigateRight?: () => void;
  onZoomOut?: () => void;
  onZoomIn?: () => void;
  onZoomReset?: () => void;
  currentZoom?: number;
}

export function AutomationNavigationControls({
  onNavigateLeft,
  onNavigateRight,
  onZoomOut,
  onZoomIn,
  onZoomReset,
  currentZoom = 1,
}: AutomationNavigationControlsProps) {
  return (
    <div className="absolute bottom-4 right-4 flex items-center gap-2 bg-background border rounded-lg shadow-lg p-1 z-10">
      <TooltipProvider>
        {/* Navegação Esquerda */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={onNavigateLeft}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            <p>Navegar esquerda</p>
          </TooltipContent>
        </Tooltip>

        {/* Navegação Direita */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={onNavigateRight}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            <p>Navegar direita</p>
          </TooltipContent>
        </Tooltip>

        <div className="w-px h-6 bg-border mx-1" />

        {/* Zoom Out */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={onZoomOut}
            >
              <Minus className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            <p>Diminuir zoom</p>
          </TooltipContent>
        </Tooltip>

        {/* Zoom In */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={onZoomIn}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            <p>Aumentar zoom</p>
          </TooltipContent>
        </Tooltip>

        {/* Reset Zoom */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={onZoomReset}
            >
              <Maximize2 className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            <p>Resetar zoom ({Math.round(currentZoom * 100)}%)</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  );
}




