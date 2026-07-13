/**
 * Fase 103: campos do card Informações + chaves de attributes_json reservadas
 * (não repetir em "Campos Personalizados").
 */

export const CONTACT_INFO_RESERVED_ATTR_KEYS = [
  'tags',
  'source',
  'company',
  'position',
  'website',
  'notes',
  'address',
  'cnpj_situacao',
  // chaves legadas / lookup se existirem soltas
  'logradouro',
  'municipio',
  'uf',
  'cep',
  'bairro',
  'numero',
] as const;

export type ContactInfoAttrs = Record<string, unknown> | null | undefined;

export interface ContactInfoSource {
  email?: string | null;
  phone?: string | null;
  cnpj?: string | null;
  omie_customer_code?: number | string | null;
  attributes_json?: ContactInfoAttrs;
}

export function attrString(attrs: ContactInfoAttrs, key: string): string | null {
  if (!attrs || typeof attrs !== 'object') return null;
  const v = attrs[key];
  if (v == null) return null;
  const s = String(v).trim();
  return s.length > 0 ? s : null;
}

/** Monta endereço legível a partir de address string ou peças soltas. */
export function formatContactAddress(attrs: ContactInfoAttrs): string | null {
  const full = attrString(attrs, 'address');
  if (full) return full;

  const logradouro = attrString(attrs, 'logradouro');
  const numero = attrString(attrs, 'numero');
  const bairro = attrString(attrs, 'bairro');
  const municipio = attrString(attrs, 'municipio');
  const uf = attrString(attrs, 'uf');
  const cep = attrString(attrs, 'cep');

  const parts: string[] = [];
  if (logradouro) {
    parts.push(numero ? `${logradouro}, ${numero}` : logradouro);
  }
  if (bairro) parts.push(bairro);
  if (municipio && uf) parts.push(`${municipio}/${uf}`);
  else if (municipio) parts.push(municipio);
  else if (uf) parts.push(uf);
  if (cep) parts.push(cep.length === 8 ? cep.replace(/^(\d{5})(\d{3})$/, '$1-$2') : cep);

  if (parts.length === 0) return null;
  return parts.join(' · ');
}

export function hasAnyContactInfo(source: ContactInfoSource): boolean {
  const attrs = source.attributes_json;
  if (source.email?.trim()) return true;
  if (source.phone?.trim()) return true;
  if (source.cnpj?.trim()) return true;
  if (source.omie_customer_code != null && String(source.omie_customer_code).trim() !== '') return true;
  if (attrString(attrs, 'company')) return true;
  if (attrString(attrs, 'position')) return true;
  if (attrString(attrs, 'website')) return true;
  if (attrString(attrs, 'notes')) return true;
  if (formatContactAddress(attrs)) return true;
  return false;
}

export function isReservedContactAttrKey(key: string): boolean {
  return (CONTACT_INFO_RESERVED_ATTR_KEYS as readonly string[]).includes(key);
}
