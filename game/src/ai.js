// ai.js — rival drivers: follow the racing line, brake for corners, and keep
// the field close with gentle rubber-banding. No cheating: same physics as you.

import { nearestSample } from './track.js';

/** Look ahead along the centreline and return the tightest turn coming up. */
export function cornerAhead(track, sampleIndex, lookSamples) {
  let worst = 0;
  for (let i = 1; i <= lookSamples; i++) {
    const a0 = track.angles[(sampleIndex + i - 1) % track.count];
    const a1 = track.angles[(sampleIndex + i) % track.count];
    let d = a1 - a0;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const turn = Math.abs(d);
    if (turn > worst) worst = turn;
  }
  return worst;
}

/**
 * Drive one AI car. `offset` is its preferred lateral line (px), `skill`
 * scales its cornering bravery, `rubberBand` nudges its target speed toward
 * the player's pace so the field stays close for a whole race, and `others`
 * are the cars it must not run into: when one sits on its line ahead, it
 * shifts to the open side instead of barging through.
 */
export function driveAI(car, track, offset, skill, rubberBand, dt, others = []) {
  const sample = nearestSample(track, car.x, car.y);
  const look = 26;
  const ahead = (sample.index + look) % track.count;
  const target = track.points[ahead];

  // Overtake: if a rival is on our line just ahead, aim around them.
  let avoid = 0;
  const hx = Math.cos(car.angle);
  const hy = Math.sin(car.angle);
  for (const o of others) {
    const dx = o.x - car.x;
    const dy = o.y - car.y;
    const forward = dx * hx + dy * hy;
    if (forward < 0 || forward > 280) continue;
    const side = -hy * dx + hx * dy;
    if (Math.abs(side) < 70) {
      avoid = side >= 0 ? -62 : 62;
      break;
    }
  }

  // Aim at a point ahead on the line, shifted sideways by this car's offset.
  const a = track.angles[ahead];
  const shift = offset + avoid;
  const tx = target[0] - Math.sin(a) * shift;
  const ty = target[1] + Math.cos(a) * shift;
  const dx = tx - car.x;
  const dy = ty - car.y;
  const wantAngle = Math.atan2(dy, dx);
  let diff = wantAngle - car.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const steer = Math.max(-1, Math.min(1, diff * 2.4));

  // Corners reward braking early: the tighter the turn ahead, the slower.
  const turn = cornerAhead(track, sample.index, 34);
  const cornerSpeed = 780 - Math.min(520, turn * 5200);
  let targetSpeed = Math.min(car.def.topSpeed, cornerSpeed * skill);
  targetSpeed += rubberBand;
  targetSpeed = Math.max(180, Math.min(car.def.topSpeed + 40, targetSpeed));

  const throttle = car.speed < targetSpeed ? 1 : 0;
  const brake = car.speed > targetSpeed + 60 ? 0.9 : 0;
  const drift = Math.abs(steer) > 0.75 && car.speed > 420 && turn > 0.09;
  return { throttle, brake, steer, drift };
}
