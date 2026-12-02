// game.js — Sunset Ridge Grand Prix: menu, countdown, race loop, laps, results.
// Wires track, physics, AI, audio, rendering and input together.

import { TRACKS, sampleTrack, trackBounds, makeRng } from './track.js';
import { CARS, makeCar, updateCar, collideCars, ordinal, formatTime } from './physics.js';
import { driveAI } from './ai.js';
import { SoundBank } from './audio.js';
import { buildScenery, renderWorld, renderMinimap } from './render.js';
import { Input } from './input.js';

window.__errors = [];
window.addEventListener('error', (e) => window.__errors.push(String(e.message || e.error)));

const VIEW_W = 1280;
const VIEW_H = 720;
const TOTAL_LAPS = 3;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot'); // title | grid | race | finish — staging for screenshots

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const minimap = document.getElementById('minimap');
const input = new Input();
const sounds = new SoundBank();

const game = {
  state: 'menu', // menu | countdown | racing | paused | finished
  trackDef: TRACKS[0],
  track: null,
  scenery: [],
  cars: [],
  player: null,
  aiOffsets: [-38, 0, 38],
  aiSkills: [0.94, 0.97, 1.0],
  particles: [],
  camera: { x: 0, y: 0 },
  raceTime: 0,
  countdownT: 0,
  countdownStep: -1,
  toastT: 0,
  frozen: false,
  carIndex: 0,
  trackIndex: 0,
  finishOrder: [],
  confettiSpawned: false,
};

// Debug/test handle: the live race state, so an automated play-test can read it.
window.__game = game;

function el(id) { return document.getElementById(id); }

function showToast(text, seconds = 2) {
  const t = el('toast');
  t.textContent = text;
  t.classList.remove('hidden');
  game.toastT = seconds;
}

function setupRace() {
  game.track = sampleTrack(game.trackDef.points);
  game.scenery = buildScenery(game.track, game.trackDef.id === 'sunset-ridge' ? 41 : 97);
  game.cars = [];
  game.particles = [];
  game.finishOrder = [];
  game.confettiSpawned = false;
  game.raceTime = 0;
  // Player first on the grid, rivals behind in the other cars.
  const playerDef = CARS[game.carIndex];
  game.player = makeCar(playerDef, game.track, 0);
  game.cars.push(game.player);
  const rivals = CARS.filter((c) => c !== playerDef);
  rivals.forEach((def, i) => {
    game.cars.push(makeCar(def, game.track, i + 1));
  });
  game.camera.x = game.player.x - VIEW_W / 2;
  game.camera.y = game.player.y - VIEW_H / 2;
  updateHud();
}

function startRace() {
  setupRace();
  sounds.ensure();
  el('menu').classList.add('hidden');
  el('results').classList.add('hidden');
  el('pause').classList.add('hidden');
  el('hud').classList.remove('hidden');
  game.state = 'countdown';
  game.countdownT = 0;
  game.countdownStep = -1;
  showCountdown('3');
  sounds.countdownTick();
}

function showCountdown(text) {
  const c = el('countdown');
  c.textContent = text;
  c.classList.remove('hidden');
  c.classList.toggle('go', text === 'GO!');
}

function hideCountdown() {
  el('countdown').classList.add('hidden');
}

function endRace() {
  game.state = 'finished';
  hideCountdown();
  sounds.finishFanfare();
  spawnConfetti();
  // Results table, sorted by finish (finishers first, then by distance).
  const rows = [...game.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalDist - a.totalDist;
  });
  const place = rows.indexOf(game.player) + 1;
  el('results-title').textContent = place === 1 ? 'YOU WIN!' : 'RACE COMPLETE';
  el('results-place').textContent = `You finished ${ordinal(place)} of ${game.cars.length} — ${formatTime(game.player.finishTime || game.raceTime)}`;
  const table = el('results-table');
  table.innerHTML = '';
  for (const car of rows) {
    const tr = document.createElement('tr');
    if (car === game.player) tr.className = 'me';
    const pos = ordinal(rows.indexOf(car) + 1);
    const time = car.finished ? formatTime(car.finishTime) : 'Still racing';
    tr.innerHTML = `<td>${pos}</td><td>${car === game.player ? 'YOU — ' : ''}${car.def.name}</td><td>Best ${formatTime(car.bestLap)}</td><td>${time}</td>`;
    table.appendChild(tr);
  }
  el('results').classList.remove('hidden');
}

