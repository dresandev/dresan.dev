import * as THREE from "three"
import type { Hero3DConfig } from "@/lib/hero-3d/config"
import { createCursorGeometry } from "@/lib/hero-3d/cursor"
import { createGlassMaterial, createGlassUniforms, syncGlassUniforms } from "@/lib/hero-3d/glass"
import { COPY_FRAG, FS_VERT, TRAIL_FRAG, TRAIL_INIT_FRAG } from "@/lib/hero-3d/shaders"
import {
  BACKDROP_FRAG,
  FILL_FRAG,
  LINES_FRAG,
  LINES_VERT,
  OUTPUT_FRAG,
  PORTAL_MIX,
  PORTAL_UNIFORMS,
  RINGS_FRAG,
  RINGS_VERT,
} from "./shaders"
import { WARP_SETTINGS as S } from "./settings"
import { hslToRgb } from "@/lib/color"
import { gsap, ScrollTrigger } from "@/lib/gsap"

export interface Warp3DHandle {
  update(config: Hero3DConfig): void
  refresh(): void
  dispose(): void
}

/** Paleta «Aurora»: colores (con peso) de las líneas y los tres tonos de los anillos. */
const AURORA_LINES: [string, number][] = [
  ["hsl(150.7 100% 68.2%)", 26],
  ["hsl(174.8 78.6% 54.1%)", 20],
  ["hsl(151.2 100% 80.4%)", 12],
  ["hsl(153.6 100% 95.1%)", 8],
  ["hsl(252 100% 68%)", 14],
  ["hsl(202.8 100% 62.4%)", 12],
  ["hsl(277.7 100% 71%)", 8],
]

const LINE_COUNT = 6000
const DEPTH = 150
/** Direcciones en las que se mide la silueta del cursor (para saber cuándo cubre la pantalla). */
const SILHOUETTE_DIRS = 48
/** Resolución del campo del rastro del puntero. */
const TRAIL_SIZE = 256

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const rmp = (x: number, a: number, b: number) => clamp01((x - a) / (b - a))
const sstep = (t: number) => t * t * (3 - 2 * t)
const eio = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
/** Curva por tramos suavizados: [[x, valor], ...]. */
const curve = (x: number, k: [number, number][]) => {
  if (x <= k[0][0]) return k[0][1]
  for (let i = 1; i < k.length; i++)
    if (x <= k[i][0])
      return lerp(k[i - 1][1], k[i][1], sstep((x - k[i - 1][0]) / (k[i][0] - k[i - 1][0])))
  return k[k.length - 1][1]
}
/** Color sin conversión a lineal: el interior se dibuja directamente en espacio de pantalla. */
const raw = (color: string) =>
  new THREE.Color().setRGB(...hslToRgb(color), THREE.LinearSRGBColorSpace)

function createWeightedPicker(list: [string, number][]) {
  const colors = list.map(([color, weight]) => ({ color: raw(color), weight }))
  const total = colors.reduce((sum, { weight }) => sum + weight, 0)
  return () => {
    let r = Math.random() * total
    return (colors.find(({ weight }) => (r -= weight) <= 0) ?? colors[0]).color
  }
}

const rad = THREE.MathUtils.degToRad
const meanY = (line: number[][]) => line.reduce((s, p) => s + p[1], 0) / line.length

/** Globo terráqueo en alambre: paralelos y meridianos como polilíneas 3D, de arriba abajo. */
const circle = (n: number, f: (a: number) => number[]) =>
  Array.from({ length: n + 1 }, (_, i) => f((i / n) * Math.PI * 2))
const GLOBE = [
  ...[-60, -30, 0, 30, 60].map((deg) => {
    const r = Math.cos(rad(deg))
    const y = Math.sin(rad(deg))
    return circle(64, (a) => [r * Math.cos(a), y, r * Math.sin(a)])
  }),
  ...[0, 1, 2, 3, 4, 5].map((k) => {
    const m = (k * Math.PI) / 6
    return circle(64, (a) => [Math.cos(a) * Math.cos(m), Math.sin(a), Math.cos(a) * Math.sin(m)])
  }),
].sort((a, b) => meanY(b) - meanY(a))

/**
 * Alto (z) de la superficie vista de frente en cada punto, o null fuera de la silueta. Equivale a un
 * raycast en -z, pero en 2D: con Raycaster los cientos de consultas bloqueaban el hilo en móvil.
 */
function createFrontSampler(geometry: THREE.BufferGeometry) {
  const { array } = (geometry.index ? geometry.toNonIndexed() : geometry).getAttribute("position")
  return (x: number, y: number) => {
    let front: number | null = null
    for (let i = 0; i < array.length; i += 9) {
      const ax = array[i] - x
      const ay = array[i + 1] - y
      const bx = array[i + 3] - x
      const by = array[i + 4] - y
      const cx = array[i + 6] - x
      const cy = array[i + 7] - y
      // Con las tres áreas positivas el punto está dentro y el triángulo mira hacia delante.
      const u = bx * cy - cx * by
      const v = cx * ay - ax * cy
      const w = ax * by - bx * ay
      const area = u + v + w
      if (u < 0 || v < 0 || w < 0 || area <= 0) continue
      const z = (u * array[i + 2] + v * array[i + 5] + w * array[i + 8]) / area
      if (front === null || z > front) front = z
    }
    return front
  }
}

