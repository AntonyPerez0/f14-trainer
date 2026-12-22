#!/usr/bin/env node
/**
 * Repository self-check.
 *
 *   npm run verify
 *
 * Three things, none of which need the browser, a GPU or the WASM module:
 *
 *   1. every XML file under src/fdm/data is well-formed
 *   2. every .js file parses
 *   3. every relative import resolves to a file that exists
 *
 * The third is the one that earns its keep. A mistyped import in an ES module
 * project fails at runtime, in the browser, after the WASM has loaded — which
 * is a slow way to find a typo.
 *
 * Deliberately dependency-free so it runs on a clean clone before npm install.
 */

import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

let failures = 0
const fail = (file, msg) => {
  failures++
  console.error(`  FAIL  ${file}\n        ${msg}`)
}
const ok = (msg) => console.log(`  ok    ${msg}`)

/* ------------------------------------------------------------------ */

function walk(dir, filter, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    const p = join(dir, entry.name)
    if (entry.isDirectory()) walk(p, filter, out)
    else if (filter(entry.name)) out.push(p)
  }
  return out
}

const rel = (p) => p.slice(ROOT.length + 1)

/* ------------------------------------------------------------------ *
 *  1. XML well-formedness                                             *
 * ------------------------------------------------------------------ */

/**
 * Minimal well-formedness check: strips comments, declarations and CDATA, then
 * walks tags maintaining a stack. Catches the mistakes people actually make in
 * hand-written JSBSim configs — unclosed elements, mismatched names, stray
 * angle brackets and unquoted attributes.
 */
