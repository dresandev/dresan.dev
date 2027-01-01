import { hslToRgb } from "@/lib/color"
import { gsap } from "@/lib/gsap"
import { whenSplashDone } from "@/lib/splash"

export type StickerEasing = "out" | "expo" | "inout" | "back" | "linear"

export interface StickerOptions {
  /** Dirección en la que se asienta (grados, 0 = hacia la derecha). El lado levantado queda al final */
  direction?: number
  /** Porción levantada al inicio (0-100) */
  portion?: number
  /** Ángulo de levantamiento (grados) */
  angle?: number
  /** Radio de la curva (px) */
  curl?: number
  /** Perspectiva (px) */
  perspective?: number
  /** Inclinación de la vista (0-100) */
  tilt?: number
  /** Duración (ms) */
  duration?: number
  /** Retraso antes de empezar (ms) */
  delay?: number
  easing?: StickerEasing
  fade?: boolean
  /** Color del reverso que se ve en la parte curvada */
  backColor?: string
  /** Porción visible del elemento para activar (0-1) */
  threshold?: number
  /** Repetir cada vez que entra en pantalla */
  repeat?: boolean
}

export const STICKER_DEFAULTS: Required<StickerOptions> = {
  direction: 45,
  portion: 65,
  angle: 100,
  curl: 22,
  perspective: 1400,
  tilt: 45,
  duration: 2000,
  delay: 100,
  easing: "out",
  fade: true,
  backColor: "hsl(199.6 79.7% 13.5%)",
  threshold: 0.35,
  repeat: false,
}

const EASINGS: Record<StickerEasing, string> = {
  out: "power2.out",
  expo: "expo.out",
  inout: "power2.inOut",
  back: "back.out(1.4)",
  linear: "none",
}

const MAX_DPR = 2
const CURVE_SEGMENTS = 32
/** Porción de la animación que dura el fundido de entrada. */
const FADE_PORTION = 0.12

/**
 * Trabaja en un espacio rotado donde el asentamiento siempre avanza hacia +x: la parte plana va de 0
 * a `uFlat` y el resto se enrolla sobre un cilindro de radio `uRadius` hasta el ángulo `uAngle`, y
 * luego sigue recto. Es una sola tira de triángulos: un tramo plano, la curva y un tramo recto. Se
 * pinta en orden, así que lo que se dobla queda encima sin necesitar profundidad.
 */
const VERTEX_SHADER = /* glsl */ `#version 300 es
precision highp float;
uniform vec2 uCanvas, uBox, uTilt;
uniform mat2 uRotation;
uniform float uFlat, uLifted, uRadius, uAngle, uDepth;
out vec2 vImagePoint;
out float vBend;
void main() {
  int column = gl_VertexID / 2;
  float curveLength = uRadius * uAngle;
  float s = column == 0 ? -uFlat
    : column <= ${CURVE_SEGMENTS + 1} ? float(column - 1) / ${CURVE_SEGMENTS}. * min(curveLength, uLifted)
    : uLifted;
  float bend = clamp(s / uRadius, 0., uAngle);
  float straight = max(s - curveLength, 0.);
  float x = uFlat + min(s, 0.) + uRadius * sin(bend) + straight * cos(uAngle);
  float z = uRadius * (1. - cos(bend)) + straight * sin(uAngle);

  vec2 center = uBox * .5;
  float y = float(gl_VertexID % 2) * uBox.y;
  float w = 1. - z / uDepth;
  vec2 point = uRotation * ((vec2(x, y) - center) / w + z * uTilt);
  vImagePoint = uRotation * (vec2(uFlat + s, y) - center);
  vBend = bend;
  gl_Position = vec4(point / (uCanvas * .5) * vec2(1., -1.) * w, 0., w);
}`

