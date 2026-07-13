// Helper de export compartilhado. Extraído de Contacts.tsx (Fase 69-02).
// rowsToCsv é PURA (sem DOM) pra ser testável em node.

export type ExportRow = Record<string, string | number | null | undefined>;

/**
 * Serializa linhas em CSV pt-BR-safe.
 * Escape de , " \n; valor envolto em aspas quando necessário.
 */
export function rowsToCsv(rows: ExportRow[]): string {
  const headers = Object.keys(rows[0] || {});
  const escapeCell = (value: unknown): string => {
    const s = value?.toString() ?? '';
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  return [
    headers.join(','),
    ...rows.map((row) => headers.map((h) => escapeCell(row[h])).join(',')),
  ].join('\n');
}

/** Dispara download de um Blob no browser. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** Exporta CSV (com BOM utf-8, igual ao comportamento antigo do Contacts). */
export function exportToCsv(rows: ExportRow[], filename: string): void {
  const csv = rowsToCsv(rows);
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

/** Exporta XLSX (uma sheet, larguras auto cap 30). Dynamic import preserva code-splitting. */
export async function exportToXlsx(
  rows: ExportRow[],
  filename: string,
  sheetName = 'Dados'
): Promise<void> {
  const XLSX = await import('xlsx');
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  const maxWidth = 30;
  const columnWidths = Object.keys(rows[0] || {}).map((key) => ({
    wch: Math.min(
      Math.max(key.length, ...rows.map((r) => (r[key]?.toString() || '').length)),
      maxWidth
    ),
  }));
  worksheet['!cols'] = columnWidths;
  XLSX.writeFile(workbook, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}
