/**
 * <vinyl-player> — an interactive record-player portfolio piece.
 *
 * Pick a sleeve; the record slides out of it, flies onto the platter, the
 * platter spins up, the tonearm swings across and drops, and the track plays.
 *
 * It is a plain custom element with no dependencies and no build step, so it
 * drops into any site — static HTML, Squarespace/Webflow code blocks, React,
 * Astro, whatever.
 *
 *   <script type="module" src="/src/vinyl-player.js"></script>
 *   <vinyl-player src="/tracks.json"></vinyl-player>
 *
 * Tracks can also come from a property (`el.tracks = [...]`) or an inline
 * <script type="application/json"> child. See README.md.
 */

import { styles } from './styles.js';
import { Crackle } from './crackle.js';

/* -------------------------------------------------------------------------- */
/* helpers                                                                     */
/* -------------------------------------------------------------------------- */

const SPIN_PERIOD_MS = 1800;          // one revolution at 33 1/3 rpm
const BASE_RPM = 100 / 3;             // 33.333…

const prefersReducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Run a Web Animations keyframe set and resolve when it settles.
 * Cancelling an animation rejects `.finished`; callers treat that as "the
 * sequence was superseded", so swallow it here and report it via the result.
 */
function animate(el, keyframes, options) {
  const anim = el.animate(keyframes, { fill: 'both', ...options });
  return anim.finished.then(() => true, () => false);
}

