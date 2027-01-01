import * as THREE from "three"
import { onScroll } from "@/lib/smooth-scroll"
import type { Hero3DConfig } from "./config"
import { ART, stickerCanvas } from "./stickers"
import { createStickerWear } from "./wear"
import {
  BG_FRAG,
  COPY_FRAG,
  DOTS_FRAG,
  FINAL_FRAG,
  FS_VERT,
  TRAIL_FRAG,
  TRAIL_INIT_FRAG,
} from "./shaders"
import { markHero3DReady } from "./ready"
import { parseGLB } from "./glb"
import { createCursorGeometry } from "./cursor"
import { createGlassMaterial, createGlassUniforms, setHsl, syncGlassUniforms } from "./glass"

export type { Hero3DConfig } from "./config"
export { HERO_3D_DEFAULTS, resolveHero3DConfig } from "./config"

export interface Hero3DHandle {
  /** Cambia la configuración en caliente (p. ej. al cambiar de tema) */
  update(config: Hero3DConfig): void
  dispose(): void
}

const NOOP_HANDLE: Hero3DHandle = { update() {}, dispose() {} }

/** Ancho del modelo en unidades de mundo a escala 1. */
const MODEL_W = 7.3
/** Resolución del campo del rastro. */
const TR = 256
const MIN_DOT_CELL_PX = 5
/** Tiempo sin mover el cursor tras el que su rastro y el paralaje ya se han asentado. */
const POINTER_IDLE_MS = 2500

const rad = THREE.MathUtils.degToRad
const frac = (x: number) => x - Math.floor(x)
const h1 = (n: number) => frac(Math.sin(n * 127.1 + 311.7) * 43758.5453)

/** Estado de la cinta de stickers que sobrevive a recargas dentro de la misma pestaña. */
interface StickerSnapshot {
  slots: number[]
  seed: number
  stTime: number
  stWob: number
}

const STICKER_SNAPSHOT_KEY = "hero-3d:stickers"

function readStickerSnapshot(): StickerSnapshot | null {
  try {
    const snapshot = JSON.parse(sessionStorage.getItem(STICKER_SNAPSHOT_KEY) ?? "null")
    // Si cambió el número de stickers, el orden guardado ya no sirve.
    return snapshot?.slots?.length === ART.length ? snapshot : null
  } catch {
    return null
  }
}

/**
 * Monta el hero 3D (modelo de vidrio, fondo de luz, stickers, cursor 3D y rastro) en un canvas.
 * El canvas toma el tamaño de su contenedor. Devuelve un control para actualizar la config o desmontarlo.
 */
