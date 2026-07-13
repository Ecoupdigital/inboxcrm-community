import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ConversationConfigForm } from './ConversationConfigForm';
import { ConfigPanelNavProvider, useConfigPanelNav } from '../panel/ConfigPanelNav';
import type { AutomationNode } from '@/types/automation';

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganizationContext: () => ({ currentOrganization: { id: 'org-1' } }),
}));

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    storage: {
      from: () => ({
        upload: async () => ({ error: null }),
        getPublicUrl: () => ({ data: { publicUrl: 'https://example.com/media.bin' } }),
      }),
    },
  },
}));

function makeNode(steps: unknown[] = []): AutomationNode {
  return {
    id: 'n1',
    automation_id: 'a1',
    node_type: 'action',
    node_subtype: 'conversation',
    label: 'Conversa',
    config: { type: 'conversation', steps },
    position_x: 0,
    position_y: 0,
    created_at: '',
    updated_at: '',
  } as unknown as AutomationNode;
}

// Fase 104-03c: o form não é mais dono do próprio "voltar" (chrome agora é do
// NodeConfigPanel via nav.pop()). Este harness reproduz só a parte de navegação
// do container real pra testar o form isolado com a mecânica de pilha de verdade
// (nada de mock: é o mesmo ConfigPanelNavProvider/useConfigPanelNav do painel).
function HarnessBackButton() {
  const nav = useConfigPanelNav();
  if (!nav.current) return null;
  return (
    <button type="button" data-testid="harness-back" aria-label="voltar" onClick={nav.pop}>
      voltar
    </button>
  );
}

function renderForm(node: AutomationNode, onSave: (config: unknown) => Promise<void>, onClose: () => void) {
  return render(
    <ConfigPanelNavProvider>
      <HarnessBackButton />
      <ConversationConfigForm node={node} onSave={onSave} onClose={onClose} />
    </ConfigPanelNavProvider>
  );
}

describe('ConversationConfigForm (Fase 104-01b, adaptado à pilha na 104-03c)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('adiciona passo, troca kind pra user_input, preenche save_to, volta e salva', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    renderForm(makeNode(), onSave, onClose);

    // Tela lista vazia -> adicionar passo empilha a config do novo step (send_text default).
    fireEvent.click(screen.getByTestId('conversation-add-step'));
    expect(screen.getByTestId('harness-back')).toBeInTheDocument();

    // Trocar o kind pra "Entrada do usuário" via Select.
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByText('Entrada do usuário'));

    // Preencher save_to.
    const saveToInput = screen.getByPlaceholderText('nome_do_cliente');
    fireEvent.change(saveToInput, { target: { value: 'nome_do_cliente_x' } });

    // Voltar pra lista (pop da pilha do painel, não mais um botão do form).
    fireEvent.click(screen.getByTestId('harness-back'));
    expect(screen.getByTestId('conversation-add-step')).toBeInTheDocument();

    // Salvar.
    fireEvent.click(screen.getByTestId('conversation-save'));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const saved = onSave.mock.calls[0][0];
    expect(saved.type).toBe('conversation');
    expect(saved.steps).toHaveLength(1);
    expect(saved.steps[0].kind).toBe('user_input');
    expect(saved.steps[0].save_to).toBe('nome_do_cliente_x');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('adiciona send_text com 2 botões — ids btn_* únicos preservados no payload salvo', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    renderForm(makeNode(), onSave, onClose);

    // Abre config do novo step (send_text default).
    fireEvent.click(screen.getByTestId('conversation-add-step'));

    // Adiciona 2 botões.
    fireEvent.click(screen.getByTestId('conversation-add-button-0'));
    fireEvent.click(screen.getByTestId('conversation-add-button-0'));

    const buttonInputs = screen.getAllByPlaceholderText('Texto do botão');
    expect(buttonInputs).toHaveLength(2);
    fireEvent.change(buttonInputs[0], { target: { value: 'Sim' } });
    fireEvent.change(buttonInputs[1], { target: { value: 'Não' } });

    fireEvent.click(screen.getByTestId('harness-back'));
    fireEvent.click(screen.getByTestId('conversation-save'));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const saved = onSave.mock.calls[0][0];
    expect(saved.steps).toHaveLength(1);
    expect(saved.steps[0].buttons).toHaveLength(2);
    const ids: string[] = saved.steps[0].buttons.map((b: { id: string }) => b.id);
    expect(new Set(ids).size).toBe(2); // únicos
    for (const id of ids) expect(id).toMatch(/^btn_[a-z0-9]+$/);
    expect(saved.steps[0].buttons.map((b: { title: string }) => b.title)).toEqual(['Sim', 'Não']);
  });

  it('duas telas empilhadas: adicionar 2 passos, editar o 2º, voltar mantém o 1º intacto (sem provider externo o form fica só na raiz)', () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    renderForm(makeNode(), onSave, onClose);

    fireEvent.click(screen.getByTestId('conversation-add-step')); // abre step 0
    fireEvent.click(screen.getByTestId('harness-back')); // volta pra lista
    fireEvent.click(screen.getByTestId('conversation-add-step')); // abre step 1
    expect(screen.getByTestId('harness-back')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('harness-back')); // volta pra lista de novo
    expect(screen.getByTestId('conversation-step-0')).toBeInTheDocument();
    expect(screen.getByTestId('conversation-step-1')).toBeInTheDocument();
  });

  it('fora de um ConfigPanelNavProvider (API inerte), o form renderiza só a raiz', () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<ConversationConfigForm node={makeNode()} onSave={onSave} onClose={onClose} />);

    expect(screen.getByTestId('conversation-add-step')).toBeInTheDocument();
    // push vira no-op fora do provider: clicar não abre a tela de config do step.
    fireEvent.click(screen.getByTestId('conversation-add-step'));
    expect(screen.getByTestId('conversation-add-step')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });
});
