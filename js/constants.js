// Shared tuning constants. Pure data — safe to import in Node tests and browser alike.

// Lane centers in world units (1 unit ~= 1 m).
export const LANE_X = [-2, 0, 2];
export const LANE = { LEFT: 0, CENTER: 1, RIGHT: 2 };

// Player dimensions / motion.
export const PLAYER = {
  HALF_W: 0.35,     // collision half width
  HALF_D: 0.3,      // collision half depth (player occupies z in [-0.3, +0.3])
  HEIGHT: 1.8,      // standing height
  SLIDE_HEIGHT: 0.75,
  LANE_SPEED: 12,   // lateral units / second while switching lanes
};

// Jump physics: y(t) = V0*t - G/2 * t^2  ->  airtime 0.667s, apex 1.667.
export const JUMP = { V0: 10, GRAVITY: 30 };
export const SLIDE_DURATION = 0.7; // seconds

// Forward speed ramp.
export const SPEED = { BASE: 9, MAX: 22 };

// Difficulty curve (level 0..1 over TIME_TO_MAX seconds of survival).
export const DIFF = {
  TIME_TO_MAX: 110,
  GAP_START: 1.05,   // seconds between obstacles inside a section, at level 0
  GAP_END: 0.63,     // ... at level 1
  BUFFER_START: 1.7, // empty seconds between sections, at level 0
  BUFFER_END: 1.0,   // ... at level 1
  REACTION: 0.35,    // minimum planning time the generator grants the player
};

// Obstacle geometry (vertical intervals the player's [y, y+height] must not intersect).
export const OBSTACLE = {
  HALF_D: 0.25,
  HALF_LANE: 0.95,
  JUMP_BAR:  { bottom: 0.0, top: 0.9 },  // hurdle: jump over it
  BLOCK:     { bottom: 0.0, top: 2.4 },  // lane block: too tall to jump
  OVERHEAD:  { bottom: 1.0, top: 2.8 },  // gate: slide under it
};

// Scoring.
export const SCORE = { PER_METER: 10, PER_PASS: 10 };

// World / spawning.
export const VIEW = {
  FIRST_AT: 45,  // track distance of the first section
  AHEAD: 80,     // keep the track generated at least this far ahead
  DRAW: 70,      // draw obstacles up to this far ahead
  PRUNE: -6,     // remove obstacles this far behind the player
};
