// Headless game tests: lane movement, jump/slide states, scoring, difficulty,
// spawning/pruning, pause/resume/exit, restart, and full-run survival when the
// game is driven by solver routes (game-level end-to-end without a browser).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../js/game.js';
import { GestureRecognizer } from '../js/gestures.js';
import { generateSection, speedAt, validateSpeedFor } from '../js/generator.js';
import { solve } from '../js/solver.js';

const STEP = 1 / 60;

function memoryStorage() {
  const m = new Map();
  return { get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => m.set(k, String(v)), remove: (k) => m.delete(k) };
}

function makeGame(over = {}) {
  const g = new Game({ storage: memoryStorage(), seed: 1234, ...over });
  g.start(1234);
  return g;
}

function runSeconds(g, seconds) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) g.update(STEP);
}

test('starts in center lane, RUNNING', () => {
  const g = makeGame();
  assert.equal(g.player.lane, 1);
  assert.equal(g.player.state, 'RUNNING');
});

test('lane movement: LEFT/RIGHT with clamping at outer lanes', () => {
  const g = makeGame();
  g.queueCommand('LEFT');
  g.update(STEP);
  assert.equal(g.player.lane, 0, 'center -> left');
  runSeconds(g, 0.3);
  assert.equal(g.player.x, -2);

  g.queueCommand('LEFT');
  g.update(STEP);
  assert.equal(g.player.lane, 0, 'already leftmost: no-op');
  g.queueCommand('RIGHT');
  g.update(STEP);
  assert.equal(g.player.lane, 1, 'left -> center');
  g.queueCommand('RIGHT');
  g.update(STEP);
  assert.equal(g.player.lane, 2, 'center -> right');
  g.queueCommand('RIGHT');
  g.update(STEP);
  assert.equal(g.player.lane, 2, 'already rightmost: no-op');
});

test('lane switch animates smoothly (no teleport)', () => {
  const g = makeGame();
  const x0 = g.player.x;
  g.queueCommand('RIGHT');
  g.update(STEP);
  const x1 = g.player.x;
  assert.ok(x1 > x0 && x1 < 2, 'partway between lanes');
  assert.equal(g.player.state, 'MOVING_RIGHT');
  runSeconds(g, 0.3);
  assert.equal(g.player.x, 2);
  assert.equal(g.player.state, 'RUNNING');
});

test('jump: state, apex height, airtime, landing', () => {
  const g = makeGame();
  g.queueCommand('JUMP');
  g.update(STEP);
  assert.equal(g.player.state, 'JUMPING');
  // simulate to apex (explicit Euler: discrete apex is slightly above v0²/2g)
  let apex = 0;
  while (g.player.airborne) { g.update(STEP); apex = Math.max(apex, g.player.y); }
  assert.ok(apex > 1.6 && apex < 1.8, `apex ${apex.toFixed(2)} in range`);
  assert.equal(g.player.y, 0);
  assert.equal(g.player.state, 'RUNNING');
});

test('double jump is not possible', () => {
  const g = makeGame();
  g.queueCommand('JUMP');
  g.update(STEP);
  const y1 = g.player.y, vy1 = g.player.vy;
  g.queueCommand('JUMP');
  g.update(STEP);
  assert.equal(g.player.vy, vy1 - 30 * STEP, 'velocity keeps pure gravity after ignored JUMP');
  assert.equal(g.player.y, y1 + vy1 * STEP, 'position pure ballistic, no re-launch');
});

test('slide: real timed state that ends by itself', () => {
  const g = makeGame();
  g.queueCommand('SLIDE');
  g.update(STEP);
  assert.equal(g.player.state, 'SLIDING');
  assert.ok(g.player.slideTimer > 0.6 && g.player.slideTimer <= 0.7);
  runSeconds(g, 0.85);
  assert.equal(g.player.state, 'RUNNING', 'slide ends automatically');
  assert.equal(g.player.slideTimer, 0);
});

