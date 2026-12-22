import { AIRCRAFT } from '../config/constants.js'
import { fmt, pad } from '../util/units.js'

/**
 * The instructor's voice, on screen.
 *
 * This is the part of the trainer the user actually interacts with, so it is
 * worth saying what it is trying to do. Three questions, answered at all
 * times, without anyone having to look for them:
 *
 *   WHAT DO I PRESS?   one key, on the brightest thing on the screen
 *   WHY?               one sentence under it, in words rather than jargon
 *   WHAT IS NEXT?      the following step, dimmer, so nothing is a surprise
 *
 * Everything else — the checklist down the left, the phase strip across the
 * top, the numbers on the right — is context you can glance at. The card is
 * the only thing you have to read.
 *
 * The card also tells you when it is *not* your turn: informational steps get
 * a different treatment so that "nothing to press" reads as a state rather
 * than as the program having lost track of you.
 */
export class Guidance {
  constructor() {
    this.el = {
      phases: document.getElementById('phases'),
      holdbar: document.getElementById('holdbar'),

      clLeg: document.getElementById('cl-leg'),
      clBrief: document.getElementById('cl-brief'),
      clItems: document.getElementById('cl-items'),

      strip: document.getElementById('strip-items'),

      now: document.getElementById('now'),
      cap: document.getElementById('now-cap'),
      label: document.getElementById('now-label'),
      title: document.getElementById('now-title'),
      keyhint: document.getElementById('now-keyhint'),
      nodcs: document.getElementById('now-nodcs'),
      cue: document.getElementById('now-cue'),
      radio: document.getElementById('now-radio'),
      why: document.getElementById('now-why'),
      next: document.getElementById('now-next'),

      debrief: document.getElementById('debrief'),
      dbGrade: document.getElementById('db-grade'),
      dbPct: document.getElementById('db-pct'),
      dbItems: document.getElementById('db-items'),
      dbList: document.getElementById('db-list'),

      toast: document.getElementById('toast'),
      pauseBar: document.getElementById('pausebar'),
      notice: document.getElementById('notice'),
      say: document.getElementById('say'),
      credits: document.getElementById('credits'),

      keyHelp: document.getElementById('keyhelp'),

      boot: document.getElementById('boot'),
      bootBar: document.getElementById('bootbar'),
      bootStatus: document.getElementById('bootstatus'),
      bootErr: document.getElementById('booterr'),
    }

    /**
     * Where the panel's own buttons send their command. Set by main.js to the
     * same handler the keyboard uses, so a click and a keypress cannot differ.
     * @type {(bindId: string) => void}
     */
    this.onCommand = () => {}

    document.getElementById('keyhelptoggle')?.addEventListener('click', () => this.toggleHelp())
    for (const b of document.querySelectorAll('[data-bind]')) {
      b.addEventListener('click', () => {
        b.blur()
        this.onCommand(b.dataset.bind)
      })
      // A browser only makes clicks out of the first finger down. With a thumb
      // on a throttle, everything else is a second finger.
      b.addEventListener('pointerup', (e) => {
        if (!e.isPrimary) b.click()
      })
    }

    // Out of the way until asked for, on a window too small to have the list,
    // the checklist and the card all at once. The heading stays, saying how. In
    // the cockpit the three share one column, and the stylesheet opens the list
    // over the other two at the same height: left open beside them on a 1080 px
    // screen, its end, the trainer's own keys, was cut off and nothing said so.
    if (window.innerWidth < 1200 || window.innerHeight < 1320) this.toggleHelp()

    this._phaseSig = ''
    this._checklistSig = ''
    this._cardSig = ''
    this._toastUntil = 0
  }

  /* =================================================================== *
   *  BOOT                                                               *
   * =================================================================== */

  progress(pct, message) {
    if (this.el.bootBar) this.el.bootBar.style.width = `${Math.round(pct * 100)}%`
    if (this.el.bootStatus) this.el.bootStatus.textContent = message
  }

  bootComplete() {
    this.el.boot?.classList.add('hidden')
    setTimeout(() => this.el.boot?.remove(), 600)
  }

  bootError(err) {
    if (!this.el.bootErr) return
    this.el.bootErr.hidden = false
    // The stack is already in the console. What belongs on the page is what
    // went wrong and what to do about it.
    const detail = String(err?.message ?? err ?? 'unknown error')
    this.el.bootErr.textContent = /webgl/i.test(detail)
      ? 'This trainer draws in 3D and your browser would not give it a graphics context (WebGL).\n\n' +
        'Check that hardware acceleration is switched on in the browser settings, or try another browser or device.'
      : `Something went wrong while starting. Reload the page to try again.\n\n${detail}`
    if (this.el.bootStatus) this.el.bootStatus.textContent = 'FAILED TO START'
    if (this.el.bootBar) this.el.bootBar.style.background = '#ff4d4d'
  }

