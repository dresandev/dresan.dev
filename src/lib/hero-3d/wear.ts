import { hslToRgb } from "@/lib/color"

const NOISE_SIZE = 480
const PAPER = "hsl(43.6 26.8% 92%)"
const AGED_TINT = "hsl(40 66% 71%)"
const GRIME = "hsl(32.7 31.4% 27.5%)"

interface WearLayers {
  /** Zonas donde saltó la tinta y asoma el papel */
  flakes: HTMLCanvasElement
  /** Suciedad y amarilleo */
  grime: HTMLCanvasElement
  /** Mordiscos que se recortan en el borde */
  chips: HTMLCanvasElement
}

const createCanvas = (size: number) => {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  return [canvas, canvas.getContext("2d")!] as const
}

const toBytes = (color: string) => hslToRgb(color).map((channel) => channel * 255)

const smoothstep = (lo: number, hi: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}

const seededRandom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const LATTICE = 256
const latticeRandom = seededRandom(7)
const lattice = Float32Array.from({ length: LATTICE * LATTICE }, latticeRandom)

function valueNoise(x: number, y: number) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const u = smoothstep(0, 1, x - xi)
  const v = smoothstep(0, 1, y - yi)
  const at = (cx: number, cy: number) => lattice[(cy % LATTICE) * LATTICE + (cx % LATTICE)]
  const top = at(xi, yi) * (1 - u) + at(xi + 1, yi) * u
  const bottom = at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u
  return top * (1 - v) + bottom * v
}

function createWearLayers(wear: number): WearLayers {
  const [flakes, flakesCtx] = createCanvas(NOISE_SIZE)
  const [grime, grimeCtx] = createCanvas(NOISE_SIZE)
  const [chips, chipsCtx] = createCanvas(NOISE_SIZE)
  const paper = toBytes(PAPER)
  const grimeColor = toBytes(GRIME)
  const flakesData = flakesCtx.createImageData(NOISE_SIZE, NOISE_SIZE)
  const grimeData = grimeCtx.createImageData(NOISE_SIZE, NOISE_SIZE)
  const chipsData = chipsCtx.createImageData(NOISE_SIZE, NOISE_SIZE)

  for (let y = 0; y < NOISE_SIZE; y++)
    for (let x = 0; x < NOISE_SIZE; x++) {
      const patch = valueNoise(x / 58, y / 58)
      const medium = valueNoise(x / 13 + 40, y / 13 + 40)
      const fine = valueNoise(x / 4 + 90, y / 4 + 90)
      const grain = valueNoise(x / 1.6, y / 1.6 + 20)

      const flake = patch * 0.25 + medium * 0.13 + fine * 0.24 + grain * 0.38
      const flakeFrom = 0.8 - wear * 0.18
      const stain = valueNoise(x / 75 + 10, y / 75 + 60) * 0.7 + medium * 0.15 + grain * 0.15
      const chip = medium * 0.4 + fine * 0.6
      const chipFrom = 0.86 - wear * 0.2

      const i = (y * NOISE_SIZE + x) * 4
      flakesData.data.set([...paper, 255 * 0.8 * smoothstep(flakeFrom, flakeFrom + 0.08, flake)], i)
      grimeData.data.set([...grimeColor, 255 * wear * 0.3 * smoothstep(0.35, 0.85, stain)], i)
      chipsData.data[i + 3] = 255 * smoothstep(chipFrom, chipFrom + 0.04, chip)
    }

  flakesCtx.putImageData(flakesData, 0, 0)
  grimeCtx.putImageData(grimeData, 0, 0)
  chipsCtx.putImageData(chipsData, 0, 0)
  return { flakes, grime, chips }
}

/** Franja interior del sticker, de `width` px, donde se permiten los mordiscos. */
function edgeBand(sticker: HTMLCanvasElement, width: number) {
  const size = sticker.width
  const [outside, outsideCtx] = createCanvas(size)
  outsideCtx.fillRect(0, 0, size, size)
  outsideCtx.globalCompositeOperation = "destination-out"
  outsideCtx.drawImage(sticker, 0, 0)

  const [band, bandCtx] = createCanvas(size)
  for (let k = 0; k < 24; k++) {
    const angle = (k / 24) * Math.PI * 2
    bandCtx.drawImage(outside, Math.cos(angle) * width, Math.sin(angle) * width)
  }
  return band
}

function drawScratches(
  ctx: CanvasRenderingContext2D,
  size: number,
  count: number,
  random: () => number,
) {
  const direction = random() * Math.PI
  ctx.lineCap = "round"
  ctx.strokeStyle = PAPER
  for (let i = 0; i < count; i++) {
    const angle = direction + (random() - 0.5) * 0.9
    const length = size * (0.06 + random() * 0.22)
    const x = size * (0.15 + random() * 0.7)
    const y = size * (0.15 + random() * 0.7)
    const bend = (random() - 0.5) * length * 0.2
    const dx = Math.cos(angle) * length
    const dy = Math.sin(angle) * length
    ctx.globalAlpha = 0.15 + random() * 0.3
    ctx.lineWidth = 0.5 + random() * 0.7
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(x + dx / 2 - bend, y + dy / 2 + bend, x + dx, y + dy)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

/** Devuelve una función que desgasta stickers (modifica su canvas); el ruido se comparte entre todos. */
export function createStickerWear(wear: number) {
  const amount = Math.min(1, Math.max(0, wear))
  if (!amount) return (sticker: HTMLCanvasElement) => sticker
  const layers = createWearLayers(amount)

  return (sticker: HTMLCanvasElement, seed: number) => {
    const size = sticker.width
    const random = seededRandom(seed + 1)
    const ctx = sticker.getContext("2d")!
    const drawLayer = (target: CanvasRenderingContext2D, layer: HTMLCanvasElement) => {
      const max = NOISE_SIZE - size
      target.drawImage(layer, random() * max, random() * max, size, size, 0, 0, size, size)
    }

    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)

    const [chips, chipsCtx] = createCanvas(size)
    chipsCtx.drawImage(edgeBand(sticker, size * 0.009), 0, 0)
    chipsCtx.globalCompositeOperation = "source-in"
    drawLayer(chipsCtx, layers.chips)

    ctx.globalCompositeOperation = "source-atop"
    ctx.globalAlpha = amount * 0.3
    ctx.fillStyle = AGED_TINT
    ctx.fillRect(0, 0, size, size)
    ctx.globalAlpha = 1
    drawLayer(ctx, layers.flakes)
    drawScratches(ctx, size, Math.round(amount * 14), random)
    drawLayer(ctx, layers.grime)

    ctx.globalCompositeOperation = "destination-out"
    ctx.drawImage(chips, 0, 0)
    ctx.restore()
    return sticker
  }
}