const FRAGMENT_SHADER = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec2 uCanvas, uImageSize;
uniform vec3 uBackColor;
in vec2 vImagePoint;
in float vBend;
out vec4 color;
void main() {
  vec2 edge = clamp(.5 - (abs(vImagePoint) - uCanvas * .5) / fwidth(vImagePoint), 0., 1.);
  vec4 front = texture(uImage, vImagePoint / uImageSize + .5);
  bool isFront = cos(vBend) > 0.;
  float diffuse = abs(sin(vBend) * .35 + cos(vBend) * .94);
  float darkness = vBend > 0. ? (1. - diffuse) * .12 + (isFront ? 0. : .04) : 0.;
  color = isFront ? front : vec4(uBackColor, 1.);
  color.rgb *= 1. - darkness;
  color *= edge.x * edge.y;
}`

const STRIP_VERTICES = (CURVE_SEGMENTS + 3) * 2

const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

type StickerState = "idle" | "playing" | "done"

function createProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX_SHADER],
    [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  return program
}

export class Sticker {
  readonly el: HTMLElement
  private img: HTMLImageElement
  private canvas: HTMLCanvasElement
  private gl: WebGL2RenderingContext | null = null
  private program: WebGLProgram | null = null
  private cfg: Required<StickerOptions>
  private ease: gsap.EaseFunction
  private tween: gsap.core.Tween | null = null
  private dpr = 1
  private boxWidth = 0

  constructor(el: HTMLElement) {
    this.el = el
    this.img = el.querySelector("img")!
    this.canvas = el.querySelector("canvas")!
    this.cfg = { ...STICKER_DEFAULTS, ...JSON.parse(el.dataset.sticker ?? "{}") }
    this.ease = gsap.parseEase(EASINGS[this.cfg.easing])

    if (!reduceMotion()) this.gl = this.canvas.getContext("webgl2", { antialias: true })
    if (!this.gl) {
      this.setState("done")
      return
    }

    this.program = createProgram(this.gl)
    this.gl.useProgram(this.program)
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.gl.createTexture())
    this.setState("idle")
    whenSplashDone(() => this.observe())
    new ResizeObserver(() => {
      if (this.el.dataset.stickerState === "playing") this.resize()
    }).observe(el)
  }

  private setState(state: StickerState) {
    this.el.dataset.stickerState = state
  }

  private observe() {
    let played = false
    new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !played) {
          played = true
          this.play()
        } else if (!entry.isIntersecting && played && this.cfg.repeat) {
          played = false
          this.reset()
        }
      },
      { threshold: this.cfg.threshold },
    ).observe(this.el)
  }

  async play() {
    if (!this.gl) return
    this.reset()
    await this.img.decode().catch(() => {})
    this.uploadImage()
    this.resize()
    const progress = { value: 0 }
    this.render(0)
    this.setState("playing")
    this.tween = gsap.to(progress, {
      value: 1,
      duration: this.cfg.duration / 1000,
      delay: this.cfg.delay / 1000,
      ease: "none",
      onUpdate: () => this.render(progress.value),
      onComplete: () => this.setState("done"),
    })
  }

  reset() {
    this.tween?.kill()
    this.tween = null
    this.setState("idle")
  }

  private uniform(name: string) {
    return this.gl!.getUniformLocation(this.program!, name)
  }

  private uploadImage() {
    const gl = this.gl!
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.img)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  /** Ajusta el canvas al elemento y envía lo que no cambia durante la animación. */
  private resize() {
    const gl = this.gl!
    const { canvas, cfg, img } = this
    this.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
    const width = (canvas.width = Math.round(this.el.clientWidth * this.dpr))
    const height = (canvas.height = Math.round(this.el.clientHeight * this.dpr))
    gl.viewport(0, 0, width, height)

    const a = (cfg.direction * Math.PI) / 180
    const [cos, sin] = [Math.cos(a), Math.sin(a)]
    this.boxWidth = width * Math.abs(cos) + height * Math.abs(sin)
    const boxHeight = width * Math.abs(sin) + height * Math.abs(cos)
    const cover = Math.max(width / img.naturalWidth, height / img.naturalHeight)
    const tilt = (cfg.tilt / 100) * -0.6

    gl.uniform2f(this.uniform("uCanvas"), width, height)
    gl.uniform2f(this.uniform("uBox"), this.boxWidth, boxHeight)
    gl.uniform2f(this.uniform("uTilt"), sin * tilt, cos * tilt)
    gl.uniformMatrix2fv(this.uniform("uRotation"), false, [cos, sin, -sin, cos])
    gl.uniform2f(this.uniform("uImageSize"), img.naturalWidth * cover, img.naturalHeight * cover)
    gl.uniform3f(this.uniform("uBackColor"), ...hslToRgb(cfg.backColor))
    gl.uniform1f(this.uniform("uAngle"), (cfg.angle * Math.PI) / 180)
    gl.uniform1f(this.uniform("uDepth"), cfg.perspective * this.dpr)
  }

  private render(progress: number) {
    const gl = this.gl!
    const { cfg } = this
    const remaining = 1 - this.ease(progress)
    const lifted = Math.max(0, (cfg.portion / 100) * this.boxWidth * remaining)

    gl.uniform1f(this.uniform("uLifted"), lifted)
    gl.uniform1f(this.uniform("uFlat"), this.boxWidth - lifted)
    gl.uniform1f(
      this.uniform("uRadius"),
      Math.max(2, cfg.curl * this.dpr * (0.45 + 0.55 * remaining)),
    )
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, STRIP_VERTICES)
    this.canvas.style.opacity = cfg.fade ? String(Math.min(1, progress / FADE_PORTION)) : ""
  }
}

const instances = new WeakMap<HTMLElement, Sticker>()

export function getSticker(el: HTMLElement): Sticker {
  let instance = instances.get(el)
  if (!instance) {
    instance = new Sticker(el)
    instances.set(el, instance)
  }
  return instance
}

export function initStickers(root: ParentNode = document) {
  return Array.from(root.querySelectorAll<HTMLElement>("[data-sticker]"), getSticker)
}