  toggleHelp() {
    const el = this.el.keyHelp
    if (!el) return
    // Not on screen at all, as on a tablet with a keyboard case: then asking
    // for it means show it, whatever state it was last left in.
    const hidden = getComputedStyle(el).display === 'none'
    const collapsed = el.classList.toggle('collapsed', hidden ? false : undefined)
    el.classList.toggle('asked', !collapsed)
    document.getElementById('keyhelptoggle')?.setAttribute('aria-expanded', String(!collapsed))
  }

  /**
   * Paused is a state, not an event, so it stays on screen until it is over. As
   * a toast it was gone in a second and a half, and what was left looked
   * exactly like a trainer that had crashed.
   */
  setPaused(on) {
    if (this.el.pauseBar) this.el.pauseBar.hidden = !on
  }

  /** In the cockpit the stylesheet keeps everything off the glass and the gauges. */
  setView(cockpit) {
    document.body.classList.toggle('cockpit', cockpit)
  }

  /** Eyes on the dials, when even the strip along the top is in the way. */
  setGlance(on) {
    document.body.classList.toggle('glancing', on)
  }

  /**
   * Creative Commons attribution for the aircraft model. Licence condition.
   *
   * On screen the whole time: in full in the corner until there has been time to
   * read it, and after that as small print. The controls drawer and the debrief,
   * which can cover it, carry their own.
   */
  setCredit(text) {
    for (const el of document.querySelectorAll('#credits, .credit')) el.textContent = text ?? ''
    this.el.credits?.classList.toggle('show', !!text)
    this.el.credits?.classList.remove('small')
    clearTimeout(this._creditTimer)
    // A small window has nowhere to put the full one that is not in the way.
    const readFor = window.innerWidth < 1200 || window.innerHeight < 700 ? 0 : 12000
    this._creditTimer = setTimeout(() => this.el.credits?.classList.add('small'), readFor)
  }

  /** Something wrong that is still wrong. Stays until it is cleared. */
  notice(text) {
    if (!this.el.notice) return
    this.el.notice.textContent = text
    this.el.notice.hidden = !text
  }

  toast(message, seconds = 1.6, warn = false) {
    if (!this.el.toast) return
    this.el.toast.textContent = message
    this.el.toast.classList.toggle('warn', warn)
    this.el.toast.classList.add('show')
    this._toastUntil = performance.now() / 1000 + seconds
  }

  /* =================================================================== *
   *  FRAME                                                              *
   * =================================================================== */

  /**
   * @param {object} g  snapshot from ProcedureTrainer
   * @param {object} state  the aircraft state, for the numbers strip
   */
  update(g, state) {
    this._phases(g)
    // The card first: in the cockpit the checklist has what the card leaves, and
    // it can only scroll to the right line once it knows how tall it is.
    this._card(g)
    this._checklist(g)
    this._strip(state, g)

    this.el.holdbar?.classList.toggle('show', !!g.overdue)

    if (this.el.toast?.classList.contains('show') && performance.now() / 1000 > this._toastUntil) {
      this.el.toast.classList.remove('show')
    }
  }

  _phases(g) {
    const sig = `${g.phaseIndex}|${g.phases.length}`
    if (sig === this._phaseSig) return
    this._phaseSig = sig

    this.el.phases.innerHTML = ''
    g.phases.forEach((p, i) => {
      const div = document.createElement('div')
      div.className = `ph ${i === g.phaseIndex ? 'now' : i < g.phaseIndex ? 'done' : ''}`
      div.textContent = p.short
      this.el.phases.appendChild(div)
    })
  }

  _checklist(g) {
    // legLabel, not just legId. The approach turn is one leg but two names —
    // it flips from THE 180 to THE 90 partway round — and leaving the label
    // out of the signature froze this panel on THE 180 for the whole turn
    // while the HUD, which redraws every frame, said THE 90. The two halves of
    // the screen disagreeing about which phase you are in, during the most
    // disorienting part of the pattern.
    const sig =
      g.legLabel +
      `>${g.current?.id ?? ''}|` +
      g.checklist.map((c) => `${c.id}${c.done ? 1 : 0}${c.late ? 'L' : ''}`).join()
    if (sig === this._checklistSig) return
    this._checklistSig = sig

    // The stylesheet keeps the card short where the ball is behind it.
    document.body.dataset.leg = g.legId
    this.el.clLeg.textContent = g.legLabel
    this.el.clBrief.textContent = g.legBrief ?? ''

    this.el.clItems.innerHTML = ''
    for (const item of g.checklist) {
      const li = document.createElement('li')
      // The arrow points at whatever the card is asking for. Working it out
      // again here put it on a different line from the card.
      const isNow = item.id === g.current?.id

      li.className = [
        item.done ? 'done' : '',
        item.late ? 'late' : '',
        isNow ? 'now' : '',
        item.optional ? 'optional' : '',
      ]
        .filter(Boolean)
        .join(' ')

      const tick = document.createElement('span')
      tick.className = 'tick'
      tick.textContent = item.done ? (item.late ? '~' : '✓') : isNow ? '▸' : '·'

      const name = document.createElement('span')
      name.textContent = item.title

      li.append(tick, name)

      if (item.key) {
        const k = document.createElement('span')
        k.className = item.noDcsDefault ? 'k nodcs' : 'k'
        k.textContent = item.key
        li.appendChild(k)
      }
      this.el.clItems.appendChild(li)
      if (isNow) this._nowItem = li
    }
    // On the shortest phones the list still outgrows its panel. Whatever is
    // clipped, it must not be the thing you are being asked for.
    this._nowItem?.scrollIntoView?.({ block: 'nearest' })
    this._nowItem = null
  }

