// physics.js — arcade car physics: acceleration, steering, drift, grass drag,
// wall scrape and car-to-car bumps. Pure numbers in, car state out.

import { TRACK_HALF_WIDTH, nearestSample, lateralOffset } from './track.js';

/** The three original cars: same chassis, different souls. */
export const CARS = [
  {
    id: 'comet-gt', name: 'Comet GT', color: '#e8392e', accent: '#ffd76a',
    blurb: 'Balanced all-rounder. Quick everywhere, brilliant nowhere.',
    topSpeed: 760, accel: 430, brake: 900, grip: 3.4, drift: 1.0,
  },
  {
    id: 'dune-falcon', name: 'Dune Falcon', color: '#ff8c1a', accent: '#1c2b4a',
    blurb: 'Monster top speed, lazy off the line. Own the straights.',
    topSpeed: 860, accel: 350, brake: 820, grip: 3.0, drift: 0.9,
  },
  {
    id: 'pip-squeak', name: 'Pip Squeak', color: '#17b8a6', accent: '#ffffff',
    blurb: 'Tiny rocket: darts out of corners, tops out early.',
    topSpeed: 690, accel: 560, brake: 980, grip: 4.2, drift: 1.25,
  },
  {
    id: 'ember-coupe', name: 'Ember Coupe', color: '#7a4de8', accent: '#ffd76a',
    blurb: 'Velvet rocket: grippy, forgiving, and quick when it counts.',
    topSpeed: 800, accel: 400, brake: 880, grip: 3.7, drift: 1.1,
  },
];

export const CAR_LENGTH = 46;
export const CAR_WIDTH = 22;

/** Fresh car state on the grid, offset sideways by slot. */
export function makeCar(def, track, slot) {
  const start = track.points[0];
  const angle = track.angles[0];
  const lateral = (slot % 2 === 0 ? -1 : 1) * 34;
  const row = Math.floor(slot / 2) * 58;
  const backX = start[0] - Math.cos(angle) * row - Math.sin(angle) * lateral;
  const backY = start[1] - Math.sin(angle) * row + Math.cos(angle) * lateral;
  return {
    def,
    x: backX, y: backY, angle,
    speed: 0, slide: 0,
    totalDist: 0, lap: 1, lapStartTime: 0, lastLapTime: 0, bestLap: 0,
    lastSample: 0, finished: false, finishTime: 0,
    offTrack: false, scraping: false, drifting: false,
    steerVisual: 0, rpm: 0,
  };
}

/**
 * Advance one car by dt seconds. `drive` is { throttle 0..1, brake 0..1,
 * steer -1..1, drift bool }. Returns events the game should react to
 * (wall scrape, grass entry) as flags on the car.
 */
export function updateCar(car, drive, track, dt) {
  const def = car.def;
  const sample = nearestSample(track, car.x, car.y);
  const lat = lateralOffset(track, sample.index, car.x, car.y);
  const absLat = Math.abs(lat);

  car.offTrack = absLat > TRACK_HALF_WIDTH - 4;
  car.scraping = false;

  // --- longitudinal ---
  let accel = 0;
  if (drive.throttle > 0) accel += def.accel * drive.throttle;
  if (drive.brake > 0) accel -= def.brake * drive.brake;
  // Drag grows with speed; grass caps speed hard and kills acceleration.
  const drag = 0.00042 * car.speed * Math.abs(car.speed);
  accel -= drag;
  if (car.offTrack) {
    accel -= car.speed * 1.6;
    if (car.speed > 260) car.speed += (260 - car.speed) * 2.4 * dt;
  }
  car.speed += accel * dt;
  if (car.speed < 0) car.speed = Math.max(car.speed, -140);
  if (car.speed > def.topSpeed) car.speed = def.topSpeed;

  // --- steering: sharper at low speed, drift loosens the rear ---
  const speedFactor = Math.min(1, Math.abs(car.speed) / 320);
  const steerRate = def.grip * speedFactor * (drive.drift ? 1.55 : 1) * (car.offTrack ? 0.55 : 1);
  const dir = car.speed >= 0 ? 1 : -1;
  car.angle += drive.steer * steerRate * dir * dt * (drive.drift ? 1.25 : 1);
  car.steerVisual += (drive.steer - car.steerVisual) * Math.min(1, dt * 10);

  // --- drift: handbrake throws the tail out, costs speed, makes smoke ---
  car.drifting = drive.drift && Math.abs(car.speed) > 200 && Math.abs(drive.steer) > 0.25;
  const targetSlide = car.drifting ? drive.steer * 0.55 * def.drift : 0;
  car.slide += (targetSlide - car.slide) * Math.min(1, dt * (car.drifting ? 7 : 4));
  if (car.drifting) car.speed -= car.speed * 0.12 * dt;

  // --- integrate ---
  const heading = car.angle + car.slide;
  car.x += Math.cos(heading) * car.speed * dt;
  car.y += Math.sin(heading) * car.speed * dt;

  // --- walls: soft clamp just past the asphalt edge ---
  const after = nearestSample(track, car.x, car.y);
  const latAfter = lateralOffset(track, after.index, car.x, car.y);
  const wallAt = TRACK_HALF_WIDTH + 26;
  if (Math.abs(latAfter) > wallAt) {
    const a = track.angles[after.index];
    const over = Math.abs(latAfter) - wallAt;
    const sign = Math.sign(latAfter);
    car.x -= -Math.sin(a) * sign * over;
    car.y -= Math.cos(a) * sign * over;
    if (Math.abs(car.speed) > 120) {
      car.speed *= 0.82;
      car.scraping = true;
    }
    car.slide *= 0.5;
  }

  // --- lap progress: unwrapped distance along the centreline ---
  let delta = after.index - car.lastSample;
  const half = track.count / 2;
  if (delta > half) delta -= track.count;
  if (delta < -half) delta += track.count;
  car.totalDist += delta * track.spacing;
  car.lastSample = after.index;

  car.rpm = Math.min(1, Math.abs(car.speed) / def.topSpeed);
  return car;
}

/** Simple circle bump between two cars; returns true if they touched.
 * Positions separate along the contact normal; speed is only damped on a
 * real shunt (closing speed along the normal), never equalised, so two cars
 * side by side cannot lock each other into a crawl. */
export function collideCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = 44;
  if (d >= min || d < 0.001) return false;
  const push = (min - d) / 2;
  const nx = dx / d;
  const ny = dy / d;
  a.x -= nx * push; a.y -= ny * push;
  b.x += nx * push; b.y += ny * push;
  // Closing speed along the contact normal.
  const avx = Math.cos(a.angle) * a.speed;
  const avy = Math.sin(a.angle) * a.speed;
  const bvx = Math.cos(b.angle) * b.speed;
  const bvy = Math.sin(b.angle) * b.speed;
  const closing = (avx - bvx) * nx + (avy - bvy) * ny;
  if (Math.abs(closing) > 60) {
    a.speed *= 0.96;
    b.speed *= 0.96;
  }
  return true;
}

/** Ordinal label for a race position: 1 -> "1st". */
export function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

/** Format seconds as m:ss.cc */
export function formatTime(t) {
  if (t == null || !isFinite(t)) return '--:--.--';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}