function checkXml(text) {
  let src = text
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')

  const stack = []
  const tagRe = /<\s*(\/?)\s*([A-Za-z_][\w.:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)\s*>/g

  let match
  let lastIndex = 0
  while ((match = tagRe.exec(src))) {
    const between = src.slice(lastIndex, match.index)
    if (between.includes('<')) {
      return `stray "<" before ${match[0].slice(0, 40)}`
    }
    lastIndex = tagRe.lastIndex

    const [, closing, name, attrs, selfClose] = match

    // Attribute sanity: name="value" or name='value' only.
    const attrText = attrs.trim()
    if (attrText) {
      const attrRe = /([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g
      const consumed = attrText.replace(attrRe, '').trim()
      if (consumed) return `unparsable attributes on <${name}>: ${consumed.slice(0, 40)}`
    }

    if (closing) {
      const top = stack.pop()
      if (top !== name) {
        return `</${name}> closes <${top ?? 'nothing'}>`
      }
    } else if (!selfClose) {
      stack.push(name)
    }
  }

  if (src.slice(lastIndex).includes('<')) return 'trailing "<" outside a tag'
  if (stack.length) return `unclosed: <${stack.join('>, <')}>`
  return null
}

console.log('\nXML')
const xmlFiles = walk(join(ROOT, 'src'), (n) => n.endsWith('.xml'))
if (!xmlFiles.length) fail('src', 'no XML found — the FDM data is missing')
for (const f of xmlFiles) {
  const err = checkXml(readFileSync(f, 'utf8'))
  if (err) fail(rel(f), err)
  else ok(rel(f))
}

/* ------------------------------------------------------------------ *
 *  2. JavaScript parses                                               *
 * ------------------------------------------------------------------ */

console.log('\nJavaScript syntax')
const jsFiles = [
  ...walk(join(ROOT, 'src'), (n) => n.endsWith('.js')),
  ...walk(join(ROOT, 'scripts'), (n) => n.endsWith('.mjs')),
  join(ROOT, 'vite.config.js'),
].filter((p) => existsSync(p))

for (const f of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' })
    ok(rel(f))
  } catch (err) {
    fail(rel(f), (err.stderr?.toString() ?? err.message).split('\n').slice(0, 4).join('\n        '))
  }
}

/* ------------------------------------------------------------------ *
 *  3. Relative imports resolve                                        *
 * ------------------------------------------------------------------ */

console.log('\nImport graph')
const importRe = /(?:^|\n)\s*(?:import|export)[\s\S]*?from\s+['"]([^'"]+)['"]/g
const sideEffectRe = /(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g

let importCount = 0
for (const f of jsFiles) {
  const text = readFileSync(f, 'utf8')
  const specs = new Set()
  let m
  while ((m = importRe.exec(text))) specs.add(m[1])
  while ((m = sideEffectRe.exec(text))) specs.add(m[1])

  for (const spec of specs) {
    if (!spec.startsWith('.')) continue // bare specifiers are npm's problem
    const clean = spec.split('?')[0]
    const target = resolve(dirname(f), clean)
    const candidates = extname(clean)
      ? [target]
      : [target, `${target}.js`, join(target, 'index.js')]
    const found = candidates.some((c) => existsSync(c) && statSync(c).isFile())
    importCount++
    if (!found) fail(rel(f), `cannot resolve "${spec}"`)
  }
}
ok(`${importCount} relative imports resolve`)

/* ------------------------------------------------------------------ *
 *  4. The rails agree with the flight model                           *
 *                                                                     *
 *  The aeroplane is flown on rails now, but the ANGLE OF ATTACK it     *
 *  holds along them is still solved from lift, and the coefficients    *
 *  for that are a linearisation of the JSBSim tables in f-14b.xml.     *
 *  Those tables are the closest thing this project has to a primary    *
 *  source, so the linear model is checked against them here rather     *
 *  than trusted. Retune the flight model and the rails must follow —   *
 *  or fail the build.                                                  *
 * ------------------------------------------------------------------ */

console.log('\nRails against the flight model')
{
  const xml = readFileSync(join(ROOT, 'src/fdm/data/aircraft/f-14b/f-14b.xml'), 'utf8')
  const fcs = readFileSync(join(ROOT, 'src/fdm/data/aircraft/f-14b/Systems/fcs.xml'), 'utf8')
  const aero = await import('../src/rails/aero.js')

  const scalarIn = (name) => {
    const at = xml.indexOf(`<function name="${name}">`)
    if (at < 0) return null
    const block = xml.slice(at, xml.indexOf('</function>', at))
    const m = block.match(/<value>\s*([-\d.eE]+)\s*<\/value>/)
    return m ? parseFloat(m[1]) : null
  }

  const liftTable = (() => {
    const at = xml.indexOf('<function name="aero/force/Lift_alpha">')
    const block = xml.slice(at, xml.indexOf('</function>', at))
    const m = block.match(/<tableData>([\s\S]*?)<\/tableData>/)
    return m[1]
      .trim()
      .split('\n')
      .map((l) => l.trim().split(/\s+/).map(Number))
      .filter((r) => r.length === 2 && r.every(Number.isFinite))
  })()

  const interp = (t, x) => {
    if (x <= t[0][0]) return t[0][1]
    if (x >= t[t.length - 1][0]) return t[t.length - 1][1]
    for (let i = 1; i < t.length; i++) {
      if (x <= t[i][0]) {
        const [x0, y0] = t[i - 1]
        const [x1, y1] = t[i]
        return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
      }
    }
    return t[t.length - 1][1]
  }

  const near = (label, got, want, tol) => {
    const good = Math.abs(got - want) <= tol
    const text = `${label}: ${got.toFixed(4)} vs ${want.toFixed(4)} in the XML (tol ${tol})`
    good ? ok(text) : fail('src/rails/aero.js', text)
  }

  // Slope over the segment the approach sits in.
  const slope = (interp(liftTable, 0.2) - interp(liftTable, 0.1)) / 0.1
  near('lift-curve slope per radian', aero.CL_ALPHA, slope, 0.1)

  // Flap increment is a scalar in the XML and a constant here.
  const clFlap = scalarIn('aero/force/Lift_flaps')
  near('flap lift increment', aero.CL_FLAP, clFlap, 0.001)

  // Indexer gain: 15 units really must be 10.5 degrees.
  const gain = parseFloat(
    fcs.slice(fcs.indexOf('instrumentation/aoa-units')).match(/<gain>\s*([\d.]+)\s*<\/gain>/)[1],
  )
  near('AoA units per degree', aero.UNITS_PER_DEG, gain, 1e-5)
  near('15 units in degrees', 15 / aero.UNITS_PER_DEG, 10.5, 0.02)

  // And the whole thing, end to end: the speed the rails fly the groove at.
  const onSpeed = aero.onSpeedKtas(54000)
  const text = `approach speed at 54,000 lb: ${onSpeed.toFixed(1)} ktas (the flight model trims at 136.6)`
  Math.abs(onSpeed - 136.6) < 2.5 ? ok(text) : fail('src/rails/aero.js', text)

  const recovery = aero.onSpeedKtas()
  console.log(
    `        recovery weight ${aero.RECOVERY_WEIGHT_LBS.toLocaleString()} lb -> ` +
      `${recovery.toFixed(1)} knots on speed`,
  )
}

/* ------------------------------------------------------------------ *
 *  5. Every step is pressable and every bind reaches something        *
 *                                                                     *
 *  Two silent failures live here, and both of them look like the       *
 *  program working. A step whose `key` is a typo renders with no key   *
 *  cap and can never be satisfied, so the pattern holds forever with   *
 *  nothing to press. A step assigned to a leg that does not exist is   *
 *  never armed, never shown and never graded — it simply is not in     *
 *  the trainer, and nothing says so.                                   *
 * ------------------------------------------------------------------ */

console.log('\nProcedure wiring')
{
  const { STEPS } = await import('../src/procedures/steps.js')
  const { BINDS } = await import('../src/input/DcsKeymap.js')
  const { LEG_IDS, PHASE_STRIP } = await import('../src/rails/legs.js')
  const mainSrc = readFileSync(join(ROOT, 'src/main.js'), 'utf8')
  const controlsSrc = readFileSync(join(ROOT, 'src/procedures/PilotControls.js'), 'utf8')

  let bad = 0

  for (const step of STEPS) {
    if (step.key && !BINDS[step.key]) {
      fail('src/procedures/steps.js', `step "${step.id}" wants bind "${step.key}", which does not exist`)
      bad++
    }
    if (!LEG_IDS.includes(step.leg)) {
      fail('src/procedures/steps.js', `step "${step.id}" is on leg "${step.leg}", which is not in the pattern`)
      bad++
    }
    if (!step.informational && typeof step.satisfied !== 'function') {
      fail('src/procedures/steps.js', `step "${step.id}" has no way to tell whether it was done`)
      bad++
    }
    if (!step.informational && !step.key) {
      fail('src/procedures/steps.js', `step "${step.id}" asks for an action but names no key`)
      bad++
    }
  }
  if (!bad) ok(`all ${STEPS.length} steps name a real bind on a real leg`)

  for (const p of PHASE_STRIP) {
    if (!LEG_IDS.includes(p.id)) fail('src/rails/legs.js', `phase strip references unknown leg "${p.id}"`)
  }

  // Every bind must end up somewhere: the trainer's own switch in main.js, the
  // aircraft switch in PilotControls, or the held-key path.
  const handled = new Set([
    ...[...mainSrc.matchAll(/case '([\w-]+)':/g)].map((m) => m[1]),
    ...[...controlsSrc.matchAll(/case '([\w-]+)':/g)].map((m) => m[1]),
  ])
  const orphans = Object.entries(BINDS)
    .filter(([id, b]) => !handled.has(id) && !b.held)
    .map(([id]) => id)

  if (orphans.length) {
    for (const id of orphans) {
      fail('src/input/DcsKeymap.js', `bind "${id}" (${BINDS[id].label}) is not handled anywhere`)
    }
  } else {
    ok(`all ${Object.keys(BINDS).length} DCS bindings reach a handler`)
  }

  // Held binds are only useful if something reads them.
  for (const [id, b] of Object.entries(BINDS)) {
    if (!b.held) continue
    if (!controlsSrc.includes(`'${id}'`) && !handled.has(id)) {
      fail('src/input/DcsKeymap.js', `held bind "${id}" is never read`)
    }
  }
}

/* ------------------------------------------------------------------ *
 *  6. Approach-regime arithmetic                                      *
 *                                                                     *
 *  Reads the actual coefficients out of the aircraft XML and works out *
 *  what they imply for a 54,000 lb Tomcat on speed. These three        *
 *  numbers are what the whole trainer is calibrated around, so a typo  *
 *  in a table should fail the build rather than show up as "the jet    *
 *  feels wrong on final".                                             *
 * ------------------------------------------------------------------ */

console.log('\nApproach regime')
{
  const xml = readFileSync(join(ROOT, 'src/fdm/data/aircraft/f-14b/f-14b.xml'), 'utf8')

  const block = (name) => {
    const start = xml.indexOf(`<function name="${name}">`)
    if (start < 0) return null
    const end = xml.indexOf('</function>', start)
    return xml.slice(start, end)
  }

  const scalarOf = (name) => {
    const b = block(name)
    const m = b && b.match(/<value>\s*([-\d.eE]+)\s*<\/value>/)
    return m ? parseFloat(m[1]) : null
  }

  const tableOf = (name) => {
    const b = block(name)
    const m = b && b.match(/<tableData>([\s\S]*?)<\/tableData>/)
    if (!m) return null
    return m[1]
      .trim()
      .split('\n')
      .map((l) => l.trim().split(/\s+/).map(Number))
      .filter((r) => r.length === 2 && r.every(Number.isFinite))
  }

  const interp = (table, x) => {
    if (x <= table[0][0]) return table[0][1]
    const last = table[table.length - 1]
    if (x >= last[0]) return last[1]
    for (let i = 1; i < table.length; i++) {
      const [x1, y1] = table[i]
      if (x <= x1) {
        const [x0, y0] = table[i - 1]
        return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
      }
    }
    return last[1]
  }

  const S = 565
  const W = 54000
  const RHO = 0.0023769
  const ALPHA_ONSPEED_DEG = 10.5
  const alpha = (ALPHA_ONSPEED_DEG * Math.PI) / 180
  const GS_DEG = 3.5

  const clTable = tableOf('aero/force/Lift_alpha')
  const cdAlphaTable = tableOf('aero/force/Drag_alpha_highaoa')
  if (!clTable || !cdAlphaTable) {
    fail('f-14b.xml', 'could not read the lift or drag alpha tables')
  } else {
    const clFlap = scalarOf('aero/force/Lift_flaps') ?? 0
    const clElev = scalarOf('aero/force/Lift_elevator') ?? 0
    const kInduced = scalarOf('aero/force/Drag_induced') ?? 0
    const cd0 = scalarOf('aero/force/Drag_minimum') ?? 0
    const cdFlap = scalarOf('aero/force/Drag_flaps') ?? 0
    const cdGear = scalarOf('aero/force/Drag_gear') ?? 0
    const cdHook = scalarOf('aero/force/Drag_hook') ?? 0

    // Trimmed on speed: stabilator roughly 8 degrees trailing edge up.
    const elevatorRad = -0.14

    const CL = interp(clTable, alpha) + clFlap + clElev * elevatorRad
    const CD =
      cd0 +
      cdFlap +
      cdGear +
      cdHook +
      kInduced * CL * CL +
      interp(cdAlphaTable, alpha)

    const q = (W * Math.cos((GS_DEG * Math.PI) / 180)) / (CL * S)
    const vFps = Math.sqrt((2 * q) / RHO)
    const kcas = vFps * 0.5924838
    const LD = CL / CD
    const thrustReq = CD * q * S - W * Math.sin((GS_DEG * Math.PI) / 180)

    // Backside test: minimum-drag CL must be below the approach CL.
    const cd0Dirty = cd0 + cdFlap + cdGear + cdHook
    const clMinDrag = Math.sqrt(cd0Dirty / kInduced)

    const report = (label, value, lo, hi, unit = '') => {
      const inRange = value >= lo && value <= hi
      const text = `${label}: ${value.toFixed(2)}${unit} (want ${lo}-${hi}${unit})`
      if (inRange) ok(text)
      else fail('f-14b.xml', text)
    }

    console.log(`        on speed CL ${CL.toFixed(3)}, CD ${CD.toFixed(4)}`)
    report('approach speed at 54,000 lb', kcas, 128, 145, ' kcas')
    report('lift to drag on approach', LD, 4.2, 6.0)
    report('thrust to hold glideslope', thrustReq / 1000, 5.5, 10.5, 'k lb')
    report('minimum-drag CL (must be below approach CL)', clMinDrag, 1.0, CL - 0.02)
  }
}

/* ------------------------------------------------------------------ *
 *  7. Scene-graph ownership                                           *
 * ------------------------------------------------------------------ */

/**
 * A static guard against one specific bug that cost a session to find.
 *
 * The aircraft group holds three separate things: the procedural jet built by
 * F14Model, the cockpit, and — once it finishes downloading — the glTF
 * airframe. `setProceduralVisible(false)` is called the moment the glTF
 * arrives, to get the placeholder jet out of the way. When that method walked
 * the LIVE group with `traverse`, it swept up the model it had just switched
 * to and hid that as well. The result: loading a better aircraft made the
 * aircraft disappear entirely, and the chase view showed an empty sea.
 *
 * The fix is that both methods iterate a list captured in the constructor,
 * before anything else is parented in. Nothing at runtime can detect the
 * regression — the scene graph stays valid, no exception is thrown, the jet is
 * simply not drawn — so it is pinned here instead.
 */
console.log('\nScene-graph ownership')
{
  const file = join(ROOT, 'src/scene/F14Model.js')
  const raw = existsSync(file) ? readFileSync(file, 'utf8') : ''

  // Comments are stripped first. The constructor's comment *names*
  // setProceduralVisible in its explanation, and a naive indexOf would find
  // that mention and then brace-match its way through the constructor instead
  // — reporting "ok" for a method it never actually looked at. Which is how
  // this check silently passed the first time it was negative-tested.
  const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1')

  /**
   * Pull one method body out by brace matching, anchored on a real class-body
   * definition (two-space indent, start of line) rather than any mention.
   */
  const methodBody = (name) => {
    const re = new RegExp(`^\\s{2}${name}\\s*\\(`, 'm')
    const m = re.exec(src)
    if (!m) return null
    let i = src.indexOf('{', m.index + m[0].length - 1)
    if (i < 0) return null
    let depth = 0
    for (let j = i; j < src.length; j++) {
      if (src[j] === '{') depth++
      else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1)
    }
    return null
  }

  if (!raw) {
    fail('src/scene/F14Model.js', 'file is missing')
  } else {
    for (const name of ['setProceduralVisible', 'dispose']) {
      const body = methodBody(name)
      if (!body) {
        fail('src/scene/F14Model.js', `${name}() not found`)
        continue
      }
      if (/this\.group\.traverse/.test(body)) {
        fail(
          'src/scene/F14Model.js',
          `${name}() walks the live group. The cockpit and the glTF airframe are ` +
            `children of it, so this reaches geometry F14Model does not own — ` +
            `hiding the procedural jet would hide the downloaded one too. ` +
            `Iterate the list captured in the constructor instead.`,
        )
      } else {
        ok(`${name}() only touches geometry F14Model owns`)
      }
    }

    if (/_proceduralMeshes\s*=\s*\[\]/.test(src) && /_proceduralGeometries\s*=\s*\[\]/.test(src)) {
      ok('the constructor captures its own meshes and geometries up front')
    } else {
      fail('src/scene/F14Model.js', 'constructor no longer captures _proceduralMeshes / _proceduralGeometries')
    }

    // Hiding the procedural jet is not a one-shot operation, because sync()
    // runs every frame and writes .visible on some of the very objects that
    // were hidden — the afterburner sprites and the approach indexer lamp.
    // Without a guard those come back on their own: two flames and an orange
    // ball floating in the air beside a jet that is drawn from a different
    // model entirely. Every such write must consult _proceduralOn.
    const sync = methodBody('sync')
    if (!sync) {
      fail('src/scene/F14Model.js', 'sync() not found')
    } else {
      const offenders = sync
        .split('\n')
        .filter((l) => /\.visible\s*=/.test(l))
        .filter((l) => !/_proceduralOn/.test(l))
        // Bare Object3D pivots are not drawables: they hold hidden children,
        // so re-showing one puts nothing on screen.
        .filter((l) => !/\bpivot\.visible/.test(l))
        .map((l) => l.trim())

      if (offenders.length) {
        for (const l of offenders) {
          fail(
            'src/scene/F14Model.js',
            `sync() sets visibility without checking _proceduralOn: "${l}". ` +
              `This re-shows procedural geometry after a glTF airframe replaced it.`,
          )
        }
      } else {
        ok('sync() cannot resurrect procedural geometry the glTF replaced')
      }
    }
  }

  // The cockpit view sits INSIDE the downloaded model, which means two things
  // have to hold at once: the procedural cockpit's geometry has to come out of
  // the way, and its lights have to stay behind. Hiding the whole group would
  // do the first and quietly undo the second — three.js skips lights under an
  // invisible parent — and the model's interior would render as a black hole,
  // because the sun is outside the fuselage and cannot reach it.
  const sceneSrc = existsSync(join(ROOT, 'src/scene/SceneRoot.js'))
    ? readFileSync(join(ROOT, 'src/scene/SceneRoot.js'), 'utf8')
    : ''
  const cockpitSrc = existsSync(join(ROOT, 'src/cockpit/Cockpit.js'))
    ? readFileSync(join(ROOT, 'src/cockpit/Cockpit.js'), 'utf8')
    : ''

  if (/setStructureVisible\(false\)/.test(sceneSrc)) {
    ok('the procedural cockpit steps aside for the model interior')
  } else {
    fail('src/scene/SceneRoot.js', 'the procedural cockpit is not hidden when the model supplies one')
  }

  if (/child\.isLight\)\s*continue/.test(cockpitSrc)) {
    ok('and leaves its lights behind, so the model interior is lit')
  } else {
    fail('src/cockpit/Cockpit.js', 'setStructureVisible would take the cockpit lights with it')
  }

  if (/airframe\.visible\s*=\s*!this\.rig\.isCockpit/.test(sceneSrc)) {
    fail(
      'src/scene/SceneRoot.js',
      'the glTF airframe is still being hidden in the cockpit view — that model IS the cockpit now',
    )
  } else {
    ok('the glTF airframe is drawn from inside as well as outside')
  }

  // ROOT-ABSOLUTE ASSET URLS.
  //
  // `/models/f14-tomcat.glb` is only correct when the trainer owns the whole
  // domain. Mount it under a path — which is what you do when bolting it onto
  // an existing site — and the aeroplane is fetched from the wrong origin root,
  // 404s, and the loader's deliberately non-fatal fallback swallows it. You get
  // the procedural airframe, no error, and no clue why.
  {
    const cfgSrc = readFileSync(join(ROOT, 'src/config/constants.js'), 'utf8')
    const bad = [...cfgSrc.matchAll(/gltfUrl:\s*'(\/[^']*)'/g)].map((m) => m[1])
    if (bad.length) {
      fail(
        'src/config/constants.js',
        `asset URLs are root-absolute (${bad.join(', ')}) — they break the moment ` +
          'the app is served from anything but the root of a domain. Use asset().',
      )
    } else {
      ok('asset URLs are relative to wherever the app is mounted')
    }
  }

  // A METHOD THAT IS NEVER CALLED.
  //
  // The gear-variant scanner shipped defined, documented, unit-tested and never
  // invoked — an edit script aborted between adding the method and adding its
  // call site, and every test still passed because the tests exercised the pure
  // logic rather than the wiring. The aeroplane flew the pattern with its wheels
  // down and nothing anywhere said why.
  //
  // So: private methods on the model layer have to be called by somebody. This
  // is cheap and catches a whole family of half-landed edits.
  {
    const wiring = [
      ['src/scene/ModelOverrides.js', '_findStateVariants', ['src/scene/ModelOverrides.js']],
      ['src/scene/ModelOverrides.js', '_forceVariant', ['src/scene/ModelOverrides.js']],
      ['src/scene/ModelOverrides.js', 'applyState', ['src/scene/SceneRoot.js']],
      ['src/scene/CameraRig.js', '_orbitAround', ['src/scene/CameraRig.js']],
      ['src/scene/CameraRig.js', '_aimed', ['src/scene/CameraRig.js']],
      ['src/hud/HUD.js', '_windscreen', ['src/hud/HUD.js']],
    ]
    for (const [where, name, callers] of wiring) {
      const called = callers.some((f) => {
        if (!existsSync(join(ROOT, f))) return false
        const src = readFileSync(join(ROOT, f), 'utf8')
        // A call, not the definition: `.name(` or `this.name(`, never `name(x) {`.
        return new RegExp(`\\.${name}\\s*\\(`).test(src)
      })
      if (called) {
        ok(`${name}() is actually called`)
      } else {
        fail(where, `${name}() is defined but nothing calls it — a half-landed edit`)
      }
    }
  }

  const overrideSrc = existsSync(join(ROOT, 'src/scene/ModelOverrides.js'))
    ? readFileSync(join(ROOT, 'src/scene/ModelOverrides.js'), 'utf8')
    : ''
  if (/hull\.has\(o\)\)\s*\{[\s\S]{0,200}THREE\.FrontSide/.test(overrideSrc)) {
    ok('the HULL is forced single-sided, and only the hull')
  } else if (/THREE\.FrontSide/.test(overrideSrc)) {
    fail(
      'src/scene/ModelOverrides.js',
      'every airframe material is forced to FrontSide, not just the hull — ' +
        'that deletes the back faces of the cockpit interior, so parts of the ' +
        'aeroplane vanish as soon as the pilot looks at them',
    )
  } else {
    fail(
      'src/scene/ModelOverrides.js',
      'the hull is not forced to FrontSide — a doubleSided download will ' +
        'black out any view from inside it',
    )
  }
}

/* ------------------------------------------------------------------ */

console.log('')
if (failures) {
  console.error(`${failures} problem${failures === 1 ? '' : 's'} found.\n`)
  process.exit(1)
}
console.log('All checks passed.\n')
