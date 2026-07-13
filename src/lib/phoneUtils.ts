/**
 * Utilitários para normalização e formatação de números de telefone brasileiros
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
  
  // Se não tem código do país, assumir que é número brasileiro
  if (cleanPhone.length >= 10) {
    return '55' + normalizeBrazilianNumber(cleanPhone);
  }
  
  // Se muito curto, retornar como está (pode ser internacional)
  return cleanPhone;
}

/**
 * Normaliza um número brasileiro (sem código do país) 
 * Lida com números com/sem o 9º dígito
 */
function normalizeBrazilianNumber(number: string): string {
  // Remove código do país se presente
  const clean = number.replace(/^55/, '');
  
  // Número deve ter 10 ou 11 dígitos (DDD + número)
  if (clean.length === 10) {
    // Número sem 9º dígito: 1199999999 -> 11999999999
    const ddd = clean.slice(0, 2);
    const phoneNumber = clean.slice(2);
    
    // Adicionar 9º dígito apenas para celulares (números que começam com 6, 7, 8, 9)
    if (phoneNumber.startsWith('6') || phoneNumber.startsWith('7') || 
        phoneNumber.startsWith('8') || phoneNumber.startsWith('9')) {
      return ddd + '9' + phoneNumber;
    }
    
    // Para telefones fixos, manter como está
    return clean;
  }
  
  if (clean.length === 11) {
    // Número já tem 11 dígitos, verificar se o 9º dígito está correto
    const ddd = clean.slice(0, 2);
    const ninthDigit = clean.slice(2, 3);
    const phoneNumber = clean.slice(3);
    
    // Se o 9º dígito é 9 e o número começa com 6,7,8,9 -> correto
    if (ninthDigit === '9' && (phoneNumber.startsWith('6') || phoneNumber.startsWith('7') || 
                               phoneNumber.startsWith('8') || phoneNumber.startsWith('9'))) {
      return clean;
    }
    
    // Se o 9º dígito não é 9, mas o número começa com 6,7,8,9 -> adicionar 9
    if (ninthDigit !== '9' && (ninthDigit === '6' || ninthDigit === '7' || 
                               ninthDigit === '8' || ninthDigit === '9')) {
      return ddd + '9' + ninthDigit + phoneNumber;
    }
    
    // Para outros casos, manter como está
    return clean;
  }
  
  // Para números com tamanhos diferentes, retornar como está
  return clean;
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

/** Interface minima para o builder de query Supabase (filter .in) */
interface SupabaseFilterBuilder {
  in: (column: string, values: string[]) => unknown;
}

/**
 * Busca um contato por telefone considerando todas as variações possíveis
 * Retorna a query Supabase para buscar o contato
 */
export function buildPhoneSearchQuery(supabaseQuery: SupabaseFilterBuilder, phone: string) {
  const variations = getPhoneVariations(phone);
  return supabaseQuery.in('phone', variations);
}

/**
 * Valida se um número de telefone brasileiro está em formato válido
 */
export function validateBrazilianPhone(phone: string): boolean {
  const normalized = normalizePhoneNumber(phone);
  
  // Deve começar com 55 e ter entre 12-13 dígitos
  if (!normalized.startsWith('55')) return false;
  if (normalized.length < 12 || normalized.length > 13) return false;
  
  const withoutCountry = normalized.slice(2);
  
  // DDD deve estar entre 11-99
  const ddd = parseInt(withoutCountry.slice(0, 2));
  if (ddd < 11 || ddd > 99) return false;
  
  return true;
}

/**
 * Formata um número para exibição
 */
export function formatPhoneForDisplay(phone: string): string {
  const normalized = normalizePhoneNumber(phone);
  
  if (normalized.startsWith('55')) {
    const withoutCountry = normalized.slice(2);
    if (withoutCountry.length === 11) {
      // Formato: +55 (11) 99999-9999
      const ddd = withoutCountry.slice(0, 2);
      const firstPart = withoutCountry.slice(2, 7);
      const secondPart = withoutCountry.slice(7);
      return `+55 (${ddd}) ${firstPart}-${secondPart}`;
    }
    if (withoutCountry.length === 10) {
      // Formato: +55 (11) 9999-9999
      const ddd = withoutCountry.slice(0, 2);
      const firstPart = withoutCountry.slice(2, 6);
      const secondPart = withoutCountry.slice(6);
      return `+55 (${ddd}) ${firstPart}-${secondPart}`;
    }
  }
  
  return phone;
}
