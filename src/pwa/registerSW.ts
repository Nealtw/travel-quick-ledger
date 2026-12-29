export interface SwCallbacks {
  onUpdateAvailable?: (applyUpdate: () => void) => void;
}

export function registerServiceWorker(callbacks?: SwCallbacks): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then((registration) => {
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (
              installing.state === 'installed' &&
              navigator.serviceWorker.controller
            ) {
              callbacks?.onUpdateAvailable?.(() => {
                installing.postMessage({ type: 'SKIP_WAITING' });
                window.location.reload();
              });
            }
          });
        });
      })
      .catch(() => {
        // Ignore registration error in unsupported dev environments
      });
  });
}
