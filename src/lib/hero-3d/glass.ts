import * as THREE from "three"
import { hslToRgb } from "@/lib/color"
import type { Hero3DConfig } from "./config"
import { GLASS_FRAG, GLASS_VERT } from "./shaders"

export type GlassUniforms = Record<string, THREE.IUniform>

/** Uniforms compartidos por todas las caras de un mismo vidrio. */
export function createGlassUniforms(): GlassUniforms {
  return {
    uProjView: { value: new THREE.Matrix4() },
    uTime: { value: 0 },
    uIor: { value: 1.2 },
    uThickness: { value: 1 },
    uRoughness: { value: 0.3 },
    uChroma: { value: 0.3 },
    uDistortion: { value: 0.2 },
    uDistScale: { value: 1 },
    uDistSpeed: { value: 0.2 },
    uGrain: { value: 0.5 },
    uGrainSize: { value: 2 },
    uMaxLod: { value: 5 },
    uColTop: { value: new THREE.Color() },
    uColBottom: { value: new THREE.Color() },
    uEnvTop: { value: new THREE.Color() },
    uEnvBottom: { value: new THREE.Color() },
    uKey: { value: new THREE.Color() },
    uRimCol: { value: new THREE.Color() },
    uGradLo: { value: 0 },
    uGradHi: { value: 1 },
    uAlphaTop: { value: 0.8 },
    uAlphaBottom: { value: 0.3 },
    uEdge: { value: 0.3 },
    uReflect: { value: 0.5 },
    uRim: { value: 0.3 },
    uSpec: { value: 1 },
    uShine: { value: 400 },
    uYMin: { value: -1 },
    uYMax: { value: 1 },
  }
}

/** `back` = 1 para la pasada de caras traseras. */
export function createGlassMaterial(
  uniforms: GlassUniforms,
  samples: number,
  side: THREE.Side,
  back: number,
  extra: Record<string, THREE.IUniform> = {},
) {
  return new THREE.ShaderMaterial({
    vertexShader: GLASS_VERT,
    fragmentShader: GLASS_FRAG,
    side,
    defines: { SAMPLES: samples },
    uniforms: Object.assign(
      {},
      uniforms,
      { tBack: { value: null }, uBack: { value: back } },
      extra,
    ),
  })
}

export const setHsl = (target: THREE.Color, color: string) =>
  target.setRGB(...hslToRgb(color), THREE.SRGBColorSpace)

export function syncGlassUniforms(
  GU: GlassUniforms,
  { glass, background }: Pick<Hero3DConfig, "glass" | "background">,
) {
  setHsl(GU.uColTop.value, glass.colTop)
  setHsl(GU.uColBottom.value, glass.colBottom)
  const key = setHsl(new THREE.Color(), glass.keyColor)
  GU.uKey.value.copy(key)
  setHsl(GU.uRimCol.value, glass.rimColor)
  // El entorno reflejado sale del cielo del fondo.
  setHsl(GU.uEnvTop.value, background.sky).lerp(key, 0.55)
  setHsl(GU.uEnvBottom.value, background.skyB).multiplyScalar(0.8)
  GU.uGradLo.value = Math.min(glass.gradLo, glass.gradHi - 0.01)
  GU.uGradHi.value = glass.gradHi
  GU.uAlphaTop.value = glass.alphaTop
  GU.uAlphaBottom.value = glass.alphaBottom
  GU.uEdge.value = glass.edge
  GU.uIor.value = glass.ior
  GU.uThickness.value = glass.thickness
  GU.uRoughness.value = glass.roughness
  GU.uChroma.value = glass.chroma
  GU.uDistortion.value = glass.distortion
  GU.uDistScale.value = glass.distScale
  GU.uDistSpeed.value = glass.distSpeed
  GU.uGrain.value = glass.grain
  GU.uGrainSize.value = glass.grainSize
  GU.uReflect.value = glass.reflect
  GU.uRim.value = glass.rim
  GU.uSpec.value = glass.spec
  GU.uShine.value = glass.shine
}