/** Letras que aparecen de izquierda a derecha y se van de derecha a izquierda. r: 0 oculto → 1 visible → 2 oculto. */
function reveal(chars: HTMLElement[], r: number, spread: number) {
  const n = chars.length
  const last = Math.max(1, n - 1)
  chars.forEach((c, k) => {
    const t =
      r <= 1
        ? clamp01(r * (1 + spread) - (k / last) * spread)
        : 1 - clamp01((r - 1) * (1 + spread) - ((n - 1 - k) / last) * spread)
    const a = t <= 0.001 ? 0 : 0.22 + 0.78 * t * t
    const q = String(Math.round(a * 40) / 40)
    if (c.style.opacity !== q) c.style.opacity = q
  })
}

function splitChars(el: HTMLElement) {
  const chars: HTMLElement[] = []
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  for (const node of nodes) {
    const frag = document.createDocumentFragment()
    for (const ch of Array.from(node.data)) {
      if (/\s/.test(ch)) {
        frag.append(ch)
        continue
      }
      const span = document.createElement("span")
      span.textContent = ch
      span.style.opacity = "0"
      frag.append(span)
      chars.push(span)
    }
    node.replaceWith(frag)
  }
  return chars
}

/** Elementos del túnel en orden: cada uno reemplaza al anterior al cruzar su umbral. */
const TEXT_GROUPS = ["a", "b", "labels", "c"] as const
type TextGroup = (typeof TEXT_GROUPS)[number]

/** Hacia dónde va cada elemento (0 oculto antes, 1 visible, 2 oculto después) según el progreso. */
function groupTarget(group: TextGroup, p: number) {
  const thresholds = S.texts.thresholds
  const current = TEXT_GROUPS.findLastIndex((g) => p >= thresholds[g])
  const index = TEXT_GROUPS.indexOf(group)
  return index < current ? 2 : index === current ? 1 : 0
}

/** Duración (s) de la entrada de un texto a velocidad 1. */
const TEXT_ENTER_SECONDS = 0.4

/**
 * Lleva `shown` hacia `target` a velocidad constante (1 unidad en `duration` segundos). La salida
 * es inmediata, salvo con `animateExit`, para que no se mezcle con la entrada del siguiente.
 * Un elemento que no llegó a entrar del todo no sale: desaparece.
 */
function approach(
  shown: number,
  target: number,
  dt: number,
  duration: number,
  animateExit = false,
) {
  if (target !== 1 && (!animateExit || (target === 2 ? shown < 1 : shown > 1))) return target
  return shown < target
    ? Math.min(target, shown + dt / duration)
    : Math.max(target, shown - dt / duration)
}

/**
 * Monta la animación del portal: el gato de vidrio crece hacia la cámara, se abre a un túnel
 * de anillos de luz y vuelve al final. Todo avanza con el scroll de `section`.
 */