function spawnConfetti() {
  if (game.confettiSpawned) return;
  game.confettiSpawned = true;
  const colors = ['#ffd76a', '#ff8c1a', '#7df9c0', '#ff8fb0', '#b9c4ff'];
  for (let i = 0; i < 120; i++) {
    game.particles.push({
      kind: 'confetti', color: colors[i % colors.length],
      x: game.player.x + (Math.random() - 0.5) * 500,
      y: game.player.y + (Math.random() - 0.5) * 300,
      vx: (Math.random() - 0.5) * 60, vy: 20 + Math.random() * 60,
      rot: Math.random() * Math.PI, size: 5,
      life: 3, maxLife: 3,
    });
  }
}

function spawnCarParticles(car, dt) {
  if (car.drifting || (car.offTrack && Math.abs(car.speed) > 200)) {
    const back = car.angle + Math.PI;
    for (let i = 0; i < 2; i++) {
      game.particles.push({
        kind: 'smoke',
        x: car.x + Math.cos(back) * 20 + (Math.random() - 0.5) * 14,
        y: car.y + Math.sin(back) * 20 + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 20, vy: (Math.random() - 0.5) * 20,
        size: 8 + Math.random() * 8, life: 0.7, maxLife: 0.7,
      });
    }
  }
  if (car.scraping) {
    for (let i = 0; i < 3; i++) {
      game.particles.push({
        kind: 'spark',
        x: car.x + (Math.random() - 0.5) * 30,
        y: car.y + (Math.random() - 0.5) * 30,
        vx: (Math.random() - 0.5) * 120, vy: (Math.random() - 0.5) * 120,
        size: 3, life: 0.35, maxLife: 0.35,
      });
    }
  }
}

function updateParticles(dt) {
  for (const p of game.particles) {
    p.x += (p.vx || 0) * dt;
    p.y += (p.vy || 0) * dt;
    p.life -= dt;
  }
  game.particles = game.particles.filter((p) => p.life > 0);
}

/** One fixed physics step for every car. `autoPlayer` drives the player by AI. */
function stepRace(dt, autoPlayer) {
  game.raceTime += dt;
  const trackLen = game.track.length;
  // Player
  const others = game.cars.filter((c) => c !== game.player);
  const drive = autoPlayer
    ? driveAI(game.player, game.track, -20, 1.0, 0, dt, others)
    : input.drive();
  updateCar(game.player, drive, game.track, dt);
  spawnCarParticles(game.player, dt);
  // Rivals, with rubber-banding toward the player's pace.
  game.cars.forEach((car, i) => {
    if (car === game.player) return;
    const gap = game.player.totalDist - car.totalDist;
    const rubberBand = Math.max(-40, Math.min(70, gap * 0.03));
    const rivals = game.cars.filter((c) => c !== car);
    const aiDrive = driveAI(car, game.track, game.aiOffsets[i - 1], game.aiSkills[i - 1], rubberBand, dt, rivals);
    updateCar(car, aiDrive, game.track, dt);
    spawnCarParticles(car, dt);
  });
  // Car-to-car bumps.
  for (let i = 0; i < game.cars.length; i++) {
    for (let j = i + 1; j < game.cars.length; j++) collideCars(game.cars[i], game.cars[j]);
  }
  // Laps and finish.
  for (const car of game.cars) {
    const lap = Math.floor(car.totalDist / trackLen) + 1;
    if (lap > car.lap && car.totalDist > 0) {
      const lapTime = game.raceTime - car.lapStartTime;
      car.lastLapTime = lapTime;
      if (!car.bestLap || lapTime < car.bestLap) car.bestLap = lapTime;
      car.lapStartTime = game.raceTime;
      car.lap = lap;
      if (car === game.player) {
        if (lap <= TOTAL_LAPS) {
          showToast(lap === TOTAL_LAPS ? 'FINAL LAP!' : `LAP ${lap}/${TOTAL_LAPS}`);
          sounds.lapChime();
        }
      }
    }
    if (!car.finished && car.totalDist >= TOTAL_LAPS * trackLen) {
      car.finished = true;
      car.finishTime = game.raceTime;
      if (car === game.player) {
        showToast('FINISH!', 3);
        endRace();
      }
    }
  }
  updateParticles(dt);
  updateHud();
}

