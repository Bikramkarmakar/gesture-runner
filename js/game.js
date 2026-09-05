// Game core: explicit game phases, fixed-timestep loop, procedural spawning,
// scoring, difficulty ramp. DOM-free so tests can drive it headlessly.

import { Player, COMMANDS } from './player.js';
import { checkCollision } from './collision.js';
import {
  generateSection, levelAt, speedAt, bufferTimeAt, mulberry32,
} from './generator.js';
import { DIFF, SCORE, VIEW, SPEED } from './constants.js';

const SUB = 1 / 60; // fixed physics substep — identical to the solver's dt

function defaultStorage() {
  try {
    const t = '__gr_probe';
    localStorage.setItem(t, '1');
    localStorage.removeItem(t);
    return {
      get: (k) => localStorage.getItem(k),
      set: (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* quota/private mode */ } },
      remove: (k) => localStorage.removeItem(k),
    };
  } catch {
    const m = new Map();
    return {
      get: (k) => (m.has(k) ? m.get(k) : null),
      set: (k, v) => m.set(k, String(v)),
      remove: (k) => m.delete(k),
    };
  }
}

export const PHASES = ['MENU', 'CAMERA_TEST', 'PLAYING', 'PAUSED', 'GAME_OVER'];

export class Game {
  constructor(opts = {}) {
    this.opts = opts;
    this.storage = opts.storage || defaultStorage();
    this.listeners = {};
    this.best = Number(this.storage.get('gr.best') || 0);
    this.newBest = false;
    this.phase = 'MENU';
    this.reset(opts.seed ?? ((Math.random() * 2 ** 31) | 0));
  }

  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); return this; }
  emit(ev, data) { for (const fn of this.listeners[ev] || []) { try { fn(data); } catch (e) { console.error(e); } } }

  reset(seed) {
    this.seed = seed;
    this.rng = mulberry32(seed);
    this.player = new Player();
    this.obstacles = [];
    this.distance = 0;
    this.time = 0;
    this.passedCount = 0;
    this.level = 0;
    this.speed = speedAt(0);
    this.spawnCursor = VIEW.FIRST_AT;
    this.sectionsSpawned = 0;
    this.prevSectionObs = []; // world-space obstacles of the previous section (generator context)
    this.queue = [];          // edge-triggered commands (gestures / keys)
    this.lastCollision = null;
    this.lastSection = null;
    this.acc = 0;
    this.nextId = 1;
  }

  setPhase(p) { this.phase = p; this.emit('phase', p); }

  start(seed) { this.reset(seed ?? ((Math.random() * 2 ** 31) | 0)); this.setPhase('PLAYING'); }

  // Gesture events and keyboard events land here; at most one is consumed
  // per physics substep, and the player state machine clamps edge cases.
  queueCommand(cmd) {
    if (this.phase === 'PLAYING' && COMMANDS.has(cmd)) this.queue.push(cmd);
  }

  pause() { if (this.phase === 'PLAYING') this.setPhase('PAUSED'); }
  resume() { if (this.phase === 'PAUSED') { this.queue.length = 0; this.acc = 0; this.setPhase('PLAYING'); } }
  exitToMenu() { this.setPhase('MENU'); }

  get score() { return Math.floor(this.distance * SCORE.PER_METER + this.passedCount * SCORE.PER_PASS); }
  get distanceKm() { return this.distance / 1000; }

  // Variable wall-clock dt in seconds; internally stepped at fixed 1/60.
  update(dt) {
    if (this.phase !== 'PLAYING') return;
    this.acc += Math.min(Math.max(dt, 0), 0.25);
    let steps = 0;
    while (this.acc >= SUB && steps < 6) { this.step(SUB); this.acc -= SUB; steps++; if (this.phase !== 'PLAYING') break; }
  }

  step(h) {
    this.time += h;
    this.level = levelAt(this.time);
    this.speed = this.opts.fixedSpeed ?? speedAt(this.level);
    this.distance += this.speed * h;

    this.spawnAhead();

    if (this.queue.length) this.player.command(this.queue.shift());
    this.player.update(h);

    for (const ob of this.obstacles) {
      if (!ob.passed && ob.d - this.distance < -(ob.halfD + 0.4)) {
        ob.passed = true;
        this.passedCount++;
        this.emit('obstaclePassed', ob);
      }
    }

    const hit = checkCollision(this.player, this.obstacles, this.distance);
    if (hit) { this.die(hit); return; }

    this.prune();
  }

  spawnAhead() {
    while (this.spawnCursor < this.distance + VIEW.AHEAD) {
      // Context: previous section's obstacles expressed relative to this
      // section's start (negative d). Each new section is validated together
      // with this tail so consecutive sections always compose into a
      // survivable timeline (see generator.js / solver.js).
      const context = this.prevSectionObs.map((o) => ({ ...o, d: o.d - this.spawnCursor }));
      const sec = generateSection(this.level, this.speed, this.rng, context);
      const spawned = [];
      for (const ob of sec.obstacles) {
        const world = { ...ob, d: this.spawnCursor + ob.d, passed: false, id: this.nextId++ };
        this.obstacles.push(world);
        spawned.push(world);
      }
      this.prevSectionObs = spawned;
      this.spawnCursor += sec.length + this.speed * bufferTimeAt(this.level);
      this.sectionsSpawned++;
      this.lastSection = sec;
    }
  }

  prune() {
    if (this.obstacles.length && this.obstacles[0].d - this.distance < VIEW.PRUNE) {
      this.obstacles = this.obstacles.filter((o) => o.d - this.distance >= VIEW.PRUNE);
    }
  }

  die(ob) {
    this.lastCollision = { type: ob.type, at: ob.d - this.distance };
    this.player.die();
    if (this.score > this.best) {
      this.best = this.score;
      this.newBest = true;
      try { this.storage.set('gr.best', String(this.best)); } catch { /* ignore */ }
    } else {
      this.newBest = false;
    }
    this.setPhase('GAME_OVER');
  }

  nearestObstacle() {
    let best = null;
    for (const ob of this.obstacles) {
      const z = ob.d - this.distance;
      if (z > -1 && (best === null || z < best.z)) best = { ob, z };
    }
    return best;
  }
}
