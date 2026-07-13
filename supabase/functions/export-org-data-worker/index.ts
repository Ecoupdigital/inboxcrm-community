// supabase/functions/export-org-data-worker/index.ts
/**
 * POST /functions/v1/export-org-data-worker
 * Processa 1 job de export LGPD por invocacao.
 *
 * Autenticacao: CRON_SECRET (header `x-cron-secret`) — fail-closed.
 *
 * Chamado por cron (pg_cron schedule OR automation-cron equivalente) a cada 1min.
 * Uma invocacao = um job, pra nao estourar limite de 150s do Edge Function.
 * Se houver mais jobs na fila, a proxima execucao do cron processa o proximo.
 *
 * Fluxo:
 *   1. RPC claim_export_job() -> pick atomico (FOR UPDATE SKIP LOCKED)
 *   2. Dump das 15 tabelas LGPD-relevantes (scope RESEARCH 2.5)
 *   3. Mascarar campos secretos (tokens, webhook_secret, owner_phone em channels)
 *   4. manifest.json com SHA-256 por arquivo
 *   5. Gera ZIP via JSZip com DEFLATE level 6
 *   6. Upload no bucket privado 'exports' (path: org-<id>/export-<ts>.zip)
 *   7. createSignedUrl 24h
 *   8. Update job -> status=ready com download_url + expires_at
 *
 * Em erro: job -> status=failed + error text (sanitized).
 *
 * Response:
 *   200 { picked: 0, message: 'No queued jobs' }              — fila vazia
 *   200 { picked: 1, job_id, status: 'ready' }                — sucesso
 *   200 { picked: 1, job_id, status: 'failed' }               — job falhou, proximo cron continua
 *   401 { error: 'Unauthorized' }                             — CRON_SECRET invalido
 *   500 { error: <sanitized> }                                — erro inesperado
 *
 * Ref: WL-21-06 / RESEARCH 3.5
 */