function updateHud() {
  if (!game.player) return;
  const lapShown = Math.min(game.player.lap, TOTAL_LAPS);
  el('lap').textContent = `${lapShown}/${TOTAL_LAPS}`;
  const sorted = [...game.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalDist - a.totalDist;
  });
  el('pos').textContent = ordinal(sorted.indexOf(game.player) + 1);
  el('race-time').textContent = formatTime(game.raceTime);
  el('best-lap').textContent = game.player.bestLap ? formatTime(game.player.bestLap) : '--:--.--';
  const kmh = Math.round(Math.abs(game.player.speed) * 0.24);
  el('speed').textContent = String(kmh);
  el('gear').textContent = game.player.speed < -5 ? 'R' : 'D';
  renderMinimap(minimap, game.track, game.cars, game.player);
}

function updateCamera(dt) {
  const p = game.player;
  if (!p) return;
  const tx = p.x - VIEW_W / 2;
  const ty = p.y - VIEW_H / 2;
  const k = Math.min(1, dt * 6);
  game.camera.x += (tx - game.camera.x) * k;
  game.camera.y += (ty - game.camera.y) * k;
  const b = trackBounds(game.track, 0);
  // Let the camera centre the player anywhere on the circuit: at most half
  // a viewport of grass beyond the track's edge, never a clamped player.
  game.camera.x = Math.max(b.minX - VIEW_W / 2, Math.min(b.maxX - VIEW_W / 2, game.camera.x));
  game.camera.y = Math.max(b.minY - VIEW_H / 2, Math.min(b.maxY - VIEW_H / 2, game.camera.y));
}

let lastT = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
  lastT = t;
  if (game.frozen) {
    renderWorld(ctx, game);
    return;
  }
  if (game.state === 'countdown') {
    game.countdownT += dt;
    const step = Math.floor(game.countdownT / 0.85);
    if (step !== game.countdownStep) {
      game.countdownStep = step;
      if (step === 0) { showCountdown('3'); sounds.countdownTick(); }
      else if (step === 1) { showCountdown('2'); sounds.countdownTick(); }
      else if (step === 2) { showCountdown('1'); sounds.countdownTick(); }
      else if (step === 3) {
        showCountdown('GO!');
        sounds.goBeep();
        game.state = 'racing';
        for (const car of game.cars) car.lapStartTime = 0;
        setTimeout(hideCountdown, 700);
      }
    }
    updateCamera(dt);
  } else if (game.state === 'racing') {
    stepRace(dt, false);
    updateCamera(dt);
    sounds.update(game.player.rpm, game.player.drifting, game.player.scraping, true);
    if (input.wasPressed('p', 'escape')) {
      game.state = 'paused';
      el('pause').classList.remove('hidden');
      sounds.update(0, false, false, false);
    }
  } else if (game.state === 'paused') {
    if (input.wasPressed('p', 'escape')) {
      game.state = 'racing';
      el('pause').classList.add('hidden');
    }
  } else if (game.state === 'finished') {
    updateParticles(dt);
    updateCamera(dt);
    sounds.update(0, false, false, false);
  }
  if (game.toastT > 0) {
    game.toastT -= dt;
    if (game.toastT <= 0) el('toast').classList.add('hidden');
  }
  if (input.wasPressed('r') && (game.state === 'racing' || game.state === 'paused' || game.state === 'finished')) {
    startRace();
  }
  if (input.wasPressed('m')) {
    const muted = sounds.toggleMute();
    showToast(muted ? 'SOUND OFF' : 'SOUND ON', 1.2);
  }
  if (input.wasPressed('enter') && game.state === 'menu') startRace();
  renderWorld(ctx, game);
  input.endFrame();
}

