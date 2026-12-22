# F-14B Tomcat — CASE 1 Procedures Trainer

**The aeroplane flies the pattern. You run the checklist.**

A browser trainer for the one thing that gets new carrier pilots into trouble
long before their ball flying does: knowing what to do, and when. The Tomcat
flies a correct CASE 1 recovery on rails — initial, break, downwind, the 180,
the 90, the groove, the trap — and your job is the procedure. Boards. Power.
Gear. Flaps. Hook. DLC. Call the ball. Every key is **DCS World's own default
binding**, so the muscle memory transfers.

The pattern is **NAVAIR 01-F14AAP-1 figure 8-3**, item by item, and `npm test`
checks it against the chart's own numbers.

```
npm install
npm run dev          # http://localhost:5173
```

---

## Why it does not let you fly

Because learning to fly a Tomcat around the boat and learning the CASE 1 flow
are two different skills, and trying to acquire them at once means failing at
both. You spend the entire downwind fighting the aeroplane and never once think
about the gear; you arrive at the ramp having done nothing right and learn
nothing about why.

So the flying is taken away. The path is commanded, the ball stays centred, and
every ounce of attention is available for the flow. When you are late on a step
the world eases to a stop and waits for you — because a trainer that lands you
with the gear up has taught you that the gear does not matter.

The catch is that a self-flying aeroplane can fly *badly* forever without
anybody noticing, which is what most of `npm test` exists to prevent.

---

## What you actually do

Every item on the chart. Fourteen of them hold the pattern until you do them,
five are checks you only have to notice, and one — the auto throttle — the
chart marks "if desired", so the trainer offers it and never insists.

