'use strict';
// Barnstorm: the game itself (no drawing). Player 0 is you; the rest are rival farms run
// by ai.js. Everything that needs saving is plain data, linked by ids, so a game saves
// as JSON (save/load at the bottom).

class World {
  constructor(opt, data) {
    if (data) { this.loadFrom(data); return; }
    this.N = MAP_SIZES[opt.size] || 96;
    this.size = opt.size; this.diff = opt.diff; this.seed = opt.seed ?? (Math.random() * 1e9) | 0;
    const count = 1 + opt.ais;
    const { tiles, starts } = makeMap(this.N, count, this.seed);
    this.tiles = tiles;
    this.time = 0; this.nextId = 1;
    this.players = starts.map((s, i) => ({
      id: i, ai: i > 0, alive: true, start: s, ...START_STOCK, techs: {}, learning: null,
      stats: { made: 0, lost: 0, kills: 0, built: 0, razed: 0 }, brain: null,
    }));
    this.ents = [];
    this.explored = new Uint8Array(this.N * this.N);
    this.setup();
    for (const p of this.players) {
      const barn = this.addBuilding('barn', p.id, p.start.x - 2, p.start.y - 2, true);
      p.barn = barn.id;
      const sx = p.start.x, sy = p.start.y, out = Math.sign(this.N / 2 - sx) || 1, outY = Math.sign(this.N / 2 - sy) || 1;
      [['owlet', 0, 3.5], ['owlet', 1, 3.5], ['pellet', 2, 3.5], ['screech', 3.5, 1]].forEach(([t, a, b]) =>
        this.addUnit(t, p.id, sx + out * (1 + a) - out * 0.5 + 0.5, sy + outY * b + 0.5));
    }
    this.result = null;
    this.coach = null;
    this.spawnCritters();
  }
  // things rebuilt on load: lookups, the occupancy grid, path finder, fog
  setup() {
    const n = this.N * this.N;
    this.occ = new Int32Array(n);
    this.vis = new Uint8Array(n);
    this.byId = new Map();
    this.pather = new Pather(this.N);
    this.shots = []; this.fx = []; this.events = [];
    this.fogT = 0; this.fogOff = false;
    this.circles = new Map();
    this.walk = i => this.tiles[i] <= T_DIRT && this.occ[i] === 0;
    for (const e of this.ents) {
      this.byId.set(e.id, e);
      if (e.k === 'b') this.stamp(e, e.id);
    }
  }

