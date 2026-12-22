#!/usr/bin/env node
/**
 * GLSL declaration checks.
 *
 *   node scripts/test-shaders.mjs        (needs three, but no GPU)
 *
 * WHY THIS EXISTS
 * There is no WebGL in a test runner, so a shader that will not compile passes
 * every other check in this repository and then renders a black screen. And
 * the specific way it goes wrong is nasty: GLSL has no shared scope between
 * the vertex and fragment stages, so a uniform declared in one and used in the
 * other is a compile error rather than the obvious-looking sharing it appears
 * to be. That is exactly what happened adding whitecaps — `uAmplitude` was
 * declared in the vertex shader, used in the fragment shader, and the ocean
 * would have failed to compile at all.
 *
 * So this parses each stage and checks that everything it references is
 * declared in that stage, and that varyings agree across the pair.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as THREE from 'three'

import { ATMO_GLSL, hazeCPU, patchFog, skyCumulus, skyRadianceCPU, sunDirectionFromEnv } from '../src/scene/Atmosphere.js'
import { installFilm } from '../src/scene/FilmCurve.js'
import { softenSeams } from '../src/scene/SunShadows.js'
import { CASE1_MIN_CEILING_FT, lowestBaseFt } from '../src/world/cloudField.js'
import { OCEAN_SHADERS } from '../src/scene/Ocean.js'
import { WAVE_SHADERS, inverseFFT2, makeSpectrum } from '../src/scene/OceanWaves.js'
import { KELVIN_HALF_ANGLE_DEG, KELVIN_K0, ShipWakes, kelvinWaveCount } from '../src/scene/Wake.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}

/** Comments out first: the prose in them talks ABOUT uniforms. */
const strip = (glsl) => glsl.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')

/**
 * Pull a template-literal shader out of a source file by its variable name, with
 * any shared chunks it includes put in, or everything a chunk declares looks
 * undeclared.
 */
function shaderSource(file, name, chunks = {}) {
  const src = readFileSync(join(ROOT, file), 'utf8')
  const at = src.indexOf(`const ${name} = /* glsl */ \``)
  const start = at >= 0 ? src.indexOf('`', at) : src.indexOf('`', src.indexOf(`const ${name} =`))
  if (start < 0) return null
  const end = src.indexOf('`', start + 1)
  return strip(src.slice(start + 1, end).replace(/\$\{(\w+)\}/g, (all, id) => chunks[id] ?? all))
}

const DECL = /\b(?:uniform|varying|attribute|in|out)\s+\w+\s+([A-Za-z_]\w*)/g
const USE = /\b([uv][A-Z]\w*)\b/g

/**
 * Three.js prepends a large block of built-ins to every ShaderMaterial, so
 * these are declared even though the file does not say so.
 */
const THREE_BUILTINS = new Set([
  'uv', 'uv1', 'uv2', 'uv3', 'viewMatrix', 'vUv',
])

function check(label, vert, frag) {
  if (!vert || !frag) {
    bad(`${label}: could not find both stages`)
    return
  }

  const declared = (src) => {
    const out = new Set()
    for (const m of src.matchAll(DECL)) out.add(m[1])
    return out
  }
  const used = (src) => {
    const out = new Set()
    // Strip declarations first, or every declaration counts as a use and the
    // check can never fail.
    const body = src.replace(DECL, '')
    for (const m of body.matchAll(USE)) out.add(m[1])
    return out
  }

  const vDecl = declared(vert)
  const fDecl = declared(frag)

  for (const [stage, decl, src] of [
    ['vertex', vDecl, vert],
    ['fragment', fDecl, frag],
  ]) {
    const missing = [...used(src)].filter((id) => !decl.has(id) && !THREE_BUILTINS.has(id))
    if (missing.length) {
      bad(`${label} ${stage} stage uses undeclared: ${missing.join(', ')}`)
    } else {
      ok(`${label} ${stage} stage declares everything it uses (${decl.size} declarations)`)
    }
  }

  // Varyings have to appear in both stages, identically.
  const varyings = (src) =>
    new Set([...src.matchAll(/\bvarying\s+(\w+)\s+([A-Za-z_]\w*)/g)].map((m) => `${m[1]} ${m[2]}`))
  const vv = varyings(vert)
  const fv = varyings(frag)
  const onlyVert = [...vv].filter((v) => !fv.has(v))
  const onlyFrag = [...fv].filter((v) => !vv.has(v))
  if (onlyVert.length || onlyFrag.length) {
    bad(
      `${label} varyings disagree — vertex only: [${onlyVert.join(', ')}], ` +
        `fragment only: [${onlyFrag.join(', ')}]`,
    )
  } else {
    ok(`${label} varyings match across both stages (${vv.size})`)
  }
}

