'use strict';
// Barnstorm: the mice and the cats. They belong to no farm and roam the whole map.
// A mouse sniffs out a cornfield and sits in it: the field grows nothing and the mouse
// eats that farm's grain. A cat naps on a farm stand: it sells nothing and the cat keeps
// that farm's coins. Any unit that comes close shoos them off, and they drop what they
// took (and a bit more) in a sack; the first unit to get to it picks it up. They keep
// away from fields and stands with units close by. Cats chase mice too.

const CRITTERS = {
  mouse: { speed: 1.7, run: 3.4, res: 'grain', on: 'field', take: 1.1, most: 50, sniff: 16 },
  cat:   { speed: 1.4, run: 4.2, res: 'coins', on: 'stand', take: 1.1, most: 50, sniff: 18 },
};
const SHOO = 1.8;        // how close a unit has to come to shoo one off
const SACK_LIFE = 40;    // seconds a dropped sack stays
const CRITTER_REST = 45; // seconds after being shooed before it goes looking again (less on harder levels)

Object.assign(World.prototype, {
  spawnCritters() {
    const D = DIFF[this.diff], k = this.N / 96;
    this.critters = []; this.sacks = [];
    const n = { mouse: Math.max(1, Math.round((D.mice || 1) * k)), cat: Math.max(1, Math.round((D.cats || 1) * k)) };
    for (const kind in n) for (let i = 0; i < n[kind]; i++) this.addCritter(kind);
  },
  addCritter(kind) {
    const s = this.critterSpot();
    if (!s) return;
    // the first raid is a minute or two in
    this.critters.push({ id: this.nextId++, kind, x: s.x, y: s.y, face: Math.random() * 7, mode: 'roam', gx: null, gy: null,
      to: 0, on: 0, carry: 0, wait: 60 + Math.random() * 60, bob: Math.random() * 6 });
  },
  // somewhere open, away from every farm's barn and from units
  critterSpot() {
    const N = this.N;
    for (let k = 0; k < 300; k++) {
      const x = 1 + Math.floor(Math.random() * (N - 2)), y = 1 + Math.floor(Math.random() * (N - 2)), i = y * N + x;
      if (this.tiles[i] > T_DIRT || this.occ[i]) continue;
      if (this.players.some(p => Math.hypot(p.start.x - x, p.start.y - y) < 14)) continue;
      if (k < 200 && this.ents.some(e => e.k === 'u' && !e.dead && Math.hypot(e.x - x, e.y - y) < 10)) continue;
      return { x: x + 0.5, y: y + 0.5 };
    }
    return null;
  },
  critterPace() { return DIFF[this.diff].pace || 1; },
  // is a mouse or cat sitting in this building?
  pested(b) { return !!this.critters && this.critters.some(c => c.on === b.id); },
  unitNear(x, y, r) {
    let best = null, bd = 1e9;
    this.near(x, y, r + 1, e => {
      if (e.k !== 'u' || e.dead) return;
      const d = Math.hypot(e.x - x, e.y - y) - UNITS[e.type].r;
      if (d <= r && d < bd) { bd = d; best = e; }
    });
    return best;
  },

  updCritters(dt) {
    if (!this.critters) return;
    const pace = this.critterPace();
    for (const c of this.critters) {
      if (c.gone > 0) { // caught by a cat: back somewhere else in a while
        c.gone -= dt;
        if (c.gone <= 0) {
          const s = this.critterSpot();
          if (s) Object.assign(c, { x: s.x, y: s.y, mode: 'roam', gx: null, path: null, to: 0, on: 0, carry: 0, wait: 30 });
          else c.gone = 5;
        }
        continue;
      }
      const d = CRITTERS[c.kind];
      c.moving = false;
      if (c.wait > 0) c.wait -= dt;
      // a unit close by while it's in a building, or carrying what it took: off it runs
      if (c.on || c.carry >= 1) {
        const u = this.unitNear(c.x, c.y, SHOO);
        if (u) { this.shoo(c, u.x, u.y); continue; }
      }
      if (c.mode === 'raid') { this.raid(c, d, dt); continue; }
      if (c.mode === 'chase') { this.chase(c, d, dt); continue; }
      if (c.mode === 'off') { // full: going off to eat it
        c.eat -= dt;
        if (c.eat <= 0) { c.carry = 0; c.mode = 'roam'; c.wait = CRITTER_REST / pace; }
      }
      // a cat that sees a mouse goes for it, now and then
      if (c.kind === 'cat' && c.mode === 'roam' && !(c.chaseWait > 0)) {
        const m = this.critters.find(o => o.kind === 'mouse' && !(o.gone > 0) && Math.hypot(o.x - c.x, o.y - c.y) < 6);
        if (m) {
          c.mode = 'chase'; c.prey = m.id; c.chaseT = 7; c.path = null;
          this.shoo(m, c.x, c.y);
          continue;
        }
      }
      if (c.chaseWait > 0) c.chaseWait -= dt;
      // sniff out a field or stand with nobody guarding it
      if (c.mode === 'roam' && c.wait <= 0 && !c.carry) {
        c.sniffT = (c.sniffT || 0) - dt;
        if (c.sniffT <= 0) {
          c.sniffT = 1;
          const b = this.lair(c, d);
          if (b) {
            c.mode = 'go'; c.to = b.id; c.path = null;
            c.gx = Math.max(b.tx + 0.45, Math.min(b.tx + b.w - 0.45, c.x));
            c.gy = Math.max(b.ty + 0.45, Math.min(b.ty + b.h - 0.45, c.y));
          }
        }
      }
      if (c.mode === 'go') {
        const b = this.get(c.to);
        if (!b || this.critters.some(o => o !== c && o.on === b.id) || this.guarded(b)) { c.mode = 'roam'; c.to = 0; c.gx = null; c.path = null; c.wait = 10; continue; }
        if (this.cgo(c, d.speed * pace, dt)) {
          if (Math.hypot(c.gx - c.x, c.gy - c.y) > 1) { c.mode = 'roam'; c.to = 0; c.gx = null; c.wait = 10; continue; } // couldn't get in
          c.mode = 'raid'; c.on = b.id; c.to = 0; c.raidT = 0; c.notice = 8 + Math.random() * 12;
          if (b.owner === 0) this.events.push({ t: 'pest', kind: c.kind, x: c.x, y: c.y });
        }
        continue;
      }
      const sp = (c.mode === 'flee' ? d.run : d.speed) * pace;
      if (c.gx == null) this.roamSpot(c);
      if (this.cgo(c, sp, dt)) {
        if (c.mode === 'flee') c.mode = 'roam';
        c.gx = null; c.path = null;
      }
    }
  },
  // the nearest field (mouse) or stand (cat) it can smell that's free and has no units by it
  lair(c, d) {
    let best = null, bd = d.sniff;
    for (const b of this.ents) {
      if (b.k !== 'b' || b.dead || !b.done || b.type !== d.on || b.doom) continue;
      const dist = Math.hypot(b.tx + b.w / 2 - c.x, b.ty + b.h / 2 - c.y);
      if (dist >= bd) continue;
      if (this.critters.some(o => o !== c && (o.on === b.id || o.to === b.id)) || this.guarded(b)) continue;
      bd = dist; best = b;
    }
    return best;
  },
  guarded(b) { return !!this.unitNear(b.tx + b.w / 2, b.ty + b.h / 2, Math.max(b.w, b.h) / 2 + 3); },
  raid(c, d, dt) {
    const b = this.get(c.on);
    if (!b) { c.on = 0; return this.leave(c, c.x, c.y); }
    const p = this.players[b.owner];
    const got = Math.max(0, Math.min(d.take * this.critterPace() * dt, d.most - c.carry, p[d.res]));
    p[d.res] -= got; c.carry += got; c.raidT += dt;
    if (c.carry >= d.most - 1e-6 || c.raidT > 90) { c.on = 0; return this.leave(c, b.tx + b.w / 2, b.ty + b.h / 2); }
    // a rival farm notices after a bit and sends someone
    if (p.ai && p.alive) {
      c.notice -= dt;
      if (c.notice <= 0) { c.notice = 15; this.aiSend(p, c.x, c.y, 30); }
    }
  },
  // had its fill: off to eat it somewhere (shoo it on the way and it still drops it)
  leave(c, fx, fy) {
    c.mode = 'off'; c.eat = 25; c.path = null;
    this.awayFrom(c, fx, fy);
  },
  chase(c, d, dt) {
    const m = this.critters.find(o => o.id === c.prey && !(o.gone > 0));
    c.chaseT -= dt;
    if (!m || c.chaseT <= 0) { c.mode = 'roam'; c.prey = 0; c.gx = null; c.path = null; c.chaseWait = 20; return; }
    if (Math.hypot(m.x - c.x, m.y - c.y) < 0.5) { // got it
      if (m.carry >= 1) this.dropSack(m.x, m.y, 'grain', Math.round(m.carry));
      m.gone = 45; m.carry = 0; m.on = 0; m.to = 0; m.mode = 'roam';
      this.fx.push({ k: 'dust', x: m.x, y: m.y, r: 0.4, t: 0, life: 0.6 });
      c.mode = 'roam'; c.prey = 0; c.gx = null; c.path = null; c.chaseWait = 30; c.wait = Math.max(c.wait, 15);
      return;
    }
    // straight at it (cats go over and around anything)
    const dx = m.x - c.x, dy = m.y - c.y, l = Math.hypot(dx, dy), s = Math.min(l, d.run * this.critterPace() * dt);
    c.x += dx / l * s; c.y += dy / l * s; c.face = Math.atan2(dy, dx); c.moving = true;
  },
  // shooed: runs off the other way and drops what it took, and a bit more
  shoo(c, fx, fy) {
    const d = CRITTERS[c.kind];
    if (c.carry >= 1) this.dropSack(c.x, c.y, d.res, Math.round(c.carry * 1.5 + 10));
    c.carry = 0; c.on = 0; c.to = 0; c.mode = 'flee'; c.path = null;
    c.wait = CRITTER_REST / this.critterPace();
    this.awayFrom(c, fx, fy);
  },
  // a spot 10 to 14 tiles away from (fx, fy), on open ground
  awayFrom(c, fx, fy) {
    const N = this.N, a0 = Math.atan2(c.y - fy, c.x - fx) || Math.random() * 7;
    for (let k = 0; k < 24; k++) {
      const a = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.35, r = 10 + Math.random() * 4;
      const x = Math.floor(c.x + Math.cos(a) * r), y = Math.floor(c.y + Math.sin(a) * r);
      if (x < 1 || y < 1 || x >= N - 1 || y >= N - 1 || this.tiles[y * N + x] > T_DIRT) continue;
      c.gx = x + 0.5; c.gy = y + 0.5; return;
    }
    this.roamSpot(c);
  },
  // anywhere 6 to 24 tiles off, so over time they cover the whole map
  roamSpot(c) {
    const N = this.N;
    for (let k = 0; k < 30; k++) {
      const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 18;
      const x = Math.floor(c.x + Math.cos(a) * r), y = Math.floor(c.y + Math.sin(a) * r);
      if (x < 1 || y < 1 || x >= N - 1 || y >= N - 1 || this.tiles[y * N + x] > T_DIRT) continue;
      c.gx = x + 0.5; c.gy = y + 0.5; return;
    }
    c.gx = N / 2; c.gy = N / 2;
  },
  // walk toward (gx, gy) around trees, ponds and rocks (but under buildings). True once there,
  // or as close as it'll get.
  cgo(c, sp, dt) {
    if (c.gx == null) return true;
    if (Math.hypot(c.gx - c.x, c.gy - c.y) < 0.15) return true;
    this.cwalk = this.cwalk || (i => this.tiles[i] <= T_DIRT);
    if (!this.cwalk(Math.floor(c.y) * this.N + Math.floor(c.x))) { // in the trees (after a chase): straight out
      const dx = c.gx - c.x, dy = c.gy - c.y, l = Math.hypot(dx, dy), s = Math.min(l, sp * dt);
      c.x += dx / l * s; c.y += dy / l * s; c.face = Math.atan2(dy, dx); c.moving = true; c.path = null;
      return false;
    }
    if (!c.path) {
      const res = this.pather.find(this.cwalk, c.x, c.y, { x: c.gx, y: c.gy, r: 0.5 }, 5000);
      c.path = res.path; c.pi = 0;
      if (res.reached) c.path.push({ x: c.gx, y: c.gy });
      if (!c.path.length) { c.path = null; return true; }
    }
    let wp = c.path[c.pi];
    while (wp && Math.hypot(wp.x - c.x, wp.y - c.y) < 0.05) wp = c.path[++c.pi];
    if (!wp) { c.path = null; return true; }
    const dx = wp.x - c.x, dy = wp.y - c.y, l = Math.hypot(dx, dy), s = Math.min(l, sp * dt);
    c.x += dx / l * s; c.y += dy / l * s; c.face = Math.atan2(dy, dx); c.moving = true;
    return false;
  },
  // a rival farm sends its closest unit with nothing to do (and not in an attack wave)
  aiSend(p, x, y, reach) {
    const wave = new Set(p.brain ? p.brain.wave : []);
    let best = null, bd = reach;
    for (const u of this.ents) {
      if (u.k !== 'u' || u.dead || u.owner !== p.id || u.order.t !== 'idle' || u.tgt || wave.has(u.id)) continue;
      const dd = Math.hypot(u.x - x, u.y - y);
      if (dd < bd) { bd = dd; best = u; }
    }
    if (best) this.command([best], 'move', x, y);
  },

  // ---- sacks -----------------------------------------------------------------------------------
  dropSack(x, y, res, n) {
    const N = this.N, i = Math.floor(y) * N + Math.floor(x);
    if (!this.walk(i)) { const o = this.nearestOpen(x, y); if (o) { x = o.x; y = o.y; } }
    this.sacks.push({ id: this.nextId++, x, y, res, n, life: SACK_LIFE, look: 0 });
  },
  updSacks(dt) {
    if (!this.sacks || !this.sacks.length) return;
    for (const s of this.sacks) {
      s.life -= dt;
      const u = this.unitNear(s.x, s.y, 0.6);
      if (u) {
        this.players[u.owner][s.res] += s.n; s.life = 0;
        this.fx.push({ k: 'gain', x: s.x, y: s.y - 0.3, n: s.n, res: s.res, t: 0, life: 1.4 });
        continue;
      }
      // rival farms send someone for a sack close to them
      s.look -= dt;
      if (s.look <= 0) {
        s.look = 1;
        for (const p of this.players) if (p.ai && p.alive) this.aiSend(p, s.x, s.y, 10);
      }
    }
    this.sacks = this.sacks.filter(s => s.life > 0);
  },
});
