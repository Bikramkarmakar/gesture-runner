// Solvability verifier.
//
// Given an obstacle pattern (distances relative to a section start) and a
// forward speed, decide whether at least one sequence of gameplay actions
// survives it — and return that action sequence as a route.
//
// Two sound verifiers, tried in order:
//   1. greedyPlan  — a single conservative "act at the last responsible
//      moment" trajectory. If it survives, that trajectory IS the proof.
//   2. BFS — exhaustive breadth-first search over quantized player states.
//
// Both drive the exact same Player physics the game uses (same dt = 1/60
// substep as the game loop), with obstacle boxes padded outward by `pad`
// so any accepted route keeps a safety margin. The solver is therefore
// strictly stricter than the real game: anything it accepts is survivable.

import { Player } from './player.js';
import { checkCollision } from './collision.js';
import { PLAYER } from './constants.js';

export const SOLVER_DEFAULTS = {
  dt: 1 / 60,
  preroll: 0.8,     // empty runway before the section's first obstacle (s)
  pad: 0.06,        // outward padding applied to obstacle boxes
  maxStates: 250000,
  jumpLead: 0.3,    // greedy: jump this long before contact
  slideLead: 0.3,
  laneSafety: 0.3,  // greedy: extra slack when computing lane-switch deadlines
  startLanes: [1],  // starting lane(s) to plan from
};

function padPattern(pattern, pad) {
  return pattern
    .map((o) => ({
      ...o,
      xMin: o.xMin - pad,
      xMax: o.xMax + pad,
      bottom: o.bottom - pad,
      top: o.top + pad,
      halfD: o.halfD + pad,
    }))
    .sort((a, b) => a.d - b.d);
}

function routeToMap(route) {
  const m = new Map();
  for (const [tick, action] of route) m.set(tick, action);
  return m;
}

function coversLane(ob, laneCenter) {
  return ob.xMin < laneCenter + PLAYER.HALF_W && ob.xMax > laneCenter - PLAYER.HALF_W;
}

// ---------------------------------------------------------------- greedy ----
function greedyPlan(padded, v, opts) {
  for (const startLane of opts.startLanes) {
    const route = greedyPlanFrom(padded, v, opts, startLane);
    if (route) return route;
  }
  return null;
}

function greedyPlanFrom(padded, v, opts, startLane) {
  const dt = opts.dt, preroll = opts.preroll;
  const p = new Player();
  p.lane = startLane;
  p.x = [-2, 0, 2][startLane];
  let d = -preroll * v;
  const dEnd = padded[padded.length - 1].d + 2;
  const maxTicks = Math.ceil((preroll + dEnd / v + 0.3) / dt);
  const route = [];
  const laneX = [-2, 0, 2];

  const policy = () => {
    for (const ob of padded) {
      // time until the player's front plane would touch the obstacle's front face
      const tti = (ob.d - ob.halfD - d - PLAYER.HALF_D) / v;
      if (tti < -0.05 || tti > 1.0) continue;
      const inPath = ob.xMin < p.x + PLAYER.HALF_W && ob.xMax > p.x - PLAYER.HALF_W;
      if (!inPath) continue;

      if (ob.type === 'hurdle') {
        if (tti <= opts.jumpLead && !p.airborne && !p.sliding) return 'JUMP';
        continue;
      }
      if (ob.type === 'gate') {
        if (tti <= opts.slideLead) {
          if (!p.airborne && !p.sliding) return 'SLIDE';
          if (p.sliding || p.airborne) {
            if (p.sliding) continue;          // already under
            return null;                       // airborne into a gate -> dead end
          }
        }
        continue;
      }
      if (ob.type === 'block') {
        // Union of lanes blocked by nearby blocks -> pick the nearest truly
        // open lane once, instead of oscillating between per-box targets.
        let blocked = [false, false, false];
        for (const other of padded) {
          if (other.type !== 'block') continue;
          const otti = (other.d - other.halfD - d - PLAYER.HALF_D) / v;
          if (otti < -0.05 || otti > 1.0) continue;
          for (let l = 0; l < 3; l++) if (coversLane(other, laneX[l])) blocked[l] = true;
        }
        const open = [0, 1, 2].filter((l) => !blocked[l]);
        if (open.length === 0) return null;    // walled in -> greedy gives up (BFS may not)
        // nearest open lane
        let target = open[0];
        for (const l of open) if (Math.abs(laneX[l] - p.x) < Math.abs(laneX[target] - p.x)) target = l;
        const distLanes = Math.abs(target - p.lane);
        if (distLanes === 0) continue;         // already safe
        const deadline = (distLanes * 2) / PLAYER.LANE_SPEED + opts.laneSafety;
        if (tti <= deadline) {
          if (p.airborne) return null;         // committed to a jump -> can't dodge
          return target < p.lane ? 'LEFT' : 'RIGHT';
        }
      }
    }
    return null; // no action needed this tick
  };

  for (let tick = 1; tick <= maxTicks; tick++) {
    const action = policy();
    if (action) { p.command(action); route.push([tick, action]); }
    p.update(dt);
    d += v * dt;
    if (checkCollision(p, padded, d)) return null;
    if (d >= dEnd) return routeToMap(route);
  }
  return null;
}

