# Portfolio Player

An interactive record player for a portfolio site. Pick a sleeve from the crate
and the record slides out of it, arcs across to the deck, drops onto the
platter, spins up, and the tonearm swings over and lowers the needle. From then
on the arm tracks inward across the record in time with playback, exactly as far
as the track has actually progressed.

It's a single custom element with **no dependencies and no build step**.

```html
<script type="module" src="/src/vinyl-player.js"></script>
<vinyl-player src="/tracks.json"></vinyl-player>
```

## Try it

```bash
npm start          # serves on http://localhost:8765
```

Then open <http://localhost:8765>. The repo ships placeholder sleeves and short
synthesised tones so it works the moment you clone it — see
[Replacing the placeholders](#replacing-the-placeholders).

## Audio

Playback goes through a native `<audio>` element, so **320kbps MP3 works out of
the box**, along with anything else the browser supports (WAV, FLAC, AAC, Opus).
There is no decoding layer to get in the way of the bitrate.

A few things worth knowing when you put real files in:

- **Size.** 320kbps is ~2.4 MB per minute. A six-track crate of four-minute
  songs is ~58 MB. The player sets `preload="none"` and only starts fetching the
  moment a visitor picks that record, so the page itself stays light no matter
  how many records are in the crate.
- **Seeking needs range requests.** The scrubber relies on HTTP `Range` support.
  Every normal static host (S3/CloudFront, Netlify, Vercel, Cloudflare Pages,
  nginx, GitHub Pages) does this. Some app servers streaming through a handler
  don't, and the symptom is a scrubber that refuses to jump.
- **Serve it as `audio/mpeg`.** A wrong or missing content type is the most
  common reason a file that plays locally fails once deployed.
- **Cross-origin files** (audio on a CDN, page elsewhere) need CORS headers if
  you add the `crossorigin` attribute. You usually don't need to — the surface
  noise is synthesised separately and never touches the audio element, precisely
  so cross-origin MP3s keep working without special headers.

## Adding your tracks

Three ways, pick whichever suits your site.

**1. A JSON file** — best for a static site:

```html
<vinyl-player src="/tracks.json"></vinyl-player>
```

**2. Inline JSON** — no extra request:

```html
<vinyl-player>
  <script type="application/json">
    [{ "title": "Northern Light", "src": "/audio/northern-light.mp3",
       "sleeve": "/art/northern-light.jpg" }]
  </script>
</vinyl-player>
```

**3. A property** — for React, Vue, Astro, or anything rendering from data:

```js
document.querySelector('vinyl-player').tracks = tracks;
```

### Track fields

| Field    | Required | What it does |
|----------|----------|--------------|
| `title`  | yes      | Shown on the sleeve and in the transport |
| `src`    | yes      | URL of the audio file (your 320kbps MP3) |
| `sleeve` | yes      | Square sleeve artwork |
| `artist` | no       | Second line under the sleeve |
| `role`   | no       | e.g. `"Mix & Master"` — shown in the now-playing line |
| `year`   | no       | Also shown in the now-playing line |
| `label`  | no       | Art for the record's centre label. Defaults to a centre crop of `sleeve` |
| `rpm`    | no       | Spin speed; `45` makes it visibly faster. Default `33.333` |

Sleeve artwork should be square. Anything from 600×600 up looks right; it's
displayed small in the crate but is also the source for the centre label.

## Dropping it into a site

**Plain HTML / static site** — copy `src/` in, point a module script at it.

**Squarespace, Webflow, Wix, Ghost** — put this in a code block. Host `src/` and
your audio anywhere that allows hotlinking, and use absolute URLs.

```html
<script type="module" src="https://yoursite.com/vinyl/vinyl-player.js"></script>
<vinyl-player src="https://yoursite.com/vinyl/tracks.json"></vinyl-player>
```

**React / Next.js** — custom elements work as-is; set `tracks` via a ref so the
array is passed as a property rather than stringified into an attribute.

```jsx
import { useEffect, useRef } from 'react';

export function Player({ tracks }) {
  const ref = useRef(null);
  useEffect(() => { import('./vinyl/vinyl-player.js'); }, []);
  useEffect(() => { if (ref.current) ref.current.tracks = tracks; }, [tracks]);
  return <vinyl-player ref={ref} heading="Selected Work" />;
}
```

In Next.js the import must run client-side — put it in a component marked
`'use client'`, since the element touches `window` on definition.

## Attributes and properties

| Attribute     | Description |
|---------------|-------------|
| `src`         | URL of a JSON track list |
| `heading`     | Label above the crate. Default `"The Crate"` |
| `autoadvance` | Present = play the next record when a side finishes |
| `crackle`     | `crackle="off"` starts with surface noise disabled |
| `crossorigin` | Passed through to the `<audio>` element |

| Property / method  | Description |
|--------------------|-------------|
| `.tracks`          | Get/set the track array |
| `.current`         | Index on the deck, or `-1` |
| `.play(index?)`    | Put a record on and play it |
| `.pause()`         | Lift the needle and let the platter coast down |

It fires a `trackchange` event (bubbling, `detail: { index, track }`) whenever a
new record goes on the deck.

## Theming

Everything is driven by custom properties you can set from the host page:

```css
vinyl-player {
  --pp-accent:   #d8873f;   /* needle-drop orange: progress bar, buttons  */
  --pp-bg:       #100e0c;
  --pp-panel:    #191714;
  --pp-text:     #ece6dc;
  --pp-muted:    #8f8578;
  --pp-plinth-1: #2a2521;   /* plinth gradient, light end                 */
  --pp-plinth-2: #14110f;
  --pp-radius:   14px;
  --pp-font:     "Your Font", system-ui, sans-serif;

  /* Set to 1 if your tracks supply purpose-made `label` art. */
  --pp-label-zoom: 1.9;
}
```

`::part(container)`, `::part(deck)` and `::part(transport)` are exposed for
layout tweaks. The tonearm angles are custom properties too (`--arm-rest`,
`--arm-start`, `--arm-end`) — see the geometry note at the top of
`src/styles.js` before changing them, as they're derived from the platter and
pivot positions rather than picked by eye.

## Accessibility

- Sleeves are real `<button>`s: reachable by tab, activated by enter/space.
- The scrubber is a `role="slider"` with arrow-key seeking (shift = 30s jumps)
  and home/end.
- Track changes and load errors are announced through a live region.
- Under `prefers-reduced-motion: reduce` the record is placed on the deck
  instantly and the travel animations are skipped. Playback is unaffected.

## Replacing the placeholders

The demo art and audio exist only so the repo runs immediately. To use your own:

1. Drop your sleeves in `assets/sleeves/` and your MP3s in `assets/audio/`
   (or anywhere else — the paths in `tracks.json` are just URLs).
2. Point `tracks.json` at them.
3. Delete `tools/make-placeholders.py` if you like; nothing depends on it.

The demo audio is WAV rather than MP3 because encoding MP3 needs an external
encoder that isn't assumed here — not because of any limitation in the player.

## Tests

```bash
npm test
```

Drives the real component in Chromium and checks that clicking a sleeve reaches
playback, that the tonearm sits in the groove band and tracks inward, that
rapid record swaps never strand a record mid-flight, that reduced motion still
plays, that the layout never scrolls sideways from 1400px down to 360px, and
that a missing audio file surfaces a real error.

## Browser support

Chrome/Edge 105+, Safari 16+, Firefox 110+ — the floor is CSS container queries
and `aspect-ratio`. Web Animations, custom elements and shadow DOM are all
comfortably older than that.

## License

MIT
