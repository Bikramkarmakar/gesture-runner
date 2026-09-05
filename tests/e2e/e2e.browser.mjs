// Headless end-to-end test: real Chromium, real game page, real MediaPipe
// hand-tracking model (locally vendored), virtual (fake-device) webcam.
//
// Chromium's fake webcam shows no human hands, so the camera path is asserted
// to run and report NEUTRAL. Gameplay is driven through the game's real
// keyboard input handler (DOM KeyboardEvents -> queueCommand -> player) by an
// in-page receding-horizon solver controller aligned to the fixed substep,
// which proves the spawned obstacle stream is winnable end-to-end in a real
// browser. Then the controller is switched off: an idle player must collide,
// reach GAME OVER, and restart cleanly.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 8123;
const server = spawn('node', ['server.js'], { cwd: '/home/user/gesture-runner', env: { ...process.env, PORT: String(PORT) }, stdio: 'pipe' });
await sleep(700);

const fail = (m) => { console.error('E2E FAIL:', m); server.kill(); process.exit(1); };

const browser = await chromium.launch({
  headless: true,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-gpu-sandbox',
  ],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.log('pageerror:', e.message));
page.on('console', (msg) => { if (msg.type() === 'error') console.log('console.error:', msg.text()); });

try {
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });

  // --- menu renders
  const title = await page.textContent('h1');
  if (!/GESTURE/i.test(title)) fail('menu title missing');
  await page.screenshot({ path: '/home/user/gesture-runner/e2e-menu.png' });

  // --- camera test: real MediaPipe on the fake webcam stream
  await page.click('#btn-camera-test');
  await page.waitForFunction(() => window.GR && window.GR.camera, null, { timeout: 5000 });
  await page.waitForFunction(() => ['ready', 'denied', 'error'].includes(window.GR.camera.status), null, { timeout: 60000 });
  const camStatus = await page.evaluate(() => ({ status: window.GR.camera.status, source: window.GR.camera.sourceName }));
  console.log('camera status:', camStatus);
  if (camStatus.status !== 'ready') fail('camera/hand-tracking did not become ready: ' + JSON.stringify(camStatus));
  if (camStatus.source !== 'local') fail('expected locally vendored model, got: ' + camStatus.source);

  // let the detector run on the fake stream (no hands -> NEUTRAL)
  await sleep(3000);
  const detect = await page.evaluate(() => ({
    hands: document.getElementById('ct-hands').textContent,
    gesture: document.getElementById('ct-gesture').textContent,
  }));
  console.log('camera-test readout:', detect);
  if (detect.gesture !== 'NONE') fail('expected NEUTRAL on handless fake stream, got ' + detect.gesture);
  await page.screenshot({ path: '/home/user/gesture-runner/e2e-camera-test.png' });

  // --- start playing
  await page.click('#btn-ct-back');
  await sleep(300);
  await page.click('#btn-start');
  await page.waitForFunction(() => window.GR.game.phase === 'PLAYING', null, { timeout: 5000 });

  // --- install the in-page solver driver (per-substep, real DOM key events)
  const installDriver = () => page.evaluate(() => {
    const KEY = { LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', JUMP: 'ArrowUp', SLIDE: 'ArrowDown' };
    const g = window.GR.game;
    window.__unsolvable = false;
    window.__drive = true;
    const origStep = g.step.bind(g);
    g.step = (h) => {
      if (window.__drive && g.phase === 'PLAYING') {
        const D = g.distance, v = g.speed;
        const engaged = g.obstacles.some((o) => { const z = o.d - D; return z > -0.7 && z < 0.7; });
        if (!engaged && !g.player.airborne) {
          const w = g.obstacles
            .filter((o) => o.d - D >= -0.55 && o.d - D < v * 3)
            .map((o) => ({ ...o, d: o.d - D }))
            .sort((a, b) => a.d - b.d);
          if (w.length) {
            const res = window.GR.solve(w, v, { preroll: 1 / 60, startLanes: [g.player.lane] });
            if (!res.solvable) window.__unsolvable = true;
            else {
              const cmd = res.route.get(1); // tick 1 == this substep
              if (cmd) window.dispatchEvent(new KeyboardEvent('keydown', { key: KEY[cmd], bubbles: true }));
            }
          }
        }
      }
      origStep(h);
    };
  });
  await installDriver();

  // --- drive to prove winnability
  const t0 = Date.now();
  let st = null;
  while (Date.now() - t0 < 240000) {
    await sleep(250);
    st = await page.evaluate(() => ({ phase: window.GR.game.phase, D: window.GR.game.distance, score: window.GR.game.score, speed: window.GR.game.speed, unsolvable: window.__unsolvable }));
    if (st.phase === 'GAME_OVER' || st.unsolvable || st.D > 400) break;
  }
  console.log('solver-drive done:', { phase: st.phase, distance: st.D?.toFixed?.(0), score: st.score, speed: st.speed?.toFixed?.(1), unsolvable: st.unsolvable });
  if (st.unsolvable) fail('solver found an unsolvable live road window in the browser');
  if (st.phase === 'GAME_OVER') fail('solver-driven player died at ' + st.D);
  if (!(st.D > 400)) fail('player made too little progress: ' + st.D);
  await page.screenshot({ path: '/home/user/gesture-runner/e2e-gameplay.png' });

  // reinstall the driver factory for post-restart use
  const reinstallAfterRestart = async () => {
    await page.waitForFunction(() => window.GR.game.phase === 'PLAYING', null, { timeout: 5000 });
    await sleep(400);
    await page.evaluate(() => { window.__drive = true; });
  };

  // --- switch the driver off: an idle player must collide -> GAME OVER
  await page.evaluate(() => { window.__drive = false; });
  const t1 = Date.now();
  let over = null;
  while (Date.now() - t1 < 120000) {
    await sleep(250);
    over = await page.evaluate(() => ({ phase: window.GR.game.phase, collision: window.GR.game.lastCollision, score: window.GR.game.score, dist: window.GR.game.distance, best: window.GR.game.best }));
    if (over.phase === 'GAME_OVER') break;
  }
  console.log('idle phase done:', over);
  if (!over || over.phase !== 'GAME_OVER') fail('idle player never reached GAME_OVER');
  if (!(over.score >= Math.floor(over.dist * 10 - 1))) fail('score inconsistent with distance');
  await page.screenshot({ path: '/home/user/gesture-runner/e2e-gameover.png' });

  // --- game-over overlay visible with stats; play again works
  if (!(await page.isVisible('#overlay-gameover'))) fail('game-over overlay not visible');
  const goScore = await page.textContent('#go-score');
  if (!/^\d+$/.test(goScore)) fail('game-over score missing');
  await page.click('#btn-again');
  await page.waitForFunction(() => window.GR.game.phase === 'PLAYING', null, { timeout: 5000 });
  const st2 = await page.evaluate(() => window.GR.game.distance);
  if (st2 > 8) fail('restart did not reset distance: ' + st2);
  await sleep(1500);
  await page.screenshot({ path: '/home/user/gesture-runner/e2e-gameplay2.png' });

  // --- pause / resume via button (keep the player alive meanwhile)
  await page.evaluate(() => { window.__drive = true; });
  await page.click('#btn-pause');
  await page.waitForFunction(() => window.GR.game.phase === 'PAUSED', null, { timeout: 3000 });
  await sleep(300);
  await page.screenshot({ path: '/home/user/gesture-runner/e2e-paused.png' });
  await page.click('#btn-resume');
  await page.waitForFunction(() => window.GR.game.phase === 'PLAYING', null, { timeout: 3000 });

  // --- exit to menu releases the camera (privacy behaviour)
  await page.evaluate(() => { window.__drive = false; });
  await page.click('#btn-pause');
  await page.waitForFunction(() => window.GR.game.phase === 'PAUSED', null, { timeout: 3000 });
  await page.click('#btn-exit');
  await page.waitForFunction(() => window.GR.game.phase === 'MENU', null, { timeout: 3000 });
  await sleep(400);
  const camOff = await page.evaluate(() => window.GR.camera.status);
  if (camOff !== 'idle') fail('camera not released on exit: ' + camOff);

  console.log('E2E PASS: menu, local hand-tracking model, NEUTRAL on handless stream, solver-driven winnable run (>400 units), collision -> GAME OVER, restart, pause/resume, exit releases camera');
  await browser.close();
  server.kill();
  process.exit(0);
} catch (e) {
  console.error('E2E exception:', e);
  await page.screenshot({ path: '/home/user/gesture-runner/e2e-failure.png' }).catch(() => {});
  await browser.close();
  server.kill();
  process.exit(1);
}
