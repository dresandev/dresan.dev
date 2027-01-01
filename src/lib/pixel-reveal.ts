/**
 * Revelado por píxeles: una capa se recorta con un único `clip-path: path()` formado por una
 * figura por celda. Por defecto el frente avanza desde los bordes hacia el centro al cubrir y retrocede
 * (o se vacía por el centro) al descubrir. Basado en el artefacto «Efecto de píxeles».
 */
export interface PixelRevealConfig {
  /** Duración de la entrada (ms) */
  inMs: number
  /** Duración de la salida (ms) */
  outMs: number
  ease: "linear" | "in" | "out" | "inout"
  /** Lado de la celda (px) */
  cell: number
  shape: "square" | "circle" | "diamond"
  /** 0-100: desorden del frente */
  jitter: number
  /** Ancho del degradado, en celdas */
  band: number
  /** all: 4 lados | x: laterales | y: arriba y abajo */
  sides: "all" | "x" | "y"
  /** 0-100: forma del frente, de rectángulo (0) a círculo (100); solo con 4 lados */
  circ: number
  /** 0-100: redondeo de las esquinas del frente; solo con 4 lados */
  round: number
  /** none | pixel: cada figura se hincha o encoge | grid: zoom de toda la rejilla */
  grow: "none" | "pixel" | "grid"
  /** 0-100: intensidad del crecimiento */
  growAmt: number
  /** contract: vuelve a los lados | expand: se va por el centro */
  exit: "contract" | "expand"
}

export const EASE: Record<PixelRevealConfig["ease"], (t: number) => number> = {
  linear: (t) => t,
  in: (t) => t * t * t,
  out: (t) => 1 - Math.pow(1 - t, 3),
  inout: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
}

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const f2 = (v: number) => Math.round(v * 100) / 100
// Ruido estable por celda: el mismo patrón en cada cuadro.
const hash = (c: number, r: number) => {
  const s = Math.sin(c * 127.1 + r * 311.7) * 43758.5453
  return s - Math.floor(s)
}

/** Distancia que el frente recorre hasta el centro de una celda: cuanto menor, antes se cubre. */
export type RevealDistance = (x: number, y: number, w: number, h: number) => number

/** Del centro hacia fuera con métrica de superelipse: 1 rombo, 2 círculo, 8 casi cuadrado. */
export const fromCenter =
  (power: number): RevealDistance =>
  (x, y, w, h) =>
    Math.pow(Math.pow(Math.abs(x - w / 2), power) + Math.pow(Math.abs(y - h / 2), power), 1 / power)

interface Options {
  /** Elemento que da el tamaño de la rejilla */
  host: HTMLElement
  /** Capa que se recorta (por defecto, el propio host) */
  layer?: HTMLElement
  cfg: PixelRevealConfig
  /** Orden de llegada del frente (por defecto, de los bordes hacia el centro según `cfg`) */
  distance?: RevealDistance
  /** Se llama en cada render con la cobertura (0-1) */
  onRender?: (coverage: number) => void
}

export class PixelReveal {
  private host: HTMLElement
  private layer: HTMLElement
  private cfg: PixelRevealConfig
  private onRender: ((coverage: number) => void) | null
  private distance: RevealDistance
  private want = false
  /** Progreso de la revelación, 0-1, lineal en el tiempo */
  private p = 0
  /** Progreso del vaciado (salida «expand») */
  private q = 0
  private phase: "reveal" | "drain" = "reveal"
  /** Sentido del crecimiento por píxel: +1 al cubrir, -1 al descubrir */
  private swell = -1
  private w = 0
  private h = 0
  private cols = 0
  private rows = 0
  private cs = 0
  private maxD = 0
  private dist: Float32Array | null = null
  private noise: Float32Array | null = null
  private rafId = 0
  private last = 0
  private waiters: (() => void)[] = []
  private ro: ResizeObserver

  constructor({ host, layer, cfg, distance, onRender }: Options) {
    this.host = host
    this.layer = layer ?? host
    this.cfg = cfg
    this.distance = distance ?? ((x, y) => this.fromEdges(x, y))
    this.onRender = onRender ?? null
    this.ro = new ResizeObserver(() => {
      this.layout()
      this.render()
    })
    this.ro.observe(host)
    this.layout()
    this.render()
  }

  get idle() {
    return this.phase === "reveal" && this.p <= 0
  }

