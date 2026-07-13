import { useRef, forwardRef, useCallback } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { VariablePicker } from './VariablePicker';
import type { PayloadVariable } from '@/lib/automation/flattenPayload';
import type { UpstreamOutput } from '@/lib/automation/nodeOutputs';
import type { CustomField } from '@/hooks/useCustomFields';

interface TextareaWithVariablesProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  value?: string;
  onChange?: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  /** Fase 84-02: variáveis do payload do trigger webhook da automação */
  webhookVariables?: PayloadVariable[];
  /** Fase 100-02 (S2): saídas dos nós upstream (BFS reverso) */
  upstreamVariables?: UpstreamOutput[];
  /** Fase 104-03b: campos personalizados da org (repassados por prop pelo form, sem fetch novo aqui) */
  customFields?: CustomField[];
}

export const TextareaWithVariables = forwardRef<HTMLTextAreaElement, TextareaWithVariablesProps>(
  function TextareaWithVariables({
    value = '',
    onChange,
    webhookVariables,
    upstreamVariables,
    customFields,
    ...props
  }, ref) {
    // Mantém sempre uma referência ao nó DOM real. O ref encaminhado pelo
    // react-hook-form ({...field}) é um callback ref (função), não um objeto
    // com .current — por isso não dá pra ler textarea.selectionStart a partir
    // dele. Guardamos o nó num ref interno e propagamos pro ref externo.
    const internalRef = useRef<HTMLTextAreaElement | null>(null);

    const setRefs = useCallback(
      (node: HTMLTextAreaElement | null) => {
        internalRef.current = node;
        if (typeof ref === 'function') {
          ref(node);
        } else if (ref) {
          (ref as React.MutableRefObject<HTMLTextAreaElement | null>).current = node;
        }
      },
      [ref]
    );

    const handleVariableSelect = (variable: string) => {
      const textarea = internalRef.current;
      if (!textarea) return;

      const currentValue = value || '';
      // Após o popover abrir o textarea perde o foco; a seleção continua
      // legível na maioria dos browsers, mas caímos pro fim do texto se vier null.
      const start = textarea.selectionStart ?? currentValue.length;
      const end = textarea.selectionEnd ?? currentValue.length;

      const newValue =
        currentValue.substring(0, start) +
        variable +
        currentValue.substring(end);

      const syntheticEvent = {
        target: {
          value: newValue,
          name: textarea.name,
        },
      } as React.ChangeEvent<HTMLTextAreaElement>;

      onChange?.(syntheticEvent);

      setTimeout(() => {
        const newCursorPos = start + variable.length;
        textarea.focus();
        textarea.setSelectionRange(newCursorPos, newCursorPos);
      }, 0);
    };

    return (
      <div className="space-y-2">
        <Textarea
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
