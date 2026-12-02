// render.js — everything the player sees: sunset grass, asphalt with kerbs,
// checkered start line, cars with distinct silhouettes, smoke, sparks, speed
// lines and the minimap. All drawing is canvas 2D, no image files.

import { TRACK_HALF_WIDTH, trackBounds, makeRng } from './track.js';
import { CAR_LENGTH, CAR_WIDTH } from './physics.js';

const VIEW_W = 1280;
const VIEW_H = 720;

/** Scenery placed once per track: trees, bushes, rocks, flowers, stands. */
export function buildScenery(track, seed) {
  const rng = makeRng(seed);
  const b = trackBounds(track, 60);
  const items = [];
  for (let i = 0; i < 260; i++) {
    const x = b.minX + rng() * (b.maxX - b.minX);
    const y = b.minY + rng() * (b.maxY - b.minY);
    // Keep scenery off the asphalt.
    let clear = true;
    for (let j = 0; j < track.points.length; j += 4) {
      const dx = track.points[j][0] - x;
      const dy = track.points[j][1] - y;
      if (dx * dx + dy * dy < (TRACK_HALF_WIDTH + 55) * (TRACK_HALF_WIDTH + 55)) { clear = false; break; }
    }
    if (!clear) continue;
    const r = rng();
    items.push({
      x, y,
      kind: r < 0.55 ? 'tree' : r < 0.8 ? 'bush' : r < 0.92 ? 'rock' : 'flowers',
      size: 14 + rng() * 26,
      hue: rng(),
    });
  }
  // Grandstand blocks beside the start straight.
  const s0 = track.points[0];
  const a0 = track.angles[0];
  const nx = -Math.sin(a0);
  const ny = Math.cos(a0);
  for (let i = 0; i < 3; i++) {
    items.push({
      x: s0[0] + nx * (TRACK_HALF_WIDTH + 95) + Math.cos(a0) * (i * 120 - 120),
      y: s0[1] + ny * (TRACK_HALF_WIDTH + 95) + Math.sin(a0) * (i * 120 - 120),
      kind: 'stand', size: 90, hue: i / 3,
    });
  }
  return items;
}

function drawTrackPath(ctx, track) {
  ctx.beginPath();
  ctx.moveTo(track.points[0][0], track.points[0][1]);
  for (let i = 1; i < track.points.length; i++) ctx.lineTo(track.points[i][0], track.points[i][1]);
  ctx.closePath();
}

function drawKerb(ctx, track, side) {
  // Red/white kerb dashes along the outer edge.
  const step = 7;
  for (let i = 0; i < track.points.length; i += step) {
    const p = track.points[i];
    const a = track.angles[i];
    const nx = -Math.sin(a) * side;
    const ny = Math.cos(a) * side;
    const cx = p[0] + nx * (TRACK_HALF_WIDTH - 2);
    const cy = p[1] + ny * (TRACK_HALF_WIDTH - 2);
    ctx.fillStyle = (Math.floor(i / step) % 2 === 0) ? '#e8392e' : '#ffffff';
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);
    ctx.fillRect(-14, -7, 28, 14);
    ctx.restore();
  }
}

function drawStartLine(ctx, track) {
  const p = track.points[0];
  const a = track.angles[0];
  ctx.save();
  ctx.translate(p[0], p[1]);
  ctx.rotate(a);
  const half = TRACK_HALF_WIDTH;
  const cell = 13;
  for (let row = -2; row < 2; row++) {
    for (let col = 0; col < Math.floor((half * 2) / cell); col++) {
      const black = (row + col) % 2 === 0;
      ctx.fillStyle = black ? '#111111' : '#ffffff';
      ctx.fillRect(row * cell, -half + col * cell, cell, cell);
    }
  }
  ctx.restore();
}

