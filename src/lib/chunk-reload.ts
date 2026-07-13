// Detecta erros de chunk stale (deploy invalidou os hashes) e força reload
// pra puxar o index.html novo com a lista atualizada de chunks. Guard via
// sessionStorage evita loop infinito se o reload nao resolver.

const RELOAD_KEY = 'app:chunk-reload-attempt';
const RELOAD_WINDOW_MS = 10_000;

export const isChunkLoadError = (error: unknown): boolean => {
  if (!error) return false;
  const message = error instanceof Error ? error.message : String(error);
  const name = error instanceof Error ? error.name : '';
  return (
    name === 'ChunkLoadError' ||
    /Failed to fetch dynamically imported module/i.test(message) ||
    /Failed to load module script/i.test(message) ||
    /Loading chunk [\d\w]+ failed/i.test(message) ||
    /Importing a module script failed/i.test(message) ||
    /error loading dynamically imported module/i.test(message) ||
    /Unable to preload CSS/i.test(message)
  );
};

export const tryReloadOnChunkError = (error: unknown): boolean => {
  if (!isChunkLoadError(error)) return false;

  const lastAttempt = Number(window.sessionStorage.getItem(RELOAD_KEY) || '0');
  const now = Date.now();

  if (now - lastAttempt < RELOAD_WINDOW_MS) {
    console.warn('[chunk-reload] reload ja tentado recentemente, mostrando erro');
    return false;
  }

  window.sessionStorage.setItem(RELOAD_KEY, String(now));
  console.warn('[chunk-reload] chunk stale detectado, recarregando pagina...');
  window.location.reload();
  return true;
};

export const installChunkReloadHandlers = (): void => {
  window.addEventListener('error', (event) => {
    if (event.error && tryReloadOnChunkError(event.error)) {
      event.preventDefault();
    } else if (event.message && tryReloadOnChunkError(new Error(event.message))) {
      event.preventDefault();
    }
  });

  window.addEventListener('unhandledrejection', (event) => {
    if (tryReloadOnChunkError(event.reason)) {
      event.preventDefault();
    }
  });
};
