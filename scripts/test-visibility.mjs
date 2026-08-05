#!/usr/bin/env node
/**
 * Model hand-over test.
 *
 *   node scripts/test-visibility.mjs        (after npm install)
 *
 * WHY THIS EXISTS
 * The simulator draws the jet twice over its lifetime. It starts with a
 * procedural F-14 built out of primitives, because that is available the
 * instant the page loads; then a 7 MB glTF finishes downloading and takes
 * over. The hand-over is one line — `setProceduralVisible(false)` — and it
 * used to make the aircraft disappear completely.
 *
 * The reason is ownership. The glTF is parented INTO the aircraft group so it
 * inherits position and attitude for free, which is the right design. But it
 * means that by the time the hand-over runs, the group contains geometry
 * F14Model did not build. Walking the live group to hide "the procedural
 * meshes" therefore hid the replacement too, and the chase view showed an
 * empty sea with a carrier on it.
 *
 * Nothing detects that at runtime. The scene graph stays valid, no exception
 * is thrown, the physics keeps running and the HUD keeps updating — the jet is
 * simply not drawn. So the hand-over is exercised here directly.
 *
 * The second half is subtler and was found while fixing the first. Hiding is
 * not a one-shot operation: sync() runs sixty times a second and writes
 * .visible on two of the objects that were just hidden — the afterburner
 * sprites and the approach indexer lamp. Without a guard those switch
 * themselves back on, and you get two flames and an orange ball floating in
 * formation beside a jet drawn from a different model.
 */

/*
 * Headless canvas.
 *
 * The model paints a couple of its textures — the afterburner flame, the
 * placards — with the 2D canvas API, which node does not have. Rather than
 * pull in a native canvas binding for a test that never looks at a pixel, the
 * drawing calls are swallowed. Everything this file asserts is scene-graph
 * structure, so the texture content is genuinely irrelevant; what matters is
 * that construction completes.
 */
const swallow = new Proxy(
  {},
  {
    get: (_t, k) => {
      if (k === 'canvas') return { width: 2, height: 2 }
      if (k === 'createLinearGradient' || k === 'createRadialGradient') {
        return () => ({ addColorStop() {} })
      }
      if (k === 'measureText') return () => ({ width: 10 })
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) })
      return () => {}
    },
    set: () => true,
  },
)
globalThis.document ??= {
  createElement: () => ({
    width: 2,
    height: 2,
    style: {},
    getContext: () => swallow,
    toDataURL: () => 'data:,',
  }),
}
globalThis.performance ??= { now: () => 0 }

const THREE = await import('three')
const { F14Model } = await import('../src/scene/F14Model.js')
const { classifyParts } = await import('../src/scene/hullDetect.js')
const { collectVariants, parseVariantName, switchableParts } = await import(
  '../src/scene/stateVariants.js'
)

let fails = 0
const ok = (m) => console.log(`  ok   ${m}`)
const bad = (m) => {
  fails++
  console.log(`  FAIL ${m}`)
}
const truthy = (v, m) => (v ? ok(m) : bad(m))

/** Count drawables under a subtree that are visible all the way to the root. */
function visibleDrawables(root) {
  let n = 0
  root.traverse((o) => {
    if (!(o.isMesh || o.isSprite)) return
    let node = o
    let shown = true
    while (node) {
      if (!node.visible) {
        shown = false
        break
      }
      node = node === root ? null : node.parent
    }
    if (shown) n++
  })
  return n
}

/** Stand-in for the downloaded airframe, parented the way ModelOverrides does. */
function fakeGltf() {
  const g = new THREE.Group()
  g.name = 'fake-gltf-airframe'
  for (let i = 0; i < 3; i++) {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()))
  }
  return g
}

/** A plausible on-speed, dirty, burner-lit state for sync(). */
const STATE = {
  sweepDeg: 20,
  sweepNorm: 0,
  flapNorm: 1,
  aileronDeg: 0,
  dlcNorm: 0,
  elevatorDeg: -4,
  rudderDeg: 0,
  gearNorm: 1,
  hookNorm: 1,
  augmenting: true,
  aoaUnits: 15,
}

/* ------------------------------------------------------------------ */

console.log('\n--- the glTF airframe survives the hand-over ---')
{
  const jet = new F14Model()
  const before = visibleDrawables(jet.group)
  truthy(before > 0, `the procedural jet starts with ${before} drawables visible`)

  // Exactly what SceneRoot does: parent the model in, then hide the placeholder.
  const gltf = fakeGltf()
  jet.group.add(gltf)
  jet.setProceduralVisible(false)

  truthy(
    visibleDrawables(gltf) === 3,
    'all 3 glTF meshes are still visible after setProceduralVisible(false)',
  )
  truthy(
    visibleDrawables(jet.group) === 3,
    'and they are the ONLY thing left visible — the procedural jet is gone',
  )
}

