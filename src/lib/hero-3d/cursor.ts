import * as THREE from "three"

/** Flecha de cursor extruida con esquinas redondeadas, centrada y con su caja calculada. */
export function createCursorGeometry() {
  const pts: [number, number][] = [
    [0, 1],
    [0.78, -0.82],
    [0, -0.42],
    [-0.78, -0.82],
  ]
  const R = 0.13
  const sh = new THREE.Shape()
  pts.forEach((p, i) => {
    const a = new THREE.Vector2(...pts[(i + 3) % 4])
    const b = new THREE.Vector2(...p)
    const c = new THREE.Vector2(...pts[(i + 1) % 4])
    const p0 = b.clone().add(a.clone().sub(b).setLength(R))
    const p1 = b.clone().add(c.clone().sub(b).setLength(R))
    if (i === 0) sh.moveTo(p0.x, p0.y)
    else sh.lineTo(p0.x, p0.y)
    sh.quadraticCurveTo(b.x, b.y, p1.x, p1.y)
  })
  sh.closePath()
  const g = new THREE.ExtrudeGeometry(sh, {
    depth: 0.3,
    bevelEnabled: true,
    bevelSize: 0.07,
    bevelThickness: 0.07,
    bevelSegments: 6,
    curveSegments: 14,
  })
  g.center()
  g.computeBoundingBox()
  return g
}
