'use strict';
// ---------------------------------------------------------------------------
// Owl Defense — game data. Everything tunable lives here.
// ---------------------------------------------------------------------------

const CELL = 20;            // pixel size of one grid cell (world units)
const COLS = 36;
const ROWS = 24;
const W = COLS * CELL;      // 720
const H = ROWS * CELL;      // 480
const TOTAL_WAVES = 50;
const WAVE_GAP = 20;        // seconds between automatic waves

// Outward direction of each board edge.
const SIDES = {
  L: { dx: -1, dy: 0 },
  R: { dx: 1, dy: 0 },
  T: { dx: 0, dy: -1 },
  B: { dx: 0, dy: 1 },
};

// A route is one stream of enemies: they appear at `entry` and leave at `exit`.
// Segments are runs of cells along an edge (from..to inclusive).
const MAPS = [
  {
    id: 'field', name: 'Open Field',
    desc: 'One stream, west to east. A good place to learn mazing.',
    routes: [
      { entry: { side: 'L', from: 9, to: 14 }, exit: { side: 'R', from: 9, to: 14 } },
    ],
  },
  {
    id: 'crosswind', name: 'Crosswind',
    desc: 'Two streams cross in the middle. One maze has to slow both.',
    routes: [
      { entry: { side: 'L', from: 9, to: 14 }, exit: { side: 'R', from: 9, to: 14 } },
      { entry: { side: 'T', from: 15, to: 20 }, exit: { side: 'B', from: 15, to: 20 } },
    ],
  },
  {
    id: 'pincer', name: 'Pincer',
    desc: 'Enemies flank from east and west and converge on the south gate.',
    routes: [
      { entry: { side: 'L', from: 3, to: 8 }, exit: { side: 'B', from: 15, to: 20 } },
      { entry: { side: 'R', from: 3, to: 8 }, exit: { side: 'B', from: 15, to: 20 } },
    ],
  },
  {
    id: 'horseshoe', name: 'Horseshoe',
    desc: 'In and out along the same edge. The shortest path hugs the wall.',
    routes: [
      { entry: { side: 'T', from: 3, to: 8 }, exit: { side: 'T', from: 27, to: 32 } },
    ],
  },
  // Open field with farm obstacles already on it: nothing can be built on
  // them and enemies walk around them. x, y, w, h are in cells.
  {
    id: 'farmstead', name: 'Farmstead',
    desc: 'Open ground around a barn, a silo, scarecrows and hay. Build anywhere else.',
    routes: [
      { entry: { side: 'L', from: 9, to: 14 }, exit: { side: 'R', from: 9, to: 14 } },
    ],
    obstacles: [
      { kind: 'barn', x: 14, y: 2, w: 6, h: 5 },
      { kind: 'silo', x: 20, y: 2, w: 2, h: 4 },
      { kind: 'scarecrow', x: 9, y: 4, w: 2, h: 2 },
      { kind: 'scarecrow', x: 25, y: 16, w: 2, h: 2 },
      { kind: 'hay', x: 17, y: 11, w: 2, h: 1 },
      { kind: 'hay', x: 17, y: 13, w: 2, h: 1 },
      { kind: 'hay', x: 4, y: 6, w: 2, h: 1 },
      { kind: 'hay', x: 29, y: 8, w: 1, h: 2 },
      { kind: 'hay', x: 20, y: 19, w: 2, h: 1 },
      { kind: 'tree', x: 2, y: 19, w: 2, h: 2 },
      { kind: 'tree', x: 31, y: 2, w: 2, h: 2 },
      { kind: 'tree', x: 32, y: 19, w: 2, h: 2 },
      { kind: 'tree', x: 25, y: 4, w: 2, h: 2 },
    ],
  },
  // Path maps: enemies follow a fixed winding path; towers go anywhere off
  // it, around the farm obstacles. `path` lists the turning points (top-left
  // cell of the 2-cell-wide path); neighbours share a row or a column.
  // buildPathMap() below fills in the tiles, the centre line and the gates.
  {
    id: 'serpent', name: 'Serpent',
    desc: 'A long path snakes back and forth past the farm. Build anywhere off the path.',
    path: [[0, 3], [30, 3], [30, 10], [4, 10], [4, 17], [34, 17]],
    obstacles: [
      { kind: 'barn', x: 14, y: 20, w: 6, h: 4 },
      { kind: 'silo', x: 20, y: 20, w: 2, h: 4 },
      { kind: 'scarecrow', x: 20, y: 6, w: 2, h: 2 },
      { kind: 'scarecrow', x: 26, y: 13, w: 2, h: 2 },
      { kind: 'hay', x: 5, y: 0, w: 2, h: 1 },
      { kind: 'hay', x: 12, y: 7, w: 2, h: 1 },
      { kind: 'hay', x: 16, y: 14, w: 2, h: 1 },
      { kind: 'hay', x: 1, y: 12, w: 1, h: 2 },
      { kind: 'tree', x: 33, y: 0, w: 2, h: 2 },
      { kind: 'tree', x: 1, y: 21, w: 2, h: 2 },
      { kind: 'tree', x: 33, y: 7, w: 2, h: 2 },
      { kind: 'tree', x: 9, y: 13, w: 2, h: 2 },
    ],
  },
  {
    id: 'switchbacks', name: 'Switchbacks',
    desc: 'The trail climbs up and down the field five times. Build anywhere off the path.',
    path: [[3, 0], [3, 20], [10, 20], [10, 2], [17, 2], [17, 20], [24, 20], [24, 2], [31, 2], [31, 22]],
    obstacles: [
      { kind: 'barn', x: 26, y: 18, w: 5, h: 4 },
      { kind: 'silo', x: 13, y: 20, w: 2, h: 3 },
      { kind: 'scarecrow', x: 6, y: 9, w: 2, h: 2 },
      { kind: 'scarecrow', x: 20, y: 11, w: 2, h: 2 },
      { kind: 'scarecrow', x: 27, y: 8, w: 2, h: 2 },
      { kind: 'hay', x: 33, y: 14, w: 1, h: 2 },
      { kind: 'hay', x: 7, y: 16, w: 2, h: 1 },
      { kind: 'hay', x: 21, y: 16, w: 2, h: 1 },
      { kind: 'hay', x: 0, y: 16, w: 2, h: 1 },
      { kind: 'tree', x: 0, y: 7, w: 2, h: 2 },
      { kind: 'tree', x: 34, y: 0, w: 2, h: 2 },
      { kind: 'tree', x: 20, y: 0, w: 2, h: 2 },
      { kind: 'tree', x: 6, y: 22, w: 2, h: 2 },
      { kind: 'tree', x: 13, y: 12, w: 2, h: 2 },
    ],
  },
  {
    id: 'hairpin', name: 'Hairpin',
    desc: 'A short route with tight bends past the barn. Build anywhere off the path.',
    path: [[0, 11], [14, 11], [14, 2], [21, 2], [21, 20], [28, 20], [28, 11], [34, 11]],
    obstacles: [
      { kind: 'barn', x: 3, y: 2, w: 6, h: 5 },
      { kind: 'silo', x: 9, y: 2, w: 2, h: 4 },
      { kind: 'scarecrow', x: 6, y: 16, w: 2, h: 2 },
      { kind: 'scarecrow', x: 30, y: 4, w: 2, h: 2 },
      { kind: 'scarecrow', x: 17, y: 9, w: 2, h: 2 },
      { kind: 'hay', x: 25, y: 16, w: 2, h: 1 },
      { kind: 'hay', x: 2, y: 9, w: 2, h: 1 },
      { kind: 'hay', x: 18, y: 15, w: 1, h: 2 },
      { kind: 'hay', x: 27, y: 1, w: 2, h: 1 },
      { kind: 'tree', x: 1, y: 20, w: 2, h: 2 },
      { kind: 'tree', x: 12, y: 19, w: 2, h: 2 },
      { kind: 'tree', x: 33, y: 1, w: 2, h: 2 },
      { kind: 'tree', x: 32, y: 18, w: 2, h: 2 },
      { kind: 'tree', x: 24, y: 7, w: 2, h: 2 },
    ],
  },
];