export function createWarp3D(section: HTMLElement, P: Hero3DConfig): Warp3DHandle {
  const canvas = section.querySelector<HTMLCanvasElement>("[data-warp-gl]")!
  const fxCanvas = section.querySelector<HTMLCanvasElement>("[data-warp-fx]")!
  const stage = canvas.parentElement!
  const fx = fxCanvas.getContext("2d")!
  const texts = Array.from(section.querySelectorAll<HTMLElement>("[data-warp-text]"), (el) => {
    const id = el.dataset.warpText ?? ""
    const label = id.match(/^label-(\d+)$/)
    return {
      el,
      chars: splitChars(el),
      group: (label ? "labels" : id) as TextGroup,
      order: label ? Number(label[1]) : 0,
      target: 0,
      wait: 0,
      shown: 0,
    }
  })
  /** Estado del globo (0 → 1 → 2), que entra y sale con las etiquetas. */
  let globeShown = 0
  const riseText = section.querySelector<HTMLElement>("[data-warp-text='c']")
  // Un clic sobre un canvas no quita la selección en Chromium: se hace a mano al pulsar fuera de los textos.
  const onStagePointerDown = (e: PointerEvent) => {
    if (!(e.target as Element).closest("[data-warp-text]")) window.getSelection()?.removeAllRanges()
  }
  stage.addEventListener("pointerdown", onStagePointerDown)

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false })
  renderer.autoClear = false
  renderer.setClearColor(0x000000, 0)
  const gl = renderer.getContext()
  const HDR = !!(
    gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float")
  )
  const FT = HDR ? THREE.HalfFloatType : THREE.UnsignedByteType
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches

  /* Pasadas a pantalla completa */
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const fsGeo = new THREE.BufferGeometry()
  fsGeo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  )
  fsGeo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2))
  const fsMesh = new THREE.Mesh(fsGeo)
  fsMesh.frustumCulled = false
  const fsScene = new THREE.Scene()
  fsScene.add(fsMesh)
  const pass = (mat: THREE.Material, target: THREE.WebGLRenderTarget | null, clear: boolean) => {
    fsMesh.material = mat
    renderer.setRenderTarget(target)
    if (clear) renderer.clear()
    renderer.render(fsScene, fsCam)
  }
  const fsMat = (frag: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({
      vertexShader: FS_VERT,
      fragmentShader: frag,
      uniforms,
      depthTest: false,
      depthWrite: false,
    })

  const res = new THREE.Vector2(1, 1)
  const rtWarp = new THREE.WebGLRenderTarget(1, 1, { samples: 4, depthBuffer: false })
  const fillMat = fsMat(FILL_FRAG, { uColor: { value: new THREE.Color() } })
  const backdropMat = fsMat(BACKDROP_FRAG, {
    tWarp: { value: rtWarp.texture },
    uTunnel: { value: 0 },
    uOpaque: { value: 1 },
    uPage: { value: new THREE.Color() },
  })
  const copyMat = fsMat(COPY_FRAG, { tMap: { value: null } })
  const outputMat = fsMat(OUTPUT_FRAG, {
    tMap: { value: null },
    tTrail: { value: null },
    uStrength: { value: 0.5 },
    uChroma: { value: 0.5 },
    uTint: { value: 0.5 },
    uAspect: { value: 1 },
    uPage: backdropMat.uniforms.uPage,
  })

  /* Rastro del puntero: la misma distorsión que en el hero */
  const trailOpts = {
    type: FT,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  }
  let trA = new THREE.WebGLRenderTarget(TRAIL_SIZE, TRAIL_SIZE, trailOpts)
  let trB = new THREE.WebGLRenderTarget(TRAIL_SIZE, TRAIL_SIZE, trailOpts)
  const trailMat = fsMat(TRAIL_FRAG, {
    tPrev: { value: null },
    uMouse: { value: new THREE.Vector2(0.5, 0.5) },
    uMousePrev: { value: new THREE.Vector2(0.5, 0.5) },
    uVel: { value: new THREE.Vector2() },
    uRadius: { value: 0.07 },
    uDiss: { value: 0.95 },
    uAspect: { value: 1 },
    uForce: { value: 0 },
    uTexel: { value: 1 / TRAIL_SIZE },
  })
  const trailInit = fsMat(TRAIL_INIT_FRAG, {})
  pass(trailInit, trA, true)
  pass(trailInit, trB, true)

  const mouse = new THREE.Vector2(0.5, 0.5)
  const mousePrev = new THREE.Vector2(0.5, 0.5)
  let hasMouse = false
  const hoverQuery = window.matchMedia("(hover: hover) and (pointer: fine)")
  const onPointerMove = (e: PointerEvent) => {
    if (!hoverQuery.matches || e.pointerType !== "mouse") return
    const r = canvas.getBoundingClientRect()
    mouse.set((e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height)
    if (!hasMouse) mousePrev.copy(mouse)
    hasMouse = true
  }
  window.addEventListener("pointermove", onPointerMove, { passive: true })

  function updateTrail() {
    const tu = trailMat.uniforms
    const dx = (mouse.x - mousePrev.x) * (W / H)
    const dy = mouse.y - mousePrev.y
    const sp = Math.hypot(dx, dy)
    const mag = Math.min(sp * 28, 1)
    tu.tPrev.value = trA.texture
    tu.uMouse.value.copy(mouse)
    tu.uMousePrev.value.copy(mousePrev)
    tu.uVel.value.set(sp > 1e-5 ? (dx / sp) * mag : 0, sp > 1e-5 ? (dy / sp) * mag : 0)
    tu.uForce.value = hasMouse ? Math.min(sp * 60, 1) : 0
    pass(trailMat, trB, false)
    ;[trA, trB] = [trB, trA]
    mousePrev.copy(mouse)
  }

  /* Interior: líneas de luz */
  const warpScene = new THREE.Scene()
  const warpCam = new THREE.PerspectiveCamera(66, 1, 0.1, 300)
  const strip = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)
  const linesGeo = new THREE.InstancedBufferGeometry()
  linesGeo.index = strip.index
  linesGeo.setAttribute("position", strip.getAttribute("position"))
  linesGeo.instanceCount = LINE_COUNT
  const attrs: Record<string, number[]> = { aA: [], aR: [], aZ: [], aLen: [], aSpd: [], aSeed: [] }
  const colors = new Float32Array(LINE_COUNT * 3)
  const pickLineColor = createWeightedPicker(AURORA_LINES)
  for (let i = 0; i < LINE_COUNT; i++) {
    attrs.aA.push(Math.random() * Math.PI * 2)
    attrs.aR.push(0.9 + 12 * Math.pow(Math.random(), 0.85))
    attrs.aZ.push(Math.random())
    attrs.aLen.push(3.5 + Math.random() * 9)
    attrs.aSpd.push(0.7 + Math.random() * 0.6)
    attrs.aSeed.push(Math.random())
    pickLineColor().toArray(colors, i * 3)
  }
  for (const k in attrs)
    linesGeo.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(attrs[k]), 1))
  linesGeo.setAttribute("aCol", new THREE.InstancedBufferAttribute(colors, 3))
  const LU = {
    uTravel: { value: 0 },
    uDepth: { value: DEPTH },
    uDensity: { value: 0 },
    uStretch: { value: 1 },
    uWidth: { value: 0 },
    uHole: { value: 0.02 },
    uSpin: { value: 0 },
    uLen: { value: 0 },
    uOp: { value: 0 },
  }
  const lines = new THREE.Mesh(
    linesGeo,
    new THREE.ShaderMaterial({
      vertexShader: LINES_VERT,
      fragmentShader: LINES_FRAG,
      uniforms: LU,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    }),
  )
  lines.frustumCulled = false
  lines.renderOrder = 2
  warpScene.add(lines)

  /* Interior: anillos de luz */
  const RU = {
    uTravel: LU.uTravel,
    uDepth: LU.uDepth,
    uTime: { value: 0 },
    uOp: { value: 1 },
    uC1: { value: new THREE.Color() },
    uC2: { value: new THREE.Color() },
    uC3: { value: new THREE.Color() },
  }
  const rings = new THREE.Mesh(
    new THREE.CylinderGeometry(7, 7, DEPTH, 96, 1, true)
      .rotateX(Math.PI / 2)
      .translate(0, 0, -DEPTH / 2),
    new THREE.ShaderMaterial({
      vertexShader: RINGS_VERT,
      fragmentShader: RINGS_FRAG,
      uniforms: RU,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.BackSide,
    }),
  )
  rings.frustumCulled = false
  rings.renderOrder = 1
  warpScene.add(rings)

  /* Objeto: mismo vidrio que el cursor del hero, que al final muestra el interior (portal) */
  const GU = createGlassUniforms()
  const PU = { uWarp: { value: rtWarp.texture }, uRes: { value: res }, uPortal: { value: 0 } }
  const portalGlass = (side: THREE.Side, back: number) => {
    const m = createGlassMaterial(GU, P.glass.samples, side, back, PU)
    m.fragmentShader = m.fragmentShader
      .replace("precision highp float;", `precision highp float;${PORTAL_UNIFORMS}`)
      .replace("gl_FragColor=vec4(col,1.);", PORTAL_MIX)
    return m
  }
  const glassFront = portalGlass(THREE.FrontSide, 0)
  const glassBack = portalGlass(THREE.BackSide, 1)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200)
  camera.position.set(0, 0, 10)
  const holder = new THREE.Group()
  scene.add(holder)
  const geometry = createCursorGeometry()
  {
    const size = geometry.boundingBox!.getSize(new THREE.Vector3())
    const k = 1.15 / Math.max(size.x, size.y, size.z)
    geometry.scale(k, k, k)
    geometry.computeBoundingBox()
  }
  GU.uYMin.value = geometry.boundingBox!.min.y
  GU.uYMax.value = geometry.boundingBox!.max.y
  const mesh = new THREE.Mesh(geometry, glassFront)
  /** Punto del objeto que queda en el centro de la pantalla durante el zoom. */
  const frontAt = createFrontSampler(geometry)
  const aim = findAim()
  const silhouette = measureSilhouette()
  holder.add(mesh)
  let disposed = false

  /** Distancia (de frente, en unidades del objeto) desde el punto de mira hasta el borde, por dirección. */
  function measureSilhouette() {
    return Array.from({ length: SILHOUETTE_DIRS }, (_, i) => {
      const a = (i / SILHOUETTE_DIRS) * Math.PI * 2
      let lo = 0
      let hi = 2
      for (let k = 0; k < 12; k++) {
        const mid = (lo + hi) / 2
        if (frontAt(aim.x + Math.cos(a) * mid, aim.y + Math.sin(a) * mid) !== null) lo = mid
        else hi = mid
      }
      return lo
    })
  }

  /**
   * Escalas a las que el objeto, de frente y girado `roll` en pantalla, cubre el alto del viewport
   * (por la vertical del centro) y el viewport entero, con el campo de visión `fov`.
   */
  function coverScales(roll: number, fov: number) {
    const halfView = 10 * Math.tan(THREE.MathUtils.degToRad(fov / 2))
    const step = (Math.PI * 2) / SILHOUETTE_DIRS
    const distAt = (screenAngle: number) => {
      const i = Math.round((screenAngle - roll) / step)
      const n = SILHOUETTE_DIRS
      return silhouette[((i % n) + n) % n]
    }
    const height = Math.min(distAt(Math.PI / 2), distAt(-Math.PI / 2))
    // Mayor media altura de un rectángulo con el aspecto del viewport que cabe en la silueta.
    let full = Infinity
    silhouette.forEach((d, i) => {
      const a = i * step + roll
      const reach = Math.min(W / H / Math.abs(Math.cos(a)), 1 / Math.abs(Math.sin(a)))
      full = Math.min(full, d / reach)
    })
    return { height: halfView / height, full: (halfView / full) * S.model.coverMargin }
  }

  /** Muestrea una rejilla de frente y elige el punto del objeto más alejado del contorno: así el objeto tapa toda la pantalla al acercarse. */
  function findAim() {
    const n = 15
    const ext = 0.62
    const pts: { x: number; y: number; hit: THREE.Vector3 | null }[] = []
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = ((i / (n - 1)) * 2 - 1) * ext
        const y = ((j / (n - 1)) * 2 - 1) * ext
        const z = frontAt(x, y)
        pts.push({ x, y, hit: z === null ? null : new THREE.Vector3(x, y, z) })
      }
    const misses = pts.filter((q) => !q.hit)
    let best: THREE.Vector3 | null = null
    let bestD = -Infinity
    for (const q of pts) {
      if (!q.hit) continue
      let d = 9
      for (const m of misses) d = Math.min(d, Math.hypot(q.x - m.x, q.y - m.y))
      d -= Math.hypot(q.x, q.y) * 0.05
      if (d > bestD) {
        bestD = d
        best = q.hit
      }
    }
    return best ?? new THREE.Vector3(0, 0, 0.5)
  }

  /* Tamaños */
  let rtBack: THREE.WebGLRenderTarget
  let rtBack2: THREE.WebGLRenderTarget
  let rtMain: THREE.WebGLRenderTarget
  let W = 1
  let H = 1
  let dpr = 1
  const mobileQuery = window.matchMedia("(hover: none) and (pointer: coarse), (max-width: 767px)")
  function resize() {
    W = canvas.clientWidth || 1
    H = canvas.clientHeight || 1
    const pr =
      Math.min(window.devicePixelRatio || 1, 2) *
      (mobileQuery.matches ? P.render.qualityMobile : P.render.quality)
    renderer.setPixelRatio(pr)
    renderer.setSize(W, H, false)
    renderer.getDrawingBufferSize(res)
    ;[rtBack, rtBack2, rtMain].forEach((t) => t?.dispose())
    const mip = {
      type: FT,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      depthBuffer: true,
    }
    rtBack = new THREE.WebGLRenderTarget(res.x, res.y, mip)
    rtBack2 = new THREE.WebGLRenderTarget(res.x, res.y, mip)
    rtMain = new THREE.WebGLRenderTarget(res.x, res.y, {
      type: FT,
      depthBuffer: true,
      samples: 4,
    })
    rtWarp.setSize(res.x, res.y)
    GU.uMaxLod.value = Math.log2(res.x) * 0.62
    camera.aspect = warpCam.aspect = W / H
    trailMat.uniforms.uAspect.value = outputMat.uniforms.uAspect.value = W / H
    camera.updateProjectionMatrix()
    warpCam.updateProjectionMatrix()
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    fxCanvas.width = W * dpr
    fxCanvas.height = H * dpr
  }

  function sync() {
    syncGlassUniforms(GU, P)
    trailMat.uniforms.uRadius.value = P.trail.radius
    trailMat.uniforms.uDiss.value = P.trail.dissipation
    outputMat.uniforms.uStrength.value = P.trail.strength
    outputMat.uniforms.uChroma.value = P.trail.chroma
    outputMat.uniforms.uTint.value = P.trail.tint
    // Lo que refracta el vidrio: el fondo de la página (sin su transparencia).
    const page = getComputedStyle(document.documentElement)
      .getPropertyValue("--color-background-primary")
      .trim()
    const probe = document.createElement("canvas").getContext("2d")!
    probe.fillStyle = page || "hsl(0 0% 100%)"
    probe.fillRect(0, 0, 1, 1)
    const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
    backdropMat.uniforms.uPage.value.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace)
  }

  /* Figura central (entre las 4 etiquetas): globo dibujado en el canvas 2D, girado por el scroll */
  let globeDrawn = false
  function drawGlobe(q: number, tS: number) {
    const isVisible = q > 0 && q < 1
    if (!isVisible && !globeDrawn) return
    globeDrawn = isVisible
    fx.setTransform(dpr, 0, 0, dpr, 0, 0)
    fx.clearRect(0, 0, W, H)
    if (!isVisible) return
    const R = Math.min(Math.max(W * 0.082, 58), H * 0.16)
    const cx = W / 2
    const cy = H * 0.505
    const shade = 0.7 * Math.min(rmp(q, 0, 0.15), 1 - rmp(q, 0.75, 0.95))
    const vignette = fx.createRadialGradient(cx, cy, 0, cx, cy, R * 2.3)
    vignette.addColorStop(0, `hsl(228 45.5% 2.2% / ${shade})`)
    vignette.addColorStop(0.55, `hsl(228 45.5% 2.2% / ${shade * 0.6})`)
    vignette.addColorStop(1, "hsl(228 45.5% 2.2% / 0)")
    fx.fillStyle = vignette
    fx.fillRect(cx - R * 2.4, cy - R * 2.4, R * 4.8, R * 4.8)

    fx.lineWidth = S.globe.lineWidth
    fx.lineJoin = "round"
    fx.lineCap = "round"
    fx.strokeStyle = S.globe.color
    const turn = tS * S.globe.turnSpeed
    const [ca, sa] = [Math.cos(turn), Math.sin(turn)]
    const [ct, st] = [Math.cos(0.32), Math.sin(0.32)]
    const step = 0.3 / GLOBE.length
    const step2 = 0.2 / GLOBE.length
    GLOBE.forEach((line, i) => {
      const enter = eio(rmp(q, 0.04 + i * step, 0.18 + i * step))
      const leave = eio(rmp(q, 0.66 + i * step2, 0.8 + i * step2))
      const k = enter * (1 - leave)
      if (k <= 0.002) return
      const sc = R * (1 - leave * 0.7)
      const pts = line.map(([x, y, z]) => {
        const x1 = x * ca + z * sa
        const z1 = -x * sa + z * ca
        const y2 = y * ct - z1 * st
        const z2 = y * st + z1 * ct
        const persp = 1 / (1 - z2 * 0.18)
        return [cx + x1 * sc * persp, cy - y2 * sc * persp]
      })
      // El trazo se dibuja progresivamente al entrar.
      const m = enter * (pts.length - 1)
      const mi = Math.floor(m)
      const f = m - mi
      fx.globalAlpha = Math.min(1, k * 1.4)
      fx.beginPath()
      fx.moveTo(pts[0][0], pts[0][1])
      for (let j = 1; j <= mi; j++) fx.lineTo(pts[j][0], pts[j][1])
      if (mi + 1 < pts.length && f > 0)
        fx.lineTo(lerp(pts[mi][0], pts[mi + 1][0], f), lerp(pts[mi][1], pts[mi + 1][1], f))
      fx.stroke()
    })
    fx.globalAlpha = 1
  }

  /* Bucle */
  const blue = new THREE.Color()
  const mid = new THREE.Color()
  const black = raw("hsl(230 38% 3%)")
  const euler = new THREE.Euler()
  const aimOffset = new THREE.Vector3()
  let last = performance.now()
  let lastP = 0
  let lastTS = 0
  let vel = 0
  let stretch = 1
  let travel = 0
  let time = 0
  let running = false

  /* Scroll: el stage es sticky y el scrub suaviza el progreso con el que avanza la animación */
  const scrubbed = { progress: 0 }
  let scrubTween: gsap.core.Tween | null = null
  function createScrollTrigger() {
    scrubTween?.kill()
    scrubTween = gsap.to(scrubbed, {
      progress: 1,
      ease: "none",
      scrollTrigger: { trigger: section, start: "top bottom", end: "bottom top", scrub: S.scrub },
    })
  }

  // Va en el ticker de GSAP, después de que Lenis mueva el scroll en ese mismo frame: con un rAF
  // propio podía leer la posición del frame anterior y el modelo temblaba al seguir a la página.
  function frame() {
    const rect = section.getBoundingClientRect()
    const onScreen = rect.bottom > 0 && rect.top < window.innerHeight
    if (!onScreen) {
      document.documentElement.removeAttribute("data-dark-backdrop")
      return
    }

    const now = performance.now()
    const dt = Math.max(0, Math.min((now - last) / 1000, 0.05))
    last = now
    time += dt

    const top = rect.top
    // La animación se calcula con el borde superior que corresponde al scroll suavizado por el scrub;
    // lo que va pegado a la página (la posición del stage) usa el real.
    const st = scrubTween?.scrollTrigger
    const smoothedTop = st ? top + st.scroll() - lerp(st.start, st.end, scrubbed.progress) : top
    const M = S.model
    // Alto del stage (100svh) y no innerHeight: la barra dinámica del navegador móvil cambia
    // innerHeight al hacer scroll y movería la animación.
    const span = Math.max(1, rect.height - H)
    // El retraso del scrub se agota al salir de la sección: tras un salto (arrastrar la barra de
    // scroll, atajos) el túnel seguiría a la vista junto a la sección vecina.
    const maxLagUp = Math.max(0, H / 2 - top)
    const maxLagDown = Math.max(0, H / 2 + top + span)
    const scrubTop = Math.min(Math.max(smoothedTop, top - maxLagUp), top + maxLagDown)
    const p = clamp01(-scrubTop / span)
    /** Borde superior del stage (fijado por sticky) en el viewport. */
    const stageTop = Math.min(Math.max(top, 0), top + rect.height - H)
    // Posiciones del borde superior de la sección (px en el viewport) entre las que crece el modelo:
    // desde que su posición inicial llega al centro del viewport (aunque el progreso aún no haya
    // empezado) hasta `zoomInEnd`.
    const zoomStartTop = H * (0.5 - M.startY)
    const zoomEndTop = Math.min(zoomStartTop - 1, -M.zoomInEnd * span)
    // La salida es el espejo de la entrada: termina con la página ya en movimiento, para que el
    // stage no se quede fijo sin que nada avance (o menos, si no queda página por debajo).
    const scrollBelow = ScrollTrigger.maxScroll(window) - (window.scrollY + top + span)
    const exitEndTop = -span - Math.max(0, Math.min(zoomStartTop, scrollBelow))
    const exit = rmp(-scrubTop, M.zoomOutStart * span, -exitEndTop)
    vel = lerp(vel, Math.abs(p - lastP) / Math.max(dt, 1e-3), 0.12)
    lastP = p
    // Reloj del scroll: solo avanza (o retrocede) mientras se hace scroll.
    const tS = p * S.interior.scrollSeconds
    const dS = tS - lastTS
    lastTS = tS

    /* Pose del objeto: crece hacia la cámara hasta volverse portal y, al final, sale de él */
    const base = M.size * Math.min(1, W / H / 1.5) ** 0.6
    // El modelo nunca se traslada: va con la página desde su posición en el stage hasta llegar al
    // centro vertical del viewport, y ahí se queda (crece y gira) hasta que la página lo vuelve a
    // llevar desde su posición final.
    const modelViewportY =
      p < 0.5 ? Math.max(stageTop + M.startY * H, H / 2) : Math.min(stageTop + M.endY * H, H / 2)
    /** 1 = en reposo, 0 = con el punto de mira centrado para el zoom. */
    let rest
    /** Zoom hacia la cámara en escala logarítmica (0 = reposo, 1 = cubre la pantalla). */
    let zoom
    let s: number, show: boolean
    // El zoom llega justo a la escala que cubre toda la pantalla: no hay scroll de más con el
    // objeto tapándolo todo.
    const scale = p < 0.5 ? base : base * M.endScale
    const zoomLog = Math.log(coverScales(M.rest.z, M.fovZoom).full / scale)
    if (p < 0.5) {
      const e = rmp(-scrubTop, -zoomStartTop, -zoomEndTop)
      rest = 1 - sstep(rmp(e, 0, 0.3))
      // Crece desde el primer momento y acelera hacia el final: al cubrir la pantalla no queda scroll de más.
      zoom = e ** 1.6
      show = e < 1
    } else {
      rest = sstep(rmp(exit, 0.7, 1))
      zoom = (1 - exit) ** 1.6
      show = exit > 0
    }
    s = scale * Math.exp(zoomLog * zoom)
    // Da una vuelta completa sobre sí mismo mientras crece, sin perder su giro en diagonal a la
    // izquierda. La vuelta termina antes de que el zoom sea grande: de canto y a gran escala el
    // objeto atravesaría la cámara.
    const spin = sstep(rmp(zoom, 0, 0.45)) * (p < 0.5 ? 1 : -1)
    const upright = 1 - sstep(rmp(zoom, 0, 0.3))
    const rx = M.rest.x * upright
    const ry = M.rest.y * upright + Math.PI * 2 * M.spins * spin
    const rz = M.rest.z
    const fov = lerp(M.fovRest, M.fovZoom, zoom)
    // El interior se ve a través del objeto desde que cubre el alto del viewport hasta que lo cubre entero.
    const cover = coverScales(rz, fov)
    const portal =
      zoom > 0.3 ? sstep(rmp(Math.log(s), Math.log(cover.height), Math.log(cover.full))) : 0
    // El túnel ya está abierto: ocupa toda la pantalla cuando el objeto (que lo muestra dentro) no está.
    const inTunnel = !show || portal > 0.5
    stage.toggleAttribute("data-dark", inTunnel)
    document.documentElement.toggleAttribute("data-dark-backdrop", inTunnel)
    // El modelo se sitúa desplazando el centro de la proyección (no el objeto): así crece y gira
    // con la misma perspectiva esté donde esté.
    camera.fov = fov
    camera.updateProjectionMatrix()
    camera.projectionMatrix.elements[9] = (2 * (modelViewportY - stageTop)) / H - 1
    holder.visible = show
    PU.uPortal.value = portal
    holder.quaternion.setFromEuler(euler.set(rx, ry, rz))
    holder.scale.setScalar(s)
    aimOffset.copy(aim).multiply(holder.scale).applyQuaternion(holder.quaternion)
    holder.position.copy(aimOffset).multiplyScalar(rest - 1)

    /* Interior: anillos de luz con líneas */
    const I = S.interior
    const speed =
      curve(p, [
        [0.1, 0.022],
        [0.25, 0.04],
        [0.45, 0.055],
        [0.6, 0.075],
        [0.76, 0.12],
        [0.82, 0.1],
        [0.9, 0.04],
      ]) *
      (reduceMotion ? 0.3 : 1) *
      I.speed
    stretch = lerp(stretch, 1 + Math.min(vel * I.stretch, 2.6), 1 - Math.exp(-dt * 5.5))
    travel += dS * speed * (0.8 + 0.6 * (stretch - 1))
    LU.uTravel.value = travel
    LU.uStretch.value = stretch
    LU.uDensity.value =
      curve(p, [
        [0.12, 0.12],
        [0.22, 0.16],
        [0.4, 0.3],
        [0.56, 0.6],
        [0.72, 1],
        [0.84, 1],
        [0.9, 0.7],
      ]) *
      0.74 *
      I.density
    LU.uHole.value = curve(p, [
      [0.53, 0.02],
      [0.6, 0.055],
      [0.69, 0.06],
      [0.745, 0.17],
      [0.775, 0.17],
      [0.81, 0.02],
    ])
    LU.uSpin.value = tS * 0.015 * I.twist
    LU.uOp.value = I.linesOpacity
    LU.uWidth.value = 0.04 * I.width
    LU.uLen.value = I.linesLength * I.length
    RU.uC1.value.copy(raw(I.ringColors[0]))
    RU.uC2.value.copy(raw(I.ringColors[1]))
    RU.uC3.value.copy(raw(I.ringColors[2]))
    RU.uTime.value = tS

    // Fondo del túnel: del color del vidrio a negro y de vuelta.
    blue.copy(raw(P.glass.colTop))
    mid.copy(blue).multiplyScalar(0.42)
    const [from, to, t]: [THREE.Color, THREE.Color, number] =
      p < 0.5
        ? show
          ? [blue, mid, portal]
          : [mid, black, rmp(p, M.zoomInEnd, M.zoomInEnd + 0.04)]
        : show
          ? [mid, blue, 1 - portal]
          : [black, mid, rmp(p, M.zoomOutStart - 0.03, M.zoomOutStart)]
    fillMat.uniforms.uColor.value.copy(from).lerp(to, t)

    /* Render */
    GU.uTime.value = time
    camera.updateMatrixWorld()
    GU.uProjView.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    backdropMat.uniforms.uTunnel.value = show ? 0 : 1

    if (!show || portal > 0.001) {
      pass(fillMat, rtWarp, false)
      renderer.render(warpScene, warpCam)
    }

    let backTex = rtBack.texture
    if (holder.visible) {
      // Lo que se ve a través del vidrio (página o túnel) y, encima, sus caras traseras.
      backdropMat.uniforms.uOpaque.value = 1
      pass(backdropMat, rtBack, true)
      if (P.glass.backside) {
        copyMat.uniforms.tMap.value = rtBack.texture
        pass(copyMat, rtBack2, true)
        mesh.material = glassBack
        glassBack.uniforms.tBack.value = rtBack.texture
        renderer.render(scene, camera)
        backTex = rtBack2.texture
      }
    }

    backdropMat.uniforms.uOpaque.value = 0
    pass(backdropMat, rtMain, true)
    if (holder.visible) {
      mesh.material = glassFront
      glassFront.uniforms.tBack.value = backTex
      renderer.render(scene, camera)
    }
    if (hoverQuery.matches) updateTrail()
    outputMat.uniforms.tMap.value = rtMain.texture
    outputMat.uniforms.tTrail.value = trA.texture
    pass(outputMat, null, true)

    /* Elementos del túnel */
    // Al cruzar un umbral, el elemento anterior desaparece al instante y el nuevo entra completo en
    // un tiempo fijo, sin quedarse a medias si el scroll se detiene. Excepciones: «Ideas» sale
    // animado al volver hacia arriba, y el globo sale animado mientras el siguiente texto espera.
    const globeTarget = groupTarget("labels", p)
    globeShown = approach(
      globeShown,
      globeTarget,
      dt,
      globeTarget === 2 ? S.globe.exitDuration : S.globe.duration,
      globeTarget === 2 && inTunnel,
    )
    const globeLeaving = globeTarget === 2 && globeShown < 2
    // Mismo trazado que antes por scroll: entra del todo en q = 0.48 y sale entre 0.66 y 1.
    drawGlobe(globeShown <= 1 ? globeShown * 0.48 : 0.66 + (globeShown - 1) * 0.34, tS)
    texts.forEach((text) => {
      const target =
        globeLeaving && text.group === "labels"
          ? 1
          : globeLeaving && text.group === "c"
            ? 0
            : groupTarget(text.group, p)
      if (target !== text.target) {
        text.target = target
        text.wait = text.order * S.texts.labelStagger
      }
      if (text.wait > 0 && target === 1) text.wait -= dt
      else
        text.shown = approach(
          text.shown,
          target,
          dt,
          TEXT_ENTER_SECONDS / S.texts.speed,
          text.group === "a" && target === 0 && top <= 0,
        )
      reveal(text.chars, text.shown, S.texts.letterSpread)
      // Solo se puede seleccionar el texto que está a la vista.
      text.el.toggleAttribute("data-hidden", target !== 1)
    })
    if (riseText) {
      const up = exit ** 2 * S.texts.rise
      riseText.style.translate = `0 ${-up * 100}svh`
    }
  }

  // Si la sección está en pantalla se comprueba en cada frame y no con un IntersectionObserver, que
  // avisa después de pintar: tras un salto de scroll se vería un instante el último frame dibujado.
  let compiled = false
  const start = () => {
    if (running || disposed || !compiled || document.hidden) return
    last = performance.now()
    running = true
    gsap.ticker.add(frame)
  }
  const stop = () => {
    gsap.ticker.remove(frame)
    running = false
  }
  const onVisibility = () => (document.hidden ? stop() : start())
  document.addEventListener("visibilitychange", onVisibility)
  const ro = new ResizeObserver(() => resize())
  ro.observe(canvas)

  /**
   * Compila los shaders sin bloquear el hilo antes del primer frame. Cada material se prepara con su
   * destino puesto porque el programa depende de su espacio de color.
   */
  function compileShaders() {
    const compile = (
      target: THREE.WebGLRenderTarget | null,
      sceneToCompile: THREE.Scene,
      cam: THREE.Camera,
    ) => {
      renderer.setRenderTarget(target)
      return renderer.compileAsync(sceneToCompile, cam)
    }
    const compilePass = (material: THREE.Material, target: THREE.WebGLRenderTarget | null) => {
      fsMesh.material = material
      return compile(target, fsScene, fsCam)
    }
    const compileGlass = (material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget) => {
      mesh.material = material
      return compile(target, scene, camera)
    }
    return Promise.all([
      compilePass(fillMat, rtWarp),
      compile(rtWarp, warpScene, warpCam),
      compilePass(backdropMat, rtBack),
      compilePass(copyMat, rtBack2),
      compileGlass(glassBack, rtBack2),
      compileGlass(glassFront, rtMain),
      compilePass(outputMat, null),
    ])
  }

  resize()
  sync()
  compileShaders().then(() => {
    compiled = true
    start()
  })

  function update(next: Hero3DConfig) {
    P = next
    resize()
    sync()
  }

  /** Aplica los ajustes que no se leen en cada frame. */
  function refresh() {
    section.style.blockSize = `${S.sectionHeight}svh`
    createScrollTrigger()
  }

  function dispose() {
    disposed = true
    document.documentElement.removeAttribute("data-dark-backdrop")
    window.removeEventListener("pointermove", onPointerMove)
    stage.removeEventListener("pointerdown", onStagePointerDown)
    stop()
    scrubTween?.kill()
    ro.disconnect()
    document.removeEventListener("visibilitychange", onVisibility)
    ;[rtBack, rtBack2, rtMain, rtWarp, trA, trB].forEach((t) => t.dispose())
    ;[scene, warpScene].forEach((sc) =>
      sc.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          ;(o.material as THREE.Material).dispose()
        }
      }),
    )
    ;[glassFront, glassBack, fillMat, backdropMat, copyMat, outputMat, trailMat, trailInit].forEach(
      (m) => m.dispose(),
    )
    fsGeo.dispose()
    renderer.dispose()
  }

  return { update, refresh, dispose }
}
