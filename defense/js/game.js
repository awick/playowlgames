'use strict';
// Core simulation: grid, towers, enemies, projectiles, waves. No drawing here.

const ROCKET_COLORS = ['#f472b6', '#67e8f9', '#facc15', '#fde68a'];

function canHit(towerDef, e) {
  if (towerDef.targets === 'both') return true;
  return towerDef.targets === 'air' ? e.flying : !e.flying;
}

// Waypoints a flyer follows from (sx, sy) to (ex, ey). Usually a straight
// line; when the gates share an edge, a straight line would run along (and
// mostly off) that edge, so arc out over the field instead.
function flightPath(sx, sy, ex, ey, sharedSide) {
  if (!sharedSide) return [[ex, ey]];
  const depth = Math.max(3 * CELL, Math.hypot(ex - sx, ey - sy) * 0.275);
  const cx = (sx + ex) / 2 - sharedSide.dx * depth;
  const cy = (sy + ey) / 2 - sharedSide.dy * depth;
  const pts = [], N = 16;
  for (let i = 1; i <= N; i++) {
    const t = i / N, u = 1 - t;
    pts.push([u * u * sx + 2 * u * t * cx + t * t * ex, u * u * sy + 2 * u * t * cy + t * t * ey]);
  }
  return pts;
}

const SELL_STACK = 1.05; // each sale after wave 1 makes later sales this much slower

class Game {
  constructor(mapId, diffId, restricted) {
    this.map = MAPS.find(m => m.id === mapId) || MAPS[0];
    this.diffId = DIFFICULTY[diffId] ? diffId : 'normal';
    this.diff = DIFFICULTY[this.diffId];
    this.restricted = !!restricted;
    this.scoreMul = this.diff.score * (this.restricted ? 1.5 : 1);

    this.lives = this.diff.lives;
    this.gold = this.diff.gold;
    this.score = 0;
    this.wave = 0;          // waves launched so far
    this.sales = 0;         // timed sales so far (each makes the next one slower)
    this.timer = null;      // seconds until the next automatic wave
    this.state = 'ready';   // ready | playing | won | lost
    this.time = 0;
    this.kills = 0;
    this.leaks = 0;
    this.nextId = 1;
    this.onEnd = null;

    this.blocked = new Uint8Array(NCELLS);
    this.noBuild = new Uint8Array(NCELLS);
    this.towerGrid = new Array(NCELLS).fill(null);
    this.towers = [];
    this.enemies = [];
    this.projectiles = [];
    this.effects = [];
    this.spawners = [];

    this.routes = this.map.routes.map(r => {
      const entry = segmentCells(r.entry), exit = segmentCells(r.exit);
      for (const [x, y] of entry.concat(exit)) this.noBuild[cellIdx(x, y)] = 1;
      return { entry, exit, inSide: SIDES[r.entry.side], outSide: SIDES[r.exit.side], field: null, path: [] };
    });

    // Farm obstacles: nobody walks on them and nothing can be built on them.
    this.obstacle = new Uint8Array(NCELLS);
    for (const o of this.map.obstacles || []) {
      for (let y = o.y; y < o.y + o.h; y++) {
        for (let x = o.x; x < o.x + o.w; x++) { this.obstacle[cellIdx(x, y)] = 1; this.blocked[cellIdx(x, y)] = 1; }
      }
    }

    // Path maps: only the path is walkable; towers go anywhere off it.
    this.tiles = this.map.tiles || null;
    if (this.tiles) {
      for (let i = 0; i < NCELLS; i++) if (this.tiles[i] !== TILE_PATH) this.blocked[i] = 1;
      for (const r of this.routes) r.line = this.map.line; // ground enemies walk this line
    }
    this.recompute();
  }

  // ---- grid / pathing -----------------------------------------------------
  recompute() {
    for (const r of this.routes) {
      r.field = computeField(this.blocked, r.exit);
      const mid = r.entry[(r.entry.length / 2) | 0];
      r.path = tracePath(r.field, this.blocked, mid[0], mid[1]);
    }
  }

