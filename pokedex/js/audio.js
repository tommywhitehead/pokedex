// Audio: synthesized UI beeps (Web Audio) and the spoken entry voice (Web Speech).
//
// iPad/iPhone Safari rules this file works around:
// - Web Audio is muted by Silent mode unless the page asks for a "playback" audio session.
// - An AudioContext only starts inside a user gesture (touchend/click, not touchstart), and
//   iOS suspends or "interrupts" it again after a screen lock or app switch.
// - speak() right after cancel() can be silently dropped.
// - Some listed voices can't be used by web pages and fail without an error.

/** Ask Safari (16.4+) to play through Silent mode like a media app. */
export function usePlaybackSession() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
}
usePlaybackSession();

export const sfx = {
  ctx: null,
  primed: false,
  enabled: true,

  /** Call from user gestures (touchend / click / keydown). Safe to call often. */
  unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    usePlaybackSession();
    if (!this.ctx || this.ctx.state === 'closed') { this.ctx = new AC({ latencyHint: 'interactive' }); this.primed = false; }
    if (this.ctx.state !== 'running') this.ctx.resume?.().catch(() => {});
    if (!this.primed) {
      // A silent buffer started inside the gesture fully unlocks output on iOS.
      const src = this.ctx.createBufferSource();
      src.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      src.connect(this.ctx.destination);
      src.start(0);
      this.primed = true;
    }
  },

  get state() { return this.ctx ? this.ctx.state : 'not started'; },

  tone(freq, dur = 0.06, { type = 'square', vol = 0.035, at = 0, slide } = {}) {
    if (!this.enabled || !this.ctx) return;
    if (this.ctx.state !== 'running') this.ctx.resume?.().catch(() => {});
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  },

  click() { this.tone(1500, 0.025, { vol: 0.03 }); },
  key() { this.tone(1180, 0.045, { vol: 0.04 }); },
  tick() { this.tone(900, 0.02, { vol: 0.025 }); },
  nav() { this.tone(660, 0.045, { vol: 0.04 }); this.tone(990, 0.06, { at: 0.045, vol: 0.04 }); },
  ok() { this.tone(880, 0.05, { vol: 0.04 }); this.tone(1320, 0.08, { at: 0.05, vol: 0.04 }); },
  toggle(on) { this.tone(on ? 740 : 520, 0.04, { vol: 0.04 }); this.tone(on ? 1110 : 390, 0.06, { at: 0.04, vol: 0.04 }); },
  error() { this.tone(170, 0.2, { type: 'sawtooth', vol: 0.05 }); },
  boot() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.1, { at: 0.25 + i * 0.085, type: 'triangle', vol: 0.07 }));
    this.tone(200, 0.25, { type: 'sine', vol: 0.06, slide: 900 });
  },
};

const PREFERRED = ['Daniel', 'Aaron', 'Arthur', 'Alex', 'Samantha', 'Google UK English Male', 'Microsoft Guy', 'Microsoft David', 'Microsoft Mark'];
// macOS/iOS novelty voices: listed, but not what anyone wants reading entries.
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Junior|Kathy|Ralph|Fred)\b/;

