import { useState, useEffect } from 'react';
import { ConversationFilter, ConversationSort } from '@/components/inbox/UnifiedFilters';

const FILTERS_KEY = 'conversation-filters';
const SORT_KEY = 'conversation-sort';

const defaultFilters: ConversationFilter = {
  status: 'all',
  assignee: 'all',
  channel: 'all',
  readStatus: 'all'
};

const defaultSort: ConversationSort = {
  field: 'last_message_at',
  direction: 'desc'
};

export function useFiltersPersistence() {
  const [filters, setFilters] = useState<ConversationFilter>(defaultFilters);
  const [sort, setSort] = useState<ConversationSort>(defaultSort);

  // Carregar filtros salvos do localStorage
  useEffect(() => {
    const savedFilters = localStorage.getItem(FILTERS_KEY);
    const savedSort = localStorage.getItem(SORT_KEY);

    if (savedFilters) {
      try {
        const parsedFilters = JSON.parse(savedFilters);
        setFilters({ ...defaultFilters, ...parsedFilters });
      } catch (error) {
        console.warn('Erro ao carregar filtros salvos:', error);
      }
    }

    if (savedSort) {
      try {
        const parsedSort = JSON.parse(savedSort);
        setSort({ ...defaultSort, ...parsedSort });
      } catch (error) {
        console.warn('Erro ao carregar ordenação salva:', error);
      }
    }
  }, []);

  // Salvar filtros no localStorage
  const updateFilters = (newFilters: ConversationFilter) => {
    setFilters(newFilters);
    localStorage.setItem(FILTERS_KEY, JSON.stringify(newFilters));
  };

  // Salvar ordenação no localStorage
  const updateSort = (newSort: ConversationSort) => {
    setSort(newSort);
    localStorage.setItem(SORT_KEY, JSON.stringify(newSort));
  };

  // Limpar todos os filtros
  const clearFilters = () => {
    updateFilters(defaultFilters);
  };

  // Reset para configurações padrão
  const resetToDefaults = () => {
    setFilters(defaultFilters);
    setSort(defaultSort);
    localStorage.removeItem(FILTERS_KEY);
    localStorage.removeItem(SORT_KEY);
  };

  return {
    filters,
    sort,
    updateFilters,
    updateSort,
    clearFilters,
    resetToDefaults
  };
}
