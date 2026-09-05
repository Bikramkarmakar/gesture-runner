// Player entity: pure state machine + physics. No DOM, no rendering.
// Used both by the live game loop and by the solvability solver / tests,
// so the simulator exercises exactly the same physics as the game.

import { LANE_X, PLAYER, JUMP, SLIDE_DURATION } from './constants.js';

export const COMMANDS = new Set(['LEFT', 'RIGHT', 'JUMP', 'SLIDE']);

export class Player {
  constructor() { this.reset(); }

  reset() {
    this.lane = 1;          // target lane index 0..2 (center start)
    this.x = LANE_X[1];     // continuous horizontal position
    this.y = 0;             // feet height above road
    this.vy = 0;
    this.slideTimer = 0;    // > 0 while sliding
    this.dead = false;
  }

  // Descriptive state label (spec 29). Vertical state wins over lane motion;
  // collision logic never depends on this label, only on numeric fields.
  get state() {
    if (this.dead) return 'DEAD';
    if (this.slideTimer > 0) return 'SLIDING';
    if (this.airborne) return 'JUMPING';
    const dx = LANE_X[this.lane] - this.x;
    if (dx < -0.01) return 'MOVING_LEFT';
    if (dx > 0.01) return 'MOVING_RIGHT';
    return 'RUNNING';
  }

  get airborne() { return this.y > 0 || this.vy > 0; }
  get sliding() { return this.slideTimer > 0; }

  // Edge-triggered command (one gameplay action per recognized gesture event).
  command(cmd) {
    if (this.dead) return false;
    switch (cmd) {
      case 'LEFT':
        if (this.lane > 0) { this.lane--; return true; }
        return false; // already leftmost -> clamp, no-op
      case 'RIGHT':
        if (this.lane < LANE_X.length - 1) { this.lane++; return true; }
        return false; // already rightmost -> clamp, no-op
      case 'JUMP':
        if (!this.airborne) {           // no double jump...
          this.vy = JUMP.V0;
          this.slideTimer = 0;          // ...but a jump may cancel a slide
          return true;
        }
        return false;
      case 'SLIDE':
        if (!this.airborne) {           // never JUMPING + SLIDING at once
          this.slideTimer = SLIDE_DURATION;
          return true;
        }
        return false;
      default:
        return false;
    }
  }

  update(dt) {
    if (this.dead) return;
    // Lane travel: linear, clamped (smooth animation, no teleport).
    const tx = LANE_X[this.lane];
    const dx = tx - this.x;
    const step = PLAYER.LANE_SPEED * dt;
    this.x = Math.abs(dx) <= step ? tx : this.x + Math.sign(dx) * step;

    // Vertical: simple gravity, land at y = 0.
    if (this.airborne) {
      this.y += this.vy * dt;
      this.vy -= JUMP.GRAVITY * dt;
      if (this.y <= 0 && this.vy < 0) { this.y = 0; this.vy = 0; }
    }

    if (this.slideTimer > 0) this.slideTimer = Math.max(0, this.slideTimer - dt);
  }

  die() { this.dead = true; }

  clone() {
    const p = new Player();
    return Object.assign(p, this);
  }

  // World-space AABB (z relative to the player's own plane).
  hitbox() {
    const h = this.sliding ? PLAYER.SLIDE_HEIGHT : PLAYER.HEIGHT;
    return {
      xMin: this.x - PLAYER.HALF_W,
      xMax: this.x + PLAYER.HALF_W,
      zMin: -PLAYER.HALF_D,
      zMax: PLAYER.HALF_D,
      yBottom: this.y,
      yTop: this.y + h,
    };
  }
}
