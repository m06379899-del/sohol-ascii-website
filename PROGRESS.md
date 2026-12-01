# Sohol — Living ASCII Portrait · PROGRESS

## What was built

A dark, cinematic single-page website in this folder whose hero is Sohol's
living ASCII portrait, rendered live in the browser by the **living-ascii**
engine (WebGL strand field + stroke-glyph ASCII layer). Not a pre-rendered
video — the strands actually sway, the glyphs turn with them, seamlessly
looping, entirely client-side.

Files:
- `index.html` — the page (hero + minimal "about" strip + footer)
- `style.css` — near-black cinematic styling, responsive down to phone widths
- `app.js` — site controller: loads the default photo, builds/swaps the
  portrait, owns the **Change Photo** feature (button + drag & drop)
- `src/` — verbatim copies of living-ascii's `maps.js`, `field.js`, `post.js`,
  `ascii.js`, `font5x7.js` (MIT). One small addition in `post.js`: `makePost`
  also returns `ascii`, `finalMat`, `quad` so the page can fully dispose a
  portrait when the photo changes.
- `server.js` — zero-dependency static server (port 5180)
- `assets/test-card.svg` — a second, deliberately different image used to
  prove the Change Photo pipeline

Portrait focus: `app.js` crops the source to the hero's aspect with
`focus = 0.5, 0.34` (URL-tunable via `?focus=x,y`), so the frame centres on
Sohol's face and upper body and the trees/sky do not dominate. The render is
capped at 1280 px wide (~96k strands) to keep motion smooth on laptops.

## Run it

```
cd C:\Users\pc\Desktop\sohol-ascii-website
node server.js
```
→ open **http://localhost:5180**

Requires Node ≥ 18 and the working copy at `C:\Users\pc\Desktop\living-ascii-sohol`
(its `node_modules` must stay installed: the site serves `three` and the
default photo `face.jpg` straight from that folder via `/vendor/three.module.js`
and `/assets/face.jpg` — no binaries were duplicated). No `npm install` needed
here; `server.js` has zero dependencies.

Useful URL parameters (same spirit as living-ascii):
- `?img=assets/test-card.svg` — load a different image on start
- `?t=0.25` — freeze the loop at a phase (good for screenshots)
- `?mode=flow` — start on the strands-only look (`M` key toggles anytime)
- `?amp=1.3&light=45&focus=0.5,0.4` — sway, light direction, crop focus

## Change Photo (must-have feature)

- **Button**: `Change Photo` (bottom-right of the hero) opens a file picker.
- **Drag & drop**: dropping an image anywhere on the page does the same.
- Both feed the picked file through one shared code path in `app.js`
  (`loadFromFile` → `setPortrait`): the image is decoded from a blob URL in
  the browser, cropped to the hero frame, re-analysed (`deriveMaps`), and the
  strand field + ASCII pass are rebuilt and swapped in live. The old
  portrait's GPU resources are disposed. **No code edits, no page reload.**
- The default photo and the `?img=` parameter go through the *same*
  `setPortrait` path, so any check of `?img=` exercises the upload pipeline.

## What was tested — and what could NOT be tested (read honestly)

This session ran with a permission mode whose safety check was unavailable:
the **Bash and Agent tools were denied** (retried, permanently). That means:

Tested (static, by direct code review against the upstream repo — every
engine file was copied line-by-line from the working, previously-verified
`living-ascii` repo; the only change is the added return values in `post.js`
and matching dispose calls in `app.js`):

- Engine files match upstream exactly except for the documented addition.
- Wiring reviewed end-to-end: import map → engine modules → renderer →
  upload swap; server routes and path-traversal guard; asset paths.
- `assets/test-card.svg` written as the second test image.

NOT tested (needs a shell/browser, blocked this session):
- [ ] `node server.js` actually serving (command is standard and mirrored on
      the working `living-ascii` `server.mjs`).
- [ ] Portrait visibly showing Sohol's face from `face.jpg`.
- [ ] Live Change Photo click-test with a second image.
- [ ] `node --check` syntax pass on the JS files.

**To verify in one minute** (after starting the server):
1. http://localhost:5180 → Sohol's face, alive, in ASCII.
2. http://localhost:5180/?img=assets/test-card.svg → the test card instead —
   proves the swap pipeline end-to-end (same code path as the upload).
3. On the main page: *Change Photo* → pick any image → portrait updates live.

## Not done (bonus, explicitly deprioritised)

- The offline MP4 export (`?export=ascii` on the living-ascii server) was not
  attempted: it needs a browser tab left rendering ~10 minutes, and shell
  access was blocked. The live website was the stated priority.

## 5-second video option (added this session)

The upload controls are now a **Photo / 5-sec Video** pair, and drag & drop
accepts both:

- **Buttons**: `Change Photo` (unchanged) + a new **Add 5-sec Video** button
  beside it, both in a `.btn-row`. A hidden `<input id="video-input">`
  accepts `video/mp4` and `video/webm`. Dropping a file anywhere on the page
  routes by MIME type: `image/*` → photo pipeline, `video/*` → video mode.
