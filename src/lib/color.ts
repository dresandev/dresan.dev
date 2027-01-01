const HSL_PATTERN = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/

/** Canales RGB (0-1) de un color `hsl(0 0% 0%)`. three.js solo entiende la sintaxis antigua, con comas. */
export function hslToRgb(color: string): [number, number, number] {
  const match = HSL_PATTERN.exec(color)
  if (!match) throw new Error(`Color no válido: ${color}`)
  const [hue, saturation, lightness] = match.slice(1).map(Number)
  const l = lightness / 100
  const amplitude = (saturation / 100) * Math.min(l, 1 - l)
  const channel = (offset: number) => {
    const k = (offset + hue / 30) % 12
    return l - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [channel(0), channel(8), channel(4)]
}
