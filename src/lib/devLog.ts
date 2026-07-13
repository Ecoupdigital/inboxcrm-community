/**
 * devLog — logger de observabilidade que só emite em desenvolvimento.
 * Em build de produção (import.meta.env.DEV === false) vira no-op e o Vite
 * faz tree-shake do corpo. Use para logs informativos de fluxo/boot.
 * Para ERROS reais use console.error diretamente (deve aparecer em prod).
 */
export function devLog(...args: unknown[]): void {
  if (import.meta.env.DEV) {
    console.log(...args);
  }
}

/**
 * devWarn — idem para warnings informativos (não-críticos).
 */
export function devWarn(...args: unknown[]): void {
  if (import.meta.env.DEV) {
    console.warn(...args);
  }
}
