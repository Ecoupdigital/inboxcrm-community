// Fase 107-05: lógica pura de agrupamento de automações por group_name. Zero
// dependência de React/DOM/Supabase — localStorage fica fora (parse/serialize
// só manipulam o valor bruto, quem lê/grava é o componente).

export const UNGROUPED_KEY = '__ungrouped__';

/** Trim; string vazia/só espaços/null/undefined viram null (sem grupo). */
export function normalizeGroupName(input: string | null | undefined): string | null {
  if (input === null || input === undefined) return null;
  const trimmed = input.trim();
  return trimmed === '' ? null : trimmed;
}

/** Feature-detect da coluna: true se o 1º row carrega a chave 'group_name'
 * (select('*') do PostgREST devolve todas as colunas existentes; chave ausente
 * = migration não aplicada). Lista vazia = false (nada a agrupar). */
export function hasGroupColumn(rows: Array<Record<string, unknown>>): boolean {
  return rows.length > 0 && Object.prototype.hasOwnProperty.call(rows[0], 'group_name');
}

/** Nomes únicos não-nulos (após normalize), ordenados por localeCompare pt-BR
 * case-insensitive. Case-sensitive na identidade ('Vendas' != 'vendas'). */
export function distinctGroupNames<T extends { group_name?: string | null }>(items: T[]): string[] {
  const names = new Set<string>();
  for (const item of items) {
    const name = normalizeGroupName(item.group_name);
    if (name !== null) names.add(name);
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
}

/** Chave estável da seção: nome do grupo ou UNGROUPED_KEY para null. */
export function groupKey(name: string | null): string {
  return name === null ? UNGROUPED_KEY : name;
}

export interface AutomationGroupSection<T> {
  name: string | null; // null = "Sem grupo"
  key: string; // groupKey(name)
  items: T[];
}

/** Agrupa por normalizeGroupName(group_name). Seções nomeadas em ordem
 * alfabética pt-BR case-insensitive; seção null SEMPRE ao final e SÓ quando
 * tem itens. Ordem interna preservada (created_at desc vem do hook). */
export function groupAutomations<T extends { group_name?: string | null }>(
  items: T[]
): AutomationGroupSection<T>[] {
  const byName = new Map<string, T[]>();
  const ungrouped: T[] = [];

  for (const item of items) {
    const name = normalizeGroupName(item.group_name);
    if (name === null) {
      ungrouped.push(item);
      continue;
    }
    const bucket = byName.get(name);
    if (bucket) bucket.push(item);
    else byName.set(name, [item]);
  }

  const names = Array.from(byName.keys()).sort((a, b) =>
    a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })
  );

  const sections: AutomationGroupSection<T>[] = names.map((name) => ({
    name,
    key: groupKey(name),
    items: byName.get(name)!,
  }));

  if (ungrouped.length > 0) {
    sections.push({ name: null, key: UNGROUPED_KEY, items: ungrouped });
  }

  return sections;
}

/** Parse do localStorage: JSON array de strings -> Set. Qualquer valor
 * inválido (null, JSON quebrado, não-array) -> Set vazio, nunca throw. */
export function parseCollapsedGroups(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string'));
  } catch {
    return new Set();
  }
}

export function serializeCollapsedGroups(collapsed: Set<string>): string {
  return JSON.stringify(Array.from(collapsed));
}