console.log('\n--- sync() does not resurrect what the hand-over hid ---')
{
  const jet = new F14Model()
  const gltf = fakeGltf()
  jet.group.add(gltf)
  jet.setProceduralVisible(false)

  // Gear down and burners lit: the exact configuration that used to bring the
  // indexer lamp and the flame sprites back from the dead.
  for (let i = 0; i < 5; i++) jet.sync(STATE, 1 / 60)

  truthy(!jet.approachLight.visible, 'the approach indexer lamp stays hidden with the gear down')
  truthy(
    jet.burners.every((b) => !b.visible),
    'the afterburner sprites stay hidden in burner',
  )
  truthy(
    visibleDrawables(jet.group) === 3,
    'after 5 frames of sync() only the glTF is drawn',
  )
}

console.log('\n--- the reference points are never hidden ---')
{
  // The eye and the hook are not artwork, they are the contract between the
  // model and the simulator: the ball is flown from one and the wire is caught
  // by the other. Swapping the artwork must not move or disable them.
  const jet = new F14Model()
  jet.setProceduralVisible(false)

  const eye = jet.getEyeWorld(new THREE.Vector3())
  const hook = jet.getHookTipWorld(new THREE.Vector3())

  truthy(jet.eye.visible && jet.hookTip.visible, 'eye and hook nodes are still live')
  truthy(
    Number.isFinite(eye.x) && Number.isFinite(eye.y) && Number.isFinite(eye.z),
    `the design eye still resolves (${eye.x.toFixed(2)}, ${eye.y.toFixed(2)}, ${eye.z.toFixed(2)})`,
  )
  truthy(
    Number.isFinite(hook.x) && Number.isFinite(hook.y) && Number.isFinite(hook.z),
    `the hook point still resolves (${hook.x.toFixed(2)}, ${hook.y.toFixed(2)}, ${hook.z.toFixed(2)})`,
  )
}

console.log('\n--- the hand-over is reversible ---')
{
  const jet = new F14Model()
  const total = visibleDrawables(jet.group)
  jet.setProceduralVisible(false)
  truthy(visibleDrawables(jet.group) === 0, 'everything hides')
  jet.setProceduralVisible(true)
  truthy(
    visibleDrawables(jet.group) === total,
    `everything comes back (${total} drawables) if the glTF fails to load`,
  )

  // And sync() regains control of the lamp once the procedural jet is back.
  jet.sync({ ...STATE, gearNorm: 0 }, 1 / 60)
  truthy(!jet.approachLight.visible, 'gear up still hides the indexer lamp')
  jet.sync(STATE, 1 / 60)
  truthy(jet.approachLight.visible, 'gear down shows it again')
}

/* ================================================================== *
 *  WHICH PARTS OF A DOWNLOADED MODEL ARE SEE-THROUGH                   *
 * ================================================================== */

console.log('\n--- only the hull is made single-sided ---')
{
  // The real f14-tomcat.glb, measured straight out of the file: seven meshes,
  // all three of its materials authored doubleSided. Sizes are its own units,
  // ten to the metre.
  const PARTS = [
    { name: 'airframe', size: { x: 191.5, y: 195.4, z: 45.4 } },
    { name: 'canopy glass', size: { x: 42.9, y: 8.8, z: 8.3 } },
    { name: 'cockpit interior', size: { x: 43.8, y: 11.6, z: 13.5 } },
    { name: 'gear doors, up', size: { x: 91.8, y: 53.0, z: 9.1 } },
    { name: 'gear, down', size: { x: 94.5, y: 60.4, z: 29.6 } },
    { name: 'nose lens', size: { x: 0, y: 1.8, z: 1.7 } },
    { name: 'probe', size: { x: 15.3, y: 6.0, z: 4.7 } },
  ]
  const out = classifyParts(PARTS)
  const byName = Object.fromEntries(out.map((p) => [p.name, p]))

  for (const p of out) {
    console.log(
      `  ${p.name.padEnd(18)} ${(p.share * 100).toFixed(0).padStart(3)}% of the ` +
        `largest part  ->  ${p.isHull ? 'HULL, single-sided' : 'left as authored'}`,
    )
  }

  // The hull has to be see-through or the pilot is inside an opaque shell.
  truthy(byName.airframe.isHull, 'the airframe is hull')

  // And this is the bug: the cockpit is its own mesh, deliberately authored
  // double-sided because it is a single layer of surfaces. Single-siding it
  // deletes every triangle facing away from the pilot, which is invisible until
  // you turn your head and watch pieces of your own aeroplane wink out.
  truthy(!byName['cockpit interior'].isHull, 'the cockpit interior is NOT')
  truthy(!byName['canopy glass'].isHull, 'nor is the canopy glass')
  truthy(!byName.probe.isHull, 'nor the refuelling probe')
  truthy(!byName['nose lens'].isHull, 'nor a two-triangle lens')

  // Exactly one thing to see through, and it is the obvious one.
  truthy(out.filter((p) => p.isHull).length === 1, 'exactly one part is hull')
}