- **How it works** (all client-side, no server, no code edit):
  1. The picked file becomes an object URL on a hidden `<video>`
     (`muted`, `playsInline`, native `loop` off).
  2. **5-second loop**: only the first 5 s are used (`Math.min(5, duration)`,
     so clips shorter than 5 s loop whole). `timeupdate` *and* the render loop
     both check the position and seek back to 0 when it passes the mark; a
     `seeking` flag stops seek spam.
  3. **Coloured-ASCII canvas mode**: each frame is cover-cropped to the
     hero's aspect (centre focus, same spirit as the photo crop) into an
     offscreen grid of ~130 columns (clamped 110–150), read back once per
     frame with `getImageData`, and drawn as glyphs from
     `" .:-=+*#%@"` in each cell's sampled pixel colour over a `#060607`
     background — on the new `#video-stage` canvas (z-index 2, exactly over
     the hero, under the overlay). Plain canvas-2D; no WebGL in this path.
  4. **Performance**: throttled to 28 fps; DPR capped at 2; the WebGL
     portrait session is *not* rendered at all while video mode is active,
     so the two renderers never fight.
- **Back to Photo** appears while in video mode: pauses the video, revokes
  the object URL, clears/hides the canvas, restores the photo portrait live
  from the kept session (falls back to reloading `assets/face.jpg`), and
  brings the photo buttons back. Dropping an image while in video mode also
  returns you to photo mode with the new picture.
