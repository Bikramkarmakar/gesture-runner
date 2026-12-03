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
    ctx.fillStyle = '#111111';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const s0 = this.focal / CAM.ZBACK;
    ctx.lineWidth = Math.max(2.2, 0.11 * s0);

    for (const [a, b] of pose.segments) {
      const pa = wp(a), pb = wp(b);
      if (!pa || !pb) continue;
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
    }

    // Soft joint nubs (elbows / knees / hands)
    const jointR = Math.max(1.4, 0.035 * s0);
    for (const j of pose.joints || []) {
      const pj = wp(j);
      if (!pj) continue;
      ctx.beginPath();
      ctx.arc(pj.x, pj.y, jointR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Chunky boots are part of the character silhouette, so draw them in
    // every pose rather than letting the feet turn into plain end-caps.
    for (const b of pose.boots || []) {
      const pb = wp(b);
      if (!pb) continue;
      const bw = Math.max(3, 0.115 * s0);
      const bh = Math.max(2.5, 0.075 * s0);
      ctx.save();
      ctx.translate(pb.x, pb.y);
      ctx.rotate(b.ang || 0);
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.ellipse(bw * 0.08, -bh * 0.24, bw * 0.82, bh, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7a7a7a';
      ctx.beginPath();
      ctx.roundRect(-bw * 0.72, bh * 0.25, bw * 1.5, Math.max(1.5, bh * 0.36), bh * 0.16);
      ctx.fill();
      ctx.restore();
    }

    const head = wp(pose.head);
    if (head) {
      const hr = Math.max(3.5, pose.head.r * s0);
      // One continuous hair shape keeps the silhouette readable during fast
      // movement. Separate triangles looked like they were vibrating around
      // the head, especially as the player changed lanes.
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.moveTo(head.x - hr * 0.94, head.y + hr * 0.32);
      ctx.quadraticCurveTo(head.x - hr * 1.14, head.y - hr * 0.08, head.x - hr * 0.84, head.y - hr * 0.28);
      ctx.lineTo(head.x - hr * 1.10, head.y - hr * 0.63);
      ctx.quadraticCurveTo(head.x - hr * 0.70, head.y - hr * 0.57, head.x - hr * 0.46, head.y - hr * 0.82);
      ctx.lineTo(head.x - hr * 0.20, head.y - hr * 1.34);
      ctx.quadraticCurveTo(head.x + hr * 0.10, head.y - hr * 0.98, head.x + hr * 0.32, head.y - hr * 1.30);
      ctx.lineTo(head.x + hr * 0.73, head.y - hr * 0.98);
      ctx.quadraticCurveTo(head.x + hr * 0.60, head.y - hr * 0.65, head.x + hr * 1.05, head.y - hr * 0.50);
      ctx.lineTo(head.x + hr * 0.84, head.y - hr * 0.18);
      ctx.quadraticCurveTo(head.x + hr * 1.12, head.y + hr * 0.10, head.x + hr * 0.92, head.y + hr * 0.34);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.arc(head.x, head.y, hr, 0, Math.PI * 2);
      ctx.fill();

      // Crescent smile with teeth (reference mouth)
      if (!pose.hideFace) {
        const mx = head.x;
        const my = head.y + hr * 0.28;
        const mw = hr * 0.58;
        const mh = hr * 0.28;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(mx - mw, my);
        ctx.quadraticCurveTo(mx, my + mh * 1.6, mx + mw, my);
        ctx.quadraticCurveTo(mx, my + mh * 0.35, mx - mw, my);
        ctx.fill();
        // vertical tooth ticks
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = Math.max(1, 0.03 * s0);
        for (let i = -2; i <= 2; i++) {
          const x = mx + i * mw * 0.28;
          const top = my + mh * 0.15;
          const bot = my + mh * (0.55 + (Math.abs(i) === 2 ? -0.1 : 0.15));
          ctx.beginPath();
          ctx.moveTo(x, top);
          ctx.lineTo(x, bot);
          ctx.stroke();
        }
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = Math.max(2.2, 0.11 * s0);
        ctx.fillStyle = '#111111';
      }
    }
  }
}

// ------------------------------------------------------------- poses ----
// Stickman poses in local space: x = lateral offset, y = height above the
// feet. Points are {x, y}; head has r. Boots are {x, y, ang}.
// Run cycle is a narrow vertical pump (rear view) — knees stay under the
// hips so it reads as running forward, not a wide crab scuttle.
function buildPose(p, distance) {
  const P = (x, y) => ({ x, y });
  const HR = { run: 0.21, slide: 0.19, jump: 0.21, dead: 0.19 };
  const seg = (a, b) => [a, b];
  const boot = (x, y, ang = 0) => ({ x, y, ang });

  const LANE_X = [-2, 0, 2];
  const targetX = LANE_X[p.lane];
  const dLean = targetX - p.x;
  const leanDir = Math.abs(dLean) < 0.01 ? 0 : Math.sign(dLean);
  const leanMag = Math.min(1, Math.abs(dLean) / 1.4);
  const lean = (pt) => {
    const out = P(pt.x + leanDir * 0.16 * leanMag * (pt.y / 1.8), pt.y);
    if (pt.r != null) out.r = pt.r;
    if (pt.ang != null) out.ang = pt.ang;
    return out;
  };
  const leanAll = (segs) => segs.map(([a, b]) => [lean(a), lean(b)]);
  const leanPts = (pts) => pts.map(lean);

  // ---- DEAD: collapsed on the road
  if (p.dead) {
    const hip = P(0, 0.24), neck = P(0.32, 0.28);
    const kneeR = P(0.18, 0.36), footR = P(0.38, 0.30);
    const kneeL = P(-0.14, 0.34), footL = P(-0.34, 0.14);
    const elbowR = P(0.46, 0.38), handR = P(0.62, 0.26);
    const elbowL = P(0.20, 0.10), handL = P(0.40, 0.06);
    return {
      segments: [
        seg(hip, neck),
        seg(hip, kneeR), seg(kneeR, footR),
        seg(hip, kneeL), seg(kneeL, footL),
        seg(neck, elbowR), seg(elbowR, handR),
        seg(neck, elbowL), seg(elbowL, handL),
      ],
      joints: [kneeR, kneeL, elbowR, handR, elbowL, handL, hip],
      boots: [boot(footR.x, footR.y, 0.6), boot(footL.x, footL.y, -0.4)],
      head: { x: 0.52, y: 0.30, r: HR.dead },
      hideFace: true,
    };
  }

  // ---- SLIDE: low crouch, legs tucked, arms bracing
  if (p.sliding) {
    const hip = P(0, 0.28), neck = P(0.04, 0.52);
    const kneeR = P(0.20, 0.20), footR = P(0.32, 0.08);
    const kneeL = P(-0.16, 0.18), footL = P(-0.28, 0.06);
    const elbowR = P(0.24, 0.38), handR = P(0.30, 0.50);
    const elbowL = P(-0.20, 0.36), handL = P(-0.28, 0.48);
    return {
      segments: [
        seg(hip, neck),
        seg(hip, kneeR), seg(kneeR, footR),
        seg(hip, kneeL), seg(kneeL, footL),
        seg(neck, elbowR), seg(elbowR, handR),
        seg(neck, elbowL), seg(elbowL, handL),
      ],
      joints: [kneeR, kneeL, elbowR, handR, elbowL, handL, hip],
      boots: [boot(footR.x, footR.y, 0.2), boot(footL.x, footL.y, -0.2)],
      head: { x: 0.06, y: 0.70, r: HR.slide },
    };
  }

  // ---- JUMP: crouch → launch → apex (arms in V) → land
  if (p.airborne) {
    const apex = 1.667;
    const rising = p.vy >= 0;
    const t = Math.min(1, Math.max(0, p.y / apex));
    const launchBlend = rising ? Math.max(0, 1 - t / 0.35) : 0;
    const landBlend = !rising ? Math.max(0, 1 - t / 0.45) : 0;
    const apexBlend = Math.max(0, 1 - Math.abs(t - 0.85) / 0.35) * (1 - launchBlend) * (1 - landBlend);

    const crouch = Math.max(launchBlend, landBlend);
    const hipY = 0.95 - 0.38 * crouch + 0.06 * apexBlend;
    const neckY = hipY + 0.52 - 0.06 * crouch;
    const hip = P(0, hipY), neck = P(0, neckY);

    // Keep jump legs narrow too — no diamond crab crouch
    const kneeSpread = 0.08 + 0.06 * crouch;
    const kneeDrop = 0.38 - 0.06 * crouch + 0.04 * apexBlend;
    const footSpread = 0.07 + 0.08 * crouch;
    const footY = 0.06 + 0.18 * crouch + 0.16 * apexBlend;
    const push = 0.04 * launchBlend;
    const kneeR = P(kneeSpread + push, hipY - kneeDrop);
    const kneeL = P(-kneeSpread + push * 0.3, hipY - kneeDrop + 0.04 * launchBlend);
    const footR = P(footSpread + push, footY);
    const footL = P(-footSpread + push * 0.2, footY + 0.03 * launchBlend);

    const armOut = 0.16 + 0.08 * crouch + 0.08 * apexBlend;
    const elbowY = neckY - 0.08 + 0.36 * apexBlend - 0.04 * landBlend;
    const handOut = 0.22 + 0.08 * crouch + 0.16 * apexBlend;
    const handY = neckY - 0.28 + 0.95 * apexBlend + 0.08 * landBlend - 0.16 * launchBlend;
    const elbowR = P(armOut, elbowY);
    const elbowL = P(-armOut, elbowY + 0.04 * landBlend);
    const handR = P(handOut, handY);
    const handL = P(-handOut, handY - 0.06 * landBlend);

    const segs = [
      seg(hip, neck),
      seg(hip, kneeR), seg(kneeR, footR),
      seg(hip, kneeL), seg(kneeL, footL),
      seg(neck, elbowR), seg(elbowR, handR),
      seg(neck, elbowL), seg(elbowL, handL),
    ];
    const joints = [kneeR, kneeL, elbowR, handR, elbowL, handL, hip];
    return {
      segments: leanAll(segs),
      joints: leanPts(joints),
      boots: leanPts([boot(footR.x, footR.y, 0.15), boot(footL.x, footL.y, -0.15)]),
      head: lean({ x: 0, y: neckY + 0.24, r: HR.jump }),
    };
  }

  // ---- RUNNING: narrow jog matching the reference sheet
  // From the rear camera, a real run is mostly UP/DOWN (knee lift + plant),
  // not OUTWARD. Keep stance tight; arms pump on opposite phase so one hand
  // sits near the chest while the other drops by the hip.
  const phi = distance * 2.55;
  const bob = 0.05 * Math.abs(Math.sin(phi));
  const hipY = 0.90 + bob;
  const neckY = 1.42 + bob;
  const hip = P(0, hipY), neck = P(0, neckY);

  const limbs = [];
  const joints = [hip];
  const boots = [];
  for (const side of [1, -1]) {
    const ph = phi + (side < 0 ? Math.PI : 0);
    const swing = Math.sin(ph);
    // lift peaks when that leg is recovering (off the ground)
    const lift = 0.5 - 0.5 * Math.cos(ph); // 0..1 smooth
    const high = lift * lift;               // bias toward a crisp knee tuck

    // Legs stay under the body (±0.07). Raised knee tucks inward slightly.
    const hipAttach = P(side * 0.055, hipY);
    const kneeX = side * (0.07 - 0.03 * high);
    const kneeY = hipY - 0.34 + 0.32 * high;
    const footX = side * (0.06 - 0.02 * high);
    const footY = 0.03 + 0.48 * high;
    const knee = P(kneeX, kneeY);
    const foot = P(footX, footY);
    const bang = side * 0.25 * high;

    // Arms opposite the same-side leg; keep them OFF the torso so they read.
    // aSwing > 0 => hand rises toward chest (reference frames 1 / 5).
    const aSwing = -swing;
    const up = Math.max(0, aSwing);
    const down = Math.max(0, -aSwing);
    const elbowX = side * (0.22 + 0.04 * down);
    const elbowY = neckY - 0.12 - 0.06 * up + 0.10 * down;
    const handX = side * (0.18 + 0.06 * down);
    const handY = neckY - 0.08 - 0.22 * up + 0.38 * down;
    const elbow = P(elbowX, elbowY);
    const hand = P(handX, handY);

    limbs.push(
      seg(hipAttach, knee), seg(knee, foot),
      seg(neck, elbow), seg(elbow, hand),
    );
    joints.push(knee, elbow, hand);
    boots.push(boot(foot.x, foot.y, bang));
  }

  return {
    segments: leanAll([seg(hip, neck), ...limbs]),
    joints: leanPts(joints),
    boots: leanPts(boots),
    head: lean({ x: 0, y: neckY + 0.24, r: HR.run }),
  };
}
