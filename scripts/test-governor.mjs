#!/usr/bin/env node
/**
 * Dynamic resolution, and the pacing of the sky bake, against a fake clock.
 *
 *   node scripts/test-governor.mjs        (dependency-free)
 *
 * WHY THIS EXISTS
 * Both of these only do anything on a machine that is struggling, which is
 * never the machine they are written on. And the expensive mistake is not
 * failing to help: it is a laptop on battery saver, held at thirty frames a
 * second by its browser, being drawn at a quarter of its pixels for ever by
 * something that thinks it is helping.
 *
 * So each machine here is a function from pixels to frame time, with a display
 * that only shows a frame on its next refresh, and the question is always where
 * the resolution ends up.
 */

import { FrameGovernor, STEPS } from '../src/scene/FrameGovernor.js'
import { BakePacer } from '../src/scene/Atmosphere.js'

let fails = 0
const truthy = (ok, m) => {
  if (!ok) fails++
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${m}`)
}

/**
 * @param {number} hz        what the display refreshes at
 * @param {number} gpuMs     time to draw a frame at full resolution
 * @param {number} fixedMs   the part of a frame that has nothing to do with pixels
 */
function machine({ hz = 60, gpuMs = 5, fixedMs = 2, jitter = 0.04, quality = {} } = {}) {
  let resizes = 0
  const root = { quality, atmosphere: { done: true }, renderScale: 1, resize: () => resizes++ }
  const gov = new FrameGovernor(root)
  let now = 1000
  let seed = 7
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const m = {
    root,
    gov,
    hz,
    gpuMs,
    fixedMs,
    log: [],
    get resizes() {
      return resizes
    },
    get scale() {
      return root.renderScale
    },
    ms: 0,
    run(seconds) {
      const end = now + seconds * 1000
      while (now < end) {
        const cost = Math.max(m.fixedMs, m.gpuMs * root.renderScale ** 2 + 0.6) * (1 + jitter * (rand() - 0.5))
        const refresh = 1000 / m.hz
        m.ms = Math.max(1, Math.ceil(cost / refresh - 0.02)) * refresh
        now += m.ms + (rand() - 0.5) * 0.3
        gov.tick(now)
        m.log.push(root.renderScale)
      }
      return m
    },
    hitch(ms) {
      now += ms
      gov.tick(now)
    },
  }
  return m
}

console.log('\n--- machines with nothing wrong with them ---')
for (const hz of [60, 75, 90, 120, 144, 240]) {
  const m = machine({ hz, gpuMs: 3 }).run(60)
  truthy(m.scale === 1 && m.resizes === 0, `${hz} Hz, fast: full resolution, never touched`)
}
{
  const m = machine({ hz: 144, gpuMs: 15 }).run(60)
  truthy(m.scale === 1, `144 Hz display, 15 ms a frame: ${m.ms.toFixed(0)} ms is smooth enough to keep the pixels`)
}
{
  const m = machine({ gpuMs: 5 }).run(10)
  for (let i = 0; i < 6; i++) {
    m.hitch(120)
    m.run(2)
  }
  m.hitch(8000) // the tab was hidden
  m.run(5)
  truthy(m.resizes === 0, 'one-off hitches and a hidden tab are not a slow machine')
}

console.log('\n--- held back by something other than pixels ---')
{
  const m = machine({ hz: 30, gpuMs: 6 }).run(8)
  truthy(m.scale === 1, `30 Hz battery saver: back at full resolution within 8 s (scale ${m.scale})`)
  const low = m.log.filter((s) => s < 1).length / m.log.length
  truthy(low < 0.5, `having spent ${(low * 100).toFixed(0)}% of them finding out`)
  const before = m.resizes
  m.run(300)
  truthy(m.scale === 1 && m.resizes === before, 'and it does not ask again for the next five minutes')
  m.hz = 60
  m.run(20)
  truthy(m.scale === 1, 'plugged in again: still full resolution')
  m.gpuMs = 40
  m.run(30)
  truthy(m.scale < 1 && m.ms < 17.5, `and still able to act if the pixels do become the problem (scale ${m.scale})`)
}
{
  const m = machine({ gpuMs: 4, fixedMs: 45 }).run(40)
  truthy(m.scale === 1, 'a processor that is late whatever is drawn: full resolution')
}

console.log('\n--- too slow, and pixels are why ---')
for (const [hz, gpuMs] of [[60, 21], [60, 28], [60, 45], [120, 45], [144, 32], [60, 60]]) {
  const m = machine({ hz, gpuMs }).run(25)
  truthy(m.ms <= 21 && m.scale < 1, `${hz} Hz, ${gpuMs} ms: ${m.ms.toFixed(1)} ms a frame at scale ${m.scale}`)
}
{
  const m = machine({ gpuMs: 110 }).run(25)
  truthy(m.scale === STEPS.at(-1), 'hopeless, but half as hopeless at the bottom: stays there')
}
{
  // 60 Hz with room at 0.6 and none at 0.72: the place a naive governor swings
  // between the two for ever.
  const m = machine({ gpuMs: 33 }).run(600)
  const swings = m.resizes
  truthy(swings <= 14, `on the edge between two rungs: ${swings} changes in ten minutes`)
  const at = m.log.filter((s) => s === m.scale).length / m.log.length
  truthy(at > 0.8, `and ${(at * 100).toFixed(0)}% of them at one resolution`)
}
{
  const m = machine({ gpuMs: 45 }).run(20)
  const slow = m.scale
  m.gpuMs = 6
  m.run(60)
  truthy(slow < 1 && m.scale === 1, 'when the load goes away the pixels come back')
}
{
  const m = machine({ gpuMs: 45, hz: 50 }).run(20)
  const slow = m.scale
  m.gpuMs = 6
  m.run(60)
  truthy(slow < 1 && m.scale === 1, 'on a 50 Hz display too')
}
{
  const m = machine({ gpuMs: 400 }).run(30)
  truthy(m.scale < 1, 'three frames a second is slow, not a hidden tab')
}

console.log('\n--- when to leave it alone ---')
{
  const m = machine({ gpuMs: 60, quality: { fixedResolution: true } }).run(20)
  truthy(m.resizes === 0, 'a fixed resolution stays fixed')
  const n = machine({ gpuMs: 60 })
  n.root.atmosphere.done = false
  n.run(20)
  truthy(n.resizes === 0, 'nothing is judged while the sky is still being painted')
}

console.log('\n--- painting the sky without stalling ---')
/** A GPU that gets through `rate` patches a millisecond, sharing it with the scene. */
function bake({ rate, hz = 60, sceneMs = 5, total = 1024, start = 4 }) {
  const pacer = new BakePacer({ start })
  const frame = 1000 / hz
  let queue = 0
  let done = 0
  let worst = 0
  let t = 0
  let late = 0
  while (done < total && t < 120000) {
    const n = Math.min(total - done, pacer.next(queue <= 0, frame))
    done += n
    if (n) queue += n / rate
    worst = Math.max(worst, queue)
    queue = Math.max(0, queue - Math.max(frame - sceneMs, 0.5))
    if (queue > 0) late++
    t += frame
  }
  return { seconds: t / 1000, worst, size: pacer.size, late: late / (t / frame) }
}
{
  const fast = bake({ rate: 20 })
  truthy(fast.seconds < 1.5, `a fast card finishes in ${fast.seconds.toFixed(1)} s`)
  const mid = bake({ rate: 1 })
  truthy(mid.seconds < 6 && mid.worst < 30, `a laptop in ${mid.seconds.toFixed(1)} s, never more than ${mid.worst.toFixed(0)} ms behind`)
  const slow = bake({ rate: 0.1, total: 256, start: 2 })
  truthy(slow.worst <= 45, `a weak phone in ${slow.seconds.toFixed(0)} s, never more than ${slow.worst.toFixed(0)} ms behind`)
  truthy(slow.seconds < 60, 'and it does get there')
}
{
  const p = new BakePacer({ start: 4 })
  let drawn = 0
  for (let i = 0; i < 900; i++) drawn += p.next(false, 16)
  truthy(drawn > 0, 'a fence that never reports back does not leave the coarse sky up for good')
}

console.log(fails ? `\n${fails} FAILURES\n` : '\nall governor checks passed\n')
process.exit(fails ? 1 : 0)
