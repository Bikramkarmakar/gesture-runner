// App bootstrap: wires camera -> gesture recognizer -> game commands,
// keyboard fallback, screens, main loop, audio, debug.

import { Game } from './game.js';
import { GestureRecognizer } from './gestures.js';
import { CameraSystem, drawPreview } from './camera.js';
import { Renderer } from './renderer.js?v=6';
import { Ui } from './ui.js';
import { Sfx } from './audio.js';
import { solve } from './solver.js';

// Debug handle (spec §38): inspect live state from the devtools console.
window.GR = { game: null, recognizer: null, camera: null, solve };

const game = new Game();
const recognizer = new GestureRecognizer();
const camera = new CameraSystem();
const ui = new Ui();
const sfx = new Sfx(window.localStorage);
window.GR.game = game;
window.GR.recognizer = recognizer;
window.GR.camera = camera;

const gameCanvas = document.getElementById('game-canvas');
const renderer = new Renderer(gameCanvas);
const video = document.getElementById('cam-video');
const camPreviewCanvas = document.getElementById('cam-preview');
const ctCanvas = document.getElementById('ct-canvas');
let lastMpResult = null;

// ------------------------------------------------------------ camera wiring
camera.onStatus = (status, detail) => {
  let text;
  switch (status) {
    case 'starting': text = 'CAMERA: STARTING…'; break;
    case 'ready': text = `CAMERA: READY (hand tracking: ${camera.sourceName === 'local' ? 'local model' : 'CDN fallback'})`; break;
    case 'denied': text = 'CAMERA: ACCESS DENIED — camera access is required for gesture controls. Click START GAME to retry.'; break;
    case 'error': text = 'CAMERA: ' + (detail || 'ERROR'); break;
    default: text = 'CAMERA: OFF';
  }
  ui.setMenuCamStatus(text);
  if (status === 'error') ui.toast(text);
  if (status === 'denied') ui.toast('Camera access is required for gesture controls. Allow the camera and press START again. (In an embedded preview, open the page in its own tab.)', 6000);
};

camera.onObservation = (obs, raw) => {
  lastMpResult = raw;
  const res = recognizer.feed(obs, performance.now());
  if (res.event) {
    game.queueCommand(res.event);
    sfx.play(res.event);
  }
};

function ensureCamera() {
  if (camera.status === 'ready' || camera.status === 'starting') return;
  camera.start(video);
}

// ------------------------------------------------------------ game events
game.on('phase', (phase) => {
  ui.showScreen(phase);
  if (phase === 'GAME_OVER') {
    ui.showGameOver(game);
    sfx.play('gameover');
  }
  if (phase === 'MENU') {
    ui.setBest(game.best);
    // privacy: release the camera when leaving play entirely
    if (camera.status === 'ready') camera.stop();
    lastMpResult = null;
  }
});
game.on('obstaclePassed', () => sfx.play('pass'));

// ------------------------------------------------------------ buttons
const on = (id, fn) => document.getElementById(id).addEventListener('click', fn);

on('btn-start', () => { sfx.ensure(); ensureCamera(); game.start(); });
on('btn-camera-test', () => { sfx.ensure(); ensureCamera(); game.setPhase('CAMERA_TEST'); });
on('btn-ct-back', () => game.exitToMenu());
on('btn-pause', () => game.pause());
on('btn-resume', () => game.resume());
on('btn-exit', () => game.exitToMenu());
on('btn-exit2', () => game.exitToMenu());
on('btn-again', () => { sfx.ensure(); game.start(); });
on('btn-cam-min', () => ui.togglePreview());
for (const muteBtn of ['btn-mute', 'btn-mute-game']) {
  on(muteBtn, () => { const m = !sfx.muted; sfx.setMuted(m); ui.setMuted(m); if (!m) sfx.ensure(); });
}
ui.setMuted(sfx.muted);
ui.setBest(game.best);

// ------------------------------------------------------------ keyboard
const KEYMAP = {
  ArrowLeft: 'LEFT', a: 'LEFT', A: 'LEFT',
  ArrowRight: 'RIGHT', d: 'RIGHT', D: 'RIGHT',
  ArrowUp: 'JUMP', w: 'JUMP', W: 'JUMP', ' ': 'JUMP',
  ArrowDown: 'SLIDE', s: 'SLIDE', S: 'SLIDE',
};
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
    if (game.phase === 'PLAYING') game.pause();
    else if (game.phase === 'PAUSED') game.resume();
    return;
  }
  if (e.key === 'm' || e.key === 'M') {
    const m = !sfx.muted; sfx.setMuted(m); ui.setMuted(m);
    return;
  }
  if (e.key === '`') { ui.toggleDebug(); return; }
  const cmd = KEYMAP[e.key];
  if (cmd && game.phase === 'PLAYING') {
    e.preventDefault();
    game.queueCommand(cmd);
    sfx.play(cmd);
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.phase === 'PLAYING') game.pause();
});
window.addEventListener('blur', () => { if (game.phase === 'PLAYING') game.pause(); });

// ------------------------------------------------------------ main loop
let last = performance.now();

function frame(now) {
  const dt = (now - last) / 1000;
  last = now;

  game.update(dt);
  if (game.phase !== 'MENU' && game.phase !== 'CAMERA_TEST') renderer.render(game);

  ui.tick(game, recognizer, now);

  // camera preview (small panel during play, large on camera-test screen)
  if (camera.status === 'ready') {
    if (game.phase === 'CAMERA_TEST') {
      drawPreview(ctCanvas, video, lastMpResult);
      ui.cameraTest(lastMpResult ? lastMpResult.landmarks.length : 0, recognizer.confirmed, null);
    } else if (!ui.refs.camPanel.classList.contains('minimized') && game.phase !== 'MENU') {
      drawPreview(camPreviewCanvas, video, lastMpResult);
    }
    ui.camLabels(lastMpResult ? lastMpResult.landmarks.length : 0, recognizer.confirmed);
  }

  if (ui.debugVisible && (game.phase === 'PLAYING' || game.phase === 'PAUSED')) {
    const p = game.player;
    const near = game.nearestObstacle();
    const rawHands = lastMpResult && lastMpResult.raw ? lastMpResult.raw : [];
    const lines = [
      `fps≈${(1000 / Math.max(1, now - (frame._pt || now - 16))).toFixed(0)}`,
      `hands: ${rawHands.length}${rawHands.map((h, i) => ` | hand${i}: palm=(${h.palm.x.toFixed(2)},${h.palm.y.toFixed(2)})`).join('')}`,
      `candidate/confirmed: ${recognizer.candidate} / ${recognizer.confirmed}  armed=${recognizer.armed}`,
      `last event: ${recognizer.lastEvent || '-'}  player.state: ${p.state}`,
      `lane: ${p.lane}  x=${p.x.toFixed(2)}  y=${p.y.toFixed(2)}  vy=${p.vy.toFixed(2)}  slideT=${p.slideTimer.toFixed(2)}`,
      `speed: ${game.speed.toFixed(1)} u/s  level: ${game.level.toFixed(2)}  distance: ${game.distance.toFixed(0)}`,
      `obstacles: ${game.obstacles.length}  sections: ${game.sectionsSpawned}  queue: ${game.queue.length}`,
      `nearest: ${near ? `${near.ob.type} z=${near.z.toFixed(2)}` : '-'}`,
      `collision: ${game.lastCollision ? JSON.stringify(game.lastCollision) : 'none'}`,
      `camera: ${camera.status}${camera.sourceName ? ' (' + camera.sourceName + ')' : ''}`,
    ];
    ui.debug(lines.join('\n'), now);
  }
  frame._pt = now;

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