  // ---- entities ------------------------------------------------------------------
  addUnit(type, owner, x, y) {
    const p = this.players[owner];
    const u = { id: this.nextId++, k: 'u', type, owner, x, y, hp: uMaxHp(type, p), cd: 0, face: Math.PI / 2,
      order: { t: 'idle' }, tgt: 0, home: { x, y }, scan: Math.random() * 0.3, air: UNITS[type].air, bob: Math.random() * 6 };
    this.ents.push(u); this.byId.set(u.id, u);
    return u;
  }
  addBuilding(type, owner, tx, ty, done) {
    const p = this.players[owner], d = BUILDS[type];
    const max = bMaxHp(type, 1, p);
    const b = { id: this.nextId++, k: 'b', type, owner, tx, ty, w: d.w, h: d.h, level: 1, done: !!done, prog: done ? 1 : 0,
      hp: done ? max : Math.max(1, max * 0.1), cd: 0, queue: [], rally: null, up: null, tgt: 0, scan: 0, seen: owner === 0 };
    this.ents.push(b); this.byId.set(b.id, b);
    this.stamp(b, b.id);
    this.clearFootprint(b);
    return b;
  }
  stamp(b, v) {
    for (let y = b.ty; y < b.ty + b.h; y++) for (let x = b.tx; x < b.tx + b.w; x++) this.occ[y * this.N + x] = v;
  }
  // land units standing where a building goes step out to the nearest open tile
  clearFootprint(b) {
    for (const u of this.ents) {
      if (u.k !== 'u' || u.air || u.dead) continue;
      if (u.x < b.tx - 0.2 || u.x > b.tx + b.w + 0.2 || u.y < b.ty - 0.2 || u.y > b.ty + b.h + 0.2) continue;
      const t = this.nearestOpen(u.x, u.y);
      if (t) { u.x = t.x; u.y = t.y; u.path = null; }
    }
  }
  nearestOpen(x, y) {
    const N = this.N, sx = Math.floor(x), sy = Math.floor(y);
    for (let r = 0; r < 12; r++) {
      let best = null, bd = 1e9;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = sx + dx, ty = sy + dy;
        if (tx < 0 || ty < 0 || tx >= N || ty >= N || !this.walk(ty * N + tx)) continue;
        const d = Math.hypot(tx + 0.5 - x, ty + 0.5 - y);
        if (d < bd) { bd = d; best = { x: tx + 0.5, y: ty + 0.5 }; }
      }
      if (best) return best;
    }
    return null;
  }
  get(id) { const e = id && this.byId.get(id); return e && !e.dead ? e : null; }
  cx(e) { return e.k === 'b' ? e.tx + e.w / 2 : e.x; }
  cy(e) { return e.k === 'b' ? e.ty + e.h / 2 : e.y; }
  radius(e) { return e.k === 'u' ? UNITS[e.type].r : 0; }
  // the gap between the edges of a unit and anything
  gap(u, t) {
    const r = UNITS[u.type].r;
    if (t.k === 'u') return Math.hypot(t.x - u.x, t.y - u.y) - r - UNITS[t.type].r;
    const dx = Math.max(t.tx - u.x, 0, u.x - (t.tx + t.w)), dy = Math.max(t.ty - u.y, 0, u.y - (t.ty + t.h));
    return Math.hypot(dx, dy) - r;
  }
  // from a building's edge to a point
  gapB(b, x, y, r = 0) {
    const dx = Math.max(b.tx - x, 0, x - (b.tx + b.w)), dy = Math.max(b.ty - y, 0, y - (b.ty + b.h));
    return Math.hypot(dx, dy) - r;
  }
  canHit(hits, t) { return t.air ? hits !== 'ground' : hits !== 'air'; }
  unitsOf(owner) { return this.ents.filter(e => e.k === 'u' && e.owner === owner && !e.dead); }
  buildingsOf(owner) { return this.ents.filter(e => e.k === 'b' && e.owner === owner && !e.dead); }
  popOf(owner) {
    let n = 0;
    for (const e of this.ents) if (e.owner === owner && !e.dead) n += e.k === 'u' ? 1 : e.queue.length;
    return n;
  }
  cost(c, p) { return (c.grain || 0) <= p.grain + 1e-6 && (c.coins || 0) <= p.coins + 1e-6; }
  pay(c, p, sign = -1) { p.grain += sign * (c.grain || 0); p.coins += sign * (c.coins || 0); }

  // ---- building ----------------------------------------------------------------
  // Why a building can't go here ('' if it can). spacing keeps a ring of open ground
  // around it (the rival farms use it so they never wall themselves in).
  whyNot(type, owner, tx, ty, spacing = 0) {
    const d = BUILDS[type], N = this.N, p = this.players[owner];
    if (tx < 1 || ty < 1 || tx + d.w > N - 1 || ty + d.h > N - 1) return 'edge';
    for (let y = ty - spacing; y < ty + d.h + spacing; y++) for (let x = tx - spacing; x < tx + d.w + spacing; x++) {
      if (x < 0 || y < 0 || x >= N || y >= N) return 'edge';
      const i = y * N + x;
      if (this.tiles[i] > T_DIRT) return 'ground';
      if (this.occ[i]) return 'taken';
      if (owner === 0 && !this.explored[i]) return 'unseen';
    }
    if (!this.inArea(owner, tx + d.w / 2, ty + d.h / 2)) return 'far';
    for (const u of this.ents) { // enemy land units in the way
      if (u.k === 'u' && !u.air && !u.dead && u.owner !== owner && u.x > tx - 0.3 && u.x < tx + d.w + 0.3 && u.y > ty - 0.3 && u.y < ty + d.h + 0.3) return 'units';
    }
    return '';
  }
  // Near one of your buildings, or where one of your land owls can see.
  inArea(owner, x, y) {
    const p = this.players[owner];
    for (const e of this.ents) {
      if (e.owner !== owner || e.dead) continue;
      if (e.k === 'b') { if (BUILDS[e.type].area && this.gapB(e, x, y) <= bArea(e)) return true; }
      else if (!e.air && Math.hypot(e.x - x, e.y - y) <= uSight(e.type, p)) return true;
    }
    return false;
  }
  build(type, owner, tx, ty) {
    const p = this.players[owner], c = bCost(type, p);
    if (!p.alive || this.whyNot(type, owner, tx, ty) || !this.cost(c, p)) return null;
    if (type === 'barn' && !p.homeless) return null; // only to replace one that fell
    this.pay(c, p);
    const b = this.addBuilding(type, owner, tx, ty, false);
    if (type === 'barn') { p.barn = b.id; p.homeless = null; p.rebuilds = (p.rebuilds || 0) + 1; }
    return b;
  }
  canUpgrade(b) {
    const p = this.players[b.owner], need = LEVEL.need[b.level];
    return b.done && !b.up && !BUILDS[b.type].noUp && b.level < 3 && (!need || p.techs[need]);
  }
  upgrade(b) {
    const p = this.players[b.owner];
    if (!this.canUpgrade(b)) return false;
    const c = upCost(b.type, b.level);
    if (!this.cost(c, p)) return false;
    this.pay(c, p);
    b.up = { t: 0, total: LEVEL.time[b.level] };
    return true;
  }
  // tear down one of your own (not the barn): half back, or 3/4 while it's still going up
  raze(b) {
    if (b.type === 'barn' || b.dead) return;
    const p = this.players[b.owner], back = b.done ? 0.5 : 0.75;
    this.pay({ grain: Math.round((BUILDS[b.type].cost.grain || 0) * back), coins: Math.round((BUILDS[b.type].cost.coins || 0) * back) }, p, 1);
    for (const q of b.queue) if (!q.unpaid) this.pay(UNITS[q.type].cost, p, 1);
    b.queue = [];
    this.kill(b, -1);
  }
  train(b, type) {
    const p = this.players[b.owner], d = UNITS[type];
    if (!b.done || d.from !== b.type || b.queue.length >= 5) return 'full';
    if (this.popOf(b.owner) >= UNIT_CAP) return 'cap';
    if (!this.cost(d.cost, p)) return 'cost';
    this.pay(d.cost, p);
    b.queue.push({ type, t: 0 });
    return '';
  }
  untrain(b, i) {
    const q = b.queue[i];
    if (!q) return;
    if (!q.unpaid) this.pay(UNITS[q.type].cost, this.players[b.owner], 1);
    b.queue.splice(i, 1);
  }
  // Repeat: each unit that comes out goes back on the end of the queue, paid for when
  // its turn comes (it waits while you're short). Off: drop the ones not paid for yet.
  setAgain(b, on) {
    b.again = !!on;
    if (!on) b.queue = b.queue.filter(q => !q.unpaid);
  }
  research(owner, id) {
    const p = this.players[owner], t = TECH[id], need = techNeeds(t);
    if (!t || p.techs[id] || p.learning || (need && !p.techs[need.id]) || p.wisdom < t.cost) return false;
    p.wisdom -= t.cost;
    p.learning = { id, t: 0 };
    return true;
  }
  // stop learning: the wisdom comes back
  unlearn(owner) {
    const p = this.players[owner];
    if (!p.learning) return;
    p.wisdom += TECH[p.learning.id].cost;
    p.learning = null;
  }
  learnLeft(p) { return p.learning ? techTime(TECH[p.learning.id]) - p.learning.t : 0; }
  learned(p) {
    const id = p.learning.id;
    p.learning = null;
    // health techs raise what's already out there by the same share
    const before = new Map(this.ents.filter(e => e.owner === p.id && !e.dead).map(e => [e, this.maxHp(e)]));
    p.techs[id] = true;
    for (const [e, m] of before) e.hp *= this.maxHp(e) / m;
    if (p.id === 0) this.events.push({ t: 'tech', id });
  }
  maxHp(e) {
    const p = this.players[e.owner];
    return e.k === 'u' ? uMaxHp(e.type, p) : bMaxHp(e.type, e.level, p);
  }

  // ---- orders --------------------------------------------------------------------
  // Spread a group around the point so they don't all fight for the same spot.
  command(units, t, x, y, target) {
    units = units.filter(u => u && !u.dead && u.k === 'u');
    if (!units.length) return;
    if (t === 'attack' && target) {
      for (const u of units) {
        if (this.canHit(UNITS[u.type].hits, target)) { u.order = { t: 'attack', id: target.id }; u.tgt = target.id; }
        else u.order = { t: 'amove', x: this.cx(target), y: this.cy(target) };
        u.path = null; u.stuck = 0;
      }
      return;
    }
    if (t === 'explore' || t === 'wander') { // they pick their own spots as they go (see roam)
      for (const u of units) { u.order = { t, x: null, y: null, cx: u.x, cy: u.y, skip: [] }; u.tgt = 0; u.path = null; u.stuck = 0; }
      return;
    }
    if (t === 'clear') { // tractors knock down trees: each takes a different one near the spot
      const trees = this.treesNear(x, y, units.length);
      if (!trees.length) return;
      units.forEach((u, i) => { const k = trees[i % trees.length]; u.order = { t, tx: k.x, ty: k.y, w: 0 }; u.tgt = 0; u.path = null; u.stuck = 0; });
      return;
    }
    if (t === 'stop' || t === 'hold') {
      for (const u of units) { u.order = { t: t === 'hold' ? 'hold' : 'idle' }; u.tgt = 0; u.path = null; u.home = { x: u.x, y: u.y }; }
      return;
    }
    const spots = this.spread(units.length, x, y);
    const mx = units.reduce((s, u) => s + u.x, 0) / units.length, my = units.reduce((s, u) => s + u.y, 0) / units.length;
    // the unit furthest along the way takes the spot furthest along, so they don't cross
    const dirx = x - mx, diry = y - my;
    const key = (px, py) => px * dirx + py * diry;
    const us = [...units].sort((a, b) => key(a.x, a.y) - key(b.x, b.y));
    const ss = spots.sort((a, b) => key(a.x, a.y) - key(b.x, b.y));
    us.forEach((u, i) => { u.order = { t, x: ss[i].x, y: ss[i].y }; u.tgt = 0; u.path = null; u.stuck = 0; });
  }
  // ---- trees -------------------------------------------------------------------------
  // A tree a tractor can knock down: not the border, and with open ground beside it.
  canClear(x, y) {
    const N = this.N;
    if (x < 1 || y < 1 || x >= N - 1 || y >= N - 1 || this.tiles[y * N + x] !== T_TREE) return false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (this.tiles[(y + dy) * N + x + dx] <= T_DIRT) return true;
    return false;
  }
  // the n trees nearest the spot that can be knocked down (deep in a wood: its edge)
  treesNear(x, y, n) {
    const out = [], cx = Math.floor(x), cy = Math.floor(y);
    for (let r = 0; r <= 6 && out.length < n; r++) {
      const ring = [];
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !this.canClear(cx + dx, cy + dy)) continue;
        ring.push({ x: cx + dx, y: cy + dy, d: Math.hypot(cx + dx + 0.5 - x, cy + dy + 0.5 - y) });
      }
      ring.sort((a, b) => a.d - b.d);
      out.push(...ring.slice(0, n - out.length));
    }
    return out;
  }
  clearTree(u, o, dt) {
    const N = this.N, i = o.ty * N + o.tx;
    const idle = () => { u.order = { t: 'idle' }; u.home = { x: u.x, y: u.y }; u.path = null; };
    if (this.tiles[i] !== T_TREE) { idle(); return; }
    const goal = { x0: o.tx, y0: o.ty, x1: o.tx + 1, y1: o.ty + 1, r: 0.8, key: 'c' + i, x: o.tx + 0.5, y: o.ty + 0.5 };
    if (!this.go(u, goal, dt, false)) return;
    const gx = Math.max(o.tx, Math.min(o.tx + 1, u.x)), gy = Math.max(o.ty, Math.min(o.ty + 1, u.y));
    if (Math.hypot(gx - u.x, gy - u.y) > 1.1) { idle(); return; } // couldn't get to it
    u.face = Math.atan2(o.ty + 0.5 - u.y, o.tx + 0.5 - u.x);
    u.path = null;
    o.w += dt;
    if (u.cd <= 0) {
      u.cd = UNITS[u.type].cd;
      this.fx.push({ k: 'bump', x: (u.x + o.tx + 0.5) / 2, y: (u.y + o.ty + 0.5) / 2, t: 0, life: 0.25 });
      this.fx.push({ k: 'leaves', x: o.tx + 0.5, y: o.ty + 0.5, t: 0, life: 0.9, seed: Math.random() * 6, n: 4 });
    }
    if (o.w >= TREE_TIME) {
      this.tiles[i] = T_GRASS;
      this.events.push({ t: 'tile', x: o.tx, y: o.ty });
      this.fx.push({ k: 'leaves', x: o.tx + 0.5, y: o.ty + 0.5, t: 0, life: 1.2, seed: Math.random() * 6, n: 10 });
      idle();
    }
  }
  spread(n, x, y) {
    const out = [], gapS = 0.85;
    for (let r = 0; out.length < n && r < 20; r++) {
      for (let dy = -r; dy <= r && out.length < n; dy++) for (let dx = -r; dx <= r && out.length < n; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        out.push({ x: x + dx * gapS, y: y + dy * gapS });
      }
    }
    return out;
  }

  // ---- the clock -------------------------------------------------------------------
  update(dt) {
    this.time += dt;
    this.pathBudget = 10;
    this.buildGrid();
    for (const p of this.players) {
      if (p.ai && p.alive && this.coach == null) { // the rival farms wait while you do the tutorial
        p.brain = p.brain || aiNew(this, p);
        p.brain.next -= dt;
        if (p.brain.next <= 0) { p.brain.next = DIFF[this.diff].think; aiThink(this, p); }
      }
    }
    for (const p of this.players) if (p.alive && p.homeless && this.time >= p.homeless.until) this.fall(p.id, p.homeless.by);
    for (const p of this.players) {
      if (!p.learning || !p.alive) continue;
      p.learning.t += dt;
      if (p.learning.t >= techTime(TECH[p.learning.id])) this.learned(p);
    }
    for (const e of this.ents) {
      if (e.dead) continue;
      if (e.doom && this.time >= e.doom) { this.kill(e, -1); continue; }
      if (e.k === 'u') this.updUnit(e, dt); else this.updBuilding(e, dt);
      if (e.hit > 0) e.hit -= dt;
    }
    this.separate(dt);
    if (this.coach == null) { this.updCritters(dt); this.updSacks(dt); } // the mice and cats (critters.js)
    this.updShots(dt);
    for (const f of this.fx) f.t += dt;
    this.fx = this.fx.filter(f => f.t < f.life);
    if (this.ents.some(e => e.dead)) {
      this.ents = this.ents.filter(e => { if (e.dead) this.byId.delete(e.id); return !e.dead; });
    }
    this.fogT -= dt;
    if (this.fogT <= 0) { this.fogT = 0.2; this.updFog(); }
  }

  // units into a coarse grid (4 tiles), buildings into every cell they touch
  buildGrid() {
    const C = 4, gw = Math.ceil(this.N / C);
    this.gw = gw;
    if (!this.cells || this.cells.length !== gw * gw) this.cells = Array.from({ length: gw * gw }, () => []);
    for (const c of this.cells) c.length = 0;
    for (const e of this.ents) {
      if (e.dead) continue;
      if (e.k === 'u') this.cells[Math.min(gw - 1, (e.y / C) | 0) * gw + Math.min(gw - 1, (e.x / C) | 0)].push(e);
      else {
        for (let cy = (e.ty / C) | 0; cy <= ((e.ty + e.h - 1) / C | 0); cy++)
          for (let cx = (e.tx / C) | 0; cx <= ((e.tx + e.w - 1) / C | 0); cx++) this.cells[cy * gw + cx].push(e);
      }
    }
  }
  near(x, y, r, fn) {
    const C = 4, gw = this.gw;
    const x0 = Math.max(0, ((x - r) / C) | 0), x1 = Math.min(gw - 1, ((x + r) / C) | 0);
    const y0 = Math.max(0, ((y - r) / C) | 0), y1 = Math.min(gw - 1, ((y + r) / C) | 0);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) for (const e of this.cells[cy * gw + cx]) fn(e);
  }
  // Best enemy to go for within reach: fighters first, then other units, then buildings, walls last.
  acquire(x, y, owner, hits, reach, r = 0) {
    let best = null, bs = 1e9;
    const seenB = new Set();
    this.near(x, y, reach + 4, e => {
      if (e.dead || e.owner === owner || !this.canHit(hits, e) || e.doom) return;
      if (e.k === 'b') { if (seenB.has(e.id)) return; seenB.add(e.id); }
      const d = e.k === 'u' ? Math.hypot(e.x - x, e.y - y) - r - UNITS[e.type].r : this.gapB(e, x, y, r);
      if (d > reach) return;
      let s = d;
      if (e.k === 'b') s += e.type === 'wall' ? 12 : (BUILDS[e.type].attack ? 2 : 6);
      if (s < bs) { bs = s; best = e; }
    });
    return best;
  }

  updUnit(u, dt) {
    const d = UNITS[u.type], p = this.players[u.owner];
    u.cd -= dt;
    const o = u.order;
    let t = this.get(u.tgt);
    if (t && !this.canHit(d.hits, t)) t = null;
    if (o.t === 'attack') {
      t = this.get(o.id);
      if (!t) { u.order = { t: 'idle' }; u.home = { x: u.x, y: u.y }; }
    } else if (o.t !== 'move' && o.t !== 'explore') { // explorers don't stop to fight
      u.scan -= dt;
      if (u.scan <= 0 && (!t || t.k === 'b')) {
        u.scan = 0.3 + Math.random() * 0.2;
        const reach = o.t === 'hold' ? uRange(u.type, p) : uSight(u.type, p);
        const n = this.acquire(u.x, u.y, u.owner, d.hits, reach, d.r);
        if (n && (!t || n.k === 'u')) t = n;
      }
      // chasing too far from where it was told to stand: give up and go back
      if (t && o.t === 'idle' && Math.hypot(u.x - u.home.x, u.y - u.home.y) > 9) {
        t = null; u.order = { t: 'move', x: u.home.x, y: u.home.y };
      }
    }
    u.tgt = t ? t.id : 0;
    u.moving = false;
    if (t) {
      const reach = uRange(u.type, p);
      if (this.gap(u, t) <= reach) {
        u.face = Math.atan2(this.cy(t) - u.y, this.cx(t) - u.x);
        if (u.cd <= 0) this.fire(u, t);
        u.stuck = 0;
        return;
      }
      if (o.t === 'hold') { u.tgt = 0; return; }
      const goal = t.k === 'b'
        ? { x0: t.tx, y0: t.ty, x1: t.tx + t.w, y1: t.ty + t.h, r: reach + d.r * 0.5 + 0.3, key: 'e' + t.id, x: this.cx(t), y: this.cy(t) }
        : { x: t.x, y: t.y, r: reach + 0.3, key: 'e' + t.id, moving: true };
      this.go(u, goal, dt, true);
      return;
    }
    if (o.t === 'move' || o.t === 'amove') {
      if (this.go(u, { x: o.x, y: o.y, r: 0.35, key: o.x.toFixed(2) + ',' + o.y.toFixed(2) }, dt, o.t === 'amove')) {
        u.order = { t: 'idle' }; u.home = { x: u.x, y: u.y }; u.path = null;
      }
    }
    if (o.t === 'explore' || o.t === 'wander') this.roam(u, o, dt);
    if (o.t === 'clear') this.clearTree(u, o, dt);
  }

  /* Explore: head for the nearest ground you haven't seen (each owl a different patch),
     and on to the next once it's in sight; idle when there's none left. Wander: drift
     from one random spot to the next around where it was sent, fighting what it meets. */
  roam(u, o, dt) {
    const N = this.N, exp = this.explored, mine = u.owner === 0;
    const seen = (x, y) => !mine || exp[Math.floor(y) * N + Math.floor(x)];
    if (o.x != null && o.t === 'explore' && seen(o.x, o.y)) o.x = null; // in sight now: on to the next
    if (o.x == null) {
      const s = o.t === 'explore' ? this.exploreSpot(u, o) : this.wanderSpot(u, o);
      if (!s) {
        u.order = { t: 'idle' }; u.home = { x: u.x, y: u.y }; u.path = null;
        if (mine && o.t === 'explore') this.events.push({ t: 'explored' });
        return;
      }
      o.x = s.x; o.y = s.y; u.path = null;
    }
    if (this.go(u, { x: o.x, y: o.y, r: 0.6, key: 'r' + o.x.toFixed(2) + ',' + o.y.toFixed(2) }, dt, false)) {
      // there, or it can't get there: don't pick that spot again
      if (Math.hypot(u.x - o.x, u.y - o.y) > 2) { o.skip.push({ x: o.x, y: o.y }); if (o.skip.length > 30) o.skip.shift(); }
      o.x = null;
    }
  }
  openFor(u, x, y) {
    const i = y * this.N + x;
    return u.air || this.walk(i);
  }
  exploreSpot(u, o) {
    const N = this.N, exp = this.explored;
    if (u.owner !== 0) return null;
    // other explorers' spots and ones this owl couldn't reach count against a spot
    const taken = this.ents.filter(e => e !== u && e.k === 'u' && !e.dead && e.owner === u.owner && e.order.t === 'explore' && e.order.x != null).map(e => e.order);
    // and keep out of reach of the towers and barns you've seen
    const guns = this.ents.filter(e => e.k === 'b' && !e.dead && e.owner !== u.owner && (e.seen || this.fogOff) && BUILDS[e.type].attack);
    const score = (x, y) => {
      for (const b of guns) if (this.gapB(b, x + 0.5, y + 0.5) < BUILDS[b.type].attack.range + 4) return 1e9;
      let s = Math.hypot(x + 0.5 - u.x, y + 0.5 - u.y);
      for (const t of taken) if (Math.hypot(t.x - x, t.y - y) < 10) s += 25;
      for (const k of o.skip) if (Math.hypot(k.x - x - 0.5, k.y - y - 0.5) < 3) return 1e9;
      return s;
    };
    let best = null, bs = 1e9;
    const look = (x, y) => {
      if (exp[y * N + x] || !this.openFor(u, x, y)) return;
      const s = score(x, y);
      if (s < bs) { bs = s; best = { x: x + 0.5, y: y + 0.5 }; }
    };
    for (let k = 0; k < 500; k++) look(1 + Math.floor(Math.random() * (N - 2)), 1 + Math.floor(Math.random() * (N - 2)));
    if (!best) for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) look(x, y); // only a little left
    return bs < 1e9 ? best : null;
  }
  wanderSpot(u, o) {
    for (let k = 0; k < 40; k++) {
      const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 7;
      const x = Math.floor(o.cx + Math.cos(a) * r), y = Math.floor(o.cy + Math.sin(a) * r);
      if (x < 1 || y < 1 || x >= this.N - 1 || y >= this.N - 1 || !this.openFor(u, x, y)) continue;
      if (o.skip.some(k => Math.hypot(k.x - x - 0.5, k.y - y - 0.5) < 1.5)) continue;
      return { x: x + 0.5, y: y + 0.5 };
    }
    return { x: o.cx, y: o.cy };
  }

  // Move a unit toward a goal. True once it's there (or as close as it'll get).
  go(u, goal, dt, fighting) {
    const p = this.players[u.owner], sp = uSpeed(u.type, p) * dt;
    const gx = goal.x0 !== undefined ? Math.max(goal.x0, Math.min(goal.x1, u.x)) : goal.x;
    const gy = goal.y0 !== undefined ? Math.max(goal.y0, Math.min(goal.y1, u.y)) : goal.y;
    const dist = Math.hypot(gx - u.x, gy - u.y);
    if (dist <= goal.r) return true;
    if (u.air) { this.step(u, gx, gy, Math.min(sp, dist - goal.r * 0.5)); return false; }
    // land units: follow a path (found again when the goal changes, a chased unit has
    // moved off, or it's stuck)
    const N = this.N;
    let repath = !u.path || u.pathKey !== goal.key || u.stuck > 1;
    if (!repath && goal.moving && u.pathTo && Math.hypot(u.pathTo.x - gx, u.pathTo.y - gy) > 2) repath = true;
    if (repath && this.pathBudget > 0) {
      this.pathBudget--;
      u.stuck = 0;
      let res = this.pather.find(this.walk, u.x, u.y, goal);
      u.breach = false;
      // walled off: find a way through enemy hay bales and knock them down on the way
      if (!res.reached && fighting) {
        const walls = i => this.tiles[i] <= T_DIRT && (this.occ[i] === 0 || (() => {
          const b = this.byId.get(this.occ[i]); return b && b.type === 'wall' && b.owner !== u.owner;
        })());
        const r2 = this.pather.find(walls, u.x, u.y, goal);
        if (r2.reached) { res = r2; u.breach = true; }
      }
      u.path = this.smooth(u, res.path);
      u.pi = 0; u.pathKey = goal.key; u.pathTo = { x: gx, y: gy };
      if (!res.reached && !res.path.length) { u.gaveUp = (u.gaveUp || 0) + 1; if (!fighting && u.gaveUp > 2) { u.gaveUp = 0; return true; } }
      else u.gaveUp = 0;
    }
    if (!u.path) return false;
    let wp = u.path[u.pi];
    while (wp && Math.hypot(wp.x - u.x, wp.y - u.y) < 0.15) wp = u.path[++u.pi];
    const tx = wp ? wp.x : gx, ty = wp ? wp.y : gy;
    if (u.breach && wp) { // a hay bale in the way: knock it down
      const occ = this.occ[Math.floor(wp.y) * N + Math.floor(wp.x)];
      const wall = occ && this.get(occ);
      if (wall && wall.owner !== u.owner && this.canHit(UNITS[u.type].hits, wall)) {
        if (this.gap(u, wall) <= Math.max(0.6, uRange(u.type, p))) {
          u.face = Math.atan2(wall.ty + 0.5 - u.y, wall.tx + 0.5 - u.x);
          if (u.cd <= 0) this.fire(u, wall);
          return false;
        }
      } else if (!wall && occ === 0) { /* cleared */ }
    }
    const before = { x: u.x, y: u.y };
    this.step(u, tx, ty, Math.min(sp, Math.hypot(tx - u.x, ty - u.y) + 0.001));
    if (!wp && u.path.length && Math.hypot(gx - u.x, gy - u.y) > goal.r + 0.5 && Math.hypot(u.x - before.x, u.y - before.y) < sp * 0.2) {
      // came to the end of a path that didn't get there
      u.stuckT = (u.stuckT || 0) + dt;
      if (u.stuckT > 1.5) { u.stuckT = 0; if (!fighting) return true; u.stuck = 2; }
    }
    // stuck behind something: try again
    const moved = Math.hypot(u.x - before.x, u.y - before.y);
    if (moved < sp * 0.25) { u.slow = (u.slow || 0) + dt; if (u.slow > 0.8) { u.slow = 0; u.stuck = 2; } }
    else u.slow = 0;
    return false;
  }
  step(u, tx, ty, len) {
    if (len <= 0) return;
    const dx = tx - u.x, dy = ty - u.y, l = Math.hypot(dx, dy) || 1;
    const nx = u.x + dx / l * len, ny = u.y + dy / l * len;
    u.face = Math.atan2(dy, dx); u.moving = true;
    if (u.air) { u.x = Math.max(0.5, Math.min(this.N - 0.5, nx)); u.y = Math.max(0.5, Math.min(this.N - 0.5, ny)); return; }
    if (this.free(nx, ny, UNITS[u.type].r)) { u.x = nx; u.y = ny; }
    else if (this.free(nx, u.y, UNITS[u.type].r)) u.x = nx;
    else if (this.free(u.x, ny, UNITS[u.type].r)) u.y = ny;
  }
  free(x, y, r) {
    const N = this.N, k = Math.min(r, 0.45) * 0.85;
    for (const [ox, oy] of [[0, 0], [-k, -k], [k, -k], [-k, k], [k, k]]) {
      const tx = Math.floor(x + ox), ty = Math.floor(y + oy);
      if (tx < 0 || ty < 0 || tx >= N || ty >= N || !this.walk(ty * N + tx)) return false;
    }
    return true;
  }
  // cut corners off a tile path wherever the way is clear
  smooth(u, path) {
    if (path.length < 3) return path;
    const out = [];
    let cx = u.x, cy = u.y, i = 0;
    while (i < path.length) {
      let j = i;
      while (j + 1 < path.length && j - i < 24 && this.clear(cx, cy, path[j + 1].x, path[j + 1].y, UNITS[u.type].r)) j++;
      out.push(path[j]);
      cx = path[j].x; cy = path[j].y; i = j + 1;
    }
    return out;
  }
  clear(x0, y0, x1, y1, r) {
    const l = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(l / 0.3);
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      if (!this.free(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r + 0.1)) return false;
    }
    return true;
  }

  // units don't stack: push apart anything overlapping on the same level (ground or air)
  separate(dt) {
    for (const c of this.cells) {
      for (let a = 0; a < c.length; a++) {
        const u = c[a];
        if (u.k !== 'u' || u.dead) continue;
        const ru = UNITS[u.type].r;
        this.near(u.x, u.y, 1.2, v => {
          if (v === u || v.k !== 'u' || v.dead || v.air !== u.air || v.id < u.id) return;
          const dx = v.x - u.x, dy = v.y - u.y, want = (ru + UNITS[v.type].r) * (u.air ? 1.1 : 0.95);
          const d2 = dx * dx + dy * dy;
          if (d2 >= want * want) return;
          const d = Math.sqrt(d2) || 0.01, push = Math.min(0.5, (want - d)) * 0.5 * Math.min(1, dt * 10);
          const ux = d2 ? dx / d : Math.cos(u.id), uy = d2 ? dy / d : Math.sin(u.id);
          // the one that's moving pushes through; standing ones make room
          const wu = u.moving && !v.moving ? 0.25 : !u.moving && v.moving ? 0.75 : 0.5;
          this.nudge(u, -ux * push * wu * 2, -uy * push * wu * 2);
          this.nudge(v, ux * push * (1 - wu) * 2, uy * push * (1 - wu) * 2);
        });
      }
    }
  }
  nudge(u, dx, dy) {
    if (u.air) { u.x += dx; u.y += dy; return; }
    const r = UNITS[u.type].r;
    if (this.free(u.x + dx, u.y + dy, r)) { u.x += dx; u.y += dy; }
  }

  fire(u, t) {
    const d = UNITS[u.type], p = this.players[u.owner];
    u.cd = d.cd;
    let dmg = uDmg(u.type, p);
    if (t.air && d.airX) dmg *= d.airX;
    if (t.k === 'b' && d.bldX && !d.splash) dmg *= d.bldX; // splash adds its own, per thing hit
    if (!d.shot) {
      this.damage(t, dmg, u);
      this.fx.push({ k: u.type === 'tractor' ? 'bump' : 'peck', x: (u.x + this.cx(t)) / 2, y: (u.y + this.cy(t)) / 2, t: 0, life: 0.25 });
      return;
    }
    this.shots.push({ k: d.shot, x: u.x, y: u.y, z: u.air ? 1 : 0, tid: t.id, tx: this.cx(t), ty: this.cy(t), dmg, owner: u.owner,
      splash: uSplash(u.type, p), speed: d.shot === 'pinecone' ? 5 : 11, from: u.id });
  }
  updShots(dt) {
    for (const s of this.shots) {
      const t = this.get(s.tid);
      if (t) { s.tx = this.cx(t); s.ty = this.cy(t); }
      const dx = s.tx - s.x, dy = s.ty - s.y, l = Math.hypot(dx, dy), mv = s.speed * dt;
      if (l <= mv) {
        s.done = true;
        if (s.splash) {
          this.fx.push({ k: 'boom', x: s.tx, y: s.ty, r: s.splash, t: 0, life: 0.45 });
          const hit = new Set();
          this.near(s.tx, s.ty, s.splash + 2, e => {
            if (hit.has(e) || e.dead || e.air || e.owner === s.owner) return;
            hit.add(e);
            const g = e.k === 'u' ? Math.hypot(e.x - s.tx, e.y - s.ty) - UNITS[e.type].r : this.gapB(e, s.tx, s.ty);
            if (g <= s.splash) this.damage(e, s.dmg * (e.k === 'b' ? UNITS.horned.bldX : 1) * (e === t || !t ? 1 : 0.6), this.get(s.from), s.owner);
          });
        } else if (t) {
          this.damage(t, s.dmg, this.get(s.from), s.owner);
          this.fx.push({ k: 'hit', x: s.tx, y: s.ty, t: 0, life: 0.2 });
        }
      } else { s.x += dx / l * mv; s.y += dy / l * mv; }
    }
    this.shots = this.shots.filter(s => !s.done);
  }

  damage(t, amt, src, owner = src ? src.owner : -1) {
    if (!t || t.dead) return;
    t.hp -= amt; t.hit = 0.12; t.hitAt = this.time;
    if (t.owner === 0 && owner !== 0) this.events.push({ t: 'hit', x: this.cx(t), y: this.cy(t), id: t.id });
    // an idle unit fights back, and idle units close by come to help (at most once a second)
    if (src && t.k === 'u' && !src.dead && t.order.t === 'idle' && !t.tgt && this.canHit(UNITS[t.type].hits, src)) t.tgt = src.id;
    if (src && !src.dead && !(t.helpAt > this.time)) {
      t.helpAt = this.time + 1;
      this.near(this.cx(t), this.cy(t), 8, f => {
        if (f.k !== 'u' || f.dead || f.owner !== t.owner || f.tgt || f.order.t !== 'idle') return;
        if (Math.hypot(f.x - this.cx(t), f.y - this.cy(t)) < 8 && this.canHit(UNITS[f.type].hits, src)) f.tgt = src.id;
      });
    }
    if (t.k === 'u' && this.players[t.owner].ai && src) aiHurt(this, this.players[t.owner], t, src);
    if (t.hp <= 0) this.kill(t, owner);
  }
  kill(e, by) {
    if (e.dead) return;
    e.dead = true;
    const p = this.players[e.owner];
    if (e.k === 'b') {
      this.stamp(e, 0);
      this.fx.push({ k: 'dust', x: this.cx(e), y: this.cy(e), r: Math.max(e.w, e.h) / 2, t: 0, life: 1.1 });
      if (by >= 0) {
        const c = BUILDS[e.type].cost, k = this.players[by];
        k.wisdom += ((c.grain || 0) + (c.coins || 0)) / 60 + (e.type === 'barn' ? 10 : 0);
        k.stats.razed++;
      }
      if (e.type === 'barn') this.barnDown(e.owner, by);
    } else {
      p.stats.lost++;
      this.fx.push({ k: 'puff', x: e.x, y: e.y, air: e.air, t: 0, life: 0.8, seed: e.id });
      if (by >= 0) {
        const c = UNITS[e.type].cost, k = this.players[by];
        k.wisdom += ((c.grain || 0) + (c.coins || 0)) / 120;
        k.stats.kills++;
      }
    }
  }
  // a barn fell: its farm has a little while to start a new one
  barnDown(owner, by) {
    const p = this.players[owner];
    if (!p.alive) return;
    p.barn = 0;
    p.homeless = { until: this.time + BUILDS.barn.rebuild.wait, by };
    this.events.push({ t: 'barnDown', owner, by });
  }
  // no new barn in time: that farm is out, and everything it has scatters over the next few seconds
  fall(owner, by) {
    const p = this.players[owner];
    if (!p.alive) return;
    p.alive = false; p.homeless = null;
    for (const e of this.ents) if (e.owner === owner && !e.dead) e.doom = this.time + 0.5 + Math.random() * 2.5;
    this.events.push({ t: 'fell', owner, by });
    const alive = this.players.filter(q => q.alive);
    if (owner === 0) this.result = { win: false, time: this.time };
    else if (alive.length === 1 && alive[0].id === 0) this.result = { win: true, time: this.time };
  }

  updBuilding(b, dt) {
    const d = BUILDS[b.type], p = this.players[b.owner];
    if (!b.done) {
      const before = b.prog;
      b.prog = Math.min(1, b.prog + dt / (b.type === 'barn' ? d.rebuild.time : d.time));
      b.hp += bMaxHp(b.type, 1, p) * 0.9 * (b.prog - before);
      if (b.prog >= 1) {
        b.done = true; p.stats.built++;
        if (b.owner === 0) this.events.push({ t: 'built', id: b.id });
      }
      return;
    }
    if (b.up) {
      b.up.t += dt;
      if (b.up.t >= b.up.total) {
        const m0 = this.maxHp(b);
        b.level++; b.up = null;
        b.hp += this.maxHp(b) - m0;
        if (b.owner === 0) this.events.push({ t: 'upgraded', id: b.id });
      }
    }
    // mends itself slowly once nothing has hit it for a while (1% of its health a second)
    if (this.time - (b.hitAt ?? -1e9) > REPAIR_WAIT) { const max = this.maxHp(b); if (b.hp < max) b.hp = Math.min(max, b.hp + max * 0.01 * dt); }
    if (d.make && !this.pested(b)) { // a mouse in the corn or a cat on the stand: nothing
      const lv = LEVEL.make[b.level - 1] * (p.ai ? DIFF[this.diff].income : 1) * (p.techs.harvest ? 1.25 : 1);
      for (const r in d.make) {
        let m = d.make[r] * lv;
        if (b.type === 'field' && p.techs.seeds) m *= 1.3;
        if (b.type === 'stand' && p.techs.haggle) m *= 1.3;
        p[r] += m * dt;
      }
    }
    if (b.queue.length) {
      const q = b.queue[0], ud = UNITS[q.type];
      if (q.unpaid && this.popOf(b.owner) <= UNIT_CAP && this.cost(ud.cost, p)) { this.pay(ud.cost, p); delete q.unpaid; }
      if (!q.unpaid && q.t < ud.time) q.t += dt * LEVEL.train[b.level - 1];
      if (!q.unpaid && q.t >= ud.time && this.ents.filter(e => e.k === 'u' && e.owner === b.owner && !e.dead).length < UNIT_CAP) {
        b.queue.shift();
        this.spawn(b, q.type);
        if (b.again) b.queue.push({ type: q.type, t: 0, unpaid: true });
      }
    }
    if (d.attack) {
      b.cd -= dt; b.scan -= dt;
      let t = this.get(b.tgt);
      const reach = bRange(b.type, b.level, p);
      const cx = b.tx + b.w / 2, cy = b.ty + b.h / 2;
      if (t && this.gapB(b, t.k === 'u' ? t.x : this.cx(t), t.k === 'u' ? t.y : this.cy(t)) > reach + 0.5) t = null;
      if (!t && b.scan <= 0) {
        b.scan = 0.4;
        t = this.acquire(cx, cy, b.owner, d.attack.hits, reach + Math.max(b.w, b.h) / 2);
        if (t && t.k === 'b' && this.gapB(b, this.cx(t), this.cy(t)) > reach) t = null;
      }
      b.tgt = t ? t.id : 0;
      if (t && b.cd <= 0) {
        b.cd = d.attack.cd;
        const dmg = d.attack.dmg * LEVEL.dmg[b.level - 1];
        this.shots.push({ k: 'bolt', x: cx, y: b.ty + 0.3, z: 1, tid: t.id, tx: this.cx(t), ty: this.cy(t), dmg, owner: b.owner, speed: 13, from: 0 });
      }
    }
  }
  spawn(b, type) {
    const p = this.players[b.owner], d = UNITS[type];
    let x = b.tx + b.w / 2, y = b.ty + b.h + 0.5;
    if (!d.air) {
      // the open tile next to it closest to the rally point (or the middle of the map)
      const to = b.rally || { x: this.N / 2, y: this.N / 2 };
      let best = null, bd = 1e9;
      for (let ty = b.ty - 1; ty <= b.ty + b.h; ty++) for (let tx = b.tx - 1; tx <= b.tx + b.w; tx++) {
        if (tx >= b.tx && tx < b.tx + b.w && ty >= b.ty && ty < b.ty + b.h) continue;
        if (tx < 0 || ty < 0 || tx >= this.N || ty >= this.N || !this.walk(ty * this.N + tx)) continue;
        const dd = Math.hypot(tx + 0.5 - to.x, ty + 0.5 - to.y);
        if (dd < bd) { bd = dd; best = { x: tx + 0.5, y: ty + 0.5 }; }
      }
      if (!best) best = this.nearestOpen(x, y);
      if (!best) return;
      x = best.x; y = best.y;
    } else { y = b.ty + b.h / 2; }
    const u = this.addUnit(type, b.owner, x, y);
    p.stats.made++;
    if (b.rally) this.command([u], b.rallyAttack ? 'amove' : 'move', b.rally.x + (Math.random() - 0.5), b.rally.y + (Math.random() - 0.5));
    else if (!d.air) this.command([u], 'move', x + (x - b.tx - b.w / 2) * 0.3, y + (y - b.ty - b.h / 2) * 0.3);
    if (p.ai) aiSpawned(this, p, u);
    if (b.owner === 0) this.events.push({ t: 'trained', id: u.id });
  }

  // ---- fog of war (yours only: the rival farms see everything) -------------------------
  circle(r) {
    r = Math.round(r * 2) / 2;
    if (!this.circles.has(r)) {
      const out = [], R = Math.ceil(r);
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= r * r + 0.5) out.push([dx, dy]);
      this.circles.set(r, out);
    }
    return this.circles.get(r);
  }
  updFog() {
    const N = this.N, vis = this.vis, exp = this.explored, p = this.players[0];
    this.fogVer = (this.fogVer || 0) + 1;
    vis.fill(0);
    for (const e of this.ents) {
      if (e.owner !== 0 || e.dead) continue;
      const sight = e.k === 'u' ? uSight(e.type, p) : (e.done ? bSight(e.type, p) : 3) + Math.max(e.w, e.h) / 2;
      const cx = Math.floor(this.cx(e)), cy = Math.floor(this.cy(e));
      for (const [dx, dy] of this.circle(sight)) {
        const x = cx + dx, y = cy + dy;
        if (x >= 0 && y >= 0 && x < N && y < N) vis[y * N + x] = 1;
      }
    }
    for (let i = 0; i < N * N; i++) if (vis[i]) exp[i] = 1;
    for (const e of this.ents) {
      if (e.k !== 'b' || e.owner === 0 || e.dead) continue;
      if (this.fogOff || this.seesRect(e)) { e.seen = true; e.seenLevel = e.level; e.seenDone = e.done; }
    }
  }
  seesRect(b) {
    const N = this.N;
    for (let y = b.ty; y < b.ty + b.h; y++) for (let x = b.tx; x < b.tx + b.w; x++) if (this.vis[y * N + x]) return true;
    return false;
  }
  // can you see it right now?
  shows(e) {
    if (this.fogOff || e.owner === 0) return true;
    if (e.k === 'b') return this.seesRect(e);
    const x = Math.floor(e.x), y = Math.floor(e.y);
    return x >= 0 && y >= 0 && x < this.N && y < this.N && !!this.vis[y * this.N + x];
  }

  // ---- save and load -----------------------------------------------------------------
  save() {
    const keep = e => {
      const o = { ...e };
      delete o.path; delete o.pi; delete o.pathKey; delete o.pathTo; delete o.breach; delete o.moving; delete o.hit;
      return o;
    };
    return {
      v: 1, N: this.N, size: this.size, diff: this.diff, seed: this.seed, time: this.time, nextId: this.nextId, coach: this.coach,
      tiles: Array.from(this.tiles).join(''), explored: pack(this.explored),
      players: this.players.map(p => ({ ...p, brain: p.brain ? { ...p.brain } : null })),
      ents: this.ents.filter(e => !e.dead).map(keep), result: this.result,
      critters: (this.critters || []).map(c => { const o = { ...c }; delete o.path; delete o.pi; delete o.moving; return o; }),
      sacks: this.sacks || [],
    };
  }
  loadFrom(s) {
    Object.assign(this, { N: s.N, size: s.size, diff: s.diff, seed: s.seed, time: s.time, nextId: s.nextId, result: s.result, coach: s.coach ?? null });
    this.tiles = Uint8Array.from(s.tiles, c => +c);
    this.explored = unpack(s.explored, s.N * s.N);
    this.players = s.players;
    this.ents = s.ents;
    this.setup();
    if (s.critters) { this.critters = s.critters; this.sacks = s.sacks || []; }
    else this.spawnCritters(); // a game saved before there were any
  }
}
// 0/1 arrays as a short string: runs of the same value
function pack(a) {
  let out = [], v = 0, n = 0;
  for (let i = 0; i < a.length; i++) { if (a[i] === v) n++; else { out.push(n); v = a[i]; n = 1; } }
  out.push(n);
  return out.join(',');
}
function unpack(s, len) {
  const a = new Uint8Array(len);
  let i = 0, v = 0;
  for (const n of s.split(',').map(Number)) { if (v) a.fill(1, i, i + n); i += n; v ^= 1; }
  return a;
}
