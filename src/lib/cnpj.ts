/** Fase 92-05: utilitários puros de CNPJ (validação cadastral clausula 01.d). */

/** Remove tudo que não é dígito; retorna null se não sobrarem exatamente 14. */
export function normalizeCnpj(input: string): string | null {
  const digits = (input || '').replace(/\D/g, '');
  return digits.length === 14 ? digits : null;
}

/** Valida os 2 dígitos verificadores (algoritmo oficial, pesos 5..2,9..2 e 6..2,9..2). */
export function isValidCnpj(input: string): boolean {
  const cnpj = normalizeCnpj(input);
  if (!cnpj) return false;
  if (/^(\d)\1{13}$/.test(cnpj)) return false; // 14 dígitos iguais
  const calc = (base: string, weights: number[]) => {
    const sum = base.split('').reduce((acc, d, i) => acc + Number(d) * weights[i], 0);
    const mod = sum % 11;
    return mod < 2 ? 0 : 11 - mod;
  };
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d1 = calc(cnpj.slice(0, 12), w1);
  const d2 = calc(cnpj.slice(0, 13), w2);
  return d1 === Number(cnpj[12]) && d2 === Number(cnpj[13]);
}

/** 04252011000110 -> 04.252.011/0001-10 */
export function formatCnpj(input: string): string {
  const cnpj = normalizeCnpj(input);
  if (!cnpj) return input;
  return cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}
