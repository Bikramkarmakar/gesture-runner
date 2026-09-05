// Procedural generator + solvability tests.
//
// Spec §43: repeat 10,000 times — every generated & accepted pattern must
// have at least one valid escape route. The generator itself only returns
// validated patterns; here we ALSO independently re-verify each accepted
// section with the solver, and check the fairness invariants (reaction
// spacing) and the rejection of known-impossible patterns.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateSection, isSolvable, makeRow, levelAt, speedAt,
  gapTimeAt, bufferTimeAt, validateSpeedFor, mulberry32, TEMPLATES,
} from '../js/generator.js';
import { solve } from '../js/solver.js';
import { Player } from '../js/player.js';
import { checkCollision } from '../js/collision.js';
import { DIFF } from '../js/constants.js';

test('generator accepts only solvable sections — 10,000 randomized draws', () => {
  const rng = mulberry32(0xC0FFEE);
  const seen = new Set();
  for (let i = 0; i < 10000; i++) {
    const lvl = (i % 41) / 40; // sweep difficulty 0..1 across the run
    const v = speedAt(lvl);
    const sec = generateSection(lvl, v, rng);
    assert.ok(sec.obstacles.length >= 1, 'section must contain obstacles');
    seen.add(sec.template);
    // independent re-verification with the full solver (greedy + BFS)
    assert.ok(
      isSolvable(sec.obstacles, validateSpeedFor(v)),
      `accepted unsolvable section: template=${sec.template} i=${i}`
    );
  }
  assert.ok(seen.size >= 8, `template variety expected, got ${[...seen].join(',')}`);
});

test('known-impossible patterns are rejected', () => {
  const v = 15;
  // solid three-lane wall of blocks: no jump clears it, no lane escapes it
  const wall = makeRow('block', [0, 1, 2], 20);
  assert.equal(isSolvable(wall, v), false);
  // hurdle immediately followed by a gate: cannot land + slide in time
  const tight = [...makeRow('hurdle', [0, 1, 2], 20), ...makeRow('gate', [0, 1, 2], 22.5)];
  assert.equal(isSolvable(tight, v), false);
  // rapid-fire staggered blocks: no lane change can clear them in time
  const squeeze = [
    ...makeRow('block', [0], 20),
    ...makeRow('block', [1], 20.3),
    ...makeRow('block', [2], 20.6),
  ];
  assert.equal(isSolvable(squeeze, v), false);
});

test('valid combo patterns are accepted (jump-then-slide with fair spacing)', () => {
  const v = 15;
  const fair = [...makeRow('hurdle', [0, 1, 2], 20), ...makeRow('gate', [0, 1, 2], 20 + v * 1.2)];
  assert.equal(isSolvable(fair, v), true);
  // dodge around a block, then jump the wide hurdle that follows
  const combo = [...makeRow('block', [1], 20), ...makeRow('hurdle', [0, 2], 20 + v * 1.2)];
  assert.equal(isSolvable(combo, v), true);
});

test('fairness invariants: reaction spacing between barriers at worst-case speed', () => {
  const rng = mulberry32(0xBADA55);
  for (let i = 0; i < 500; i++) {
    const lvl = i / 500;
    const v = speedAt(lvl);
    const sec = generateSection(lvl, v, rng);
    const vs = sec.validatedSpeed;
    const planes = [...new Set(sec.obstacles.map((o) => o.d))].sort((a, b) => a - b);
    for (let k = 1; k < planes.length; k++) {
      const gapT = (planes[k] - planes[k - 1]) / vs;
      assert.ok(gapT >= 0.44, `barrier gap ${gapT.toFixed(2)}s too small for reaction`);
    }
    // solver preroll (0.8s runway) plus inter-section buffer (>= 1.0s at spawn
    // speed, >= 0.83s at worst-case 1.2x) covers the first barrier.
    assert.ok(planes[0] / vs <= 5, 'first barrier inside the validated window');
  }
});

test('difficulty progression: speed rises, spacing shrinks, both bounded', () => {
  let prevSpeed = -1, prevGap = Infinity, prevBuf = Infinity;
  for (let t = 0; t <= 130; t += 5) {
    const lvl = levelAt(t);
    const sp = speedAt(lvl);
    assert.ok(sp > prevSpeed - 1e-9, 'speed must be non-decreasing');
    assert.ok(sp <= 22 + 1e-9, 'speed must cap at MAX');
    const gap = gapTimeAt(lvl);
    const buf = bufferTimeAt(lvl);
    assert.ok(gap <= prevGap + 1e-9, 'gap time must be non-increasing');
    assert.ok(buf <= prevBuf + 1e-9, 'buffer time must be non-increasing');
    assert.ok(gap >= 0.6 && buf >= 0.95, 'spacing must never get brutal');
    prevSpeed = sp; prevGap = gap; prevBuf = buf;
  }
  assert.equal(levelAt(1000), 1, 'level saturates at 1');
});

