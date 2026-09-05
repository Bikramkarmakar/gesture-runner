// Gesture recognition state machine (pure logic — no MediaPipe here).
//
// camera.js feeds per-frame hand observations: [{x, y}, ...] palm centers in
// *mirrored preview space* (x: 0 = left edge of the mirrored preview, y: 0 =
// top). The classifier maps them to a candidate gesture:
//
//   no hands                          -> NONE
//   one raised hand, left half        -> LEFT
//   one raised hand, right half       -> RIGHT
//   two hands, close together         -> SLIDE   (priority over JUMP)
//   two raised hands, apart           -> JUMP
//   two hands, low & apart            -> NONE    (ambiguous: no action)
//   one raised + one low              -> LEFT/RIGHT (only one hand "raised")
//
// Temporal robustness:
//   - a candidate must persist `confirmFrames` consecutive frames to become
//     the *confirmed* gesture (kills single-frame detection spikes),
//   - an event fires only while "armed"; after any event the recognizer is
//     disarmed and re-arms only after the confirmed gesture has been NONE for
//     `neutralFrames` frames -> holding a pose never repeats, and every event
//     is separated by a deliberate return-to-neutral,
//   - a `cooldownMs` debounce on top for fast cameras.

export const GESTURES = { NONE: 'NONE', LEFT: 'LEFT', RIGHT: 'RIGHT', JUMP: 'JUMP', SLIDE: 'SLIDE' };

export class GestureRecognizer {
  constructor(opts = {}) {
    this.confirmFrames = opts.confirmFrames ?? 4;
    this.neutralFrames = opts.neutralFrames ?? 2;
    this.cooldownMs = opts.cooldownMs ?? 200;
    this.raisedY = opts.raisedY ?? 0.55;   // palm above this frame-height counts as raised
    this.slideDist = opts.slideDist ?? 0.35; // aspect-corrected palm distance for SLIDE
    this.aspect = opts.aspect ?? 4 / 3;
    this.reset();
  }

  reset() {
    this.candidate = GESTURES.NONE;
    this.candidateRun = 0;
    this.confirmed = GESTURES.NONE;
    this.noneRun = 0;
    this.armed = true;
    this.lastEventAt = -Infinity;
    this.lastEvent = null;
  }

  classify(hands) {
    const hs = (hands || []).map((h) => ({ x: h.x, y: h.y, raised: h.y < this.raisedY }));
    if (hs.length === 0) return { gesture: GESTURES.NONE, hands: hs, d: null };

    if (hs.length === 1) {
      const h = hs[0];
      if (!h.raised) return { gesture: GESTURES.NONE, hands: hs, d: null };
      return { gesture: h.x < 0.5 ? GESTURES.LEFT : GESTURES.RIGHT, hands: hs, d: null };
    }

    const [a, b] = hs;
    const d = Math.hypot((a.x - b.x) * this.aspect, a.y - b.y);
    if (d < this.slideDist) return { gesture: GESTURES.SLIDE, hands: hs, d }; // priority 1

    const raisedCount = hs.filter((h) => h.raised).length;
    if (raisedCount === 1) {
      const h = hs.find((h) => h.raised);
      return { gesture: h.x < 0.5 ? GESTURES.LEFT : GESTURES.RIGHT, hands: hs, d };
    }
    if (raisedCount === 2) return { gesture: GESTURES.JUMP, hands: hs, d };
    return { gesture: GESTURES.NONE, hands: hs, d };
  }

  // observation: { hands: [{x, y}, ...] }, tMs: monotonic timestamp.
  // Returns { gesture, event, hands, d } — event is a single action or null.
  feed(observation, tMs) {
    const { gesture, hands, d } = this.classify(observation && observation.hands);

    if (gesture === this.candidate) this.candidateRun++;
    else { this.candidate = gesture; this.candidateRun = 1; }
    if (this.candidateRun >= this.confirmFrames) this.confirmed = this.candidate;

    let event = null;
    if (this.confirmed === GESTURES.NONE) {
      this.noneRun++;
      if (this.noneRun >= this.neutralFrames) this.armed = true; // neutral reset
    } else {
      this.noneRun = 0;
      if (this.armed && tMs - this.lastEventAt >= this.cooldownMs) {
        event = this.confirmed;
        this.lastEvent = this.confirmed;
        this.lastEventAt = tMs;
        this.armed = false; // hold-to-repeat is impossible until neutral again
      }
    }
    return { gesture: this.confirmed, event, hands, d };
  }
}