  get full() {
    return this.phase === "reveal" && this.p >= 1
  }

  /** Pide mostrar u ocultar la capa; resuelve cuando la animación llega a su destino. */
  setWant(want: boolean): Promise<void> {
    this.want = want
    if (this.idle || this.full) this.swell = want ? 1 : -1
    if (!want && this.full && this.cfg.exit === "expand") {
      this.phase = "drain"
      this.q = 0
    }
    if (want && this.idle) {
      // La capa aún no se ha pintado: visible y recortada del todo (p. ej. para poder enfocarla).
      this.layer.style.clipPath = "path('M0 0')"
      this.layer.style.visibility = "visible"
    }
    const done = new Promise<void>((resolve) => this.waiters.push(resolve))
    this.wake()
    return done
  }

  /** Coloca la capa del todo visible u oculta, sin animar. */
  jump(full: boolean) {
    this.phase = "reveal"
    this.q = 0
    this.p = full ? 1 : 0
    this.want = full
    this.swell = full ? 1 : -1
    this.render()
  }

  destroy() {
    cancelAnimationFrame(this.rafId)
    this.rafId = 0
    this.ro.disconnect()
    this.settle()
  }

  private settle() {
    const waiters = this.waiters
    this.waiters = []
    waiters.forEach((resolve) => resolve())
  }

  private wake() {
    if (this.rafId) return
    this.last = performance.now()
    const frame = (now: number) => {
      const dt = Math.max(0, Math.min(64, now - this.last))
      this.last = now
      const moving = this.step(dt)
      this.render()
      if (moving) this.rafId = requestAnimationFrame(frame)
      else {
        this.rafId = 0
        this.settle()
      }
    }
    this.rafId = requestAnimationFrame(frame)
  }

  // De los bordes hacia el centro: profundidad respecto al borde más cercano.
  private fromEdges(x: number, y: number) {
    const { cfg, w, h } = this
    const dx = Math.max(0.5, Math.min(x, w - x))
    const dy = Math.max(0.5, Math.min(y, h - y))
    if (cfg.sides === "x") return dx
    if (cfg.sides === "y") return dy
    // Mínimo suavizado de dx y dy: con k alto el frente es un rectángulo de esquinas rectas.
    const k = 1 + Math.pow(1 - cfg.round / 100, 2) * 15
    const rect = Math.pow(Math.pow(dx, -k) + Math.pow(dy, -k), -1 / k)
    const c = cfg.circ / 100
    if (!c) return rect
    // Frente circular: un iris centrado que nace en las esquinas del marco.
    const hw = w / 2
    const hh = h / 2
    const iris = Math.hypot(hw, hh) - Math.hypot(x - hw, y - hh)
    return rect * (1 - c) + iris * c
  }