| Leg | Do this | Key |
| --- | --- | --- |
| Inbound | Find the ship — wings programming forward from 68° | — |
| Inbound | **Hook down** | `LCtrl + H` |
| Inbound | **SAS on** | `S` * |
| The break | Speedbrake out, level turn at 800 | `LShift + B` |
| The break | Throttles to idle | `Page Down` (hold) |
| Downwind | Speedbrake in | `LCtrl + B` |
| Downwind | Wing sweep — check 20° | — |
| Downwind | Gear down, below 280 | `LShift + G` |
| Downwind | Slats and flaps down, below 225 | `LShift + F` |
| Downwind | **DLC selected** | `D` * |
| Downwind | Power for on speed, 15 units | `Page Up` (hold) |
| Downwind | Auto throttle — *if desired* | `A` * |
| Downwind | Landing checklist | — |
| Downwind | Cross check — gross weight, airspeed, AoA | — |
| The 180 | Fly the turn. The 90 at 450–500, glide slope at 3/4 mile | — |
| The groove | Call the ball | `\` |
| Touchdown | Full power | `Page Up` (hold) |
| Rollout | Throttles idle | `Page Down` (hold) |
| Rollout | Hook up | `LCtrl + H` |
| Rollout | Flaps up | `LCtrl + F` |

**\*** DCS ships DLC, the approach power compensator and the SAS switches
**unbound** — they live on the HOTAS. They are here because NAVAIR puts them in
the pattern, and leaving DLC out of a Tomcat approach would be teaching it
wrong. The card says so at the moment you press one: these three keystrokes
will not work in DCS until you map them yourself.

The card always shows the key, what it does and why it matters. In the cockpit it
is in a column down the left, under the checklist; in the other views it is along
the bottom. The line under it shows what is coming next, reaching into the next
leg once the current one is clear — the useful moment to learn that the gear
comes down on the downwind is while you are still in the break.

### Done has to stay done

Hook, SAS, boards, gear, flaps and DLC are watched all the way to the wires.
Raise the gear again on the downwind and its tick comes off, the card asks for it
again, and the pattern will not go into the groove without it. A trainer that
ticks GEAR DOWN once and then lands you wheels up with full marks has taught you
that the gear does not matter.

A switch that will not take yet is never what you are asked for. If the levers
have to move first, that is what the card and the big button say.

The ball is called in the groove. `\` anywhere earlier tells you so, and does
not use up the call.

The three items on the rollout are asked for but never marked late: the
aeroplane has stopped because it has landed, and there is no deadline in that.

### The hook is `LCtrl + H`

Every other simulator puts the tailhook on plain `H`. DCS does not, and this
trainer does not either, because teaching a keystroke that does nothing in the
simulator you are training for is the one unforgivable bug in a thing like
this. Press plain `H` and you get told what the command actually is.

### Everything else

| Key | Action |
| --- | --- |
| `1` … `6` | Cockpit, chase, orbit, LSO platform, PLAT, tower |
| Mouse drag | Move the view — works in **all six** |
| Mouse wheel | Range in chase and orbit, zoom in the fixed views |
| `Num 8` / `Num 2`, or `=` / `-` | Raise / lower the seat |
| `V` | In the cockpit: look down at the gauges, and back up |
| `Num 5`, or `0` | Recentre the view you are in |
| `R` | Fly it again from the initial |
| `C` | Start in the groove — drill the last half minute |
| `P` | Pause |
| `F1` or `/` | Show or hide the key list |

Mouse look is the only thing the mouse does. There is no clickable cockpit,
deliberately: it would teach a way of operating the aeroplane that does not
exist in DCS.

**Every view moves.** It used to be two of the six — in the other four the drag
handler ran, did nothing, and said nothing about why, so the chase view read as
broken rather than as fixed. All six are draggable and zoomable now, and each
remembers where you left it, because looking over your shoulder in the cockpit
should not silently swing the tower camera off the ship.

The six split into two kinds and that is the only difference between them.
**Chase and orbit are positional** — dragging swings the camera around the
aeroplane, the wheel moves it closer or further away. Chase orbits in the jet's
*heading* frame, so it stays astern through the break without ever rolling with
it; orbit is the same camera with the heading taken out, so it stays put in the
world and the jet flies past. **Cockpit, LSO, PLAT and tower are angular** — the
camera is somewhere fixed, so dragging turns your head or the camera mount and
the wheel is a zoom lens. Nobody picks up the LSO and carries him somewhere
else. Their offset is applied *after* the automatic aim, so dragging twenty
degrees off the jet keeps you twenty degrees off it as it moves instead of the
tracker hauling the view back every frame.

### The HUD is on the windscreen

The F-14A and B have **no combiner glass**. A projector under the glareshield
throws the picture straight onto the flat centre pane of the windscreen, so three
edges trim it: the projector's round field of view, **20° across**; the tall
rounded opening in the heavy frame round the pane, which runs up to the canopy
bow; and the top of the glareshield, which hides more of it the lower you sit.
Outside any of them there is nothing. `src/hud/combiner.js` holds the first two
as angles, and the frame you see is built from the same outline the symbology is
cut to. The third is worked out from where your eye is, off the same coaming you
are looking over.

What is on it is the **landing format**, because LDG is selected at marshal and
left in until the aeroplane is on deck: magnetic heading along the top with its
caret, pitch lines every 5° with their signs, the aircraft symbol, the velocity
vector, vertical speed on the left in thousands of feet a minute, and **radar**
altitude on the right in thousands of feet. With the wheels down an E appears
beside the aircraft symbol: level with the **wing** is on speed, below it is
slow, above it is fast.

There is **no airspeed and no barometric altitude**. That is not an omission.
The Tomcat has those on dials, which is where you look for them; an approach is
flown on the indexer, the ball and the velocity vector. See *Reading the gauges*.
The needles are off, as they are on a day visual recovery.

**The horizon line on the glass is not on the horizon.** The aircraft symbol and
the middle of the field sit 5° below the aeroplane's datum line, and the pitch
lines are measured from the symbol, so they read true pitch against it while
lying 5° under the world outside. Treat them as an attitude indicator held up in
front of you. The **velocity vector** is the exception: it is laid on the point
the aeroplane is really going to. And because the field is tipped down, the
vector is comfortably in view on an approach, 11° below the nose.
`HUD_DEPRESSION_DEG` is the number; at zero the lines become conformal and the
aeroplane something else.

Two things fall out of doing it properly. **It moves when you look around**, so
over your shoulder at the boat in the break the HUD is simply not there. **It
scales when you zoom**, because angular size is angular size. On a phone the
fixed scales are spread and the figures grown a little, or they would be five
pixels tall, and on the smallest the heading is numbered every 20° instead of
every 10; the pitch lines and the velocity vector are measurements and are left
alone.

One thing is not the aeroplane's. The real display lets a pitch line run through
the heading figures. At the size a window gives them that is a smear, so here a
line stops at the edge of the heading scale.

The lights are on the windscreen's frame and not on the glass. On the left leg
the approach indexer, and beside it WHEELS, BRAKES, ACLS/AP, NWS ENGA and AUTO
THROT; on the right SAM, AAA and AI, with the standby compass outboard; a STALL
light above each. The indexer follows the real table: doughnut alone from 14.5 to
15.5 units, doughnut and chevron for half a unit either side of that, chevron
alone beyond. It needs the gear down, and it flashes until the hook is down too.
WHEELS flashes with more than 10° of flap, the throttles under 85% and the wheels
not down and locked. AUTO THROT is a warning that it has let go by itself, not a
light that says it is on: ten seconds of it, and none when you switch it off
yourself. Use the auto throttle and you see it on every pass, at touchdown. The lights on the nose gear show the LSO the same thing as the indexer,
from the same rule.

The ball repeater is a trainer aid, and lives at the edge of the screen. So are
the tapes and boxes over the picture in views 2 to 6: a data overlay, not the
aircraft's HUD.

### Reading the gauges

With no airspeed and no altitude on the glass, the dials have to be somewhere you
can see them. Three things see to that.

**The eyes start 10° below the nose.** At that angle the picture reaches just past
the foot of the altimeter, with the AoA tape and the airspeed above it. It costs
nothing on the approach: on speed and on the slope the deck is 11° below the
nose, so this also puts the ship in the middle of the picture.

**Nothing of the trainer's is in the middle.** In the cockpit the checklist, the
card and the key list are one column down the left, exactly as wide as leaves the
indexer clear. The glass, the indexer, the ship and the middle of the panel are
yours. In a window under 1320 px high there is no room for the whole key list as
well, so it starts folded and `F1` opens it on top.

**`V` is a glance**, or `GAUGES` on a phone: head down to 24° and leaned in a
little, with the ship still under the top edge all the way down the groove. The
same again puts you back exactly where you were looking. The strip along the top
goes out while you are down there, the column draws in to stay clear of the
indexer, which has moved outwards, and messages come up in the top left corner
and not on the glass. On a phone or a narrow window the checklist goes out as
well, and on the smallest phones the card. `R` and `C` bring your head up.

On a phone the big button shrinks to a label when there is nothing to press, and
stands clear of both altimeters: that is most of the way from the abeam to the
wires. It is always in the same place when there is.

**The airspeed dial is two scales on one pointer.** 80 to 200 knots, which is
where the aeroplane lands, is printed round the rim. Above 200 the pointer goes on
round over the turning Mach ring, and the knots are read in the window that moves
with it: a 3 at the pointer is 300. Those figures are small, as they are in the
aeroplane, so lean in with the wheel for them. The radar altimeter measures from
the wheels and reads nothing on the deck, where its low altitude light stays on.

**The wing sweep tape shows what is asked for and what you have.** The pointer and
the left bar are the program's command for this Mach number, the right bar is the
wings. At the initial the command is already at 20 and the wings are on their way.

THE JET still has the same numbers as text. Use it to check yourself, not instead.

### Auto throttle and DLC let go

The throttle mode switch is held in AUTO by a solenoid. It takes with the gear
down, the aeroplane in the air and the engines between 75 and 90% rpm; otherwise
you are told which way the levers have to go. Weight on the wheels releases it,
and so does raising the gear or moving the levers yourself: the switch goes back
to BOOST, AUTO THROT
lights on the windscreen frame and THE JET says `OFF`. The step stays ticked,
because you did use it, and full power at touchdown is the same with it or
without. The ball call says "auto" or "manual" for what it is at that moment.

DLC drops out at military power and will not arm there or on the deck. Do that on
the downwind and it is asked for again. Over the ramp it is not: power up before
the wheels touch is the right habit, and the pass does not stop for it.

### Why parts of the aeroplane used to vanish

Two separate causes, and both of them only showed up when you turned your head,
which is what made them hard to see.

**Only the hull is made see-through.** A camera inside a double-sided model is
inside an opaque shell — the pilot sees the inner face of the fuselage instead
of the world — so every material on the airframe was forced single-sided. Too
broad: this model's cockpit is its own 5,098-triangle mesh, deliberately
authored double-sided because it is a single layer of surfaces rather than a
solid, and single-siding it deleted every triangle facing away from the pilot.
Sitting still you never notice, because the surfaces you are looking at are the
ones facing you.

The discriminator is **size**, not material name or mesh order, and not whether
the camera is inside it — the camera is inside the fuselage too. The hull is the
part that spans the whole aeroplane; a cockpit tub, a canopy and a refuelling
probe are local, and none of them is something you need to see through. On this
model that separates one 100%-sized mesh from six others at 42% and below.

**The near plane is a plane.** It slices geometry the instant you turn toward
it, so structure a foot from your shoulder sits comfortably beyond a 0.28 m near
plane while you look ahead and inside it the moment you look at it. Each view
now sets its own: 0.1 m in the cockpit, where things are within arm's reach, and
0.5 to 1 m outside, where nothing is — which buys back more depth precision than
the cockpit spends.

### On a phone

The trainer is keyboard-driven on purpose — every command is a DCS World
default binding so the muscle memory transfers. A phone has no keyboard, which
meant that on a phone it flew a perfect pattern, told you to lower the gear, and
gave you no way to do it.

The fix is not a virtual keyboard, and not a joystick. The trainer already knows
exactly what it wants next — that is its entire subject — so **the primary
control is one large button showing the step you are being asked for**, and
pressing it does that step. Behind a `CONTROLS` handle sits a pad of the
aircraft commands for working ahead or undoing something.

**Every button carries its DCS key.** That is what keeps this a procedures
trainer rather than a game. You cannot build keyboard muscle memory on a
touchscreen, but you can learn the flow, the order, and what each item is
*called* — and arriving at DCS knowing the gear is `LShift + G` is most of the
value. `npm test` checks that every on-screen button names a real binding, that
the hold-to-act ones are the same ones the keyboard treats as held, and that
every command the checklist will ever ask for is reachable.

Three other things had to change:

**Quality tiers.** The scene was built for a desktop GPU: the sea alone
is a quarter of a million triangles and a Fourier transform every frame, and a
modern handset reports a pixel ratio of 3, so "native" resolution asks for nine times
the pixels of a 1× display. A phone gets sea grids half as fine
(**75% fewer triangles**, since the cost is the square of that number), a 1.5 pixel-ratio
ceiling (**25% of the pixels**), and no shadow pass. `util/device.js` decides
from pointer type, screen size, cores and memory — never from the user agent
string, which gets a touchscreen laptop wrong in one direction and a tablet with
a keyboard wrong in the other.

**Less on the glass.** The HUD canvas used to carry a pattern cue and two
columns of engineering readouts as well. All of it was a second or third copy of
something a DOM panel already says, and most of it was drawn underneath those
panels, on a desktop as much as on a phone. What survives is what is not
duplicated — the HUD, the AoA indexer and the ball. Those are instruments, not
captions.

**Twenty-four buttons, eight by three.** Views, switches, levers and the
trainer's own commands share one grid, with each up and down pair side by side
and the current position of every switch lit. `PAUSE`, `RESTART`, `START IN
GROOVE` and `RECENTRE` are there because a phone has no `P`, `R`, `C` or `Num 5`,
and the debrief has its own two buttons for flying it again.

**Pinch to zoom**, since there is no scroll wheel.
 It feeds the same per-view
zoom the wheel uses, so each view's limits and its choice of range-versus-lens
are honoured without the gesture code knowing which kind of view it is looking
at.

**A layout that fits.** Every panel was pinned to a corner of a desktop window
and sized in pixels. The layout is now worked out for phones, tablets, small
windows and big ones, so that no two panels overlap, nothing hangs off the
screen, and every tap target clears 40×32 px.

The breakpoint that mattered was not the one you would reach for. Keyed on
`max-width: 900px` it missed every large phone — an iPhone 15 Pro Max in
landscape is **932 × 430** and a Galaxy S24 Ultra 915 × 412, both of which sail
past a 900 px width query while having barely four hundred pixels of height for
a layout built for nine hundred. The result was the full desktop layout on a
phone, key list and all, everything overlapping everything. **A phone in
landscape is short before it is narrow**, so the query is on height too, at
560 px — which catches every phone and no tablet.

The check also produced two false clean runs of its own, documented there
because the second is a good trap: `offsetParent` is null for `position: fixed`
elements by spec, which is every control on this screen, so it quietly stopped
testing the things it was written for and reported everything fine.


**Detection is a guess, so it is backed up twice.** `pointer: coarse` is false on
Android in "Desktop site" mode, on some Windows tablets, and in a few in-app
webviews — and when the guess misses, the result is the worst failure this app
has: a phone showing a trainer that asks you to lower the gear, nothing on
screen to do it with, and no hint that anything is missing. So a pointer event
that reports `touch` switches the controls on regardless of what the device
claimed at boot (a finger is evidence, not a prediction), and `?touch=1` forces
them on for anything both of those miss. `?touch=0` forces them off and *stays*
off — a flag whose job is to test the keyboard path on a machine with a
touchscreen is no use if the first tap undoes it.

In portrait, a phone is asked to turn sideways rather than shown a broken view.
A carrier approach is a horizon problem and there is no horizon worth looking at
in portrait.

### The gear comes down when you put it down

The Tomcat used to run up the starboard side at 350 knots with its
undercarriage hanging out, and the cause is worth recording: the gear was not
unmodelled, it was modelled **twice**. The author of the glb built
`f14a-gearOn` — the legs, the wheels and the open doors, ten thousand triangles
of it — and `f14a-gearOff`, a hundred and eighty-seven triangles of closed bay
doors. Both were being drawn, because nothing was reading the node names to find
out they existed.

`src/scene/stateVariants.js` reads the `<part>On` / `<part>Off` convention
generically rather than hard-coding one aeroplane's node names, so a model that
does not use it yields nothing and nothing changes. A one-sided match — the
refuelling probe ships only its retracted half — is deliberately harmless rather
than an error, which is the right failure mode for a heuristic reading arbitrary
names.

It also shipped broken once, in a way worth recording. The scanner was written,
documented and unit-tested, and *never called* — an edit script aborted between
adding the method and adding its call site, and every test still passed because
they exercised the pure logic rather than the wiring. The aeroplane flew the
pattern with its wheels down and nothing anywhere said why. `verify.mjs` now
checks that a list of model-layer methods are actually invoked by somebody,
which is cheap and catches a whole family of half-landed edits.

The parked aircraft on the deck get their gear forced down at clone time,
because `clone()` copies `visible` as it stands and the deck park is placed once
at load — a jet cloned while the flying aeroplane happened to be clean would
have sat on its belly for the whole session.

### The cockpit view

You sit in a cockpit built for this trainer (`src/cockpit`), full size and with
working instruments; the downloaded model supplies everything outside the glass.
Set `COCKPIT.useModelInterior` to `true` to sit in the model's own interior
instead. Either way the camera is at the pilot's eye in the downloaded airframe.

It is laid out as the F-14B's front office, so that what you learn to look at
here is where you will look for it:

| where | what is there |
| --- | --- |
| windscreen frame, left | the approach indexer; WHEELS, BRAKES, ACLS/AP, NWS ENGA and AUTO THROT; L STALL above |
| windscreen frame, right | SAM, AAA, AI, the standby compass; R STALL above |
| centre stack, top to bottom | weapons (ACM) panel with MASTER CAUTION and turn-and-slip, VDI, HSD, cabin altitude and brake pressure |
| left instrument panel | angle of attack tape, fuel shut-off, vertical speed, airspeed and Mach, radar altitude, altimeter |
| right instrument panel | wing sweep tape, fuel shut-off, standby attitude, two radio readouts, BDHI, threat display; canopy jettison handle outboard |
| left knee | oil pressure, nozzles, hydraulics, and the RPM, EGT and fuel flow tapes |
| right knee | fuel quantity, accelerometer, clock |
| left vertical console | flap, slat, gear and speed brake indicator, gear handle, tail and spoiler positions, launch bar, fuel panel |
| right vertical console | hook handle, displays control |
| left console | inlet ramps and throttle mode, throttles with the flap lever and sweep handle, AFCS, radio, ICS, TACAN |
| right console | caution and advisory lights, spoiler override, compass, ICLS, generators, lights, air conditioning |
| over your shoulder | the back seat: his instrument hump, side consoles and seat |

`pitLayout.js` says where each of those faces is, `frontPanels.js` and
`consoles.js` what is on them, and `instruments.js` what every needle, tape, drum
and lamp reads. A scale is one function used twice, to print the dial and to turn
the needle. Flight instruments, fuel, configuration, throttles, handles and
cautions follow the aeroplane. Engine temperatures, nozzles, oil and the tail and
spoiler positions are worked out from the throttle and the controls, because the
flight model has nothing better to give; radio, TACAN and ICLS settings are fixed
print. A legend the trainer has no honest reason to light stays dark: of the
cautions, that leaves the six STAB lights while the stability augmentation is
off, FLAP above 225 knots with flaps out, and the RATS advisory on the wire. The
flap limit lights REDUCE SPEED beside the VDI as well.

Two things are not to scale. The side consoles are drawn at about seven tenths of
their real width, to fit between the seat and the wall of this tub, and the
vertical consoles are shortened to meet them. A few key words are lettered larger
than the aircraft's so that they can be read on a screen.

Finding that eye is less obvious than it sounds. A Tomcat has **two**
cockpits, and the natural guess of "28% of the way back from the nose" lands
squarely on the bulkhead between the pilot and the RIO: the camera ends up
inside solid structure, which looks like a broken model rather than a
misplaced camera. So `src/scene/cockpitProbe.js` measures it. A cockpit is a
cavity — open volume near the centreline with a canopy over it — and scanning
that measure along the fuselage finds both seats. On this model the pilot is
at 23.0% of the length and the RIO at 34.0%, and the console prints both at
load along with the numbers to paste into `constants.js` if you swap the
aeroplane.

If the seat height still is not right, `Num 8` and `Num 2` move it live and
print the value to keep. The seat moves the *view* only — never `eye`, which
is where the ball is flown from.

---

## The pattern, and where its numbers come from

Every number below is derived, not chosen, and `npm test` flies the pattern and
checks all of them.

| NAVAIR fig 8-3 says | the trainer flies |
| --- | --- |
| Wing sweep 68°, 300–350 KIAS, 800 ft, hook down, SAS on | 68° → 20°, 800 ft, 350 kt |
| Break at 45–60° bank, boards out, throttles idle, **level** at 800 ft | 60°, level, 800 ft |
| Wing sweep 20°, gear down below 280 KIAS | 20° by the downwind |
| Slats/flaps below 225 KIAS | ✓ |
| DLC selected | ✓ |
| On-speed indexer, 15 units | 15.0 units |
| 600 feet altitude | 596 ft at the abeam |
| Abeam position commence turn, 1 to 1.2 nmi | 1.16 nm at the abeam |
| 90° position, doughnut, 450 to 500 feet | 496 ft, 15.1 units |
| Intercept glide slope ~3/4 mile, 360 feet, on-speed | 353 ft, centred ball, 15.0 units |
| Groove 15 to 18 seconds | 16.5 s |
| Call side number, Tomcat, ball, state, type approach | ✓, and the type follows the switch |
| — | on the centreline from the start of the groove to the 3 wire |

Not implemented: the 15–17 second break interval (you are the only aeroplane
in the pattern) and the bolter / wave-off branch (the rails always trap).

### Where the book fights itself

The chart gives four numbers for the back half of the pattern — abeam 1 to
1.2 nm, 450 to 500 ft at the 90, glide slope at 3/4 mile, groove 15 to 18
seconds — and they are one geometric problem, not four independent limits.
Abeam distance sets the turn radius; radius sets how long the turn takes; and
everything the carrier steams during the turn becomes groove length.

Tuned to the chart's abeam, the turn is over in 59 seconds, the ship makes under
3,000 ft, and you roll out a third of a mile astern with a 13 second groove and
the 90 four hundred feet up. Three of the four numbers missed to hit one.

So it is **solved rather than argued about**. `scripts/sweep.mjs` flies the
whole parameter space — abeam against bank against where the turn hands over to
the lineup capture — and checks every combination against all six published
limits at once. 213 of 960 satisfy all of them, and four out of five of those are
at 1.24 nm or wider. The pattern flies the pick: **1.28 nm commanded**, which the
aeroplane reaches at 1.16 nm because it is still closing on the line out of the
break.

The last 70° of the turn are flown to finish *on* the centreline: the bank is the
one that closes the distance to the line in the heading that is left, and it comes
off gradually. So "wings level, centreline" is true when the groove card says it,
within a few feet, and stays true to the wires.

The one number that gives is the abeam distance, and it is the right one to
give: 500 ft on a distance judged by eye off a wingtip is the only error in the
list you cannot see out of the window. The other three you look at directly —
the altitude at the 90, the ball at the intercept, and how long you have to fly
it.

### The surprise in the arithmetic

The approach turn has to do three things at once: sweep about 189° (180 plus
the angled deck), close the lateral gap between the downwind line and the
extended centreline, and take long enough that the ship steams far enough away
to leave you a groove worth flying.

That last term is the biggest — bigger than the abeam distance, bigger than the
bank angle. **Everything the carrier travels during the turn becomes groove
length.** A textbook 27° turn is over in 47 seconds, the ship makes barely
2,000 ft in that time, and you roll out inside half a mile with an eleven
second groove. That is not a CASE 1, it is an emergency.

At 30 knots of ship, the book's 1.20 nm abeam closes on the centreline with
24.3° of bank — a 3,800 ft radius — and leaves a 13½ second groove. The bank is
inside the "not more than 30" limit and the abeam is exactly the chart's, which
is the check that the arithmetic is describing the real manoeuvre rather than a
convenient one.

### It is kinematics, not a spline

The path is commanded, but the aeroplane on it is not faked. It turns at the
radius its bank angle and speed imply, and it holds the angle of attack its
weight and load factor imply — 15 units on speed, rising in the bank, which is
why the speed creeps up in the approach turn exactly as it does in the
aeroplane. Pitch attitude in the groove comes out around 8° nose up because
that is what the lift equation says, not because someone typed it in.

That matters for a procedures trainer specifically: the sight picture has to be
right or you learn the wrong one. A spline would give a pretty path with a
nonsense attitude on it.

---

## Why it does not look like it is on rails

It is on rails. It should not look like it.

A commanded path is a mathematical curve, and a mathematical curve is the one
thing a real aeroplane never flies. Every number in this trainer can be exactly
right — bank angle, turn radius, descent rate, sight picture — and the result
still reads as a model being dragged along a wire, because nothing in it ever
varies and the eye is very good at spotting that.

Four things fix it, and three of them were measurable faults rather than
matters of taste. `scripts/timeline.mjs` prints all of these.

**Roll is second order.** The commanded bank used to be reached by clamping how
fast the bank angle could change, which meant roll rate went from nothing to its
limit between two frames and back to nothing just as abruptly: a measured
**3,900 °/s²** of roll acceleration, a step with no equivalent in anything that
has mass. Now the guidance asks for a bank angle, the pilot answers with a roll
*rate*, and that rate is reached at a finite roll acceleration — **55 °/s²**,
which is what a hand on a stick does. Every turn in the pattern now begins and
ends the way one does.

**The discontinuities at leg boundaries are gone.** A leg change swaps one
altitude law for another between two frames and the aeroplane inherited the
difference directly: **38,000 fpm/s**, visible as a pitch snap. The commanded
vertical speed is rate-limited now, the deceleration eases in and out instead of
switching, and the flight path angle is damped onto the deck rather than
assigned. Peak pitch rate went from **305 °/s to 14.5**.

**There is light turbulence.** Not weather — honesty. A degree and a half of
bank the pilot has to take out, ninety feet a minute of vertical, a knot or two
of speed, a little sideslip so the nose is never perfectly aligned with the
flight path. Plus the **burble**: the air behind a carrier is genuinely
disturbed by the island and the hull, and the classic signature is a sink from
about a quarter mile in and a push over the round-down. It fades out before the
ramp, because the ball is an *angle* — full scale is 0.7°, which is 37 ft at
half a mile and under 4 ft at the ramp — and a trainer that grades you on where
the hook lands should not be grading you on scripted gusts.

None of it is random. It is a sum of sines at mutually irrational periods, so it
never repeats over a pattern and is identical every run — turbulence from
`Math.random()` would mean a build that fails one time in fifty with nobody able
to reproduce it.

**The pilot has a neck.** The cockpit camera used to be welded to the airframe —
`camera.quaternion.copy(state.quaternion)`, one line, obviously correct, and the
reason simulator cockpit footage never looks like the real thing. A head arrives
about 70 ms after the aeroplane does, takes up slightly less than all of the
roll because it is attached to someone looking at a horizon, and swings a couple
of centimetres sideways when the aircraft rolls. None of that is visible in a
screenshot. All of it is visible in motion.

---

## Where the aerodynamics come from

The angle of attack the trainer flies is solved from a linearisation of the
JSBSim flight model in `src/fdm/data/aircraft/f-14b/`, which is retained as the
aerodynamic source of record. `npm run verify` re-parses that XML and asserts
the linear model still reproduces it — lift-curve slope, flap increment, the
indexer gain, and the resulting approach speed. Retune the flight model and the
rails follow, or the build fails.

The XML also still earns its keep on its own terms: the same check confirms the
model trims at 136.6 knots and 15 units at 54,000 lb, gives an L/D of 5.07 on
approach, and puts the minimum-drag CL below the approach CL — which is what
"on the back of the power curve" means and is the single most important
property of a carrier approach.

The WASM flight model itself is gone. It was
[JSBSim](https://github.com/JSBSim-Team/jsbsim) via
[`@0x62/jsbsim-wasm`](https://github.com/0x62/jsbsim-wasm), and with nobody
hand-flying there is nothing for it to do — while a 5 MB binary on the boot
path is a way for the trainer to fail to start. Its cross-origin isolation
headers went with it, which is why deploying this is now completely ordinary.

---

## The world around the ship

The sea used to be an empty grey plane with a grey ship on it and nothing to say
either of them was moving. Most of what fixed that turns out to be procedural
rather than decorative:

**The wake.** How you actually find the boat: you see the white line long before
you can make out the hull, and it points at the ship. From the downwind it is
the clearest indication of base recovery course you have. The shape is not
invented — a displacement hull leaves a *Kelvin wake*, with divergent arms at a
half-angle of **19.47°**, and that angle is a constant regardless of the ship's
speed or size, which is one of the more surprising results in naval
hydrodynamics. The crests come from the ship's speed and the angle falls out of
them. It is drawn by the sea's own shader rather than laid on top as a picture,
so it sits in the waves, takes the light with them, and stays where it was made
when the ship moves on.

**The task group.** A plane guard destroyer astern to port and a cruiser out on
the bow. They exist for scale: an empty ocean gives the eye nothing to measure
against, and a ship a mile away looks the same as a ship five miles away.
`test-deck.mjs` keeps them out from under the groove and off the downwind.

**The deck park.** Nine aircraft on the bow, the street and the point — and
every one of them checked against the **foul line**, because the angled deck is
the landing area and anything inside it is a wave-off. That check is entirely
invisible: a jet parked six feet inside the landing area looks exactly like one
parked six feet outside it from every camera angle in this simulator.

**The weather.** Scattered cumulus with bases at 3,500 ft and a thin cirrus
sheet above. The base altitude is a *procedural* number, not an aesthetic one:
CASE 1 requires a ceiling of at least 3,000 ft and five miles of visibility, and
below that you would be flying a different recovery entirely — a marshal stack,
a timed approach, a controlled descent. The first version had cloud bases at
271 ft, because a sprite's position is its centre and half its height hangs
below it, which is a sky that contradicts the procedure the trainer teaches.

**The sea.** Tens of thousands of waves following a measured wind spectrum,
added up by a Fourier transform on the graphics card, three patches deep
(`OceanWaves.js`). Whitecaps form where a crest folds over itself, which at sea
state 2 is not often. Slopes too fine for a distant pixel are not thrown away
but turned into roughness, which is what gives the sun a proper glitter path
instead of a field of sparks — and the horizon is where the Earth's curve puts
it, half a degree below eye level at 800 ft.

---

## Testing

```
npm test
```

Sixteen suites, none of which need a browser, a GPU or a graphics driver:

- **`verify.mjs`** — XML well-formedness, JS syntax, every relative import
  resolves, the rail aerodynamics still agree with the flight model, every
  procedure step names a real key on a real leg, every DCS binding reaches a
  handler, and the approach-regime arithmetic above
- **`test-rails.mjs`** — flies the whole pattern and measures it against
  NAVAIR fig 8-3 point by point: a level break at 800, 600 at the abeam, 450–500
  on the doughnut at the 90, the glide slope intercepted at 3/4 mile and 360 ft
  with a centred ball, the ball *high* before that (which is what makes it an
  interception), wings aft at the initial and forward by the downwind, and the
  hook on the 3 wire. Also that a quarter of the step rate lands in the same
  place, because you should not be graded against a different aeroplane on a
  different monitor
- **`test-procedures.mjs`** — three scripted pilots: one who does everything,
  one who does nothing, and one who is always late. Between them they prove
  that every gate can hold, that every gate can *release*, that a held pattern
  still lets you move the throttle, that working ahead is credited, and that
  nothing is credited before its time
- **`test-keymap.mjs`** — the promise that the keys transfer. Mostly checks
  that the *wrong* keystroke is rejected: plain `H` is not the hook, `LCtrl+G`
  is not the gear toggle, and releasing `Ctrl` before `G` releases the command
  that was actually pressed
- **`test-geometry.mjs`** — deck-frame round trips, ball and lineup signs, the
  landing area fitting inside the deck, wind over deck, hook-to-eye at approach
  attitude, and the practice-the-groove start landing on a centred ball
- **`test-cockpit.mjs`** — casts 1160 rays from the design eye through the
  forward cone, and two and a half thousand more through the windscreen's centre
  pane, and asserts nothing solid is in the way there. This exists because the
  first working build rendered a screen of grey with no world in it: the
  cockpit tub was a single box and the camera was inside it. It also reads the
  airspeed dial the way a pilot does, off the printed figures and the pointer as
  drawn, from 90 knots to 420
- **`test-visibility.mjs`** — the hand-over from the procedural jet to the
  downloaded glTF, which once made the aircraft vanish entirely
- **`test-autofit.mjs`** — model auto-alignment, driven with a synthetic
  aircraft in four orientations and five unit conventions
- **`test-cockpit-probe.mjs`** — finding the cockpits in a downloaded model,
  driven with a synthetic two-seater. Includes the two traps that broke the
  first version: the nose avionics bay is also a hollow near the centreline
  directly in front of the pilot, and the fins are a metre taller than any
  canopy
- **`test-deck.mjs`** — the deck park and the weather. Every parked aircraft has
  to be clear of the landing area, because a jet inside that strip is a **foul
  deck** and a foul deck is a wave-off; six of the first nine spots were over
  open water and two more were foul, and from every camera in this simulator all
  of them looked fine. Also holds the cloud base above the 3,000 ft CASE 1
  minimum, which is not decoration — below it you would be flying CASE 3
- **`test-camera.mjs`** — head lag and the six views' controls. The head lag is
  small enough to break without anyone noticing: too stiff and it does nothing,
  too soft and the cockpit swims, and either way it renders. The one that really
  bites is heading wrap — damping 359 toward 1 the naive way whips the view 358°
  the wrong way, once per pattern, at the moment the aeroplane rolls out of the
  break. The view controls are checked the blunt way: **every** view must
  respond to a drag and to the wheel, must keep its limits under an absurd
  amount of both, and must not disturb any other view. It also checks the seat
  height leaves the deck visible over the nose at approach attitude, which is
  the whole forward-view case for an F-14
- **`test-hud.mjs`** — the head-up display, and that it is a Tomcat's. The size
  and place of its field as angles, the edges that trim it, what each scale
  reads, the angle-of-attack lamps against the real table, and that everything
  fits at desktop and phone size. Then it draws one from the seat: the velocity
  vector has to land on the point the aeroplane is going to, and changing the
  airspeed or the barometric altitude has to change nothing at all
- **`test-touch.mjs`** — presses the on-screen buttons. A whole pass on the big
  button alone, a finger that lifts after the button has changed under it, a
  double tap, items undone after they were ticked, and keyboards that are not
  American. The first of those is the one that mattered: every button named a
  real binding and a phone still could not finish the pattern.
- **`test-mobile.mjs`** — device tiering and the on-screen controls. A phone
  cannot fail loudly here: send it down the desktop path and it does not error,
  it renders at nine frames a second, which reads as "the site is slow" rather
  than as a bug with a cause. And a touch button naming a binding that does not
  exist is drawn, styled, sized for a finger, and silent
- **`test-shaders.mjs`** — GLSL that will not compile passes every other check
  in this repository and then renders a black screen. It parses each stage and
  checks that everything it references is declared *in that stage*, since the
  vertex and fragment shaders share no scope; that every uniform is actually
  supplied from JavaScript; and that the sky comes out blue, bright and white
  in the places it should, from the same constants the shader uses
- **`test-governor.mjs`** — the part that lowers the resolution when frames are
  late and gives it back when they are not, and the pacing of the sky's first
  drawing, both against a simulated clock

Two more scripts are instruments rather than tests, and both are worth running
when a number looks wrong:

- **`node scripts/timeline.mjs`** — flies one pattern and prints every leg's
  duration, ground distance, altitude and speed, the pattern geometry against
  the book, and the peak roll acceleration, pitch rate and vertical-speed step.
  This is what "does it feel like the right size" reduces to.
- **`node scripts/sweep.mjs`** — flies the entire parameter space of abeam
  distance, bank angle, handover point and capture lead, and reports which
  combinations satisfy all six published limits at once. This is what produced
  the numbers in the pattern table, and it exists because tuning three coupled
  knobs one at a time finds a corner of the space rather than the answer.

The tests are the reason the numbers above can be trusted. Every single one of
them was wrong at some point while this was being built, and none of the
failures looked like failures: the pattern completed, the aeroplane trapped, and
the screenshots were fine.

---

## Deployment

**See [DEPLOY.md](DEPLOY.md)** for the whole story — what it costs to serve, why
Cloudflare Pages is free where the others are merely cheap, and how to hang it
off an existing site as a subdomain or under a path.

The short version: it is a static site. No server, no database, no build-time
secret, and no cross-origin isolation, WASM MIME types or SharedArrayBuffer any
more. Configs for Cloudflare Pages (`public/_headers`),
Netlify (`netlify.toml`) and Vercel (`vercel.json`) are all in the repo; pick
one and point it at the branch.

One thing that matters if you mount it anywhere other than the root of a domain:
every asset URL is relative to the document, deliberately. A root-absolute
`/models/f14-tomcat.glb` works fine until the trainer lives at `example.com/sim/`,
at which point the aeroplane 404s, the glTF loader's non-fatal fallback swallows
it, and you get the procedural airframe with no error and no clue why. `npm test`
checks for it.

---

## The aircraft model

`public/models/f14-tomcat.glb` is *"F-14 Tomcat - Fighter Jet - Free"* by
**bohmerang**, licensed **CC Attribution-NonCommercial-ShareAlike**. The credit
line on the screen is a condition of that licence — it shrinks to small print once
there has been time to read it, along the bottom edge on a phone, and is there the
whole time. Do not remove it while using the model.

It is **non-commercial**. If this ever needs to run commercially, KOG_THORNS'
*"Grumman F-14B Tomcat"* is plain CC BY 4.0 and is the B model besides; swap
the filename and the credit in `src/config/constants.js` and nothing else
changes.

The model is auto-fitted on load: scaled to a true 19.1 m length, yawed so the
nose faces −Z, and slid fore and aft until the design eye lands 28% back from
the nose. The fuselage axis is identified by **symmetry**, not by length,
because on an F-14 the span (19.55 m) is actually *longer* than the aeroplane
(19.10 m) and "longest axis wins" picks the wrong one about half the time.

---

## Layout

```
src/
  rails/          the aeroplane, flown for you
    legs.js         the CASE 1 as a sequence of legs, with the arithmetic
    RailsFlight.js  coordinated-turn integrator and leg sequencer
    aero.js         alpha solved from lift, calibrated against the JSBSim XML
    air.js          light turbulence and the burble, deterministic
  procedures/     the instructor
    steps.js        the twenty items
    ProcedureTrainer.js  arming, gating, the hold, the debrief
    PilotControls.js     what you can change, and how long it takes
  input/
    DcsKeymap.js    DCS default bindings, matched with exact modifiers
    TouchControls.js  on-screen controls, labelled with the keys they stand for
    MouseLook.js      mouse look, and pinch to zoom
  world/
    Carrier.js      ship kinematics and the deck-frame geometry
    deckSpots.js    where the parked jets go, and the foul-line check
    carrierLayout.js  island, catapults, elevators, crane, and where the deck cameras stand
    deckOutline.js  the flight deck as a polygon — "is this point on the ship"
    taskGroup.js    the screen: plane guard and cruiser
    cloudField.js   where the weather is, with no three.js attached
  scene/            Three.js: aircraft, carrier, ocean, sky, cameras
    Atmosphere.js   the sky, clouds and haze, and the light everything else is lit by
    SkyDome.js      the sky as you see it
    Ocean.js        the water; OceanWaves.js is the swell, Wake.js what ships do to it
    SunShadows.js   sun shadows at several scales at once
    PostPipeline.js the lens: bloom and the film curve in FilmCurve.js
    FrameGovernor.js  gives up detail before it gives up frame rate
    AirframeRig.js  hinges for the downloaded model: gear, flaps, sweep, hook
    AirframeMaterial.js  its paint; Aircrew.js the two in it
    AircraftEffects.js   vapour, burners and lamps
    headLag.js      the pilot's head, which is not bolted to the airframe
    viewControl.js  per-view look state, drag, zoom and near plane
    hullDetect.js   which parts of a downloaded model you see through
    stateVariants.js  gear up / gear down, read from the model's node names
    EscortModel.js  the escorts
    ship/           hull, island, deck fittings, crew, lamps and steel, built in feet
  cockpit/          the F-14B's front cockpit
    pitLayout.js    where every face, frame and light is
    frontPanels.js  instrument panels, centre stack, knee panels, vertical consoles
    consoles.js     the side consoles and the levers on them
    shell.js        tub, coaming, windscreen frame, canopy, seat, stick
    instruments.js  what every needle, tape and lamp reads
    displays.js     the VDI and the HSD
  hud/
    HUD.js          the windscreen HUD, the overlay of the outside views, the ball
    combiner.js     where the HUD is, what trims it, where each symbol goes
    strokeFont.js   the lettering of a display that draws with a beam
    cockpitProbe.js   finds the crew stations in a downloaded model
  ui/Guidance.js    the card, the checklist, the phase strip, the debrief
  fdm/data/         the JSBSim aircraft XML, kept as the aerodynamic source
```