  towerAllowed(type) { return !this.restricted || RESTRICTED_TOWERS.includes(type); }

  occupiedCells() {
    const occ = new Set();
    const add = (x, y) => { if (x >= 0 && y >= 0 && x < COLS && y < ROWS) occ.add(cellIdx(x, y)); };
    for (const e of this.enemies) {
      if (!e.alive || e.flying) continue;
      const cx = Math.floor(e.x / CELL), cy = Math.floor(e.y / CELL);
      add(cx, cy);
      add(e.nx, e.ny);
      if (cx !== e.nx && cy !== e.ny) { add(e.nx, cy); add(cx, e.ny); }
    }
    return occ;
  }

  checkPlacement(type, cx, cy) {
    if (!this.towerAllowed(type)) return { ok: false, reason: 'Not available with a restricted arsenal' };
    if (cx < 0 || cy < 0 || cx + 1 >= COLS || cy + 1 >= ROWS) return { ok: false, reason: 'Out of bounds' };
    if (this.tiles) { // path maps: anywhere off the path (and clear of its curves) and the obstacles
      for (const i of [cellIdx(cx, cy), cellIdx(cx + 1, cy), cellIdx(cx, cy + 1), cellIdx(cx + 1, cy + 1)]) {
        if (this.tiles[i] === TILE_PATH) return { ok: false, reason: "Can't build on the path" };
        if (this.obstacle[i]) return { ok: false, reason: "Can't build there" };
        if (this.towerGrid[i]) return { ok: false, reason: 'Something is already built there' };
      }
      if (rectDistToLine(this.map.line, cx * CELL + 3, cy * CELL + 3, (cx + 2) * CELL - 3, (cy + 2) * CELL - 3) < CELL + 1) {
        return { ok: false, reason: "Can't build on the path" };
      }
      const spotCost = TOWERS[type].levels[0].cost;
      if (this.gold < spotCost) return { ok: false, reason: `Not enough gold (${spotCost}g)`, gold: true };
      return { ok: true };
    }
    const cells = [cellIdx(cx, cy), cellIdx(cx + 1, cy), cellIdx(cx, cy + 1), cellIdx(cx + 1, cy + 1)];
    for (const i of cells) {
      if (this.obstacle[i]) return { ok: false, reason: "Can't build there" };
      if (this.blocked[i]) return { ok: false, reason: 'Something is already built there' };
      if (this.noBuild[i]) return { ok: false, reason: 'Keep the gates clear' };
    }
    const occ = this.occupiedCells();
    for (const i of cells) if (occ.has(i)) return { ok: false, reason: 'An enemy is in the way' };

    for (const i of cells) this.blocked[i] = 1;
    let ok = true;
    const fields = this.routes.map(r => computeField(this.blocked, r.exit));
    for (let k = 0; k < this.routes.length && ok; k++) {
      const [ex, ey] = this.routes[k].entry[0];
      if (!isFinite(fields[k][cellIdx(ex, ey)])) ok = false;
    }
    if (ok) {
      for (const e of this.enemies) {
        if (!e.alive || e.flying || e.leaving) continue;
        if (!isFinite(fields[e.route][cellIdx(e.nx, e.ny)])) { ok = false; break; }
      }
    }
    for (const i of cells) this.blocked[i] = 0;
    if (!ok) return { ok: false, reason: 'That would seal the path' };

    const cost = TOWERS[type].levels[0].cost;
    if (this.gold < cost) return { ok: false, reason: `Not enough gold (${cost}g)`, gold: true };
    return { ok: true };
  }

  // The page plays sounds for these (main.js sets onSound); the game itself is silent.
  sound(name, arg) { if (this.onSound) this.onSound(name, arg); }

