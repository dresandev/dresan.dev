type Draw = (g: CanvasRenderingContext2D) => void

const INK = "hsl(36 10% 10%)"

export function stickerCanvas(draw: Draw, border: number): HTMLCanvasElement {
  const S = 320
  const a = document.createElement("canvas")
  a.width = a.height = S
  const g = a.getContext("2d")!
  g.translate(S / 2, S / 2)
  g.scale(S / 200, S / 200)
  g.lineJoin = "round"
  g.lineCap = "round"
  draw(g)
  if (!border) return a
  // Borde blanco: silueta desplazada en círculo por detrás del dibujo.
  const sil = document.createElement("canvas")
  sil.width = sil.height = S
  const sg = sil.getContext("2d")!
  sg.drawImage(a, 0, 0)
  sg.globalCompositeOperation = "source-in"
  sg.fillStyle = "hsl(0 0% 100%)"
  sg.fillRect(0, 0, S, S)
  const o = document.createElement("canvas")
  o.width = o.height = S
  const og = o.getContext("2d")!
  const r = (border * S) / 200
  for (const rr of [r, r * 0.55])
    for (let k = 0; k < 36; k++) {
      const t = (k / 36) * Math.PI * 2
      og.drawImage(sil, Math.cos(t) * rr, Math.sin(t) * rr)
    }
  og.drawImage(a, 0, 0)
  return o
}

const pix = (
  g: CanvasRenderingContext2D,
  rows: string[],
  cell: number,
  colors: Record<string, string>,
) => {
  const w = rows[0].length
  const h = rows.length
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (colors[ch]) {
        g.fillStyle = colors[ch]
        g.fillRect((x - w / 2) * cell, (y - h / 2) * cell, cell + 0.4, cell + 0.4)
      }
    }),
  )
}

