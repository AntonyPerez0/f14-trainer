# Drop-in models

## The F-14 airframe

`AIRFRAME_MODEL` in `src/config/constants.js` is already pointed at
`/models/f14-tomcat.glb`. Put a file there and it replaces the procedural jet.

### Getting the model

Configured for **"F-14 Tomcat - Fighter Jet - Free" by bohmerang** on Sketchfab
(43.2k triangles):

<https://sketchfab.com/3d-models/f-14-tomcat-fighter-jet-free-497f77c311b5411d9b567d8707a81c33>

1. Sign in to Sketchfab (a free account is enough to download).
2. **Download 3D Model → GLB, the 7 MB / 1k-texture option.**

   The dialog offers five things. Take the small GLB:

   | Option | Verdict |
   | --- | --- |
   | `.blend` 81 MB | Blender source. Needs exporting first. No. |
   | `.usdz` 5 MB | Apple AR format. No loader here. No. |
   | `.gltf` 37 MB | Manifest plus a folder of separate textures — more requests, more to go missing. |
   | `.glb` 39 MB, 4k | Single file, but 4k maps cost ~16x the GPU texture memory for detail that is sub-pixel at the ranges this model is viewed from. |
   | **`.glb` 7 MB, 1k** | **This one.** Self-contained, and 1k is ample for a 43k-triangle model seen from the cockpit or from a chase camera. |

   Swap to the 4k file later if you want close-up orbit shots; only the
   filename changes.
3. Rename it `f14-tomcat.glb` and put it in this directory.
4. Restart the dev server.

### LICENCE — read this before deploying

That model is **CC Attribution-NonCommercial-ShareAlike**, and the author
states plainly: *"Can't be used in any commercial work, only for personal
use!"* So:

- Attribution is compulsory. The credit line in `AIRFRAME_MODEL.credit` is
  rendered in the bottom-left corner of the screen for exactly this reason.
  Leave it there.
- **NonCommercial**: if this is ever going to be a paid or ad-supported product,
  this model may not be used.
- **ShareAlike**: derivative works may carry an obligation to be licensed
  alike. Worth reading if you distribute a modified model.

If the deployment becomes commercial, **KOG_THORNS' "Grumman F-14B Tomcat"** is
plain CC BY 4.0 (commercial use permitted with credit) and is the B model,
which is the exact variant this flight model represents:

<https://sketchfab.com/3d-models/grumman-f-14b-tomcat-50285312fae748b3811b9cb7804cab29>

Swap the filename and the `credit` string. Nothing else changes.

None of this is legal advice — check the licence yourself before you ship.

### Alignment is automatic

`AIRFRAME_MODEL.autoFit` is on, so you do not have to tune scale, rotation or
offset. On load the model is measured and:

- the fuselage axis is identified **by symmetry** — an aircraft is mirror
  symmetric about its centreline, so the span axis has near-zero skew while the
  length axis is strongly skewed. Picking "the longest axis" would be a coin
  toss on an F-14, whose 19.55 m span and 19.10 m length differ by 3%
- the nose end is identified by which end is *shorter* vertically (the other
  one has the fins on it)
- the model is yawed so the nose points along **-Z**, which is what the flight
  dynamics assumes. Get this wrong and the aircraft *flies* sideways rather
  than merely looking wrong
- it is scaled so the length is a true 19.1 m, and placed with its nose on the
  same datum the procedural model uses

The console reports what it decided, including where the pilot's eye ends up as
a percentage back from the nose. On a real F-14 that is about 28%. If it reads
much less you are inside the radome; much more and you are sitting on the
engines. Adjust `noseZ`, or nudge with `nudge: [x, y, z]`.

Set `autoFit: false` to place it by hand with `gltfScale`, `gltfOffset` and
`gltfRotationDeg` instead.

### What you lose

A static glTF has no pivots, so the swing wings, gear, hook and control
surfaces stop animating. The physics, the cameras and the LSO grading are
untouched — the design eye and the hook point are computed analytically and
never lived in the scene graph, so swapping the artwork cannot move what the
ball and the wires are measured from.

## The cockpit

Same mechanism, via `COCKPIT.gltfUrl`:

```js
export const COCKPIT = {
  style: 'minimal',
  gltfUrl: '/models/f14-cockpit.glb',
  gltfOffset: [0, 0, 0],
  gltfScale: 1,
}
```

There is no auto-fit for cockpits — line the model's pilot eye up with the
design eye at `(0, 1.02, -7.05)` metres in the aircraft's local frame. That is
the point the ball, the glideslope and the grading are all measured from, and
it does not move when you swap the cockpit.

---

## Included file

`f14-tomcat.glb` in this directory is bohmerang's model, verified against this
project's auto-fit. Measured directly from the mesh:

```
raw bounding box   X 191.54   Y 55.65   Z 195.49  (model units)
fuselage axis      X   (skew 0.044 against Z's 0.008 — Z is the symmetric one)
nose               at +X, because the -X end is twice as tall: the fins
yaw correction     +90 deg
scale              x0.09972  ->  length 19.10 m, span 19.49 m
design eye         28.0% back from the nose — in the cockpit
```

The span coming out at **19.49 m against a real F-14's 19.55 m** is the useful
check: it is derived independently of the scaling (which is set from length),
so the two agreeing to 0.3% means the axis identification and the scale are
both right.

Note the trap this model walks straight into: its **span is longer than its
length** (195.49 vs 191.54 units). A "longest axis is the fuselage" heuristic
picks the wrong one and the aircraft flies sideways. The symmetry test gets it
right because the Z extent is exactly -97.746 to +97.746 — the giveaway that it
is the mirror axis.