  _card(g) {
    const step = g.current
    const sig =
      `${step?.id ?? 'none'}|${g.overdue ? 1 : 0}|${g.complete ? 1 : 0}|${g.done}|${g.next?.id ?? '-'}|${g.legLabel}` +
      `|${step?.radio ?? ''}|${step?.title ?? ''}`
    if (sig === this._cardSig) return
    this._cardSig = sig

    const now = this.el.now
    now.classList.toggle('holding', !!g.overdue)

    if (!step) {
      // Nothing outstanding in this leg. Say so plainly rather than going
      // blank, and point at whatever is coming.
      now.classList.add('info')
      now.classList.remove('optional')
      this.el.cap.textContent = g.complete ? 'DONE' : 'STAND BY'
      this.el.label.textContent = g.legLabel
      this.el.title.textContent = g.complete ? 'PASS COMPLETE' : 'NOTHING TO DO YET'
      this.el.keyhint.textContent = ''
      this.el.nodcs.hidden = true
      this.el.cue.textContent = g.legBrief ?? ''
      this.el.radio.hidden = true
      this.el.why.textContent = ''
    } else {
      now.classList.toggle('info', !!step.informational)
      now.classList.toggle('optional', !!step.optional)
      this.el.cap.textContent = step.key ?? 'WATCH'
      this.el.label.textContent = g.overdue
        ? 'WAITING FOR YOU'
        : step.informational
          ? g.legLabel
          : step.optional
            ? 'IF DESIRED'
            : 'DO THIS NOW'
      this.el.title.textContent = step.title
      this.el.keyhint.textContent = step.keyHint ?? ''
      this.el.nodcs.hidden = !step.noDcsDefault
      this.el.cue.textContent = step.cue ?? ''
      if (step.radio) {
        this.el.radio.hidden = false
        this.el.radio.textContent = `“${step.radio}”`
      } else {
        this.el.radio.hidden = true
      }
      this.el.why.textContent = step.why ?? ''
    }

    // One short line for a screen reader, not the whole card and never the
    // numbers, which change several times a second.
    if (this.el.say) {
      this.el.say.textContent = [
        this.el.label.textContent,
        this.el.title.textContent,
        step?.key ?? '',
      ].join('. ')
    }

    // ---- the NEXT strip -------------------------------------------------
    this.el.next.innerHTML = ''
    if (g.next) {
      const lead = document.createElement('span')
      lead.textContent = 'NEXT'
      const key = document.createElement('span')
      key.className = 'k'
      key.textContent = g.next.key ?? '—'
      const title = document.createElement('b')
      title.textContent = g.next.title
      const where = document.createElement('span')
      where.textContent =
        g.next.leg === g.legId ? '' : `· ${legWord(g.next.leg)}`
      this.el.next.append(lead, key, title, where)
    } else {
      const lead = document.createElement('span')
      lead.textContent = `${g.done} of ${g.total} complete`
      this.el.next.append(lead)
    }
  }

