#!/usr/bin/env node
/**
 * GLSL declaration checks.
 *
 *   node scripts/test-shaders.mjs        (dependency-free)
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

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}

/** Pull a template-literal shader out of a source file by its variable name. */
function shaderSource(file, name) {
  const src = readFileSync(join(ROOT, file), 'utf8')
  const at = src.indexOf(`const ${name} = /* glsl */ \``)
  const start = at >= 0 ? src.indexOf('`', at) : src.indexOf('`', src.indexOf(`const ${name} =`))
  if (start < 0) return null
  const end = src.indexOf('`', start + 1)
  const glsl = src.slice(start + 1, end)
  // Comments out first. The prose in this file talks ABOUT uniforms, and
  // "a uniform used in the fragment shader" parses as a declaration of
  // something called `in` if you let it. Which it did.
  return glsl.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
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

function check(label, file, vertName, fragName) {
  const vert = shaderSource(file, vertName)
  const frag = shaderSource(file, fragName)
  if (!vert || !frag) {
    bad(`${label}: could not extract ${vertName} / ${fragName} from ${file}`)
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

/** Every uniform the shader declares must actually be supplied from JS. */
function checkUniformsSupplied(label, file, names, uniformsVar) {
  const src = readFileSync(join(ROOT, file), 'utf8')
  const at = src.indexOf(uniformsVar)
  const block = src.slice(at, src.indexOf('\n    }', at))
  const supplied = new Set([...block.matchAll(/^\s*(u[A-Z]\w*)\s*:/gm)].map((m) => m[1]))

  const declared = new Set()
  for (const name of names) {
    const shader = shaderSource(file, name)
    for (const m of shader.matchAll(/\buniform\s+\w+\s+([A-Za-z_]\w*)/g)) declared.add(m[1])
  }

  const missing = [...declared].filter((u) => !supplied.has(u))
  if (missing.length) {
    bad(`${label}: shader declares ${missing.join(', ')} but nothing supplies it`)
  } else {
    ok(`${label}: all ${declared.size} uniforms are supplied from JavaScript`)
  }
}

console.log('\n--- ocean ---')
check('ocean', 'src/scene/Ocean.js', 'vertexShader', 'fragmentShader')
checkUniformsSupplied('ocean', 'src/scene/Ocean.js', ['vertexShader', 'fragmentShader'], 'this.uniforms = {')

// The horizon disc is positioned from WAVE_AMP_SUM, which is a JavaScript copy
// of six numbers that live in the GLSL. Nothing stops someone tuning the wave
// spectrum in the shader and leaving the copy stale, and the failure is silent:
// the disc creeps up through the troughs and starts punching flat holes in the
// sea. So re-add the shader's own literals and compare.
{
  const src = shaderSource('src/scene/Ocean.js', 'vertexShader')
  const sum = [...src.matchAll(/amps\[\d\]\s*=\s*([\d.]+)/g)].reduce((a, m) => a + Number(m[1]), 0)
  const js = Number(
    readFileSync(join(ROOT, 'src/scene/Ocean.js'), 'utf8').match(
      /export const WAVE_AMP_SUM = ([\d.]+)/,
    )[1],
  )
  if (Math.abs(sum - js) > 1e-6) {
    bad(`ocean: shader amplitudes sum to ${sum.toFixed(3)} but WAVE_AMP_SUM says ${js}`)
  } else {
    ok(`ocean: WAVE_AMP_SUM matches the shader's six components (${sum.toFixed(2)})`)
  }
}

console.log('\n--- sky ---')
check('sky', 'src/scene/SkyDome.js', 'vertexShader', 'fragmentShader')

console.log(fails ? `\n${fails} FAILURES\n` : '\nall shader checks passed\n')
process.exit(fails ? 1 : 0)
