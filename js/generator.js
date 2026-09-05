// Procedural obstacle generator.
//
// Strategy: template-based candidates -> solvability validation -> accept/reject.
// A candidate section is only ever returned if the solver (same physics as the
// game, slightly padded boxes, validated at a *faster* worst-case speed) found
// a concrete surviving route. Unsolvable candidates are discarded and
// regenerated. See solver.js for what "solvable" means formally.

import { LANE_X, OBSTACLE, SPEED, DIFF } from './constants.js';
import { solve } from './solver.js';

// ------------------------------------------------------------ difficulty ----
export function levelAt(time) { return Math.min(1, Math.max(0, time / DIFF.TIME_TO_MAX)); }
export function speedAt(level) { return SPEED.BASE + (SPEED.MAX - SPEED.BASE) * level; }
export function gapTimeAt(level) { return DIFF.GAP_START + (DIFF.GAP_END - DIFF.GAP_START) * level; }
export function bufferTimeAt(level) { return DIFF.BUFFER_START + (DIFF.BUFFER_END - DIFF.BUFFER_START) * level; }
// Sections are validated at a ~20% higher speed than the speed at spawn time:
// by the time the player *reaches* a spawned section the game has sped up, and
// a pattern survivable at the faster speed is survivable at any slower speed.
export function validateSpeedFor(v) { return Math.min(SPEED.MAX * 1.02, v * 1.2 + 0.5); }

// Recovery time each obstacle type needs before the next response is possible.
const RECOVERY = { block: 0.5, hurdle: 0.8, gate: 0.85 };

// ------------------------------------------------------------------ utils ----
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rint = (rng, n) => Math.floor(rng() * n);
const pick = (rng, arr) => arr[rint(rng, arr.length)];

// One box per obstacle. Multi-lane barriers are ROWS of single-lane boxes
// (makeRow) so non-adjacent lanes leave a genuinely passable gap between them.
export function makeObstacle(type, lane, d) {
  if (lane < 0 || lane > 2) throw new Error('bad lane');
  const dims =
    type === 'hurdle' ? OBSTACLE.JUMP_BAR :
    type === 'block' ? OBSTACLE.BLOCK :
    OBSTACLE.OVERHEAD;
  return {
    type, lanes: laneMask([lane]), d,
    xMin: LANE_X[lane] - OBSTACLE.HALF_LANE,
    xMax: LANE_X[lane] + OBSTACLE.HALF_LANE,
    bottom: dims.bottom, top: dims.top, halfD: OBSTACLE.HALF_D,
  };
}

export function makeRow(type, laneList, d) {
  const lanes = [...laneList].sort();
  if (!lanes.length) throw new Error('row needs a lane');
  return lanes.map((l) => makeObstacle(type, l, d));
}

const laneMask = (list) => [0, 1, 2].map((i) => list.includes(i));

// ------------------------------------------------------------- templates ----
// Each builder receives (v = validated speed, lvl, rng) and returns obstacles
// with distances in track units relative to the section start. Spacing is
// converted from *time* using the validated speed, so reaction windows hold
// even at worst-case speed.
function gapD(v, lvl, prevType) {
  return v * Math.max(gapTimeAt(lvl), prevType ? DIFF.REACTION + RECOVERY[prevType] : 0.45);
}

