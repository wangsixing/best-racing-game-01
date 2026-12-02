// track.js — closed-loop circuits: Catmull-Rom centreline, sampled points,
// nearest-point lookup, lap progress and off-track tests. No rendering here.

export const TRACK_HALF_WIDTH = 78;

/** Two original circuits. Points are world coordinates, looped clockwise. */
export const TRACKS = [
  {
    id: 'sunset-ridge',
    name: 'Sunset Ridge',
    blurb: 'Fast sweepers, a hairpin, and a long downhill straight of sunset tarmac.',
    lengthKm: '3.9 km',
    points: [
      [620, 1780], [520, 1120], [680, 620], [1280, 420], [1980, 430],
      [2560, 640], [2840, 1080], [2580, 1520], [2820, 1900], [2200, 2060],
      [1620, 1860], [1180, 2020],
    ],
  },
  {
    id: 'cinder-bay',
    name: 'Cinder Bay',
    blurb: 'Tight, twisty harbour streets with a chicane that punishes late braking.',
    lengthKm: '3.4 km',
    points: [
      [820, 1620], [600, 1020], [1020, 560], [1700, 500], [2300, 800],
      [2700, 1300], [2400, 1800], [1820, 1620], [1920, 2060], [1220, 2060],
      [920, 1920],
    ],
  },
];

/** Catmull-Rom interpolation between p1 and p2, with p0 and p3 as neighbours. */
export function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
  const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
  return [x, y];
}

/** Sample a closed control-point loop into evenly spaced centreline points. */
export function sampleTrack(points, spacing = 9) {
  const n = points.length;
  const dense = [];
  const stepsPerSeg = 24;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let s = 0; s < stepsPerSeg; s++) {
      dense.push(catmullRom(p0, p1, p2, p3, s / stepsPerSeg));
    }
  }
  // Resample to even spacing so progress is measured in true distance.
  const out = [];
  let acc = 0;
  for (let i = 0; i < dense.length; i++) {
    const a = dense[i];
    const b = dense[(i + 1) % dense.length];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    acc += segLen;
    while (acc >= spacing) {
      const f = 1 - (acc - spacing) / segLen;
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      acc -= spacing;
    }
  }
  // Tangent angle at each sample, from neighbours.
  const count = out.length;
  const angles = new Array(count);
  for (let i = 0; i < count; i++) {
    const a = out[(i - 1 + count) % count];
    const b = out[(i + 1) % count];
    angles[i] = Math.atan2(b[1] - a[1], b[0] - a[0]);
  }
  return { points: out, angles, spacing, length: count * spacing, count };
}

/** Find the nearest centreline sample to (x, y). Returns { index, dist, angle }. */
export function nearestSample(track, x, y) {
  const pts = track.points;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const dx = pts[i][0] - x;
    const dy = pts[i][1] - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  return { index: best, dist: Math.sqrt(bestD), angle: track.angles[best] };
}

/** Signed lateral offset from the centreline: negative = left of travel direction. */
export function lateralOffset(track, sampleIndex, x, y) {
  const a = track.angles[sampleIndex];
  const px = track.points[sampleIndex][0];
  const py = track.points[sampleIndex][1];
  const dx = x - px;
  const dy = y - py;
  return -Math.sin(a) * dx + Math.cos(a) * dy;
}

/** World bounds of a sampled track, padded, for the minimap and camera. */
export function trackBounds(track, pad = 160) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of track.points) {
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
  }
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/** Small deterministic PRNG (mulberry32) for scenery and screenshots. */
export function makeRng(seed) {
  let s = seed >>> 0;
  return function rng() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