console.log('\n--- the rule survives models built differently ---')
{
  // Measured against the LARGEST PART, not the model's overall bounding box.
  // A model whose wings are separate meshes has an overall box far bigger than
  // any single part, so every part looks small next to it and NOTHING gets
  // classified as hull — which puts the pilot right back inside an opaque
  // shell, with no error anywhere.
  const split = [
    { name: 'fuselage', size: { x: 190, y: 20, z: 40 } },
    { name: 'left wing', size: { x: 60, y: 95, z: 8 } },
    { name: 'right wing', size: { x: 60, y: 95, z: 8 } },
    { name: 'cockpit', size: { x: 44, y: 12, z: 14 } },
  ]
  const out = classifyParts(split)
  const byName = Object.fromEntries(out.map((p) => [p.name, p]))
  truthy(byName.fuselage.isHull, 'a fuselage with separate wings is still hull')
  truthy(!byName.cockpit.isHull, 'and its cockpit is still left alone')

  // A single-mesh model: everything is the hull, which is correct — there is
  // nothing else for it to be.
  const one = classifyParts([{ name: 'whole aeroplane', size: { x: 190, y: 195, z: 45 } }])
  truthy(one[0].isHull, 'a one-mesh model is all hull')

  // And nothing throws on an empty model.
  truthy(classifyParts([]).length === 0, 'an empty model classifies to nothing')
}

console.log('\n--- the model already knew about the gear ---')
{
  // The real node list, straight out of f14-tomcat.glb. The gear is modelled
  // TWICE — ten thousand triangles of legs, wheels and open doors, and a
  // hundred and eighty-seven of closed bay doors — and both were being drawn,
  // so the Tomcat ran up the starboard side at 350 knots with its wheels out.
  const NODES = [
    { name: 'Sketchfab_model' },
    { name: 'root' },
    { name: 'GLTF_SceneRootNode' },
    { name: 'f14a-airframe_0' },
    { name: 'f14a-canopyFr_1' },
    { name: 'f14a-cockpit_2' },
    { name: 'f14a-gearOff_3' },
    { name: 'f14a-gearOn_4' },
    { name: 'f14a-instrGlass_5' },
    { name: 'f14a-refuelOff_6' },
    { name: 'Object_10' },
  ]
  const v = collectVariants(NODES)

  truthy(!!v.gear?.on && !!v.gear?.off, 'the gear is found in both states')
  truthy(v.gear.on.name === 'f14a-gearOn_4', 'gear down is the ten-thousand-triangle one')
  truthy(v.gear.off.name === 'f14a-gearOff_3', 'and gear up is the closed doors')
  truthy(switchableParts(v).join() === 'gear', `only the gear is switchable (${switchableParts(v).join() || 'none'})`)

  // The probe ships in one state only. That has to be harmless rather than an
  // error — half a pair is exactly what a heuristic reading arbitrary node
  // names will keep running into.
  truthy(!!v.refuel?.off && !v.refuel?.on, 'the refuelling probe has only its retracted half')
  truthy(!switchableParts(v).includes('refuel'), 'so it is never switched')

  // And the names that merely LOOK like states are left alone.
  truthy(parseVariantName('f14a-airframe_0') === null, 'the airframe is not a state')
  truthy(parseVariantName('f14a-cockpit_2') === null, 'nor the cockpit')
  truthy(parseVariantName('f14a-instrGlass_5') === null, 'nor the instrument glass')
  truthy(parseVariantName('f14a-canopyFr_1') === null, 'nor the canopy frame')
  truthy(parseVariantName('Object_10') === null, 'nor an unnamed mesh')
}

console.log('\n--- and one is showing at a time ---')
{
  // The switch itself, driven the way SceneRoot drives it.
  const on = { name: 'f14a-gearOn_4', visible: true }
  const off = { name: 'f14a-gearOff_3', visible: true }
  const variants = collectVariants([on, off])
  const apply = (gearNorm) => {
    const down = gearNorm > 0.5
    variants.gear.on.visible = down
    variants.gear.off.visible = !down
  }

  apply(0)
  truthy(!on.visible && off.visible, 'clean at the initial: doors closed, no wheels')
  apply(1)
  truthy(on.visible && !off.visible, 'and dirty on the downwind: wheels, no doors')

  // Never both, at any point in the transit — two sets of gear geometry in the
  // same place is z-fighting you would see from the LSO platform.
  let bothAt = null
  for (let i = 0; i <= 100; i++) {
    apply(i / 100)
    if (on.visible === off.visible) bothAt = i / 100
  }
  truthy(bothAt === null, `exactly one state is drawn at every gear position${bothAt === null ? '' : ` (both at ${bothAt})`}`)
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall model hand-over checks passed\n')
process.exit(fails ? 1 : 0)
