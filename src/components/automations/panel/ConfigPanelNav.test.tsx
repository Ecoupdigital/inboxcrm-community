import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ConfigPanelNavProvider, useConfigPanelNav } from './ConfigPanelNav';

function Harness() {
  const nav = useConfigPanelNav();
  return (
    <div>
      <p data-testid="current-id">{nav.current?.id ?? 'root'}</p>
      <p data-testid="stack-length">{nav.stack.length}</p>
      <button onClick={() => nav.push({ id: 'step-0', title: 'Passo 1' })}>push-step-0</button>
      <button onClick={() => nav.push({ id: 'step-1', title: 'Passo 2' })}>push-step-1</button>
      <button onClick={nav.pop}>pop</button>
      <button onClick={nav.reset}>reset</button>
    </div>
  );
}

describe('ConfigPanelNav (Fase 104-03c)', () => {
  it('raiz começa com current null e stack vazia', () => {
    render(
      <ConfigPanelNavProvider>
        <Harness />
      </ConfigPanelNavProvider>
    );
    expect(screen.getByTestId('current-id').textContent).toBe('root');
    expect(screen.getByTestId('stack-length').textContent).toBe('0');
  });

  it('push atualiza current.id e o tamanho da pilha', () => {
    render(
      <ConfigPanelNavProvider>
        <Harness />
      </ConfigPanelNavProvider>
    );
    fireEvent.click(screen.getByText('push-step-0'));
    expect(screen.getByTestId('current-id').textContent).toBe('step-0');
    expect(screen.getByTestId('stack-length').textContent).toBe('1');
  });

  it('pop volta um nível', () => {
    render(
      <ConfigPanelNavProvider>
        <Harness />
      </ConfigPanelNavProvider>
    );
    fireEvent.click(screen.getByText('push-step-0'));
    fireEvent.click(screen.getByText('pop'));
    expect(screen.getByTestId('current-id').textContent).toBe('root');
    expect(screen.getByTestId('stack-length').textContent).toBe('0');
  });

  it('push aninhado (2 níveis) mantém ordem; pop desempilha o topo', () => {
    render(
      <ConfigPanelNavProvider>
        <Harness />
      </ConfigPanelNavProvider>
    );
    fireEvent.click(screen.getByText('push-step-0'));
    fireEvent.click(screen.getByText('push-step-1'));
    expect(screen.getByTestId('current-id').textContent).toBe('step-1');
    expect(screen.getByTestId('stack-length').textContent).toBe('2');
    fireEvent.click(screen.getByText('pop'));
    expect(screen.getByTestId('current-id').textContent).toBe('step-0');
    expect(screen.getByTestId('stack-length').textContent).toBe('1');
  });

  it('reset esvazia a pilha de qualquer profundidade', () => {
    render(
      <ConfigPanelNavProvider>
        <Harness />
      </ConfigPanelNavProvider>
    );
    fireEvent.click(screen.getByText('push-step-0'));
    fireEvent.click(screen.getByText('push-step-1'));
    fireEvent.click(screen.getByText('reset'));
    expect(screen.getByTestId('current-id').textContent).toBe('root');
    expect(screen.getByTestId('stack-length').textContent).toBe('0');
  });

  it('useConfigPanelNav fora do provider retorna API inerte, sem throw', () => {
    render(<Harness />);
    expect(screen.getByTestId('current-id').textContent).toBe('root');
    // push/pop/reset são no-op fora do provider: nada quebra, estado não muda.
    fireEvent.click(screen.getByText('push-step-0'));
    expect(screen.getByTestId('current-id').textContent).toBe('root');
  });
});