  // ---- towers -------------------------------------------------------------
  place(type, cx, cy) {
    if (this.state === 'won' || this.state === 'lost') return { ok: false, reason: 'Game over' };
    const chk = this.checkPlacement(type, cx, cy);
    if (!chk.ok) return chk;
    const def = TOWERS[type];
    const cost = def.levels[0].cost;
    this.gold -= cost;
    const t = {
      id: this.nextId++, type, def, level: 0, cx, cy,
      x: (cx + 1) * CELL, y: (cy + 1) * CELL,
      cd: 0, angle: -Math.PI / 2, spent: cost, mode: def.mode, kills: 0, dmg: 0, flash: 0,
    };
    this.towers.push(t);
    for (const [x, y] of this.towerCells(t)) {
      this.blocked[cellIdx(x, y)] = 1;
      this.towerGrid[cellIdx(x, y)] = t;
    }
    this.recompute();
    this.sound('build', type);
    return { ok: true, tower: t };
  }

  // The 2x2 square a tower would use for a point on the board: the one centred nearest it.
  snapCell(px, py) {
    return { gx: Math.round(px / CELL) - 1, gy: Math.round(py / CELL) - 1 };
  }

  towerCells(t) { return [[t.cx, t.cy], [t.cx + 1, t.cy], [t.cx, t.cy + 1], [t.cx + 1, t.cy + 1]]; }
  towerAt(x, y) {
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null;
    return this.towerGrid[cellIdx(x, y)];
  }
  stats(t) { return t.def.levels[t.level]; }
  upgradeCost(t) { const n = t.def.levels[t.level + 1]; return n ? n.cost : null; }

  // Seconds to build up to a level (1 = second level) once waves are running;
  // before wave 1, upgrades are instant.
  upgradeTime(level) { return (1 + level) / 2; }

  upgrade(t) {
    const cost = this.upgradeCost(t);
    if (t.upg || t.selling || cost === null || this.gold < cost || this.state === 'won' || this.state === 'lost') return false;
    this.gold -= cost;
    t.spent += cost;
    this.sound('buy');
    if (this.wave === 0) { this.finishUpgrade(t); return true; }
    t.upg = { t: 0, dur: this.upgradeTime(t.level + 1), spark: 0 };
    this.ring(t.x, t.y, 22, 8, '#fde68a', 0.3);
    return true;
  }

  // The tower stays out of action while it is being upgraded.
  updateUpgrade(t, dt) {
    const u = t.upg;
    u.t += dt;
    if (u.t >= u.dur) { this.finishUpgrade(t); return; }
    u.spark -= dt;
    if (u.spark <= 0) { // gold flecks drifting up off the work
      u.spark = 0.12;
      const x = t.x + (Math.random() - 0.5) * CELL * 1.6, y = t.y + (Math.random() - 0.2) * CELL;
      this.particle(x, y, (Math.random() - 0.5) * 12, -30 - Math.random() * 25, 0.6 + Math.random() * 0.3,
        Math.random() < 0.5 ? '#fde68a' : '#facc15', 1.4);
    }
  }

  finishUpgrade(t) {
    t.upg = null;
    t.level++;
    t.cd = 0;
    this.sound('levelUp', t.level);
    this.ring(t.x, t.y, 10, 30, '#fde68a', 0.4);
    if (this.wave > 0) {
      this.sparkle(t.x, t.y);
      this.floatText(t.x, t.y - CELL - 4, `Level ${t.level + 1}`, '#fde68a', 1.1);
    }
  }

  sellValue(t) { return this.wave === 0 ? t.spent : Math.floor(t.spent * 0.75); }

  // Seconds to sell a tower once waves are running: half the upgrade time for
  // the level it is at, times SELL_STACK for every sale already made this
  // game, so constant rebuilding gets slower. Before wave 1, selling is instant.
  sellTime(t) { return this.upgradeTime(t.level) / 2 * Math.pow(SELL_STACK, this.sales); }

