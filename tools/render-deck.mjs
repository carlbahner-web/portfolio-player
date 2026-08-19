/**
 * Render the turntable section to dist/renders/ at 3x, straight from the live
 * component — useful for reviewing branded assets as they land.
 *
 *   npm start                       # serve on :8765 in another shell
 *   node tools/render-deck.mjs
 */

import { chromium } from 'playwright';
const OUT = '/home/user/portfolio-player/dist/renders';
const b = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
  args: ['--autoplay-policy=no-user-gesture-required', '--force-color-profile=srgb'],
});
// Wide viewport + 3x DPR so the deck column renders large and crisp.
const p = await b.newPage({ viewport: { width: 1500, height: 1100 }, deviceScaleFactor: 3 });
await p.goto('http://localhost:8765/index.html', { waitUntil: 'networkidle' });
await p.waitForTimeout(600);

const player = p.locator('vinyl-player');
const deckCol = player.locator('.deck-col');
const deck = player.locator('.deck');

// 1. Empty deck — what a visitor sees first, and where a slipmat would show.
await deckCol.screenshot({ path: `${OUT}/01-deck-empty.png` });

// 2. Record on, playing. Pick "Paper Radio" — the yellow label reads clearly.
await player.locator('.sleeve').nth(4).click();
await p.waitForFunction(() => !document.querySelector('vinyl-player')._busy, null, { timeout: 20000 });
await p.waitForTimeout(2600);
await deckCol.screenshot({ path: `${OUT}/02-deck-playing.png` });
await deck.screenshot({ path: `${OUT}/03-turntable-only.png` });

// 3. Paused — needle lifted, platter stopped.
await player.locator('.sleeve').nth(4).click();
await p.waitForTimeout(1400);
await deckCol.screenshot({ path: `${OUT}/04-deck-paused.png` });

const size = await deckCol.boundingBox();
console.log('deck column css px:', JSON.stringify(size), '-> image is 3x that');
await b.close();
