/**
 * Smoke tests for <vinyl-player>.
 *
 *   npm test          (starts a static server, runs these, tears it down)
 *
 * These drive the real component in real Chromium rather than unit-testing the
 * maths, because everything interesting here — the flight animation, the arm
 * geometry, layout overflow — only exists once it is laid out and painted.
 */

import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const URL = process.env.PP_URL || 'http://localhost:8765/index.html';
const EXE = process.env.PP_CHROME || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';

let failures = 0;
const results = [];

function check(name, ok, detail = '') {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

/* -------------------------------------------------------------------------- */
/* static checks                                                               */
/* -------------------------------------------------------------------------- */

{
  // The stylesheet is a template literal. A stray backtick inside it silently
  // terminates the string early and ships broken CSS while still parsing as
  // valid JS — so guard the invariant explicitly.
  const src = readFileSync(join(ROOT, 'src/styles.js'), 'utf8');
  const body = src.split('export const styles = /* css */ `')[1] ?? '';
  const css = body.slice(0, body.lastIndexOf('`'));
  check('styles.js: no backticks inside the CSS template literal',
    !css.includes('`'));
  check('styles.js: CSS survives to the end of the sheet',
    css.includes('prefers-reduced-motion'));
}

/* -------------------------------------------------------------------------- */
/* browser checks                                                              */
/* -------------------------------------------------------------------------- */

const browser = await chromium.launch({
  executablePath: EXE,
  args: ['--autoplay-policy=no-user-gesture-required'],
});

const consoleErrors = [];

// Two 404s are expected and not defects: the browser's automatic favicon probe,
// and the missing-audio file that test 5 deliberately points at. Match on the
// request URL, since the console message text itself names neither.
const EXPECTED_404 = /favicon\.ico|does-not-exist/;

async function newPage(opts = {}) {
  const page = await browser.newPage(opts);
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const url = m.location()?.url ?? '';
    if (EXPECTED_404.test(url) || EXPECTED_404.test(m.text())) return;
    consoleErrors.push(`${m.text()} @ ${url}`);
  });
  page.on('pageerror', (e) => consoleErrors.push(`PAGEERROR: ${e.message}`));
  await page.goto(URL, { waitUntil: 'networkidle' });
  return page;
}

const readState = (page) => page.evaluate(() => {
  const p = document.querySelector('vinyl-player');
  const r = p.shadowRoot;
  const cs = getComputedStyle(p);
  return {
    current: p.current,
    busy: p._busy,
    paused: p.audio.paused,
    currentTime: p.audio.currentTime,
    fliers: r.getElementById('flight').children.length,
    onDeck: [...r.querySelectorAll('.sleeve')].filter((s) => s.dataset.state === 'deck').length,
    hiddenSleeves: [...r.querySelectorAll('.sleeve')].filter((s) => s.style.visibility === 'hidden').length,
    armAngle: parseFloat(cs.getPropertyValue('--arm-angle')),
    discLoaded: r.getElementById('disc').dataset.loaded,
    title: r.getElementById('npTitle').textContent,
    status: r.getElementById('status').textContent,
  };
});

/** Wait until the component has finished any in-flight record change. */
async function settle(page, timeout = 15000) {
  await page.waitForFunction(
    () => { const p = document.querySelector('vinyl-player'); return p && !p._busy; },
    null, { timeout },
  );
  await page.waitForTimeout(250);
}

/* ---- 1. renders, and a sleeve click plays ------------------------------- */
{
  const page = await newPage({ viewport: { width: 1400, height: 1000 } });

  const sleeveCount = await page.locator('vinyl-player').locator('.sleeve').count();
  check('shelf renders one sleeve per track', sleeveCount === 6, `got ${sleeveCount}`);

  const artOk = await page.evaluate(() => {
    const imgs = [...document.querySelector('vinyl-player').shadowRoot
      .querySelectorAll('.sleeve-art img')];
    return imgs.length > 0 && imgs.every((i) => i.complete && i.naturalWidth > 0);
  });
  check('every sleeve artwork loads', artOk);

  const sized = await page.evaluate(() => {
    const s = document.querySelector('vinyl-player').shadowRoot.querySelector('.sleeve-stack');
    const r = s.getBoundingClientRect();
    return r.width > 40 && Math.abs(r.width - r.height) < 2;
  });
  check('sleeve is a non-collapsed square', sized);

  await page.locator('vinyl-player').locator('.sleeve').nth(0).click();
  await settle(page);
  await page.waitForTimeout(600);

  const s = await readState(page);
  check('clicking a sleeve starts playback', !s.paused && s.currentTime > 0,
    `paused=${s.paused} t=${s.currentTime.toFixed(2)}`);
  check('record is on the platter', s.discLoaded === 'true');
  check('exactly one sleeve reads as on-deck', s.onDeck === 1, `got ${s.onDeck}`);
  check('flight layer is empty once landed', s.fliers === 0, `got ${s.fliers}`);
  check('no sleeve left hidden', s.hiddenSleeves === 0, `got ${s.hiddenSleeves}`);

  // The arm must sit between the lead-in and run-out angles while tracking.
  check('tonearm is in the groove band', s.armAngle <= -24 && s.armAngle >= -42,
    `${s.armAngle}deg`);

  // …and must sweep inward (toward 0) as the side plays.
  const a1 = s.armAngle;
  await page.waitForTimeout(2500);
  const a2 = (await readState(page)).armAngle;
  check('tonearm tracks inward over time', a2 > a1, `${a1} -> ${a2}`);

  await page.close();
}

