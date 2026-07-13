import { useState, useRef } from "react";
import Papa from "papaparse";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Loader2, Upload, FileText, AlertCircle } from "lucide-react";
import { useDeals } from "@/hooks/useDeals";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

interface Stage {
  id: string;
  name: string;
}

interface ContactRef {
  id: string;
  name?: string;
  email?: string;
  phone?: string;
}

interface DealImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: string;
  pipelineId: string;
  stages: Stage[];
  contacts: ContactRef[];
  onImported?: () => void;
}

interface ParsedRow {
  [key: string]: string;
}

interface MappedDeal {
  title: string;
  value: number | null;
  contact_id: string | null;
  stage_id: string;
  pipeline_id: string;
  org_id: string;
  _rowIndex: number;
  _contactRaw?: string;
  _stageRaw?: string;
  _error?: string;
}

export function DealImportDialog({
  open,
  onOpenChange,
  orgId,
  pipelineId,
  stages,
  contacts,
  onImported,
}: DealImportDialogProps) {
  const { createDeal } = useDeals();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [importData, setImportData] = useState<ParsedRow[]>([]);
  const [importPreview, setImportPreview] = useState<ParsedRow[]>([]);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [defaultStageId, setDefaultStageId] = useState<string>("");
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<{ created: number; failed: { row: number; reason: string }[] } | null>(null);

  const getCell = (row: ParsedRow, keys: string[]): string => {
    for (const k of keys) {
      if (row[k] !== undefined && row[k] !== "") return String(row[k]).trim();
    }
    return "";
  };

  const findContact = (raw: string): string | null => {
    if (!raw) return null;
    const lower = raw.toLowerCase();
    const match = contacts.find(
      (c) =>
        c.name?.toLowerCase() === lower ||
        c.email?.toLowerCase() === lower ||
        c.phone?.replace(/\D/g, "") === raw.replace(/\D/g, "")
    );
    return match?.id ?? null;
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFile(file);
    setReport(null);

    try {
      let parsedData: ParsedRow[] = [];

      if (file.name.endsWith(".csv") || file.type === "text/csv") {
        const text = await file.text();
        const result = Papa.parse<ParsedRow>(text, {
          header: true,
          skipEmptyLines: true,
          delimitersToGuess: [",", ";", "\t"],
        });
        parsedData = result.data;
      } else {
        const XLSX = await import("xlsx");
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: "array" });
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        parsedData = XLSX.utils.sheet_to_json(firstSheet, { raw: false }) as ParsedRow[];
      }

      setImportData(parsedData);
      setImportPreview(parsedData.slice(0, 5));

      toast({
        title: "Arquivo carregado",
        description: `${parsedData.length} linha(s) encontrada(s).`,
      });
    } catch (err) {
      toast({
        title: "Erro ao processar arquivo",
        description: "Verifique o formato do arquivo (CSV ou XLSX).",
        variant: "destructive",
      });
    }

    // Reset input so same file can be re-selected
    e.target.value = "";
  };

  const mapRow = (row: ParsedRow, index: number): MappedDeal => {
    const titleRaw = getCell(row, ["Título", "Title", "titulo", "title", "Nome", "nome"]);
    const valueRaw = getCell(row, ["Valor", "valor", "Value", "value"]);
    const contactRaw = getCell(row, ["Contato", "contato", "Contact", "contact"]);
    const stageRaw = getCell(row, ["Estágio", "Estagio", "Stage", "stage", "estagio", "estágio"]);

    const resolvedStageId =
      stageRaw
        ? stages.find((s) => s.name.toLowerCase() === stageRaw.toLowerCase())?.id ?? defaultStageId
        : defaultStageId;

    const parsedValue = valueRaw
      ? parseFloat(valueRaw.replace(",", ".").replace(/[^0-9.]/g, ""))
      : null;

    return {
      title: titleRaw,
      value: isNaN(parsedValue as number) ? null : parsedValue,
      contact_id: findContact(contactRaw),
      stage_id: resolvedStageId,
      pipeline_id: pipelineId,
      org_id: orgId,
      _rowIndex: index + 1,
      _contactRaw: contactRaw,
      _stageRaw: stageRaw,
    };
  };

  const handleImport = async () => {
    if (!importData.length || !defaultStageId) return;
    setImporting(true);
    setReport(null);

    const mapped = importData.map((row, i) => mapRow(row, i));
    const created: number[] = [];
    const failed: { row: number; reason: string }[] = [];

    // For rows that have a contact string but no match, create a minimal contact
    const ensureContact = async (deal: MappedDeal): Promise<string | null> => {
      if (deal.contact_id) return deal.contact_id;
      if (!deal._contactRaw) return null;

      try {
        const { data, error } = await supabase
          .from("contacts_crmecoup")
          .insert({ name: deal._contactRaw, org_id: orgId })
          .select("id")
          .single();
        if (error) throw error;
        return data.id;
      } catch {
        return null;
      }
    };

    const results = await Promise.allSettled(
      mapped.map(async (deal) => {
        if (!deal.title) throw new Error("Título obrigatório");
        if (!deal.stage_id) throw new Error("Estágio não encontrado");

        const contactId = await ensureContact(deal);

        await createDeal({
          title: deal.title,
          value: deal.value ?? undefined,
          contact_id: contactId ?? "",
          stage_id: deal.stage_id,
          pipeline_id: deal.pipeline_id,
          org_id: deal.org_id,
        });
      })
    );

    results.forEach((r, i) => {
      if (r.status === "fulfilled") {
        created.push(i);
      } else {
        failed.push({
          row: mapped[i]._rowIndex,
          reason: r.reason instanceof Error ? r.reason.message : "Erro desconhecido",
        });
      }
    });

    setReport({ created: created.length, failed });
    setImporting(false);

    toast({
      title: `Importação concluída`,
      description: `${created.length} criados, ${failed.length} falharam.`,
      variant: failed.length > 0 ? "destructive" : "default",
    });

    if (created.length > 0) {
      onImported?.();
    }
  };

  const handleClose = () => {
    if (!importing) {
      setImportData([]);
      setImportPreview([]);
      setImportFile(null);
      setReport(null);
      onOpenChange(false);
    }
  };

  const canImport = importData.length > 0 && !!defaultStageId && !importing;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent data-testid="deal-import-dialog" className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Upload className="w-5 h-5" />
            Importar Deals
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* File upload */}
          <div className="space-y-2">
            <Label>Arquivo CSV ou XLSX</Label>
            <label
              htmlFor="deal-import-file"
              className="flex flex-col items-center justify-center py-6 border-2 border-dashed border-border rounded-lg cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors"
            >
              {importFile ? (
                <div className="flex items-center gap-2 text-sm text-foreground">
                  <FileText className="w-4 h-4" />
                  <span>{importFile.name}</span>
                  <Badge variant="secondary">{importData.length} linhas</Badge>
                </div>
              ) : (
                <>
                  <Upload className="w-6 h-6 text-muted-foreground mb-1" />
                  <span className="text-sm text-muted-foreground">
                    Clique para selecionar CSV ou XLSX
                  </span>
                  <span className="text-xs text-muted-foreground mt-0.5">
                    Colunas esperadas: Título, Valor, Contato, Estágio
                  </span>
                </>
              )}
            </label>
            <input
              ref={fileInputRef}
              id="deal-import-file"
              type="file"
              accept=".csv,.xlsx"
              className="hidden"
              onChange={handleFileSelect}
            />
          </div>

          {/* Default stage */}
          {importData.length > 0 && (
            <div className="space-y-2">
              <Label htmlFor="default-stage">
                Estágio padrão <span className="text-destructive">*</span>
              </Label>
              <Select value={defaultStageId} onValueChange={setDefaultStageId}>
                <SelectTrigger id="default-stage" className="w-full">
                  <SelectValue placeholder="Selecione o estágio padrão" />
                </SelectTrigger>
                <SelectContent>
                  {stages.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Usado para linhas sem coluna "Estágio" ou quando o nome não bate.
              </p>
            </div>
          )}

          {/* Preview */}
          {importPreview.length > 0 && (
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">
                Prévia (primeiras {importPreview.length} linhas)
              </Label>
              <div className="border rounded-lg overflow-auto max-h-40">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      {Object.keys(importPreview[0]).slice(0, 5).map((col) => (
                        <th key={col} className="p-2 text-left font-medium text-muted-foreground truncate max-w-[100px]">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {importPreview.map((row, i) => (
                      <tr key={i} className="border-b last:border-0">
                        {Object.keys(importPreview[0]).slice(0, 5).map((col) => (
                          <td key={col} className="p-2 truncate max-w-[100px]">
                            {row[col] ?? ""}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Report */}
          {report && (
            <div className="rounded-lg border p-3 space-y-2">
              <div className="flex items-center gap-2 text-sm font-medium">
                {report.failed.length === 0 ? (
                  <span className="text-green-600">{report.created} deals criados com sucesso.</span>
                ) : (
                  <span>{report.created} criados, {report.failed.length} falharam.</span>
                )}
              </div>
              {report.failed.length > 0 && (
                <div className="space-y-1">
                  {report.failed.map((f) => (
                    <div key={f.row} className="flex items-start gap-1.5 text-xs text-destructive">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>Linha {f.row}: {f.reason}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={handleClose} disabled={importing}>
            {report ? "Fechar" : "Cancelar"}
          </Button>
          {!report && (
            <Button onClick={handleImport} disabled={!canImport}>
              {importing && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Importar {importData.length > 0 ? `(${importData.length})` : ""}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
