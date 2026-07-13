import { useState, useEffect, useCallback } from 'react';

const SIDEBAR_WIDTH_KEY = 'sidebar-width';
const MIN_WIDTH = 200; // Largura mínima (modo ícone)
const MAX_WIDTH = 400; // Largura máxima
const DEFAULT_WIDTH = 280; // Largura padrão

export function useSidebarResize() {
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [isResizing, setIsResizing] = useState(false);

  // Carregar largura salva do localStorage
  useEffect(() => {
    const savedWidth = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    if (savedWidth) {
      const parsedWidth = parseInt(savedWidth, 10);
      if (parsedWidth >= MIN_WIDTH && parsedWidth <= MAX_WIDTH) {
        setWidth(parsedWidth);
      }
    }
  }, []);

  // Salvar largura no localStorage
  const saveWidth = useCallback((newWidth: number) => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, newWidth.toString());
  }, []);

  // Atualizar largura com validação
  const updateWidth = useCallback((newWidth: number) => {
    const clampedWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, newWidth));
    setWidth(clampedWidth);
    saveWidth(clampedWidth);
  }, [saveWidth]);

  // Iniciar redimensionamento
  const startResizing = useCallback(() => {
    setIsResizing(true);
  }, []);

  // Parar redimensionamento
  const stopResizing = useCallback(() => {
    setIsResizing(false);
  }, []);

  // Redimensionar durante o drag
  const resize = useCallback((clientX: number, sidebarElement: HTMLElement) => {
    if (!isResizing) return;
    
    const rect = sidebarElement.getBoundingClientRect();
    const newWidth = clientX - rect.left;
    updateWidth(newWidth);
  }, [isResizing, updateWidth]);

  // Reset para largura padrão
  const resetWidth = useCallback(() => {
    updateWidth(DEFAULT_WIDTH);
  }, [updateWidth]);

  // Toggle entre largura mínima e padrão
  const toggleCollapsed = useCallback(() => {
    if (width <= MIN_WIDTH) {
      updateWidth(DEFAULT_WIDTH);
    } else {
      updateWidth(MIN_WIDTH);
    }
  }, [width, updateWidth]);

  return {
    width,
    isResizing,
    minWidth: MIN_WIDTH,
    maxWidth: MAX_WIDTH,
    isCollapsed: width <= MIN_WIDTH,
    startResizing,
    stopResizing,
    resize,
    resetWidth,
    toggleCollapsed,
    updateWidth
  };
}
