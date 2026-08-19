/**
 * Synthesised surface noise for the needle drop.
 *
 * This deliberately runs as its own little Web Audio graph and never touches
 * the <audio> element. Routing the element through a MediaElementSource would
 * taint the graph whenever the MP3 is served cross-origin without CORS headers,
 * and would silence playback outright on some browsers. Keeping the two apart
 * means crackle is always safe to enable, wherever the audio is hosted.
 *
 * The graph:
 *   noise loop -> lowpass -> hiss gain ----+
 *   pop bursts -> bandpass -> pop gain ----+--> master gain -> destination
 */

const NOISE_SECONDS = 2.4;

export class Crackle {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.hissSource = null;
    this.noiseBuffer = null;
    this.popTimer = null;
    this.running = false;
    this.level = 1;
  }

  /** True when the browser gives us Web Audio at all. */
  static get supported() {
    return typeof window !== 'undefined' &&
      Boolean(window.AudioContext || window.webkitAudioContext);
  }

  _ensureContext() {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;

    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(this.ctx.destination);

    // One buffer of white noise, reused for both the hiss loop and the pops.
    const frames = Math.floor(this.ctx.sampleRate * NOISE_SECONDS);
    const buffer = this.ctx.createBuffer(1, frames, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;

    return this.ctx;
  }

  /**
   * Start the surface noise. `level` scales the whole thing (0..1) so it can
   * follow the player's volume slider.
   */
  async start(level = 1) {
    const ctx = this._ensureContext();
    if (!ctx) return;

    // Browsers hand back a suspended context until a user gesture; selecting a
    // record *is* that gesture, so this resolves immediately in practice.
    if (ctx.state === 'suspended') {
      try { await ctx.resume(); } catch { /* autoplay policy — stay quiet */ }
    }

    this.level = level;
    if (this.running) {
      this.setLevel(level);
      return;
    }
    this.running = true;

    // --- continuous hiss -------------------------------------------------
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;

    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.05;

    src.connect(lp).connect(hissGain).connect(this.master);
    src.start();
    this.hissSource = src;

    // --- the drop itself: one short thump, then random pops --------------
    this._drop();
    this._schedulePop();

    // Fade the whole thing in so it doesn't click on.
    const now = ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(0, now);
    this.master.gain.linearRampToValueAtTime(level, now + 0.25);
  }

  /** The audible "thunk" of the stylus meeting the record. */
  _drop() {
    const ctx = this.ctx;
    if (!ctx) return;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 160;
    bp.Q.value = 1.4;

    const g = ctx.createGain();
    const now = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.9, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    src.connect(bp).connect(g).connect(this.master);
    src.start(now);
    src.stop(now + 0.3);
  }

  /** Fire a single dust pop, then queue the next at a random interval. */
  _schedulePop() {
    if (!this.running || !this.ctx) return;

    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    // Start at a random offset so successive pops don't sound identical.
    const offset = Math.random() * (NOISE_SECONDS - 0.05);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900 + Math.random() * 2600;
    bp.Q.value = 0.9;

    const g = ctx.createGain();
    const now = ctx.currentTime;
    const peak = 0.16 + Math.random() * 0.3;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peak, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);

    src.connect(bp).connect(g).connect(this.master);
    src.start(now, offset, 0.05);

    this.popTimer = setTimeout(() => this._schedulePop(), 120 + Math.random() * 1400);
  }

  /** Follow the host player's volume. */
  setLevel(level) {
    this.level = level;
    if (!this.ctx || !this.running) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.linearRampToValueAtTime(level, now + 0.12);
  }

  /** Fade out and tear the graph down. */
  stop() {
    if (!this.running || !this.ctx) return;
    this.running = false;

    clearTimeout(this.popTimer);
    this.popTimer = null;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(0, now + 0.2);

    const src = this.hissSource;
    this.hissSource = null;
    if (src) {
      // Let the fade finish before killing the source.
      setTimeout(() => { try { src.stop(); } catch { /* already stopped */ } }, 260);
    }
  }

  /** Release the AudioContext entirely (component teardown). */
  destroy() {
    this.stop();
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) setTimeout(() => { try { ctx.close(); } catch { /* noop */ } }, 300);
  }
}