/** Names of every uniform a shader declares. */
const uniformsOf = (src) => new Set([...src.matchAll(/\buniform\s+\w+\s+([A-Za-z_]\w*)/g)].map((m) => m[1]))

/** Every uniform the shader declares must actually be supplied from JS. */
function checkUniformsSupplied(label, sources, supplied) {
  const declared = new Set(sources.flatMap((s) => [...uniformsOf(s)]))
  const missing = [...declared].filter((u) => !supplied.has(u))
  if (missing.length) {
    bad(`${label}: shader declares ${missing.join(', ')} but nothing supplies it`)
  } else {
    ok(`${label}: all ${declared.size} uniforms are supplied from JavaScript`)
  }
}

/** The keys of an object literal of uniforms, from the source. */
function suppliedIn(file, opening, closing) {
  const src = readFileSync(join(ROOT, file), 'utf8')
  const at = src.indexOf(opening)
  if (at < 0) return new Set()
  return new Set([...src.slice(at, src.indexOf(closing, at)).matchAll(/^\s*(u[A-Z]\w*)\s*:/gm)].map((m) => m[1]))
}

/**
 * The body of a GLSL function, for checks on what it may not contain.
 */
function functionBody(src, name) {
  const at = src.search(new RegExp(`\\b\\w+ ${name}\\s*\\(`))
  if (at < 0) return null
  let depth = 0
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}' && --depth === 0) return src.slice(at, i + 1)
  }
  return null
}

console.log('\n--- ocean ---')
{
  // The strings the browser is given, chunks and numbers filled in.
  const vert = strip(OCEAN_SHADERS.vertexShader)
  const frag = strip(OCEAN_SHADERS.fragmentShader)
  check('ocean', vert, frag)

  const supplied = new Set([
    ...suppliedIn('src/scene/Ocean.js', 'this.uniforms = {', '\n    }'),
    ...suppliedIn('src/scene/Atmosphere.js', 'this.uniforms = {', '\n    }'),
    ...Object.keys(new ShipWakes().uniforms),
  ])
  checkUniformsSupplied('ocean', [vert, frag], supplied)

  // A number that failed to arrive prints as text and is a compile error.
  const holes = [vert, frag, ...Object.values(WAVE_SHADERS)].filter((s) => /undefined|NaN|\[object/.test(s))
  if (holes.length) bad('ocean: a value was missing when a shader was assembled')
  else ok('ocean: every number built into the shaders is a number')

  // An ordinary texture read inside a branch has no reliable idea how big a
  // pixel is, and the seams it makes only show on some makes of graphics card.
  for (const name of ['shipWake', 'froth']) {
    const body = functionBody(frag, name)
    if (!body) bad(`ocean: ${name}() is missing`)
    else if (/\btexture\s*\(/.test(body)) bad(`ocean: ${name}() reads a texture in a branch without saying how big a pixel is`)
    else ok(`ocean: ${name}() is safe to call from a branch`)
  }
}

console.log('\n--- the waves ---')
{
  for (const [stage, opening] of [
    ['evolveFragment', 'this.evolve = mat('],
    ['fftFragment', 'this.fft = mat('],
    ['resolveFragment', 'this.resolve = mat('],
  ]) {
    checkUniformsSupplied(stage, [strip(WAVE_SHADERS[stage])], suppliedIn('src/scene/OceanWaves.js', opening, '\n    })'))
  }

  // The transform, against the definition of one.
  const n = 8
  const a = Float32Array.from({ length: n * n * 2 }, (_, i) => Math.sin(i * 12.9898) * 0.5)
  const want = new Float64Array(n * n * 2)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const ph = (2 * Math.PI * (i * x + j * y)) / n
      const [re, im] = [a[(j * n + i) * 2], a[(j * n + i) * 2 + 1]]
      want[(y * n + x) * 2] += re * Math.cos(ph) - im * Math.sin(ph)
      want[(y * n + x) * 2 + 1] += re * Math.sin(ph) + im * Math.cos(ph)
    }
  }
  inverseFFT2(a, n)
  const worst = Math.max(...a.map((v, i) => Math.abs(v - want[i])))
  if (worst > 1e-4) bad(`the wave transform is wrong by ${worst.toFixed(4)}`)
  else ok('the wave transform agrees with adding every wave up by hand')

  // How rough it is. Integrate the spectrum: significant wave height is four
  // times the standard deviation of the surface.
  const height = (state) => {
    const S = makeSpectrum(state)
    let m0 = 0
    for (let i = 0; i < 400; i++) {
      const k = 0.01 * 1.02 ** i
      const dk = k * 0.02
      for (let j = 0; j < 72; j++) {
        const th = (j / 72) * 2 * Math.PI
        m0 += S(k * Math.cos(th), k * Math.sin(th)) * k * dk * ((2 * Math.PI) / 72)
      }
    }
    return 4 * Math.sqrt(m0)
  }
  const h2 = height(2)
  if (h2 > 0.4 && h2 < 1.25) ok(`sea state 2 stands ${h2.toFixed(2)} m, wind waves and swell together`)
  else bad(`sea state 2 stands ${h2.toFixed(2)} m, which is not a sea state 2`)
  if (height(4) > h2 * 1.5) ok(`and sea state 4 is properly rougher, ${height(4).toFixed(2)} m`)
  else bad('and a higher sea state is not much rougher')
}