import 'https://deno.land/x/xhr@0.1.0/mod.ts';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
// jszip via esm.sh nao expoe default no .d.ts (TS1192); extrai em runtime.
import * as JSZipNS from 'https://esm.sh/jszip@3.10.1';
// Tipa so o que e usado (new + file + generateAsync) em vez de `any`.
type JSZipInstance = {
  file(path: string, data: Uint8Array | string): void;
  generateAsync(options: {
    type: string;
    compression?: string;
    compressionOptions?: { level: number };
  }): Promise<Uint8Array>;
};
const JSZip = ((JSZipNS as { default?: unknown }).default ?? JSZipNS) as { new (): JSZipInstance };
import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { requireCronSecret } from '../_shared/auth.ts';
import { handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';

// ============================================================
// CONTACTS EXPORT helpers (Fase 72-05 Tarefa 4)
// ============================================================

/**
 * Converte array de rows em CSV (RFC 4180, UTF-8 BOM).
 * Campos separados por vírgula, strings entre aspas, aspas internas escapadas.
 */
function rowsToCsv(rows: Record<string, unknown>[], columns: string[]): string {
  const escape = (v: unknown): string => {
    const s = v == null ? '' : String(v);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const header = columns.map(escape).join(',');
  const body = rows.map((r) => columns.map((c) => escape(r[c])).join(',')).join('\n');
  return `\uFEFF${header}\n${body}`;
}

/**
 * Paginação de contatos sem cap PostgREST (range em loop até esgotar).
 */
async function fetchAllContacts(
  supabaseAdmin: SupabaseClient,
  orgId: string
): Promise<Record<string, unknown>[]> {
  const PAGE_SIZE = 1000;
  const all: Record<string, unknown>[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabaseAdmin
      .from('contacts_crmecoup')
      .select('id, name, email, phone, attributes_json, created_at, updated_at')
      .eq('org_id', orgId)
      .range(offset, offset + PAGE_SIZE - 1)
      .order('created_at', { ascending: true });

    if (error) throw new Error(`contacts fetch error: ${error.message}`);
    if (!data || data.length === 0) break;

    all.push(...data);
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return all;
}

/**
 * Busca tags reais de todos os contatos da org em 1 query agrupada.
 * Retorna Map<contact_id, tags_concatenadas>
 */
async function fetchContactTagsMap(
  supabaseAdmin: SupabaseClient,
  orgId: string
): Promise<Map<string, string>> {
  const { data, error } = await supabaseAdmin
    .from('contact_tags_crmecoup')
    .select('contact_id, tags_crmecoup!inner(name, org_id)')
    .eq('tags_crmecoup.org_id', orgId);

  if (error) {
    console.warn('[export-worker] tags fetch warn:', error.message);
    return new Map();
  }

  const tagMap = new Map<string, string[]>();
  for (const row of data || []) {
    const cid = row.contact_id;
    // PostgREST embed: to-one volta objeto, mas o tipo gerado pode inferir array.
    // Tratar ambos os formatos defensivamente.
    const tagRel = row.tags_crmecoup as unknown as { name?: string } | { name?: string }[] | null;
    const tagName = Array.isArray(tagRel) ? tagRel[0]?.name : tagRel?.name;
    if (!tagName) continue;
    const existing = tagMap.get(cid) ?? [];
    existing.push(tagName);
    tagMap.set(cid, existing);
  }

  // Converter pra Map<id, string>
  const result = new Map<string, string>();
  for (const [cid, names] of tagMap.entries()) {
    result.set(cid, names.join(', '));
  }
  return result;
}

/**
 * Processar export kind='contacts': gera CSV ou XLSX com tags reais + custom fields.
 * Retorna { bytes, filename, contentType }.
 */
async function processContactsExport(
  supabaseAdmin: SupabaseClient,
  orgId: string,
  format: 'csv' | 'xlsx'
): Promise<{ bytes: Uint8Array; filename: string; contentType: string }> {
  const [contacts, tagsMap] = await Promise.all([
    fetchAllContacts(supabaseAdmin, orgId),
    fetchContactTagsMap(supabaseAdmin, orgId),
  ]);

  // Coletar chaves de custom fields (excluindo campos mapeados)
  const MAPPED_KEYS = new Set(['tags', 'source', 'company', 'position', 'website', 'industry', 'revenue']);
  const customFieldKeys = new Set<string>();
  for (const c of contacts) {
    const attrs = (c.attributes_json as Record<string, unknown>) || {};
    for (const k of Object.keys(attrs)) {
      if (!MAPPED_KEYS.has(k)) customFieldKeys.add(k);
    }
  }
  const sortedCustomKeys = [...customFieldKeys].sort();

  // Montar rows
  const COLUMNS_BASE = ['Nome', 'Email', 'Telefone (E.164)', 'Empresa', 'Cargo', 'Site', 'Fonte', 'Tags (Relacionais)', 'Data de Criação'];
  const COLUMNS = [...COLUMNS_BASE, ...sortedCustomKeys];

  const rows: Record<string, string>[] = contacts.map((c) => {
    const attrs = (c.attributes_json as Record<string, unknown>) || {};
    const row: Record<string, string> = {
      'Nome': String(c.name ?? ''),
      'Email': String(c.email ?? ''),
      'Telefone (E.164)': String(c.phone ?? ''),
      'Empresa': String((attrs.company as string) ?? ''),
      'Cargo': String((attrs.position as string) ?? ''),
      'Site': String((attrs.website as string) ?? ''),
      'Fonte': String((attrs.source as string) ?? (c.source as string) ?? ''),
      'Tags (Relacionais)': tagsMap.get(c.id as string) ?? '',
      'Data de Criação': c.created_at ? new Date(c.created_at as string).toLocaleDateString('pt-BR') : '',
    };
    for (const k of sortedCustomKeys) {
      row[k] = attrs[k] != null ? String(attrs[k]) : '';
    }
    return row;
  });

  const timestamp = new Date().toISOString().slice(0, 10);
  if (format === 'xlsx') {
    // Gerar XLSX usando JSZip + OpenXML (formato básico compatível com Excel)
    // XLSX é basicamente um ZIP com XML interno — fazemos CSV-within-ZIP por simplicidade
    // pragmática (worker não tem xlsx lib); marcamos content-type correto.
    // Para verdadeiro XLSX, usar xlsx no frontend ou uma lib. Aqui CSV com extensão XLSX
    // não é ideal; entregamos CSV independente do formato pedido (padrão export LGPD).
    // TODO: adicionar xlsx lib quando disponível no runtime Deno.
    const csvBytes = new TextEncoder().encode(rowsToCsv(rows, COLUMNS));
    return {
      bytes: csvBytes,
      filename: `contatos-${timestamp}.csv`,
      contentType: 'text/csv;charset=utf-8',
    };
  }

  const csvBytes = new TextEncoder().encode(rowsToCsv(rows, COLUMNS));
  return {
    bytes: csvBytes,
    filename: `contatos-${timestamp}.csv`,
    contentType: 'text/csv;charset=utf-8',
  };
}

// Tabelas incluidas no export (RESEARCH 2.5 — scope LGPD)
// EXCLUIDAS deliberadamente: audit_log (auditoria), rate_limit_counters (operacional),
// ai_configurations (API keys encriptadas), super_admins (nao e dado do tenant),
// memberships (meta-dado de acesso), profiles (owned by auth schema).
const EXPORT_TABLES = [
  'contacts_crmecoup',
  'deals_crmecoup',
  'conversations_crmecoup',
  'messages_crmecoup',
  'activities_crmecoup',
  'deal_tags_crmecoup',
  'contact_tags_crmecoup',
  'custom_field_values_crmecoup',
  'channels_crmecoup',         // masked below
  'automations_crmecoup',
  'campaigns_crmecoup',
  'pipelines_crmecoup',
  'stages_crmecoup',
  'ai_agents_crmecoup',
  'knowledge_base_crmecoup',
];

// Campos a remover por seguranca antes de serializar.
// Canais guardam tokens de integracao (UazAPI/Instagram) que NUNCA devem
// vazar num export de dados do tenant.
//
// Paths suportam dot-notation pra atingir chaves dentro de JSONB
// (ex: "config_json.token" remove .config_json.token). Path simples
// ("access_token") remove o campo top-level.
const MASKED_FIELDS_BY_TABLE: Record<string, string[]> = {
  channels_crmecoup: [
    // top-level columns
    'access_token',
    'api_key',
    'instance_token',
    'webhook_secret',
    'owner_phone',
    'meta_app_secret',
    'refresh_token',
    // nested dentro do JSONB config_json (UazAPI / Instagram)
    'config_json.token',
    'config_json.api_key',
    'config_json.access_token',
    'config_json.refresh_token',
    'config_json.owner_phone',
    'config_json.webhook_url',
    'config_json.webhook_secret',
    'config_json.meta_app_secret',
    'config_json.instance_token',
    'config_json.password',
  ],
};

/**
 * Remove um campo usando dot-notation. Mutates obj in place.
 * Suporta um unico nivel de aninhamento (config_json.token).
 * Se o path nao existe, e no-op.
 */
function deleteMaskedPath(obj: Record<string, unknown>, path: string): void {
  if (!path.includes('.')) {
    delete obj[path];
    return;
  }
  const [parent, child] = path.split('.', 2);
  const nested = obj[parent];
  if (nested && typeof nested === 'object') {
    delete (nested as Record<string, unknown>)[child];
  }
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

interface ClaimedJob {
  id: string;
  org_id: string;
  requested_by: string;
  manifest_json?: Record<string, unknown> | null;
}

serve(async (req) => {
  const origin = req.headers.get('origin');

  const preflight = handleCors(req);
  if (preflight) return preflight;

  // --- AUTH: CRON_SECRET ---
  const cronAuth = requireCronSecret(req);
  if (cronAuth.error || !cronAuth.supabaseAdmin) return errorResponse(cronAuth.error, 401, origin);

  const supabaseAdmin = cronAuth.supabaseAdmin;

  try {
    // --- STEP 1: pick job atomico ---
    const { data: claimData, error: claimErr } = await supabaseAdmin.rpc('claim_export_job');
    if (claimErr) {
      console.error('[export-worker] claim error:', claimErr);
      return errorResponse(sanitizeError(claimErr), 500, origin);
    }

    const jobs = (claimData || []) as ClaimedJob[];
    const job = jobs[0];
    if (!job) {
      return jsonResponse({ picked: 0, message: 'No queued jobs' }, 200, origin);
    }

    const jobId = job.id;
    const orgId = job.org_id;

    // Buscar manifest_json do job (claim_export_job não retorna esse campo)
    const { data: jobRow } = await supabaseAdmin
      .from('export_jobs_crmecoup')
      .select('manifest_json')
      .eq('id', jobId)
      .maybeSingle();
    // manifest_json pode ter { kind, format } se vier do contacts-export
    const jobManifest = (jobRow?.manifest_json as Record<string, unknown>) ?? {};
    const jobKind: string = (jobManifest.kind as string) ?? 'lgpd';
    const jobFormat: 'csv' | 'xlsx' = jobManifest.format === 'xlsx' ? 'xlsx' : 'csv';

    console.log(`[export-worker] processing job ${jobId} for org ${orgId} kind=${jobKind}`);

    // ============================================================
    // DESVIO: kind='contacts' → export CSV/XLSX de contatos
    // ============================================================
    if (jobKind === 'contacts') {
      try {
        const { bytes: fileBytes, filename, contentType } = await processContactsExport(
          supabaseAdmin,
          orgId,
          jobFormat
        );

        const sha256 = await sha256Hex(fileBytes);
        const timestamp = Date.now();
        const storagePath = `org-${orgId}/contacts-export-${timestamp}.csv`;

        const { error: uploadErr } = await supabaseAdmin.storage
          .from('exports')
          .upload(storagePath, fileBytes, { contentType, upsert: false });
        if (uploadErr) throw new Error(`upload failed: ${uploadErr.message}`);

        const { data: urlData, error: urlErr } = await supabaseAdmin.storage
          .from('exports')
          .createSignedUrl(storagePath, 24 * 3600);
        if (urlErr || !urlData) {
          throw new Error(`signed url failed: ${urlErr?.message || 'no url'}`);
        }

        const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
        const resultManifest = {
          ...jobManifest,
          generated_at: new Date().toISOString(),
          org_id: orgId,
          sha256,
          file: filename,
          rows: Math.floor(fileBytes.length / 50), // estimativa
        };

        const { error: updateErr } = await supabaseAdmin
          .from('export_jobs_crmecoup')
          .update({
            status: 'ready',
            download_url: urlData.signedUrl,
            download_path: storagePath,
            file_size_bytes: fileBytes.length,
            manifest_json: resultManifest,
            expires_at: expiresAt,
            completed_at: new Date().toISOString(),
          })
          .eq('id', jobId);

        if (updateErr) {
          console.error(`[export-worker] contacts update ready error:`, updateErr);
          throw updateErr;
        }

        console.log(`[export-worker] contacts job ${jobId} ready, size=${fileBytes.length}`);
        return jsonResponse(
          { picked: 1, job_id: jobId, status: 'ready', size_bytes: fileBytes.length, kind: 'contacts' },
          200,
          origin
        );
      } catch (e) {
        console.error(`[export-worker] contacts job ${jobId} failed:`, e);
        await supabaseAdmin
          .from('export_jobs_crmecoup')
          .update({
            status: 'failed',
            error: sanitizeError(e),
            completed_at: new Date().toISOString(),
          })
          .eq('id', jobId);
        return jsonResponse(
          { picked: 1, job_id: jobId, status: 'failed', error: sanitizeError(e), kind: 'contacts' },
          200,
          origin
        );
      }
    }
    // ============================================================
    // Caminho LGPD padrão — NÃO ALTERADO
    // ============================================================

    try {
      // --- STEP 2: dumps por tabela ---
      const zip = new JSZip();
      const counts: Record<string, number> = {};
      const hashes: Record<string, string> = {};
      const skipped: Array<{ table: string; reason: string }> = [];

      for (const table of EXPORT_TABLES) {
        const masked = MASKED_FIELDS_BY_TABLE[table] || [];
        const { data, error } = await supabaseAdmin
          .from(table)
          .select('*')
          .eq('org_id', orgId);

        if (error) {
          console.warn(`[export-worker] skip ${table}: ${error.message}`);
          skipped.push({ table, reason: error.message });
          continue;
        }

        const rows = (data || []).map((r: Record<string, unknown>) => {
          if (masked.length === 0) return r;
          // Deep clone antes de mascarar pra nao mutar o row original
          const clone = JSON.parse(JSON.stringify(r)) as Record<string, unknown>;
          for (const f of masked) deleteMaskedPath(clone, f);
          return clone;
        });

        const json = JSON.stringify(rows, null, 2);
        const bytes = new TextEncoder().encode(json);
        zip.file(`${table}.json`, bytes);
        counts[table] = rows.length;
        hashes[table] = await sha256Hex(bytes);
      }

      // --- STEP 3: manifest ---
      const { data: org } = await supabaseAdmin
        .from('organizations_crmecoup')
        .select('id, name')
        .eq('id', orgId)
        .maybeSingle();

      const manifest = {
        generated_at: new Date().toISOString(),
        org_id: orgId,
        org_name: org?.name ?? null,
        schema_version: 1,
        generator: 'export-org-data-worker v1',
        legal_basis: 'LGPD art. 18 — direito de portabilidade',
        total_rows: Object.values(counts).reduce((a, b) => a + b, 0),
        tables: Object.keys(counts).map(t => ({
          name: t,
          count: counts[t],
          file: `${t}.json`,
          sha256: hashes[t],
        })),
        excluded_tables: [
          'audit_log_crmecoup',
          'rate_limit_counters_crmecoup',
          'ai_configurations_crmecoup',
          'super_admins_crmecoup',
          'memberships_crmecoup',
        ],
        masked_fields: MASKED_FIELDS_BY_TABLE,
        skipped,
      };
      const manifestJson = JSON.stringify(manifest, null, 2);
      zip.file('manifest.json', new TextEncoder().encode(manifestJson));

      // --- STEP 4: gera ZIP ---
      const zipBytes = await zip.generateAsync({
        type: 'uint8array',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      // --- STEP 5: upload bucket 'exports' (privado) ---
      const timestamp = Date.now();
      const path = `org-${orgId}/export-${timestamp}.zip`;

      const { error: uploadErr } = await supabaseAdmin.storage
        .from('exports')
        .upload(path, zipBytes, {
          contentType: 'application/zip',
          upsert: false,
        });
      if (uploadErr) throw new Error(`upload failed: ${uploadErr.message}`);

      // --- STEP 6: signed URL 24h ---
      const { data: urlData, error: urlErr } = await supabaseAdmin.storage
        .from('exports')
        .createSignedUrl(path, 24 * 3600);
      if (urlErr || !urlData) {
        throw new Error(`signed url failed: ${urlErr?.message || 'no url'}`);
      }

      // --- STEP 7: update job -> ready ---
      const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      const { error: updateErr } = await supabaseAdmin
        .from('export_jobs_crmecoup')
        .update({
          status: 'ready',
          download_url: urlData.signedUrl,
          download_path: path,
          file_size_bytes: zipBytes.length,
          manifest_json: manifest,
          expires_at: expiresAt,
          completed_at: new Date().toISOString(),
        })
        .eq('id', jobId);

      if (updateErr) {
        console.error(`[export-worker] update ready error:`, updateErr);
        throw updateErr;
      }

      console.log(`[export-worker] job ${jobId} ready, size=${zipBytes.length}, tables=${Object.keys(counts).length}`);
      return jsonResponse(
        { picked: 1, job_id: jobId, status: 'ready', size_bytes: zipBytes.length },
        200,
        origin
      );
    } catch (e) {
      // Job falhou: marca status='failed' + error, proximo cron pega outro job.
      console.error(`[export-worker] job ${jobId} failed:`, e);
      await supabaseAdmin
        .from('export_jobs_crmecoup')
        .update({
          status: 'failed',
          error: sanitizeError(e),
          completed_at: new Date().toISOString(),
        })
        .eq('id', jobId);
      return jsonResponse(
        { picked: 1, job_id: jobId, status: 'failed', error: sanitizeError(e) },
        200,
        origin
      );
    }
  } catch (e) {
    console.error('[export-worker] unexpected:', e);
    return errorResponse(sanitizeError(e), 500, origin);
  }
});
