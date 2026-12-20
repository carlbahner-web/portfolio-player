/**
 * Bundle the player into one self-contained HTML file for hosting as an
 * Artifact (or anywhere else that wants a single file).
 *
 *   node tools/build-artifact.mjs
 *
 * The published page can make no external requests at all, so this:
 *   - concatenates the three ES modules into one inline module script,
 *   - embeds the sleeve artwork as data: URIs,
 *   - and synthesises the demo audio in the browser at load rather than
 *     shipping WAV files, which keeps the page ~60KB instead of ~3MB.
 *
 * Nothing here touches src/ — the component is inlined verbatim apart from
 * having its import/export statements removed, so the hosted preview and the
 * real component can't drift.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/* ---- inline the modules ------------------------------------------------- */

/**
 * The HTML parser ends an inline script at the first `</script`, wherever it
 * appears — including inside a JS comment or string. vinyl-player.js documents
 * its own usage with a <script> tag in the header comment, which would truncate
 * the bundle mid-file. Splitting the sequence keeps the JS identical.
 */
const scriptSafe = (js) => js.replace(/<\/script/gi, '<\\/script');

const styles = scriptSafe(read('src/styles.js')
  .replace('export const styles', 'const styles'));

const crackle = scriptSafe(read('src/crackle.js')
  .replace('export class Crackle', 'class Crackle'));

const player = scriptSafe(read('src/vinyl-player.js')
  .replace(/^import\s.*$/gm, '')
  .replace('export class VinylPlayer', 'class VinylPlayer')
  .replace(/^export default VinylPlayer;$/m, ''));

/* ---- sleeve artwork as data: URIs --------------------------------------- */

const SLUGS = [
  ['northern-light', 'Northern Light', 'Mix & Master', '2024', 220.00, [0, 4, 7, 11]],
  ['dust-and-echo',  'Dust & Echo',    'Produced',     '2024', 174.61, [0, 3, 7, 10]],
  ['harbour-tape',   'Harbour Tape',   'Recorded & Mixed', '2023', 196.00, [0, 5, 7, 12]],
  ['slow-transit',   'Slow Transit',   'Mix',          '2023', 146.83, [0, 3, 7, 14]],
  ['paper-radio',    'Paper Radio',    'Master',       '2022', 261.63, [0, 4, 9, 12]],
  ['low-ceiling',    'Low Ceiling',    'Produced & Mixed', '2022', 130.81, [0, 7, 10, 15]],
];

const tracks = SLUGS.map(([slug, title, role, year, root, degrees]) => ({
  title,
  role,
  year,
  artist: 'Placeholder Session',
  sleeve: 'data:image/svg+xml;base64,' +
    Buffer.from(read(`assets/sleeves/${slug}.svg`), 'utf8').toString('base64'),
  tone: { root, degrees },
}));

/* ---- the page ----------------------------------------------------------- */