export const TEMPLATES = [
  { name: 'block1', min: 0.0, w: 3.0,
    build: (v, lvl, rng) => makeRow('block', [rint(rng, 3)], 0) },

  { name: 'hurdle1', min: 0.0, w: 2.4,
    build: (v, lvl, rng) => makeRow('hurdle', [rint(rng, 3)], 0) },

  { name: 'gate1', min: 0.1, w: 2.0,
    build: (v, lvl, rng) => makeRow('gate', [rint(rng, 3)], 0) },

  { name: 'weave', min: 0.18, w: 2.6,
    build: (v, lvl, rng) => {
      const a = rint(rng, 3);
      const b = pick(rng, [0, 1, 2].filter((l) => l !== a));
      let d = 0;
      const o1 = makeRow('block', [a], d);
      d += gapD(v, lvl, 'block');
      const o2 = makeRow('block', [b], d);
      return [...o1, ...o2];
    } },

  { name: 'block2', min: 0.28, w: 2.2,
    build: (v, lvl, rng) => {
      const open = rng() < 0.5 ? 0 : 2; // an end lane stays open -> forces a move
      return makeRow('block', [0, 1, 2].filter((l) => l !== open), 0);
    } },

  { name: 'hurdleW', min: 0.35, w: 1.6,
    build: (v, lvl, rng) => makeRow('hurdle', rng() < 0.5 ? [rint(rng, 3)] : [0, 1, 2], 0) },

  { name: 'gateW', min: 0.35, w: 1.6,
    build: (v, lvl, rng) => makeRow('gate', rng() < 0.5 ? [rint(rng, 3)] : [0, 1, 2], 0) },

  { name: 'blockHurdle', min: 0.45, w: 1.6,
    build: (v, lvl, rng) => {
      const a = rint(rng, 3);
      const span = rng() < 0.5 ? [0, 1, 2] : [0, 1, 2].filter((l) => l !== a);
      let d = 0;
      const o1 = makeRow('block', [a], d);
      d += gapD(v, lvl, 'block');
      const o2 = makeRow('hurdle', span, d);
      return [...o1, ...o2];
    } },

  { name: 'hurdleGate', min: 0.55, w: 1.4,
    build: (v, lvl, rng) => {
      const span = rng() < 0.5 ? [rint(rng, 3)] : [0, 1, 2];
      let d = 0;
      const o1 = makeRow('hurdle', span, d);
      d += gapD(v, lvl, 'hurdle');
      const o2 = makeRow('gate', rng() < 0.5 ? [rint(rng, 3)] : [0, 1, 2], d);
      return [...o1, ...o2];
    } },

  { name: 'triple', min: 0.7, w: 1.3,
    build: (v, lvl, rng) => {
      const a = rint(rng, 3);
      let d = 0;
      const o1 = makeRow('block', [a], d);
      d += gapD(v, lvl, 'block');
      const o2 = makeRow('hurdle', [0, 1, 2].filter((l) => l !== a), d);
      d += gapD(v, lvl, 'hurdle');
      const o3 = makeRow('gate', rng() < 0.5 ? [rint(rng, 3)] : [0, 1, 2], d);
      return [...o1, ...o2, ...o3];
    } },
];

function weightedPick(pool, rng) {
  let total = 0;
  for (const t of pool) total += t.w;
  let r = rng() * total;
  for (const t of pool) { r -= t.w; if (r <= 0) return t; }
  return pool[pool.length - 1];
}

// ------------------------------------------------------------- generator ----
// `context` is the tail of the previously spawned section (obstacles with
// NEGATIVE d relative to this section's start). Every candidate is validated
// as [context + candidate] starting from EVERY arrival lane, so consecutive
// sections compose safely — a player can never be trapped by the transition
// from one section into the next.
export function generateSection(level, v, rng, context = []) {
  const vs = validateSpeedFor(v);
  const pool = TEMPLATES.filter((t) => level >= t.min);
  const startLanes = context.length ? [0, 1, 2] : [1];

  // Retries use the fast greedy-only proof; the final candidate gets the full
  // greedy+BFS verification. This bounds worst-case generation time.
  for (let attempt = 0; attempt < 24; attempt++) {
    const tpl = weightedPick(pool, rng);
    const obstacles = tpl.build(vs, level, rng);
    const res = solve([...context, ...obstacles], vs, attempt < 23 ? { bfs: false, startLanes } : { startLanes });
    if (res.solvable) {
      return {
        template: tpl.name,
        obstacles,
        length: obstacles[obstacles.length - 1].d + 1.5,
        route: res.route,
        method: res.method,
        validatedSpeed: vs,
      };
    }
  }

  // Fallback: a single lane block with a full reaction runway. Still verified
  // in context, from every arrival lane.
  const obstacles = makeRow('block', [rint(rng, 3)], v * DIFF.REACTION + 2);
  const res = solve([...context, ...obstacles], vs, { startLanes });
  if (!res.solvable) throw new Error('generator: could not produce a solvable section');
  return {
    template: 'fallback', obstacles,
    length: obstacles[obstacles.length - 1].d + 1.5,
    route: res.route, method: res.method, validatedSpeed: vs,
  };
}

export function isSolvable(pattern, speed, opts) {
  return solve(pattern, speed, opts).solvable;
}