console.log('\n--- the wake ---')
{
  // The arms are not drawn at 19.47 degrees, they come out there: outside that
  // angle no wave of the ship's reaches at all.
  let edge = 0
  for (let deg = 0; deg < 45; deg += 0.01) {
    if (kelvinWaveCount(1000, 1000 * Math.tan((deg * Math.PI) / 180)) > 0) edge = deg
  }
  if (Math.abs(edge - KELVIN_HALF_ANGLE_DEG) < 0.02) ok(`the wake opens at ${edge.toFixed(2)} degrees either side`)
  else bad(`the wake opens at ${edge.toFixed(2)} degrees, not ${KELVIN_HALF_ANGLE_DEG}`)

  // The wave that keeps up with the ship: its length follows from her speed.
  const len = (2 * Math.PI) / KELVIN_K0
  const v = 30 * 0.514444
  if (Math.abs(len - (2 * Math.PI * v * v) / 9.81) < 1) ok(`and at 30 knots her following waves are ${len.toFixed(0)} m long`)
  else bad(`her following waves are ${len.toFixed(0)} m long, which is not 30 knots`)
  if (strip(OCEAN_SHADERS.fragmentShader).includes(`K0 = ${KELVIN_K0.toFixed(6)}`)) ok('the shader uses the same figure')
  else bad('the shader has a different idea of her speed')

  // Left behind, not towed: straight astern on the ship's own heading.
  const wakes = new ShipWakes()
  const ship = { headingDeg: 240, position: { x: 100, z: -50 } }
  wakes.update(ship, { x: 100, y: 200, z: -50 })
  const at = wakes.uniforms.uShip.value[0]
  const h = (240 * Math.PI) / 180
  if (Math.hypot(at.x, at.y) < 1e-6 && Math.abs(at.z - Math.sin(h)) < 1e-9 && Math.abs(at.w + Math.cos(h)) < 1e-9) {
    ok('the wake is centred on the ship and points where she does')
  } else bad(`the wake is at ${at.toArray()} for a ship under the camera heading 240`)
}

console.log('\n--- sky ---')
for (const [label, file, v, f] of [
  ['sky', 'src/scene/SkyDome.js', 'vertexShader', 'fragmentShader'],
  ['lens', 'src/scene/PostPipeline.js', 'COMPOSITE_VERT', 'COMPOSITE'],
  ['sky baker', 'src/scene/Atmosphere.js', 'QUAD_VERT', 'SKY_FRAG'],
]) {
  // The shared atmosphere brings its own uniforms with it.
  check(label, shaderSource(file, v, { ATMO_GLSL }), shaderSource(file, f, { ATMO_GLSL }))
}
{
  const both = ['vertexShader', 'fragmentShader'].map((n) => shaderSource('src/scene/SkyDome.js', n, { ATMO_GLSL }))
  const supplied = new Set([
    ...suppliedIn('src/scene/Atmosphere.js', 'this.uniforms = {', '\n    }'),
    'uGlare', // the dome's own, beside the shared ones
  ])
  checkUniformsSupplied('sky', both, supplied)
}

