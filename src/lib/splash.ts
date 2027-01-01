/** Ejecuta `cb` cuando el splash ya no tapa la página (o ya, si no hay splash). */
export function whenSplashDone(cb: () => void) {
  const done =
    document.documentElement.hasAttribute("data-splash-done") ||
    !document.querySelector("[data-splash-screen]")
  if (done) cb()
  else window.addEventListener("splash:done", cb, { once: true })
}