test('never JUMPING + SLIDING simultaneously', () => {
  const g = makeGame();
  g.queueCommand('JUMP');
  g.update(STEP);
  g.queueCommand('SLIDE'); // slide while airborne must be ignored
  g.update(STEP);
  assert.equal(g.player.state, 'JUMPING');
  assert.equal(g.player.slideTimer, 0);
  // and a jump cancels a slide instead of stacking
  runSeconds(g, 1);
  g.queueCommand('SLIDE');
  g.update(STEP);
  assert.equal(g.player.state, 'SLIDING');
  g.queueCommand('JUMP');
  g.update(STEP);
  assert.equal(g.player.state, 'JUMPING');
  assert.equal(g.player.slideTimer, 0);
});

test('scoring = distance*10 + 10 per obstacle passed', () => {
  const g = makeGame({ fixedSpeed: 10 });
  runSeconds(g, 2);
  const expectedDist = g.distance;
  assert.equal(g.score, Math.floor(expectedDist * 10 + g.passedCount * 10));
  assert.ok(g.distance > 15);
});

test('collision with an obstacle ends the run (GAME_OVER + best persisted)', () => {
  const g = makeGame({ fixedSpeed: 12 });
  // run until the player inevitably collides (no input at all)
  let guard = 0;
  while (g.phase === 'PLAYING' && guard++ < 60 * 120) g.update(STEP);
  assert.equal(g.phase, 'GAME_OVER');
  assert.ok(g.lastCollision, 'collision recorded');
  assert.equal(g.player.state, 'DEAD');
  assert.ok(g.best >= g.score, 'best updated to at least this score');
  assert.equal(Number(g.storage.get('gr.best')), g.best, 'best persisted to storage');
});

test('obstacles spawn ahead, are passed, and are pruned behind', () => {
  const g = makeGame({ fixedSpeed: 15 });
  runSeconds(g, 3);
  assert.ok(g.obstacles.length > 0, 'obstacles exist');
  assert.ok(g.sectionsSpawned > 0);
  for (const ob of g.obstacles) {
    const z = ob.d - g.distance;
    assert.ok(z > -6, 'nothing far behind survives');
  }
  // drive a long time with a dodging route so obstacles pass behind
  let guard = 0;
  while (g.phase === 'PLAYING' && guard < 100) {
    guard++;
    const near = g.nearestObstacle();
    if (near && near.z < 12 && near.ob.type === 'block') {
      // dodge to the nearest open lane
      const blockedLanes = new Set(g.obstacles.filter((o) => o.type === 'block' && o.d - g.distance < 14 && o.d - g.distance > -1).flatMap((o) => o.lanes.map((b, i) => (b ? i : -1)).filter((i) => i >= 0)));
      const open = [0, 1, 2].filter((l) => !blockedLanes.has(l));
      if (open.length && !open.includes(g.player.lane)) {
        const target = open.reduce((a, b) => (Math.abs(b - g.player.lane) < Math.abs(a - g.player.lane) ? b : a));
        g.queueCommand(target < g.player.lane ? 'LEFT' : 'RIGHT');
      }
    } else if (near && near.z < 6 && near.ob.type === 'hurdle') {
      g.queueCommand('JUMP');
    } else if (near && near.z < 6 && near.ob.type === 'gate') {
      g.queueCommand('SLIDE');
    }
    g.update(STEP);
  }
  assert.ok(g.passedCount > 0, 'some obstacles were passed and scored');
});

test('pause / resume / exit', () => {
  const g = makeGame({ fixedSpeed: 10 });
  runSeconds(g, 0.5);
  const d = g.distance;
  g.pause();
  assert.equal(g.phase, 'PAUSED');
  runSeconds(g, 1);
  assert.equal(g.distance, d, 'paused game does not advance');
  g.queueCommand('LEFT'); // queued commands ignored while paused
  g.resume();
  assert.equal(g.phase, 'PLAYING');
  g.update(STEP);
  assert.equal(g.player.lane, 1, 'stale command cleared on resume');
  g.exitToMenu();
  assert.equal(g.phase, 'MENU');
  runSeconds(g, 0.5); // no updates while in menu
});

test('restart fully resets the run', () => {
  const g = makeGame({ fixedSpeed: 10 });
  runSeconds(g, 1);
  g.start(999);
  assert.equal(g.phase, 'PLAYING');
  assert.equal(g.distance, 0);
  assert.equal(g.time, 0);
  assert.equal(g.passedCount, 0);
  assert.equal(g.obstacles.length, 0);
  assert.equal(g.player.lane, 1);
  assert.equal(g.player.state, 'RUNNING');
});

