import * as THREE from "three"

/* GLB mínimo: mallas estáticas (posición, normal, índices) con la jerarquía de nodos aplicada, fundidas en una sola geometría. */
export function parseGLB(buf: ArrayBuffer): THREE.BufferGeometry {
  const dv = new DataView(buf)
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("El archivo no es un GLB")
  let off = 12
  let json: any = null
  let bin: ArrayBuffer | null = null
  while (off < dv.byteLength) {
    const len = dv.getUint32(off, true)
    const type = dv.getUint32(off + 4, true)
    off += 8
    if (type === 0x4e4f534a)
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off, len)))
    else if (type === 0x004e4942) bin = buf.slice(off, off + len)
    off += len
  }
  if (!json || !bin) throw new Error("GLB incompleto")
  const binBuf = bin
  const CT: Record<number, any> = {
    5120: Int8Array,
    5121: Uint8Array,
    5122: Int16Array,
    5123: Uint16Array,
    5125: Uint32Array,
    5126: Float32Array,
  }
  const NC: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }
  const acc = (i: number) => {
    const a = json.accessors[i]
    const bv = json.bufferViews[a.bufferView]
    const T = CT[a.componentType]
    const n = NC[a.type]
    const start = (bv.byteOffset || 0) + (a.byteOffset || 0)
    const stride = bv.byteStride || 0
    if (!stride || stride === n * T.BYTES_PER_ELEMENT)
      return new T(binBuf.slice(start, start + a.count * n * T.BYTES_PER_ELEMENT))
    const out = new T(a.count * n)
    const d = new DataView(binBuf)
    for (let k = 0; k < a.count; k++)
      for (let c = 0; c < n; c++) out[k * n + c] = d.getFloat32(start + k * stride + c * 4, true)
    return out
  }
  const parts: THREE.BufferGeometry[] = []
  const walk = (ni: number, parent: THREE.Matrix4) => {
    const n = json.nodes[ni]
    const m = new THREE.Matrix4()
    if (n.matrix) m.fromArray(n.matrix)
    else
      m.compose(
        new THREE.Vector3().fromArray(n.translation || [0, 0, 0]),
        new THREE.Quaternion().fromArray(n.rotation || [0, 0, 0, 1]),
        new THREE.Vector3().fromArray(n.scale || [1, 1, 1]),
      )
    m.premultiply(parent)
    if (n.mesh !== undefined)
      for (const pr of json.meshes[n.mesh].primitives) {
        if (pr.mode !== undefined && pr.mode !== 4) continue
        const g = new THREE.BufferGeometry()
        g.setAttribute(
          "position",
          new THREE.BufferAttribute(new Float32Array(acc(pr.attributes.POSITION)), 3),
        )
        if (pr.attributes.NORMAL !== undefined)
          g.setAttribute(
            "normal",
            new THREE.BufferAttribute(new Float32Array(acc(pr.attributes.NORMAL)), 3),
          )
        // Se conserva el tipo original de los índices (Uint16 si cabe) y la geometría indexada.
        if (pr.indices !== undefined) g.setIndex(new THREE.BufferAttribute(acc(pr.indices), 1))
        if (!g.attributes.normal) g.computeVertexNormals()
        g.applyMatrix4(m)
        parts.push(g)
      }
    ;(n.children || []).forEach((c: number) => walk(c, m))
  }
  ;(json.scenes[json.scene || 0].nodes || []).forEach((n: number) => walk(n, new THREE.Matrix4()))
  if (!parts.length) throw new Error("El GLB no trae mallas")
  if (parts.length === 1) return parts[0]
  // Varias mallas: se funden en una sola geometría indexada, desplazando los índices de cada parte.
  const total = parts.reduce((s, g) => s + g.attributes.position.count, 0)
  const idxTotal = parts.reduce(
    (s, g) => s + (g.index ? g.index.count : g.attributes.position.count),
    0,
  )
  const pos = new Float32Array(total * 3)
  const nor = new Float32Array(total * 3)
  const idx = total > 65535 ? new Uint32Array(idxTotal) : new Uint16Array(idxTotal)
  let o = 0
  let io = 0
  for (const g of parts) {
    const count = g.attributes.position.count
    pos.set(g.attributes.position.array as Float32Array, o * 3)
    nor.set(g.attributes.normal.array as Float32Array, o * 3)
    if (g.index) for (let k = 0; k < g.index.count; k++) idx[io++] = g.index.getX(k) + o
    else for (let k = 0; k < count; k++) idx[io++] = k + o
    o += count
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3))
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3))
  out.setIndex(new THREE.BufferAttribute(idx, 1))
  return out
}
