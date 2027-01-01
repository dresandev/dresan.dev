export interface Hero3DGlassConfig {
  colTop: string
  colBottom: string
  gradLo: number
  gradHi: number
  alphaTop: number
  alphaBottom: number
  /** Tinte en bordes (Fresnel) */
  edge: number
  /** Índice de refracción */
  ior: number
  thickness: number
  roughness: number
  /** Aberración cromática */
  chroma: number
  distortion: number
  distScale: number
  distSpeed: number
  grain: number
  grainSize: number
  reflect: number
  rim: number
  spec: number
  /** Dureza del especular */
  shine: number
  /** Color de reflejos y destellos */
  keyColor: string
  rimColor: string
  /** Refractar caras traseras */
  backside: boolean
  /** Muestras de refracción */
  samples: 4 | 6 | 10 | 16
}

export interface Hero3DBackgroundConfig {
  sky: string
  skyB: string
  lightA: string
  lightB: string
  /** Mezcla entre luz A y B */
  mix: number
  intensity: number
  /** Fusión (0 cubre, 1 suma) */
  blend: number
  halo: string
  haloAmount: number
  /** Ángulo en grados */
  angle: number
  scale: number
  stretch: number
  coverage: number
  softness: number
  speed: number
  /** Franja de color */
  chroma: number
}

export interface Hero3DStickersConfig {
  show: boolean
  count: number
  size: number
  speed: number
  wobble: number
  /** 0-1: proporción que pasa por delante del modelo */
  front: number
  /** 0-1: proporción de caídas en diagonal (viajan también en horizontal) */
  slant: number
  /** Recorrido horizontal de las caídas en diagonal, en anchos de viewport */
  slantAmount: number
  /** 0-1: desgaste (tinta saltada, arañazos, bordes mordidos); se aplica al montar */
  wear: number
  /** Arrancan ya repartidos por la pantalla, sin entrada ni estado guardado (p. ej. para la imagen OG) */
  prefill: boolean
}

export interface Hero3DCursorConfig {
  show: boolean
  size: number
  float: number
  /** Desplazamiento a la izquierda del cursor en móvil, en tamaños de cursor */
  shiftMobile: number
}

export interface Hero3DTrailConfig {
  strength: number
  radius: number
  /** Persistencia */
  dissipation: number
  /** Separación RGB */
  chroma: number
  /** Tinte iridiscente */
  tint: number
}

export interface Hero3DModelConfig {
  scale: number
  /** Inclinación X en grados */
  rotX: number
  /** Giro Y en grados */
  rotY: number
  parallax: number
  parallaxSpeed: number
  /** exp: suave al llegar | smooth: suave al salir y llegar | linear | spring: resorte */
  parallaxEase: "exp" | "smooth" | "linear" | "spring"
  /** Amortiguación del resorte */
  parallaxDamping: number
  float: number
  /** Duración del scale-in al terminar el splash (s); 0 = sin animación */
  intro: number
  /** Escala desde la que entra (0-1) */
  introFrom: number
}

export interface Hero3DRenderConfig {
  /** Resolución en escritorio (multiplica el devicePixelRatio, tope 2) */
  quality: number
  /** Resolución en móvil / pantallas táctiles (multiplica el devicePixelRatio, tope 2) */
  qualityMobile: number
}

export interface Hero3DScrollConfig {
  /** Grados que gira el modelo (y el cursor) en el eje X durante el scroll */
  rotX: number
  /** Grados que gira el modelo (y el cursor) en el eje Y durante el scroll */
  rotY: number
  /** Curva del giro del scroll: 1 = lineal, >1 arranca más rápido y frena al final (ease-out) */
  rotEase: number
  /** Opacidad final de los stickers al congelarse */
  stickerOpacity: number
  /** Escala final de los stickers al congelarse (1 = sin cambio) */
  stickerScale: number
  /** Escala final del modelo (y el cursor) al terminar el scroll (1 = sin cambio) */
  modelScale: number
  /** Grados que gira el cursor sobre su propio eje (el largo, de la punta a la base) durante el scroll */
  cursorSpin: number
  /** Lado de cada celda de la rejilla de puntos, en px CSS */
  dotCell: number
  /** 0-100: redondeo de los puntos, de cuadrado (0) a círculo (100) */
  dotRound: number
  /** Progreso del scroll del hero (0-1) en el que los puntos empiezan a crecer */
  dotsFrom: number
}

