// Canvas renderer: minimalist black & white pseudo-3D endless runner.
// Perspective projection: scale = FOCAL / (z + CAM_ZBACK). The player sits at
// z = 0; the camera floats behind and above, looking at a vanishing point.

const CAM = { HEIGHT: 4.0, ZBACK: 5.1, FOCAL_K: 0.85, HORIZON_K: 0.22 };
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

  poly(pts, fill, stroke = null, lineW = 1) {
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
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineW;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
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
    this.drawGuardrails(distance, zNear, zFar);
  }

  drawGuardrails(distance, zNear, zFar) {
    const period = 4;
    const postHW = 0.085;
    const postHD = 0.085;
    const postH = 0.84;
    const railHW = 0.05;
    const k0 = Math.floor((distance + zNear) / period);
    const k1 = Math.ceil((distance + zFar) / period);

    for (const side of [-1, 1]) {
      const xc = side * (ROAD_HALF + 0.36);
      const pIn = xc - side * postHW;
      const pOut = xc + side * postHW;
      const rIn = xc - side * railHW;
      const rOut = xc + side * railHW;

      // shaded shoulder strip + continuous guardrail shadow on the ground
      this.poly([
        [side * (ROAD_HALF + EDGE), 0, zNear], [side * (ROAD_HALF + 0.68), 0, zNear],
        [side * (ROAD_HALF + 0.68), 0, zFar], [side * (ROAD_HALF + EDGE), 0, zFar],
      ], 'rgba(0,0,0,0.06)');
      this.poly([
        [xc - side * 0.14, 0, zNear], [xc + side * 0.26, 0, zNear],
        [xc + side * 0.26, 0, zFar], [xc - side * 0.14, 0, zFar],
      ], 'rgba(0,0,0,0.18)');

      for (let k = k1; k >= k0; k--) {
        const zPost = k * period - distance;
        const za = Math.max(zPost + postHD, zNear);
        const zb = Math.min(zPost + period - postHD, zFar);

        // rail bay between post k and post k+1
        if (zb > za) {
          const ref = this.project(rIn, 0.5, za);
          const lw = ref ? Math.max(0.65, 0.017 * ref.s) : 0.75;
          const striped = ((k % 2) + 2) % 2 === 1;

          // darker lower rail + upper hazard-striped rail
          this.drawGuardrailBar(rIn, rOut, 0.24, 0.38, za, zb, lw, false, k * period - distance, '#b8b8b8', '#cfcfcf');
          this.drawGuardrailBar(rIn, rOut, 0.56, 0.72, za, zb, lw, striped, k * period - distance, '#d8d8d8', '#e6e6e6');
        }

        // 3D rectangular guardrail post at zPost with dark grounded base shoe
        const zPF = zPost - postHD;
        const zPB = zPost + postHD;
        if (zPF >= zNear && zPost <= zFar) {
          const ref = this.project(pIn, 0, zPF);
          const lw = ref ? Math.max(0.7, 0.019 * ref.s) : 0.75;
          const baseH = 0.10;
          const bIn = xc - side * (postHW * 1.14);
          const bOut = xc + side * (postHW * 1.14);
          const zBF = zPost - postHD * 1.12;
          const zBB = zPost + postHD * 1.12;

          this.poly([
            [bIn - side * 0.03, 0, zBF - 0.06], [bOut + side * 0.06, 0, zBF - 0.06],
            [bOut + side * 0.06, 0, zBB + 0.08], [bIn - side * 0.03, 0, zBB + 0.08],
          ], 'rgba(0,0,0,0.24)');
          this.poly([
            [pIn, 0, zPF], [pIn, postH, zPF],
            [pIn, postH, zPB], [pIn, 0, zPB],
          ], '#bebebe', '#111111', lw);
          this.poly([
            [pIn, postH, zPF], [pOut, postH, zPF],
            [pOut, postH, zPB], [pIn, postH, zPB],
          ], '#e6e6e6', '#111111', lw);
          this.poly([
            [pIn, 0, zPF], [pOut, 0, zPF],
            [pOut, postH, zPF], [pIn, postH, zPF],
          ], '#d6d6d6', '#111111', lw);

          // dark anchor footing at base of post
          this.poly([
            [bIn, 0, zBF], [bIn, baseH, zBF],
            [bIn, baseH, zBB], [bIn, 0, zBB],
          ], '#1c1c1c', '#111111', lw * 0.8);
          this.poly([
            [bIn, 0, zBF], [bOut, 0, zBF],
            [bOut, baseH, zBF], [bIn, baseH, zBF],
          ], '#2b2b2b', '#111111', lw * 0.8);
        }
      }
    }
  }

  drawGuardrailBar(xIn, xOut, yBot, yTop, za, zb, lw, striped, bayZ0, sideFill = '#d6d6d6', topFill = '#e4e4e4') {
    // top face of rail
    this.poly([
      [xIn, yTop, za], [xOut, yTop, za],
      [xOut, yTop, zb], [xIn, yTop, zb],
    ], topFill, '#111111', lw);

    // inner road-facing side face
    const quad = [
      [xIn, yBot, za], [xIn, yTop, za],
      [xIn, yTop, zb], [xIn, yBot, zb],
    ];
    this.poly(quad, striped ? '#ffffff' : sideFill);

    // diagonal black stripes locked in bay space on alternating bays
    if (striped && za < 36) {
      const ctx = this.ctx;
      const pts = quad.map(([x, y, z]) => this.project(x, y, z));
      if (pts.every(Boolean)) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.clip();

        const pitch = 0.90;
        const stripeD = 0.42;
        const slant = 0.34;
        for (let j = 0; j < 4; j++) {
          const zd0 = bayZ0 + 0.22 + j * pitch;
          const zd1 = zd0 + stripeD;
          if (zd1 + slant < za || zd0 > zb) continue;
          this.poly([
            [xIn, yBot, zd0],
            [xIn, yBot, zd1],
            [xIn, yTop, zd1 + slant],
            [xIn, yTop, zd0 + slant],
          ], '#111111');
        }
        ctx.restore();
      }
    }

    this.poly(quad, null, '#111111', lw);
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
    const { xMin, xMax, halfD } = ob;
    const zNear = z - halfD, zFar = z + halfD;
    // ground shadow clamped inside the obstacle's lane bounds
    this.poly([
      [xMin + 0.02, 0, zNear - 0.14], [xMax - 0.02, 0, zNear - 0.14],
      [xMax - 0.02, 0, zFar + 0.16], [xMin + 0.02, 0, zFar + 0.16],
    ], ob.type === 'gate' ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.12)');

    const ref = this.project(xMin, 0, zNear);
    const lw = ref ? Math.max(1, 0.024 * ref.s) : 1;

    if (ob.type === 'hurdle') this.drawHurdle(ob, z, lw);
    else if (ob.type === 'gate') this.drawGate(ob, z, lw);
    else this.drawBlock(ob, z, lw);
  }

  drawHazardBar(xMin, xMax, yBot, yTop, zNear, zFar, lw, opts = {}) {
    const tl = this.project(xMin, yTop, zNear);
    const br = this.project(xMax, yBot, zNear);
    if (!tl || !br) return;

    // 3D depth faces (visible side + top)
    if (xMin > 0) {
      this.poly([
        [xMin, yBot, zNear], [xMin, yTop, zNear],
        [xMin, yTop, zFar], [xMin, yBot, zFar],
      ], '#a8a8a8', '#111111', lw);
    }
    if (xMax < 0) {
      this.poly([
        [xMax, yBot, zNear], [xMax, yTop, zNear],
        [xMax, yTop, zFar], [xMax, yBot, zFar],
      ], '#a8a8a8', '#111111', lw);
    }
    if (yTop < CAM.HEIGHT) {
      this.poly([
        [xMin, yTop, zNear], [xMax, yTop, zNear],
        [xMax, yTop, zFar], [xMin, yTop, zFar],
      ], '#dcdcdc', '#111111', lw);
    }

    const ctx = this.ctx;
    const x = tl.x, y = tl.y, w = br.x - tl.x, h = br.y - tl.y;
    if (w <= 0.5 || h <= 0.5) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, w, h);

    if (w > 5 && h > 2.5) {
      const pxPerUnit = w / Math.max(0.01, xMax - xMin);
      const pitchPx = 0.34 * pxPerUnit;
      const stripePx = 0.17 * pxPerUnit;
      const slantPx = h * 0.85;

      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();

      ctx.fillStyle = '#111111';
      for (let sx = x - slantPx; sx < x + w + pitchPx; sx += pitchPx) {
        ctx.beginPath();
        ctx.moveTo(sx, y + h);
        ctx.lineTo(sx + stripePx, y + h);
        ctx.lineTo(sx + stripePx + slantPx, y);
        ctx.lineTo(sx + slantPx, y);
        ctx.closePath();
        ctx.fill();
      }

      if (opts.bottomRim) {
        const rimH = Math.max(1.5, h * 0.17);
        ctx.fillStyle = '#b8b8b8';
        ctx.fillRect(x, y + h - rimH, w, rimH);
        if (h > 8) {
          ctx.strokeStyle = '#111111';
          ctx.lineWidth = Math.max(1, lw * 0.75);
          ctx.beginPath();
          ctx.moveTo(x, y + h - rimH);
          ctx.lineTo(x + w, y + h - rimH);
          ctx.stroke();
        }
      }
      ctx.restore();
    } else {
      ctx.fillStyle = '#222222';
      ctx.fillRect(x, y, w, h);
    }

    ctx.strokeStyle = '#111111';
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.strokeRect(x, y, w, h);
  }

  drawStrut(x0, y0, z0, x1, y1, z1, halfW, fill, lw) {
    this.poly([
      [x0 - halfW, y0, z0], [x0 + halfW, y0, z0],
      [x1 + halfW, y1, z1], [x1 - halfW, y1, z1],
    ], fill, '#111111', lw);
  }

  drawHurdle(ob, z, lw) {
    const { xMin, xMax, top, halfD } = ob;
    const zNear = z - halfD * 0.45, zFar = z + halfD * 0.45;
    const zLegF = z - halfD * 0.55, zLegB = z + halfD * 0.85;
    const legHW = 0.045;
    const xLF = xMin + 0.06, xLB = xMin + 0.14, xLT = xMin + 0.09;
    const xRF = xMax - 0.06, xRB = xMax - 0.14, xRT = xMax - 0.09;

    // back A-frame struts + horizontal tie bars
    this.drawStrut(xLB, 0, zLegB, xLT, top - 0.02, zLegF, legHW * 0.9, '#b8b8b8', lw);
    this.drawStrut(xRB, 0, zLegB, xRT, top - 0.02, zLegF, legHW * 0.9, '#b8b8b8', lw);
    for (const [xf, xb] of [[xLF, xLB], [xRF, xRB]]) {
      this.poly([
        [xf, 0.28, zLegF], [xb, 0.28, zLegB],
        [xb, 0.34, zLegB], [xf, 0.34, zLegF],
      ], '#c8c8c8', '#111111', lw);
    }

    // striped hurdle crossbar (top = 0.90)
    this.drawHazardBar(xMin + 0.08, xMax - 0.08, top - 0.30, top, zNear, zFar, lw);

    // front upright legs + dark foot pads
    this.drawStrut(xLF, 0, zLegF, xLT, top, zLegF, legHW, '#d8d8d8', lw);
    this.drawStrut(xRF, 0, zLegF, xRT, top, zLegF, legHW, '#d8d8d8', lw);
    this.drawStrut(xLF, 0, zLegF, xLF, 0.06, zLegF, legHW * 1.15, '#111111', lw * 0.7);
    this.drawStrut(xRF, 0, zLegF, xRF, 0.06, zLegF, legHW * 1.15, '#111111', lw * 0.7);
  }

  drawGate(ob, z, lw) {
    const { xMin, xMax, bottom, halfD } = ob;
    const zNear = z - halfD * 0.55, zFar = z + halfD * 0.55;
    const barTop = bottom + 0.48;
    const poleTop = CAM.HEIGHT;
    const poleX = [xMin + 0.20, xMax - 0.20];

    // hanging hazard-striped beam (bottom = 1.00)
    this.drawHazardBar(xMin, xMax, bottom, barTop, zNear, zFar, lw, { bottomRim: true });

    // twin suspension poles + mounting collars anchored to the upper border
    for (const px of poleX) {
      this.drawStrut(px, barTop, z, px, poleTop, z, 0.042, '#d4d4d4', lw);
      this.drawStrut(px, barTop, z, px, barTop + 0.08, z, 0.078, '#b4b4b4', lw);
    }
  }

  drawBlock(ob, z, lw) {
    const { xMin, xMax, bottom, top, halfD } = ob;
    const zNear = z - halfD, zFar = z + halfD;
    const bx0 = xMin + 0.06, bx1 = xMax - 0.06;

    // 3D solid barricade body (shows height 0..2.4 is completely impassable)
    if (bx0 > 0) {
      this.poly([
        [bx0, bottom, zNear], [bx0, top, zNear],
        [bx0, top, zFar], [bx0, bottom, zFar],
      ], '#a0a0a0', '#111111', lw);
    }
    if (bx1 < 0) {
      this.poly([
        [bx1, bottom, zNear], [bx1, top, zNear],
        [bx1, top, zFar], [bx1, bottom, zFar],
      ], '#a0a0a0', '#111111', lw);
    }
    if (top < CAM.HEIGHT) {
      this.poly([
        [bx0, top, zNear], [bx1, top, zNear],
        [bx1, top, zFar], [bx0, top, zFar],
      ], '#d4d4d4', '#111111', lw);
    }
    this.poly([
      [bx0, bottom + 0.12, zNear], [bx1, bottom + 0.12, zNear],
      [bx1, top, zNear], [bx0, top, zNear],
    ], '#e4e4e4', '#111111', lw);

    // inner X-brace lines on the barricade body
    const ctx = this.ctx;
    const pBL = this.project(bx0 + 0.08, bottom + 0.16, zNear);
    const pTR = this.project(bx1 - 0.08, top - 0.10, zNear);
    const pBR = this.project(bx1 - 0.08, bottom + 0.16, zNear);
    const pTL = this.project(bx0 + 0.08, top - 0.10, zNear);
    if (pBL && pTR && pBR && pTL) {
      ctx.strokeStyle = '#9a9a9a';
      ctx.lineWidth = Math.max(1, lw * 0.85);
      ctx.beginPath();
      ctx.moveTo(pBL.x, pBL.y); ctx.lineTo(pTR.x, pTR.y);
      ctx.moveTo(pBR.x, pBR.y); ctx.lineTo(pTL.x, pTL.y);
      ctx.stroke();
    }

    // sturdy side stanchions + base feet clamped inside [xMin, xMax]
    const postHW = 0.055;
    const xL = xMin + postHW, xR = xMax - postHW;
    this.drawStrut(xL, 0, zNear, xL, top, zNear, postHW, '#cccccc', lw);
    this.drawStrut(xR, 0, zNear, xR, top, zNear, postHW, '#cccccc', lw);
    this.drawStrut(xL, 0, zNear, xL, 0.09, zNear, postHW * 1.1, '#111111', lw * 0.7);
    this.drawStrut(xR, 0, zNear, xR, 0.09, zNear, postHW * 1.1, '#111111', lw * 0.7);

    // two hazard-striped crossbars mounted across the front
    const zRailNear = zNear - 0.03;
    this.drawHazardBar(xMin + 0.02, xMax - 0.02, 0.52, 0.94, zRailNear, zNear, lw);
    this.drawHazardBar(xMin + 0.02, xMax - 0.02, 1.64, 2.06, zRailNear, zNear, lw);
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
