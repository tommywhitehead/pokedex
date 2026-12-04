// Audio: synthesized UI beeps (Web Audio) and the spoken entry voice (Web Speech).

export const sfx = {
  ctx: null,
  enabled: true,

  /** Must run inside a user gesture (iOS). */
  unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) this.ctx = new AC();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    const b = this.ctx.createBuffer(1, 1, 22050);
    const src = this.ctx.createBufferSource();
    src.buffer = b; src.connect(this.ctx.destination); src.start(0);
  },

  tone(freq, dur = 0.06, { type = 'square', vol = 0.035, at = 0, slide } = {}) {
    if (!this.enabled || !this.ctx) return;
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

  click() { this.tone(1500, 0.025, { vol: 0.025 }); },
  key() { this.tone(1180, 0.045); },
  tick() { this.tone(900, 0.02, { vol: 0.02 }); },
  nav() { this.tone(660, 0.045); this.tone(990, 0.06, { at: 0.045 }); },
  ok() { this.tone(880, 0.05); this.tone(1320, 0.08, { at: 0.05 }); },
  toggle(on) { this.tone(on ? 740 : 520, 0.04); this.tone(on ? 1110 : 390, 0.06, { at: 0.04 }); },
  error() { this.tone(170, 0.2, { type: 'sawtooth', vol: 0.045 }); },
  boot() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.1, { at: 0.25 + i * 0.085, type: 'triangle', vol: 0.06 }));
    this.tone(200, 0.25, { type: 'sine', vol: 0.05, slide: 900 });
  },
};

const PREFERRED = ['Daniel', 'Aaron', 'Arthur', 'Alex', 'Fred', 'Google UK English Male', 'Microsoft Guy', 'Microsoft David', 'Microsoft Mark'];

export const voice = {
  supported: 'speechSynthesis' in window,
  voices: [],
  current: null,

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
    for (const p of PREFERRED) {
      const v = this.voices.find((x) => x.name.startsWith(p));
      if (v) return v;
    }
    return this.voices.find((v) => /en[-_]US/i.test(v.lang)) || this.voices[0] || null;
  },

  /** Must run inside a user gesture once (iOS) so later async speech is allowed. */
  unlock() {
    if (!this.supported) return;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  },

  speak(text, { name, rate = 1, pitch = 1, onstart, onend, onword } = {}) {
    if (!this.supported) return false;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = this.pick(name);
    if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = rate; u.pitch = pitch;
    this.current = u;
    const done = () => { if (this.current === u) { this.current = null; onend?.(); } };
    u.onstart = () => { if (this.current === u) onstart?.(); };
    u.onend = done;
    u.onerror = done;
    u.onboundary = (e) => { if (this.current === u && e.name !== 'sentence') onword?.(); };
    speechSynthesis.speak(u);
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
