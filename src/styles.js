/**
 * Styles for <vinyl-player>.
 *
 * Everything lives inside a shadow root, so these selectors can stay short and
 * cannot leak into (or be broken by) the host page's CSS.
 *
 * GEOMETRY NOTE
 * -------------
 * All turntable parts are positioned inside `.frame`, a *square* coordinate
 * space whose side length equals the plinth width. Using one square frame means
 * a percentage means the same physical distance horizontally and vertically,
 * which is what makes the tonearm rotation angles below correct at every size.
 *
 * Within that frame (units = % of frame side):
 *   platter centre .......... (35, 36), record radius 29, groove band 12 -> 27
 *   tonearm pivot ........... (85, 26)
 *   pivot -> spindle ........ 51.0
 *   effective arm length .... 53.0  (the usual ~1.035 overhang ratio)
 *
 * Solving the pivot/stylus triangle for a stylus sitting `r` from the spindle
 * gives the arm angles baked into `--arm-*` below: the lead-in groove (r=27)
 * needs -41.3deg and the run-out groove (r=12) needs -24.4deg. So the arm
 * sweeps *up* toward 0 as a side plays, exactly like a real one.
 *
 * At the rest angle (-62deg) the headshell sits at (60, 73) — clear of the
 * record, whose lowest point is y=65 — and the arm's centre line passes 39
 * units from the spindle, so a parked arm never crosses the disc.
 */
