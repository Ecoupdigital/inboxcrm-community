import { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { TagNameSelect, TagNameMultiSelect } from './TagNameSelect';

// Fase 107-01: prova de que o seletor de NOMES de tag (single/multi) busca as
// tags reais da org, emite o NOME (nunca id) e preserva valor livre/variável.
vi.mock('@/hooks/useTags', () => ({
  useTagsQuery: () => ({
    data: [
      { id: 't1', org_id: 'org-1', name: 'vip', color: '#6366f1', description: null, created_at: '' },
      { id: 't2', org_id: 'org-1', name: 'lead-quente', color: 'blue', description: null, created_at: '' },
      { id: 't3', org_id: 'org-1', name: 'frio', color: 'green', description: null, created_at: '' },
    ],
    isLoading: false,
  }),
}));

describe('TagNameSelect (single)', () => {
  it('badge de match exato aparece quando value casa uma tag da org; some sem match', () => {
    const { rerender } = render(
      <TagNameSelect value="vip" onChange={() => {}} data-testid="tag-input" />
    );
    expect(screen.getByTestId('tag-input')).toHaveValue('vip');
    expect(screen.getByTestId('tag-name-matched')).toBeInTheDocument();

    rerender(<TagNameSelect value="inexistente" onChange={() => {}} data-testid="tag-input" />);
    expect(screen.queryByTestId('tag-name-matched')).not.toBeInTheDocument();
  });

  it('abre o picker, lista as 3 tags da org; selecionar uma emite onChange com o nome', async () => {
    const onChange = vi.fn();
    render(<TagNameSelect value="" onChange={onChange} data-testid="tag-input" />);

    fireEvent.click(screen.getByRole('button', { name: 'escolher tag existente' }));

    expect(await screen.findByRole('option', { name: 'vip' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'lead-quente' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'frio' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('option', { name: 'lead-quente' }));
    expect(onChange).toHaveBeenCalledWith('lead-quente');
  });

  it('valor livre: digitar nome inexistente oferece "Usar \\"...\\"" e preserva o texto digitado', async () => {
    const onChange = vi.fn();
    render(<TagNameSelect value="" onChange={onChange} data-testid="tag-input" />);

    fireEvent.click(screen.getByRole('button', { name: 'escolher tag existente' }));
    const search = await screen.findByPlaceholderText('Buscar tag...');
    fireEvent.change(search, { target: { value: 'nova-tag' } });

    const freeItem = await screen.findByRole('option', { name: 'Usar "nova-tag"' });
    fireEvent.click(freeItem);
    expect(onChange).toHaveBeenCalledWith('nova-tag');
  });

  it('busca é case-insensitive na lista, mas o match exato do valor livre é case-sensitive', async () => {
    const onChange = vi.fn();
    render(<TagNameSelect value="" onChange={onChange} data-testid="tag-input" />);

    fireEvent.click(screen.getByRole('button', { name: 'escolher tag existente' }));
    const search = await screen.findByPlaceholderText('Buscar tag...');
    fireEvent.change(search, { target: { value: 'VIP' } });

    // tag 'vip' continua na lista (filtro case-insensitive)...
    expect(await screen.findByRole('option', { name: 'vip' })).toBeInTheDocument();
    // ...e o item de valor livre aparece pois 'VIP' !== 'vip' (case-sensitive)
    expect(screen.getByRole('option', { name: 'Usar "VIP"' })).toBeInTheDocument();
  });

  it('com allowVariables, "inserir variável" insere {{contact.name}} no cursor preservando o valor livre', async () => {
    function Harness() {
      const [value, setValue] = useState('vip ');
      return (
        <TagNameSelect value={value} onChange={setValue} allowVariables data-testid="tag-input" />
      );
    }
    render(<Harness />);
    const input = screen.getByTestId('tag-input') as HTMLInputElement;
    input.focus();
    input.setSelectionRange(4, 4);

    fireEvent.click(screen.getByText('inserir variável'));
    fireEvent.click(await screen.findByText('Nome do Contato'));

    await waitFor(() => {
      expect((screen.getByTestId('tag-input') as HTMLInputElement).value).toBe(
        'vip {{contact.name}}'
      );
    });
  });

  it('sem allowVariables, o botão "inserir variável" não existe', () => {
    render(<TagNameSelect value="" onChange={() => {}} data-testid="tag-input" />);
    expect(screen.queryByText('inserir variável')).not.toBeInTheDocument();
  });
});

describe('TagNameMultiSelect', () => {
  it('mostra badge da tag selecionada; remover chama onChange sem ela', () => {
    const onChange = vi.fn();
    render(<TagNameMultiSelect value={['vip']} onChange={onChange} />);

    expect(screen.getByText('vip')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remover tag vip' }));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('toggle: selecionar tag não selecionada adiciona; selecionar já selecionada remove', async () => {
    const onChange = vi.fn();
    render(<TagNameMultiSelect value={['vip']} onChange={onChange} />);

    fireEvent.click(screen.getByRole('combobox'));

    fireEvent.click(await screen.findByRole('option', { name: 'frio' }));
    expect(onChange).toHaveBeenCalledWith(['vip', 'frio']);

    fireEvent.click(screen.getByRole('option', { name: 'vip' }));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('valor livre: digitar e clicar em Adicionar "..." acrescenta o nome à seleção', async () => {
    const onChange = vi.fn();
    render(<TagNameMultiSelect value={['vip']} onChange={onChange} />);

    fireEvent.click(screen.getByRole('combobox'));
    const search = await screen.findByPlaceholderText('Buscar tag...');
    fireEvent.change(search, { target: { value: 'personalizada' } });

    const freeItem = await screen.findByRole('option', { name: 'Adicionar "personalizada"' });
    fireEvent.click(freeItem);
    expect(onChange).toHaveBeenCalledWith(['vip', 'personalizada']);
  });
});
