// DOM/UI management: screens, HUD, overlays, camera preview panel, gesture
// status chip, camera-test screen, debug panel, toasts. DOM updates are
// change-guarded / throttled — no per-frame DOM churn.

const $ = (id) => document.getElementById(id);

export class Ui {
  constructor() {
    this.refs = {
      screens: {
        MENU: $('screen-menu'),
        CAMERA_TEST: $('screen-camera-test'),
        PLAYING: $('screen-game'),
        PAUSED: $('screen-game'),
        GAME_OVER: $('screen-game'),
      },
      menuBest: $('menu-best'),
      menuCamStatus: $('menu-cam-status'),
      ctCanvas: $('ct-canvas'),
      ctHands: $('ct-hands'),
      ctGesture: $('ct-gesture'),
      ctRows: Array.from(document.querySelectorAll('[data-practice]')),
      hudScore: $('hud-score'),
      hudDist: $('hud-dist'),
      gestureChip: $('gesture-chip'),
      camPanel: $('camera-panel'),
      camPreview: $('cam-preview'),
      camHands: $('cam-hands'),
      camGesture: $('cam-gesture'),
      camMinBtn: $('btn-cam-min'),
      pauseOverlay: $('overlay-pause'),
      gameoverOverlay: $('overlay-gameover'),
      goScore: $('go-score'),
      goDist: $('go-best-line'),
      goBest: $('go-best'),
      goNew: $('go-newbest'),
      debugPanel: $('debug-panel'),
      toast: $('toast'),
      btnMutes: [$('btn-mute'), $('btn-mute-game')].filter(Boolean),
    };
    this._cache = {};
    this._lastDebug = 0;
    this._lastFlash = 0;
    this.previewVisible = this._stored('gr.preview') !== '0';
    this.debugVisible = this._stored('gr.debug') === '1';
  }

  _stored(k) { try { return localStorage.getItem(k); } catch { return null; } }
  _store(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } }

  setText(el, key, text) {
    if (this._cache[key] !== text) { this._cache[key] = text; el.textContent = text; }
  }

  showScreen(phase) {
    const target = this.refs.screens[phase];
    for (const el of new Set(Object.values(this.refs.screens))) {
      el.classList.toggle('active', el === target);
    }
    this.refs.pauseOverlay.classList.toggle('hidden', phase !== 'PAUSED');
    this.refs.gameoverOverlay.classList.toggle('hidden', phase !== 'GAME_OVER');
    if (phase === 'PLAYING' || phase === 'PAUSED' || phase === 'GAME_OVER') {
      this.refs.camPanel.classList.toggle('minimized', !this.previewVisible);
    }
    if (phase === 'PLAYING' || phase === 'CAMERA_TEST') {
      this.refs.debugPanel.classList.toggle('hidden', !this.debugVisible);
    } else {
      this.refs.debugPanel.classList.add('hidden');
    }
  }

  setMenuCamStatus(text) { this.setText(this.refs.menuCamStatus, 'mcs', text); }
  setBest(best) { this.setText(this.refs.menuBest, 'best', String(best)); }

  showGameOver(game) {
    this.setText(this.refs.goScore, 'gos', String(game.score));
    this.setText(this.refs.goDist, 'god', game.distanceKm.toFixed(2) + ' km');
    this.setText(this.refs.goBest, 'gob', String(game.best));
    this.refs.goNew.classList.toggle('hidden', !game.newBest);
  }

  togglePreview() {
    this.previewVisible = !this.previewVisible;
    this._store('gr.preview', this.previewVisible ? '1' : '0');
    this.refs.camPanel.classList.toggle('minimized', !this.previewVisible);
  }

  toggleDebug() {
    this.debugVisible = !this.debugVisible;
    this._store('gr.debug', this.debugVisible ? '1' : '0');
    this.refs.debugPanel.classList.toggle('hidden', !this.debugVisible);
    return this.debugVisible;
  }

  setMuted(muted) {
    for (const el of this.refs.btnMutes) this.setText(el, 'mute:' + el.id, muted ? 'SOUND: OFF' : 'SOUND: ON');
  }

  // Per-frame HUD + gesture chip (change-guarded) — called every rAF.
  tick(game, recognizer, tMs) {
    this.setText(this.refs.hudScore, 'score', 'SCORE ' + game.score);
    this.setText(this.refs.hudDist, 'dist', game.distanceKm.toFixed(2) + ' KM');

    const g = recognizer.confirmed;
    this.setText(this.refs.gestureChip, 'gest', 'GESTURE: ' + g);
    this.refs.gestureChip.dataset.gesture = g;
    this.setText(this.refs.camGesture, 'camgest', g);

    // flash on events (visual confirmation of an emitted action)
    if (recognizer.lastEventAt > this._lastFlash) {
      this._lastFlash = recognizer.lastEventAt;
      this.refs.gestureChip.classList.remove('flash');
      void this.refs.gestureChip.offsetWidth; // restart animation
      this.refs.gestureChip.classList.add('flash');
    }
  }

  // Camera preview labels (hands detected / current gesture).
  camLabels(handsCount, gestureText) {
    this.setText(this.refs.camHands, 'camhands', handsCount);
    this.setText(this.refs.camGesture, 'camgest', gestureText);
  }

  // Camera-test screen readouts.
  cameraTest(handsCount, gesture, mpStatus) {
    this.setText(this.refs.ctHands, 'cth', String(handsCount));
    this.setText(this.refs.ctGesture, 'ctg', gesture);
    for (const row of this.refs.ctRows) {
      row.classList.toggle('hit', row.dataset.practice === gesture);
    }
    if (mpStatus) this.setText(this.refs.ctGesture, 'ctg', mpStatus);
  }

  debug(text, tMs) {
    if (!this.debugVisible) return;
    if (tMs - this._lastDebug < 100) return; // 10 Hz
    this._lastDebug = tMs;
    this.refs.debugPanel.textContent = text;
  }

  toast(msg, ms = 4200) {
    const el = this.refs.toast;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
  }
}
