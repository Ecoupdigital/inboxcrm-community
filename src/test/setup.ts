import '@testing-library/jest-dom/vitest';

// Radix UI usa pointer capture e scrollIntoView, que o jsdom não implementa.
// Stubs mínimos pra os primitivos (Popover, etc.) renderizarem nos testes.
const proto = Element.prototype as unknown as Record<string, unknown>;
if (!proto.hasPointerCapture) proto.hasPointerCapture = () => false;
if (!proto.setPointerCapture) proto.setPointerCapture = () => {};
if (!proto.releasePointerCapture) proto.releasePointerCapture = () => {};
if (!proto.scrollIntoView) proto.scrollIntoView = () => {};

// cmdk (usado pelos comboboxes de busca, Contact/Deal/ProductCombobox) observa
// resize do container via ResizeObserver, ausente no jsdom.
if (!('ResizeObserver' in globalThis)) {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
