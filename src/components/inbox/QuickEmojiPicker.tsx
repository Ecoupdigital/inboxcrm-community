import { useState, lazy, Suspense, type ReactNode } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Loader2, Plus } from 'lucide-react';
import type { EmojiClickData } from 'emoji-picker-react';

// emoji-picker-react weighs ~150KB. Load only when the user opens the full picker.
const EmojiPicker = lazy(() => import('emoji-picker-react'));

const QUICK_EMOJIS = ['❤️', '👍', '👎', '😂', '😮', '🙏'];

interface QuickEmojiPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (emoji: string) => void;
  anchor: ReactNode;
}

export function QuickEmojiPicker({
  open,
  onOpenChange,
  onSelect,
  anchor,
}: QuickEmojiPickerProps) {
  const [showFull, setShowFull] = useState(false);

  const handleSelect = (emoji: string) => {
    onSelect(emoji);
    setShowFull(false);
    onOpenChange(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setShowFull(false);
      }}
    >
      <PopoverTrigger asChild>{anchor}</PopoverTrigger>
      <PopoverContent className="w-auto p-2" align="start">
        {!showFull ? (
          <div className="flex items-center gap-1">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => handleSelect(emoji)}
                className="rounded p-2 text-xl transition-colors hover:bg-accent"
                aria-label={`Reagir com ${emoji}`}
              >
                {emoji}
              </button>
            ))}
            <Button
              variant="ghost"
              size="sm"
              className="h-10 w-10 p-0"
              onClick={() => setShowFull(true)}
              aria-label="Mais emojis"
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <div className="w-[320px]">
            <Suspense
              fallback={
                <div className="flex h-[360px] w-full items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                </div>
              }
            >
              <EmojiPicker
                width="100%"
                height={360}
                onEmojiClick={(data: EmojiClickData) => handleSelect(data.emoji)}
              />
            </Suspense>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
