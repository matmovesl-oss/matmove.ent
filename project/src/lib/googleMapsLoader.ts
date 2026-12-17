let sdkPromise: Promise<void> | null = null;
let librariesPromise: Promise<void> | null = null;

async function loadRequiredLibraries(): Promise<void> {
  if (!window.google?.maps?.importLibrary) {
    throw new Error('Google Maps did not finish loading. Check the API key and enabled Maps JavaScript API.');
  }
  if (!librariesPromise) {
    librariesPromise = Promise.all([
      window.google.maps.importLibrary('maps'),
      window.google.maps.importLibrary('marker'),
    ]).then(() => undefined).catch(error => {
      librariesPromise = null;
      throw error;
    });
  }
  return librariesPromise;
}

// Shared by the booking map and driver radar: never inject competing SDK scripts.
export function loadGoogleMaps(apiKey: string): Promise<void> {
  if (window.google?.maps?.Map && window.google.maps.importLibrary) return loadRequiredLibraries();
  if (sdkPromise) return sdkPromise;
  if (!apiKey) return Promise.reject(new Error('Map setup is incomplete. Contact MatMove support.'));

  sdkPromise = new Promise<void>((resolve, reject) => {
    let done = false;
    let libraryLoading = false;
    let script = document.querySelector<HTMLScriptElement>('script[src^="https://maps.googleapis.com/maps/api/js"]');
    if (script?.dataset.matmoveFailed === 'true') { script.remove(); script = null; }
    const element = script || document.createElement('script');
    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      window.clearTimeout(timeout);
      window.clearInterval(check);
      element.removeEventListener('load', loaded);
      element.removeEventListener('error', failed);
      if (error) { element.dataset.matmoveFailed = 'true'; reject(error); }
      else resolve();
    };
    const loaded = () => {
      if (done || libraryLoading || !window.google?.maps?.Map || !window.google.maps.importLibrary) return;
      libraryLoading = true;
      void loadRequiredLibraries().then(() => finish()).catch(error => {
        finish(error instanceof Error ? error : new Error('Google Maps libraries could not be loaded.'));
      });
    };
    const failed = () => finish(new Error('Could not load the map. Check your connection and retry.'));
    const timeout = window.setTimeout(failed, 20000);
    const check = window.setInterval(loaded, 100);
    element.addEventListener('load', loaded);
    element.addEventListener('error', failed);
    if (!script) {
      element.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(apiKey) + '&v=weekly&loading=async';
      element.async = true;
      element.defer = true;
      document.head.appendChild(element);
    }
    loaded();
  }).catch(error => { sdkPromise = null; throw error; });
  return sdkPromise;
}
