/**
 * Fonte única de telefone BR (Fase 104-05), extraída da versão corrigida do
 * uazapi-webhook (PR #343). Consumidores legados foram migrados pra esta fonte
 * na Onda 6a (a antiga cópia com 55-prepend cego em supabase/functions foi removida;
 * `normalizePhoneNumberBR` de conversation-helpers.ts permanece só pros formatos de
 * conversation_key, ver docstring lá). NÃO editar uazapi-webhook aqui.
 */

/**
 * Utilitários para normalização e formatação de números de telefone brasileiros
 * Versão para Supabase Functions (Deno)
 * Resolve problemas com números com/sem o 9º dígito
 */

/**
 * Normaliza um número de telefone brasileiro para o formato padrão E.164
 * Lida automaticamente com números com/sem o 9º dígito
 */
export function normalizePhoneNumber(phone: string): string {
  // Remove todos os caracteres não numéricos
  const cleanPhone = phone.replace(/\D/g, '');

  // Se já tem código do país (55), trabalhar com ele
  if (cleanPhone.startsWith('55')) {
    const withoutCountryCode = cleanPhone.slice(2);
    return '55' + normalizeBrazilianNumber(withoutCountryCode);
  }

  // Sem código de país explícito: só prefixar 55 quando o número é um LOCAL
  // brasileiro plausível. Um número internacional que já traz o DDI (ex: Espanha
  // 34XXXXXXXXX, 11 dígitos) NÃO pode receber 55 na frente — viraria um número BR
  // inexistente e o envio (uazapi-send) falharia silenciosamente. Os jids do
  // WhatsApp já chegam em E.164-sem-"+", então preservamos internacionais.
  //   - 11 dígitos com 9º dígito de celular:  DDD(2) + 9 + 8 dígitos → /^\d{2}9\d{8}$/
  //   - 10 dígitos (DDD + fixo de 8 dígitos):  /^\d{10}$/
  if (/^\d{2}9\d{8}$/.test(cleanPhone) || /^\d{10}$/.test(cleanPhone)) {
    return '55' + normalizeBrazilianNumber(cleanPhone);
  }

  // Caso contrário: já é um número internacional completo (ou curto demais). Preserva.
  return cleanPhone;
}

/**
 * Normaliza um número brasileiro (sem código do país)
 * Lida com números com/sem o 9º dígito
 */
export function normalizeBrazilianNumber(number: string): string {
  // Preserva o número como vem do WhatsApp. NÃO adiciona 9° dígito automaticamente.
  //
  // Histórico (BUG-001): antes adicionávamos 9° dígito em qualquer celular de 10 dígitos
  // iniciando com 6/7/8/9. Mas muitos números legados (pré-2012) usam WhatsApp sem
  // o 9° dígito. Adicionar criava um número inexistente (ex: 555195877046 → 5551995877046),
  // o que gerava contatos duplicados + falha de envio via UazAPI.
  //
  // O WhatsApp/UazAPI aceitam ambos os formatos — confiamos no formato que chega.
  // Para busca tolerante (mesmo lead com/sem 9° dígito), ver getPhoneVariations().
  return number.replace(/^55/, '');
}

/**
 * Gera variações possíveis de um número de telefone para busca
 * Útil para encontrar contatos existentes mesmo com formatações diferentes
 */
export function getPhoneVariations(phone: string): string[] {
  const normalized = normalizePhoneNumber(phone);
  const variations = [normalized];

  // Se tem código do país, adicionar versão sem
  if (normalized.startsWith('55')) {
    const withoutCountry = normalized.slice(2);
    variations.push(withoutCountry);

    // Se tem 11 dígitos (com 9º dígito), adicionar versão sem o 9º dígito
    if (withoutCountry.length === 11) {
      const ddd = withoutCountry.slice(0, 2);
      const phoneNumber = withoutCountry.slice(3); // Remove o 9º dígito
      const withoutNinth = ddd + phoneNumber;
      variations.push('55' + withoutNinth);
      variations.push(withoutNinth);
    }

    // Se tem 10 dígitos (sem 9º dígito), adicionar versão com o 9º dígito
    if (withoutCountry.length === 10) {
      const ddd = withoutCountry.slice(0, 2);
      const phoneNumber = withoutCountry.slice(2);

      // Adicionar 9º dígito para celulares
      if (phoneNumber.startsWith('6') || phoneNumber.startsWith('7') ||
          phoneNumber.startsWith('8') || phoneNumber.startsWith('9')) {
        const withNinth = ddd + '9' + phoneNumber;
        variations.push('55' + withNinth);
        variations.push(withNinth);
      }
    }
  }

  // Remover duplicatas
  return [...new Set(variations)];
}

export interface ParsedPhone {
  e164: string;
  is_br: boolean;
  ddd: string | null;
  local: string | null;
  has_ninth_digit: boolean;
  variations: string[];
}

export function parsePhone(raw: string | null | undefined): ParsedPhone {
  const e164 = raw ? normalizePhoneNumber(String(raw)) : '';
  const empty = { is_br: false, ddd: null, local: null, has_ninth_digit: false } as const;
  if (!e164 || e164.length < 8) return { e164, ...empty, variations: e164 ? getPhoneVariations(e164) : [] };
  const isBr = e164.startsWith('55') && (e164.length === 12 || e164.length === 13);
  if (!isBr) return { e164, ...empty, variations: getPhoneVariations(e164) };
  const local = e164.slice(4);
  return { e164, is_br: true, ddd: e164.slice(2, 4), local, has_ninth_digit: local.length === 9 && local.startsWith('9'), variations: getPhoneVariations(e164) };
}
