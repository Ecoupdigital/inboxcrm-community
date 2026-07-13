import { useRef, forwardRef, useCallback } from 'react';
import { Input } from '@/components/ui/input';
import { VariablePicker } from './VariablePicker';
import type { PayloadVariable } from '@/lib/automation/flattenPayload';
import type { UpstreamOutput } from '@/lib/automation/nodeOutputs';
import type { CustomField } from '@/hooks/useCustomFields';

interface InputWithVariablesProps extends React.InputHTMLAttributes<HTMLInputElement> {
  value?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  /** Variáveis do payload do trigger webhook da automação */
  webhookVariables?: PayloadVariable[];
  /** Saídas dos nós upstream (BFS reverso) */
  upstreamVariables?: UpstreamOutput[];
  /** Fase 104-03b: campos personalizados da org (repassados por prop pelo form, sem fetch novo aqui) */
  customFields?: CustomField[];
}

// Fase 104-03b: par single-line do TextareaWithVariables, mesma mecânica de
// inserção no cursor (ECO-158) — copiado byte-a-byte trocando Textarea/HTMLTextAreaElement
// por Input/HTMLInputElement.
export const InputWithVariables = forwardRef<HTMLInputElement, InputWithVariablesProps>(
  function InputWithVariables({
    value = '',
    onChange,
    webhookVariables,
    upstreamVariables,
    customFields,
    ...props
  }, ref) {
    // Mesmo padrão do TextareaWithVariables: o ref encaminhado pelo react-hook-form
    // ({...field}) é um callback ref (função), não um objeto com .current — guardamos
    // o nó num ref interno e propagamos pro ref externo.
    const internalRef = useRef<HTMLInputElement | null>(null);

    const setRefs = useCallback(
      (node: HTMLInputElement | null) => {
        internalRef.current = node;
        if (typeof ref === 'function') {
          ref(node);
        } else if (ref) {
          (ref as React.MutableRefObject<HTMLInputElement | null>).current = node;
        }
      },
      [ref]
    );

    const handleVariableSelect = (variable: string) => {
      const input = internalRef.current;
      if (!input) return;

      const currentValue = value || '';
      // Após o popover abrir o input perde o foco; a seleção continua legível na
      // maioria dos browsers, mas caímos pro fim do texto se vier null.
      const start = input.selectionStart ?? currentValue.length;
      const end = input.selectionEnd ?? currentValue.length;

      const newValue =
        currentValue.substring(0, start) +
        variable +
        currentValue.substring(end);

      const syntheticEvent = {
        target: {
          value: newValue,
          name: input.name,
        },
      } as React.ChangeEvent<HTMLInputElement>;

      onChange?.(syntheticEvent);

      setTimeout(() => {
        const newCursorPos = start + variable.length;
        input.focus();
        input.setSelectionRange(newCursorPos, newCursorPos);
      }, 0);
    };

    return (
      <div className="space-y-2">
        <Input
          ref={setRefs}
          value={value}
          onChange={onChange}
          {...props}
        />
        <div className="flex items-center gap-2">
          <VariablePicker
            onSelect={handleVariableSelect}
            webhookVariables={webhookVariables}
            upstreamVariables={upstreamVariables}
            customFields={customFields}
          />
          <span className="text-xs text-muted-foreground">
            Posicione o cursor onde deseja inserir a variável
          </span>
        </div>
      </div>
    );
  }
);
