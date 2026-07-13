import { useState } from "react";
import { ChevronsUpDown, Loader2, Tag } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Product } from "@/hooks/useProducts";

interface ProductComboboxProps {
  products: Product[];
  loading?: boolean;
  onSelect: (product: Product) => void;
  disabled?: boolean;
}

const formatCurrency = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

/**
 * Seletor de produto do catálogo (products_crmecoup) para preencher um item de
 * deal com product_id/name/unit_price já vinculados. Reusa a lista já
 * carregada por useProducts() da organização, filtro é client-side via
 * Command (cmdk), sem query extra.
 */
export function ProductCombobox({ products, loading = false, onSelect, disabled = false }: ProductComboboxProps) {
  const [open, setOpen] = useState(false);

  const handleSelect = (product: Product) => {
    onSelect(product);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          data-testid="product-combobox"
          className="w-full justify-between font-normal"
        >
          <span className="truncate text-muted-foreground">Buscar produto do catálogo...</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-full p-0" align="start">
        <Command>
          <CommandInput placeholder="Buscar por nome ou SKU..." />
          <CommandList>
            {loading ? (
              <div className="flex items-center justify-center py-4 text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
                <span className="text-sm">Carregando catálogo...</span>
              </div>
            ) : (
              <>
                <CommandEmpty>Nenhum produto encontrado no catálogo.</CommandEmpty>
                <CommandGroup>
                  {products.map(product => (
                    <CommandItem
                      key={product.id}
                      value={`${product.name} ${product.sku ?? ""}`}
                      onSelect={() => handleSelect(product)}
                    >
                      <Tag className="mr-2 h-4 w-4 shrink-0 opacity-50" />
                      <div className="flex flex-col min-w-0 flex-1">
                        <span className="font-medium truncate">{product.name}</span>
                        {product.sku && (
                          <span className="text-xs text-muted-foreground truncate">SKU: {product.sku}</span>
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground shrink-0 ml-2 tabular-nums">
                        {formatCurrency(product.price)}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