  private layout() {
    const w = this.host.clientWidth
    const h = this.host.clientHeight
    if (!w || !h) return
    this.w = w
    this.h = h
    this.cols = Math.max(1, Math.round(w / this.cfg.cell))
    this.cs = w / this.cols // celdas enteras a lo ancho
    this.rows = Math.ceil(h / this.cs - 1e-4)
    const n = this.cols * this.rows
    this.dist = new Float32Array(n)
    this.noise = new Float32Array(n)
    let max = 0
    for (let r = 0, i = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++, i++) {
        this.noise[i] = hash(c, r)
        const d = this.distance((c + 0.5) * this.cs, (r + 0.5) * this.cs, w, h)
        this.dist[i] = d
        if (d > max) max = d
      }
    }
    this.maxD = max
  }

  private step(dt: number) {
    const { cfg, want } = this
    // Si se invierte el sentido a media animación, el crecimiento cambia de signo sin saltos.
    const aim = want ? 1 : -1
    if (this.swell !== aim) {
      this.swell =
        aim > this.swell
          ? Math.min(aim, this.swell + dt / 140)
          : Math.max(aim, this.swell - dt / 140)
    }
    const d = dt / Math.max(1, want ? cfg.inMs : cfg.outMs)
    if (this.phase === "reveal") {
      const target = want ? 1 : 0
      if (this.p === target) return false
      this.p = want ? Math.min(1, this.p + d) : Math.max(0, this.p - d)
      return this.p !== target
    }
    // Vaciado: la capa se deshace en el mismo orden en que se cubrió.
    if (want) {
      this.q = Math.max(0, this.q - d)
      if (this.q === 0) {
        this.phase = "reveal"
        this.p = 1
        return false
      }
    } else {
      this.q = Math.min(1, this.q + d)
      if (this.q === 1) {
        this.phase = "reveal"
        this.p = 0
        this.q = 0
        return false
      }
    }
    return true
  }

  private render() {
    const { layer, cfg } = this
    const drain = this.phase === "drain"
    const raw = drain ? this.q : this.p
    const e = EASE[cfg.ease](raw)
    const coverage = drain ? 1 - e : e
    this.onRender?.(coverage)

    if (coverage <= 0) {
      layer.style.visibility = "hidden"
      return
    }
    layer.style.visibility = "visible"

    if (reduceMotion.matches) {
      layer.style.clipPath = "none"
      layer.style.opacity = String(coverage)
      return
    }
    layer.style.opacity = ""
    if (coverage >= 1 || !this.dist) {
      layer.style.clipPath = "none"
      return
    }
    layer.style.clipPath = `path("${this.buildPath(e, drain)}")`
  }

  /* Un único trazado: una figura por celda cuyo tamaño depende de cuánto la ha rebasado
     el frente. Las celdas ya completas se unen en tiras por fila. */
  private buildPath(e: number, drain: boolean) {
    const { cols, rows, cs, dist, noise, cfg } = this
    if (!dist || !noise) return "M0 0"
    const dpr = window.devicePixelRatio || 1
    const snap = (v: number) => Math.round(v * dpr) / dpr
    const band = Math.max(cfg.band * cs, 0.001)
    const jitter = (cfg.jitter / 100) * 4 * cs
    const front = e * (this.maxD + band + jitter)
    const shape = cfg.shape

    // pixel: dentro del degradado cada figura se hincha (al cubrir) o se encoge (al descubrir).
    // grid: toda la rejilla se amplía desde el centro con la cobertura.
    const amt = (cfg.growAmt || 0) / 100
    const swell = cfg.grow === "pixel" ? this.swell * amt * 0.5 : 0
    const zoom = cfg.grow === "grid" ? 1 + 0.3 * amt * (drain ? 1 - e : e) : 1
    const hw = this.w / 2
    const hh = this.h / 2
    const X = (v: number) => hw + (v - hw) * zoom
    const Y = (v: number) => hh + (v - hh) * zoom
    const unit = cs * zoom
    let d = ""

    for (let r = 0, i = 0; r < rows; r++) {
      const y0 = snap(Y(r * cs))
      const y1 = snap(Y((r + 1) * cs))
      const cy = Y((r + 0.5) * cs)
      let run = -1
      for (let c = 0; c <= cols; c++) {
        let s = 0 // c === cols es una columna centinela que cierra la tira
        if (c < cols) {
          s = clamp01((front - dist[i] - noise[i] * jitter) / band)
          if (drain) s = 1 - s
          if (swell && s > 0 && s < 1)
            s = Math.max(0, Math.min(1.3, s + swell * Math.sin(Math.PI * s)))
          i++
        }
        if (s >= 0.995 && s <= 1.005) {
          if (run < 0) run = c
          continue
        }
        if (run >= 0) {
          const x0 = snap(X(run * cs))
          d += `M${x0} ${y0}H${snap(X(c * cs))}V${y1}H${x0}Z`
          run = -1
        }
        if (c === cols || s <= 0.015) continue

        const cx = X((c + 0.5) * cs)
        if (shape === "square") {
          const side = s * unit
          const k = f2(side)
          d += `M${f2(cx - side / 2)} ${f2(cy - side / 2)}h${k}v${k}h-${k}Z`
        } else if (shape === "circle") {
          const rad = f2(s * unit * 0.7072) // en s = 1 el círculo cubre la celda
          d += `M${f2(cx - rad)} ${f2(cy)}a${rad} ${rad} 0 1 0 ${f2(rad * 2)} 0a${rad} ${rad} 0 1 0 -${f2(rad * 2)} 0Z`
        } else {
          const k = f2(s * unit) // en s = 1 el rombo cubre la celda
          d += `M${f2(cx)} ${f2(cy - k)}l${k} ${k}l-${k} ${k}l-${k} -${k}Z`
        }
      }
    }
    return d || "M0 0"
  }
}
