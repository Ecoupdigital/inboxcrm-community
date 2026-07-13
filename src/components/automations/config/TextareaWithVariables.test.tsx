import { useState, useCallback, useRef } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { TextareaWithVariables } from './TextareaWithVariables';

// Reproduz o uso real: dentro de ActionConfigForm o componente recebe
// {...field} do react-hook-form, cujo `ref` é um CALLBACK ref (função),
// não um objeto { current }. O bug (ECO-158) era ler `.current` desse ref,
// que é undefined num callback ref -> handler abortava e nada era inserido.
function Harness({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  const seen = useRef<HTMLTextAreaElement | null>(null);
  const cbRef = useCallback((node: HTMLTextAreaElement | null) => {
    seen.current = node; // callback ref, igual ao field.ref do RHF
  }, []);
  return (
    <TextareaWithVariables
      value={value}
      onChange={(e) => setValue(e.target.value)}
      ref={cbRef}
      data-testid="ta"
    />
  );
}

describe('TextareaWithVariables (ECO-158)', () => {
  it('insere a variável na posição do cursor mesmo com callback ref (react-hook-form)', async () => {
    render(<Harness initial="Olá , tudo bem?" />);
    const ta = screen.getByTestId('ta') as HTMLTextAreaElement;

    // cursor logo após "Olá " (índice 4)
    ta.focus();
    ta.setSelectionRange(4, 4);

    fireEvent.click(screen.getByText('inserir variável'));
    fireEvent.click(await screen.findByText('Nome do Contato'));

    await waitFor(() => {
      expect((screen.getByTestId('ta') as HTMLTextAreaElement).value).toBe(
        'Olá {{contact.name}}, tudo bem?'
      );
    });
  });

  it('insere no fim com o cursor no fim do texto', async () => {
    const onChange = vi.fn();
    render(
      <TextareaWithVariables value="Oi" onChange={onChange} ref={() => {}} data-testid="ta2" />
    );
    const ta = screen.getByTestId('ta2') as HTMLTextAreaElement;
    ta.focus();
    ta.setSelectionRange(2, 2);

    fireEvent.click(screen.getByText('inserir variável'));
    fireEvent.click(await screen.findByText('Telefone do Contato'));

    await waitFor(() => {
      expect(onChange).toHaveBeenCalled();
    });
    const lastCall = onChange.mock.calls.at(-1)?.[0];
    expect(lastCall.target.value).toBe('Oi{{contact.phone}}');
  });
});