export const voice = {
  supported: 'speechSynthesis' in window,
  voices: [],
  current: null,
  queued: false,
  primed: false,
  everStarted: false,
  lastError: '',

  init(onChange) {
    if (!this.supported) return;
    const load = () => {
      this.voices = speechSynthesis.getVoices()
        .filter((v) => /^en([-_]|$)/i.test(v.lang))
        .sort((a, b) => a.name.localeCompare(b.name));
      onChange?.(this.voices);
    };
    load();
    speechSynthesis.addEventListener?.('voiceschanged', load);
  },

  pick(name) {
    if (name) {
      const v = this.voices.find((x) => x.name === name);
      if (v) return v;
    }
    const usable = this.voices.filter((v) => !NOVELTY.test(v.name));
    for (const p of PREFERRED) {
      const v = usable.find((x) => x.name.startsWith(p));
      if (v) return v;
    }
    return usable.find((v) => v.default) || usable.find((v) => /en[-_]US/i.test(v.lang)) || usable[0] || null;
  },

  /** Call inside user gestures (iOS): primes speech and the media audio session. */
  unlock() {
    if (!this.supported) return;
    usePlaybackSession();
    playSilence();
    if (!this.primed) {
      const u = new SpeechSynthesisUtterance('Pokédex');
      u.volume = 0;
      speechSynthesis.speak(u);
      this.primed = true;
    }
  },

  /**
   * Speak text. Pass immediate: true when called straight from a tap so iOS sees the
   * speak() inside the gesture; otherwise a short delay after cancel() avoids Safari
   * dropping the utterance.
   */
  speak(text, { name, rate = 1, pitch = 1, immediate = false, onstart, onend, onword, onfail } = {}) {
    if (!this.supported) return false;
    const synth = speechSynthesis;
    const busy = synth.speaking || synth.pending;
    if (busy) synth.cancel();
    if (immediate) playSilence();

    const make = (withVoice) => {
      const u = new SpeechSynthesisUtterance(text);
      const v = withVoice ? this.pick(name) : null;
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
      u.rate = rate; u.pitch = pitch;
      return u;
    };

    const finish = (u) => { if (this.current === u) { this.current = null; this.queued = false; onend?.(); } };
    const fail = (u, why) => {
      if (this.current !== u) return;
      this.lastError = why;
      synth.cancel();
      finish(u);
      onfail?.(why);
    };

    const run = (u, isRetry) => {
      this.current = u;
      this.queued = false;
      let started = false;
      u.onstart = () => { started = true; this.everStarted = true; if (this.current === u) onstart?.(); };
      u.onend = () => finish(u);
      u.onerror = (e) => {
        const err = e.error || 'error';
        if (err === 'interrupted' || err === 'canceled') return finish(u);
        this.lastError = err;
        if (!started && !isRetry && this.current === u) run(make(false), true); // try the default voice
        else fail(u, err);
      };
      u.onboundary = (e) => { if (this.current === u && e.name !== 'sentence') onword?.(); };
      synth.speak(u);
      // Watchdog: some voices (and blocked speech) never start and never report an error.
      setTimeout(() => {
        if (started || this.current !== u || synth.speaking) return;
        if (isRetry) { fail(u, 'speech did not start'); return; }
        this.lastError = 'voice did not start';
        const r = make(false);
        this.current = r;
        this.queued = true;
        synth.cancel();
        setTimeout(() => { if (this.current === r) run(r, true); }, 150);
      }, 2000);
    };

    const u = make(true);
    this.current = u;
    if (busy && !immediate) {
      this.queued = true;
      setTimeout(() => { if (this.current === u) run(u, false); }, 150);
    } else run(u, false);
    onstart?.();
    return true;
  },

  stop() {
    if (!this.supported) return;
    this.current = null;
    this.queued = false;
    speechSynthesis.cancel();
  },

  /** True only while speech is really queued or playing (never stuck after a silent failure). */
  get speaking() {
    return !!this.current && (this.queued || speechSynthesis.speaking || speechSynthesis.pending);
  },
};

// A short silent clip played from a tap puts iOS into its media playback audio session,
// which keeps speech audible when the iPad is in Silent mode.
let silentUrl = '';
function playSilence() {
  try {
    if (!silentUrl) {
      const rate = 8000, n = 800; // 0.1 s of 8-bit mono silence
      const b = new ArrayBuffer(44 + n);
      const v = new DataView(b);
      const str = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
      str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVE'); str(12, 'fmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
      str(36, 'data'); v.setUint32(40, n, true);
      for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
      silentUrl = URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
    }
    const a = new Audio(silentUrl);
    a.setAttribute('playsinline', '');
    a.play().catch(() => {});
  } catch {}
}

export const canPlayOgg = !!document.createElement('audio').canPlayType('audio/ogg; codecs="vorbis"');