test('every template is solvable at every difficulty level (systematic sweep)', () => {
  const rng = mulberry32(42);
  for (const tpl of TEMPLATES) {
    for (const lvl of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      if (lvl < tpl.min) continue;
      const vs = validateSpeedFor(speedAt(lvl));
      // many draws per template/level — all must be solvable
      for (let k = 0; k < 60; k++) {
        const obs = tpl.build(vs, lvl, rng);
        assert.ok(
          isSolvable(obs, vs),
          `template ${tpl.name} produced unsolvable pattern at level ${lvl}`
        );
      }
    }
  }
});

test('generator is deterministic under a fixed seed', () => {
  const run = (seed) => {
    const rng = mulberry32(seed);
    const out = [];
    for (let i = 0; i < 50; i++) {
      const sec = generateSection((i % 10) / 10, speedAt((i % 10) / 10), rng);
      out.push(sec.template + ':' + sec.obstacles.map((o) => `${o.type}@${o.d.toFixed(2)}`).join(','));
    }
    return out.join('|');
  };
  assert.equal(run(777), run(777));
  assert.notEqual(run(777), run(778));
});

test('extreme inputs still return a verified solvable section', () => {
  const rng = mulberry32(5);
  for (const [lvl, v] of [[1, 500], [0, 0.5], [1, speedAt(1)]]) {
    const sec = generateSection(lvl, v, rng);
    assert.ok(sec.obstacles.length >= 1);
    assert.ok(isSolvable(sec.obstacles, sec.validatedSpeed));
  }
});

test('sections compose: context-chained generation never fails for 400 sections', () => {
  // Mirrors the game's spawn sequence: each new section is validated together
  // with the previous section's tail, from every arrival lane.
  const rng = mulberry32(24680);
  let prev = [];       // world-space obstacles of previous section
  let cursor = 45;
  const v = speedAt(1);
  const templates = new Set();
  for (let i = 0; i < 400; i++) {
    const context = prev.map((o) => ({ ...o, d: o.d - cursor }));
    const sec = generateSection(1, v, rng, context);
    assert.ok(sec.obstacles.length >= 1);
    templates.add(sec.template);
    for (const ob of sec.obstacles) prev.push({ ...ob, d: cursor + ob.d });
    prev = prev.filter((o) => o.d >= cursor - 60);
    cursor += sec.length + v * 1.0; // bufferTime at level 1
  }
  assert.ok(templates.size >= 5, 'variety survives context validation');
});

test('arrival lane matters: solver honours startLanes (why context validation exists)', () => {
  const v = 15;
  // Blocks pin lanes 0+1 only 0.16s of travel ahead: from lane 2 nothing is
  // in the path (stand still and survive); from lane 0 the wall is
  // unavoidable; from lane 1 a single lane change still escapes.
  const pattern = [
    ...makeRow('block', [0, 1], 3),
    ...makeRow('hurdle', [0], 3),
  ];
  assert.equal(solve(pattern, v, { startLanes: [2], preroll: 0.1 }).solvable, true);
  assert.equal(solve(pattern, v, { startLanes: [0], preroll: 0.1 }).solvable, false);
  assert.equal(solve(pattern, v, { startLanes: [1], preroll: 0.1 }).solvable, true);
  // ...but with a realistic runway even lane 0 can escape to lane 2 in time
  assert.equal(solve(pattern, v, { startLanes: [0], preroll: 1.2 }).solvable, true);
});

test('solver route executes without collision (proof-by-execution over 300 sections)', () => {
  // Strongest check: take the route the solver produced and REPLAY it through
  // the exact player physics at the exact game dt — the run must survive.
  const rng = mulberry32(31337);
  for (let i = 0; i < 300; i++) {
    const lvl = (i % 21) / 20;
    const v = speedAt(lvl);
    const vs = validateSpeedFor(v);
    const sec = generateSection(lvl, v, rng);
    const res = solve(sec.obstacles, vs);
    assert.ok(res.solvable, 'precondition: generated section must be solvable');
    const p = new Player();
    const dt = 1 / 60;
    let d = -0.8 * vs;
    const lastD = sec.obstacles[sec.obstacles.length - 1].d + 2;
    for (let tick = 1; d < lastD; tick++) {
      const cmd = res.route.get(tick);
      if (cmd) p.command(cmd);
      p.update(dt);
      d += vs * dt;
      assert.equal(
        checkCollision(p, sec.obstacles, d), null,
        `route replay collided: template=${sec.template} i=${i} tick=${tick}`
      );
      assert.ok(tick < 10000, 'runaway simulation');
    }
  }
});

test('DIFF constants referenced by fairness logic are sane', () => {
  assert.ok(DIFF.REACTION >= 0.3, 'generator must grant the player reaction time');
  assert.ok(DIFF.BUFFER_END >= 1.0, 'section buffer floor keeps the runway fair');
});
