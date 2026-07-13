/**
 * CampaignAudienceCsvImport — upload de CSV para audiência customizada de campanha.
 * Fase 73-006.
 *
 * Fluxo: upload .csv -> parse (papaparse) -> preview + mapeamento de coluna de telefone
 *        -> extrair/normalizar phones -> callback onPhonesParsed(phones)
 *
 * Reusa:
 * - papaparse (já instalado, usado em ImportWizard.tsx)
 * - normalizePhoneE164 de @/lib/phone
 */
import { useState, useRef } from 'react';
import Papa from 'papaparse';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { Upload, AlertCircle, CheckCircle, X, FileText } from 'lucide-react';
import { normalizePhoneE164 } from '@/lib/phone';

interface CampaignAudienceCsvImportProps {
  onPhonesParsed: (phones: string[]) => void;
  onCancel?: () => void;
}

const PHONE_COLUMN_ALIASES = [
  'telefone', 'phone', 'fone', 'cel', 'celular', 'whatsapp', 'whats', 'zap',
  'numero', 'número', 'tel', 'contato', 'mobile', 'fono',
];

const LIMIT = 1000;

export function CampaignAudienceCsvImport({ onPhonesParsed, onCancel }: CampaignAudienceCsvImportProps) {
  const fileRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<'upload' | 'map' | 'result'>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [phoneColumn, setPhoneColumn] = useState<string>('');
  const [parseError, setParseError] = useState<string | null>(null);

  // preview result
  const [validPhones, setValidPhones] = useState<string[]>([]);
  const [skippedCount, setSkippedCount] = useState(0);

  const autoDetectPhoneColumn = (cols: string[]): string => {
    for (const alias of PHONE_COLUMN_ALIASES) {
      const found = cols.find((c) => c.toLowerCase().includes(alias));
      if (found) return found;
    }
    return cols[0] ?? '';
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setParseError(null);

    if (!f.name.endsWith('.csv') && f.type !== 'text/csv') {
      setParseError('Apenas arquivos CSV são aceitos.');
      return;
    }

    try {
      const text = await f.text();
      const result = Papa.parse<Record<string, string>>(text, {
        header: true,
        skipEmptyLines: true,
        delimitersToGuess: [',', ';', '\t'],
      });

      if (result.data.length === 0) {
        setParseError('O arquivo está vazio ou sem linhas válidas.');
        return;
      }

      const cols = Object.keys(result.data[0] || {});
      if (cols.length === 0) {
        setParseError('Não foi possível detectar colunas no arquivo.');
        return;
      }

      setFile(f);
      setColumns(cols);
      setRawRows(result.data);
      setPhoneColumn(autoDetectPhoneColumn(cols));
      setStep('map');
    } catch {
      setParseError('Não foi possível ler o arquivo. Verifique o formato CSV.');
    }
  };

  const handleConfirmMapping = () => {
    if (!phoneColumn) {
      setParseError('Selecione a coluna de telefone.');
      return;
    }

    const seen = new Set<string>();
    const valid: string[] = [];
    let skipped = 0;

    for (const row of rawRows) {
      const raw = row[phoneColumn] ?? '';
      const normalized = normalizePhoneE164(raw);
      if (!normalized) {
        skipped++;
        continue;
      }
      if (seen.has(normalized)) {
        skipped++;
        continue;
      }
      seen.add(normalized);
      valid.push(normalized);

      if (valid.length >= LIMIT) {
        skipped += rawRows.length - valid.length - skipped;
        break;
      }
    }

    setValidPhones(valid);
    setSkippedCount(skipped);
    setStep('result');
  };

  const handleApply = () => {
    onPhonesParsed(validPhones);
  };

  const handleReset = () => {
    setStep('upload');
    setFile(null);
    setColumns([]);
    setRawRows([]);
    setPhoneColumn('');
    setParseError(null);
    setValidPhones([]);
    setSkippedCount(0);
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <div className="space-y-4">
      {step === 'upload' && (
        <div className="space-y-3">
          <div
            className="border-2 border-dashed border-border rounded-lg p-8 text-center cursor-pointer hover:border-primary/50 transition-colors"
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="h-8 w-8 mx-auto mb-3 text-muted-foreground" />
            <p className="text-sm font-medium">Clique para selecionar um arquivo CSV</p>
            <p className="text-xs text-muted-foreground mt-1">
              Uma coluna deve conter os números de telefone
            </p>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={handleFileChange}
            />
          </div>

          {parseError && (
            <div className="flex items-center gap-2 p-3 bg-destructive/10 rounded-lg text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {parseError}
            </div>
          )}

          {onCancel && (
            <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
              Cancelar
            </Button>
          )}
        </div>
      )}

      {step === 'map' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <FileText className="h-4 w-4" />
            <span>{file?.name} — {rawRows.length} linhas detectadas</span>
          </div>

          <div className="space-y-2">
            <Label>Qual coluna contém o telefone / WhatsApp?</Label>
            <Select value={phoneColumn} onValueChange={setPhoneColumn}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione a coluna" />
              </SelectTrigger>
              <SelectContent>
                {columns.map((col) => (
                  <SelectItem key={col} value={col}>
                    {col}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Preview das primeiras linhas */}
          {phoneColumn && rawRows.length > 0 && (
            <Card>
              <CardContent className="pt-4 pb-3">
                <p className="text-xs text-muted-foreground mb-2">Prévia (primeiras 5 linhas):</p>
                <div className="space-y-1 font-mono text-xs">
                  {rawRows.slice(0, 5).map((row, i) => (
                    <div key={i} className="flex items-center gap-2 p-1.5 bg-muted rounded">
                      <span className="text-muted-foreground w-4">{i + 1}.</span>
                      <span>{row[phoneColumn] || '(vazio)'}</span>
                    </div>
                  ))}
                  {rawRows.length > 5 && (
                    <p className="text-muted-foreground pt-1">... e mais {rawRows.length - 5} linhas</p>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {parseError && (
            <div className="flex items-center gap-2 p-3 bg-destructive/10 rounded-lg text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {parseError}
            </div>
          )}

          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleReset}>
              <X className="h-4 w-4 mr-1" />
              Trocar arquivo
            </Button>
            <Button type="button" size="sm" onClick={handleConfirmMapping} disabled={!phoneColumn}>
              Confirmar mapeamento
            </Button>
          </div>
        </div>
      )}

      {step === 'result' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 p-3 bg-success/10 rounded-lg">
            <CheckCircle className="h-5 w-5 text-success shrink-0" />
            <div className="text-sm">
              <span className="font-medium">{validPhones.length}</span> números válidos encontrados
              {skippedCount > 0 && (
                <span className="text-muted-foreground ml-1">
                  ({skippedCount} ignorados: inválidos ou duplicados)
                </span>
              )}
              {validPhones.length >= LIMIT && (
                <span className="text-warning ml-1">
                  — limitado a {LIMIT} números
                </span>
              )}
            </div>
          </div>

          {/* Preview dos primeiros números */}
          {validPhones.length > 0 && (
            <div className="space-y-1 font-mono text-xs max-h-32 overflow-y-auto bg-muted rounded p-2">
              {validPhones.slice(0, 8).map((p, i) => (
                <div key={i} className="text-muted-foreground">{p}</div>
              ))}
              {validPhones.length > 8 && (
                <div className="text-muted-foreground">... e mais {validPhones.length - 8}</div>
              )}
            </div>
          )}

          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleReset}>
              Trocar arquivo
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleApply}
              disabled={validPhones.length === 0}
            >
              Usar estes {validPhones.length} números
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