// The page is an Artifact fragment, so it has no <html> of its own to say its language. A lone <html lang> start tag
// carries it: opened on its own it is the page's root; pasted inside another page's skeleton, the parser adds lang to
// that page's root (accessibility round, 19 Dec 2026). No doctype, so the page renders exactly as before.
const html = `<html lang="en">
<title>Vinyl Portfolio Player</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;600;800&family=Literata:opsz,wght@7..72,400;7..72,500&family=Space+Mono:wght@400;700&display=swap">

<style>
/* The subject is a dark listening room, and the component itself is built in
   these materials — so this page commits to one visual world rather than
   offering a light theme it would have to fight. Every colour is painted
   explicitly so the page holds on either host ground. */
:root {
  --ground:   #0a0908;   /* room                          */
  --surface:  #12100e;   /* panel / card                  */
  --line:     #262119;   /* hairlines                     */
  --ink:      #ece6dc;   /* warm off-white                */
  --ink-dim:  #a2988a;   /* sleeve cardboard              */
  --ink-mute: #6f6559;
  --amber:    #d8873f;   /* the needle-drop accent        */

  --display: "Archivo", ui-sans-serif, system-ui, sans-serif;
  --body:    "Literata", Georgia, "Times New Roman", serif;
  --mono:    "Space Mono", ui-monospace, "SF Mono", Menlo, monospace;

  color-scheme: dark;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  padding: clamp(28px, 6vw, 72px) clamp(20px, 5vw, 56px) 96px;
  background: var(--ground);
  color: var(--ink);
  font-family: var(--body);
  font-size: 16px;
  line-height: 1.65;
  -webkit-font-smoothing: antialiased;
}

.wrap {
  width: min(1180px, 100%);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: clamp(36px, 6vw, 68px);
}

/* ---- masthead ---------------------------------------------------------- */

.masthead {
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-width: 62ch;
}

.eyebrow {
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  color: var(--amber);
  margin: 0;
  display: flex;
  align-items: center;
  gap: 12px;
}

.eyebrow::after {
  content: "";
  height: 1px;
  flex: 1 1 auto;
  background: linear-gradient(90deg, var(--line), transparent);
}

h1 {
  font-family: var(--display);
  font-weight: 800;
  font-size: clamp(38px, 7vw, 68px);
  line-height: 0.98;
  letter-spacing: -0.035em;
  text-wrap: balance;
  margin: 0;
}

.standfirst {
  margin: 0;
  font-size: clamp(16px, 2vw, 18.5px);
  color: var(--ink-dim);
  text-wrap: pretty;
}

.standfirst em { color: var(--ink); font-style: italic; }

/* ---- player ------------------------------------------------------------ */

vinyl-player {
  --pp-bg: #0d0b0a;
  --pp-panel: var(--surface);
  --pp-line: var(--line);
  --pp-text: var(--ink);
  --pp-muted: var(--ink-mute);
  --pp-accent: var(--amber);
  --pp-font: var(--display);
  --pp-radius: 10px;
}

/* ---- the sequence ------------------------------------------------------ */

.sequence {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 1px;
  background: var(--line);
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
}

.beat {
  background: var(--surface);
  padding: 26px 24px 28px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

/* Numbered because this genuinely is a sequence — each step only happens
   after the one before it. */
.beat-n {
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.2em;
  color: var(--amber);
}

.beat h3 {
  font-family: var(--display);
  font-weight: 600;
  font-size: 17px;
  letter-spacing: -0.012em;
  margin: 0;
}

.beat p {
  margin: 0;
  font-size: 14.5px;
  line-height: 1.6;
  color: var(--ink-dim);
}

/* ---- notes ------------------------------------------------------------- */

.notes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: clamp(24px, 4vw, 44px);
  padding-top: clamp(24px, 4vw, 40px);
  border-top: 1px solid var(--line);
}

.note h2 {
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--ink-mute);
  margin: 0 0 12px;
}

.note p { margin: 0 0 12px; font-size: 15px; color: var(--ink-dim); }
.note p:last-child { margin-bottom: 0; }
.note strong { color: var(--ink); font-weight: 500; }

code {
  font-family: var(--mono);
  font-size: 0.85em;
  color: var(--ink);
  background: #1b1713;
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 1px 5px;
}

.spec {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.spec li {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--ink-mute);
  border-bottom: 1px dotted var(--line);
  padding-bottom: 7px;
}

.spec b {
  color: var(--ink-dim);
  font-weight: 400;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

a { color: var(--amber); text-decoration-thickness: 1px; text-underline-offset: 3px; }
a:focus-visible, button:focus-visible { outline: 2px solid var(--amber); outline-offset: 3px; }

@media (prefers-reduced-motion: reduce) {
  * { animation-duration: 1ms !important; transition-duration: 1ms !important; }
}
</style>

<div class="wrap">
  <header class="masthead">
    <p class="eyebrow">Live preview</p>
    <h1>Drop the needle</h1>
    <p class="standfirst">
      Pick a sleeve from the crate. The record slides out of it, arcs across to
      the deck, and the tonearm swings over and lowers the needle — then
      <em>tracks inward in step with the actual playback position</em>, the way
      a real arm does.
    </p>
  </header>

  <vinyl-player heading="Selected Work"></vinyl-player>

  <section class="sequence">
    <article class="beat">
      <span class="beat-n">01</span>
      <h3>Out of the sleeve</h3>
      <p>The record slides out from behind the cover, which drops back into the
         crate as the record leaves it.</p>
    </article>
    <article class="beat">
      <span class="beat-n">02</span>
      <h3>Onto the platter</h3>
      <p>It arcs over to the deck and settles onto the spindle. The platter
         spins up under it — a motor coming up to speed, not a loop switching on.</p>
    </article>
    <article class="beat">
      <span class="beat-n">03</span>
      <h3>Needle down</h3>
      <p>The arm swings to the lead-in groove and lowers. Pick another record and
         the whole thing runs in reverse before the next one comes out.</p>
    </article>
  </section>

  <section class="notes">
    <div class="note">
      <h2>About this preview</h2>
      <p>The artwork and audio here are <strong>placeholders</strong> — generated
         sleeves and short synthesised tones, so the page carries no real files.
         Swap in your own sleeves and 320kbps MP3s and nothing else changes.</p>
      <p>Playback runs through a native <code>&lt;audio&gt;</code> element, so
         320kbps MP3 plays as-is — there's no decoding layer to cap the bitrate.</p>
    </div>

    <div class="note">
      <h2>Worth trying</h2>
      <p>Pick a second record <strong>while the first is playing</strong> to see
         the reverse sequence. Click the record already on the deck to pause —
         the needle lifts and the platter coasts down.</p>
      <p>The star button toggles surface noise, synthesised rather than sampled.</p>
    </div>

    <div class="note">
      <h2>Specification</h2>
      <ul class="spec">
        <li><span>Audio</span><b>320kbps MP3 native</b></li>
        <li><span>Dependencies</span><b>none</b></li>
        <li><span>Build step</span><b>none</b></li>
        <li><span>Platter speed</span><b>33⅓ / 45 rpm</b></li>
        <li><span>Reduced motion</span><b>honoured</b></li>
      </ul>
    </div>
  </section>
</div>

<script type="module">
${styles}

${crackle}

${player}

/* ------------------------------------------------------------------------ *
 * Demo audio, synthesised in the browser.
 *
 * The hosted page can't fetch anything, so rather than embedding megabytes of
 * base64 WAV we generate the same short arpeggios the repo's placeholder
 * script writes, and hand each one to the player as a data: URI. Real
 * deployments just point the track's "src" at an MP3 file.
 * ------------------------------------------------------------------------ */

const RATE = 16000;
const SECONDS = 9;

function toneDataUri(root, degrees) {
  const frames = RATE * SECONDS;
  const noteLen = RATE * 0.75;
  const bytes = new Uint8Array(44 + frames * 2);
  const view = new DataView(bytes.buffer);

  const ascii = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };

  ascii(0, 'RIFF');
  view.setUint32(4, 36 + frames * 2, true);
  ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);        // PCM chunk size
  view.setUint16(20, 1, true);         // PCM
  view.setUint16(22, 1, true);         // mono
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);  // byte rate
  view.setUint16(32, 2, true);         // block align
  view.setUint16(34, 16, true);        // bits per sample
  ascii(36, 'data');
  view.setUint32(40, frames * 2, true);

  for (let n = 0; n < frames; n += 1) {
    const t = n / RATE;
    const semitone = degrees[Math.floor(n / noteLen) % degrees.length];
    const freq = root * Math.pow(2, semitone / 12);

    const pos = (n % noteLen) / noteLen;
    const env = Math.exp(-3.2 * pos);                       // per-note pluck
    const fade = Math.min(1, t / 0.4, (SECONDS - t) / 0.6); // in / out

    const v = Math.sin(2 * Math.PI * freq * t) * 0.55
            + Math.sin(2 * Math.PI * freq * 2 * t) * 0.16
            + Math.sin(2 * Math.PI * freq * 0.5 * t) * 0.22;

    view.setInt16(44 + n * 2, Math.max(-1, Math.min(1, v * env * fade * 0.7)) * 32767, true);
  }

  let binary = '';
  const CHUNK = 0x8000;   // btoa chokes on very large apply() argument lists
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return 'data:audio/wav;base64,' + btoa(binary);
}

const TRACKS = ${JSON.stringify(tracks, null, 2)};

document.querySelector('vinyl-player').tracks = TRACKS.map(({ tone, ...track }) => ({
  ...track,
  src: toneDataUri(tone.root, tone.degrees),
}));
</script>
`;

/* ---- self-checks --------------------------------------------------------- */

// One `</script`, belonging to the single inline module. More than that means
// something in the inlined sources is closing it early and the page is broken.
const closers = (html.match(/<\/script/gi) || []).length;
if (closers !== 1) {
  throw new Error(`expected exactly 1 "</script" in the output, found ${closers} — ` +
    'an inlined source is terminating the inline module early');
}

for (const [name, source] of [['styles', styles], ['crackle', crackle], ['player', player]]) {
  if (/^\s*(import|export)\s/m.test(source)) {
    throw new Error(`${name} still contains module syntax, which is invalid once inlined`);
  }
}

writeFileSync(join(ROOT, 'dist/artifact.html'), html);
console.log(`dist/artifact.html  ${(html.length / 1024).toFixed(0)} KB`);
