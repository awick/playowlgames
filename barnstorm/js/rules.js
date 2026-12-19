'use strict';
// Barnstorm: the rules, the map and the path finder. Positions are in tiles (floats);
// a tile is TS pixels when drawn. Loaded after Owl Defense's data.js and render.js
// (for the owl drawings), so no top-level name here may clash with theirs.

const TS = 32;
const MAP_SIZES = { small: 64, medium: 96, large: 128 };
const UNIT_CAP = 80;
const START_STOCK = { grain: 350, coins: 350, wisdom: 0 };

const TEAMS = [
  { name: 'Your farm', short: 'You', color: '#3b82f6', light: '#93c5fd' },
  { name: 'Thistle Farm', short: 'Thistle', color: '#ef4444', light: '#fca5a5' },
  { name: 'Mill Creek', short: 'Mill Creek', color: '#eab308', light: '#fde047' },
  { name: 'Crow Hollow', short: 'Crow Hollow', color: '#a855f7', light: '#d8b4fe' },
];

// How the rival farms play. income: what their buildings make, times this.
// think: seconds between decisions. firstWave: seconds before their first attack.
// wave: how many fighters they gather for it, growing by grow each wave.
// for the rival farms: income (times what yours makes), think (seconds between moves), the first
// wave (seconds), wave size and growth, cap (most units), fields and stands (most of each),
// rest (seconds between waves), big (a second shed and roost later on), schools, going (upgrades at once),
// keep (units left home); mice and cats (on a medium map) and how quick they are (pace)
const DIFF = {
  veryeasy: { label: 'Very easy', income: 0.45, think: 5,   firstWave: 720, wave: 4,  grow: 1, maxWave: 8,  techs: 2,  towers: 0, upgrades: false, cap: 16, fields: 3, stands: 3, rest: 180, big: false, schools: 1, going: 1, keep: 0, mice: 1, cats: 1, pace: 0.85 },
  easy:     { label: 'Easy',      income: 0.6,  think: 4,   firstWave: 540, wave: 5,  grow: 1, maxWave: 12, techs: 3,  towers: 1, upgrades: false, cap: 30, fields: 5, stands: 4, rest: 90,  big: false, schools: 1, going: 1, keep: 0, mice: 2, cats: 1, pace: 0.95 },
  normal:   { label: 'Normal',    income: 1.0,  think: 2,   firstWave: 300, wave: 10, grow: 3, maxWave: 30, techs: 9,  towers: 3, upgrades: true,  cap: 80, fields: 9, stands: 8, rest: 0,   big: true,  schools: 1, going: 2, keep: 2, mice: 3, cats: 1, pace: 1.05 },
  hard:     { label: 'Hard',      income: 1.35, think: 1,   firstWave: 200, wave: 12, grow: 4, maxWave: 45, techs: 12, towers: 5, upgrades: true,  cap: 80, fields: 9, stands: 8, rest: 0,   big: true,  schools: 2, going: 3, keep: 2, mice: 4, cats: 2, pace: 1.15 },
  veryhard: { label: 'Very hard', income: 1.7,  think: 0.6, firstWave: 150, wave: 14, grow: 5, maxWave: 55, techs: 12, towers: 7, upgrades: true,  cap: 80, fields: 10, stands: 9, rest: 0,  big: true,  schools: 2, going: 4, keep: 2, mice: 5, cats: 2, pace: 1.25 },
};