export interface Hero3DConfig {
  glass: Hero3DGlassConfig
  background: Hero3DBackgroundConfig
  stickers: Hero3DStickersConfig
  cursor: Hero3DCursorConfig
  trail: Hero3DTrailConfig
  model: Hero3DModelConfig
  render: Hero3DRenderConfig
  scroll: Hero3DScrollConfig
}

export type Hero3DConfigInput = {
  [K in keyof Hero3DConfig]?: Partial<Hero3DConfig[K]>
}

export const HERO_3D_DEFAULTS: Hero3DConfig = {
  glass: {
    colTop: "hsl(215 80.1% 54.7%)",
    colBottom: "hsl(234 55.6% 96.5%)",
    gradLo: 0,
    gradHi: 0.64,
    alphaTop: 0.84,
    alphaBottom: 0.3,
    edge: 0.3,
    ior: 1.22,
    thickness: 1.9,
    roughness: 0.32,
    chroma: 0.45,
    distortion: 0.22,
    distScale: 0.9,
    distSpeed: 0.25,
    grain: 0.55,
    grainSize: 2,
    reflect: 0.35,
    rim: 0.22,
    spec: 1,
    shine: 1600,
    keyColor: "hsl(38.6 100% 97.3%)",
    rimColor: "hsl(0 0% 100%)",
    backside: true,
    samples: 10,
  },
  background: {
    sky: "hsl(202.7 60% 85.3%)",
    skyB: "hsl(202.9 60% 86.3%)",
    lightA: "hsl(37.1 100% 95.9%)",
    lightB: "hsl(36.4 100% 93.5%)",
    mix: 1,
    intensity: 1,
    blend: 0,
    halo: "hsl(202.1 54.3% 93.1%)",
    haloAmount: 0.45,
    angle: -36,
    scale: 1.45,
    stretch: 3,
    coverage: 0.32,
    softness: 0.16,
    speed: 1,
    chroma: 0.35,
  },
  stickers: {
    show: true,
    count: 17,
    size: 1,
    speed: 1,
    wobble: 1,
    front: 0,
    slant: 0.35,
    slantAmount: 0.45,
    wear: 0.5,
    prefill: false,
  },
  cursor: {
    show: true,
    size: 1,
    float: 1,
    shiftMobile: 0.3,
  },
  trail: {
    strength: 0.55,
    radius: 0.075,
    dissipation: 0.955,
    chroma: 0.6,
    tint: 0.38,
  },
  model: {
    scale: 1,
    rotX: 4,
    rotY: -7,
    parallax: 1,
    parallaxSpeed: 3,
    parallaxEase: "exp",
    parallaxDamping: 0.35,
    float: 1,
    intro: 1.6,
    introFrom: 0.7,
  },
  render: {
    quality: 1,
    qualityMobile: 0.75,
  },
  scroll: {
    rotX: 0,
    rotY: 55,
    rotEase: 2.5,
    stickerOpacity: 0.55,
    stickerScale: 0.85,
    modelScale: 0.85,
    cursorSpin: 360,
    dotCell: 12,
    dotRound: 0,
    dotsFrom: 0.35,
  },
}

export function resolveHero3DConfig(
  input: Hero3DConfigInput = {},
  base: Hero3DConfig = HERO_3D_DEFAULTS,
): Hero3DConfig {
  const config = {} as Record<keyof Hero3DConfig, object>
  for (const key of Object.keys(base) as (keyof Hero3DConfig)[]) {
    config[key] = { ...base[key], ...input[key] }
  }
  return config as Hero3DConfig
}
