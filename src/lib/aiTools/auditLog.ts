/**
 * Types e schemas para o audit log de mudancas em ai_tools_crmecoup.
 *
 * Tabela backend: ai_tools_change_log_crmecoup (Fase 46-03).
 * Retencao: 90 dias via cron purge_ai_tools_change_log_cron().
 * RLS: somente super_admin le; writes so via trigger SECURITY DEFINER.
 *
 * Ref: Fase 47-03 UI47-03.
 */
import { z } from 'zod';

export const ChangeTypeSchema = z.enum(['insert', 'update', 'delete']);
export type ChangeType = z.infer<typeof ChangeTypeSchema>;

/**
 * Schema de uma row de ai_tools_change_log_crmecoup conforme retornada pelo
 * PostgREST. old_value/new_value sao snapshots JSONB da row em ai_tools.
 *
 * - INSERT: old_value=null, new_value=snapshot
 * - UPDATE: ambos preenchidos
 * - DELETE: old_value=snapshot, new_value=null
 */
export const AuditLogEntrySchema = z.object({
  id: z.string().uuid(),
  tool_id: z.string().uuid().nullable(),
  tool_name: z.string(),
  changed_by: z.string().uuid().nullable(),
  change_type: ChangeTypeSchema,
  old_value: z.record(z.any()).nullable(),
  new_value: z.record(z.any()).nullable(),
  changed_at: z.string(),
});

export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;

export interface AuditLogFilters {
  /** Filtra por nome exato da tool (eq). */
  toolName?: string;
  /** Filtra por tipo de mudanca (eq). */
  changeType?: ChangeType;
  /** ISO timestamp — changed_at >= fromDate. */
  fromDate?: string;
  /** ISO timestamp — changed_at <= toDate. */
  toDate?: string;
  /** Pagina (0-based). */
  page: number;
  /** Tamanho da pagina. */
  pageSize: number;
}

/**
 * Helper pra rotular cor da badge por tipo de mudanca.
 */
export function changeTypeBadgeClass(type: ChangeType): string {
  switch (type) {
    case 'insert':
      return 'bg-success/20 text-success border-success/40';
    case 'delete':
      return 'bg-destructive/20 text-destructive border-destructive/40';
    case 'update':
    default:
      return 'bg-warning/20 text-warning border-warning/40';
  }
}