  sell(t) {
    if (!this.towers.includes(t) || t.selling || this.state === 'won' || this.state === 'lost') return false;
    const v = this.sellValue(t);
    if (this.wave === 0) { this.finishSell(t, v); return true; }
    t.upg = null; // selling mid-upgrade drops the upgrade (its cost is already in the refund)
    t.selling = { t: 0, dur: this.sellTime(t), value: v };
    this.sales++;
    return true;
  }

  // The tower keeps its square (and blocks the path) until the sale is done.
  updateSelling(t, dt) {
    t.selling.t += dt;
    if (t.selling.t >= t.selling.dur) this.finishSell(t, t.selling.value);
  }

  finishSell(t, v) {
    this.gold += v;
    this.sound('sell');
    this.towers.splice(this.towers.indexOf(t), 1);
    for (const [x, y] of this.towerCells(t)) {
      const i = cellIdx(x, y);
      this.blocked[i] = this.tiles && this.tiles[i] !== TILE_PATH ? 1 : 0;
      this.towerGrid[i] = null;
    }
    this.floatText(t.x, t.y - 6, `+${v}g`, '#fde047');
    if (this.wave > 0) this.ring(t.x, t.y, 8, 24, '#fde047', 0.35);
    this.recompute();
  }

  // ---- waves --------------------------------------------------------------
  earlyBonus() {
    if (this.timer === null || this.timer <= 0) return 0;
    return Math.floor(this.timer * (0.3 + this.wave * 0.02));
  }

  sendWave() {
    if (this.wave >= TOTAL_WAVES || this.state === 'won' || this.state === 'lost') return false;
    const bonus = this.earlyBonus();
    if (bonus > 0) {
      this.gold += bonus;
      this.score += Math.round(Math.floor(this.timer) * this.wave * 5 * this.scoreMul);
      this.floatText(W / 2, 30, `Early call +${bonus}g`, '#fde047', 1.6);
      this.sound('coins');
    }
    this.wave++;
    const type = WAVES[this.wave - 1];
    this.sound('wave', type);
    this.spawners.push({ type, wave: this.wave, left: waveCount(type, this.wave), gap: ENEMIES[type].gap, t: 0, n: 0 });
    this.timer = this.wave < TOTAL_WAVES ? WAVE_GAP : null;
    if (this.state === 'ready') this.state = 'playing';
    return true;
  }

  // ---- enemies ------------------------------------------------------------
  spawn(type, wave, routeIdx, from) {
    const def = ENEMIES[type];
    const r = this.routes[routeIdx];
    const hp = waveHp(wave) * def.hp * this.diff.hp * (type === 'boss' ? bossHpScale(this.map, wave) : 1);
    const e = {
      id: this.nextId++, type, def, wave, route: routeIdx, hp, maxHp: hp,
      alive: true, flying: !!def.flying, leaving: false,
      slowMul: 1, slowT: 0, angle: 0, hitT: 0, bob: Math.random() * 6.28,
      gold: waveGold(def, wave),
    };
    if (from) {
      e.x = from.x + (Math.random() - 0.5) * 6;
      e.y = from.y + (Math.random() - 0.5) * 6;
      e.nx = from.nx; e.ny = from.ny;
      e.leaving = from.leaving; e.lx = from.lx; e.ly = from.ly;
      e.angle = from.angle;
    } else {
      const [cx, cy] = r.entry[Math.floor(Math.random() * r.entry.length)];
      e.x = (cx + 0.5) * CELL + r.inSide.dx * CELL;
      e.y = (cy + 0.5) * CELL + r.inSide.dy * CELL;
      e.nx = cx; e.ny = cy;
      e.angle = Math.atan2(-r.inSide.dy, -r.inSide.dx);
      if (e.flying) {
        const [tx, ty] = r.exit[Math.floor(Math.random() * r.exit.length)];
        e.wps = flightPath(e.x, e.y,
          (tx + 0.5) * CELL + r.outSide.dx * CELL * 1.5,
          (ty + 0.5) * CELL + r.outSide.dy * CELL * 1.5,
          r.inSide === r.outSide ? r.inSide : null);
        e.wi = 0; e.tx = e.wps[0][0]; e.ty = e.wps[0][1];
      }
    }
    if (from && e.flying) { e.wps = from.wps; e.wi = from.wi; e.tx = from.tx; e.ty = from.ty; }
    if (!e.flying && r.line) { // path maps: start on (or next to the parent on) the centre line
      e.s = from ? Math.max(0, (from.s || 0) + (Math.random() - 0.5) * 8) : 0;
      const pt = linePoint(r.line, e.s);
      e.x = pt.x; e.y = pt.y; e.angle = pt.angle;
    }
    this.enemies.push(e);
    return e;
  }

