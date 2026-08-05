# Publishing this, and hanging it off sortieprep.com

The trainer is a **static site**. There is no server, no database, no API and no
build-time secret — `npm run build` produces a folder of files and any host that
can serve files can serve it. That is worth stating plainly because it is what
makes the hosting question almost free: the only thing being bought is
bandwidth, and one host does not charge for it.

## What it costs to serve

A cold visit downloads about **9 MB**, and 7.8 of that is the aeroplane:

| | size | notes |
| --- | --- | --- |
| `f14-tomcat.glb` | 7.8 MB | cached for a year, so it is a *first*-visit cost |
| JS (three.js + the trainer) | ~800 KB | content-hashed, cached for a year |
| everything else | tiny | one HTML file, no images, no fonts |

So a host's bandwidth allowance divided by 9 MB is roughly how many
**first-time** visitors it covers per month. Returning visitors cost almost
nothing.

## Where to put it

**Cloudflare Pages. It is free and it stays free.**

Static asset requests on Pages are explicitly "free and unlimited" — there is no
bandwidth meter to run out of, which is the one number that matters here. The
free plan also gives 500 builds a month, a 25 MiB per-file ceiling (the model is
7.8), and 100 custom domains.

The alternatives, and why they lose:

| host | free allowance | what it means here | verdict |
| --- | --- | --- | --- |
| **Cloudflare Pages** | unmetered static bandwidth | no ceiling | **use this** |
| GitHub Pages | 100 GB/mo soft | ~11,000 first visits | fine, but a soft limit you can trip |
| Vercel Hobby | 100 GB/mo | ~11,000 first visits | also **non-commercial only** — see below |
| Netlify Free | 300 credits/mo | 15 credits per production deploy, so ~20 deploys | the deploy budget bites before the bandwidth does |

All four are $0. Cloudflare is the one that has no number to grow into.

> **If sortieprep.com ever starts charging for anything** — subscriptions, a
> shop, ads, even a donate button — two things change. Vercel's Hobby plan and
> GitHub Pages both forbid commercial use in their terms, so those two are out.
> And the F-14 model is licensed **CC BY-NC-SA**: *non-commercial*. Swapping it
> is a two-line change (see `AIRFRAME_MODEL` in `src/config/constants.js`) to
> KOG_THORNS' "Grumman F-14B Tomcat", which is plain CC BY 4.0 and is the B
> model besides. Do it before the money starts, not after.

## Putting it live

Assuming the code is in a Git repo:

1. **Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git.**
2. Build command `npm run build`, output directory `dist`, framework preset
   Vite. Nothing else needs setting — `public/_headers` and `public/_redirects`
   are already in the repo and Pages reads both.
3. It deploys to `something.pages.dev`. Check it works there first.

## Hanging it off sortieprep.com

Two shapes. This repo supports both; they differ in what they cost you.

### A subdomain — `sim.sortieprep.com`

The simple one, and the right default.

1. In the Pages project: **Custom domains → Set up a domain →
   `sim.sortieprep.com`**.
2. If sortieprep.com's DNS is already at Cloudflare, that is the whole job — it
   writes the record itself. If not, add a `CNAME` from `sim` to the
   `*.pages.dev` hostname at whoever runs your DNS.

Nothing on the main site is touched and nothing you do to the trainer can take
the main site down. TLS is automatic.

The one real cost: a subdomain is a **separate origin**, so it cannot see the
main site's login cookies. If the trainer never needs to know who is using it,
this does not matter at all.

### A path — `sortieprep.com/sim/`

Same origin, so it shares cookies, counts as one site to analytics, and keeps
all the SEO on one domain. The price is a proxy rule on whatever serves the main
site:

```
# Netlify (netlify.toml on the MAIN site)
[[redirects]]
  from = "/sim/*"
  to = "https://YOUR-PROJECT.pages.dev/:splat"
  status = 200
  force = true

# Vercel (vercel.json on the MAIN site)
{ "rewrites": [{ "source": "/sim/:path*", "destination": "https://YOUR-PROJECT.pages.dev/:path*" }] }

# nginx
location /sim/ { proxy_pass https://YOUR-PROJECT.pages.dev/; }
```

**Keep the trailing slash.** `/sim` must redirect to `/sim/`. Every asset in the
build is addressed relative to the document, so at `/sim` the browser thinks the
document lives in the root and fetches the aeroplane from `/models/...`. The
glTF loader is deliberately non-fatal, so that 404 is swallowed and you get the
blocky procedural airframe with no error and no clue why. `npm test` has a check
that keeps the URLs relative; nothing can check your proxy for you.

### Embedding it in a lesson page

Either of the above, then:

```html
<iframe src="https://sim.sortieprep.com/" style="width:100%;aspect-ratio:16/9;border:0"
        allow="fullscreen" title="F-14B CASE 1 trainer"></iframe>
```

The trainer captures keys only when it has focus, so it will not steal the
arrow keys from the page around it until the visitor clicks into it.

## Mobile

It works on a phone: on-screen controls labelled with their DCS keys, a cheaper
rendering tier, pinch to zoom, and a layout that fits a handset in landscape.
See the README for what that involved.

Two things that matter specifically for hosting it:

**The 7.8 MB model is a mobile-data download.** On a good 4G connection that is
about four seconds before anything appears; on a poor one it is thirty. See
below — this is the single highest-value change left, and it matters far more on
a phone than on a desktop.

**Cloudflare Pages serves it from the nearest edge**, which is most of what
makes a large asset tolerable on mobile. It is another reason to prefer it over
a host that serves from one region.

**If the controls do not appear on a device**, add `?touch=1` to the URL — that
forces them on, and it works on the deployed site with no rebuild. `?touch=0`
forces them off. The browser console also prints one line at boot saying what
was detected: tier, whether it went down the touch path, pixel ratio and core
count.

## Worth doing before it gets traffic

**Compress the model.** 7.8 MB of glTF is the whole download, and it is
uncompressed triangle soup. `gltf-transform optimize` with Draco or meshopt
typically takes a model like this to well under a megabyte:

```
npx @gltf-transform/cli optimize public/models/f14-tomcat.glb public/models/f14-tomcat.glb \
  --compress draco --texture-compress webp
```

Three.js needs its `DRACOLoader` wired up to read it back, which is a small
change in `src/scene/ModelOverrides.js`. Worth it: it turns a five second first
load on a phone into well under one, and load time is the thing that actually
loses visitors — not the bandwidth bill, which is zero either way.