// hits: what it can attack (ground, air or both). airX / bldX: damage multipliers
// against flying owls / buildings. shot: drawn projectile (none: a peck or a ram).
const UNITS = {
  owlet:   { name: 'Owlet', air: false, hp: 90, dmg: 9, cd: 0.8, range: 0.5, speed: 2.4, sight: 6, r: 0.3,
             cost: { grain: 45, coins: 10 }, time: 6, hits: 'ground', from: 'shed',
             blurb: 'Cheap and quick. Pecks at anything on the ground.' },
  pellet:  { name: 'Pellet Owl', air: false, hp: 70, dmg: 10, cd: 1.1, range: 5, speed: 2.2, sight: 7, r: 0.3,
             cost: { grain: 50, coins: 30 }, time: 8, hits: 'both', airX: 1.5, shot: 'pellet', from: 'shed',
             blurb: 'Throws owl pellets from a distance. Good against flying owls.' },
  tractor: { name: 'Tractor', air: false, hp: 420, dmg: 32, cd: 2, range: 0.6, speed: 1.5, sight: 6, r: 0.48,
             cost: { grain: 120, coins: 80 }, time: 14, hits: 'ground', bldX: 3, from: 'shed',
             blurb: 'Slow and tough. Rams buildings for triple damage, and knocks down trees.' },
  screech: { name: 'Screech Owl', air: true, hp: 60, dmg: 5, cd: 0.7, range: 1, speed: 4.6, sight: 10, r: 0.3,
             cost: { grain: 40, coins: 30 }, time: 6, hits: 'both', from: 'roost',
             blurb: 'A fast scout that sees a long way.' },
  barnowl: { name: 'Barn Owl', air: true, hp: 130, dmg: 12, cd: 0.9, range: 2.5, speed: 3.3, sight: 8, r: 0.38,
             cost: { grain: 80, coins: 60 }, time: 10, hits: 'both', airX: 1.5, shot: 'feather', from: 'roost',
             blurb: 'Fights in the air and on the ground. Best against other owls.' },
  horned:  { name: 'Great Horned Owl', air: true, hp: 280, dmg: 40, cd: 2.6, range: 1.2, speed: 2.0, sight: 7, r: 0.5,
             cost: { grain: 140, coins: 110 }, time: 16, hits: 'ground', bldX: 1.5, splash: 1.3, shot: 'pinecone', from: 'roost',
             blurb: 'Drops pinecones on whatever is below. Can\'t fight other owls.' },
};
const UNIT_KEYS = Object.keys(UNITS);

// make: per second at level 1. trains: what it makes. attack: towers (and the barn's loft).
// area: how far from it (in tiles) you can build.
const BUILDS = {
  barn:   { name: 'Barn', w: 4, h: 4, hp: 3000, sight: 10, area: 12, make: { grain: 1.5, coins: 1.5, wisdom: 0.05 },
            attack: { dmg: 8, cd: 1, range: 6, hits: 'both' }, cost: { grain: 300, coins: 300 }, time: 0,
            // after a barn falls, its farm has `wait` seconds to start a new one, for `cost`
            rebuild: { cost: { grain: 500, coins: 500 }, time: 40, wait: 30 },
            blurb: 'Your home. If it falls, build a new one fast or you lose. Owls in the loft hoot at anything close.' },
  field:  { name: 'Cornfield', w: 3, h: 3, hp: 300, sight: 4, area: 5, make: { grain: 1.4 }, cost: { coins: 60 }, time: 12,
            blurb: 'Grows grain.' },
  stand:  { name: 'Farm Stand', w: 2, h: 2, hp: 350, sight: 4, area: 5, make: { coins: 1.6 }, cost: { grain: 70, coins: 10 }, time: 12,
            blurb: 'Sells what the farm grows, for coins.' },
  school: { name: 'Schoolhouse', w: 3, h: 3, hp: 600, sight: 5, area: 5, make: { wisdom: 0.3 }, cost: { grain: 100, coins: 150 }, time: 25,
            blurb: 'Owls study here and earn wisdom, for the tech tree.' },
  shed:   { name: 'Tool Shed', w: 3, h: 3, hp: 700, sight: 5, area: 5, trains: ['owlet', 'pellet', 'tractor'],
            cost: { grain: 60, coins: 120 }, time: 20, blurb: 'Trains land units.' },
  roost:  { name: 'Roost', w: 3, h: 3, hp: 650, sight: 6, area: 5, trains: ['screech', 'barnowl', 'horned'],
            cost: { grain: 80, coins: 150 }, time: 22, blurb: 'Trains flying owls.' },
  tower:  { name: 'Lookout Tower', w: 2, h: 2, hp: 550, sight: 9, area: 4, attack: { dmg: 14, cd: 1, range: 7, hits: 'both' },
            cost: { grain: 40, coins: 110 }, time: 18, blurb: 'Shoots at anything in range, on the ground or in the air.' },
  wall:   { name: 'Hay Bale Wall', w: 1, h: 1, hp: 260, sight: 1, area: 0, cost: { coins: 6 }, time: 3, noUp: true,
            blurb: 'Blocks land units, yours too. Drag to build a line.' },
};
const BUILD_MENU = ['field', 'stand', 'school', 'tower', 'shed', 'roost', 'wall'];

