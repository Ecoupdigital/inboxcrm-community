import { useState, useCallback, useRef } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { InputWithVariables } from './InputWithVariables';

// Fase 104-03b: mesmo harness do TextareaWithVariables.test.tsx (ECO-158) — reproduz
// o uso real dentro de ConditionConfigForm, onde o componente recebe {...field} do
// react-hook-form (ref = callback ref, não objeto { current }).
function Harness({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  const seen = useRef<HTMLInputElement | null>(null);
  const cbRef = useCallback((node: HTMLInputElement | null) => {
    seen.current = node; // callback ref, igual ao field.ref do RHF
  }, []);
  return (
    <InputWithVariables
      value={value}
      onChange={(e) => setValue(e.target.value)}
      ref={cbRef}
      data-testid="ipt"
    />
  );
}

describe('InputWithVariables (par single-line do TextareaWithVariables, ECO-158)', () => {
  it('insere a variável na posição do cursor mesmo com callback ref (react-hook-form)', async () => {
    render(<Harness initial="vip " />);
    const ipt = screen.getByTestId('ipt') as HTMLInputElement;

    // cursor logo após "vip " (índice 4)
    ipt.focus();
    ipt.setSelectionRange(4, 4);

    fireEvent.click(screen.getByText('inserir variável'));
    fireEvent.click(await screen.findByText('Nome do Contato'));

    await waitFor(() => {
      expect((screen.getByTestId('ipt') as HTMLInputElement).value).toBe(
        'vip {{contact.name}}'
      );
    });
  });

  it('insere no fim com o cursor no fim do texto', async () => {
    const onChange = vi.fn();
    render(
      <InputWithVariables value="tag_" onChange={onChange} ref={() => {}} data-testid="ipt2" />
    );
    const ipt = screen.getByTestId('ipt2') as HTMLInputElement;
    ipt.focus();
    ipt.setSelectionRange(4, 4);

    fireEvent.click(screen.getByText('inserir variável'));
    fireEvent.click(await screen.findByText('Telefone do Contato'));

    await waitFor(() => {
      expect(onChange).toHaveBeenCalled();
    });
    const lastCall = onChange.mock.calls.at(-1)?.[0];
    expect(lastCall.target.value).toBe('tag_{{contact.phone}}');
  });
});
