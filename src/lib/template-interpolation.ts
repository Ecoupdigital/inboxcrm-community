export type TemplateContext = Record<string, unknown>;

/** Contato mínimo aceito por buildContactContext (campos podem faltar). */
export interface ContactLike {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  /** Campos personalizados (empresa, cargo, etc.). */
  attributes?: Record<string, unknown> | null;
}

/**
 * Variáveis oferecidas no seletor de templates (ECO-122). Fonte única: o picker
 * mostra exatamente estas chaves e buildContactContext garante que todas resolvem
 * no envio. Coincide com o detector de variáveis (extractVariables).
 */
export const TEMPLATE_VARIABLES: { key: string; label: string }[] = [
  { key: 'nome', label: 'Nome' },
  { key: 'primeiro_nome', label: 'Primeiro nome' },
  { key: 'empresa', label: 'Empresa' },
  { key: 'telefone', label: 'Telefone' },
  { key: 'email', label: 'E-mail' },
];

/** Pega só o primeiro nome ("João" de "João Carlos da Silva"). Vazio se ausente. */
export function firstName(full?: string | null): string {
  if (!full) return '';
  return String(full).trim().split(/\s+/)[0] ?? '';
}

/**
 * ECO-122: monta o contexto de interpolação a partir de um contato, resolvendo
 * tanto os aliases pt-BR ({{nome}}, {{telefone}}, {{empresa}}) quanto a nova
 * {{primeiro_nome}} e o dot-path legado ({{contact.name}}). Campos personalizados
 * passam direto ({{cargo}} etc.). Fonte única usada pelo composer e respostas rápidas.
 */
export function buildContactContext(contact: ContactLike | null | undefined): TemplateContext {
  const c = contact ?? {};
  const name = c.name ?? '';
  const phone = c.phone ?? '';
  const email = c.email ?? '';
  const attrs = (c.attributes ?? {}) as Record<string, unknown>;
  const empresa = attrs['empresa'] ?? attrs['company'] ?? '';
  return {
    // campos personalizados primeiro; os fixos abaixo têm prioridade
    ...attrs,
    // dot-path legado
    contact: { name, phone, email },
    // aliases pt-BR + EN
    nome: name,
    name,
    primeiro_nome: firstName(name),
    telefone: phone,
    phone,
    email,
    empresa,
    company: empresa,
  };
}

/** Fase 75-04: extrai variáveis {{a}} e {{a.b.c}} (dot-path), com whitespace opcional. */
export function extractVariables(content: string): string[] {
  const matches = content.match(/\{\{\s*([\w.]+)\s*\}\}/g);
  if (!matches) return [];
  return [...new Set(matches.map((m) => m.replace(/\{\{\s*|\s*\}\}/g, '')))];
}

/** Resolve um path 'a.b.c' dentro de um objeto. Retorna undefined se ausente. */
function resolvePath(obj: TemplateContext, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc != null && typeof acc === 'object') return (acc as Record<string, unknown>)[key];
    return undefined;
  }, obj);
}

/**
 * Substitui {{path}} pelos valores do context. Variável ausente vira '' (não deixa o token cru),
 * salvo opts.keepMissing = true (mantém o token original — útil para debug).
 */
export function interpolateTemplate(
  content: string,
  context: TemplateContext,
  opts: { keepMissing?: boolean } = {},
): string {
  return content.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (full, path: string) => {
    const v = resolvePath(context, path);
    if (v == null) return opts.keepMissing ? full : '';
    return String(v);
  });
}
