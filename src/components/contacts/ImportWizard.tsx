/**
 * ImportWizard — wizard multi-step para importacao de contatos
 * Steps: upload → map → options → preview → result
 * Roda sobre import_contacts_batch_v2 (strategy + dedup_key + rejected[])
 * Fase 72-03
 */
import { useState, useRef, useCallback } from "react";
import Papa from "papaparse";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import {
  Upload,
  FileText,
  ChevronRight,
  ChevronLeft,
  Check,
  Download,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { exportToCsv } from "@/lib/export";
import { normalizePhoneE164 } from "@/lib/phone";

// ============================================================
// Tipos
// ============================================================

type WizardStep = "upload" | "map" | "options" | "preview" | "result";

/** Campos do CRM que podem receber uma coluna do arquivo */
type CrmField =
  | "name"
  | "email"
  | "phone"
  | "company"
  | "position"
  | "tags"
  | "source";

const CRM_FIELD_LABELS: Record<CrmField, string> = {
  name: "Nome",
  email: "Email",
  phone: "Telefone / WhatsApp",
  company: "Empresa",
  position: "Cargo",
  tags: "Tags (separadas por vírgula)",
  source: "Fonte",
};

/** Aliases de coluna para auto-sugestão de mapeamento */
const FIELD_ALIASES: Record<CrmField, string[]> = {
  name: ["nome", "name", "cliente", "contato", "contact"],
  email: ["email", "e-mail", "e_mail", "mail"],
  phone: [
    "telefone",
    "phone",
    "fone",
    "cel",
    "celular",
    "whatsapp",
    "whats",
    "zap",
    "fono",
  ],
  company: ["empresa", "company", "negocio", "negócio", "negocio"],
  position: ["cargo", "position", "funcao", "função", "role"],
  tags: ["tags", "tag", "etiqueta", "categoria", "label"],
  source: ["fonte", "source", "origem", "canal"],
};

const IGNORE_VALUE = "__ignore__";
const CHUNK_SIZE = 200;

type Mapping = Record<CrmField, string | null>;

interface RejectedRow {
  rowIndex: number; // 0-based global
  reason: string;
  // dados originais para o relatório
  rawName?: string;
  rawEmail?: string;
  rawPhone?: string;
  rawCompany?: string;
  rawTags?: string;
}

interface ImportResult {
  inserted: number;
  updated: number;
  skipped: number;
  errors: number;
  rejected: RejectedRow[];
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: string;
  onImported?: () => void;
}

// ============================================================
// Auto-sugestão de mapeamento
// ============================================================

function autoSuggestMapping(fileColumns: string[]): Mapping {
  const mapping: Mapping = {
    name: null,
    email: null,
    phone: null,
    company: null,
    position: null,
    tags: null,
    source: null,
  };

  for (const field of Object.keys(mapping) as CrmField[]) {
    const aliases = FIELD_ALIASES[field];
    const matched = fileColumns.find((col) => {
      const normalized = col.toLowerCase().trim();
      return aliases.some((alias) => normalized === alias || normalized.includes(alias));
    });
    if (matched) {
      mapping[field] = matched;
    }
  }

  return mapping;
}

// ============================================================
// Helpers
// ============================================================

function chunk<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

function getCell(row: Record<string, string>, col: string | null): string {
  if (!col) return "";
  return String(row[col] ?? "").trim();
}

// ============================================================
// Step indicators
// ============================================================

const STEPS: { id: WizardStep; label: string }[] = [
  { id: "upload", label: "Arquivo" },
  { id: "map", label: "Mapear" },
  { id: "options", label: "Opções" },
  { id: "preview", label: "Preview" },
  { id: "result", label: "Resultado" },
];

function StepIndicator({
  current,
}: {
  current: WizardStep;
}) {
  const idx = STEPS.findIndex((s) => s.id === current);
  return (
    <div className="flex items-center gap-1 mb-6">
      {STEPS.map((step, i) => {
        const done = i < idx;
        const active = i === idx;
        return (
          <div key={step.id} className="flex items-center gap-1">
            <div
              className={[
                "flex items-center justify-center w-7 h-7 rounded-full text-xs font-semibold transition-colors",
                done
                  ? "bg-primary text-primary-foreground"
                  : active
                  ? "bg-primary/20 text-primary-accessible border border-primary"
                  : "bg-muted text-muted-foreground",
              ].join(" ")}
            >
              {done ? <Check className="w-3.5 h-3.5" /> : i + 1}
            </div>
            <span
              className={[
                "text-xs hidden sm:inline",
                active ? "text-foreground font-medium" : "text-muted-foreground",
              ].join(" ")}
            >
              {step.label}
            </span>
            {i < STEPS.length - 1 && (
              <div className="w-4 sm:w-8 h-px bg-border mx-1" />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ============================================================
// Componente principal
// ============================================================

export function ImportWizard({ open, onOpenChange, orgId, onImported }: Props) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- estado do wizard ---
  const [step, setStep] = useState<WizardStep>("upload");
  const [file, setFile] = useState<File | null>(null);
  const [fileColumns, setFileColumns] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Mapping>({
    name: null,
    email: null,
    phone: null,
    company: null,
    position: null,
    tags: null,
    source: null,
  });
  const [strategy, setStrategy] = useState<"skip" | "update" | "replace">("update");
  const [dedupKey, setDedupKey] = useState<"phone" | "email">("phone");
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  // --- reset completo ---
  const reset = useCallback(() => {
    setStep("upload");
    setFile(null);
    setFileColumns([]);
    setRawRows([]);
    setMapping({
      name: null,
      email: null,
      phone: null,
      company: null,
      position: null,
      tags: null,
      source: null,
    });
    setStrategy("update");
    setDedupKey("phone");
    setImporting(false);
    setResult(null);
    setParseError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  const handleClose = () => {
    reset();
    onOpenChange(false);
  };

  // ============================================================
  // STEP: upload
  // ============================================================

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setParseError(null);

    const validTypes = [
      "text/csv",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ];
    if (!validTypes.includes(f.type) && !f.name.endsWith(".csv") && !f.name.endsWith(".xlsx")) {
      setParseError("Por favor, selecione um arquivo CSV ou XLSX.");
      return;
    }

    try {
      let parsed: Record<string, string>[] = [];

      if (f.name.endsWith(".csv") || f.type === "text/csv") {
        const text = await f.text();
        const result = Papa.parse<Record<string, string>>(text, {
          header: true,
          skipEmptyLines: true,
          delimitersToGuess: [",", ";", "\t"],
        });
        parsed = result.data;
      } else {
        const XLSX = await import("xlsx");
        const buffer = await f.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: "array" });
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        parsed = XLSX.utils.sheet_to_json(firstSheet, { raw: false }) as Record<string, string>[];
      }

      if (parsed.length === 0) {
        setParseError("O arquivo está vazio ou sem linhas válidas.");
        return;
      }

      const columns = Object.keys(parsed[0] || {});
      if (columns.length === 0) {
        setParseError("Não foi possível detectar colunas no arquivo.");
        return;
      }

      setFile(f);
      setFileColumns(columns);
      setRawRows(parsed);
      setMapping(autoSuggestMapping(columns));
      setStep("map");
    } catch (err) {
      setParseError("Não foi possível ler o arquivo. Verifique o formato.");
    }
  };

  // ============================================================
  // STEP: map — constrói linhas para RPC
  // ============================================================

  function buildRows() {
    return rawRows.map((row, idx) => {
      const name = getCell(row, mapping.name) || null;
      const email = getCell(row, mapping.email) || null;
      const phone = getCell(row, mapping.phone) || null;
      const company = getCell(row, mapping.company) || null;
      const position = getCell(row, mapping.position) || null;
      const rawTags = mapping.tags ? getCell(row, mapping.tags) : "";
      const tags = rawTags
        ? rawTags.split(",").map((t) => t.trim()).filter(Boolean)
        : [];
      const source = mapping.source
        ? getCell(row, mapping.source) || "importacao"
        : "importacao";

      return {
        org_id: orgId,
        name,
        email,
        phone,
        attributes_json: { company, position, tags, source },
        _originalRowIndex: idx,
      };
    });
  }

  // ============================================================
  // STEP: preview — primeiras 5 linhas com phone normalizado
  // ============================================================

  function previewRows() {
    return rawRows.slice(0, 5).map((row) => {
      const rawPhone = getCell(row, mapping.phone);
      return {
        name: getCell(row, mapping.name) || "-",
        email: getCell(row, mapping.email) || "-",
        phone: rawPhone ? (normalizePhoneE164(rawPhone) ?? "-") : "-",
        company: getCell(row, mapping.company) || "-",
        tags: mapping.tags ? getCell(row, mapping.tags) || "-" : "-",
      };
    });
  }

  // ============================================================
  // handleImport — chama v2 com strategy + dedup_key
  // ============================================================

  const handleImport = async () => {
    if (!orgId) return;
    setImporting(true);

    try {
      const allBuilt = buildRows();

      // Separar linhas que serão enviadas das que o front filtra localmente
      const localRejects: RejectedRow[] = [];
      const toSend: typeof allBuilt = [];

      allBuilt.forEach((r) => {
        if (!r.name && !r.email && !r.phone) {
          localRejects.push({
            rowIndex: r._originalRowIndex,
            reason: "sem nome, email ou telefone",
            rawName: mapping.name ? getCell(rawRows[r._originalRowIndex], mapping.name) : "",
            rawEmail: mapping.email ? getCell(rawRows[r._originalRowIndex], mapping.email) : "",
            rawPhone: mapping.phone ? getCell(rawRows[r._originalRowIndex], mapping.phone) : "",
            rawCompany: mapping.company ? getCell(rawRows[r._originalRowIndex], mapping.company) : "",
            rawTags: mapping.tags ? getCell(rawRows[r._originalRowIndex], mapping.tags) : "",
          });
        } else {
          toSend.push(r);
        }
      });

      // Remover _originalRowIndex antes de enviar ao RPC
      const cleanForRpc = toSend.map(({ _originalRowIndex, ...rest }) => rest);

      let totalInserted = 0;
      let totalUpdated = 0;
      let totalSkipped = 0;
      let totalErrors = 0;
      const allRejected: RejectedRow[] = [];

      const batches = chunk(cleanForRpc, CHUNK_SIZE);
      const originalIndexBatches = chunk(
        toSend.map((r) => r._originalRowIndex),
        CHUNK_SIZE
      );

      for (let bi = 0; bi < batches.length; bi++) {
        const batch = batches[bi];
        const origIndices = originalIndexBatches[bi];

        const { data, error: rpcErr } = await supabase.rpc(
          "import_contacts_batch_v2",
          {
            rows: batch,
            p_strategy: strategy,
            p_dedup_key: dedupKey,
          }
        );

        if (rpcErr) {
          // Falha de RPC: registrar todas as linhas do batch como rejeitadas
          batch.forEach((_, i) => {
            allRejected.push({
              rowIndex: origIndices[i],
              reason: rpcErr.message,
              rawName: String(batch[i].name ?? ""),
              rawEmail: String(batch[i].email ?? ""),
              rawPhone: String(batch[i].phone ?? ""),
              rawCompany: String(batch[i].attributes_json?.company ?? ""),
              rawTags: Array.isArray(batch[i].attributes_json?.tags)
                ? (batch[i].attributes_json.tags as string[]).join(", ")
                : "",
            });
          });
          totalErrors += batch.length;
        } else if (data) {
          const result = data as {
            inserted?: number;
            updated?: number;
            skipped?: number;
            errors?: number;
            rejected?: Array<{ row_index: number; reason?: string }>;
          };
          totalInserted += result.inserted ?? 0;
          totalUpdated += result.updated ?? 0;
          totalSkipped += result.skipped ?? 0;
          totalErrors += result.errors ?? 0;

          // Mapear row_index do chunk de volta ao índice global
          if (Array.isArray(result.rejected)) {
            for (const rej of result.rejected) {
              const origIdx = origIndices[rej.row_index] ?? rej.row_index;
              const rawRow = rawRows[origIdx] ?? {};
              allRejected.push({
                rowIndex: origIdx,
                reason: rej.reason ?? "erro desconhecido",
                rawName: mapping.name ? getCell(rawRow, mapping.name) : "",
                rawEmail: mapping.email ? getCell(rawRow, mapping.email) : "",
                rawPhone: mapping.phone ? getCell(rawRow, mapping.phone) : "",
                rawCompany: mapping.company ? getCell(rawRow, mapping.company) : "",
                rawTags: mapping.tags ? getCell(rawRow, mapping.tags) : "",
              });
            }
          }
        }
      }

      // Combinar rejeitados locais + do RPC, ordenados por linha
      const combined = [...localRejects, ...allRejected].sort(
        (a, b) => a.rowIndex - b.rowIndex
      );

      queryClient.invalidateQueries({ queryKey: ["contacts"] });
      queryClient.invalidateQueries({ queryKey: ["contacts-search"] });

      setResult({
        inserted: totalInserted,
        updated: totalUpdated,
        skipped: totalSkipped,
        errors: totalErrors,
        rejected: combined,
      });

      onImported?.();
      setStep("result");
    } catch (err) {
      setResult({
        inserted: 0,
        updated: 0,
        skipped: 0,
        errors: rawRows.length,
        rejected: [
          {
            rowIndex: 0,
            reason: err instanceof Error ? err.message : "Erro inesperado",
          },
        ],
      });
      setStep("result");
    } finally {
      setImporting(false);
    }
  };

  // ============================================================
  // Download do relatório de rejeitadas
  // ============================================================

  const handleDownloadReport = () => {
    if (!result || result.rejected.length === 0) return;
    const date = new Date().toISOString().slice(0, 10);
    exportToCsv(
      result.rejected.map((r) => ({
        Linha: r.rowIndex + 1,
        Nome: r.rawName ?? "",
        Email: r.rawEmail ?? "",
        Telefone: r.rawPhone ?? "",
        Empresa: r.rawCompany ?? "",
        Tags: r.rawTags ?? "",
        Motivo: r.reason,
      })),
      `contatos_rejeitados_${date}`
    );
  };

  // ============================================================
  // Render por step
  // ============================================================

  function renderUpload() {
    return (
      <div className="space-y-4">
        <div
          className="border-2 border-dashed border-border rounded-lg p-8 text-center cursor-pointer hover:border-primary/50 transition-colors"
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => e.key === "Enter" && fileInputRef.current?.click()}
          tabIndex={0}
          role="button"
          aria-label="Selecionar arquivo CSV ou XLSX"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx"
            onChange={handleFileSelect}
            className="hidden"
          />
          <Upload className="w-10 h-10 mx-auto mb-3 text-muted-foreground" />
          <p className="text-sm font-medium mb-1">Clique para selecionar ou arraste aqui</p>
          <p className="text-xs text-muted-foreground">CSV ou XLSX. Colunas podem ter qualquer nome.</p>
        </div>
        {parseError && (
          <div className="flex items-start gap-2 p-3 bg-destructive/10 rounded-md text-destructive text-sm">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{parseError}</span>
          </div>
        )}
      </div>
    );
  }

  function renderMap() {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2 mb-2">
          <FileText className="w-4 h-4 text-muted-foreground" />
          <span className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{file?.name}</span> — {rawRows.length} linhas, {fileColumns.length} colunas
          </span>
        </div>

        <p className="text-sm text-muted-foreground">
          Para cada campo do CRM, escolha qual coluna do arquivo corresponde.
        </p>

        <div className="grid gap-3">
          {(Object.keys(mapping) as CrmField[]).map((field) => (
            <div key={field} className="grid grid-cols-2 gap-3 items-center">
              <Label className="text-sm font-medium">
                {CRM_FIELD_LABELS[field]}
                {(field === "name" || field === "phone" || field === "email") && (
                  <span className="text-muted-foreground font-normal"> (recomendado)</span>
                )}
              </Label>
              <Select
                value={mapping[field] ?? IGNORE_VALUE}
                onValueChange={(val) =>
                  setMapping((prev) => ({
                    ...prev,
                    [field]: val === IGNORE_VALUE ? null : val,
                  }))
                }
              >
                <SelectTrigger className="h-8 text-sm">
                  <SelectValue placeholder="— ignorar —" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={IGNORE_VALUE}>— ignorar —</SelectItem>
                  {fileColumns.map((col) => (
                    <SelectItem key={col} value={col}>
                      {col}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>

        <p className="text-xs text-muted-foreground">
          Pelo menos um campo identificador (nome, email ou telefone) precisa estar mapeado para importar.
        </p>
      </div>
    );
  }

  function renderOptions() {
    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <Label className="text-sm font-medium">Estratégia para duplicados</Label>
          <Select
            value={strategy}
            onValueChange={(val) => setStrategy(val as typeof strategy)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="skip">
                <span className="font-medium">Pular</span>
                <span className="text-muted-foreground text-xs ml-2">— manter o contato existente sem alterações</span>
              </SelectItem>
              <SelectItem value="update">
                <span className="font-medium">Atualizar</span>
                <span className="text-muted-foreground text-xs ml-2">— mesclar: preencher campos vazios</span>
              </SelectItem>
              <SelectItem value="replace">
                <span className="font-medium">Substituir</span>
                <span className="text-muted-foreground text-xs ml-2">— sobrescrever todos os campos</span>
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label className="text-sm font-medium">Chave de identificação de duplicados</Label>
          <Select
            value={dedupKey}
            onValueChange={(val) => setDedupKey(val as typeof dedupKey)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="phone">Telefone (E.164 normalizado)</SelectItem>
              <SelectItem value="email">Email (case-insensitive)</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Se dois contatos tiverem o mesmo {dedupKey === "phone" ? "telefone" : "email"}, a estratégia acima se aplica.
          </p>
        </div>
      </div>
    );
  }

  function renderPreview() {
    const rows = previewRows();
    const built = buildRows();
    const toSendCount = built.filter((r) => r.name || r.email || r.phone).length;
    const filteredCount = built.length - toSendCount;

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Badge variant="secondary">{rawRows.length} linhas totais</Badge>
          <Badge variant="default">{toSendCount} serão importadas</Badge>
          {filteredCount > 0 && (
            <Badge variant="destructive">
              {filteredCount} sem identificador (serão ignoradas)
            </Badge>
          )}
        </div>

        <div>
          <p className="text-sm text-muted-foreground mb-2">
            Primeiras {rows.length} linhas com mapeamento aplicado:
          </p>
          <div className="border rounded-md overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted">
                <tr>
                  {["Nome", "Email", "Telefone (E.164)", "Empresa", "Tags"].map(
                    (h) => (
                      <th key={h} className="px-3 py-2 text-left font-medium whitespace-nowrap">
                        {h}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i} className="border-t">
                    <td className="px-3 py-1.5 max-w-[120px] truncate">{row.name}</td>
                    <td className="px-3 py-1.5 max-w-[140px] truncate">{row.email}</td>
                    <td className="px-3 py-1.5 font-mono">{row.phone}</td>
                    <td className="px-3 py-1.5 max-w-[100px] truncate">{row.company}</td>
                    <td className="px-3 py-1.5 max-w-[100px] truncate">{row.tags}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rawRows.length > 5 && (
            <p className="text-xs text-muted-foreground text-center mt-1">
              ... e mais {rawRows.length - 5} linha(s)
            </p>
          )}
        </div>
      </div>
    );
  }

  function renderResult() {
    if (!result) return null;
    const hasRejected = result.rejected.length > 0;

    return (
      <div className="space-y-5">
        {/* Resumo */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Novos", value: result.inserted, variant: "default" },
            { label: "Atualizados", value: result.updated, variant: "secondary" },
            { label: "Ignorados", value: result.skipped, variant: "outline" },
            { label: "Rejeitados", value: result.rejected.length, variant: result.rejected.length > 0 ? "destructive" : "outline" },
          ].map((s) => (
            <Card key={s.label}>
              <CardContent className="p-3 text-center">
                <p className="text-2xl font-bold tabular-nums">{s.value}</p>
                <p className="text-xs text-muted-foreground">{s.label}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Relatório de rejeições */}
        {hasRejected && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-destructive">
                {result.rejected.length} linha(s) não importada(s)
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadReport}
                className="h-7 text-xs gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Baixar rejeitadas (CSV)
              </Button>
            </div>

            <div className="border rounded-md overflow-x-auto max-h-48">
              <table className="w-full text-xs">
                <thead className="bg-muted sticky top-0">
                  <tr>
                    {["Linha", "Nome", "Email", "Telefone", "Motivo"].map((h) => (
                      <th key={h} className="px-3 py-2 text-left font-medium whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rejected.map((r) => (
                    <tr key={r.rowIndex} className="border-t">
                      <td className="px-3 py-1.5 tabular-nums">{r.rowIndex + 1}</td>
                      <td className="px-3 py-1.5 max-w-[100px] truncate">{r.rawName || "-"}</td>
                      <td className="px-3 py-1.5 max-w-[120px] truncate">{r.rawEmail || "-"}</td>
                      <td className="px-3 py-1.5 font-mono">{r.rawPhone || "-"}</td>
                      <td className="px-3 py-1.5 text-destructive">{r.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-xs text-muted-foreground">
              Corrija as linhas rejeitadas e reimporte somente elas usando estratégia "Substituir".
            </p>
          </div>
        )}

        {!hasRejected && (
          <div className="flex items-center gap-2 p-3 bg-green-500/10 rounded-md text-green-700 dark:text-green-400 text-sm">
            <Check className="w-4 h-4 shrink-0" />
            <span>Todas as linhas foram importadas com sucesso.</span>
          </div>
        )}
      </div>
    );
  }

  // ============================================================
  // Controles de navegação
  // ============================================================

  const hasMinimumMapping =
    mapping.name !== null || mapping.email !== null || mapping.phone !== null;

  function renderNav() {
    if (step === "upload") return null;
    if (step === "result") {
      return (
        <div className="flex justify-end pt-4 border-t">
          <Button onClick={handleClose}>Concluir</Button>
        </div>
      );
    }

    const stepOrder: WizardStep[] = ["upload", "map", "options", "preview", "result"];
    const idx = stepOrder.indexOf(step);
    const isLast = step === "preview";

    return (
      <div className="flex items-center justify-between pt-4 border-t">
        <Button
          variant="ghost"
          onClick={() => setStep(stepOrder[idx - 1])}
          disabled={importing}
        >
          <ChevronLeft className="w-4 h-4 mr-1" />
          Voltar
        </Button>

        {isLast ? (
          <Button onClick={handleImport} disabled={importing}>
            {importing ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Importando...
              </>
            ) : (
              <>
                Importar {buildRows().filter((r) => r.name || r.email || r.phone).length} contato(s)
                <ChevronRight className="w-4 h-4 ml-1" />
              </>
            )}
          </Button>
        ) : (
          <Button
            onClick={() => setStep(stepOrder[idx + 1])}
            disabled={step === "map" && !hasMinimumMapping}
          >
            Próximo
            <ChevronRight className="w-4 h-4 ml-1" />
          </Button>
        )}
      </div>
    );
  }

  // ============================================================
  // Render
  // ============================================================

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) handleClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importar Contatos</DialogTitle>
          <DialogDescription>
            Importe contatos de um CSV ou XLSX com mapeamento de colunas personalizado.
          </DialogDescription>
        </DialogHeader>

        <div className="py-2">
          {step !== "upload" && <StepIndicator current={step} />}

          {step === "upload" && renderUpload()}
          {step === "map" && renderMap()}
          {step === "options" && renderOptions()}
          {step === "preview" && renderPreview()}
          {step === "result" && renderResult()}

          {renderNav()}
        </div>
      </DialogContent>
    </Dialog>
  );
}