  moveEnemy(e, dt) {
    if (e.slowT > 0) { e.slowT -= dt; if (e.slowT <= 0) e.slowMul = 1; }
    if (e.hitT > 0) e.hitT -= dt;
    let step = e.def.speed * e.slowMul * dt;

    if (e.flying) {
      for (let guard = 0; step > 0 && guard < 8; guard++) {
        const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy);
        if (d > 1e-6) e.angle = Math.atan2(dy, dx);
        if (d > step) { e.x += dx / d * step; e.y += dy / d * step; break; }
        e.x = e.tx; e.y = e.ty; step -= d;
        if (++e.wi >= e.wps.length) { this.leak(e); return; }
        e.tx = e.wps[e.wi][0]; e.ty = e.wps[e.wi][1];
      }
      return;
    }

    const route = this.routes[e.route];
    if (route.line) { // path maps: walk down the middle of the path
      e.s += step;
      if (e.s >= route.line.total) { this.leak(e); return; }
      const pt = linePoint(route.line, e.s);
      e.x = pt.x; e.y = pt.y; e.angle = pt.angle;
      return;
    }
    for (let guard = 0; step > 0 && guard < 8; guard++) {
      const tx = e.leaving ? e.lx : (e.nx + 0.5) * CELL;
      const ty = e.leaving ? e.ly : (e.ny + 0.5) * CELL;
      const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
      if (d > 1e-6) e.angle = Math.atan2(dy, dx);
      if (d > step) { e.x += dx / d * step; e.y += dy / d * step; break; }
      e.x = tx; e.y = ty; step -= d;
      if (e.leaving) { this.leak(e); return; }
      if (route.field[cellIdx(e.nx, e.ny)] === 0) {
        e.leaving = true;
        e.lx = e.x + route.outSide.dx * CELL * 1.5;
        e.ly = e.y + route.outSide.dy * CELL * 1.5;
        continue;
      }
      const n = stepFrom(route.field, this.blocked, e.nx, e.ny);
      if (!n) break; // should never happen: placement keeps every enemy's path open
      e.nx = n[0]; e.ny = n[1];
    }
  }

  // Lower = closer to escaping.
  progress(e) {
    if (e.flying) {
      let d = Math.hypot(e.tx - e.x, e.ty - e.y);
      for (let i = e.wi + 1; i < e.wps.length; i++)
        d += Math.hypot(e.wps[i][0] - e.wps[i - 1][0], e.wps[i][1] - e.wps[i - 1][1]);
      return d / CELL;
    }
    const line = this.routes[e.route].line;
    if (line) return (line.total - e.s) / CELL;
    if (e.leaving) return 0;
    const f = this.routes[e.route].field[cellIdx(e.nx, e.ny)];
    return f + Math.hypot((e.nx + 0.5) * CELL - e.x, (e.ny + 0.5) * CELL - e.y) / CELL;
  }

  leak(e) {
    if (!e.alive) return;
    e.alive = false;
    const cost = e.def.lives || 1;
    this.lives = Math.max(0, this.lives - cost);
    this.leaks++;
    const cx = Math.min(W - 10, Math.max(10, e.x)), cy = Math.min(H - 10, Math.max(10, e.y));
    this.ring(cx, cy, 4, 30, '#fb7185', 0.5);
    this.floatText(cx, cy - 8, `-${cost} ${cost > 1 ? 'lives' : 'life'}`, '#fb7185', 1.2);
    this.sound('leak', cost);
  }

  damage(e, amt, t) {
    if (!e.alive) return;
    const dealt = Math.min(amt, e.hp);
    e.hp -= amt;
    e.hitT = 0.07;
    if (t) t.dmg += dealt;
    if (e.hp <= 0) this.kill(e, t);
  }

  kill(e, t) {
    e.alive = false;
    this.gold += e.gold;
    this.score += Math.round(e.gold * 10 * this.scoreMul * (1 + e.wave / 10));
    this.kills++;
    if (t) t.kills++;
    this.burst(e.x, e.y, e.def.color, e.type === 'boss' ? 40 : 8);
    this.sound(e.type === 'boss' ? 'bossDown' : 'kill', e.type);
    if (e.gold >= 2) this.floatText(e.x, e.y - 8, `+${e.gold}`, '#fde047');
    if (e.def.splits) {
      for (let k = 0; k < e.def.splitCount; k++) this.spawn(e.def.splits, e.wave, e.route, e);
    }
  }

  applySlow(e, slow, dur) {
    if (!e.alive || e.def.slowImmune) return;
    const m = 1 - slow;
    if (e.slowT <= 0 || m <= e.slowMul) e.slowMul = m;
    e.slowT = Math.max(e.slowT, dur);
  }

  // ---- tower combat -------------------------------------------------------
  findTargets(t, s, max) {
    const r2 = s.range * s.range;
    const list = [];
    for (const e of this.enemies) {
      if (!e.alive || !canHit(t.def, e)) continue;
      const d2 = (e.x - t.x) ** 2 + (e.y - t.y) ** 2;
      if (d2 > r2) continue;
      let key;
      switch (t.mode) {
        case 'last': key = -this.progress(e); break;
        case 'strong': key = -e.hp; break;
        case 'close': key = d2; break;
        default: key = this.progress(e);
      }
      list.push([key, e]);
    }
    list.sort((a, b) => a[0] - b[0]);
    return list.slice(0, max).map(p => p[1]);
  }

  updateTower(t, dt) {
    if (t.selling) { this.updateSelling(t, dt); return; }
    if (t.upg) { this.updateUpgrade(t, dt); return; }
    if (t.cd > 0) t.cd -= dt;
    if (t.flash > 0) t.flash -= dt;
    const s = this.stats(t);
    const targets = this.findTargets(t, s, t.def.attack === 'missile' ? s.shots : 1);
    if (!targets.length) return;
    const goal = Math.atan2(targets[0].y - t.y, targets[0].x - t.x);
    let diff = goal - t.angle;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    t.angle += Math.max(-12 * dt, Math.min(12 * dt, diff));
    if (t.cd <= 0) {
      this.fire(t, s, targets);
      t.cd = 1 / s.rate;
      t.flash = 0.08;
    }
  }

  fire(t, s, targets) {
    const c = t.def.color;
    const mx = t.x + Math.cos(t.angle) * 14, my = t.y + Math.sin(t.angle) * 14;
    const e = targets[0];
    this.sound('fire', t.def.attack);
    switch (t.def.attack) {
      case 'bolt':
      case 'frost':
        this.projectiles.push({ kind: 'bolt', x: mx, y: my, px: mx, py: my, target: e, tx: e.x, ty: e.y,
          speed: t.def.attack === 'frost' ? 340 : 420, dmg: s.dmg, tower: t, color: c,
          slow: s.slow || 0, dur: s.dur || 0, splash: s.splash || 0 });
        break;
      case 'shell': {
        const d = Math.hypot(e.x - mx, e.y - my);
        this.projectiles.push({ kind: 'shell', sx: mx, sy: my, x: mx, y: my, h: 0, tx: e.x, ty: e.y,
          t: 0, dur: Math.max(0.3, d / 240), arc: Math.min(28, d * 0.3), dmg: s.dmg, splash: s.splash, tower: t, color: c });
        break;
      }
      case 'missile':
        targets.forEach((tg, k) => {
          this.projectiles.push({ kind: 'missile', x: t.x, y: t.y, target: tg, tx: tg.x, ty: tg.y,
            angle: t.angle + (k % 2 ? 0.9 : -0.9), speed: 90, life: 3, dmg: s.dmg, tower: t, color: c,
            rocket: ROCKET_COLORS[k % ROCKET_COLORS.length] });
        });
        break;
      case 'chain':
        this.chain(t, s, e);
        break;
      case 'beam':
        this.damage(e, s.dmg, t);
        this.effects.push({ kind: 'beam', x0: mx, y0: my, x1: e.x, y1: e.y, life: 0.22, max: 0.22 });
        this.burst(e.x, e.y, '#fef9c3', 5);
        break;
    }
  }

  chain(t, s, first) {
    const hit = new Set();
    const pts = [[t.x, t.y]];
    let cur = first, dmg = s.dmg;
    for (let k = 0; k < s.chains && cur; k++) {
      hit.add(cur);
      pts.push([cur.x, cur.y]);
      this.damage(cur, dmg, t);
      dmg *= 0.8;
      let best = null, bd = 64 * 64;
      for (const e of this.enemies) {
        if (!e.alive || hit.has(e) || !canHit(t.def, e)) continue;
        const d2 = (e.x - cur.x) ** 2 + (e.y - cur.y) ** 2;
        if (d2 < bd) { bd = d2; best = e; }
      }
      cur = best;
    }
    this.effects.push({ kind: 'zap', pts, color: t.def.color, life: 0.18, max: 0.18 });
    for (const [px, py] of pts.slice(1)) {
      for (let k = 0; k < 2; k++) this.particle(px, py, (Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24, 0.7, '#fde047', 1.8);
    }
  }

  updateProjectiles(dt) {
    const keep = [];
    for (const p of this.projectiles) {
      if (p.kind === 'shell') {
        p.t += dt;
        const k = Math.min(1, p.t / p.dur);
        p.x = p.sx + (p.tx - p.sx) * k;
        p.y = p.sy + (p.ty - p.sy) * k;
        p.h = Math.sin(Math.PI * k) * p.arc;
        if (k >= 1) { this.explode(p, p.tx, p.ty); continue; }
        keep.push(p);
        continue;
      }
      if (p.target && p.target.alive) { p.tx = p.target.x; p.ty = p.target.y; }
      const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy);
      if (p.kind === 'missile') {
        p.life -= dt;
        p.speed = Math.min(440, p.speed + 700 * dt);
        const goal = Math.atan2(dy, dx);
        let diff = Math.atan2(Math.sin(goal - p.angle), Math.cos(goal - p.angle));
        p.angle += Math.max(-9 * dt, Math.min(9 * dt, diff));
        const step = p.speed * dt;
        if (d <= step + 4 || p.life <= 0) {
          if (p.target && p.target.alive && d <= step + 8) this.damage(p.target, p.dmg, p.tower);
          this.sparkle(p.x, p.y);
          continue;
        }
        p.x += Math.cos(p.angle) * step;
        p.y += Math.sin(p.angle) * step;
        if (Math.random() < 0.6) this.particle(p.x, p.y, 0, 0, 0.25, '#fb923c', 1.6);
        keep.push(p);
        continue;
      }
      // bolt
      const step = p.speed * dt;
      p.px = p.x; p.py = p.y;
      if (d <= step) {
        if (p.splash) this.explode(p, p.tx, p.ty);
        else if (p.target && p.target.alive) {
          this.damage(p.target, p.dmg, p.tower);
          if (p.slow) { this.applySlow(p.target, p.slow, p.dur); this.puddle(p.tx, p.ty, 6); }
        }
        continue;
      }
      p.x += dx / d * step;
      p.y += dy / d * step;
      keep.push(p);
    }
    this.projectiles = keep;
  }

  explode(p, x, y) {
    const r2 = p.splash * p.splash;
    const def = p.tower.def;
    for (const e of this.enemies) {
      if (!e.alive || !canHit(def, e)) continue;
      if ((e.x - x) ** 2 + (e.y - y) ** 2 > r2) continue;
      if (p.slow) this.applySlow(e, p.slow, p.dur);
      this.damage(e, p.dmg, p.tower);
    }
    if (p.slow) this.puddle(x, y, p.splash * 0.7);
    else this.splat(x, y, p.splash);
    this.sound(p.slow ? 'splash' : 'boom');
    this.ring(x, y, 3, p.splash, p.slow ? '#7dd3fc' : '#fb923c', 0.3);
    if (!p.slow) this.burst(x, y, '#f97316', 8);
  }

  // ---- effects ------------------------------------------------------------
  particle(x, y, vx, vy, life, color, size) {
    if (this.effects.length > 700) return;
    this.effects.push({ kind: 'p', x, y, vx, vy, life, max: life, color, size });
  }
  burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 30 + Math.random() * 70;
      this.particle(x, y, Math.cos(a) * v, Math.sin(a) * v, 0.3 + Math.random() * 0.3, color, 1.5 + Math.random() * 1.5);
    }
  }
  sparkle(x, y) {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 60;
      this.particle(x, y, Math.cos(a) * v, Math.sin(a) * v, 0.4 + Math.random() * 0.3, ROCKET_COLORS[i % ROCKET_COLORS.length], 1.8);
    }
  }
  splat(x, y, r) {
    const blobs = [[0, 0, r * 0.35]];
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2, d = r * (0.25 + Math.random() * 0.35);
      blobs.push([Math.cos(a) * d, Math.sin(a) * d, r * (0.08 + Math.random() * 0.12)]);
    }
    this.effects.push({ kind: 'splat', x, y, blobs, life: 1.2, max: 1.2 });
  }
  puddle(x, y, r) { this.effects.push({ kind: 'puddle', x, y, r, life: 1.0, max: 1.0 }); }
  ring(x, y, r0, r1, color, life) { this.effects.push({ kind: 'ring', x, y, r0, r1, color, life, max: life }); }
  floatText(x, y, text, color, life = 0.9) { this.effects.push({ kind: 'text', x, y, text, color, life, max: life }); }

  updateEffects(dt) {
    const keep = [];
    for (const f of this.effects) {
      f.life -= dt;
      if (f.life <= 0) continue;
      if (f.kind === 'p') { f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= 0.92; f.vy *= 0.92; }
      else if (f.kind === 'text') f.y -= 18 * dt;
      keep.push(f);
    }
    this.effects = keep;
  }

  // ---- main tick ----------------------------------------------------------
  update(dt) {
    if (this.state !== 'playing') { this.updateEffects(dt); return; }
    this.time += dt;

    if (this.timer !== null) {
      this.timer -= dt;
      if (this.timer <= 0) { this.timer = 0; this.sendWave(); }
    }

    for (const s of this.spawners) {
      s.t -= dt;
      while (s.t <= 0 && s.left > 0) {
        this.spawn(s.type, s.wave, s.n % this.routes.length);
        s.n++; s.left--; s.t += s.gap;
      }
    }
    this.spawners = this.spawners.filter(s => s.left > 0);

    for (const e of this.enemies) if (e.alive) this.moveEnemy(e, dt);
    for (const t of this.towers.slice()) this.updateTower(t, dt); // a finished sale removes its tower
    this.updateProjectiles(dt);
    this.enemies = this.enemies.filter(e => e.alive);
    this.updateEffects(dt);

    if (this.lives <= 0) {
      this.state = 'lost';
      if (this.onEnd) this.onEnd();
    } else if (this.wave >= TOTAL_WAVES && !this.spawners.length && !this.enemies.length) {
      this.state = 'won';
      this.score += Math.round(this.lives * 100 * this.scoreMul);
      if (this.onEnd) this.onEnd();
    }
  }
}
