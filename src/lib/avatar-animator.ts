import {
  AVATAR_REST_POSE,
  AVATAR_REST_SHAPE,
  drawAvatar,
  toShapeValues,
  type AvatarPose,
} from "@/lib/avatar"
import { AVATAR_SHAPES, type AvatarShapeName } from "@/lib/avatar-shapes"

export interface AvatarGesture {
  duration: number
  pose: Partial<AvatarPose>
}

export const AVATAR_GESTURES = {
  blink: { duration: 130, pose: { leftEyeOpen: 0.18, rightEyeOpen: 0.18 } },
  wink: { duration: 450, pose: { rightEyeOpen: 0.18 } },
  smile: { duration: 1400, pose: { leftEyeOpen: 0.3, rightEyeOpen: 0.3, smile: 1 } },
  lookLeft: { duration: 1200, pose: { lookX: -16 } },
  lookRight: { duration: 1200, pose: { lookX: 18, lookY: -4 } },
} satisfies Record<string, AvatarGesture>

interface Spring {
  value: number
  velocity: number
  target: number
}

interface SpringConfig {
  speed: number
  /** Menor que 1: cuanto más bajo, más rebota */
  damping: number
}

const BODY_SPRING: SpringConfig = { speed: 13, damping: 0.6 }
const LOOK_SPRING: SpringConfig = { speed: 10, damping: 0.9 }
const EYELID_SPRING: SpringConfig = { speed: 45, damping: 0.95 }

const shapeNames = Object.keys(AVATAR_SHAPES) as AvatarShapeName[]
const poseKeys = Object.keys(AVATAR_REST_POSE) as (keyof AvatarPose)[]

const createSpring = (value: number): Spring => ({ value, velocity: 0, target: value })

// Solución exacta del muelle: estable con cualquier duración de frame.
const stepSpring = (spring: Spring, { speed, damping }: SpringConfig, dt: number) => {
  const frequency = speed * Math.sqrt(1 - damping ** 2)
  const friction = speed * damping
  const offset = spring.value - spring.target
  const swing = (spring.velocity + friction * offset) / frequency
  const decay = Math.exp(-friction * dt)
  const cos = Math.cos(frequency * dt)
  const sin = Math.sin(frequency * dt)

  const nextOffset = decay * (offset * cos + swing * sin)
  spring.value = spring.target + nextOffset
  spring.velocity = decay * frequency * (swing * cos - offset * sin) - friction * nextOffset
}

const isSettled = ({ value, velocity, target }: Spring) =>
  Math.abs(value - target) < 0.01 && Math.abs(velocity) < 0.1

/** Devuelve los controles del avatar, o null si no se puede o no se debe animar. */
export function createAvatarAnimator(avatar: SVGSVGElement) {
  const outline = avatar.querySelector<SVGPathElement>("[data-avatar-outline]")
  const leftEye = avatar.querySelector<SVGPathElement>("[data-avatar-eye='left']")
  const rightEye = avatar.querySelector<SVGPathElement>("[data-avatar-eye='right']")
  if (!outline || !leftEye || !rightEye) return null
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null

  const colorStops = avatar.querySelectorAll<SVGStopElement>("[data-avatar-color]")
  const body = toShapeValues(AVATAR_REST_SHAPE).map(createSpring)
  const look = [createSpring(AVATAR_REST_POSE.lookX), createSpring(AVATAR_REST_POSE.lookY)]
  const eyelids = [
    createSpring(AVATAR_REST_POSE.leftEyeOpen),
    createSpring(AVATAR_REST_POSE.rightEyeOpen),
    createSpring(AVATAR_REST_POSE.smile),
  ]
  const [lookX, lookY] = look
  const [leftEyeOpen, rightEyeOpen, smile] = eyelids
  const pose: Record<keyof AvatarPose, Spring> = { lookX, lookY, leftEyeOpen, rightEyeOpen, smile }
  const springs = [...body, ...look, ...eyelids]

  let shape = AVATAR_REST_SHAPE
  let frame = 0
  let lastTime = 0

  const render = (time: number) => {
    const dt = Math.max(0, time - lastTime) / 1000
    lastTime = time
    body.forEach((spring) => stepSpring(spring, BODY_SPRING, dt))
    look.forEach((spring) => stepSpring(spring, LOOK_SPRING, dt))
    eyelids.forEach((spring) => stepSpring(spring, EYELID_SPRING, dt))

    const drawing = drawAvatar(
      body.map(({ value }) => value),
      {
        lookX: lookX.value,
        lookY: lookY.value,
        leftEyeOpen: leftEyeOpen.value,
        rightEyeOpen: rightEyeOpen.value,
        smile: smile.value,
      },
    )
    outline.setAttribute("d", drawing.outline)
    leftEye.setAttribute("d", drawing.leftEye)
    rightEye.setAttribute("d", drawing.rightEye)
    colorStops.forEach((stop) =>
      stop.setAttribute("stop-color", drawing.colors[Number(stop.dataset.avatarColor)]),
    )

    frame = springs.every(isSettled) ? 0 : requestAnimationFrame(render)
  }

  const start = () => {
    if (frame) return
    lastTime = performance.now()
    frame = requestAnimationFrame(render)
  }

  const pickOtherShape = () => {
    const others = shapeNames.filter((name) => name !== shape)
    return others[Math.floor(Math.random() * others.length)]
  }

  return {
    moveTo(nextPose: Partial<AvatarPose> = {}) {
      const target = { ...AVATAR_REST_POSE, ...nextPose }
      poseKeys.forEach((key) => (pose[key].target = target[key]))
      start()
    },
    morphToRandomShape() {
      shape = pickOtherShape()
      toShapeValues(shape).forEach((value, i) => (body[i].target = value))
      start()
    },
  }
}