export const ART: [Draw, number][] = [
  [
    (g) => {
      // carita
      const gr = g.createLinearGradient(0, -74, 0, 74)
      gr.addColorStop(0, "hsl(42.4 100% 63.1%)")
      gr.addColorStop(1, "hsl(36.3 91.6% 53.3%)")
      g.beginPath()
      g.arc(0, 0, 72, 0, 7)
      g.fillStyle = gr
      g.fill()
      g.lineWidth = 5
      g.strokeStyle = INK
      g.stroke()
      g.fillStyle = INK
      for (const s of [-1, 1]) {
        g.save()
        g.translate(22 * s, -16)
        g.rotate(0.14 * s)
        g.beginPath()
        g.ellipse(0, 0, 9, 21, 0, 0, 7)
        g.fill()
        g.restore()
      }
      g.beginPath()
      g.arc(0, 2, 44, 0.14 * Math.PI, 0.86 * Math.PI)
      g.lineWidth = 7
      g.stroke()
    },
    9,
  ],
  [
    (g) => {
      // estrella
      g.beginPath()
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 34 : 68
        const t = -Math.PI / 2 + (i * Math.PI) / 5
        if (i) g.lineTo(Math.cos(t) * r, Math.sin(t) * r)
        else g.moveTo(Math.cos(t) * r, Math.sin(t) * r)
      }
      g.closePath()
      g.fillStyle = "hsl(47.1 100% 64.5%)"
      g.strokeStyle = "hsl(47.1 100% 64.5%)"
      g.lineWidth = 18
      g.stroke()
      g.fill()
      g.strokeStyle = INK
      g.lineWidth = 7
      g.beginPath()
      g.moveTo(-20, -4)
      g.lineTo(-6, -10)
      g.moveTo(8, -10)
      g.lineTo(22, -4)
      g.stroke()
      g.beginPath()
      g.arc(1, 12, 9, 0.1 * Math.PI, 0.9 * Math.PI)
      g.lineWidth = 5
      g.stroke()
    },
    8,
  ],
  [
    (g) => {
      // ojos
      const eye = (x: number, y: number, r: number) => {
        g.save()
        g.beginPath()
        g.arc(x, y, r, 0, 7)
        g.fillStyle = "hsl(60 47% 97%)"
        g.fill()
        g.clip()
        g.fillStyle = "hsl(114.8 33% 65.5%)"
        g.beginPath()
        g.ellipse(x + r * 0.55, y - r * 0.5, r * 1.05, r * 0.8, -0.6, 0, 7)
        g.fill()
        g.fillStyle = INK
        g.beginPath()
        g.ellipse(x - r * 0.12, y + r * 0.18, r * 0.52, r * 0.6, 0, 0, 7)
        g.fill()
        g.fillStyle = "hsl(60 47% 97%)"
        g.beginPath()
        g.moveTo(x - r * 0.42, y + r * 0.3)
        g.lineTo(x - r * 0.02, y - r * 0.12)
        g.lineTo(x + r * 0.2, y + r * 0.34)
        g.fill()
        g.restore()
        g.beginPath()
        g.arc(x, y, r, 0, 7)
        g.lineWidth = 6
        g.strokeStyle = INK
        g.stroke()
      }
      eye(20, -30, 40)
      eye(-16, 24, 45)
    },
    8,
  ],
  [
    (g) => {
      // pluma vectorial
      g.rotate(-0.55)
      g.beginPath()
      g.moveTo(0, -74)
      g.lineTo(36, -14)
      g.lineTo(24, 34)
      g.lineTo(-24, 34)
      g.lineTo(-36, -14)
      g.closePath()
      g.fillStyle = "hsl(0 0% 99.2%)"
      g.fill()
      g.lineWidth = 7
      g.strokeStyle = INK
      g.stroke()
      g.beginPath()
      g.moveTo(0, -70)
      g.lineTo(0, -10)
      g.stroke()
      g.beginPath()
      g.arc(0, 0, 9, 0, 7)
      g.fill()
      g.stroke()
      g.beginPath()
      g.rect(-27, 44, 54, 20)
      g.fill()
      g.stroke()
    },
    8,
  ],
  [
    (g) => {
      // rayo
      g.beginPath()
      ;[
        [-66, -34],
        [14, -48],
        [-2, -8],
        [66, -22],
        [-18, 50],
        [-2, 8],
      ].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
      g.closePath()
      g.fillStyle = "hsl(211.5 81.3% 81.2%)"
      g.fill()
      g.lineWidth = 8
      g.strokeStyle = "hsl(222 63% 50%)"
      g.stroke()
    },
    0,
  ],
  [
    (g) => {
      // mano en píxeles
      g.rotate(-0.3)
      pix(
        g,
        [
          "     XX         ",
          "    X..X        ",
          "    X..X        ",
          "    X..X        ",
          "    X..XXX      ",
          "    X..X..XXX   ",
          " XX X..X..X..XX ",
          "X..XX..X..X..X.X",
          "X...X........X.X",
          " X..X..........X",
          "  X............X",
          "  X............X",
          "   X..........X ",
          "    X.........X ",
          "     X.......X  ",
          "     XXXXXXXXX  ",
        ],
        9.5,
        { X: "hsl(227.6 74% 56.3%)", ".": "hsl(222.4 100% 96.7%)" },
      )
    },
    0,
  ],
  [
    (g) => {
      // dinosaurio sin conexión
      pix(
        g,
        [
          "           XXXXXXXX ",
          "          XXoXXXXXXX",
          "          XXXXXXXXXX",
          "          XXXXXXXXXX",
          "          XXXXX     ",
          "          XXXXXXXX  ",
          "X        XXXXX      ",
          "X       XXXXXX      ",
          "XX     XXXXXXXXXX   ",
          "XXX   XXXXXXXXX X   ",
          "XXXXXXXXXXXXXXX     ",
          "XXXXXXXXXXXXXXX     ",
          " XXXXXXXXXXXXX      ",
          "  XXXXXXXXXXX       ",
          "   XXXXXXXXX        ",
          "    XXX  XXX        ",
          "    XX    XX        ",
          "    X      X        ",
          "    XX     XX       ",
        ],
        7.4,
        { X: "hsl(0 0% 32.5%)", o: "hsl(0 0% 100%)" },
      )
    },
    8,
  ],
  [
    (g) => {
      // sello
      g.beginPath()
      g.arc(0, 0, 76, 0, 7)
      g.fillStyle = "hsl(42.4 56.2% 85.7%)"
      g.fill()
      g.strokeStyle = "hsl(37.5 29.3% 32.2%)"
      g.lineWidth = 4
      g.stroke()
      g.lineWidth = 2
      g.beginPath()
      g.arc(0, 0, 56, 0, 7)
      g.stroke()
      g.beginPath()
      g.arc(0, 0, 40, 0, 7)
      g.stroke()
      g.beginPath()
      g.ellipse(0, 0, 17, 40, 0, 0, 7)
      g.stroke()
      for (const y of [-22, 22]) {
        g.beginPath()
        g.moveTo(-34, y)
        g.lineTo(34, y)
        g.stroke()
      }
      g.fillStyle = "hsl(42.4 56.2% 85.7%)"
      g.fillRect(-50, -10, 100, 20)
      g.strokeRect(-50, -10, 100, 20)
      g.fillStyle = "hsl(37.3 33.3% 21.8%)"
      g.font = "700 15px Arial, sans-serif"
      g.textAlign = "center"
      g.textBaseline = "middle"
      g.fillText("DRESAN", 0, 1)
      const t = "SAY HI TO · EH YOU · SAY HI TO · EH YOU · "
      g.font = "700 11px Arial, sans-serif"
      ;[...t].forEach((ch, i) => {
        g.save()
        g.rotate((i / t.length) * Math.PI * 2)
        g.fillText(ch, 0, -66)
        g.restore()
      })
    },
    6,
  ],
  [
    (g) => {
      // insignia pixelada
      g.beginPath()
      g.arc(0, 0, 70, 0, 7)
      g.fillStyle = "hsl(218.6 46.7% 94.1%)"
      g.fill()
      g.lineWidth = 8
      g.strokeStyle = "hsl(231.6 41.7% 23.5%)"
      g.stroke()
      pix(
        g,
        [" X     X ", "XXX   XXX", " X     X ", "         ", "X       X", " X     X ", "  XXXXX  "],
        9,
        { X: "hsl(231.6 41.7% 23.5%)" },
      )
    },
    0,
  ],
  [
    (g) => {
      // garabato neón
      g.strokeStyle = "hsl(126 72% 57%)"
      g.lineWidth = 46
      g.beginPath()
      g.moveTo(-34, -44)
      g.bezierCurveTo(20, -60, 40, -10, -6, 6)
      g.bezierCurveTo(-52, 22, -30, 60, 34, 44)
      g.stroke()
      g.strokeStyle = INK
      g.lineWidth = 6
      g.beginPath()
      for (let i = 0; i <= 46; i++) {
        const t = (i / 46) * Math.PI * 5
        const r = 3 + i * 0.38
        if (i) g.lineTo(14 + Math.cos(t) * r, -30 + Math.sin(t) * r)
        else g.moveTo(14 + Math.cos(t) * r, -30 + Math.sin(t) * r)
      }
      g.stroke()
      g.beginPath()
      g.moveTo(-50, -40)
      g.lineTo(-36, -54)
      g.lineTo(-28, -36)
      g.lineTo(-14, -50)
      g.moveTo(-46, 22)
      g.lineTo(-20, 30)
      g.lineTo(-40, 44)
      g.lineTo(-10, 50)
      g.moveTo(14, 34)
      g.lineTo(40, 40)
      g.stroke()
      g.fillStyle = INK
      for (const [x, y] of [
        [-24, 2],
        [40, 10],
        [-4, -52],
      ]) {
        g.beginPath()
        g.arc(x, y, 4.5, 0, 7)
        g.fill()
      }
    },
    0,
  ],
  [
    (g) => {
      // gatito
      g.strokeStyle = INK
      g.lineWidth = 6
      g.lineJoin = "round"
      // orejas
      for (const s of [-1, 1]) {
        g.beginPath()
        g.moveTo(26 * s, -40)
        g.lineTo(58 * s, -74)
        g.lineTo(64 * s, -18)
        g.closePath()
        g.fillStyle = "hsl(30.9 100% 68.4%)"
        g.fill()
        g.stroke()
        g.beginPath()
        g.moveTo(34 * s, -38)
        g.lineTo(54 * s, -60)
        g.lineTo(57 * s, -30)
        g.closePath()
        g.fillStyle = "hsl(343.2 100% 88.8%)"
        g.fill()
      }
      // cabeza
      g.beginPath()
      g.ellipse(0, 6, 72, 60, 0, 0, 7)
      g.fillStyle = "hsl(30.9 100% 68.4%)"
      g.fill()
      g.stroke()
      // rayitas de la frente
      g.lineWidth = 5
      for (const x of [-14, 0, 14]) {
        g.beginPath()
        g.moveTo(x, -50)
        g.lineTo(x, -34)
        g.stroke()
      }
      // ojos
      g.fillStyle = INK
      for (const s of [-1, 1]) {
        g.beginPath()
        g.ellipse(26 * s, 2, 10, 13, 0, 0, 7)
        g.fill()
        g.fillStyle = "hsl(0 0% 100%)"
        g.beginPath()
        g.arc(26 * s - 3, -3, 3.6, 0, 7)
        g.fill()
        g.fillStyle = INK
      }
      // mejillas
      g.fillStyle = "hsl(346.7 100% 73.5% / 0.45)"
      for (const s of [-1, 1]) {
        g.beginPath()
        g.ellipse(44 * s, 24, 11, 7, 0, 0, 7)
        g.fill()
      }
      // nariz y boca
      g.fillStyle = "hsl(345.7 100% 74.5%)"
      g.beginPath()
      g.moveTo(-7, 18)
      g.lineTo(7, 18)
      g.lineTo(0, 26)
      g.closePath()
      g.fill()
      g.lineWidth = 4
      g.beginPath()
      g.moveTo(0, 26)
      g.quadraticCurveTo(-4, 36, -13, 32)
      g.moveTo(0, 26)
      g.quadraticCurveTo(4, 36, 13, 32)
      g.stroke()
      // bigotes
      g.lineWidth = 3.5
      for (const s of [-1, 1])
        for (const [y0, y1] of [
          [22, 16],
          [30, 32],
        ]) {
          g.beginPath()
          g.moveTo(52 * s, y0)
          g.lineTo(88 * s, y1)
          g.stroke()
        }
    },
    8,
  ],
  [
    (g) => {
      // Clawd en insignia
      g.beginPath()
      g.arc(0, 0, 74, 0, 7)
      g.fillStyle = "hsl(39 39% 93%)"
      g.fill()
      g.lineWidth = 7
      g.strokeStyle = "hsl(14.8 63.1% 59.6%)"
      g.stroke()
      g.save()
      g.rotate(-0.12)
      g.translate(0, 6)
      pix(
        g,
        [
          "  XXXXXXXXXX  ",
          "  XXXXXXXXXX  ",
          "  XXoXXXXoXX  ",
          "  XXoXXXXoXX  ",
          "XXXXXXXXXXXXXX",
          "  XXXXXXXXXX  ",
          "  XXXXXXXXXX  ",
          "  X X    X X  ",
        ],
        8,
        { X: "hsl(14.8 63.1% 59.6%)", o: INK },
      )
      g.restore()
      // destellos
      g.fillStyle = "hsl(14.8 63.1% 59.6%)"
      for (const [x, y, r] of [
        [-46, -40, 9],
        [48, -34, 6],
        [44, 42, 7],
      ]) {
        g.beginPath()
        g.moveTo(x, y - r)
        g.lineTo(x + r * 0.3, y - r * 0.3)
        g.lineTo(x + r, y)
        g.lineTo(x + r * 0.3, y + r * 0.3)
        g.lineTo(x, y + r)
        g.lineTo(x - r * 0.3, y + r * 0.3)
        g.lineTo(x - r, y)
        g.lineTo(x - r * 0.3, y - r * 0.3)
        g.closePath()
        g.fill()
      }
    },
    6,
  ],
  [
    (g) => {
      // enderman
      pix(
        g,
        [
          "XxXXxXXX",
          "XXXxXXxX",
          "xXXXXxXX",
          "XXxXXXXx",
          "mPmXXmPm",
          "XXXxXXXX",
          "XxXXXXxX",
          "XXXXxXXX",
        ],
        16,
        {
          X: "hsl(0 0% 8.6%)",
          x: "hsl(0 0% 4.3%)",
          m: "hsl(287.9 92.8% 72.7%)",
          P: "hsl(289 100% 49%)",
        },
      )
    },
    8,
  ],
  [(g) => langBadge(g, "hsl(211.4 60.3% 48.4%)", "TS"), 8],
  [(g) => langBadge(g, "hsl(270 50% 40%)", "CSS"), 8],
]

function langBadge(g: CanvasRenderingContext2D, color: string, label: string) {
  const s = 66,
    r = 14
  g.rotate(label === "TS" ? -0.1 : 0.08)
  g.beginPath()
  g.moveTo(-s + r, -s)
  g.arcTo(s, -s, s, s, r)
  g.arcTo(s, s, -s, s, r)
  g.arcTo(-s, s, -s, -s, r)
  g.arcTo(-s, -s, s, -s, r)
  g.closePath()
  g.fillStyle = color
  g.fill()
  g.fillStyle = "hsl(0 0% 100%)"
  g.textAlign = "right"
  g.textBaseline = "alphabetic"
  g.font = `800 ${label.length > 2 ? 46 : 60}px "Segoe UI", Arial, sans-serif`
  g.fillText(label, s - 10, s - 12)
}
