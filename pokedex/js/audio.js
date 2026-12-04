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
    if (!this.ctx || this.ctx.state === 'closed') { this.ctx = new AC(); this.primed = false; }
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

  /** Call inside the first user gesture (iOS) so later, async speech is allowed. */
  unlock() {
    if (!this.supported) return;
    usePlaybackSession();
    const u = new SpeechSynthesisUtterance('Pokédex');
    u.volume = 0;
    speechSynthesis.speak(u);
  },

  speak(text, { name, rate = 1, pitch = 1, onstart, onend, onword } = {}) {
    if (!this.supported) return false;
    const synth = speechSynthesis;
    const busy = synth.speaking || synth.pending;
    if (busy) synth.cancel();

    const make = (withVoice) => {
      const u = new SpeechSynthesisUtterance(text);
      const v = withVoice ? this.pick(name) : null;
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
      u.rate = rate; u.pitch = pitch;
      return u;
    };

    const run = (u, isRetry) => {
      this.current = u;
      let started = false;
      const done = () => { if (this.current === u) { this.current = null; onend?.(); } };
      u.onstart = () => { started = true; if (this.current === u) onstart?.(); };
      u.onend = done;
      u.onerror = (e) => {
        this.lastError = e.error || 'error';
        if (!started && !isRetry && this.current === u && e.error !== 'interrupted' && e.error !== 'canceled') {
          run(make(false), true); // voice unusable here: fall back to the system default
        } else done();
      };
      u.onboundary = (e) => { if (this.current === u && e.name !== 'sentence') onword?.(); };
      synth.resume?.();
      synth.speak(u);
      // Some unusable voices never start and never error: retry with the default voice.
      if (!isRetry) {
        setTimeout(() => {
          if (!started && this.current === u && !synth.speaking) {
            this.lastError = 'voice did not start';
            const r = make(false);
            this.current = r;
            synth.cancel();
            setTimeout(() => { if (this.current === r) run(r, true); }, 150);
          }
        }, 1800);
      }
    };

    const u = make(true);
    this.current = u;
    // Speaking immediately after cancel() can be dropped on Safari, so wait a beat.
    if (busy) setTimeout(() => { if (this.current === u) run(u, false); }, 150);
    else run(u, false);
    onstart?.();
    return true;
  },

  stop() {
    if (!this.supported) return;
    this.current = null;
    speechSynthesis.cancel();
  },

  get speaking() { return !!this.current; },
};

export const canPlayOgg = !!document.createElement('audio').canPlayType('audio/ogg; codecs="vorbis"');