const truthy = (yes, m) => (yes ? ok(m) : bad(m))

/** `atmosphere.uniforms` has to answer for everything ATMO_GLSL asks. */
{
  const file = readFileSync(join(ROOT, 'src/scene/Atmosphere.js'), 'utf8')
  const wanted = [...shaderSource('src/scene/Atmosphere.js', 'ATMO_GLSL').matchAll(/\buniform\s+\w+\s+(\w+)/g)].map((m) => m[1])
  const at = file.indexOf('this.uniforms = {')
  const block = file.slice(at, file.indexOf('\n    }', at))
  const missing = wanted.filter((u) => !block.includes(`${u}:`))
  truthy(!missing.length, `every uniform ATMO_GLSL declares is in atmosphere.uniforms (${wanted.length}) ${missing}`)
}

/**
 * Three pieces of this renderer work by editing three.js's shader text. An
 * upgrade that rewords a line makes the edit miss, and what you get is not an
 * error but the old look: a flat fog, a grey sky, a seam across the cockpit.
 */
{
  patchFog()
  installFilm()
  const C = THREE.ShaderChunk
  truthy(C.fog_fragment.includes('applyAerial'), 'the haze is in the fog chunk')
  const std = THREE.ShaderLib.standard.fragmentShader
  truthy(
    std.indexOf('fog_fragment') > 0 && std.indexOf('fog_fragment') < std.indexOf('tonemapping_fragment'),
    'and is mixed in before tone mapping, not after',
  )
  truthy(C.tonemapping_pars_fragment.includes('filmChannel'), 'the film curve is in the tone-mapping chunk')
  await import('three/addons/csm/CSM.js').then(({ CSM }) => {
    CSM.prototype.injectInclude()
    softenSeams()
    truthy(/margin = max\(/.test(C.lights_fragment_begin), 'the shadow slices hand over gradually')
  })
}

/** The colours, which are arithmetic and can be held to something. */
{
  const sun = sunDirectionFromEnv()
  const flat = Math.atan2(sun.z, sun.x)
  const look = (away, el) => {
    const a = flat + (away * Math.PI) / 180
    const e = (el * Math.PI) / 180
    return new THREE.Vector3(Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a))
  }
  const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  let worst = 0
  for (let a = 0; a <= 180; a += 15) {
    const d = look(a, 0.7)
    const sky = lum(skyRadianceCPU(d, sun))
    worst = Math.max(worst, Math.abs(lum(hazeCPU(d)) / sky - 1))
  }
  truthy(worst < 0.08, `ships fade to the colour of the sky behind them, all round (worst ${(worst * 100).toFixed(1)}%)`)
  const horizon = skyRadianceCPU(look(120, 1.5), sun)
  const top = skyRadianceCPU(look(120, 80), sun)
  truthy(horizon[2] > horizon[0] * 1.2, `the horizon is blue-white and not beige (b/r ${(horizon[2] / horizon[0]).toFixed(2)})`)
  truthy(top[2] / top[0] > 1.8 * (horizon[2] / horizon[0]), `and overhead is far deeper (b/r ${(top[2] / top[0]).toFixed(2)})`)
  truthy(lum(horizon) > 3 * lum(top), 'and darker')
}

/** The sky draws more clouds than world/cloudField.js does. Same law for all. */
for (const clumps of [10, 16, 20]) {
  const all = skyCumulus(clumps)
  const lowest = lowestBaseFt(all)
  truthy(
    lowest >= CASE1_MIN_CEILING_FT,
    `${all.length} clouds (${clumps} clumps), lowest base ${lowest.toFixed(0)} ft: a CASE 1 ceiling`,
  )
}
{
  // The raymarcher lifts a base by the map's blue channel and never drops it.
  const glsl = shaderSource('src/scene/Atmosphere.js', 'CLOUD_GLSL')
  truthy(/h - BASE - w\.b \*/.test(glsl) && /if \(up < 0\.0/.test(glsl), 'and nothing is drawn below a base')
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall shader checks passed\n')
process.exit(fails ? 1 : 0)
