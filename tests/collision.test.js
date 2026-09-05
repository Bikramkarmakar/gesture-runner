// Collision tests: real AABB overlap over (lane/x, jump height, slide height,
// depth). A helper stands in for the game's obstacle rows.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Player } from '../js/player.js';
import { checkCollision } from '../js/collision.js';
import { LANE_X, OBSTACLE } from '../js/constants.js';

function box(lane, type, d, distance) {
  const dims =
    type === 'hurdle' ? OBSTACLE.JUMP_BAR :
    type === 'block' ? OBSTACLE.BLOCK :
    OBSTACLE.OVERHEAD;
  return {
    type, lanes: lane, d,
    xMin: LANE_X[lane] - OBSTACLE.HALF_LANE,
    xMax: LANE_X[lane] + OBSTACLE.HALF_LANE,
    bottom: dims.bottom, top: dims.top, halfD: OBSTACLE.HALF_D,
  };
}

const AT = 100; // obstacle plane (player's reference distance)

test('running into a lane block in the same lane collides', () => {
  const p = new Player(); p.lane = 1; p.x = LANE_X[1];
  assert.ok(checkCollision(p, [box(1, 'block', AT, AT)], AT));
});

test('a block in an adjacent lane does not collide', () => {
  const p = new Player(); p.lane = 1; p.x = LANE_X[1];
  assert.equal(checkCollision(p, [box(0, 'block', AT, AT)], AT), null);
  assert.equal(checkCollision(p, [box(2, 'block', AT, AT)], AT), null);
});

test('obstacle far ahead or behind does not collide (depth test)', () => {
  const p = new Player(); p.lane = 1; p.x = LANE_X[1];
  assert.equal(checkCollision(p, [box(1, 'block', AT + 3, AT)], AT), null);
  assert.equal(checkCollision(p, [box(1, 'block', AT - 3, AT)], AT), null);
});

test('hurdle: standing player hits it, jumping player clears it', () => {
  const p = new Player(); p.lane = 1; p.x = LANE_X[1];
  assert.ok(checkCollision(p, [box(1, 'hurdle', AT, AT)], AT), 'standing must hit');
  p.y = 1.2; // mid-jump feet height (apex is 1.667)
  assert.equal(checkCollision(p, [box(1, 'hurdle', AT, AT)], AT), null, 'jumped must clear');
  p.y = 0.5; // too low
  assert.ok(checkCollision(p, [box(1, 'hurdle', AT, AT)], AT), 'half-jump must hit');
});

test('lane block is too tall to jump over', () => {
  const p = new Player(); p.lane = 1; p.x = LANE_X[1];
  p.y = 1.667; // apex feet height
  assert.ok(checkCollision(p, [box(1, 'block', AT, AT)], AT), 'apex jump must NOT clear a block');
});

test('overhead gate: standing/jumping hit it, sliding fits under', () => {
  const p = new Player(); p.lane = 1; p.x = LANE_X[1];
  const gate = [box(1, 'gate', AT, AT)];
  assert.ok(checkCollision(p, gate, AT), 'standing must hit');
  p.slideTimer = 0.5; // sliding: height 0.75 < gate bottom 1.0
  assert.equal(checkCollision(p, gate, AT), null, 'sliding must pass');
  p.slideTimer = 0;
  p.y = 1.2; // jumped into it
  assert.ok(checkCollision(p, gate, AT), 'jumping must hit the gate');
});

test('sliding does not help against lane blocks', () => {
  const p = new Player(); p.lane = 1; p.x = LANE_X[1];
  p.slideTimer = 0.5;
  assert.ok(checkCollision(p, [box(1, 'block', AT, AT)], AT));
});

test('mid-lane-change grazes: touching edges exactly do not collide (grace)', () => {
  const p = new Player(); p.lane = 1; p.x = LANE_X[1] + 0.6; // xMax = 0.95 = block edge
  const b = box(2, 'block', AT, AT); // xMin = 1.05
  assert.equal(checkCollision(p, [b], AT), null);
  p.x = LANE_X[1] + 0.8; // xMax = 1.15 > 1.05 -> overlap
  assert.ok(checkCollision(p, [box(2, 'block', AT, AT)], AT));
});

test('sliding under a wide 3-lane gate row works from any lane', () => {
  for (let lane = 0; lane < 3; lane++) {
    const p = new Player(); p.lane = lane; p.x = LANE_X[lane]; p.slideTimer = 0.4;
    const row = [0, 1, 2].map((l) => box(l, 'gate', AT, AT));
    assert.equal(checkCollision(p, row, AT), null, 'lane ' + lane);
  }
});