export const styles = /* css */ `
:host {
  /* ---- Theming surface: override any of these from the host page ---- */
  --pp-bg:        #100e0c;
  --pp-panel:     #191714;
  --pp-line:      #2c2823;
  --pp-text:      #ece6dc;
  --pp-muted:     #8f8578;
  --pp-accent:    #d8873f;
  --pp-plinth-1:  #2a2521;
  --pp-plinth-2:  #14110f;
  --pp-vinyl-1:   #1a1a1c;
  --pp-vinyl-2:   #08080a;
  --pp-radius:    14px;
  /* How far to zoom into the artwork for the record label. Set to 1 when a
     track supplies its own purpose-made 'label' image. */
  --pp-label-zoom: 1.9;
  --pp-font:      ui-sans-serif, system-ui, -apple-system, "Segoe UI", Inter, Helvetica, Arial, sans-serif;

  /* ---- Tonearm angles (see geometry note above) ---- */
  --arm-rest:  -62deg;   /* parked on the armrest        */
  --arm-start: -41.3deg; /* stylus in the lead-in groove */
  --arm-end:   -24.4deg; /* stylus in the run-out groove */
  --arm-angle: var(--arm-rest);

  /* ---- Live state, driven from JS ---- */
  --lift: 0;             /* 0 = stylus down, 1 = cued/lifted */

  display: block;
  color: var(--pp-text);
  font-family: var(--pp-font);
  -webkit-font-smoothing: antialiased;
  container-type: inline-size;
}

:host([hidden]) { display: none; }

*, *::before, *::after { box-sizing: border-box; }

.pp {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
  gap: clamp(20px, 4cqi, 48px);
  align-items: start;
  padding: clamp(16px, 3cqi, 32px);
  background: var(--pp-bg);
  border: 1px solid var(--pp-line);
  border-radius: var(--pp-radius);
}

/* Single column once there isn't room for deck + shelf side by side. */
@container (max-width: 720px) {
  .pp { grid-template-columns: minmax(0, 1fr); }
}

/* ==========================================================================
   Turntable
   ========================================================================== */

.deck {
  position: relative;
  width: 100%;
  /* Plinth is 82% as tall as it is wide — deep enough that the parked tonearm
     (headshell at y=73) stays on the plinth. The square frame overhangs below
     it, but nothing is drawn down there and it is pointer-transparent. */
  aspect-ratio: 1 / 0.82;
}

.plinth {
  position: absolute;
  inset: 0;
  border-radius: calc(var(--pp-radius) + 4px);
  background:
    linear-gradient(148deg, var(--pp-plinth-1) 0%, var(--pp-plinth-2) 72%),
    var(--pp-plinth-2);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.07),
    inset 0 -1px 0 rgba(0, 0, 0, 0.6),
    0 24px 48px -24px rgba(0, 0, 0, 0.9);
}

/* Square coordinate frame — the reason the arm maths works.
   It clips, because .tonearm is a full-square box rotated about a point near
   its corner: every visible arm part stays well inside the square, but the
   rotated *box* sweeps far outside it and would otherwise scroll the page
   sideways on narrow screens. */
.frame {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  aspect-ratio: 1;
  pointer-events: none;
  overflow: hidden;
}

/* ---- Platter ------------------------------------------------------------ */

.platter {
  position: absolute;
  left: 6%;    /* centre (35, 36), radius 29 */
  top: 7%;
  width: 58%;
  aspect-ratio: 1;
  border-radius: 50%;
  background:
    radial-gradient(circle at 50% 50%, #2a2622 0 62%, #201d1a 62% 100%);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.05),
    inset 0 6px 18px rgba(0, 0, 0, 0.75),
    0 2px 0 rgba(255, 255, 255, 0.03);
}

/* The record itself. Sized to the platter and spun by JS. */
.disc {
  position: absolute;
  inset: 1.5%;
  border-radius: 50%;
  opacity: 0;
  transition: opacity 160ms linear;
  will-change: transform;
}

.disc[data-loaded="true"] { opacity: 1; }

/* Fixed highlight that does NOT rotate with the record, so the record reads as
   spinning underneath a light source rather than carrying its own glare. */
.sheen {
  position: absolute;
  inset: 1.5%;
  border-radius: 50%;
  pointer-events: none;
  opacity: 0;
  transition: opacity 200ms linear;
  background:
    conic-gradient(from 205deg at 50% 50%,
      rgba(255, 255, 255, 0.00) 0deg,
      rgba(255, 255, 255, 0.10) 26deg,
      rgba(255, 255, 255, 0.00) 62deg,
      rgba(255, 255, 255, 0.00) 180deg,
      rgba(255, 255, 255, 0.07) 210deg,
      rgba(255, 255, 255, 0.00) 250deg);
  mix-blend-mode: screen;
}

.disc[data-loaded="true"] ~ .sheen { opacity: 1; }

.spindle {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 2.4%;
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: linear-gradient(145deg, #d9d4cc, #6f6a63);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.55), 0 1px 3px rgba(0, 0, 0, 0.6);
}

/* ---- The vinyl graphic (shared by platter + flying record) --------------- */

.vinyl {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background:
    /* groove bands */
    repeating-radial-gradient(circle at 50% 50%,
      rgba(255, 255, 255, 0.055) 0 1px,
      rgba(0, 0, 0, 0.00) 1px 3px),
    /* land / lead-in / run-out shading */
    radial-gradient(circle at 50% 50%,
      #12100f 0 19%,
      #0d0c0b 19% 21%,
      var(--pp-vinyl-1) 21% 92%,
      var(--pp-vinyl-2) 92% 100%);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.06),
    0 6px 18px -6px rgba(0, 0, 0, 0.8);
}

.vinyl-label {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 38%;
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  overflow: hidden;
  background: #241f1b;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.5);
}

/* The label defaults to the sleeve art. Both are square, so object-fit alone
   would shrink the *whole* cover into the circle — title text and all — which
   reads as a tiny album cover rather than a record label. Zooming in crops to
   the middle of the artwork instead. Supply a dedicated 'label' image in the
   track and set --pp-label-zoom: 1 to show it whole. */
.vinyl-label img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transform: scale(var(--pp-label-zoom, 1.9));
}

/* Spindle hole punched through the label. */
.vinyl-hole {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 6%;
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: #050505;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12);
}

/* ---- Tonearm ------------------------------------------------------------ */

.tonearm {
  position: absolute;
  inset: 0;
  transform: rotate(var(--arm-angle));
  transform-origin: 85% 26%;   /* the pivot */
  transition: transform 900ms cubic-bezier(0.33, 0.02, 0.2, 1);
  pointer-events: none;
}

/* While a side plays, JS drives --arm-angle every frame; a long CSS transition
   would fight that, so tracking mode drops to a short smoothing transition. */
.tonearm[data-tracking="true"] { transition: transform 220ms linear; }

.arm-pivot {
  position: absolute;
  left: 85%;
  top: 26%;
  width: 7%;
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: linear-gradient(150deg, #4a443d, #221f1c);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 3px 8px rgba(0, 0, 0, 0.6);
}

/* Tube runs left from the pivot to the headshell (length 53% of the frame). */
.arm-tube {
  position: absolute;
  left: 32%;         /* 85 - 53 */
  top: 26%;
  width: 53%;
  height: 1.5%;
  transform: translateY(-50%);
  border-radius: 2px;
  background: linear-gradient(180deg, #cfc9c0, #8a847c 45%, #4d4843);
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.55);
}

/* Counterweight sits behind the pivot. */
.arm-weight {
  position: absolute;
  left: 92%;
  top: 26%;
  width: 8%;
  height: 5%;
  transform: translate(0, -50%);
  border-radius: 3px;
  background: linear-gradient(180deg, #3a3530, #171412);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 2px 6px rgba(0, 0, 0, 0.6);
}

.headshell {
  position: absolute;
  left: 32%;
  top: 26%;
  width: 8%;
  height: 4.2%;
  /* The lift raises the whole headshell a touch when cued. */
  transform: translate(-42%, calc(-50% - (var(--lift) * 1.6%)));
  transition: transform 260ms cubic-bezier(0.4, 0, 0.2, 1);
  border-radius: 2px 3px 3px 2px;
  background: linear-gradient(180deg, #3e3934, #1b1917);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 3px 7px rgba(0, 0, 0, 0.65);
}

.stylus {
  position: absolute;
  left: 14%;
  bottom: -46%;
  width: 10%;
  height: 52%;
  background: linear-gradient(180deg, #bdb6ac, #6d675f);
  clip-path: polygon(0 0, 100% 0, 62% 100%, 38% 100%);
}

/* Armrest the tonearm parks on. Like a real one it cradles the arm *tube*
   about 38 units out from the pivot, not the overhanging headshell, and it is
   rotated to lie along the parked arm. */
.armrest {
  position: absolute;
  left: 67.2%;
  top: 59.6%;
  width: 10%;
  height: 3.4%;
  transform: translate(-50%, -50%) rotate(-62deg);
  border-radius: 4px;
  background: linear-gradient(180deg, #4b443c, #221e1b);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 3px 7px rgba(0, 0, 0, 0.6);
}

/* ---- Plinth furniture --------------------------------------------------- */

/* Positioned against the plinth, not the square frame — the frame overhangs
   below the deck and would drop this into the transport panel. */
.badge {
  position: absolute;
  left: 6%;
  bottom: 4%;
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: clamp(9px, 1.5cqi, 11px);
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--pp-muted);
  pointer-events: none;
}

.badge b {
  color: var(--pp-accent);
  font-weight: 600;
  letter-spacing: 0.1em;
}

/* Strobe dots around the platter rim — a real turntable tell. */
.strobe {
  position: absolute;
  inset: -2.5%;
  border-radius: 50%;
  pointer-events: none;
  background: repeating-conic-gradient(from 0deg,
    rgba(216, 135, 63, 0.55) 0deg 1.1deg,
    rgba(0, 0, 0, 0) 1.1deg 5deg);
  -webkit-mask: radial-gradient(circle, transparent 0 96%, #000 96% 100%);
          mask: radial-gradient(circle, transparent 0 96%, #000 96% 100%);
  opacity: 0.45;
}

/* ==========================================================================
   Transport / now playing
   ========================================================================== */

.transport {
  margin-top: clamp(12px, 2cqi, 20px);
  padding: 14px 16px;
  background: var(--pp-panel);
  border: 1px solid var(--pp-line);
  border-radius: var(--pp-radius);
}

.np-title {
  font-size: clamp(14px, 2.4cqi, 17px);
  font-weight: 600;
  letter-spacing: -0.01em;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.np-meta {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--pp-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ---- Scrubber ----------------------------------------------------------- */

.scrub {
  position: relative;
  margin: 14px 0 10px;
  height: 18px;
  display: flex;
  align-items: center;
  cursor: pointer;
  touch-action: none;
}

.scrub[aria-disabled="true"] { cursor: default; opacity: 0.45; }

.scrub-track {
  position: relative;
  width: 100%;
  height: 4px;
  border-radius: 999px;
  background: #2a2620;
  overflow: hidden;
}

.scrub-buffered,
.scrub-played {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  border-radius: 999px;
}

.scrub-buffered { background: #3b352d; }
.scrub-played   { background: var(--pp-accent); }

.scrub-knob {
  position: absolute;
  top: 50%;
  width: 12px;
  height: 12px;
  margin-left: -6px;
  border-radius: 50%;
  background: var(--pp-text);
  transform: translateY(-50%) scale(0);
  transition: transform 140ms ease;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.7);
}

.scrub:hover .scrub-knob,
.scrub:focus-visible .scrub-knob,
.scrub[data-dragging="true"] .scrub-knob { transform: translateY(-50%) scale(1); }

.times {
  display: flex;
  justify-content: space-between;
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: var(--pp-muted);
  margin-top: -4px;
}

/* ---- Buttons ------------------------------------------------------------ */

.controls {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}

button {
  font: inherit;
  color: inherit;
  border: 1px solid var(--pp-line);
  background: #201d19;
  border-radius: 10px;
  padding: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease, transform 80ms ease;
}

button:hover:not(:disabled)  { background: #2a2620; border-color: #3a352d; }
button:active:not(:disabled) { transform: translateY(1px); }
button:disabled              { opacity: 0.35; cursor: default; }

button svg { width: 18px; height: 18px; display: block; fill: currentColor; }

.play {
  background: var(--pp-accent);
  border-color: var(--pp-accent);
  color: #17120c;
  padding: 10px;
}

.play:hover:not(:disabled) { background: #e59a52; border-color: #e59a52; }
.play svg { width: 20px; height: 20px; }

.spacer { flex: 1 1 auto; }

.toggle[aria-pressed="true"] {
  border-color: var(--pp-accent);
  color: var(--pp-accent);
}

/* Volume */
.vol {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.vol input[type="range"] {
  -webkit-appearance: none;
  appearance: none;
  width: 74px;
  min-width: 36px;
  flex: 0 1 74px;
  height: 18px;
  background: transparent;
  cursor: pointer;
}

.vol input[type="range"]::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 999px;
  background: #2a2620;
}
.vol input[type="range"]::-moz-range-track {
  height: 4px;
  border-radius: 999px;
  background: #2a2620;
}
.vol input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 12px;
  height: 12px;
  margin-top: -4px;
  border-radius: 50%;
  background: var(--pp-text);
  border: none;
}
.vol input[type="range"]::-moz-range-thumb {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--pp-text);
  border: none;
}

/* ==========================================================================
   Shelf of sleeves
   ========================================================================== */

.shelf-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.shelf-head h3 {
  margin: 0;
  font-size: 11px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--pp-muted);
  font-weight: 600;
}

.shelf {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(clamp(112px, 22cqi, 150px), 1fr));
  gap: clamp(10px, 1.6cqi, 18px);
  margin: 0;
  padding: 0;
  list-style: none;
}

.sleeve {
  position: relative;
  display: block;
  width: 100%;
  padding: 0;
  border: none;
  background: none;
  border-radius: 3px;
  cursor: pointer;
  text-align: left;
  /* The peeking record is drawn outside the sleeve's box. */
  overflow: visible;
}

/* These are <span>s inside a <button>; without display:block they stay inline,
   where aspect-ratio does not apply and the whole sleeve collapses to nothing. */
.sleeve-stack {
  display: block;
  position: relative;
  aspect-ratio: 1;
  border-radius: 3px;
}

/* Record poking out of the sleeve on hover. */
.sleeve-peek {
  display: block;
  position: absolute;
  inset: 3% 3% 3% 3%;
  border-radius: 50%;
  transform: translateX(0) rotate(0deg);
  transition: transform 420ms cubic-bezier(0.22, 0.8, 0.3, 1);
  z-index: 0;
}

.sleeve:hover .sleeve-peek,
.sleeve[data-next="true"] .sleeve-peek,
.sleeve:focus-visible .sleeve-peek { transform: translateX(26%) rotate(-4deg); }

.sleeve[data-state="deck"] .sleeve-peek { opacity: 0; transition: none; }

.sleeve-art {
  display: block;
  position: absolute;
  inset: 0;
  z-index: 1;
  border-radius: 3px;
  overflow: hidden;
  background: #1c1916;
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.06) inset,
    0 10px 22px -12px rgba(0, 0, 0, 0.95);
  transition: transform 300ms cubic-bezier(0.22, 0.8, 0.3, 1), box-shadow 300ms ease;
}

.sleeve-art img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

/* Spine shading so the square reads as a printed cardboard sleeve. */
.sleeve-art::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    linear-gradient(90deg, rgba(0, 0, 0, 0.42) 0, rgba(0, 0, 0, 0) 7%),
    linear-gradient(200deg, rgba(255, 255, 255, 0.10) 0, rgba(255, 255, 255, 0) 42%);
}

.sleeve:hover .sleeve-art,
.sleeve:focus-visible .sleeve-art { transform: translateY(-4px); }

.sleeve-meta {
  display: block;
  margin-top: 8px;
  min-width: 0;
}

.sleeve-title {
  display: block;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sleeve-sub {
  display: block;
  font-size: 11px;
  color: var(--pp-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The sleeve whose record is currently on the deck reads as empty. */
.sleeve[data-state="deck"] .sleeve-art {
  filter: saturate(0.25) brightness(0.5);
}

.sleeve[data-state="deck"] .sleeve-art::before {
  content: "ON THE DECK";
  position: absolute;
  inset: auto 0 0 0;
  z-index: 2;
  padding: 5px 6px;
  font-size: 9px;
  letter-spacing: 0.14em;
  text-align: center;
  color: var(--pp-accent);
  background: rgba(0, 0, 0, 0.6);
}

:where(button, .sleeve):focus-visible {
  outline: 2px solid var(--pp-accent);
  outline-offset: 3px;
}

/* ==========================================================================
   Flight layer — the record travelling from sleeve to platter
   ========================================================================== */

.flight {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  pointer-events: none;
  /* A record mid-flight must never add scrollbars to the host page. */
  overflow: hidden;
  /* Hidden from AT: it is pure decoration mid-transition. */
}

.flier {
  position: fixed;
  border-radius: 50%;
  will-change: transform;
}

.flier-sleeve {
  position: fixed;
  border-radius: 3px;
  overflow: hidden;
  box-shadow: 0 24px 50px -20px rgba(0, 0, 0, 0.95);
  will-change: transform;
}

.flier-sleeve img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

/* ==========================================================================
   Status / errors
   ========================================================================== */

.status {
  clear: both;
  overflow-wrap: anywhere;
  margin-top: 10px;
  font-size: 12px;
  color: var(--pp-muted);
  min-height: 1em;
}

.status[data-error="true"] { color: #e2725b; }

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}

/* ==========================================================================
   Reduced motion — keep the mechanism, drop the travel
   ========================================================================== */

@media (prefers-reduced-motion: reduce) {
  .tonearm,
  .headshell,
  .sleeve-art,
  .sleeve-peek { transition-duration: 1ms !important; }
  .strobe { display: none; }
}
`;