function segmentCells(seg) {
  const out = [];
  for (let i = seg.from; i <= seg.to; i++) {
    if (seg.side === 'L') out.push([0, i]);
    else if (seg.side === 'R') out.push([COLS - 1, i]);
    else if (seg.side === 'T') out.push([i, 0]);
    else out.push([i, ROWS - 1]);
  }
  return out;
}

// Towers occupy 2x2 cells. Each level lists only what changes; levels are
// merged below so levels[i] holds the full stats for that level.
// cost on level 0 = build cost, on later levels = upgrade cost.
const TOWER_ORDER = ['dart', 'scatter', 'frost', 'flak', 'arc', 'lance'];
const TOWERS = {
  dart: {
    name: 'Fence Slinger', color: '#7cc4fa', targets: 'both', attack: 'bolt', mode: 'first',
    desc: 'A fence post with a slingshot. Cheap, quick and hits ground and air, so a row of them makes a fine wall.',
    levels: [
      { cost: 5, dmg: 5, range: 72, rate: 1.6 },
      { cost: 8, dmg: 11, range: 76 },
      { cost: 18, dmg: 23, range: 80 },
      { cost: 36, dmg: 42, range: 86, rate: 1.7 },
      { cost: 75, dmg: 80, range: 92, rate: 1.8 },
    ],
  },
  scatter: {
    name: 'Pumpkin Catapult', color: '#fdba74', targets: 'ground', attack: 'shell', mode: 'first',
    desc: 'Lobs pumpkins that splat on landing and splash nearby ground enemies. Cannot hit flyers.',
    levels: [
      { cost: 15, dmg: 12, range: 80, rate: 0.75, splash: 30 },
      { cost: 22, dmg: 26, splash: 33 },
      { cost: 45, dmg: 55, splash: 36, range: 84 },
      { cost: 90, dmg: 115, splash: 40, range: 88 },
      { cost: 180, dmg: 240, splash: 46, range: 94, rate: 0.85 },
    ],
  },
  frost: {
    name: 'Sprinkler', color: '#a5f3fc', targets: 'both', attack: 'frost', mode: 'first',
    desc: 'Soaks enemies so they slow down. At top level it soaks a small area. Badgers do not care.',
    levels: [
      { cost: 12, dmg: 2, range: 70, rate: 1.0, slow: 0.4, dur: 1.5 },
      { cost: 18, dmg: 5, range: 74, slow: 0.45, dur: 1.8 },
      { cost: 35, dmg: 11, range: 78, slow: 0.5, dur: 2.1 },
      { cost: 70, dmg: 24, range: 82, slow: 0.55, dur: 2.4 },
      { cost: 140, dmg: 50, range: 88, slow: 0.6, dur: 2.8, splash: 32 },
    ],
  },
  flak: {
    name: 'Firework Rack', color: '#f0abfc', targets: 'air', attack: 'missile', mode: 'first',
    desc: 'Launches homing rockets at several flyers at once. Air only.',
    levels: [
      { cost: 25, dmg: 22, range: 110, rate: 0.9, shots: 2 },
      { cost: 35, dmg: 45 },
      { cost: 70, dmg: 95, shots: 3, range: 118 },
      { cost: 140, dmg: 200, range: 124 },
      { cost: 280, dmg: 420, shots: 4, range: 134 },
    ],
  },
  arc: {
    name: 'Firefly Jar', color: '#fde047', targets: 'both', attack: 'chain', mode: 'first',
    desc: 'Fireflies zap from one enemy to the next, losing 20% power on each hop.',
    levels: [
      { cost: 30, dmg: 16, range: 80, rate: 0.8, chains: 3 },
      { cost: 45, dmg: 34, chains: 4 },
      { cost: 90, dmg: 72, chains: 5, range: 84 },
      { cost: 180, dmg: 150, chains: 6, range: 88 },
      { cost: 360, dmg: 310, chains: 7, range: 94 },
    ],
  },
  lance: {
    name: 'Searchlight', color: '#bef264', targets: 'both', attack: 'beam', mode: 'strong',
    desc: 'A long-range beam of light that hits hard but recharges slowly.',
    levels: [
      { cost: 35, dmg: 70, range: 160, rate: 0.4 },
      { cost: 55, dmg: 150, range: 170 },
      { cost: 110, dmg: 320, range: 180 },
      { cost: 220, dmg: 680, range: 190 },
      { cost: 440, dmg: 1400, range: 210 },
    ],
  },
};
for (const k in TOWERS) {
  const L = TOWERS[k].levels;
  for (let i = 1; i < L.length; i++) L[i] = Object.assign({}, L[i - 1], L[i]);
}