test('difficulty ramp uses real variables', () => {
  const g = makeGame();
  const s0 = g.speed;
  // keep the road clear so the run itself never ends during the ramp
  for (let i = 0; i < 10 / STEP; i++) { g.update(STEP); g.obstacles.length = 0; }
  const s10 = g.speed;
  assert.ok(s10 > s0, 'speed increases with survival time');
  for (let i = 0; i < 200 / STEP; i++) { g.update(STEP); g.obstacles.length = 0; }
  assert.equal(g.speed, 22, 'speed caps at MAX');
  assert.equal(g.level, 1, 'level saturates');
});

test('gesture events drive the game end-to-end (recognizer -> game)', () => {
  const rec = new GestureRecognizer({ confirmFrames: 3, neutralFrames: 2, cooldownMs: 0 });
  const g = makeGame({ fixedSpeed: 12 });
  let t = 0;
  const feedHands = (hands) => {
    for (let i = 0; i < 3; i++) {
      const r = rec.feed({ hands }, (t += 33.4));
      if (r.event) g.queueCommand(r.event);
    }
    g.update(STEP); // game consumes one command per substep
  };
  feedHands([{ x: 0.25, y: 0.3 }]); // LEFT
  assert.equal(g.player.lane, 0);
  feedHands([]);                    // neutral reset
  feedHands([{ x: 0.75, y: 0.3 }]); // RIGHT
  assert.equal(g.player.lane, 1);
  feedHands([]);
  feedHands([{ x: 0.2, y: 0.3 }, { x: 0.8, y: 0.3 }]); // JUMP
  assert.equal(g.player.state, 'JUMPING');
  feedHands([]);
  runSeconds(g, 0.8);               // land before sliding
  feedHands([{ x: 0.45, y: 0.3 }, { x: 0.55, y: 0.35 }]); // SLIDE
  assert.equal(g.player.state, 'SLIDING');
});

test('full survival run: live game driven by solver routes never dies', () => {
  // Receding-horizon controller: every substep, re-solve the road window
  // ahead from the player's TRUE current lane with the exact remaining
  // runway; if the fresh route demands a command NOW, inject it exactly like
  // a gesture event. The run must survive ~100 seconds of simulated play,
  // and the solver must never report an unsolvable spawn window.
  const g = makeGame({ fixedSpeed: 16 });
  const origStep = g.step.bind(g);
  let stepIndex = 0;
  let plannedSteps = 0;

  g.step = (h) => {
    // plan BEFORE the step executes, from the true current state — but only
    // when not already engaged inside an obstacle's collision window (the
    // fresh-start solver models decisions, not in-progress manoeuvres; the
    // fairness spacing guarantees no decision is needed mid-window).
    const engaged = g.obstacles.some((o) => {
      const z = o.d - g.distance;
      return z > -0.7 && z < 0.7;
    });
    const window = g.obstacles
      .filter((o) => o.d - g.distance >= -0.55 && o.d - g.distance < g.speed * 3)
      .map((o) => ({ ...o, d: o.d - g.distance }))
      .sort((a, b) => a.d - b.d);
    if (window.length && !engaged && !g.player.airborne) {
      const firstRel = window[0].d;
      const prerollSteps = Math.max(1, Math.round(((firstRel - 0.55) / g.speed) / STEP));
      const res = solve(window, g.speed, { preroll: prerollSteps * STEP, startLanes: [g.player.lane] });
      assert.ok(
        res.solvable,
        `unsolvable road window: ${window.map((o) => `${o.type}@${o.d.toFixed(1)}`).join(',')}`
      );
      plannedSteps++;
      const nowCmd = res.route.get(prerollSteps);
      if (nowCmd) g.queueCommand(nowCmd);
    }
    stepIndex++;
    origStep(h);
  };

  const steps = 60 * 100;
  for (let i = 0; i < steps && g.phase === 'PLAYING'; i++) g.update(STEP);

  assert.equal(g.phase, 'PLAYING', 'route-driven run survived the full window');
  assert.ok(stepIndex >= steps, 'simulated the intended duration');
  assert.ok(plannedSteps > steps * 0.5, 'controller actually planned');
});