function drawCar(ctx, car, isPlayer) {
  const def = car.def;
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle + car.slide);
  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(2, 5, CAR_LENGTH / 2 + 3, CAR_WIDTH / 2 + 3, 0, 0, Math.PI * 2);
  ctx.fill();
  // Wheels (front wheels turn with steering)
  ctx.fillStyle = '#14141a';
  const steer = car.steerVisual * 0.35;
  for (const [wx, wy, front] of [[15, -11, true], [15, 11, true], [-15, -11, false], [-15, 11, false]]) {
    ctx.save();
    ctx.translate(wx, wy);
    if (front) ctx.rotate(steer);
    ctx.fillRect(-8, -4, 16, 8);
    ctx.restore();
  }
  // Body: distinct silhouette per car.
  ctx.fillStyle = def.color;
  ctx.beginPath();
  if (def.id === 'pip-squeak') {
    ctx.roundRect(-20, -11, 40, 22, 10);
  } else if (def.id === 'dune-falcon') {
    ctx.moveTo(-23, -10); ctx.lineTo(10, -11); ctx.lineTo(23, -6); ctx.lineTo(23, 6);
    ctx.lineTo(10, 11); ctx.lineTo(-23, 10); ctx.closePath();
  } else {
    ctx.roundRect(-23, -11, 46, 22, 6);
  }
  ctx.fill();
  // Nose stripe
  ctx.fillStyle = def.accent;
  ctx.fillRect(14, -3, 8, 6);
  // Cabin / windshield
  ctx.fillStyle = 'rgba(20, 30, 50, 0.9)';
  ctx.beginPath();
  ctx.roundRect(-6, -8, 14, 16, 5);
  ctx.fill();
  // Spoiler for the GT, tail fins for the Falcon
  if (def.id === 'comet-gt') {
    ctx.fillStyle = '#1c1c22';
    ctx.fillRect(-24, -13, 5, 26);
  } else if (def.id === 'dune-falcon') {
    ctx.fillStyle = def.accent;
    ctx.beginPath();
    ctx.moveTo(-23, -11); ctx.lineTo(-30, -16); ctx.lineTo(-30, -8); ctx.closePath();
    ctx.moveTo(-23, 11); ctx.lineTo(-30, 16); ctx.lineTo(-30, 8); ctx.closePath();
    ctx.fill();
  }
  // Headlights
  ctx.fillStyle = '#fff6c0';
  ctx.fillRect(21, -8, 3, 4);
  ctx.fillRect(21, 4, 3, 4);
  // Player marker
  if (isPlayer) {
    ctx.fillStyle = '#ffd76a';
    ctx.beginPath();
    ctx.moveTo(0, -20); ctx.lineTo(5, -28); ctx.lineTo(-5, -28);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Draw the whole world from the camera's point of view. */
export function renderWorld(ctx, game) {
  const { track, scenery, cars, particles, player, camera } = game;
  ctx.save();
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  // Sunset sky-grass gradient backdrop (world is bigger than the view).
  const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  g.addColorStop(0, '#7a4a6e');
  g.addColorStop(0.5, '#5d7a4a');
  g.addColorStop(1, '#4a6e3e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.translate(-camera.x, -camera.y);

  // Grass base
  ctx.fillStyle = '#5d8a46';
  ctx.fillRect(camera.x - 40, camera.y - 40, VIEW_W + 80, VIEW_H + 80);

  // Scenery
  for (const s of scenery) {
    if (s.x < camera.x - 80 || s.x > camera.x + VIEW_W + 80 || s.y < camera.y - 80 || s.y > camera.y + VIEW_H + 80) continue;
    if (s.kind === 'tree') {
      ctx.fillStyle = '#3d6b2f';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.size * 0.75, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4c8a3a';
      ctx.beginPath(); ctx.arc(s.x - s.size * 0.15, s.y - s.size * 0.15, s.size * 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#6b4a2a';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.size * 0.16, 0, Math.PI * 2); ctx.fill();
    } else if (s.kind === 'bush') {
      ctx.fillStyle = '#4c8a3a';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.size * 0.45, 0, Math.PI * 2); ctx.fill();
    } else if (s.kind === 'rock') {
      ctx.fillStyle = '#8d8d96';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.size * 0.35, 0, Math.PI * 2); ctx.fill();
    } else if (s.kind === 'flowers') {
      ctx.fillStyle = s.hue > 0.5 ? '#ff8fb0' : '#ffd76a';
      for (let k = 0; k < 5; k++) {
        ctx.beginPath(); ctx.arc(s.x + (k - 2) * 6, s.y + ((k % 2) * 8 - 4), 3, 0, Math.PI * 2); ctx.fill();
      }
    } else if (s.kind === 'stand') {
      ctx.fillStyle = '#3a2f55';
      ctx.fillRect(s.x - 55, s.y - 34, 110, 68);
      ctx.fillStyle = '#ffbe50';
      ctx.fillRect(s.x - 55, s.y - 34, 110, 10);
      ctx.fillStyle = '#ffffff';
      for (let k = 0; k < 8; k++) {
        ctx.fillRect(s.x - 48 + k * 13, s.y - 18, 7, 8);
        ctx.fillRect(s.x - 48 + k * 13, s.y - 4, 7, 8);
      }
    }
  }

  // Track: outer border, asphalt, centre dashes, kerbs, start line.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  drawTrackPath(ctx, track);
  ctx.strokeStyle = '#2b2b33';
  ctx.lineWidth = TRACK_HALF_WIDTH * 2 + 16;
  ctx.stroke();
  drawTrackPath(ctx, track);
  ctx.strokeStyle = '#3d3d47';
  ctx.lineWidth = TRACK_HALF_WIDTH * 2;
  ctx.stroke();
  drawTrackPath(ctx, track);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 4;
  ctx.setLineDash([26, 30]);
  ctx.stroke();
  ctx.setLineDash([]);
  drawKerb(ctx, track, 1);
  drawKerb(ctx, track, -1);
  drawStartLine(ctx, track);

  // Particles: smoke puffs and scrape sparks, under the cars.
  for (const p of particles) {
    const life = p.life / p.maxLife;
    if (p.kind === 'smoke') {
      ctx.fillStyle = `rgba(230, 230, 230, ${0.5 * life})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.6 - life * 0.6), 0, Math.PI * 2); ctx.fill();
    } else if (p.kind === 'spark') {
      ctx.fillStyle = `rgba(255, ${Math.floor(180 * life + 40)}, 40, ${life})`;
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    } else if (p.kind === 'confetti') {
      ctx.fillStyle = p.color;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillRect(-4, -2, 8, 4);
      ctx.restore();
    }
  }

  // Cars, player last so it sits on top.
  for (const car of cars) {
    if (car !== player) drawCar(ctx, car, false);
  }
  if (player) drawCar(ctx, player, true);

  ctx.restore();

  // Speed lines at high speed, in screen space.
  if (player && Math.abs(player.speed) > 460) {
    const strength = (Math.abs(player.speed) - 460) / 400;
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.35 * strength})`;
    ctx.lineWidth = 2;
    const cx = VIEW_W / 2;
    const cy = VIEW_H / 2;
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + player.angle * 0.2;
      const r0 = 300 + (i % 3) * 40;
      const r1 = r0 + 60 + strength * 70;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.stroke();
    }
  }
}

/** Minimap: track outline plus a dot per car, player in gold. */
export function renderMinimap(canvas, track, cars, player) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const b = trackBounds(track, 40);
  const sx = W / (b.maxX - b.minX);
  const sy = H / (b.maxY - b.minY);
  const s = Math.min(sx, sy);
  const ox = (W - (b.maxX - b.minX) * s) / 2;
  const oy = (H - (b.maxY - b.minY) * s) / 2;
  const px = (x) => ox + (x - b.minX) * s;
  const py = (y) => oy + (y - b.minY) * s;
  ctx.beginPath();
  ctx.moveTo(px(track.points[0][0]), py(track.points[0][1]));
  for (let i = 1; i < track.points.length; i++) ctx.lineTo(px(track.points[i][0]), py(track.points[i][1]));
  ctx.closePath();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = '#3d3d47';
  ctx.lineWidth = 3;
  ctx.stroke();
  for (const car of cars) {
    ctx.fillStyle = car === player ? '#ffd76a' : car.def.color;
    ctx.beginPath();
    ctx.arc(px(car.x), py(car.y), car === player ? 5 : 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}
