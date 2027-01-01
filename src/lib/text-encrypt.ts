/**
 * Efecto de "desencriptado": cada carácter muestra glifos aleatorios durante un tiempo y luego
 * se resuelve en el carácter real. El marcado lo genera `components/ui/text-encrypt.astro`; aquí
 * vive la lógica, accesible desde cualquier script con `getTextEncrypt(el)`.
 */

import { whenSplashDone } from "@/lib/splash"

/**
 * Por defecto todo el texto usa un color sólido (el heredado).
 * Para animar el color hay que pasar `from` y `to` juntos.
 */
type ColorOptions =
  | {
      /** Color de los caracteres mientras se "desencriptan" */
      from: string
      /** Color final de cada carácter ya resuelto */
      to: string
    }
  | { from?: never; to?: never }

export interface TextEncryptTiming {
  /** Espera antes de empezar cada reproducción (ms). Con `trigger="load"` se cuenta desde que termina el splash */
  delay?: number
  /** Multiplicador de velocidad de la animación: 2 = el doble de rápido, 0.5 = la mitad */
  speed?: number
  /** Separación entre el arranque de un carácter y el siguiente (ms) */
  stagger?: number
  /** Tiempo que cada carácter pasa mostrando glifos aleatorios (ms) */
  scrambleDuration?: number
  /** Cada cuánto cambia el glifo aleatorio (ms) */
  tick?: number
  chars?: string
  /**
   * load: se reproduce sola al terminar el splash.
   * manual: espera a `getTextEncrypt(el).play()` (o al evento `text-encrypt:play` sobre el elemento).
   */
  trigger?: "load" | "manual"
}

/** Opciones de animación que acepta el componente (sin `as` ni `text`). Útil para presets compartidos. */
export type TextEncryptOptions = ColorOptions &
  TextEncryptTiming & {
    /** Transición de `from` a `to` al resolverse cada carácter (ms) */
    colorDuration?: number
  }

export type TextEncryptConfig = Required<TextEncryptTiming>

export const TEXT_ENCRYPT_DEFAULTS: TextEncryptConfig & { colorDuration: number } = {
  delay: 0,
  colorDuration: 150,
  speed: 1,
  stagger: 18,
  scrambleDuration: 360,
  tick: 45,
  chars: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=/<>?[]{}",
  trigger: "load",
}

const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * Estado de cada carácter (`data-state`):
 * - sin valor: oculto, aún no se ha reproducido
 * - scramble: mostrando glifos aleatorios
 * - done: recién resuelto (anima el color de `from` a `to`)
 * - settled: resuelto sin animar (caracteres que no cambian en `setText`)
 */
type CharState = "scramble" | "done" | "settled"

/** Parte el texto en palabras (sin cortes internos) y caracteres animables. */
function split(out: HTMLElement, text: string) {
  const chars: HTMLElement[] = []
  const frag = document.createDocumentFragment()
  for (const part of text.split(/(\s+)/)) {
    if (!part) continue
    if (/^\s+$/.test(part)) {
      frag.append(document.createTextNode(part))
      continue
    }
    const word = document.createElement("span")
    word.className = "te-word"
    for (const ch of Array.from(part)) {
      const span = document.createElement("span")
      span.className = "te-char"
      span.textContent = ch
      word.append(span)
      chars.push(span)
    }
    frag.append(word)
  }
  out.replaceChildren(frag)
  return chars
}

export class TextEncrypt {
  readonly el: HTMLElement
  private sr: HTMLElement | null
  private out: HTMLElement
  private cfg: TextEncryptConfig
  private glyphs: string[]
  private text: string
  private chars: HTMLElement[] = []
  private raf = 0
  /** true desde `play()` hasta `reset()`: el texto está (o se está poniendo) visible */
  private shown = false
  private readonly static: boolean