// Building levels: health, what it makes, how fast it trains, tower damage and range.
const LEVEL = {
  hp: [1, 1.5, 2], make: [1, 1.6, 2.3], train: [1, 1.3, 1.6], dmg: [1, 1.4, 1.9], range: [0, 1, 2],
  cost: [0, 1.5, 3], time: [0, 15, 25], need: [null, 'carpentry', 'masonry'],
};

// The tech tree: four columns, each tech needs the one above it.
const TECHS = [
  { id: 'seeds',     col: 0, row: 0, cost: 8,  name: 'Better Seeds',   text: 'Cornfields grow 30% more grain.' },
  { id: 'haggle',    col: 0, row: 1, cost: 18, name: 'Haggling',       text: 'Farm stands make 30% more coins.' },
  { id: 'harvest',   col: 0, row: 2, cost: 35, name: 'Harvest Moon',   text: 'Everything your farm makes, wisdom too, goes up 25%.' },
  { id: 'carpentry', col: 1, row: 0, cost: 8,  name: 'Carpentry',      text: 'Buildings can be upgraded to level 2.' },
  { id: 'beams',     col: 1, row: 1, cost: 18, name: 'Sturdy Beams',   text: 'Buildings get 25% more health. Hay bale walls get 150% more.' },
  { id: 'masonry',   col: 1, row: 2, cost: 35, name: 'Masonry',        text: 'Buildings can be upgraded to level 3.' },
  { id: 'beaks',     col: 2, row: 0, cost: 10, name: 'Sharp Beaks',    text: 'Land units do 20% more damage.' },
  { id: 'down',      col: 2, row: 1, cost: 20, name: 'Thick Down',     text: 'Land units get 25% more health.' },
  { id: 'feet',      col: 2, row: 2, cost: 30, name: 'Quick Feet',     text: 'Land units move 25% faster, and Pellet Owls throw 1.5 tiles farther.' },
  { id: 'eyes',      col: 3, row: 0, cost: 10, name: 'Keen Eyes',      text: 'Everything you have sees 2 tiles farther. Towers reach 1 tile farther.' },
  { id: 'wings',     col: 3, row: 1, cost: 20, name: 'Strong Wings',   text: 'Flying owls get 25% more health and fly 15% faster.' },
  { id: 'talons',    col: 3, row: 2, cost: 30, name: 'Sharp Talons',   text: 'Flying owls do 20% more damage, and pinecones hit a wider area.' },
];
const TECH = Object.fromEntries(TECHS.map(t => [t.id, t]));
const TECH_COLS = ['Growing', 'Building', 'Land', 'Air'];
const techNeeds = t => TECHS.find(o => o.col === t.col && o.row === t.row - 1);
// seconds to learn, by row; a farm learns one tech at a time
const techTime = t => [30, 45, 60][t.row];

// ---- stats with techs and levels ---------------------------------------------
function uMaxHp(type, p) {
  const d = UNITS[type];
  return Math.round(d.hp * (d.air ? (p.techs.wings ? 1.25 : 1) : (p.techs.down ? 1.25 : 1)));
}
function uDmg(type, p) {
  const d = UNITS[type];
  return d.dmg * (d.air ? (p.techs.talons ? 1.2 : 1) : (p.techs.beaks ? 1.2 : 1));
}
function uSpeed(type, p) {
  const d = UNITS[type];
  return d.speed * (d.air ? (p.techs.wings ? 1.15 : 1) : (p.techs.feet ? 1.25 : 1));
}
function uRange(type, p) { return UNITS[type].range + (type === 'pellet' && p.techs.feet ? 1.5 : 0); }
function uSight(type, p) { return UNITS[type].sight + (p.techs.eyes ? 2 : 0); }
function uSplash(type, p) { return (UNITS[type].splash || 0) * (p.techs.talons ? 1.5 : 1); }
function bMaxHp(type, level, p) {
  const d = BUILDS[type];
  const tech = p.techs.beams ? (type === 'wall' ? 2.5 : 1.25) : 1;
  return Math.round(d.hp * LEVEL.hp[level - 1] * tech);
}
function bSight(type, p) { return BUILDS[type].sight + (p.techs.eyes ? 2 : 0); }
function bRange(type, level, p) {
  const a = BUILDS[type].attack;
  return a ? a.range + LEVEL.range[level - 1] + (p.techs.eyes ? 1 : 0) : 0;
}
// what placing one costs for farm p: each new barn costs twice the one before
function bCost(type, p) {
  if (type !== 'barn') return BUILDS[type].cost;
  const c = BUILDS.barn.rebuild.cost, m = 2 ** (p.rebuilds || 0);
  return { grain: c.grain * m, coins: c.coins * m };
}
const REPAIR_WAIT = 10; // seconds without a hit before a building starts to mend
function bArea(b) { return BUILDS[b.type].area + (b.type === 'barn' ? (b.level - 1) * 3 : 0); }
function upCost(type, level) { // to go from level to level + 1
  const c = BUILDS[type].cost, m = LEVEL.cost[level];
  return { grain: Math.round((c.grain || 0) * m), coins: Math.round((c.coins || 0) * m) };
}