// hp and gold are multipliers on the per-wave base values.
const ENEMIES = {
  grunt:    { name: 'Owlet',    color: '#c9915e', shape: 'owlet',  r: 7,  hp: 1.0,  speed: 36, gold: 1,   count: 12, gap: 0.9,
              desc: 'A young owl on the march. Plain, steady and plentiful.' },
  runner:   { name: 'Mouse',    color: '#b9aa9b', shape: 'mouse',  r: 6,  hp: 0.6,  speed: 64, gold: 1,   count: 12, gap: 0.6,
              desc: 'Small, quick and gone in a flash.' },
  swarm:    { name: 'Beetles',  color: '#a78bfa', shape: 'beetle', r: 4.5, hp: 0.3, speed: 42, gold: 0.5, count: 24, gap: 0.28,
              desc: 'They come by the dozen. Splash damage shreds them.' },
  splitter: { name: 'Acorn',    color: '#d08c4a', shape: 'acorn',  r: 7,  hp: 1.3,  speed: 32, gold: 1,   count: 8,  gap: 1.2,
              splits: 'shard', splitCount: 2, desc: 'Cracks into two acorn halves when destroyed.' },
  shard:    { name: 'Acorn Half', color: '#e0a66a', shape: 'acornhalf', r: 4.5, hp: 0.45, speed: 46, gold: 0.5, count: 0, gap: 0,
              desc: 'Half an acorn, still marching.' },
  wisp:     { name: 'Night Owl', color: '#9db4d6', shape: 'nightowl', r: 7, hp: 0.8,  speed: 38, gold: 1.2, count: 10, gap: 0.9,
              flying: true, desc: 'Flies straight over your maze. Only towers that hit air can stop it.' },
  brute:    { name: 'Badger',   color: '#7b8494', shape: 'badger', r: 8.5, hp: 2.6, speed: 28, gold: 2,   count: 6,  gap: 1.5,
              slowImmune: true, desc: 'Thick-skinned and stubborn. Immune to slowing.' },
  boss:     { name: 'Great Horned Owl', color: '#a86b3c', shape: 'hornedowl', r: 12, hp: 16, speed: 24, gold: 20, count: 1, gap: 3,
              lives: 5, desc: 'A huge, slow, furious owl. Costs 5 lives if it gets through.' },
};