// ---------- menu pickers ----------
function buildPickers() {
  const carBox = el('car-cards');
  CARS.forEach((car, i) => {
    const d = document.createElement('div');
    d.className = 'car-card' + (i === game.carIndex ? ' selected' : '');
    d.innerHTML = `<div class="car-swatch" style="background:${car.color}"></div><h3>${car.name}</h3><p>${car.blurb}</p>`;
    d.addEventListener('click', () => {
      game.carIndex = i;
      document.querySelectorAll('.car-card').forEach((c, j) => c.classList.toggle('selected', j === i));
      sounds.ensure();
    });
    carBox.appendChild(d);
  });
  const trackBox = el('track-cards');
  TRACKS.forEach((def, i) => {
    const d = document.createElement('div');
    d.className = 'track-card' + (i === game.trackIndex ? ' selected' : '');
    const thumb = document.createElement('canvas');
    thumb.className = 'track-thumb';
    thumb.width = 168;
    thumb.height = 64;
    d.appendChild(thumb);
    const h = document.createElement('h3');
    h.textContent = def.name;
    d.appendChild(h);
    const p = document.createElement('p');
    p.textContent = `${def.lengthKm} · ${def.blurb}`;
    d.appendChild(p);
    d.addEventListener('click', () => {
      game.trackIndex = i;
      game.trackDef = TRACKS[i];
      document.querySelectorAll('.track-card').forEach((c, j) => c.classList.toggle('selected', j === i));
      setupRace();
    });
    trackBox.appendChild(d);
    const t = sampleTrack(def.points);
    const tc = thumb.getContext('2d');
    const b = trackBounds(t, 30);
    const s = Math.min(168 / (b.maxX - b.minX), 64 / (b.maxY - b.minY));
    const ox = (168 - (b.maxX - b.minX) * s) / 2;
    const oy = (64 - (b.maxY - b.minY) * s) / 2;
    tc.beginPath();
    tc.moveTo(ox + (t.points[0][0] - b.minX) * s, oy + (t.points[0][1] - b.minY) * s);
    for (const pt of t.points) tc.lineTo(ox + (pt[0] - b.minX) * s, oy + (pt[1] - b.minY) * s);
    tc.closePath();
    tc.strokeStyle = '#ffd76a';
    tc.lineWidth = 5;
    tc.stroke();
  });
}

el('start-btn').addEventListener('click', startRace);
el('again-btn').addEventListener('click', startRace);
el('menu-btn').addEventListener('click', () => {
  el('results').classList.add('hidden');
  el('hud').classList.add('hidden');
  el('menu').classList.remove('hidden');
  game.state = 'menu';
  setupRace();
});

// ---------- screenshot staging: deterministic states, same code path ----------
function stageShot() {
  if (!SHOT) return;
  if (SHOT === 'title') {
    setupRace();
    game.frozen = true;
    return;
  }
  if (SHOT === 'grid') {
    setupRace();
    el('menu').classList.add('hidden');
    el('hud').classList.remove('hidden');
    game.state = 'racing';
    showCountdown('GO!');
    game.frozen = true;
    return;
  }
  if (SHOT === 'race' || SHOT === 'finish') {
    setupRace();
    el('menu').classList.add('hidden');
    el('hud').classList.remove('hidden');
    game.state = 'racing';
    const dt = 1 / 60;
    if (SHOT === 'race') {
      // Fast-forward the real race and keep the best frame: player fast with a
      // rival close by, so the cover shows speed and a close field.
      const dt = 1 / 60;
      const snapshot = (car) => ({ ...car, def: car.def });
      let best = null;
      for (let s = 0; s < 60 && game.state === 'racing'; s++) {
        for (let i = 0; i < 60; i++) stepRace(dt, true);
        if (game.state !== 'racing') break;
        const p = game.player;
        const near = game.cars.some((c) => c !== p && Math.hypot(c.x - p.x, c.y - p.y) < 420);
        const score = Math.abs(p.speed) + (near ? 300 : 0);
        if (!best || score > best.score) {
          best = { score, raceTime: game.raceTime, cars: game.cars.map(snapshot) };
        }
      }
      if (best) {
        game.cars = best.cars.map((c) => ({ ...c }));
        game.player = game.cars[0];
        game.raceTime = best.raceTime;
        game.particles = [];
        // The fast-forward may have crossed the finish line and shown the
        // results panel: this is a mid-race shot, so put the race back.
        game.state = 'racing';
        el('results').classList.add('hidden');
        el('toast').classList.add('hidden');
        game.toastT = 0;
        if (game.player.lap >= TOTAL_LAPS) showToast('FINAL LAP!', 3);
        updateHud();
      }
    } else {
      let steps = 0;
      while (!game.player.finished && steps < 200 * 60) { stepRace(dt, true); steps++; }
      // Let the results panel and confetti settle.
      for (let i = 0; i < 30; i++) updateParticles(dt);
    }
    updateCamera(1);
    updateHud();
    game.frozen = true;
  }
}

buildPickers();
setupRace();
stageShot();
requestAnimationFrame(frame);
