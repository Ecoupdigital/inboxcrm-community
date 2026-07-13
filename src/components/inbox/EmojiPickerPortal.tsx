import { useState, useRef, useEffect, lazy, Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Smile, Loader2 } from "lucide-react";

const EmojiPicker = lazy(() => import('emoji-picker-react'));

interface EmojiPickerPortalProps {
  onSelectEmoji: (emoji: string) => void;
  disabled?: boolean;
}

export function EmojiPickerPortal({ onSelectEmoji, disabled }: EmojiPickerPortalProps) {
  const [isOpen, setIsOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  // Close on click outside or Escape
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleEmojiClick = (emojiData: { emoji: string }) => {
    onSelectEmoji(emojiData.emoji);
    setIsOpen(false);
  };

  return (
    <div className="relative" ref={pickerRef}>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setIsOpen(!isOpen)}
        disabled={disabled}
        aria-label="Abrir seletor de emojis"
        aria-expanded={isOpen}
        title="Emojis"
      >
        <Smile className="w-4 h-4" />
      </Button>
      {isOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
          <div className="absolute bottom-12 left-0 z-50">
            <Suspense
              fallback={
                <div className="flex items-center justify-center rounded-md border border-border bg-card p-6 shadow-md">
                  <Loader2 className="w-5 h-5 animate-spin text-primary" />
                </div>
              }
            >
              <EmojiPicker
                onEmojiClick={handleEmojiClick}
                width={300}
                height={400}
                previewConfig={{
                  showPreview: false
                }}
              />
            </Suspense>
          </div>
        </>
      )}
    </div>
  );
}