// 50 waves: five blocks of ten, each ending with a boss.
const WAVES = [
  'grunt', 'grunt', 'runner', 'grunt', 'swarm', 'wisp', 'splitter', 'runner', 'brute', 'boss',
  'grunt', 'swarm', 'wisp', 'splitter', 'runner', 'brute', 'grunt', 'wisp', 'swarm', 'boss',
  'runner', 'splitter', 'wisp', 'brute', 'swarm', 'grunt', 'runner', 'wisp', 'splitter', 'boss',
  'brute', 'swarm', 'wisp', 'runner', 'splitter', 'grunt', 'wisp', 'brute', 'swarm', 'boss',
  'splitter', 'runner', 'wisp', 'brute', 'swarm', 'wisp', 'splitter', 'runner', 'brute', 'boss',
];

function waveHp(w) { return 14 * Math.pow(1.125, w - 1); }

// Boss curve: each boss wave's Great Horned Owls have BOSS_CURVE times the HP
// of the previous boss wave's, relative to waveHp, so the late bosses can be
// beaten (wave 10 x1, 20 x0.82, 30 x0.67, 40 x0.55, 50 x0.45 on a fixed path).
// Fixed-path maps get the steeper curve because the path can't be lengthened
// or juggled; maps where you build the maze get the gentler one. A new map
// picks its curve from whether it has a `path`, or can set `bossCurve` itself.
const BOSS_CURVE_FIXED_PATH = 0.82;
const BOSS_CURVE_OPEN = 0.9;
function bossCurve(map) { return map.bossCurve ?? (map.path ? BOSS_CURVE_FIXED_PATH : BOSS_CURVE_OPEN); }
function bossHpScale(map, w) { return Math.pow(bossCurve(map), Math.max(0, Math.floor(w / 10) - 1)); }
function waveGold(def, w) { return Math.max(1, Math.round(def.gold * (1 + (w - 1) / 7))); }
function waveCount(type, w) {
  const def = ENEMIES[type];
  if (type === 'boss') return Math.max(1, Math.floor(w / 10));
  return def.count + Math.floor((w - 1) / 10) * Math.ceil(def.count / 6);
}

const DIFFICULTY = {
  easy:   { name: 'Relaxed',  lives: 30, gold: 70, hp: 0.8, score: 0.75 },
  normal: { name: 'Standard', lives: 20, gold: 50, hp: 1.0, score: 1 },
  hard:   { name: 'Brutal',   lives: 10, gold: 40, hp: 1.3, score: 1.6 },
};
const RESTRICTED_TOWERS = ['dart', 'frost', 'lance'];

