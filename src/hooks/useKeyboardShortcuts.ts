import { useEffect, useRef } from 'react';

export interface ShortcutDefinition {
  key: string;         // e.g. 'f', '/', 'Escape', 'ArrowUp', 'ArrowDown'
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  meta?: boolean;
  description: string; // for display in shortcuts dialog
  category: string;    // 'Navegacao', 'Chat', 'Geral'
  handler: () => void;
  /** If true, fires even when focus is in an input/textarea. Default: false */
  global?: boolean;
}

/**
 * Register global keyboard shortcuts.
 * Shortcuts with global:false (default) are suppressed when focus is on input/textarea/select.
 */
export function useKeyboardShortcuts(shortcuts: ShortcutDefinition[]) {
  const shortcutsRef = useRef(shortcuts);
  shortcutsRef.current = shortcuts;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInputFocused =
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        activeEl instanceof HTMLSelectElement ||
        (activeEl as HTMLElement)?.isContentEditable;

      for (const shortcut of shortcutsRef.current) {
        const keyMatch = e.key.toLowerCase() === shortcut.key.toLowerCase()
          || (shortcut.key === '/' && e.key === '/');
        const ctrlMatch = !!shortcut.ctrl === (e.ctrlKey || e.metaKey);
        const altMatch = !!shortcut.alt === e.altKey;
        const shiftMatch = !!shortcut.shift === e.shiftKey;

        if (keyMatch && ctrlMatch && altMatch && shiftMatch) {
          // Skip if not global and input is focused
          if (!shortcut.global && isInputFocused) continue;

          e.preventDefault();
          e.stopPropagation();
          shortcut.handler();
          return;
        }
      }
    };

    window.addEventListener('keydown', handler, true); // capture phase
    return () => window.removeEventListener('keydown', handler, true);
  }, []);
}

/**
 * Get a formatted shortcut hint for display in tooltips.
 * e.g. formatShortcutHint({ ctrl: true, key: 'f' }) => "Ctrl+F"
 */
export function formatShortcutHint(shortcut: Pick<ShortcutDefinition, 'key' | 'ctrl' | 'alt' | 'shift'>): string {
  const parts: string[] = [];
  if (shortcut.ctrl) parts.push('Ctrl');
  if (shortcut.alt) parts.push('Alt');
  if (shortcut.shift) parts.push('Shift');
  parts.push(shortcut.key.length === 1 ? shortcut.key.toUpperCase() : shortcut.key);
  return parts.join('+');
}
