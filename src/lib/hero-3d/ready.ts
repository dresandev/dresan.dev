/**
 * Señal «hero 3D listo»: el modelo ya se pintó en un frame (o falló y no hay nada que esperar).
 * El splash screen la usa para no retirarse antes de tiempo. Sin dependencias de three.js.
 */
export const HERO_3D_READY_EVENT = "hero3d:ready"
const ATTR = "data-hero3d-ready"

export function markHero3DReady() {
  const root = document.documentElement
  if (root.hasAttribute(ATTR)) return
  root.setAttribute(ATTR, "")
  window.dispatchEvent(new Event(HERO_3D_READY_EVENT))
}

/** Resuelve cuando el hero 3D está listo; de inmediato si no hay hero en la página o ya lo estaba. */
export function whenHero3DReady(): Promise<void> {
  if (!document.querySelector("[data-hero-3d]") || document.documentElement.hasAttribute(ATTR))
    return Promise.resolve()
  return new Promise((resolve) =>
    window.addEventListener(HERO_3D_READY_EVENT, () => resolve(), { once: true }),
  )
}
