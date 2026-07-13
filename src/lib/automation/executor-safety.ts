// Fase 100-04 (INT-01 + INT-06): helpers PUROS (zero imports) extraídos do sandbox JS
// e do node webhook_http do executor. Fonte única entre src/lib e o espelho Deno
// (supabase/functions/_shared/executor-safety.ts) — motor-safety.parity.test.ts garante
// que os dois não divergem.
export interface DangerousPattern { re: RegExp; name: string }

// Os 10 patterns originais (defesa em profundidade do sandbox `new Function`) +
// 3 novos (INT-01): `this`/`Reflect`/`Proxy` fecham o vetor de escape via receiver
// implícito (`this.fetch`/`this.Deno`) e via `Reflect`/`Proxy` (acesso indireto a
// prototype chain / globalThis).
export const JS_DANGEROUS_PATTERNS: DangerousPattern[] = [
  // `constructor` por palavra inteira: pega DOT e BRACKET notation.
  // Fecha o bypass `[]['constructor']['constructor']('return this')()` que a regex
  // antiga (só `constructor.constructor` dot) deixava passar pro realm real.
  { re: /\bconstructor\b/, name: 'constructor access (Function-constructor escape, dot ou bracket)' },
  { re: /\bprototype\b/, name: 'prototype access' },
  { re: /\bFunction\s*\(/, name: 'Function constructor' },
  { re: /\beval\s*\(/, name: 'eval()' },
  { re: /__proto__/, name: '__proto__ (prototype pollution)' },
  { re: /globalThis/, name: 'globalThis (global access)' },
  { re: /\bimport\s*\(/, name: 'dynamic import()' },
  { re: /\brequire\s*\(/, name: 'require()' },
  { re: /\bprocess\b/, name: 'process global' },
  { re: /\bDeno\b/, name: 'Deno global' },
  { re: /\bthis\b/, name: 'this (INT-01: globalThis escape)' },
  { re: /\bReflect\b/, name: 'Reflect (INT-01)' },
  { re: /\bProxy\b/, name: 'Proxy (INT-01)' },
];

export function matchDangerousPattern(code: string): string | null {
  for (const { re, name } of JS_DANGEROUS_PATTERNS) if (re.test(code)) return name;
  return null;
}

// INT-01: "use strict" precisa ser a PRIMEIRA instrução do corpo da Function (directive
// prologue) pra realmente colocar o código em modo estrito. Antes, o `var <shadow> = undefined;`
// vinha ANTES do "use strict" — como não é mais a primeira statement, o engine trata a string
// como uma expressão qualquer (no-op), NÃO como diretiva. Em modo não-estrito, uma chamada
// simples `fn(input)` (sem receiver explícito) faz `this === globalThis` DENTRO da function —
// e como o shadowing (`var fetch = undefined`) só afeta o escopo LOCAL da function, `this.fetch`
// ainda aponta pro `fetch` real do globalThis (bypass do sandbox). Com "use strict" na
// primeira posição, `this === undefined` numa chamada sem receiver — `this.fetch` vira
// `TypeError: Cannot read properties of undefined`, inerte.
export function buildJsSandboxWrapper(code: string, deniedGlobals: string[]): string {
  const safeGlobalsDecl = `var ${deniedGlobals.join(' = undefined, ')} = undefined;`;
  return `"use strict";\n${safeGlobalsDecl}\nvar __r = (function(){ ${code}\n; if (typeof result !== 'undefined') return result; })();\nreturn __r;`;
}

// INT-06: webhook_http com body vazio NUNCA deve serializar o context inteiro (vaza
// variables/tokens/PII pro endpoint de destino). Body vazio/ausente → '{}' explícito.
export function resolveWebhookBody(rawBody: unknown, context: unknown, interpolate: (tpl: string, ctx: unknown) => string): string {
  if (rawBody != null && String(rawBody).trim() !== '') return interpolate(String(rawBody), context);
  return '{}';
}
