import { useState, useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Plus, Trash2, Package, Loader2, Tag, AlertTriangle } from "lucide-react";
import { useDealProducts, type DealProduct } from "@/hooks/useDealProducts";
import { useProducts, type Product } from "@/hooks/useProducts";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { ProductCombobox } from "@/components/crm/ProductCombobox";

// deal_products_crmecoup e deals_crmecoup ainda não estão nos tipos gerados, usar helper pontual
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as { from: (t: string) => any };

interface DealProductsSectionProps {
  dealId: string | null;
  dealValue: number | null;
  onValueChange: (value: number) => void;
  disabled?: boolean;
}

export function DealProductsSection({
  dealId,
  dealValue,
  onValueChange,
  disabled = false,
}: DealProductsSectionProps) {
  const { items, loading, addItem, updateItem, removeItem } = useDealProducts(dealId);
  const { products, loading: productsLoading } = useProducts();
    const { toast } = useToast();

  // discount/addition/freight persistidos em deals_crmecoup desde migration 20260613191001
  const [discount, setDiscount] = useState(0);
  const [addition, setAddition] = useState(0);
  const [freight, setFreight] = useState(0);
  const [adjustmentsLoading, setAdjustmentsLoading] = useState(false);

  // Carregar ajustes do deal no mount / quando dealId muda
  useEffect(() => {
    if (!dealId) return;
    let cancelled = false;
    const load = async () => {
      setAdjustmentsLoading(true);
      try {
        const { data } = await db
          .from('deals_crmecoup')
          .select('discount, addition, freight')
          .eq('id', dealId)
          .single();
        if (!cancelled && data) {
          setDiscount(data.discount ?? 0);
          setAddition(data.addition ?? 0);
          setFreight(data.freight ?? 0);
        }
      } catch {
        // não fatal, padrão zero já é correto
      } finally {
        if (!cancelled) setAdjustmentsLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [dealId]);

  // Persistir ajuste individual no onBlur
  const saveAdjustment = useCallback(async (field: 'discount' | 'addition' | 'freight', value: number) => {
    if (!dealId) return;
    try {
      await db
        .from('deals_crmecoup')
        .update({ [field]: value })
        .eq('id', dealId);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Erro ao salvar ajuste",
        description: err instanceof Error ? err.message : "Tente novamente.",
      });
    }
  }, [dealId, toast]);

  // Estado local para edição em andamento (pré-onBlur)
  const [localEdits, setLocalEdits] = useState<Record<string, { name?: string; quantity?: number; unitPrice?: number }>>({});

  // Flush de edições pendentes ao desmontar (fechar o sheet ou trocar de aba).
  // O navegador NÃO dispara blur quando o input é removido do DOM, então o
  // onBlur sozinho perde o último campo digitado (causa do "produto não fica
  // salvo": o usuário digita o nome e fecha sem sair do campo). O ref segura a
  // referência viva de localEdits para a limpeza do efeito poder persistir.
  const localEditsRef = useRef(localEdits);
  localEditsRef.current = localEdits;

  useEffect(() => {
    return () => {
      const edits = localEditsRef.current;
      for (const [id, fields] of Object.entries(edits)) {
        const patch: Record<string, string | number> = {};
        if (fields.name !== undefined) patch.name = fields.name;
        if (fields.quantity !== undefined) patch.quantity = fields.quantity;
        if (fields.unitPrice !== undefined) patch.unit_price = fields.unitPrice;
        if (Object.keys(patch).length === 0) continue;
        // fire-and-forget: o componente está desmontando, não atualizar estado.
        // RLS escopa por org no próprio policy; o id (PK) basta no filtro.
        db.from('deal_products_crmecoup').update(patch).eq('id', id).then(
          () => {},
          () => {}
        );
      }
    };
  }, []);

  const addProduct = async () => {
    if (!dealId) return;
    try {
      await addItem({ name: "", quantity: 1, unit_price: 0, position: items.length });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Erro ao adicionar produto",
        description: err instanceof Error ? err.message : "Tente novamente.",
      });
    }
  };

  // Caminho primário: selecionar produto do catálogo (products_crmecoup) via
  // combobox. Preenche product_id/name/unit_price já vinculados; quantidade
  // e valor continuam editáveis depois via os mesmos campos inline.
  const addFromCatalog = async (product: Product) => {
    if (!dealId) return;
    try {
      await addItem({
        name: product.name,
        quantity: 1,
        unit_price: product.price,
        product_id: product.id,
        position: items.length,
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Erro ao adicionar produto",
        description: err instanceof Error ? err.message : "Tente novamente.",
      });
    }
  };

  const removeProduct = async (id: string) => {
    try {
      await removeItem(id);
      // limpar edições locais pendentes
      setLocalEdits(prev => { const next = { ...prev }; delete next[id]; return next; });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Erro ao remover produto",
        description: err instanceof Error ? err.message : "Tente novamente.",
      });
    }
  };

  // Atualiza estado local (UX imediato)
  const handleLocalChange = useCallback(
    (id: string, field: "name" | "quantity" | "unitPrice", value: string | number) => {
      setLocalEdits(prev => ({
        ...prev,
        [id]: { ...prev[id], [field]: value },
      }));
    },
    []
  );

  // Persiste no banco no onBlur
  const handleBlur = useCallback(
    async (item: DealProduct, field: "name" | "quantity" | "unitPrice") => {
      const edit = localEdits[item.id];
      if (!edit || edit[field] === undefined) return;

      const dbField = field === "unitPrice" ? "unit_price" : field;
      const value = edit[field];

      // evita salvar se o valor não mudou
      const currentValue = field === "unitPrice" ? item.unit_price : item[field as keyof DealProduct];
      if (value === currentValue) return;

      try {
        await updateItem(item.id, { [dbField]: value });
        // limpar edição local após persistir
        setLocalEdits(prev => {
          const next = { ...prev };
          if (next[item.id]) {
            const fields = { ...next[item.id] };
            delete fields[field];
            if (Object.keys(fields).length === 0) delete next[item.id];
            else next[item.id] = fields;
          }
          return next;
        });
      } catch (err) {
        toast({
          variant: "destructive",
          title: "Erro ao salvar produto",
          description: err instanceof Error ? err.message : "Tente novamente.",
        });
      }
    },
    [localEdits, updateItem, toast]
  );

  // Valor exibido: usa edição local se existir, senão o valor do banco
  const getDisplayValue = (item: DealProduct, field: "name" | "quantity" | "unitPrice") => {
    const edit = localEdits[item.id];
    if (edit && edit[field] !== undefined) return edit[field] as string | number;
    return field === "unitPrice" ? item.unit_price : item[field as keyof DealProduct];
  };

  const subtotal = items.reduce((acc, p) => {
    const unitPrice = (localEdits[p.id]?.unitPrice as number) ?? p.unit_price;
    const quantity = (localEdits[p.id]?.quantity as number) ?? p.quantity;
    return acc + quantity * unitPrice;
  }, 0);

  const total = subtotal - discount + addition + freight;

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(value);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        <span className="text-sm">Carregando produtos...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Product list */}
      <div className="space-y-3">
        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
            <Package className="w-10 h-10 mb-3 opacity-50" />
            <p className="text-sm font-mono">// nenhum produto adicionado</p>
            <p className="text-xs font-mono">&gt; adicione produtos para calcular o valor total</p>
          </div>
        ) : (
          items.map((product, index) => (
            <Card key={product.id}>
              <CardContent className="p-3">
                <div className="flex items-start gap-3">
                  <div className="flex-1 space-y-2">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <Label htmlFor={`product-name-${product.id}`} className="text-xs">
                          Produto {index + 1}
                        </Label>
                        {product.product_id ? (
                          <Badge
                            variant="outline"
                            size="sm"
                            className="gap-1"
                            data-testid={`deal-product-badge-catalog-${product.id}`}
                          >
                            <Tag className="w-3 h-3" />
                            Catálogo
                          </Badge>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 text-[10px] text-warning"
                            data-testid={`deal-product-badge-unlinked-${product.id}`}
                          >
                            <AlertTriangle className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                      <Input
                        id={`product-name-${product.id}`}
                        placeholder="Nome do produto"
                        value={getDisplayValue(product, "name") as string}
                        onChange={e => handleLocalChange(product.id, "name", e.target.value)}
                        onBlur={() => handleBlur(product, "name")}
                        disabled={disabled}
                        className="h-8 text-sm"
                      />
                    </div>
                    <div className="flex gap-2">
                      <div className="flex-1">
                        <Label htmlFor={`product-qty-${product.id}`} className="text-xs">
                          Qtd
                        </Label>
                        <Input
                          id={`product-qty-${product.id}`}
                          type="number"
                          min={1}
                          value={getDisplayValue(product, "quantity") as number}
                          onChange={e =>
                            handleLocalChange(product.id, "quantity", parseInt(e.target.value) || 1)
                          }
                          onBlur={() => handleBlur(product, "quantity")}
                          disabled={disabled}
                          className="h-8 text-sm"
                        />
                      </div>
                      <div className="flex-1">
                        <Label htmlFor={`product-price-${product.id}`} className="text-xs">
                          Valor unit.
                        </Label>
                        <Input
                          id={`product-price-${product.id}`}
                          type="number"
                          min={0}
                          step={0.01}
                          value={getDisplayValue(product, "unitPrice") as number}
                          onChange={e =>
                            handleLocalChange(product.id, "unitPrice", parseFloat(e.target.value) || 0)
                          }
                          onBlur={() => handleBlur(product, "unitPrice")}
                          disabled={disabled}
                          className="h-8 text-sm"
                        />
                      </div>
                      <div className="flex-1">
                        <Label className="text-xs">Total</Label>
                        <div className="h-8 flex items-center text-sm font-medium">
                          {formatCurrency(
                            ((localEdits[product.id]?.quantity as number) ?? product.quantity) *
                            ((localEdits[product.id]?.unitPrice as number) ?? product.unit_price)
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive mt-5"
                    onClick={() => removeProduct(product.id)}
                    disabled={disabled}
                    aria-label={`Remover produto ${(getDisplayValue(product, "name") as string) || index + 1}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="flex-1">
          <ProductCombobox
            products={products}
            loading={productsLoading}
            onSelect={addFromCatalog}
            disabled={disabled || !dealId}
          />
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={addProduct}
          disabled={disabled || !dealId}
          className="sm:w-auto whitespace-nowrap"
        >
          <Plus className="w-4 h-4 mr-2" />
          Item avulso
        </Button>
      </div>

      {/* Totals calculator */}
      <div className="border-t pt-4 space-y-3">
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Subtotal</span>
          <span className="font-medium">{formatCurrency(subtotal)}</span>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex-1">
            <Label htmlFor="deal-discount" className="text-xs text-muted-foreground">
              Desconto (R$)
            </Label>
            <Input
              id="deal-discount"
              type="number"
              min={0}
              step={0.01}
              value={discount}
              onChange={e => setDiscount(parseFloat(e.target.value) || 0)}
              onBlur={e => saveAdjustment('discount', parseFloat(e.target.value) || 0)}
              disabled={disabled || adjustmentsLoading}
              className="h-8 text-sm"
            />
          </div>
          <div className="flex-1">
            <Label htmlFor="deal-addition" className="text-xs text-muted-foreground">
              Acréscimo (R$)
            </Label>
            <Input
              id="deal-addition"
              type="number"
              min={0}
              step={0.01}
              value={addition}
              onChange={e => setAddition(parseFloat(e.target.value) || 0)}
              onBlur={e => saveAdjustment('addition', parseFloat(e.target.value) || 0)}
              disabled={disabled || adjustmentsLoading}
              className="h-8 text-sm"
            />
          </div>
          <div className="flex-1">
            <Label htmlFor="deal-freight" className="text-xs text-muted-foreground">
              Frete (R$)
            </Label>
            <Input
              id="deal-freight"
              type="number"
              min={0}
              step={0.01}
              value={freight}
              onChange={e => setFreight(parseFloat(e.target.value) || 0)}
              onBlur={e => saveAdjustment('freight', parseFloat(e.target.value) || 0)}
              disabled={disabled || adjustmentsLoading}
              className="h-8 text-sm"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t">
          <span className="font-semibold">Total</span>
          <span className="text-lg font-semibold text-primary">
            {formatCurrency(items.length > 0 ? total : (dealValue ?? 0))}
          </span>
        </div>

        {items.length > 0 && total !== (dealValue ?? 0) && (
          <Button
            size="sm"
            onClick={() => onValueChange(total)}
            disabled={disabled}
            className="w-full"
          >
            Atualizar valor do deal para {formatCurrency(total)}
          </Button>
        )}
      </div>
    </div>
  );
}