// ---- random numbers (seeded, for the map) -------------------------------------
function mulberry32(a) {
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
// a fixed 0..1 per tile, for drawing grass and trees the same every frame
function tileHash(x, y, s = 0) {
  let h = Math.imul(x * 374761393 + y * 668265263 + s * 2246822519, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---- the map -----------------------------------------------------------------
// Terrain: 0 grass, 1 dirt lane, 2 trees, 3 pond, 4 rocks. Land units and buildings
// need 0 or 1; flying owls go anywhere.
const T_GRASS = 0, T_DIRT = 1, T_TREE = 2, T_POND = 3, T_ROCK = 4;
const TREE_TIME = 6; // seconds for a tractor to knock down a tree

function valueNoise(rng, N, step) {
  const gw = Math.ceil(N / step) + 2, grid = new Float32Array(gw * gw);
  for (let i = 0; i < grid.length; i++) grid[i] = rng();
  const s = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const fx = x / step, fy = y / step, ix = Math.floor(fx), iy = Math.floor(fy), tx = s(fx - ix), ty = s(fy - iy);
    const a = grid[iy * gw + ix], b = grid[iy * gw + ix + 1], c = grid[(iy + 1) * gw + ix], d = grid[(iy + 1) * gw + ix + 1];
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  };
}

// Players start in corners; with two, in opposite ones. Returns tiles (Uint8Array) and
// the start of each player (the middle of its barn).
function makeMap(N, players, seed) {
  const rng = mulberry32(seed);
  const tiles = new Uint8Array(N * N);
  const n1 = valueNoise(rng, N, 9), n2 = valueNoise(rng, N, 4), p1 = valueNoise(rng, N, 13);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const f = n1(x, y) * 0.7 + n2(x, y) * 0.3, p = p1(x, y);
    let t = T_GRASS;
    if (f > 0.66) t = T_TREE;
    if (p > 0.77) t = T_POND;
    else if (rng() < 0.004) t = T_ROCK;
    tiles[y * N + x] = t;
  }
  const inset = Math.round(N * 0.14) + 2;
  const corners = [[inset, N - inset], [N - inset, inset], [inset, inset], [N - inset, N - inset]];
  let order;
  if (players === 2) order = rng() < 0.5 ? [0, 1] : [2, 3];
  else order = [0, 1, 2, 3].sort(() => rng() - 0.5).slice(0, players);
  const starts = order.map(i => ({ x: corners[i][0], y: corners[i][1] }));
  const set = (x, y, t) => { if (x >= 1 && y >= 1 && x < N - 1 && y < N - 1) tiles[y * N + x] = t; };
  // dirt lanes from each farm to the middle, wobbling a little, so every farm can reach every other
  const mid = N / 2;
  for (const s of starts) {
    let x = s.x, y = s.y, k = 0;
    while (Math.hypot(mid - x, mid - y) > 1 && k++ < N * 3) {
      const a = Math.atan2(mid - y, mid - x) + (rng() - 0.5) * 1.2;
      x += Math.cos(a) * 0.7; y += Math.sin(a) * 0.7;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) set(Math.floor(x) + dx, Math.floor(y) + dy, T_DIRT);
    }
  }
  // open ground around each farm
  for (const s of starts) {
    for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) {
      const d = Math.hypot(dx, dy) + (rng() - 0.5) * 1.5;
      const i = (s.y + dy) * N + s.x + dx;
      if (d < 9.5 && tiles[i] !== T_DIRT) set(s.x + dx, s.y + dy, T_GRASS);
    }
  }
  // a border of trees, and grass that land units can't reach becomes trees too
  for (let i = 0; i < N; i++) { tiles[i] = tiles[(N - 1) * N + i] = tiles[i * N] = tiles[i * N + N - 1] = T_TREE; }
  const seen = new Uint8Array(N * N), q = [starts[0].y * N + starts[0].x];
  seen[q[0]] = 1;
  while (q.length) {
    const i = q.pop(), x = i % N, y = (i / N) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const j = (y + dy) * N + x + dx;
      if (!seen[j] && tiles[j] <= T_DIRT) { seen[j] = 1; q.push(j); }
    }
  }
  for (let i = 0; i < N * N; i++) if (tiles[i] <= T_DIRT && !seen[i]) tiles[i] = T_TREE;
  return { tiles, starts };
}

