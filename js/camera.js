// Camera + hand tracking.
//
// - getUserMedia only after the user asks for it (START / CAMERA TEST).
// - Frames stay in the browser: MediaPipe Tasks Vision runs locally in WASM.
//   The library (WASM + hand_landmarker.task model) is vendored under
//   assets/ and loaded from there first; a CDN is only a fallback.
// - Nothing is recorded, stored, or uploaded. stop() releases the camera.
//
// Landmark coordinates are converted to *mirrored preview space*
// (x' = 1 - x), which is what the user sees in the selfie preview, so
// "left hand on the left side of the preview" maps to LEFT.

const VERSION = '1.0.1';
// Anchored to this module's URL: dynamic import() resolves specifiers
// relative to the importing module, not the document.
const ROOT = new URL('..', import.meta.url).href;
const SOURCES = [
  {
    name: 'local',
    bundle: new URL('assets/vendor/tasks-vision/vision_bundle.mjs', ROOT).href,
    wasm: new URL('assets/vendor/tasks-vision/', ROOT).href,
    model: new URL('assets/models/hand_landmarker.task', ROOT).href,
  },
  {
    name: 'cdn',
    bundle: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/vision_bundle.mjs`,
    wasm: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`,
    model: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  },
];

const PALM_IDX = [0, 5, 9, 13, 17];

export class CameraSystem {
  constructor() {
    this.status = 'idle'; // idle | starting | ready | denied | error
    this.error = null;
    this.sourceName = null;
    this.stream = null;
    this.landmarker = null;
    this.video = null;
    this.running = false;
    this.lastVideoTime = -1;
    this._ts = 0;
    this._raf = 0;
    this.onObservation = null; // ({hands:[{x,y}...], raw}) => void
    this.onStatus = null;      // (status, detail) => void
  }

  _setStatus(s, detail) {
    this.status = s;
    if (this.onStatus) this.onStatus(s, detail);
  }

  async start(videoEl) {
    if (this.running) return;
    this.video = videoEl;
    this._setStatus('starting');
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('getUserMedia is not available in this browser/context.');
      }
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      });
      videoEl.srcObject = this.stream;
      videoEl.muted = true;
      await videoEl.play();

      await this._loadModel();
      this.running = true;
      this._setStatus('ready');
      this._loop();
    } catch (err) {
      this.stop();
      if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError' || err.name === 'PermissionDeniedError')) {
        this._setStatus('denied', err.message || String(err));
      } else {
        this.error = err;
        this._setStatus('error', err && err.message ? err.message : String(err));
      }
    }
  }

  async _loadModel() {
    let lastErr = null;
    for (const src of SOURCES) {
      try {
        const mod = await import(/* @vite-ignore */ src.bundle);
        const { FilesetResolver, HandLandmarker } = mod;
        const fileset = await FilesetResolver.forVisionTasks(src.wasm);
        let made = null, loadErr = null;
        for (const delegate of ['GPU', 'CPU']) {
          try {
            made = await HandLandmarker.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: src.model, delegate },
              runningMode: 'VIDEO',
              numHands: 2,
              minHandDetectionConfidence: 0.5,
              minHandPresenceConfidence: 0.5,
              minTrackingConfidence: 0.5,
            });
            break;
          } catch (e) { loadErr = e; }
        }
        if (!made) throw loadErr || new Error('HandLandmarker creation failed');
        this.landmarker = made;
        this.sourceName = src.name;
        return;
      } catch (e) {
        lastErr = e;
      }
    }
    throw new Error(`Hand tracking model could not be loaded (${lastErr ? lastErr.message : 'unknown'}).`);
  }

  _loop() {
    if (!this.running) return;
    const step = () => {
      if (!this.running) return;
      const video = this.video;
      if (video && video.readyState >= 2 && video.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = video.currentTime;
        this._ts = Math.max(performance.now(), this._ts + 1);
        try {
          const res = this.landmarker.detectForVideo(video, this._ts);
          if (this.onObservation) this.onObservation(this.toObservation(res), res);
        } catch (e) {
          console.error('detect error', e);
        }
      }
      const schedule = video && video.requestVideoFrameCallback
        ? () => video.requestVideoFrameCallback(step)
        : () => requestAnimationFrame(step);
      schedule();
    };
    if (this.video && this.video.requestVideoFrameCallback) this.video.requestVideoFrameCallback(step);
    else this._raf = requestAnimationFrame(step);
  }

  // MediaPipe result -> observation for the pure GestureRecognizer.
  toObservation(res) {
    const hands = [];
    const raw = [];
    const lmsArr = (res && res.landmarks) || [];
    for (let i = 0; i < lmsArr.length; i++) {
      const lms = lmsArr[i];
      let px = 0, py = 0;
      for (const idx of PALM_IDX) { px += lms[idx].x; py += lms[idx].y; }
      px /= PALM_IDX.length; py /= PALM_IDX.length;
      hands.push({ x: 1 - px, y: py }); // mirrored preview space
      raw.push({ palm: { x: px, y: py }, count: lms.length });
    }
    return { hands, raw };
  }

  stop() {
    this.running = false;
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.video) this.video.srcObject = null;
    this.lastVideoTime = -1;
    if (this.status !== 'idle' && this.status !== 'denied' && this.status !== 'error') this._setStatus('idle');
  }
}

// Mirrored preview painter (video + landmark dots). B/W theme.
export function drawPreview(canvas, video, mpResult) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  if (video && video.readyState >= 2) {
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, w, h);
    ctx.restore();
  } else {
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, w, h);
    return;
  }
  // dim + grayscale-ish for the b/w identity
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(0, 0, w, h);

  const lmsArr = (mpResult && mpResult.landmarks) || [];
  for (const lms of lmsArr) {
    let px = 0, py = 0;
    for (const idx of PALM_IDX) { px += lms[idx].x; py += lms[idx].y; }
    px /= PALM_IDX.length; py /= PALM_IDX.length;
    const raised = py < 0.55;
    const x = (1 - px) * w, y = py * h;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    if (raised) { ctx.fillStyle = '#111'; ctx.fill(); }
    else { ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5; ctx.stroke(); }
    // wrist marker
    const wx = (1 - lms[0].x) * w, wy = lms[0].y * h;
    ctx.fillStyle = '#111';
    ctx.fillRect(wx - 2, wy - 2, 4, 4);
  }
  // frame border
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);
}
