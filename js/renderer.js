// Canvas renderer: minimalist black & white pseudo-3D endless runner.
// Perspective projection: scale = FOCAL / (z + CAM_ZBACK). The player sits at
// z = 0; the camera floats behind and above, looking at a vanishing point.

const CAM = { HEIGHT: 3.1, ZBACK: 5.1, FOCAL_K: 0.88, HORIZON_K: 0.36 };
const ROAD_HALF = 3.2;
const EDGE = 0.06;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 0; this.h = 0; this.dpr = 1;
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => this.resize()).observe(canvas.parentElement || canvas);
    } else {
      window.addEventListener('resize', () => this.resize());
    }
  }

  resize() {
    const el = this.canvas;
    const rect = el.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (el.width !== w * dpr || el.height !== h * dpr) {
      el.width = w * dpr; el.height = h * dpr;
    }
    this.w = w; this.h = h; this.dpr = dpr;
    this.focal = CAM.FOCAL_K * h;
    this.horizon = CAM.HORIZON_K * h;
  }

  // world (x lateral, y up, z ahead) -> screen. Returns null behind camera.
  project(x, y, z) {
    const zz = z + CAM.ZBACK;
    if (zz < 0.35) return null;
    const s = this.focal / zz;
    return { x: this.w / 2 + x * s, y: this.horizon + (CAM.HEIGHT - y) * s, s };
  }

  render(game) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const { w, h } = this;

    // sky / ground
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, this.horizon);
    ctx.fillStyle = '#ededed';
    ctx.fillRect(0, this.horizon, w, h - this.horizon);
    ctx.fillStyle = '#111111';
    ctx.fillRect(0, this.horizon - 1, w, 2);

    const zNear = -2.2, zFar = 70;
    this.drawBands(game.distance, zNear, zFar);
    this.drawRoad(game.distance, zNear, zFar);
    this.drawDashes(game.distance, zNear, zFar);

    // depth-sorted scene items (far -> near)
    const items = [];
    for (const ob of game.obstacles) {
      const z = ob.d - game.distance;
      if (z > -1.2 && z < 68) items.push({ z, kind: 'obstacle', ob });
    }
    items.push({ z: 0, kind: 'player' });
    items.sort((a, b) => b.z - a.z);
    for (const it of items) {
      if (it.kind === 'player') this.drawPlayer(game);
      else this.drawObstacle(it.ob, it.z);
    }
  }

  poly(pts, fill) {
    const ctx = this.ctx;
    ctx.beginPath();
    let started = false;
    for (const [x, y, z] of pts) {
      const p = this.project(x, y, z);
      if (!p) return; // clip whole poly if any corner is behind camera
      if (!started) { ctx.moveTo(p.x, p.y); started = true; }
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  drawBands(distance, zNear, zFar) {
    const period = 4;
    const k0 = Math.floor((distance + zNear) / period);
    const k1 = Math.ceil((distance + zFar) / period);
    for (let k = k0; k <= k1; k++) {
      if (((k % 2) + 2) % 2 !== 0) continue;
      let z0 = k * period - distance, z1 = z0 + period;
      z0 = Math.max(z0, zNear); z1 = Math.min(z1, zFar);
      if (z1 <= z0) continue;
      this.poly([
        [-ROAD_HALF, 0, z0], [ROAD_HALF, 0, z0],
        [ROAD_HALF, 0, z1], [-ROAD_HALF, 0, z1],
      ], 'rgba(0,0,0,0.035)');
    }
  }

  drawRoad(distance, zNear, zFar) {
    // road surface
    this.poly([
      [-ROAD_HALF, 0, zNear], [ROAD_HALF, 0, zNear],
      [ROAD_HALF, 0, zFar], [-ROAD_HALF, 0, zFar],
    ], '#fafafa');
    // solid edges
    for (const x of [-ROAD_HALF, ROAD_HALF]) {
      this.poly([
        [x - EDGE, 0, zNear], [x + EDGE, 0, zNear],
        [x + EDGE, 0, zFar], [x - EDGE, 0, zFar],
      ], '#111111');
    }
    // roadside posts every 4 units (speed cue)
    const ctx = this.ctx;
    const period = 4;
    const k0 = Math.floor(distance / period);
    const k1 = Math.ceil((distance + zFar) / period);
    for (let k = k0; k <= k1; k++) {
      const z = k * period - distance;
      if (z < 0.2 || z > zFar) continue;
      for (const x of [-ROAD_HALF - 0.35, ROAD_HALF + 0.35]) {
        const a = this.project(x, 0, z), b = this.project(x, 0.55, z);
        if (!a || !b) continue;
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = Math.max(1, 0.07 * a.s);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
  }

  drawDashes(distance, zNear, zFar) {
    const period = 2.6, dash = 1.15;
    const u0 = Math.ceil((distance + zNear) / period) * period;
    for (let u = u0; u - distance < zFar; u += period) {
      const z0 = Math.max(u - distance, zNear);
      const z1 = Math.min(u + dash - distance, zFar);
      if (z1 <= z0) continue;
      for (const x of [-1, 1]) {
        this.poly([
          [x - 0.045, 0, z0], [x + 0.045, 0, z0],
          [x + 0.045, 0, z1], [x - 0.045, 0, z1],
        ], '#161616');
      }
    }
  }

  drawObstacle(ob, z) {
    const { xMin, xMax, bottom, top, halfD } = ob;
    const zf = z + halfD, zb = z - halfD; // front (nearer), back
    // ground shadow
    this.poly([
      [xMin - 0.05, 0, zf + 0.18], [xMax + 0.05, 0, zf + 0.18],
      [xMax + 0.05, 0, Math.max(zb - 0.18, -2.4)], [xMin - 0.05, 0, Math.max(zb - 0.18, -2.4)],
    ], 'rgba(0,0,0,0.10)');

    const shade = { top: '#c9c9c9', sideL: '#8f8f8f', sideR: '#a6a6a6', front: '#111111' };
    // side faces (visible depending on obstacle position vs camera x=0)
    if (xMin > 0) {
      this.poly([
        [xMin, bottom, zf], [xMin, top, zf], [xMin, top, zb], [xMin, bottom, zb],
      ], shade.sideL);
    }
    if (xMax < 0) {
      this.poly([
        [xMax, bottom, zf], [xMax, top, zf], [xMax, top, zb], [xMax, bottom, zb],
      ], shade.sideR);
    }
    // top face
    if (top < CAM.HEIGHT) {
      this.poly([
        [xMin, top, zf], [xMax, top, zf], [xMax, top, zb], [xMin, top, zb],
      ], shade.top);
    }
    // front face
    this.poly([
      [xMin, bottom, zf], [xMax, bottom, zf], [xMax, top, zf], [xMin, top, zf],
    ], shade.front);

    // hanging rods for overhead gates
    if (ob.type === 'gate') {
      const ctx = this.ctx;
      for (const x of [xMin + 0.06, xMax - 0.06]) {
        const a = this.project(x, top, zf), b = this.project(x, CAM.HEIGHT + 0.9, zf);
        if (!a || !b) continue;
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = Math.max(1, 0.045 * a.s);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
  }

  drawPlayer(game) {
    const p = game.player;
    const ctx = this.ctx;
    const pose = buildPose(p, game.distance);

    // shadow
    const shrink = 1 / (1 + p.y * 0.9);
    const sh = this.project(p.x, 0, 0);
    if (sh) {
      ctx.beginPath();
      ctx.ellipse(sh.x, sh.y, 0.55 * sh.s * shrink, 0.16 * sh.s * shrink, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(0,0,0,${0.16 * shrink})`;
      ctx.fill();
    }

    // pose points -> world -> screen (player plane z = 0)
    const wp = (pt) => this.project(p.x + pt.x, pt.y + p.y, 0);
    ctx.strokeStyle = '#111111';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const s0 = this.focal / CAM.ZBACK;
    ctx.lineWidth = Math.max(2, 0.1 * s0);

    for (const [a, b] of pose.segments) {
      const pa = wp(a), pb = wp(b);
      if (!pa || !pb) continue;
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
    }
    const head = wp(pose.head);
    if (head) {
      ctx.beginPath();
      ctx.arc(head.x, head.y, Math.max(2.5, pose.head.r * s0), 0, Math.PI * 2);
      ctx.fillStyle = '#111111';
      ctx.fill();
    }
  }
}

// ------------------------------------------------------------- poses ----
// Stickman poses in local space: x = lateral offset, y = height above the
// feet. Points are objects {x, y}; the head carries an r (radius) field.
// A lean (during lane changes) shears points upward toward the travel
// direction. Everything is applied pointwise — never to segment arrays.
function buildPose(p, distance) {
  const P = (x, y) => ({ x, y });
  const HR = { run: 0.14, slide: 0.12, jump: 0.14, dead: 0.14 };
  const seg = (a, b) => [a, b];

  const LANE_X = [-2, 0, 2];
  const targetX = LANE_X[p.lane];
  const dLean = targetX - p.x;
  const leanDir = Math.abs(dLean) < 0.01 ? 0 : Math.sign(dLean);
  const leanMag = Math.min(1, Math.abs(dLean) / 1.4);
  const lean = (pt) => P(pt.x + leanDir * 0.16 * leanMag * (pt.y / 1.8), pt.y);
  const leanAll = (segs) => segs.map(([a, b]) => [lean(a), lean(b)]);

  // ---- DEAD: collapsed on the road
  if (p.dead) {
    const hip = P(0, 0.2), neck = P(0.3, 0.16);
    return {
      segments: [
        seg(hip, neck),
        seg(hip, P(0.14, 0.3)), seg(P(0.14, 0.3), P(0.3, 0.34)),
        seg(hip, P(-0.1, 0.28)), seg(P(-0.1, 0.28), P(-0.3, 0.12)),
        seg(neck, P(0.4, 0.32)), seg(P(0.4, 0.32), P(0.56, 0.2)),
        seg(neck, P(0.16, 0.05)), seg(P(0.16, 0.05), P(0.34, 0.02)),
      ],
      head: { x: 0.48, y: 0.14, r: HR.dead },
    };
  }

  // ---- SLIDE: low crouch, legs forward
  if (p.sliding) {
    const hip = P(0, 0.3), neck = P(0.03, 0.56);
    return {
      segments: [
        seg(hip, neck),
        seg(hip, P(0.22, 0.22)), seg(P(0.22, 0.22), P(0.34, 0.1)),
        seg(hip, P(-0.2, 0.2)), seg(P(-0.2, 0.2), P(-0.32, 0.08)),
        seg(neck, P(0.24, 0.4)), seg(P(0.24, 0.4), P(0.32, 0.52)),
        seg(neck, P(-0.22, 0.38)), seg(P(-0.22, 0.38), P(-0.3, 0.5)),
      ],
      head: { x: 0.05, y: 0.6, r: HR.slide },
    };
  }

  // ---- JUMP: tucked legs, arms up
  if (p.airborne) {
    const hip = P(0, 1.0), neck = P(0, 1.5);
    const segs = [
      seg(hip, neck),
      seg(hip, P(0.2, 0.72)), seg(P(0.2, 0.72), P(0.12, 0.42)),
      seg(hip, P(-0.2, 0.72)), seg(P(-0.2, 0.72), P(-0.12, 0.42)),
      seg(neck, P(0.2, 1.46)), seg(P(0.2, 1.46), P(0.34, 1.72)), seg(P(0.34, 1.72), P(0.4, 1.95)),
      seg(neck, P(-0.2, 1.46)), seg(P(-0.2, 1.46), P(-0.34, 1.72)), seg(P(-0.34, 1.72), P(-0.4, 1.95)),
    ];
    const head = { x: 0, y: 1.7, r: HR.jump };
    return { segments: leanAll(segs), head: lean(head) };
  }

  // ---- RUNNING: phase-locked legs & arms with a slight bob
  const phi = distance * 1.9;
  const bob = 0.05 * Math.abs(Math.sin(phi));
  const hipY = 0.92 + bob, neckY = 1.44 + bob;
  const hip = P(0, hipY), neck = P(0, neckY);
  const segs = [seg(hip, neck)];
  for (const k of [0, 1]) {
    const sgn = k === 0 ? 1 : -1;
    const ph = phi + k * Math.PI;
    const lift = Math.max(0, Math.sin(ph));
    segs.push(
      seg(P(sgn * 0.09, hipY), P(sgn * 0.13 + 0.04 * Math.sin(ph), hipY - 0.42 + 0.1 * lift)),
      seg(P(sgn * 0.13 + 0.04 * Math.sin(ph), hipY - 0.42 + 0.1 * lift),
          P(sgn * 0.15 + 0.07 * Math.sin(ph), Math.max(0.02, 0.42 * lift))),
      seg(P(sgn * 0.2, neckY - 0.04), P(sgn * 0.27, neckY - 0.32 + 0.08 * lift)),
      seg(P(sgn * 0.27, neckY - 0.32 + 0.08 * lift), P(sgn * 0.31, neckY - 0.5 + 0.3 * lift)),
    );
  }
  return { segments: leanAll(segs), head: lean({ x: 0, y: 1.66 + bob, r: HR.run }) };
}