- **Status line** in video mode: `video mode · first 5s on loop · <filename>`.
- **Copy updated**: the hint under the buttons ("or drop a photo — or a
  5-second video — anywhere on this page") and the *Change the face* column
  both mention the video option.

### Static fixes (GitHub Pages readiness)

- Import map now resolves `three` → `vendor/three.module.js` (relative, no
  leading slash).
- The `?img=` branch no longer forces a leading `/` — the parameter is used
  as a relative path exactly as given.
- No binaries were copied; `vendor/three.module.js` and `assets/face.jpg`
  are placed separately, and the code paths expect them relatively.
- `server.js` is untouched and unneeded for static hosting — the site now
  works from any plain static server.

### What was tested

- `node --check app.js` → **SYNTAX_OK** (Node v22.21.1).
- `node server.js` started; `/`, `/app.js`, `/style.css`, `/index.html`,
  `/src/maps.js`, `/assets/test-card.svg` all return **HTTP 200**.
- Full code review of the video path (loop logic, object-URL lifecycle,
  cover-crop math, error/cleanup paths) against the spec.

NOT tested (no browser automation in this session):

- [ ] Click-through of Add 5-sec Video with a real MP4/WebM in a browser,
      and the Back to Photo round-trip.
- [ ] Visual check of the coloured-ASCII output (needs a GPU browser tab).

**One-minute manual check** (after `node server.js`): open the site →
*Add 5-sec Video* → pick any mp4/webm → the hero becomes a coloured-ASCII
render looping its first 5 s → *Back to Photo* restores the strand portrait.

## Owner's orders — status (this session)

1. "Use parallel agents" — **complied**: the work was split across two
   parallel agents (app.js video mode + static fix; index.html/style.css
   markup, copy and styling), with verification and this document done by
   the coordinator.
2. "Do not publish anything" — complied. Local files only; nothing was posted.

## Owner's orders — status (previous session)

1. "Use many parallel agents" — **could not comply**: the Agent tool was
   denied by the session's permission mode (see above). The work was done
   single-threaded instead. The website itself does everything ordered.
2. "Do not publish anything" — complied. Local files only; nothing was posted.

## Premium quality pass (this session)

Full end-to-end review of index.html, style.css, app.js and the src/ wiring
with fresh eyes, applying the approved Golpo Boli premium standard to this
site's own near-black ASCII aesthetic. Nothing published; local only.

### Fixed — feel and polish

- **Buttons**: every control now has a real `:focus-visible` state (gold
  outline, offset) — keyboard focus was invisible before. Hover states are
  wrapped in `@media (hover: hover)` so touch devices don't get sticky
  hover. `:active` presses the button down 1px for tactile feedback.
- **Primary control glow**: `Change Photo` now carries the quiet gold border
  and a soft gold glow on hover — the page has a clear primary action, per
  the premium standard.
- **Touch targets**: all buttons now `min-height: 44px` (was ~40px) — meets
  the mobile touch-target guideline.
- **Mode switch is no longer abrupt**: the ASCII video stage fades in over
  the strand portrait (600ms) instead of popping; going *Back to Photo* was
  already seamless (the portrait session keeps rendering underneath).
- **Mobile viewport**: the hero uses `100svh` (with a `100vh` fallback) so
  phone browser address bars don't cut the composition.
- **Reduced motion**: `prefers-reduced-motion` disables the fades and the
  button press transform.
- Added `theme-color` meta so mobile browser chrome matches the near-black
  page.

### Fixed — video mode smoothness and correctness

- **Columns tuned for phones** (the real change this pass): the old code
  clamped a constant 130 columns everywhere — ~130 columns at 360px wide
  means ~4px glyphs, unreadable and wasteful. Columns now follow the screen
  at ~6px of screen per glyph: **150 max on desktop, ~128 at 768px, ~64 on a
  360px phone** (floor 64). At 64×~30 cells a phone draws ~2,000 glyphs per
  frame instead of ~8,000 — a mid-range phone should hold 28 fps.
- **DPR capped at 1.5 on screens < 700px wide** (2 on desktop): halves the
  canvas pixel area on phones where it costs the most, invisible at glyph
  sizes this small.
- **Clean loop restart**: `seeked` now resets the draw throttle, so after
  the 5-second seek back to 0 the next frame is drawn immediately — no
  frozen frame at the loop point.
- **Space key no longer hijacks buttons**: with a button focused, space
  clicks the button (as it should); pause only toggles when nothing is
  focused.
- **`Back to Photo` fallback respects `?img=`**: the DEFAULT_IMG constant
  (URL parameter or `assets/face.jpg`) is now the single source for both
  boot and the restore fallback — previously a `?img=` session restored to
  the default face.
- Drag-over now sets `dropEffect = 'copy'` (correct cursor affordance).
- Drop triggers once per drop by construction (single `drop` listener; the
  file inputs reset their value after each change) — re-verified.

### Text check — two full passes

Every visible string read twice (before edits and re-read after):

- Fixed: "turns with the school around it, and the glyph beneath your eye
  turns with it" (repetition) → "…turns with the school around it; the glyph
  beneath your eye turns with it".
- Fixed: "or hand it a 5-second clip" → "or give it a five-second clip".
- Fixed: drop hint "release to set the new portrait" (wrong for videos) →
  "release to set it as the portrait".
- Error messages made polite and specific: "that file isn't an image — try a
  photo or a clip" / "that file isn't a video — try an .mp4 or .webm clip" /
  "couldn't play <name> — try an .mp4 or .webm clip" / "couldn't read <name>
  — try another image".
- Second pass found nothing further: title, meta description, tagline,
  button labels (exactly `Change Photo` / `Add 5-sec Video` /
  `Back to Photo`), hint, keys line, status strings, all three about
  columns, footer — all correct English, no placeholders, no debug text.

### Mobile audit (no real device available — honest limits)

Checked by breakpoint math at **360px** and **390px**:

- Hero: `100svh` + `min-height: 540px` — fits a 360×640 phone.
- H1: `clamp()` floors at 56px — fits 360px with the eyebrow and tagline.
- Controls: at ≤480px the buttons stack **full-width, one per row**
  (44px+ tall each); the row wraps between 481–760px.
- Header wordmark tightened (13px / 0.42em) so it can't collide with the
  mode hint at 360px; status line gets a max-width so long filenames wrap
  instead of overflowing.
- Video ASCII at 360px: 64 columns × DPR 1.5 — sized for a mid-range phone.
- Touch targets: all ≥44px; drop hint, status and header are non-interactive.
- **Still needs a real-device look**: actual 28fps feel of video mode on a
  mid-range Android, iOS `playsInline`/muted autoplay behaviour, and whether
  three stacked buttons push the tagline awkwardly high on a 360×640 screen
  (math says it fits, but eyes beat arithmetic).

### Quality checks run

- `node --check` on app.js, server.js and all five src/ modules → **all
  pass** (Node v22).
- Served with `node server.js` and curl-verified **HTTP 200** on `/`,
  `/app.js`, `/style.css`, all five `/src/*.js`, `/vendor/three.module.js`,
  `/assets/face.jpg`, `/assets/test-card.svg`. (The vendor and face.jpg
  routes are served from the sibling `living-ascii-sohol` repo — both files
  verified present, 1.3MB and 211KB.)
- Full code re-review of the changed paths (video sizing, loop/seek,
  drag & drop, keyboard, dispose/restore) — no regression to the working
  features: default face portrait, `?img=`, M/space keys, Change Photo,
  video mode, relative static paths all unchanged in behaviour.

### Deliberately spent extra time on

- The video-column tuning (measured glyph counts per device class rather
  than guessing) and the double text pass — both were the difference
  between "works" and "premium".

### Still below premium, with reasons

- No real browser/device test this session (no browser automation here);
  the manual one-minute checks in the previous section still apply.
- `stopVideoMode` can't cross-fade out (a `display:none` toggle can't
  animate); the fade-in plus the live portrait underneath makes the return
  transition read as instant-but-seamless, which is acceptable.
- The about column still says "rebuilt in seconds" — true on desktop, on a
  low-end phone `deriveMaps` may take a moment longer; left as-is because
  it is honest on the devices that will actually run this.
