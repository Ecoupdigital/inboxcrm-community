// Fase 104-04b: camada VISUAL dos handles/edges. NÃO define quais handles existem
// (fonte única: dynamicHandles.ts). Mapeia id -> tipo de saída -> cor/classe.
// Contrato de IDs travado pela O1 (header de dynamicHandles.ts, commit 60e03867):
// botão = btn_<8 alfanum>, timeout = 'timeout', saída final = 'default'.
export type HandleKind = 'positive' | 'negative' | 'timeout' | 'button' | 'neutral';

const TIMEOUT_ID = 'timeout';
const BUTTON_ID = /^btn_[a-z0-9]+$/;

export function getHandleKind(handleId: string | null | undefined): HandleKind {
  if (!handleId) return 'neutral';
  if (handleId === 'true') return 'positive';
  if (handleId === 'false') return 'negative';
  if (handleId === TIMEOUT_ID) return 'timeout';
  if (BUTTON_ID.test(handleId)) return 'button';
  return 'neutral'; // inclui 'default' (saída final) e handles de switch/randomizer/deal_in_stage
}

export function getHandleColor(kind: HandleKind): string {
  switch (kind) {
    case 'positive': return 'hsl(var(--success))';
    case 'negative': return 'hsl(var(--destructive))';
    case 'timeout': return 'hsl(var(--warning))';
    case 'button': return 'hsl(var(--primary))';
    default: return 'hsl(var(--border-visible))';
  }
}

// Classes estáticas (Tailwind JIT precisa das literais completas no fonte).
export function getHandleClass(kind: HandleKind): string {
  switch (kind) {
    case 'positive': return '!bg-success !border-success-foreground/30';
    case 'negative': return '!bg-destructive !border-destructive-foreground/30';
    case 'timeout': return '!bg-warning !border-warning-foreground/30';
    case 'button': return '!bg-primary !border-primary-foreground/30';
    default: return '';
  }
}