  _strip(state, g) {
    if (!state) return
    const rows = [
      ['SPEED', `${fmt(state.kcas, 0)} kt`, false],
      ['ALT', `${fmt(state.altFt, 0)} ft`, false],
      // On speed only means something dirty and flying. Clean at 350 knots, or
      // parked, fifteen units is not where you are supposed to be.
      ['AoA', `${fmt(state.aoaUnits, 1)} u`, state.gearNorm > 0.5 && !state.weightOnWheels &&
        Math.abs(state.aoaUnits - AIRCRAFT.ONSPEED_AOA_UNITS) > AIRCRAFT.AOA_DONUT_BAND],
      ['HDG', pad(state.headingDeg), false],
      ['V/S', `${fmt(state.vsFpm, 0)} fpm`, false],
      ['GEAR', posWord(state.gearNorm), state.gearNorm > 0.02 && state.gearNorm < 0.98],
      ['FLAPS', posWord(state.flapNorm), state.flapNorm > 0.02 && state.flapNorm < 0.98],
      ['HOOK', posWord(state.hookNorm), state.hookNorm > 0.02 && state.hookNorm < 0.98],
      ['BOARDS', state.speedbrakeNorm > 0.5 ? 'OUT' : 'IN', state.speedbrakeNorm > 0.5],
      ['THROTTLE', `${fmt(state.throttleNorm * 100, 0)}%`, false],
      ['BRAKES', state.wheelBrakes ? 'ON' : 'OFF', !!state.wheelBrakes],
      ['SWEEP', `${fmt(state.sweepDeg, 0)}\u00b0`, state.sweepDeg > 22],
      ['DLC', g?.systems?.dlcArmed ? 'ARMED' : 'OFF', !!g?.systems?.dlcArmed],
      ['AUTO THR', g?.systems?.apcEngaged ? 'ENGAGED' : 'OFF', false],
      ['SAS', g?.systems?.sasOn ? 'ON' : 'OFF', !g?.systems?.sasOn],
      // The first of the three numbers the cross check asks you to compare.
      ['WEIGHT', `${fmt(state.weightLbs / 1000, 1)}k lb`, false],
    ]
    const sig = rows.map((r) => r[1]).join('|') + (g?.holding ? 'H' : '')
    if (sig === this._stripSig) return
    this._stripSig = sig

    this.el.strip.innerHTML = ''
    for (const [k, v, warn] of rows) {
      const dt = document.createElement('dt')
      dt.textContent = k
      const dd = document.createElement('dd')
      dd.textContent = v
      if (warn) dd.className = 'warn'
      // The rows the shortest screens can do without.
      if (MINOR_ROWS.has(k)) for (const el of [dt, dd]) el.classList.add('minor')
      this.el.strip.append(dt, dd)
    }
  }

  /* =================================================================== *
   *  DEBRIEF                                                            *
   * =================================================================== */

  showDebrief(d) {
    if (!this.el.debrief) return
    this.el.debrief.classList.add('show')
    this.el.toast?.classList.remove('show')
    document.body.classList.add('debriefing')
    this.el.dbGrade.textContent = d.grade
    this.el.dbPct.textContent = `${d.scorePct}%  ·  ${d.onTime} of ${d.total} on time`

    const rows = [
      ['WIRE', d.wire ? `${d.wire}` : '—'],
      ['GROOVE', `${d.grooveTimeS.toFixed(1)} s`],
      ['TOUCHDOWN', d.touchdownFt ? offCentre(d.touchdownFt.y) : '—'],
      ['PASS TIME', `${Math.round(d.elapsedS)} s`],
      ['WAITED FOR YOU', `${Math.round(d.heldS)} s`],
      ['WRONG KEYS', `${d.fumbles}`],
    ]
    this.el.dbItems.innerHTML = ''
    for (const [k, v] of rows) {
      const dt = document.createElement('dt')
      dt.textContent = k
      const dd = document.createElement('dd')
      dd.textContent = v
      this.el.dbItems.append(dt, dd)
    }

    const notes = []
    if (d.late.length) notes.push(`Held for: ${d.late.join(', ')}`)
    if (d.missed.length) notes.push(`Never done: ${d.missed.join(', ')}`)
    if (d.optionalTaken?.length) notes.push(`Also taken: ${d.optionalTaken.join(', ')}`)
    if (!notes.length) notes.push('Every item ahead of the aeroplane. That is the pass.')
    this.el.dbList.innerHTML = notes.map((n) => `<div>${n}</div>`).join('')
  }

  hideDebrief() {
    this.el.debrief?.classList.remove('show')
    document.body.classList.remove('debriefing')
  }
}

const MINOR_ROWS = new Set(['HDG', 'V/S', 'BRAKES', 'SWEEP', 'WEIGHT'])

/** Deck Y is positive to the right of the centreline. */
function offCentre(y) {
  const ft = Math.round(Math.abs(y))
  return ft === 0 ? 'on centreline' : `${ft} ft ${y > 0 ? 'right' : 'left'} of centre`
}

const posWord = (n) => (n > 0.98 ? 'DOWN' : n < 0.02 ? 'UP' : 'MOVING')

function legWord(legId) {
  return (
    {
      INITIAL: 'at the initial',
      BREAK: 'in the break',
      DOWNWIND: 'downwind',
      APPROACH_TURN: 'in the turn',
      GROOVE: 'in the groove',
      TOUCHDOWN: 'at touchdown',
      ROLLOUT: 'on rollout',
    }[legId] ?? ''
  )
}
