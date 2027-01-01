import Lenis from "lenis"
import "lenis/dist/lenis.css"
import { gsap, ScrollTrigger } from "@/lib/gsap"

/**
 * Scroll de la página, compartido por todos los scripts.
 * - Rueda: suave con Lenis, movido por el ticker de GSAP y avisando a ScrollTrigger en cada scroll
 *   (scrub sincronizado). Con `prefers-reduced-motion: reduce` no se crea Lenis.
 * - Táctil: normalizeScroll de ScrollTrigger en toda la página. Desplaza en el hilo de JS (el canvas
 *   y la página se pintan en el mismo frame que el scroll, sin temblores) y limita la inercia.
 * - Desplazamientos automáticos (enlaces a secciones, atajos, teclado): la misma animación de Lenis.
 * - Se detiene mientras <html> tenga [data-scroll-locked] (splash, menú móvil).
 */
let lenis: Lenis | null = null
let initialized = false

/** Opciones de Lenis que se pueden cambiar en vivo (las lee en cada evento). */
export const SCROLL_SETTINGS = {
  lerp: 0.1,
  wheelMultiplier: 1,
}

/** Segundos máximos de inercia al deslizar: un deslizamiento rápido no cruza media sección warp. */
const MAX_TOUCH_MOMENTUM = 1

/**
 * Firefox Android no llega a mostrar los últimos píxeles de la página, los que tapa su barra: si JS se
 * desplaza hasta ahí, los elementos fijos se pintan recortados por arriba (una franja vacía). El footer
 * reserva ese mismo espacio.
 */
function limitFirefoxScroll() {
  const root = document.documentElement
  const probe = document.createElement("div")
  probe.style.cssText = "position: absolute; block-size: 100lvh; visibility: hidden"
  const measureToolbar = () => {
    document.body.append(probe)
    const height = probe.offsetHeight - window.innerHeight
    probe.remove()
    return Math.max(0, height)
  }

  let toolbarHeight = measureToolbar()
  window.addEventListener("resize", () => (toolbarHeight = measureToolbar()))

  ScrollTrigger.scrollerProxy(root, { scrollHeight: () => root.scrollHeight - toolbarHeight })
  // Los saltos nativos (enlaces a #contact) no pasan por ScrollTrigger.
  window.addEventListener(
    "scroll",
    () => {
      const maxScroll = root.scrollHeight - window.innerHeight - toolbarHeight
      if (toolbarHeight > 0 && window.scrollY > maxScroll + 1) window.scrollTo(0, maxScroll)
    },
    { passive: true },
  )
}

function init() {
  if (initialized || typeof window === "undefined") return lenis
  initialized = true

  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    lenis = new Lenis({
      ...SCROLL_SETTINGS,
      syncTouch: false,
      smoothKeyboard: true,
      autoRaf: false,
    })
    lenis.on("scroll", ScrollTrigger.update)
    gsap.ticker.add((time) => lenis!.raf(time * 1000))
    gsap.ticker.lagSmoothing(0)
  }

  const normalizesTouch = ScrollTrigger.isTouch === 1
  if (normalizesTouch && CSS.supports("-moz-appearance", "none")) limitFirefoxScroll()

  // Con el normalizer apagado, ScrollTrigger mide el viewport sin la barra del navegador y el final de
  // la página queda fuera de alcance: hay que volver a medir al encenderlo.
  let measuredWithoutNormalizer = true
  ScrollTrigger.addEventListener("refresh", () => {
    measuredWithoutNormalizer = !ScrollTrigger.normalizeScroll()
  })
  // El normalizer desplaza con JS incluso con overflow: hidden, así que se apaga mientras haya bloqueo.
  const setTouchNormalized = (enabled: boolean) => {
    ScrollTrigger.normalizeScroll(
      enabled && {
        momentum: (self: Observer) => Math.min(MAX_TOUCH_MOMENTUM, Math.abs(self.velocityY) / 1000),
      },
    )
    if (enabled && measuredWithoutNormalizer) ScrollTrigger.refresh()
  }

  const root = document.documentElement
  const syncLock = () => {
    const locked = root.hasAttribute("data-scroll-locked")
    if (lenis) locked ? lenis.stop() : lenis.start()
    if (normalizesTouch) setTouchNormalized(!locked)
  }
  syncLock()
  new MutationObserver(syncLock).observe(root, {
    attributes: true,
    attributeFilter: ["data-scroll-locked"],
  })
  document.addEventListener("click", onAnchorClick)
  return lenis
}

function onAnchorClick(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)
    return
  const link =
    e.target instanceof Element &&
    e.target.closest<HTMLAnchorElement>("a[href^='#'], a[data-scroll-top]")
  if (!link) return
  const target = link.hash
    ? document.getElementById(link.hash.slice(1))
    : document.querySelector<HTMLElement>("main")
  if (!target) return

  e.preventDefault()
  if (link.hash !== location.hash) history.pushState(null, "", link.href)
  scrollToY(window.scrollY + target.getBoundingClientRect().top)

  // Como en la navegación nativa, el tabulador sigue desde la sección de destino.
  target.tabIndex = -1
  target.focus({ preventScroll: true })
  target.removeAttribute("tabindex")
}

export const getLenis = () => (initialized ? lenis : init())

export function onScroll(cb: () => void): () => void {
  const l = getLenis()
  if (l) return l.on("scroll", cb)
  window.addEventListener("scroll", cb, { passive: true })
  return () => window.removeEventListener("scroll", cb)
}

export function scrollToY(top: number, immediate = false) {
  const l = getLenis()
  if (l) l.scrollTo(top, { immediate })
  else window.scrollTo({ top, behavior: "instant" })
}