  constructor(el: HTMLElement) {
    this.el = el
    this.sr = el.querySelector<HTMLElement>(".text-encrypt__sr")
    this.out = el.querySelector<HTMLElement>(".text-encrypt__out") ?? el
    this.cfg = { ...TEXT_ENCRYPT_DEFAULTS, ...JSON.parse(el.dataset.textEncrypt ?? "{}") }
    this.glyphs = Array.from(this.cfg.chars)
    this.text = this.out.textContent?.trim() ?? ""
    this.static = reduceMotion()
    if (!this.static) this.chars = split(this.out, this.text)

    el.addEventListener("text-encrypt:play", () => this.play())
    el.addEventListener("text-encrypt:reset", () => this.reset())

    if (this.cfg.trigger === "load") whenSplashDone(() => this.play())
  }

  private get timing() {
    const speed = this.cfg.speed > 0 ? this.cfg.speed : 1
    return {
      stagger: this.cfg.stagger / speed,
      scramble: this.cfg.scrambleDuration / speed,
      tick: this.cfg.tick / speed,
    }
  }

  /** Reproduce la animación completa desde cero (respetando `delay`). */
  play() {
    this.reset()
    this.shown = true
    if (this.static) return
    this.run(this.chars, this.cfg.delay)
  }

  reset() {
    this.stop()
    this.shown = false
    this.chars.forEach((span) => {
      delete span.dataset.state
      delete span.dataset.glyph
    })
  }

  /**
   * Cambia el texto. Si ya está visible, solo se cifran de nuevo los caracteres que cambian
   * (o todos, con `animateAll`); si aún no se ha reproducido, el cambio queda listo para la
   * próxima `play()`.
   */
  setText(text: string, { animateAll = false } = {}) {
    if (text === this.text) return
    this.text = text
    if (this.sr) this.sr.textContent = text
    if (this.static) {
      this.out.textContent = text
      return
    }

    const prev = this.chars
    this.chars = split(this.out, text)
    if (!this.shown) return
    if (animateAll) return this.run(this.chars, 0)

    const changed: HTMLElement[] = []
    this.chars.forEach((span, i) => {
      const old = prev[i]
      const resolved = old?.dataset.state === "done" || old?.dataset.state === "settled"
      if (resolved && old.textContent === span.textContent) this.setState(span, "settled")
      else changed.push(span)
    })
    this.run(changed, 0)
  }

  private setState(span: HTMLElement, state: CharState) {
    span.dataset.state = state
    if (state !== "scramble") delete span.dataset.glyph
  }

  private stop() {
    cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  private run(targets: HTMLElement[], delay: number) {
    this.stop()
    if (!targets.length) return
    const { stagger, scramble, tick } = this.timing
    const randomGlyph = () => this.glyphs[Math.floor(Math.random() * this.glyphs.length)]
    const t0 = performance.now() + delay
    let lastTick = -Infinity
    let pending = targets.length

    const frame = (now: number) => {
      const t = now - t0
      const shuffle = now - lastTick >= tick
      if (shuffle) lastTick = now

      targets.forEach((span, i) => {
        const state = span.dataset.state
        if (state === "done") return
        const begin = i * stagger
        if (t < begin) return
        if (t >= begin + scramble) {
          this.setState(span, "done")
          pending--
          return
        }
        if (state !== "scramble") span.dataset.state = "scramble"
        if (state !== "scramble" || shuffle) span.dataset.glyph = randomGlyph()
      })

      this.raf = pending > 0 ? requestAnimationFrame(frame) : 0
    }
    this.raf = requestAnimationFrame(frame)
  }
}

const instances = new WeakMap<HTMLElement, TextEncrypt>()

/** Devuelve (creándolo si hace falta) el controlador de un elemento `[data-text-encrypt]`. */
export function getTextEncrypt(el: HTMLElement): TextEncrypt {
  let instance = instances.get(el)
  if (!instance) {
    instance = new TextEncrypt(el)
    instances.set(el, instance)
  }
  return instance
}

export function initTextEncrypt(root: ParentNode = document) {
  return Array.from(root.querySelectorAll<HTMLElement>("[data-text-encrypt]"), getTextEncrypt)
}