/* ---- 2. swapping records, including rapid interruption ------------------ */
{
  const page = await newPage({ viewport: { width: 1400, height: 1000 } });
  const sleeves = page.locator('vinyl-player').locator('.sleeve');

  await sleeves.nth(0).click();
  await settle(page);
  await sleeves.nth(4).click();
  await settle(page);

  let s = await readState(page);
  check('swapping records lands the new one', s.current === 4 && !s.paused, JSON.stringify(s));
  check('swap leaves exactly one sleeve on-deck', s.onDeck === 1, `got ${s.onDeck}`);
  check('swap strands no fliers', s.fliers === 0 && s.hiddenSleeves === 0);

  // Hammer three selections in quick succession mid-animation.
  await sleeves.nth(1).click();
  await page.waitForTimeout(120);
  await sleeves.nth(2).click();
  await page.waitForTimeout(120);
  await sleeves.nth(3).click();
  await settle(page);
  await page.waitForTimeout(600);

  s = await readState(page);
  check('interrupted selections settle on the last one',
    s.current === 3 && !s.paused, JSON.stringify(s));
  check('interruption strands no fliers or hidden sleeves',
    s.fliers === 0 && s.hiddenSleeves === 0 && s.onDeck === 1, JSON.stringify(s));

  // Clicking the record already on the deck toggles, it does not reload.
  await sleeves.nth(3).click();
  await page.waitForTimeout(800);
  s = await readState(page);
  check('clicking the on-deck record pauses it', s.paused && s.current === 3, JSON.stringify(s));

  await sleeves.nth(3).click();
  await page.waitForTimeout(1600);
  s = await readState(page);
  check('clicking it again resumes', !s.paused && s.current === 3, JSON.stringify(s));

  await page.close();
}

/* ---- 3. reduced motion still plays -------------------------------------- */
{
  const page = await newPage({ viewport: { width: 1400, height: 1000 }, reducedMotion: 'reduce' });
  await page.locator('vinyl-player').locator('.sleeve').nth(2).click();
  await settle(page);
  await page.waitForTimeout(600);
  const s = await readState(page);
  check('reduced motion still reaches playback', !s.paused && s.discLoaded === 'true',
    JSON.stringify(s));
  check('reduced motion strands no fliers', s.fliers === 0);
  await page.close();
}

/* ---- 4. layout does not scroll sideways --------------------------------- */
for (const width of [1400, 900, 640, 420, 360]) {
  const page = await newPage({ viewport: { width, height: 900 } });
  await page.locator('vinyl-player').locator('.sleeve').nth(0).click();
  await settle(page);

  const overflow = await page.evaluate(() => {
    const docW = document.documentElement.clientWidth;
    const worst = [];
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.right > docW + 1) worst.push(`${el.tagName.toLowerCase()}.${el.className}`);
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document);
    return {
      scroll: document.documentElement.scrollWidth - docW,
      worst: worst.slice(0, 3),
    };
  });
  check(`no horizontal overflow at ${width}px`, overflow.scroll <= 0,
    `${overflow.scroll}px ${overflow.worst.join(', ')}`);
  await page.close();
}

/* ---- 5. a bad track src surfaces an error instead of hanging ------------- */
{
  const page = await newPage({ viewport: { width: 1000, height: 900 } });
  await page.evaluate(() => {
    document.querySelector('vinyl-player').tracks = [{
      title: 'Missing', src: 'assets/audio/does-not-exist.mp3',
      sleeve: 'assets/sleeves/northern-light.svg',
    }];
  });
  await page.waitForTimeout(200);
  await page.locator('vinyl-player').locator('.sleeve').nth(0).click();
  await page.waitForTimeout(5000);
  const s = await readState(page);
  check('a missing audio file says "This song won\'t play right now."', s.status === "This song won't play right now.", s.status);
  check('a missing audio file clears the busy flag', s.busy === false);
  await page.close();
}

/* ---- 6. tracks assigned before the element enters the DOM --------------- */
{
  const page = await newPage({ viewport: { width: 1000, height: 900 } });
  const count = await page.evaluate(async () => {
    // Frameworks routinely set properties on a detached element, before there
    // is any shadow DOM to render into.
    const el = document.createElement('vinyl-player');
    el.tracks = [
      { title: 'Detached', src: 'assets/audio/paper-radio.wav',
        sleeve: 'assets/sleeves/paper-radio.svg' },
    ];
    document.body.appendChild(el);
    await new Promise((r) => requestAnimationFrame(r));
    return el.shadowRoot.querySelectorAll('.sleeve').length;
  });
  check('tracks set before connection still render', count === 1, `got ${count}`);
  await page.close();
}

/* ---- 7. a track list that isn't there says the plain line ---------------- */
/* Godzilla round, 12 Dec 2026: it said "Could not load <file>: 404 File not found". */
{
  const page = await newPage({ viewport: { width: 1000, height: 900 } });
  const said = await page.evaluate(async () => {
    const el = document.createElement('vinyl-player');
    el.setAttribute('src', 'assets/does-not-exist.json');
    document.body.appendChild(el);
    for (let i = 0; i < 40 && !el.shadowRoot?.getElementById('status')?.textContent; i += 1) {
      await new Promise((r) => setTimeout(r, 100));
    }
    return el.shadowRoot.getElementById('status').textContent;
  });
  check('a track list that isn\'t there says "Can\'t reach StudioLand. Check your connection and try again."',
    said === "Can't reach StudioLand. Check your connection and try again.", said);
  await page.close();
}

check('no uncaught console errors', consoleErrors.length === 0, consoleErrors.join(' | '));

await browser.close();

console.log(results.join('\n'));
console.log(failures === 0
  ? `\nAll ${results.length} checks passed.`
  : `\n${failures} of ${results.length} checks FAILED.`);
process.exit(failures === 0 ? 0 : 1);
