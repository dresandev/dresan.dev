import { hslToRgb } from "@/lib/color"
import { AVATAR_SHAPES, type AvatarShape, type AvatarShapeName } from "@/lib/avatar-shapes"

type Point = [x: number, y: number]

const OUTLINE_POINTS = 96
const CURVE_STEPS = 16
const EYE_SEGMENTS = 28

export const AVATAR_REST_SHAPE: AvatarShapeName = "blanket"

export const AVATAR_REST_POSE = {
  lookX: 0,
  lookY: 0,
  leftEyeOpen: 1,
  rightEyeOpen: 1,
  smile: 0,
}

export type AvatarPose = typeof AVATAR_REST_POSE

/** Curva Catmull-Rom cerrada que pasa por todos los puntos. */
const traceCurve = (points: Point[]) =>
  points.flatMap((p1, i) => {
    const p0 = points.at(i - 1)!
    const p2 = points[(i + 1) % points.length]
    const p3 = points[(i + 2) % points.length]

    return Array.from({ length: CURVE_STEPS }, (_, step): Point => {
      const t = step / CURVE_STEPS
      const interpolate = (axis: 0 | 1) =>
        p1[axis] +
        0.5 *
          t *
          (p2[axis] -
            p0[axis] +
            t *
              (2 * p0[axis] -
                5 * p1[axis] +
                4 * p2[axis] -
                p3[axis] +
                t * (3 * (p1[axis] - p2[axis]) + p3[axis] - p0[axis])))
      return [interpolate(0), interpolate(1)]
    })
  })

/**
 * Reparte los puntos a distancias iguales empezando por la parte superior, para que cada punto
 * tenga su equivalente en las demás siluetas y la transición no se retuerza.
 */
const resampleOutline = (outline: string) => {
  const curve = traceCurve(outline.split(" ").map((point) => point.split(",").map(Number) as Point))
  const angleFromTop = ([x, y]: Point) => Math.abs(Math.atan2(x, -y))
  const start = curve.reduce(
    (best, point, i) => (angleFromTop(point) < angleFromTop(curve[best]) ? i : best),
    0,
  )
  const loop = [...curve.slice(start), ...curve.slice(0, start + 1)]

  const distances = [0]
  for (let i = 1; i < loop.length; i++) {
    const [x, y] = loop[i]
    const [prevX, prevY] = loop[i - 1]
    distances.push(distances[i - 1] + Math.hypot(x - prevX, y - prevY))
  }

  let segment = 1
  return Array.from({ length: OUTLINE_POINTS }, (_, i) => {
    const distance = (i / OUTLINE_POINTS) * distances.at(-1)!
    while (distances[segment] < distance) segment++
    const from = loop[segment - 1]
    const to = loop[segment]
    const t =
      (distance - distances[segment - 1]) / (distances[segment] - distances[segment - 1] || 1)
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
  }).flat()
}

const parseColor = (color: string) => hslToRgb(color).map((channel) => channel * 255)

const OUTLINE_END = OUTLINE_POINTS * 2
const LEFT_EYE_END = OUTLINE_END + 5
const RIGHT_EYE_END = LEFT_EYE_END + 5

/** Aplana la figura en una lista de números para poder interpolar entre dos cualesquiera. */
export const toShapeValues = (name: AvatarShapeName) => {
  const { outline, leftEye, rightEye, colors }: AvatarShape = AVATAR_SHAPES[name]
  return [...resampleOutline(outline), ...leftEye, ...rightEye, ...colors.flatMap(parseColor)]
}

const drawOutline = (values: number[]) => {
  const pointAt = (i: number) => {
    const index = (i % OUTLINE_POINTS) * 2
    return [values[index], values[index + 1]]
  }
  const midpointAfter = (i: number) => {
    const [x, y] = pointAt(i)
    const [nextX, nextY] = pointAt(i + 1)
    return `${((x + nextX) / 2).toFixed(1)} ${((y + nextY) / 2).toFixed(1)}`
  }

  let path = `M${midpointAfter(0)}`
  for (let i = 1; i <= OUTLINE_POINTS; i++) {
    const [x, y] = pointAt(i)
    path += `Q${x.toFixed(1)} ${y.toFixed(1)} ${midpointAfter(i)}`
  }
  return `${path}Z`
}

const drawEye = (eye: number[], open: number, { lookX, lookY, smile }: AvatarPose) => {
  const [centerX, centerY, halfWidth, halfHeight, tilt] = eye
  // Al cerrarse, el ojo se endereza para que el párpado quede horizontal.
  const angle = (tilt * open * Math.PI) / 180

  const points = Array.from({ length: EYE_SEGMENTS }, (_, i) => {
    const turn = (i / EYE_SEGMENTS) * Math.PI * 2
    const across = Math.cos(turn)
    const arch = smile * (0.5 - across ** 2) * halfHeight
    const x = across * halfWidth * (1 + smile * 0.25)
    const y = Math.sin(turn) * halfHeight * open - arch

    const rotatedX = x * Math.cos(angle) - y * Math.sin(angle)
    const rotatedY = x * Math.sin(angle) + y * Math.cos(angle)
    return `${(centerX + lookX + rotatedX).toFixed(1)} ${(centerY + lookY + rotatedY).toFixed(1)}`
  })

  return `M${points.join("L")}Z`
}

export const drawAvatar = (values: number[], pose: AvatarPose) => {
  const channels = values.slice(RIGHT_EYE_END)
  return {
    outline: drawOutline(values),
    leftEye: drawEye(values.slice(OUTLINE_END, LEFT_EYE_END), pose.leftEyeOpen, pose),
    rightEye: drawEye(values.slice(LEFT_EYE_END, RIGHT_EYE_END), pose.rightEyeOpen, pose),
    colors: Array.from({ length: channels.length / 3 }, (_, i) => {
      const [red, green, blue] = channels.slice(i * 3, i * 3 + 3).map(Math.round)
      return `rgb(${red} ${green} ${blue})`
    }),
  }
}
