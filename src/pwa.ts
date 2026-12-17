/** Registers the offline service worker in production builds served over http(s). Silent no-op elsewhere (dev, sandboxed iframes). */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  if (!/^https?:$/.test(location.protocol)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      /* not allowed here (e.g. sandboxed preview): the app works the same without it */
    })
  })
}