// ---- path finding ----------------------------------------------------------------
// A* over tiles, 8 ways, no cutting corners. walk(i) says whether a tile is open.
// The goal is a point or a rectangle and a reach: any tile whose middle is within reach
// of it will do. If there's no way there, it goes as close as it can get.
class Pather {
  constructor(N) {
    this.N = N;
    const n = N * N;
    this.g = new Float32Array(n); this.f = new Float32Array(n);
    this.from = new Int32Array(n); this.stamp = new Uint32Array(n); this.shut = new Uint32Array(n);
    this.gen = 0; this.heap = new Int32Array(n + 8);
  }
  find(walk, sx, sy, goal, maxNodes = 9000) {
    const N = this.N, g = this.g, f = this.f, from = this.from, stamp = this.stamp, shut = this.shut, heap = this.heap;
    const gen = ++this.gen;
    const gx0 = goal.x0 ?? goal.x, gy0 = goal.y0 ?? goal.y, gx1 = goal.x1 ?? goal.x, gy1 = goal.y1 ?? goal.y, reach = goal.r || 0;
    const distTo = (x, y) => { // tile middle to goal
      const cx = x + 0.5, cy = y + 0.5;
      const dx = cx < gx0 ? gx0 - cx : cx > gx1 ? cx - gx1 : 0, dy = cy < gy0 ? gy0 - cy : cy > gy1 ? cy - gy1 : 0;
      return { dx, dy };
    };
    const h = (x, y) => { const { dx, dy } = distTo(x, y); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
    const done = (x, y) => { const { dx, dy } = distTo(x, y); return dx * dx + dy * dy <= reach * reach; };
    let hn = 0;
    const push = i => { // binary heap on f
      let k = hn++; heap[k] = i;
      while (k > 0) { const p = (k - 1) >> 1; if (f[heap[p]] <= f[i]) break; heap[k] = heap[p]; heap[p] = i; k = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap[--hn];
      let k = 0;
      if (hn > 0) {
        heap[0] = last;
        for (;;) {
          const l = 2 * k + 1, r = l + 1;
          let m = k;
          if (l < hn && f[heap[l]] < f[heap[m]]) m = l;
          if (r < hn && f[heap[r]] < f[heap[m]]) m = r;
          if (m === k) break;
          heap[k] = heap[m]; heap[m] = last; k = m;
        }
      }
      return top;
    };
    sx = Math.max(0, Math.min(N - 1, sx | 0)); sy = Math.max(0, Math.min(N - 1, sy | 0));
    const s = sy * N + sx;
    g[s] = 0; f[s] = h(sx, sy); from[s] = -1; stamp[s] = gen; push(s);
    let best = s, bestH = f[s], found = -1, count = 0;
    while (hn > 0 && count++ < maxNodes) {
      const i = pop();
      if (shut[i] === gen) continue;
      shut[i] = gen;
      const x = i % N, y = (i / N) | 0;
      if (done(x, y)) { found = i; break; }
      const hi = f[i] - g[i];
      if (hi < bestH) { bestH = hi; best = i; }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const j = ny * N + nx;
        if (shut[j] === gen || !walk(j)) continue;
        if (dx && dy && (!walk(y * N + nx) || !walk(ny * N + x))) continue;
        const ng = g[i] + (dx && dy ? 1.4142 : 1);
        if (stamp[j] === gen && ng >= g[j]) continue;
        stamp[j] = gen; g[j] = ng; f[j] = ng + h(nx, ny) * 1.05; from[j] = i;
        push(j);
      }
    }
    let end = found >= 0 ? found : best;
    const path = [];
    while (end >= 0 && end !== s) { path.push(end); end = from[end]; }
    path.reverse();
    return { path: path.map(i => ({ x: i % N + 0.5, y: ((i / N) | 0) + 0.5 })), reached: found >= 0 };
  }
}