const svg = (paths) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths}</svg>`;

const ICONS = {
  play:  svg('<path d="M8 5.14v13.72L19 12 8 5.14z"/>'),
  pause: svg('<path d="M7 5h3.2v14H7zm6.8 0H17v14h-3.2z"/>'),
  prev:  svg('<path d="M7 6h2.2v12H7zm10 0v12l-8.2-6z"/>'),
  next:  svg('<path d="M14.8 6H17v12h-2.2zM7 6l8.2 6L7 18z"/>'),
  vol:   svg('<path d="M4 9.5h3.2L12 5.4v13.2L7.2 14.5H4zM15.4 8.6a4.6 4.6 0 010 6.8l-1.2-1.4a2.8 2.8 0 000-4z"/>'),
  dust:  svg('<path d="M12 3.2l1.9 4.3 4.6.5-3.4 3.1 1 4.6L12 13.4l-4.1 2.3 1-4.6L5.5 8l4.6-.5z"/>'),
};

/** Markup for a record. Shared by the platter, the shelf peek and the flier. */
function vinylHTML(labelSrc, alt = '') {
  const label = labelSrc
    ? `<div class="vinyl-label"><img src="${escapeHTML(labelSrc)}" alt="${escapeHTML(alt)}" draggable="false"></div>`
    : '<div class="vinyl-label"></div>';
  return `<div class="vinyl">${label}<div class="vinyl-hole"></div></div>`;
}

/* -------------------------------------------------------------------------- */
/* component                                                                   */
/* -------------------------------------------------------------------------- */

export class VinylPlayer extends HTMLElement {
  static observedAttributes = ['src', 'heading', 'autoadvance', 'crackle'];

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });

    /** @type {Array<object>} */
    this._tracks = [];
    /** Index of the record currently on the platter, or -1. */
    this.current = -1;
    /** Bumped on every new selection so stale animation steps bail out. */
    this._gen = 0;
    /** True while a record is travelling. */
    this._busy = false;

    this._spin = null;          // WAAPI animation driving platter rotation
    this._spinRamp = null;      // rAF id for the spin-up/down ramp
    this._tick = null;          // rAF id for tonearm tracking
    this._dragging = false;
    this._volume = 0.85;
    this._crackleOn = true;
    this._crackle = Crackle.supported ? new Crackle() : null;

    this._onKeyScrub = this._onKeyScrub.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
  }

  /* ---- public API ------------------------------------------------------ */

  get tracks() { return this._tracks; }

  set tracks(value) {
    this._tracks = Array.isArray(value) ? value.map(normaliseTrack) : [];
    // Before _build() there is no shelf to render into; connectedCallback
    // renders once it exists.
    if (this._built) this._renderShelf();
  }

  /** Put a record on the deck and play it. */
  play(index = this.current) {
    if (index < 0 || index >= this._tracks.length) return;
    if (index === this.current) return this._resume();
    return this._select(index);
  }

  pause() {
    if (!this.audio || this.audio.paused) return;
    this.audio.pause();
  }

  /* ---- lifecycle ------------------------------------------------------- */

  connectedCallback() {
    if (!this._built) this._build();

    // Tracks may arrive from an attribute, an inline JSON block, or the
    // property setter having run before upgrade. Handle all three.
    upgradeProperty(this, 'tracks');
    if (this._tracks.length) this._renderShelf();
    else this._loadTracksFromDOM();
  }

  disconnectedCallback() {
    this._stopTick();
    cancelAnimationFrame(this._spinRamp);
    this._spin?.cancel();
    this._crackle?.destroy();
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    }
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    if (!this._built) return;
    if (name === 'src') this._loadTracksFromDOM();
    if (name === 'heading') this._syncHeading();
    if (name === 'crackle') this._crackleOn = newValue !== 'off';
  }

  /* ---- construction ---------------------------------------------------- */

  _build() {
    this._built = true;
    this._crackleOn = this.getAttribute('crackle') !== 'off';

    const root = this.shadowRoot;
    root.innerHTML = `
      <style>${styles}</style>
      <div class="pp" part="container">
        <div class="deck-col">
          <div class="deck" part="deck">
            <div class="plinth">
              <div class="badge"><b>33&#8531;</b><span>RPM</span></div>
            </div>
            <div class="frame">
              <div class="platter">
                <div class="strobe"></div>
                <div class="disc" id="disc"></div>
                <div class="sheen"></div>
                <div class="spindle"></div>
              </div>
              <div class="armrest"></div>
              <div class="tonearm" id="tonearm">
                <div class="arm-tube"></div>
                <div class="arm-weight"></div>
                <div class="arm-pivot"></div>
                <div class="headshell"><div class="stylus"></div></div>
              </div>
            </div>
          </div>

          <div class="transport" part="transport">
            <p class="np-title" id="npTitle">Choose a record</p>
            <p class="np-meta" id="npMeta">Pick a sleeve to drop the needle</p>

            <div class="scrub" id="scrub" role="slider" tabindex="0"
                 aria-label="Seek" aria-valuemin="0" aria-valuemax="100"
                 aria-valuenow="0" aria-valuetext="0:00" aria-disabled="true">
              <div class="scrub-track">
                <div class="scrub-buffered" id="buffered"></div>
                <div class="scrub-played" id="played"></div>
              </div>
              <div class="scrub-knob" id="knob"></div>
            </div>
            <div class="times">
              <span id="tCur">0:00</span>
              <span id="tDur">--:--</span>
            </div>

            <div class="controls">
              <button id="prev" title="Previous record" aria-label="Previous record" disabled>${ICONS.prev}</button>
              <button id="playBtn" class="play" title="Play" aria-label="Play" disabled>${ICONS.play}</button>
              <button id="next" title="Next record" aria-label="Next record" disabled>${ICONS.next}</button>
              <span class="spacer"></span>
              <button id="crackleBtn" class="toggle" title="Surface noise"
                      aria-label="Surface noise" aria-pressed="true">${ICONS.dust}</button>
              <span class="vol">
                ${ICONS.vol}
                <input id="vol" type="range" min="0" max="1" step="0.01" value="0.85" aria-label="Volume">
              </span>
            </div>

            <p class="status" id="status" role="status" aria-live="polite"></p>
          </div>
        </div>

        <div class="shelf-col">
          <div class="shelf-head">
            <h3 id="heading">The Crate</h3>
            <span class="np-meta" id="count"></span>
          </div>
          <ul class="shelf" id="shelf"></ul>
        </div>
      </div>
      <div class="flight" id="flight" aria-hidden="true"></div>
    `;

    const $ = (id) => root.getElementById(id);
    this.el = {
      disc: $('disc'), tonearm: $('tonearm'), shelf: $('shelf'),
      npTitle: $('npTitle'), npMeta: $('npMeta'), status: $('status'),
      scrub: $('scrub'), played: $('played'), buffered: $('buffered'), knob: $('knob'),
      tCur: $('tCur'), tDur: $('tDur'), playBtn: $('playBtn'),
      prev: $('prev'), next: $('next'), crackleBtn: $('crackleBtn'),
      vol: $('vol'), flight: $('flight'), heading: $('heading'), count: $('count'),
    };

    // The <audio> element lives in the shadow root: hidden, but a real element
    // so the browser handles range requests, codecs and media session for us.
    this.audio = new Audio();
    this.audio.preload = 'none';
    this.audio.volume = this._volume;
    if (this.hasAttribute('crossorigin')) {
      this.audio.crossOrigin = this.getAttribute('crossorigin');
    }
    root.appendChild(this.audio);

    this._wireAudio();
    this._wireControls();
    this._syncHeading();

    // The platter rotation is one infinite animation whose playbackRate we
    // ramp, which gives a genuine spin-up and spin-down for free.
    this._spin = this.el.disc.animate(
      [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
      { duration: SPIN_PERIOD_MS, iterations: Infinity, easing: 'linear' },
    );
    this._spin.pause();
    this._spin.playbackRate = 0;
  }

  _syncHeading() {
    if (this.el?.heading) {
      this.el.heading.textContent = this.getAttribute('heading') || 'The Crate';
    }
  }

  /* ---- track sources --------------------------------------------------- */

  async _loadTracksFromDOM() {
    const inline = this.querySelector('script[type="application/json"]');
    if (inline) {
      try {
        this.tracks = JSON.parse(inline.textContent);
        return;
      } catch (err) {
        this._setStatus(`Could not parse inline track list: ${err.message}`, true);
      }
    }

    const src = this.getAttribute('src');
    if (!src) return;

    try {
      const res = await fetch(src, { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      const data = await res.json();
      this.tracks = Array.isArray(data) ? data : data.tracks;
    } catch (err) {
      this._setStatus("The link to the record list didn't work.", true);
    }
  }

  /* ---- shelf ----------------------------------------------------------- */

  _renderShelf() {
    const { shelf, count } = this.el;
    shelf.innerHTML = '';

    this._tracks.forEach((track, i) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.className = 'sleeve';
      btn.type = 'button';
      btn.dataset.index = String(i);
      btn.setAttribute('aria-label', `Play ${track.title}${track.artist ? ` by ${track.artist}` : ''}`);
      btn.innerHTML = `
        <span class="sleeve-stack">
          <span class="sleeve-peek">${vinylHTML(track.label)}</span>
          <span class="sleeve-art">
            <img src="${escapeHTML(track.sleeve)}" alt="${escapeHTML(track.title)} sleeve artwork"
                 draggable="false" loading="lazy">
          </span>
        </span>
        <span class="sleeve-meta">
          <span class="sleeve-title">${escapeHTML(track.title)}</span>
          <span class="sleeve-sub">${escapeHTML(track.artist || '')}</span>
        </span>`;
      btn.addEventListener('click', () => this._onSleeveClick(i));
      li.appendChild(btn);
      shelf.appendChild(li);
    });

    count.textContent = this._tracks.length
      ? `${this._tracks.length} record${this._tracks.length === 1 ? '' : 's'}`
      : '';

    this._syncButtons();
  }

  _sleeveEl(index) {
    return this.el.shelf.querySelector(`.sleeve[data-index="${index}"]`);
  }

  _onSleeveClick(index) {
    // Clicking the record that's already on the deck toggles playback rather
    // than pointlessly taking it off and putting it back.
    if (index === this.current && !this._busy) {
      return this.audio.paused ? this._resume() : this.pause();
    }
    this._select(index);
  }

  /* ---- the main sequence ----------------------------------------------- */

  async _select(index) {
    const track = this._tracks[index];
    if (!track) return;

    const gen = ++this._gen;
    this._busy = true;
    this._syncButtons();
    this.el.shelf.querySelectorAll('.sleeve[data-next]').forEach((e) => delete e.dataset.next);
    this._showDeck();

    this.audio.pause();
    this._stopTick();
    this._crackle?.stop();

    const reduced = prefersReducedMotion();

    // 1. Clear the deck: lift the arm, stop the platter, put the old record back.
    if (this.current !== -1) {
      this._setArm('rest', { lift: true });
      await this._rampSpin(0, reduced ? 0 : 700);
      if (gen !== this._gen) return;
      await this._returnRecord(this.current, gen, reduced);
      if (gen !== this._gen) return;
    }

    this.current = index;
    this._updateNowPlaying(track);
    this._setStatus('');

    // 2. Load the audio while the record is still travelling, so by the time
    //    the needle lands the browser usually has enough buffered to start.
    this.audio.preload = 'auto';
    this.audio.src = track.src;
    this.audio.load();

    // 3. Slide the record out of the sleeve and fly it to the platter.
    await this._takeRecord(index, gen, reduced);
    if (gen !== this._gen) return;

    // 4. Spin up, swing the arm over, drop the needle.
    this._setArm('rest', { lift: true });
    await this._rampSpin(rpmRate(track.rpm), reduced ? 0 : 1100);
    if (gen !== this._gen) return;

    this._setArm('start', { lift: true });
    if (!reduced) await wait(900);
    if (gen !== this._gen) return;

    this._setArm('start', { lift: false });
    if (!reduced) await wait(260);
    if (gen !== this._gen) return;

    this._busy = false;
    await this._startPlayback(gen);
  }

  /** Bring the deck into view, so the record's flight and the needle are seen
   *  when the sleeve tapped sits below the deck (a phone shows them stacked). */
  _showDeck() {
    this.el.disc?.closest('.deck')?.scrollIntoView({
      block: 'nearest', inline: 'nearest',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }

  /** At the end of a side, let the next sleeve slide its record out a little
   *  and scroll it into view, so the next record is there to tap. */
  _peekNext() {
    if (this._tracks.length < 2) return;
    const next = this._sleeveEl((this.current + 1) % this._tracks.length);
    if (!next) return;
    this.el.shelf.querySelectorAll('.sleeve[data-next]').forEach((e) => delete e.dataset.next);
    next.dataset.next = 'true';
    next.scrollIntoView({
      block: 'nearest', inline: 'nearest',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }

  /** Fly a record from its sleeve in the shelf onto the platter. */
  async _takeRecord(index, gen, reduced) {
    const sleeveEl = this._sleeveEl(index);
    const track = this._tracks[index];

    // The platter record is the destination; build it now so the swap at the
    // end of the flight is pixel-identical.
    this.el.disc.innerHTML = vinylHTML(track.label, '');
    this.el.disc.dataset.loaded = 'false';

    if (!sleeveEl || reduced) {
      this.el.disc.dataset.loaded = 'true';
      if (sleeveEl) sleeveEl.dataset.state = 'deck';
      return;
    }

    const artEl = sleeveEl.querySelector('.sleeve-art');
    const from = artEl.getBoundingClientRect();
    const to = this.el.disc.getBoundingClientRect();
    if (!from.width || !to.width) {           // laid out off-screen; skip travel
      this.el.disc.dataset.loaded = 'true';
      sleeveEl.dataset.state = 'deck';
      return;
    }

    // Hide the real sleeve and stand in with fixed-position clones, so the
    // record can travel above every stacking context on the page.
    sleeveEl.style.visibility = 'hidden';

    const inset = from.width * 0.03;          // matches .sleeve-peek
    const size = from.width - inset * 2;
    const flier = this._makeFlier('flier', from.left + inset, from.top + inset, size, size);
    flier.innerHTML = vinylHTML(track.label, '');
    const sleeve = this._makeFlier('flier-sleeve', from.left, from.top, from.width, from.height);
    sleeve.innerHTML = `<img src="${escapeHTML(track.sleeve)}" alt="" draggable="false">`;

    // Phase A — slide the record out from behind the sleeve.
    await animate(flier, [
      { transform: 'translateX(0) rotate(0deg)' },
      { transform: 'translateX(58%) rotate(-5deg)' },
    ], { duration: 620, easing: 'cubic-bezier(.22,.75,.28,1)' });

    if (gen !== this._gen) { this._clearFlight(); sleeveEl.style.visibility = ''; return; }

    // Phase B — arc it over to the platter while the sleeve drops back.
    const dx = (to.left + to.width / 2) - (from.left + inset + size / 2);
    const dy = (to.top + to.height / 2) - (from.top + inset + size / 2);
    const scale = to.width / size;

    const sleeveDrop = animate(sleeve, [
      { transform: 'translateY(0) rotate(0deg)', opacity: 1 },
      { transform: 'translateY(14px) rotate(1.5deg)', opacity: 0 },
    ], { duration: 520, delay: 120, easing: 'ease-in' });

    await animate(flier, [
      { transform: 'translateX(58%) rotate(-5deg) scale(1)', offset: 0 },
      { transform: `translate(${dx * 0.52}px, ${dy * 0.5 - 54}px) rotate(140deg) scale(${(1 + scale) / 2})`, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) rotate(320deg) scale(${scale})`, offset: 1 },
    ], { duration: 950, easing: 'cubic-bezier(.36,.06,.22,1)' });

    await sleeveDrop;

    // Reveal the platter record and drop the stand-ins in the same frame.
    this.el.disc.dataset.loaded = 'true';
    sleeveEl.style.visibility = '';
    sleeveEl.dataset.state = 'deck';
    this._clearFlight();
  }

  /** Reverse of `_takeRecord`: platter back to sleeve. */
  async _returnRecord(index, gen, reduced) {
    const sleeveEl = this._sleeveEl(index);
    this.el.disc.dataset.loaded = 'false';

    if (!sleeveEl) return;
    if (reduced) { sleeveEl.dataset.state = ''; return; }

    const artEl = sleeveEl.querySelector('.sleeve-art');
    const to = artEl.getBoundingClientRect();
    const from = this.el.disc.getBoundingClientRect();
    if (!to.width || !from.width) { sleeveEl.dataset.state = ''; return; }

    const track = this._tracks[index];
    const inset = to.width * 0.03;
    const size = to.width - inset * 2;
    const scale = from.width / size;

    // Start the flier where the record *is* (platter), expressed as a
    // transform off its resting place in the sleeve — same frame of reference
    // as the outbound trip, just played backwards.
    const dx = (from.left + from.width / 2) - (to.left + inset + size / 2);
    const dy = (from.top + from.height / 2) - (to.top + inset + size / 2);

    const flier = this._makeFlier('flier', to.left + inset, to.top + inset, size, size);
    flier.innerHTML = vinylHTML(track.label, '');
    sleeveEl.dataset.state = '';
    sleeveEl.style.visibility = 'hidden';

    const sleeve = this._makeFlier('flier-sleeve', to.left, to.top, to.width, to.height);
    sleeve.innerHTML = `<img src="${escapeHTML(track.sleeve)}" alt="" draggable="false">`;
    sleeve.style.opacity = '0';

    animate(sleeve, [{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 480, easing: 'ease-out' });

    await animate(flier, [
      { transform: `translate(${dx}px, ${dy}px) rotate(0deg) scale(${scale})` },
      { transform: `translate(${dx * 0.52}px, ${dy * 0.5 - 54}px) rotate(-140deg) scale(${(1 + scale) / 2})`, offset: 0.5 },
      { transform: 'translateX(58%) rotate(-260deg) scale(1)' },
    ], { duration: 880, easing: 'cubic-bezier(.36,.06,.22,1)' });

    if (gen !== this._gen) { this._clearFlight(); sleeveEl.style.visibility = ''; return; }

    // Slide it home.
    await animate(flier, [
      { transform: 'translateX(58%) rotate(-260deg)' },
      { transform: 'translateX(0) rotate(-360deg)' },
    ], { duration: 520, easing: 'cubic-bezier(.4,0,.2,1)' });

    sleeveEl.style.visibility = '';
    this._clearFlight();
  }

  _makeFlier(className, left, top, width, height) {
    const el = document.createElement('div');
    el.className = className;
    Object.assign(el.style, {
      left: `${left}px`, top: `${top}px`,
      width: `${width}px`, height: `${height}px`,
    });
    this.el.flight.appendChild(el);
    return el;
  }

  _clearFlight() {
    this.el.flight.innerHTML = '';
  }

  /* ---- platter + tonearm ----------------------------------------------- */

  /**
   * Ease the platter's rotation rate toward `target` over `ms`.
   * Resolves when the ramp completes.
   */
  _rampSpin(target, ms) {
    cancelAnimationFrame(this._spinRamp);
    const anim = this._spin;
    if (!anim) return Promise.resolve();

    const from = anim.playbackRate;
    if (target > 0) anim.play();
    if (ms <= 0 || from === target) {
      anim.playbackRate = target;
      if (target === 0) anim.pause();
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      const start = performance.now();
      const step = (now) => {
        const t = clamp((now - start) / ms, 0, 1);
        // easeOutCubic: quick off the mark, settles gently — like a real motor.
        const eased = 1 - Math.pow(1 - t, 3);
        anim.playbackRate = from + (target - from) * eased;
        if (t < 1) {
          this._spinRamp = requestAnimationFrame(step);
        } else {
          anim.playbackRate = target;
          if (target === 0) anim.pause();
          resolve();
        }
      };
      this._spinRamp = requestAnimationFrame(step);
    });
  }

  /** Move the tonearm. `where` is 'rest' | 'start' | 'end' | a number 0..1. */
  _setArm(where, { lift = false, tracking = false } = {}) {
    const arm = this.el.tonearm;
    arm.dataset.tracking = String(tracking);
    this.style.setProperty('--lift', lift ? '1' : '0');

    if (typeof where === 'number') {
      const a = this._armAngles();
      const angle = a.start + (a.end - a.start) * clamp(where, 0, 1);
      this.style.setProperty('--arm-angle', `${angle.toFixed(3)}deg`);
      return;
    }
    this.style.setProperty('--arm-angle', `var(--arm-${where})`);
  }

  /** Read the configured angles so themes can override the geometry. */
  _armAngles() {
    const cs = getComputedStyle(this);
    const num = (name, fallback) => {
      const v = parseFloat(cs.getPropertyValue(name));
      return Number.isFinite(v) ? v : fallback;
    };
    return { start: num('--arm-start', -42.4), end: num('--arm-end', -25.5) };
  }

  /* ---- playback -------------------------------------------------------- */

  async _startPlayback(gen) {
    try {
      await this.audio.play();
    } catch (err) {
      if (gen !== this._gen) return;

      // A new selection cancelled this one — the newer sequence owns the deck.
      if (err?.name === 'AbortError') return;

      this._setArm('start', { lift: true });
      await this._rampSpin(0, 600);

      // NotAllowedError is the autoplay policy: the media is fine, the browser
      // just wants a gesture. Anything else means the source itself failed, and
      // the 'error' listener has already written a more useful message — don't
      // clobber it with a misleading "press play".
      if (err?.name === 'NotAllowedError') {
        this._setStatus('Press play to start the record.');
      }
      this._syncButtons();
    }
  }

  async _resume() {
    if (this.current === -1 || this._busy) return;
    const gen = this._gen;
    const track = this._tracks[this.current];
    this._setArm(this._progress(), { lift: true });
    await this._rampSpin(rpmRate(track.rpm), 700);
    if (gen !== this._gen) return;
    this._setArm(this._progress(), { lift: false });
    await this._startPlayback(gen);
  }

  _progress() {
    const d = this.audio.duration;
    return Number.isFinite(d) && d > 0 ? clamp(this.audio.currentTime / d, 0, 1) : 0;
  }

  _wireAudio() {
    const a = this.audio;

    a.addEventListener('play', () => {
      this._crackleStart();
      this._startTick();
      this._syncButtons();
    });

    a.addEventListener('pause', () => {
      this._crackle?.stop();
      this._stopTick();
      this._syncButtons();
      // A pause that isn't part of a record change lifts the needle and lets
      // the platter coast down, same as reaching for the cue lever.
      if (!this._busy && !a.ended) {
        this._setArm(this._progress(), { lift: true });
        this._rampSpin(0, 900);
      }
    });

    a.addEventListener('ended', async () => {
      const gen = this._gen;
      this._setArm('end', { lift: true });
      await this._rampSpin(0, 1200);
      if (gen !== this._gen) return;
      this._setArm('rest', { lift: true });
      this._syncButtons();

      if (this.hasAttribute('autoadvance') && this._tracks.length > 1) {
        this._select((this.current + 1) % this._tracks.length);
      } else {
        this._setStatus('Side finished.');
        this._peekNext();
      }
    });

    a.addEventListener('loadedmetadata', () => {
      this.el.tDur.textContent = formatTime(a.duration);
      this.el.scrub.setAttribute('aria-disabled', 'false');
      this._syncButtons();
    });

    a.addEventListener('progress', () => this._paintBuffered());
    a.addEventListener('timeupdate', () => this._paintProgress());

    a.addEventListener('error', () => {
      this._busy = false;
      this._setStatus(
        "This song won't play right now.",
        true,
      );
      this._rampSpin(0, 500);
      this._setArm('rest', { lift: true });
      this._syncButtons();
    });
  }

  _crackleStart() {
    if (!this._crackleOn || !this._crackle) return;
    // Surface noise sits well under the music and follows the volume slider.
    this._crackle.start(this._volume * 0.5);
  }

  /* ---- per-frame tonearm tracking -------------------------------------- */

  _startTick() {
    this._stopTick();
    const step = () => {
      if (!this.audio.paused && !this._busy) {
        this._setArm(this._progress(), { lift: false, tracking: true });
      }
      this._tick = requestAnimationFrame(step);
    };
    this._tick = requestAnimationFrame(step);
  }

  _stopTick() {
    cancelAnimationFrame(this._tick);
    this._tick = null;
    if (this.el?.tonearm) this.el.tonearm.dataset.tracking = 'false';
  }

  /* ---- transport UI ---------------------------------------------------- */

  _wireControls() {
    const { playBtn, prev, next, crackleBtn, vol, scrub } = this.el;

    playBtn.addEventListener('click', () => {
      if (this.current === -1) return this._select(0);
      if (this.audio.paused) this._resume(); else this.pause();
    });

    prev.addEventListener('click', () => this._step(-1));
    next.addEventListener('click', () => this._step(1));

    crackleBtn.addEventListener('click', () => {
      this._crackleOn = !this._crackleOn;
      crackleBtn.setAttribute('aria-pressed', String(this._crackleOn));
      if (this._crackleOn && !this.audio.paused) this._crackleStart();
      else this._crackle?.stop();
    });

    vol.addEventListener('input', () => {
      this._volume = Number(vol.value);
      this.audio.volume = this._volume;
      this._crackle?.setLevel(this._volume * 0.5);
    });

    scrub.addEventListener('pointerdown', (e) => {
      if (scrub.getAttribute('aria-disabled') === 'true') return;
      this._dragging = true;
      scrub.dataset.dragging = 'true';
      scrub.setPointerCapture?.(e.pointerId);
      this._seekFromPointer(e);
      window.addEventListener('pointermove', this._onPointerMove);
      window.addEventListener('pointerup', this._onPointerUp);
    });

    scrub.addEventListener('keydown', this._onKeyScrub);
  }

  _onPointerMove(e) { if (this._dragging) this._seekFromPointer(e); }

  _onPointerUp() {
    this._dragging = false;
    this.el.scrub.dataset.dragging = 'false';
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
  }

  _seekFromPointer(e) {
    const rect = this.el.scrub.getBoundingClientRect();
    const ratio = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    this._seekRatio(ratio);
  }

  _onKeyScrub(e) {
    if (this.el.scrub.getAttribute('aria-disabled') === 'true') return;
    const d = this.audio.duration;
    if (!Number.isFinite(d)) return;

    const jump = e.shiftKey ? 30 : 5;
    let handled = true;
    switch (e.key) {
      case 'ArrowRight': case 'ArrowUp':   this.audio.currentTime = clamp(this.audio.currentTime + jump, 0, d); break;
      case 'ArrowLeft':  case 'ArrowDown': this.audio.currentTime = clamp(this.audio.currentTime - jump, 0, d); break;
      case 'Home': this.audio.currentTime = 0; break;
      case 'End':  this.audio.currentTime = Math.max(0, d - 0.25); break;
      default: handled = false;
    }
    if (handled) { e.preventDefault(); this._paintProgress(); }
  }

  _seekRatio(ratio) {
    const d = this.audio.duration;
    if (!Number.isFinite(d)) return;
    this.audio.currentTime = ratio * d;
    this._paintProgress();
    // Jump the arm straight to the new groove instead of easing to it.
    if (this.audio.paused) this._setArm(ratio, { lift: true });
  }

  _step(delta) {
    if (!this._tracks.length) return;
    const base = this.current === -1 ? 0 : this.current;
    const next = (base + delta + this._tracks.length) % this._tracks.length;
    this._select(next);
  }

  _paintProgress() {
    const { played, knob, tCur, scrub } = this.el;
    const p = this._progress();
    const pct = `${(p * 100).toFixed(3)}%`;
    played.style.width = pct;
    knob.style.left = pct;
    tCur.textContent = formatTime(this.audio.currentTime);
    scrub.setAttribute('aria-valuenow', (p * 100).toFixed(1));
    scrub.setAttribute('aria-valuetext',
      `${formatTime(this.audio.currentTime)} of ${formatTime(this.audio.duration)}`);
  }

  _paintBuffered() {
    const b = this.audio.buffered;
    const d = this.audio.duration;
    if (!b.length || !Number.isFinite(d) || d <= 0) return;
    this.el.buffered.style.width = `${(b.end(b.length - 1) / d) * 100}%`;
  }

  _updateNowPlaying(track) {
    this.el.npTitle.textContent = track.title;
    this.el.npMeta.textContent = [track.artist, track.role, track.year]
      .filter(Boolean).join(' · ') || 'On the deck';
    this.el.tCur.textContent = '0:00';
    this.el.tDur.textContent = '--:--';
    this.el.played.style.width = '0%';
    this.el.buffered.style.width = '0%';
    this.el.knob.style.left = '0%';

    // Reset every other sleeve back to "in the crate".
    this.el.shelf.querySelectorAll('.sleeve').forEach((el) => {
      if (el.dataset.index !== String(this.current)) el.dataset.state = '';
    });

    this.dispatchEvent(new CustomEvent('trackchange', {
      detail: { index: this.current, track },
      bubbles: true,
    }));
  }

  _syncButtons() {
    const { playBtn, prev, next } = this.el;
    const has = this._tracks.length > 0;
    const playing = has && !this.audio.paused;

    playBtn.disabled = !has || this._busy;
    prev.disabled = !has || this._tracks.length < 2 || this._busy;
    next.disabled = !has || this._tracks.length < 2 || this._busy;

    playBtn.innerHTML = playing ? ICONS.pause : ICONS.play;
    playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    playBtn.title = playing ? 'Pause' : 'Play';
  }

  _setStatus(message, isError = false) {
    this.el.status.textContent = message;
    this.el.status.dataset.error = String(isError);
  }
}

/* -------------------------------------------------------------------------- */
/* small utilities                                                             */
/* -------------------------------------------------------------------------- */

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rpmRate(rpm) {
  const value = Number(rpm);
  return Number.isFinite(value) && value > 0 ? value / BASE_RPM : 1;
}

function normaliseTrack(raw) {
  return {
    title: raw.title ?? 'Untitled',
    artist: raw.artist ?? '',
    role: raw.role ?? '',
    year: raw.year ?? '',
    src: raw.src ?? '',
    sleeve: raw.sleeve ?? '',
    // Default the record label to the sleeve art, centre-cropped by the CSS.
    label: raw.label ?? raw.sleeve ?? '',
    rpm: raw.rpm ?? 33.333,
  };
}

/**
 * If a framework set `.tracks` before the element upgraded, the value is sitting
 * on the instance shadowing the prototype accessor. Move it through the setter.
 */
function upgradeProperty(el, prop) {
  if (!Object.prototype.hasOwnProperty.call(el, prop)) return;
  const value = el[prop];
  delete el[prop];
  el[prop] = value;
}

function escapeHTML(str) {
  return String(str).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

if (!customElements.get('vinyl-player')) {
  customElements.define('vinyl-player', VinylPlayer);
}

export default VinylPlayer;