// ---- path maps ---------------------------------------------------------------
// The line enemies walk on a path map: through the middle of the 2-cell path,
// round each corner on a quarter circle (radius 1.5 cells; the path's outer
// edge then curves with a 2.5-cell radius), and starting and ending 1.5 cells
// off the board. pts: polyline in world units; cum: distance along it.
const PATH_CORNER = 1.5 * CELL;
function pathCentreLine(path) {
  const c = path.map(([x, y]) => [(x + 1) * CELL, (y + 1) * CELL]);
  const unit = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [dx / l, dy / l]; };
  const d0 = unit(c[0], c[1]), dn = unit(c[c.length - 2], c[c.length - 1]);
  const pts = [[c[0][0] - d0[0] * 2.5 * CELL, c[0][1] - d0[1] * 2.5 * CELL]];
  for (let i = 1; i < c.length - 1; i++) {
    const a = unit(c[i - 1], c[i]), b = unit(c[i], c[i + 1]), R = PATH_CORNER;
    const t1 = [c[i][0] - a[0] * R, c[i][1] - a[1] * R], t2 = [c[i][0] + b[0] * R, c[i][1] + b[1] * R];
    const o = [t1[0] + b[0] * R, t1[1] + b[1] * R]; // centre of the quarter circle
    const u = [t1[0] - o[0], t1[1] - o[1]], v = [t2[0] - o[0], t2[1] - o[1]];
    for (let k = 0; k <= 12; k++) {
      const th = k / 12 * Math.PI / 2;
      pts.push([o[0] + u[0] * Math.cos(th) + v[0] * Math.sin(th), o[1] + u[1] * Math.cos(th) + v[1] * Math.sin(th)]);
    }
  }
  const e = c[c.length - 1];
  pts.push([e[0] + dn[0] * 2.5 * CELL, e[1] + dn[1] * 2.5 * CELL]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1];
  const samples = []; // a point every 4 units, for distance checks
  for (let d = 0; d <= total; d += 4) samples.push(linePoint({ pts, cum, total }, d));
  return { pts, cum, total, samples };
}

// Position and heading at distance s along a centre line.
function linePoint(line, s) {
  const { pts, cum } = line;
  s = Math.max(0, Math.min(line.total, s));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
  const t = (s - cum[lo]) / ((cum[hi] - cum[lo]) || 1);
  const [ax, ay] = pts[lo], [bx, by] = pts[hi];
  return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, angle: Math.atan2(by - ay, bx - ax) };
}

function pointDistToLine(line, px, py) {
  let best = Infinity;
  for (const q of line.samples) best = Math.min(best, Math.hypot(q.x - px, q.y - py));
  return best;
}
function rectDistToLine(line, x0, y0, x1, y1) {
  let best = Infinity;
  for (const q of line.samples) {
    const dx = Math.max(x0 - q.x, 0, q.x - x1), dy = Math.max(y0 - q.y, 0, q.y - y1);
    best = Math.min(best, Math.hypot(dx, dy));
  }
  return best;
}
// tiles: 0 scenery, 1 path.
const TILE_PATH = 1;
function buildPathMap(m) {
  const tiles = new Uint8Array(COLS * ROWS);
  const at = (x, y) => y * COLS + x;
  for (let i = 0; i + 1 < m.path.length; i++) {
    const [ax, ay] = m.path[i], [bx, by] = m.path[i + 1];
    for (let y = Math.min(ay, by); y <= Math.max(ay, by) + 1; y++) {
      for (let x = Math.min(ax, bx); x <= Math.max(ax, bx) + 1; x++) tiles[at(x, y)] = TILE_PATH;
    }
  }
  const gate = ([x, y]) =>
    x === 0 ? { side: 'L', from: y, to: y + 1 } :
    x === COLS - 2 ? { side: 'R', from: y, to: y + 1 } :
    y === 0 ? { side: 'T', from: x, to: x + 1 } : { side: 'B', from: x, to: x + 1 };
  m.routes = [{ entry: gate(m.path[0]), exit: gate(m.path[m.path.length - 1]) }];

  m.line = pathCentreLine(m.path);

  m.tiles = tiles;
}
for (const m of MAPS) if (m.path) buildPathMap(m);