// ------------------------------------------------------------------- BFS ----
function bfsPlan(padded, v, opts) {
  const dt = opts.dt, preroll = opts.preroll;
  const dEnd = padded[padded.length - 1].d + 2;
  const maxTicks = Math.ceil((preroll + dEnd / v + 0.3) / dt);
  const seen = new Set();
  const actions = [null, 'LEFT', 'RIGHT', 'JUMP', 'SLIDE'];

  // seed the search from every requested starting lane
  let frontier = opts.startLanes.map((lane) => {
    const p = new Player();
    p.lane = lane;
    p.x = [-2, 0, 2][lane];
    return { p, d: -preroll * v, tail: null };
  });
  // route stored as immutable linked list {tick, action, parent}
  const rebuild = (node) => {
    const out = [];
    while (node) { out.push([node.tick, node.action]); node = node.parent; }
    return out.reverse();
  };

  for (let tick = 1; tick <= maxTicks; tick++) {
    const next = [];
    for (const node of frontier) {
      for (const action of actions) {
        if (action === 'LEFT' && node.p.lane === 0) continue;
        if (action === 'RIGHT' && node.p.lane === 2) continue;
        if (action === 'JUMP' && node.p.airborne) continue;
        if (action === 'SLIDE' && (node.p.airborne || node.p.sliding)) continue;
        const p = node.p.clone();
        if (action) p.command(action);
        p.update(dt);
        const d = node.d + v * dt;
        if (checkCollision(p, padded, d)) continue;
        if (d >= dEnd) {
          const route = node.tail ? rebuild(node.tail) : [];
          if (action) route.push([tick, action]);
          return routeToMap(route);
        }
        const key = `${tick}|${p.lane}|${p.x.toFixed(2)}|${p.y.toFixed(2)}|${p.vy.toFixed(2)}|${p.slideTimer.toFixed(2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ p, d, tail: { tick, action, parent: node.tail } });
      }
    }
    if (next.length === 0) break;
    if (seen.size > opts.maxStates) return null; // conservative: treat as unsolvable
    frontier = next;
  }
  return null;
}

// ---------------------------------------------------------------- public ----
export function solve(pattern, speed, opts = {}) {
  const o = { ...SOLVER_DEFAULTS, ...opts };
  const v = Math.max(1, speed);
  if (!pattern || pattern.length === 0) return { solvable: true, route: new Map(), method: 'empty' };
  const padded = padPattern(pattern, o.pad);
  const greedy = greedyPlan(padded, v, o);
  if (greedy) return { solvable: true, route: greedy, method: 'greedy' };
  if (o.bfs === false) return { solvable: false, route: null, method: 'none' };
  const bfs = bfsPlan(padded, v, o);
  if (bfs) return { solvable: true, route: bfs, method: 'bfs' };
  return { solvable: false, route: null, method: 'none' };
}

export function isSolvable(pattern, speed, opts) {
  return solve(pattern, speed, opts).solvable;
}