export function createHero3D(
  canvas: HTMLCanvasElement,
  P: Hero3DConfig,
  modelUrl: string,
): Hero3DHandle {
  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
    })
  } catch {
    console.warn("[hero-3d] WebGL no disponible")
    return NOOP_HANDLE
  }
  if (!renderer.capabilities.isWebGL2) {
    console.warn("[hero-3d] Se necesita WebGL 2")
    renderer.dispose()
    return NOOP_HANDLE
  }
  renderer.autoClear = false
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

  /* Fondo */
  const bgMat = fsMat(BG_FRAG, {
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uAngle: { value: 0 },
    uScale: { value: 1 },
    uStretch: { value: 3 },
    uCoverage: { value: 0.5 },
    uSoft: { value: 0.2 },
    uChroma: { value: 0.5 },
    uVar: { value: 1 },
    uInt: { value: 1 },
    uBlend: { value: 0 },
    uHaloAmt: { value: 0.45 },
    uSky: { value: new THREE.Color() },
    uSkyB: { value: new THREE.Color() },
    uLightA: { value: new THREE.Color() },
    uLightB: { value: new THREE.Color() },
    uHalo: { value: new THREE.Color() },
  })
  const copyMat = fsMat(COPY_FRAG, { tMap: { value: null } })
  // Amplía el fondo, pintado a media resolución, al tamaño de la escena (bajo stickers y vidrio).
  const bgComposeMat = fsMat(COPY_FRAG, { tMap: { value: null } })

  /* Vidrio: uniforms compartidos por las caras frontal y trasera */
  const GU = createGlassUniforms()
  const glassMat = (side: THREE.Side, back: number, extra: Record<string, THREE.IUniform> = {}) =>
    createGlassMaterial(GU, P.glass.samples, side, back, extra)
  const glassFront = glassMat(THREE.FrontSide, 0)
  const glassBack = glassMat(THREE.BackSide, 1)

  /* Escena */
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100)
  camera.position.set(0, 0, 12)

  const modelPivot = new THREE.Group()
  scene.add(modelPivot)
  let glassMesh: THREE.Mesh | null = null
  /** Alto del modelo normalizado (ancho = MODEL_W); se actualiza al cargar el GLB. */
  let modelH = MODEL_W * 0.32
  let disposed = false
  /** El modelo ya está en la escena; se avisa tras pintarlo en el primer frame. */
  let modelPending = false

  fetch(modelUrl)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.arrayBuffer()
    })
    .then((buf) => {
      if (disposed) return
      const g = parseGLB(buf)
      g.computeBoundingBox()
      const bb = g.boundingBox!
      const c = bb.getCenter(new THREE.Vector3())
      const s = MODEL_W / (bb.max.x - bb.min.x)
      g.translate(-c.x, -c.y, -c.z)
      g.scale(s, s, s)
      g.computeBoundingBox()
      g.computeBoundingSphere()
      GU.uYMin.value = g.boundingBox!.min.y
      GU.uYMax.value = g.boundingBox!.max.y
      modelH = g.boundingBox!.max.y - g.boundingBox!.min.y
      glassMesh = new THREE.Mesh(g, glassFront)
      modelPivot.add(glassMesh)
      // Si el canvas no está renderizando (fuera de pantalla / pestaña oculta) no habrá frame que lo confirme.
      if (rafId) modelPending = true
      else markHero3DReady()
    })
    .catch((e) => {
      console.warn("[hero-3d] No se pudo cargar el modelo:", e)
      markHero3DReady()
    })

  /* Stickers */
  const stickerGroup = new THREE.Group()
  scene.add(stickerGroup)
  const stGeo = new THREE.PlaneGeometry(1, 1)
  // Posición inicial aleatoria en cada visita: se baraja el orden de entrada y se desplazan los
  // carriles con un offset común, así la separación entre stickers (proporción áurea) se mantiene.
  // Al recargar la pestaña se retoma la cinta donde estaba.
  const snapshot = P.stickers.prefill ? null : readStickerSnapshot()
  const slots = snapshot?.slots ?? ART.map((_, i) => i)
  if (!snapshot) {
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[slots[i], slots[j]] = [slots[j], slots[i]]
    }
  }
  const seed = snapshot?.seed ?? Math.floor(Math.random() * 1000)
  const applyWear = createStickerWear(P.stickers.wear)
  const stickers = ART.map(([draw, border], i) => {
    const tex = new THREE.CanvasTexture(applyWear(stickerCanvas(draw, border), i))
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    const m = new THREE.Mesh(
      stGeo,
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    )
    m.userData = {
      i,
      /** Clave del recorrido (carril, profundidad, diagonal): aleatoria por carga */
      slot: slots[i],
      key: slots[i] + seed,
      phase: frac(slots[i] * 0.618034 + 0.11),
      speed: 0.85 + h1(i) * 0.3,
      size: 0.95 + h1(i + 40) * 0.35,
      rot: (h1(i + 80) - 0.5) * 1.1,
      wob: 0.6 + h1(i + 120) * 0.8,
      on: true,
      front: false,
    }
    stickerGroup.add(m)
    return m
  })

  const cursorPivot = new THREE.Group()
  scene.add(cursorPivot)
  const cursorY = { uYMin: { value: -1 }, uYMax: { value: 1 } }
  const cursorFront = glassMat(THREE.FrontSide, 0, cursorY)
  const cursorBack = glassMat(THREE.BackSide, 1, cursorY)
  const cursorGeo = createCursorGeometry()
  cursorY.uYMin.value = cursorGeo.boundingBox!.min.y
  cursorY.uYMax.value = cursorGeo.boundingBox!.max.y
  const cursorMesh = new THREE.Mesh(cursorGeo, cursorFront)
  cursorMesh.scale.setScalar(0.62)
  cursorPivot.add(cursorMesh)

  /* Rastro del puntero */
  const trOpts = {
    type: FT,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  }
  let trA = new THREE.WebGLRenderTarget(TR, TR, trOpts)
  let trB = new THREE.WebGLRenderTarget(TR, TR, trOpts)
  const trailMat = fsMat(TRAIL_FRAG, {
    tPrev: { value: null },
    uMouse: { value: new THREE.Vector2(0.5, 0.5) },
    uMousePrev: { value: new THREE.Vector2(0.5, 0.5) },
    uVel: { value: new THREE.Vector2() },
    uRadius: { value: 0.07 },
    uDiss: { value: 0.95 },
    uAspect: { value: 1 },
    uForce: { value: 0 },
    uTexel: { value: 1 / TR },
  })
  const trailInit = fsMat(TRAIL_INIT_FRAG, {})
  pass(trailInit, trA, true)
  pass(trailInit, trB, true)

  /* Compuesto final */
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: null },
    tTrail: { value: null },
    uStrength: { value: 0.5 },
    uChroma: { value: 0.5 },
    uTint: { value: 0.5 },
    uAspect: { value: 1 },
  })

  /* Rejilla de puntos por encima de todo: tapa el hero al llegar a la sección siguiente */
  const dotsMat = new THREE.ShaderMaterial({
    vertexShader: FS_VERT,
    fragmentShader: DOTS_FRAG,
    uniforms: {
      uRes: { value: new THREE.Vector2(1, 1) },
      uScale: { value: 1 },
      uCell: { value: 12 },
      uRound: { value: 0 },
      uSize: { value: 0 },
      uColor: { value: new THREE.Color() },
      uAlpha: { value: 1 },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  })

  let rtBg: THREE.WebGLRenderTarget,
    rtBack: THREE.WebGLRenderTarget,
    rtBack2: THREE.WebGLRenderTarget
  let rtMain: THREE.WebGLRenderTarget
  let visW = 1
  let visH = 1
  /** Subida (en unidades de mundo) para centrar el modelo en el hero y no en el canvas. */
  let centerY = 0
  let dotsMaxSize = 1
  let coveredFrameDrawn = false

  const mobileQuery = window.matchMedia("(hover: none) and (pointer: coarse), (max-width: 767px)")
  let isMobile = mobileQuery.matches
  // El canvas mide 100lvh (fondo sin huecos al ocultarse la barra dinámica) y el hero 100svh:
  // el modelo se centra en el alto del hero, así no salta cuando la barra aparece o desaparece.
  const scrollEl = document.querySelector<HTMLElement>("[data-hero-scroll]")
  function resize() {
    coveredFrameDrawn = false
    const cw = canvas.clientWidth || 1
    const ch = canvas.clientHeight || 1
    isMobile = mobileQuery.matches
    const pr =
      Math.min(window.devicePixelRatio || 1, 2) *
      (isMobile ? P.render.qualityMobile : P.render.quality)
    renderer.setPixelRatio(pr)
    renderer.setSize(cw, ch, false)
    const W = Math.max(2, Math.floor(cw * pr))
    const H = Math.max(2, Math.floor(ch * pr))
    ;[rtBg, rtBack, rtBack2, rtMain].forEach((t) => t?.dispose())
    const lin = {
      type: FT,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    }
    const mip = {
      type: FT,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      depthBuffer: true,
    }
    rtBg = new THREE.WebGLRenderTarget(W >> 1, H >> 1, lin)
    rtBack = new THREE.WebGLRenderTarget(W, H, mip)
    rtBack2 = new THREE.WebGLRenderTarget(W, H, mip)
    rtMain = new THREE.WebGLRenderTarget(W, H, {
      type: FT,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      samples: 4,
    })
    camera.aspect = cw / ch
    camera.updateProjectionMatrix()
    visH = 2 * camera.position.z * Math.tan(rad(camera.fov / 2))
    visW = visH * camera.aspect
    const heroH = scrollEl ? Math.min(ch, scrollEl.clientHeight || ch) : ch
    centerY = ((ch - heroH) / 2 / ch) * visH
    const asp = cw / ch
    bgMat.uniforms.uAspect.value = asp
    trailMat.uniforms.uAspect.value = asp
    finalMat.uniforms.uAspect.value = asp
    GU.uMaxLod.value = Math.log2(W) * 0.62
    dotsMat.uniforms.uRes.value.set(W, H)
    const dpr = window.devicePixelRatio || 1
    // Con celdas más pequeñas el hueco entre círculos no llega a dibujar la estrella.
    const dotCell = Math.max(MIN_DOT_CELL_PX, Math.round(P.scroll.dotCell * dpr))
    dotsMat.uniforms.uScale.value = pr / dpr
    dotsMat.uniforms.uCell.value = dotCell
    const dotRound = Math.min(1, Math.max(0, P.scroll.dotRound / 100))
    dotsMat.uniforms.uRound.value = dotRound
    // La rejilla termina tapando el fondo por completo: un círculo inscrito solo cubre su celda
    // entera cuando su diámetro llega a la diagonal (√2 veces el lado).
    dotsMaxSize = dotRound > 0 ? Math.SQRT2 : 1
  }

  const colorProbe = Object.assign(document.createElement("canvas"), {
    width: 1,
    height: 1,
  }).getContext("2d", { willReadFrequently: true })!
  // Pintar el color en un píxel acepta cualquier sintaxis CSS (alfa, oklch, color-mix…) y lo devuelve en sRGB.
  function readCssColor(css: string) {
    colorProbe.clearRect(0, 0, 1, 1)
    colorProbe.fillStyle = css
    colorProbe.fillRect(0, 0, 1, 1)
    return colorProbe.getImageData(0, 0, 1, 1).data
  }

  /* Uniforms a partir de la configuración (al montar y en cada update) */
  function sync() {
    coveredFrameDrawn = false
    syncGlassUniforms(GU, P)
    const b = bgMat.uniforms
    setHsl(b.uSky.value, P.background.sky)
    setHsl(b.uSkyB.value, P.background.skyB)
    setHsl(b.uLightA.value, P.background.lightA)
    setHsl(b.uLightB.value, P.background.lightB)
    setHsl(b.uHalo.value, P.background.halo)
    b.uVar.value = P.background.mix
    b.uInt.value = P.background.intensity
    b.uBlend.value = P.background.blend
    b.uHaloAmt.value = P.background.haloAmount
    b.uAngle.value = rad(P.background.angle)
    b.uScale.value = P.background.scale
    b.uStretch.value = P.background.stretch
    b.uCoverage.value = P.background.coverage
    b.uSoft.value = P.background.softness
    b.uChroma.value = P.background.chroma
    trailMat.uniforms.uRadius.value = P.trail.radius
    trailMat.uniforms.uDiss.value = P.trail.dissipation
    const f = finalMat.uniforms
    f.uStrength.value = P.trail.strength
    f.uChroma.value = P.trail.chroma
    f.uTint.value = P.trail.tint
    // El compuesto final ya sale en sRGB, así que el color del tema se pasa tal cual (sin linealizar).
    const dotColor = getComputedStyle(document.documentElement)
      .getPropertyValue("--color-background-primary")
      .trim()
    if (dotColor) {
      const [r, g, bl, a] = readCssColor(dotColor)
      dotsMat.uniforms.uColor.value.setRGB(r / 255, g / 255, bl / 255)
      dotsMat.uniforms.uAlpha.value = a / 255
    }
  }

  /* Puntero: mouseSm va de -1 a 1 en cada eje; cuatro curvas de seguimiento independientes de los fps. */
  const mouse = new THREE.Vector2(0.5, 0.5)
  const mousePrev = new THREE.Vector2(0.5, 0.5)
  const mouseSm = new THREE.Vector2(0, 0)
  const mouseVel = new THREE.Vector2(0, 0)
  let hasMouse = false
  let lastPointerMove = -Infinity
  // Sin hover (móvil/táctil) no hay paralaje ni rastro: el modelo queda quieto y se omite la pasada del rastro.
  const hoverQuery = window.matchMedia("(hover: hover) and (pointer: fine)")
  let canHover = hoverQuery.matches
  const onHoverChange = () => {
    canHover = hoverQuery.matches
    if (canHover) return
    hasMouse = false
    mouse.set(0.5, 0.5)
    mousePrev.set(0.5, 0.5)
    pass(trailInit, trA, true)
    pass(trailInit, trB, true)
  }
  hoverQuery.addEventListener("change", onHoverChange)
  function followPointer(dt: number) {
    const tx = (mouse.x - 0.5) * 2
    const ty = (mouse.y - 0.5) * 2
    const sp = P.model.parallaxSpeed
    if (P.model.parallaxEase === "linear") {
      const dx = tx - mouseSm.x
      const dy = ty - mouseSm.y
      const len = Math.hypot(dx, dy)
      const step = sp * 0.6 * dt
      if (len <= step || len === 0) mouseSm.set(tx, ty)
      else {
        mouseSm.x += (dx / len) * step
        mouseSm.y += (dy / len) * step
      }
      mouseVel.set(0, 0)
    } else if (P.model.parallaxEase === "smooth") {
      const w = sp * 1.6
      const e = Math.exp(-w * dt)
      let x = mouseSm.x - tx
      let t = (mouseVel.x + w * x) * dt
      mouseVel.x = (mouseVel.x - w * t) * e
      mouseSm.x = tx + (x + t) * e
      x = mouseSm.y - ty
      t = (mouseVel.y + w * x) * dt
      mouseVel.y = (mouseVel.y - w * t) * e
      mouseSm.y = ty + (x + t) * e
    } else if (P.model.parallaxEase === "spring") {
      const w = sp * 2
      const z = P.model.parallaxDamping
      const n = Math.max(1, Math.ceil(dt * 240))
      const h = dt / n
      for (let i = 0; i < n; i++) {
        mouseVel.x += (-w * w * (mouseSm.x - tx) - 2 * z * w * mouseVel.x) * h
        mouseVel.y += (-w * w * (mouseSm.y - ty) - 2 * z * w * mouseVel.y) * h
        mouseSm.x += mouseVel.x * h
        mouseSm.y += mouseVel.y * h
      }
    } else {
      const k = 1 - Math.exp(-sp * dt)
      mouseSm.x += (tx - mouseSm.x) * k
      mouseSm.y += (ty - mouseSm.y) * k
      mouseVel.set(0, 0)
    }
  }
  const onPointerMove = (e: PointerEvent) => {
    if (!canHover || e.pointerType !== "mouse") return
    const r = canvas.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width
    const y = 1 - (e.clientY - r.top) / r.height
    if (!hasMouse) {
      mousePrev.set(x, y)
      hasMouse = true
    }
    mouse.set(x, y)
    lastPointerMove = performance.now()
  }
  window.addEventListener("pointermove", onPointerMove, { passive: true })

  /* Bucle */
  const projView = new THREE.Matrix4()
  let time = reduceMotion ? 40 : 0
  let last = performance.now()
  let rafId = 0
  let visible = true
  const motion = reduceMotion ? 0.25 : 1

  // Entrada de los stickers: todos esperan por encima del viewport hasta que termina el splash screen
  // y, desde ahí, van entrando uno a uno con el mismo ritmo de la cinta. Al soltarse, el reloj salta
  // al instante en que el primero asoma por el borde superior, sin espera.
  // Con movimiento reducido, con `prefill` o si se retoma una cinta guardada, arrancan ya repartidos.
  const prefilled = reduceMotion || P.stickers.prefill
  let stTime = snapshot?.stTime ?? (prefilled ? 40 : 0)
  let stPrimed = prefilled || !!snapshot
  let released =
    reduceMotion ||
    document.documentElement.hasAttribute("data-splash-done") ||
    !document.querySelector("[data-splash-screen]")
  const onSplashDone = () => (released = true)
  // Scale-in del modelo (y su cursor) al soltarse el splash; 0-1.
  let intro = reduceMotion || P.model.intro <= 0 ? 1 : 0
  const easeOutQuart = (x: number) => 1 - Math.pow(1 - x, 4)
  if (!released) window.addEventListener("splash:done", onSplashDone, { once: true })

  // Scroll: progreso 0-1 a lo largo de [data-hero-scroll] (el hero), hasta que llega la sección siguiente.
  // Se mide en el evento de scroll de Lenis, que ya llega suavizado (sin suavizado propio en el bucle).
  let scrollP = 0
  // Desplazamiento del hero en alturas de viewport (sin suavizar ni limitar a 1): el modelo sube con
  // la sección como si estuviera dentro de ella, mientras el fondo y los stickers siguen fijos.
  let heroShift = 0
  // Fase «proyectos» (stickers congelados + puntos): sube con el hero y baja al entrar
  // [data-hero-return] (el footer), que deshace la animación.
  let projectsP = 0
  const returnEl = document.querySelector<HTMLElement>("[data-hero-return]")
  let stWob = snapshot?.stWob ?? time // reloj del balanceo de los stickers (se congela con el scroll)
  const saveStickers = () => {
    // Sin cebar, los stickers aún no han entrado: la próxima carga debe hacer la entrada completa.
    if (!stPrimed || P.stickers.prefill) return
    try {
      const state: StickerSnapshot = { slots, seed, stTime, stWob }
      sessionStorage.setItem(STICKER_SNAPSHOT_KEY, JSON.stringify(state))
    } catch {}
  }
  window.addEventListener("pagehide", saveStickers)
  const measureScroll = () => {
    if (!scrollEl) return
    const r = scrollEl.getBoundingClientRect()
    heroShift = Math.max(0, -r.top / Math.max(1, r.height))
    scrollP = Math.min(1, heroShift)
    let returnP = 0
    if (returnEl) {
      const f = returnEl.getBoundingClientRect()
      const span = Math.max(1, Math.min(f.height, window.innerHeight))
      returnP = Math.min(1, Math.max(0, (window.innerHeight - f.top) / span))
    }
    projectsP = scrollP * (1 - returnP)
  }
  measureScroll()
  const offScroll = onScroll(measureScroll)
  window.addEventListener("resize", measureScroll, { passive: true })
  const smoothstep = (a: number, b: number, x: number) => {
    const k = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return k * k * (3 - 2 * k)
  }
  const scrollQuat = new THREE.Quaternion()
  const scrollEuler = new THREE.Euler()

  function frame(now: number) {
    rafId = requestAnimationFrame(frame)
    // El timestamp de rAF puede ser anterior al performance.now() tomado en start(): sin el
    // Math.max el primer dt al reanudar sería negativo y el paralaje lineal produciría NaN.
    const dt = Math.max(0, Math.min((now - last) / 1000, 0.05))
    last = now

    // Con la escena ya tapada por los puntos (90% opacos) basta con dibujar ese estado una vez: el
    // canvas conserva el último frame y se ahorra todo el pipeline del vidrio. En escritorio se
    // sigue dibujando mientras se mueve el cursor, para que su rastro deforme lo que se transparenta.
    const dotsSize = smoothstep(P.scroll.dotsFrom, 1, projectsP)
    const covered = dotsSize >= 1
    const settled = isMobile || now - lastPointerMove > POINTER_IDLE_MS
    if (covered && coveredFrameDrawn && settled && !modelPending) return
    coveredFrameDrawn = covered
    // Después de la pausa, para que la animación continúe donde estaba en vez de saltar.
    time += dt * motion

    const asp = camera.aspect

    // k: entrada de la fase «proyectos» (stickers congelados + puntos).
    const k = smoothstep(0.15, 0.9, projectsP)
    // Ease-out: con scroll.rotEase > 1 el giro responde desde el primer tramo del scroll.
    const rotP = 1 - Math.pow(1 - scrollP, Math.max(1, P.scroll.rotEase))
    scrollEuler.set(rad(P.scroll.rotX) * rotP, rad(P.scroll.rotY) * rotP, 0)
    scrollQuat.setFromEuler(scrollEuler)

    if (released && intro < 1) intro = Math.min(1, intro + dt / P.model.intro)
    followPointer(dt)
    // Al acercarse a proyectos el modelo (y su cursor) se encoge levemente.
    const fit =
      Math.min(1, (visW * (asp > 1.25 ? 0.6 : 0.86)) / MODEL_W) *
      P.model.scale *
      (1 + (P.scroll.modelScale - 1) * k) *
      (P.model.introFrom + (1 - P.model.introFrom) * easeOutQuart(intro))
    modelPivot.position.x = 0
    modelPivot.scale.setScalar(Math.max(1e-4, fit))
    const bob = Math.sin(time * 0.7) * 0.06 * P.model.float + heroShift * visH + centerY
    modelPivot.position.y = bob
    modelPivot.rotation.set(
      rad(P.model.rotX) -
        mouseSm.y * 0.07 * P.model.parallax +
        Math.sin(time * 0.5) * 0.02 * P.model.float,
      rad(P.model.rotY) +
        mouseSm.x * 0.12 * P.model.parallax +
        Math.sin(time * 0.37) * 0.03 * P.model.float,
      Math.sin(time * 0.43) * 0.008 * P.model.float,
    )
    // Giro del scroll aplicado por encima de la pose (eje X/Y del mundo).
    modelPivot.quaternion.premultiply(scrollQuat)

    cursorPivot.visible = P.cursor.show
    // Anclado a la esquina inferior derecha del modelo (no a la pantalla), sin salirse por el borde derecho.
    const cs = fit * P.cursor.size * 0.74
    cursorPivot.scale.setScalar(Math.max(1e-4, cs))
    const hw = MODEL_W * fit * 0.5
    const hh = modelH * fit * 0.5
    cursorPivot.position.set(
      Math.min(hw + cs * 0.68, visW * 0.5 - cs * 0.75) - (isMobile ? cs * P.cursor.shiftMobile : 0),
      -(hh + cs * 0.35),
      0.4,
    )
    // Flota en fase con el modelo (mismo desplazamiento vertical) para que no se despegue de su esquina.
    cursorPivot.position.y += bob
    // Balanceo propio, pero a la misma frecuencia base que el modelo para que el movimiento se lea conjunto.
    cursorPivot.rotation.set(
      -0.28 + Math.sin(time * 0.7) * 0.05 * P.cursor.float,
      -0.42 + Math.sin(time * 0.7 + 0.8) * 0.08 * P.cursor.float,
      0.86 + Math.sin(time * 0.35) * 0.03 * P.cursor.float,
    )
    // Giro sobre su propio eje (eje largo local, de la punta a la base) al hacer scroll.
    // No sigue el giro del modelo: se queda en su sitio.
    cursorPivot.rotateY(rad(P.scroll.cursorSpin) * rotP)

    // Stickers: cinta que baja por detrás del modelo y reaparece arriba en otro carril.
    stickerGroup.visible = P.stickers.show
    // Al acercarse a proyectos la cinta frena hasta congelarse y los stickers se atenúan.
    const stRun = 1 - k
    if (released && !stPrimed) {
      // f a la que el primer sticker empieza a asomar (halfH deja 1.6 de margen sobre el viewport).
      const fVis = 0.7 / (visH + 3.2)
      let lead = Infinity
      stickers.forEach(({ userData: u }) => {
        if (u.slot < P.stickers.count)
          lead = Math.min(lead, (1 - u.phase + fVis) / (0.045 * P.stickers.speed * u.speed))
      })
      stTime = Number.isFinite(lead) ? lead : 0
      stPrimed = true
    }
    if (released) stTime += dt * motion * stRun
    stWob += dt * motion * stRun
    const stClock = Math.max(0, stTime)
    const stOpacity = 1 + (P.scroll.stickerOpacity - 1) * k
    const stScale = 1 + (P.scroll.stickerScale - 1) * k
    const halfH = visH * 0.5 + 1.6
    const halfW = visW * 0.5
    stickers.forEach((m) => {
      const u = m.userData
      u.on = u.slot < P.stickers.count
      if (!u.on) {
        m.visible = false
        return
      }
      // t < 0: aún no le toca entrar, espera en f = 0 (encima del viewport). La fase solo decide
      // cuándo entra cada uno, así que mantienen la misma separación que tenía la cinta.
      const t = Math.max(0, stClock * 0.045 * P.stickers.speed * u.speed - (1 - u.phase))
      const cyc = Math.floor(t)
      const f = t - cyc
      const lane = frac(u.key * 0.381966 + cyc * 0.2764 + 0.07)
      const front = h1(u.key * 7.3 + cyc * 3.1) < P.stickers.front
      const z = front ? 1.1 + h1(u.key + cyc) * 0.5 : -(1.0 + h1(u.key * 3.7 + cyc * 1.3) * 1.6)
      const sc = (12 - z) / 12 // compensa la perspectiva para cubrir toda la pantalla
      const y = (halfH - f * 2 * halfH) * sc
      const drift = Math.sin(f * 3.1 + u.key) * 0.35
      // Algunos ciclos caen en diagonal: recorren parte del ancho mientras bajan, hacia el lado
      // con más espacio para no salirse enseguida por el borde.
      const slant =
        h1(u.key * 5.9 + cyc * 2.3 + 17) < P.stickers.slant
          ? (lane < 0.5 ? 1 : -1) *
            (0.6 + h1(u.key * 2.1 + cyc * 4.7) * 0.4) *
            P.stickers.slantAmount *
            2 *
            halfW
          : 0
      const sx = slant * (f - 0.5)
      m.position.set(((lane - 0.5) * 2 * halfW * 0.92 + drift + sx) * sc, y, z)
      m.scale.setScalar(
        u.size * P.stickers.size * Math.max(0.55, Math.min(1, asp / 1.4)) * 0.86 * stScale,
      )
      m.rotation.set(
        Math.sin(stWob * 0.6 * u.wob + u.i) * 0.16 * P.stickers.wobble,
        Math.sin(stWob * 0.45 * u.wob + u.i * 2) * 0.24 * P.stickers.wobble,
        u.rot +
          Math.sin(stWob * 0.35 + u.i * 1.7) * 0.22 * P.stickers.wobble +
          f * 0.9 * (u.rot > 0 ? 1 : -1) -
          (slant / Math.max(1, 2 * halfW)) * 0.8 * f,
      )
      ;(m.material as THREE.MeshBasicMaterial).opacity = stOpacity
      u.front = front
    })

    bgMat.uniforms.uTime.value = time * P.background.speed + 20
    GU.uTime.value = time
    camera.updateMatrixWorld()
    projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    GU.uProjView.value.copy(projView)

    // Rastro (solo con hover)
    if (canHover) {
      const tu = trailMat.uniforms
      const dx = (mouse.x - mousePrev.x) * asp
      const dy = mouse.y - mousePrev.y
      const sp = Math.hypot(dx, dy)
      tu.tPrev.value = trA.texture
      tu.uMouse.value.copy(mouse)
      tu.uMousePrev.value.copy(mousePrev)
      const mag = Math.min(sp * 28, 1)
      tu.uVel.value.set(sp > 1e-5 ? (dx / sp) * mag : 0, sp > 1e-5 ? (dy / sp) * mag : 0)
      tu.uForce.value = hasMouse ? Math.min(sp * 60, 1) : 0
      pass(trailMat, trB, false)
      ;[trA, trB] = [trB, trA]
      mousePrev.copy(mouse)
    }

    // 1) Fondo a media resolución
    pass(bgMat, rtBg, false)
    bgComposeMat.uniforms.tMap.value = rtBg.texture

    // 2) Escena sin vidrio (lo que se verá refractado)
    if (glassMesh) glassMesh.visible = false
    cursorPivot.visible = false
    stickers.forEach((m) => {
      if (m.userData.on) m.visible = !m.userData.front
    })
    pass(bgComposeMat, rtBack, true)
    renderer.render(scene, camera)

    // 3) Caras traseras del vidrio sobre una copia
    let backTex = rtBack.texture
    if ((glassMesh || P.cursor.show) && P.glass.backside) {
      copyMat.uniforms.tMap.value = rtBack.texture
      pass(copyMat, rtBack2, true)
      stickerGroup.visible = false
      if (glassMesh) {
        glassMesh.visible = true
        glassMesh.material = glassBack
        glassBack.uniforms.tBack.value = rtBack.texture
      }
      cursorPivot.visible = P.cursor.show
      cursorMesh.material = cursorBack
      cursorBack.uniforms.tBack.value = rtBack.texture
      renderer.render(scene, camera)
      stickerGroup.visible = P.stickers.show
      backTex = rtBack2.texture
    }

    // 4) Escena completa con MSAA
    if (glassMesh) {
      glassMesh.visible = true
      glassMesh.material = glassFront
      glassFront.uniforms.tBack.value = backTex
    }
    cursorPivot.visible = P.cursor.show
    cursorMesh.material = cursorFront
    cursorFront.uniforms.tBack.value = backTex
    stickers.forEach((m) => {
      if (m.userData.on) m.visible = true
    })
    pass(bgComposeMat, rtMain, true)
    renderer.render(scene, camera)

    // 5) Compuesto final
    finalMat.uniforms.tScene.value = rtMain.texture
    finalMat.uniforms.tTrail.value = trA.texture
    pass(finalMat, null, false)

    // 6) Puntos
    if (dotsSize > 0) {
      dotsMat.uniforms.uSize.value = dotsSize * dotsMaxSize
      pass(dotsMat, null, false)
    }

    if (modelPending) {
      modelPending = false
      markHero3DReady()
    }
  }

  // Solo se renderiza mientras el canvas está en pantalla y la pestaña visible.
  const start = () => {
    if (rafId || disposed || !visible || document.hidden) return
    last = performance.now()
    rafId = requestAnimationFrame(frame)
  }
  const stop = () => {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible) start()
    else stop()
  })
  io.observe(canvas)
  const onVisibility = () => (document.hidden ? stop() : start())
  document.addEventListener("visibilitychange", onVisibility)
  const ro = new ResizeObserver(() => resize())
  ro.observe(canvas)
  if (scrollEl) ro.observe(scrollEl)
  const onMobileChange = () => resize()
  mobileQuery.addEventListener("change", onMobileChange)

  resize()
  sync()
  start()

  function update(next: Hero3DConfig) {
    const samplesChanged = next.glass.samples !== P.glass.samples
    P = next
    if (samplesChanged) {
      ;[glassFront, glassBack, cursorFront, cursorBack].forEach((m) => {
        m.defines.SAMPLES = P.glass.samples
        m.needsUpdate = true
      })
    }
    resize()
    sync()
  }

  function dispose() {
    disposed = true
    stop()
    io.disconnect()
    ro.disconnect()
    mobileQuery.removeEventListener("change", onMobileChange)
    hoverQuery.removeEventListener("change", onHoverChange)
    document.removeEventListener("visibilitychange", onVisibility)
    window.removeEventListener("pointermove", onPointerMove)
    window.removeEventListener("splash:done", onSplashDone)
    window.removeEventListener("pagehide", saveStickers)
    offScroll()
    window.removeEventListener("resize", measureScroll)
    ;[rtBg, rtBack, rtBack2, rtMain, trA, trB].forEach((t) => t?.dispose())
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        mats.forEach((m: THREE.Material & { map?: THREE.Texture | null }) => {
          m.map?.dispose()
          m.dispose()
        })
      }
    })
    ;[
      bgMat,
      copyMat,
      bgComposeMat,
      glassFront,
      glassBack,
      cursorFront,
      cursorBack,
      trailMat,
      trailInit,
      finalMat,
      dotsMat,
    ].forEach((m) => m.dispose())
    fsGeo.dispose()
    renderer.dispose()
  }

  return { update, dispose }
}
