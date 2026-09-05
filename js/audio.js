// Tiny synthesized sound effects (WebAudio). No assets, no dependencies.
// Audio is optional: the game runs fine muted or without AudioContext.

export class Sfx {
  constructor(storage) {
    this.ctx = null;
    this.storage = storage;
    this.muted = this._stored() === '1';
  }
  _stored() { try { return this.storage.getItem('gr.muted'); } catch { return null; } }
  setMuted(m) {
    this.muted = m;
    try { this.storage.setItem('gr.muted', m ? '1' : '0'); } catch { /* ignore */ }
  }
  ensure() {
    if (this.muted) return null;
    try {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    } catch { return null; }
  }
  _tone(freq0, freq1, dur, type, gain = 0.12, when = 0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq0, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freq1), t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }
  play(name) {
    switch (name) {
      case 'JUMP': this._tone(440, 700, 0.14, 'square', 0.08); break;
      case 'SLIDE': this._tone(330, 150, 0.16, 'sawtooth', 0.07); break;
      case 'LEFT': case 'RIGHT': this._tone(520, 560, 0.06, 'square', 0.05); break;
      case 'hit': this._tone(160, 60, 0.3, 'triangle', 0.2); break;
      case 'gameover': this._tone(330, 330, 0.16, 'square', 0.1); this._tone(220, 220, 0.22, 'square', 0.1, 0.17); this._tone(110, 90, 0.5, 'triangle', 0.16, 0.36); break;
      case 'pass': this._tone(880, 900, 0.04, 'sine', 0.03); break;
    }
  }
}
