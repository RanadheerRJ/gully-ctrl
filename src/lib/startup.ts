/**
 * On import, any element with `data-gc-boot` inside #root is removed.
 * That element is the static splash screen inside index.html, shown while the
 * JS bundle downloads (the service worker caches the shell, so on repeat visits
 * this is instant and the app appears to open with no flash at all).
 */
export function removeBootSplash(): void {
  const el = document.querySelector('[data-gc-boot]');
  if (el) el.remove();
}
