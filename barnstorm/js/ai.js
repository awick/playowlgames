'use strict';
// Barnstorm: the rival farms. Each one thinks every DIFF.think seconds: research, build,
// upgrade, train, then move its army (defend the farm, gather at a rally point, and send
// waves at the nearest other farm, which may be you or another rival). They see the whole
// map; how hard they are is mostly how much they make and how big and early their waves are.

const AI_TECHS = ['seeds', 'carpentry', 'beaks', 'haggle', 'eyes', 'down', 'beams', 'wings', 'masonry', 'harvest', 'talons', 'feet'];
const AI_BUILD = ['field', 'stand', 'shed', 'field', 'stand', 'school', 'roost', 'tower', 'field', 'stand'];

function aiNew(g, p) {
  const barn = g.get(p.barn);
  const bx = barn ? barn.tx + 2 : p.start.x, by = barn ? barn.ty + 2 : p.start.y;
  const a = Math.atan2(g.N / 2 - by, g.N / 2 - bx);
  return { next: 1 + Math.random() * 2, waves: 0, wave: [], waveSize: 0, target: 0,
    rally: { x: bx + Math.cos(a) * 7, y: by + Math.sin(a) * 7 }, defending: 0 };
}

function aiWants(g, t, rich) {
  const D = DIFF[g.diff];
  const more = rich && D.big ? 1 : 0;
  return {
    field: Math.min(2 + Math.floor(t / 45), D.fields),
    stand: Math.min(2 + Math.floor(t / 55), D.stands),
    shed: t > 15 ? (t > 420 && D.big ? 2 : 1) + more : 0,
    school: t > 70 ? (t > 420 ? D.schools : 1) : 0,
    roost: t > 110 ? (t > 560 && D.big ? 2 : 1) + more : 0,
    tower: t > 150 ? Math.min(D.towers, 1 + Math.floor((t - 150) / 120)) : 0,
  };
}

function aiThink(g, p) {
  const D = DIFF[g.diff], br = p.brain, t = g.time;
  const barn = g.get(p.barn);
  if (!barn) { // it fell: put up a new one near the old spot if there's the money, and defend meanwhile
    const home = { type: 'barn', level: 1, tx: p.start.x - 2, ty: p.start.y - 2 };
    if (p.homeless && g.cost(bCost('barn', p), p)) {
      // wait for the attackers to leave, unless time's nearly up
      const spot = aiSpot(g, p, 'barn', home);
      const foes = spot && g.ents.some(e => e.k === 'u' && !e.dead && e.owner !== p.id && Math.hypot(e.x - spot.x - 2, e.y - spot.y - 2) < 11);
      if (spot && (!foes || p.homeless.until - g.time < 8)) g.build('barn', p.id, spot.x, spot.y);
    }
    if (!g.get(p.barn)) { aiArmy(g, p, home, g.buildingsOf(p.id)); return; }
    return aiThink(g, p);
  }
  const mine = g.buildingsOf(p.id);
  const count = type => mine.filter(b => b.type === type).length;

  // research
  const known = Object.keys(p.techs).length;
  if (known < D.techs) {
    for (const id of AI_TECHS) if (g.research(p.id, id)) break;
  }

  // build
  let saving = null;
  const going = mine.filter(b => !b.done).length;
  const rich = p.grain > 1500 && p.coins > 1000;
  const want = aiWants(g, t, rich);
  const maxGoing = D.going;
  if (going < maxGoing) {
    // the opening order first (the k-th field in it means "have k fields"), then whatever
    // the clock says is still missing
    let next = null;
    const seen = {};
    for (const type of AI_BUILD) {
      seen[type] = (seen[type] || 0) + 1;
      if (count(type) < seen[type] && count(type) < want[type]) { next = type; break; }
    }
    if (!next) next = Object.keys(want).find(type => count(type) < want[type]) || null;
    // short of coins with grain piling up: another farm stand first (and the other way round)
    if ((next === 'field' || next === 'stand') && count('field') + count('stand') >= 4) {
      if (p.grain > p.coins * 2 + 200 && count('stand') < want.stand + 3) next = 'stand';
      else if (p.coins > p.grain * 2 + 200 && count('field') < want.field + 3) next = 'field';
    }
    if (next) {
      if (!g.cost(BUILDS[next].cost, p)) saving = BUILDS[next].cost;
      else {
        const spot = aiSpot(g, p, next, barn);
        if (spot) g.build(next, p.id, spot.x, spot.y);
      }
    }
  }

  // upgrade (one at a time, with money to spare)
  if (D.upgrades && !saving && (rich || !mine.some(b => b.up))) {
    if (p.grain > 500 && p.coins > 500) {
      const order = ['field', 'stand', 'school', 'tower', 'barn', 'shed', 'roost'];
      let best = null;
      for (const type of order) {
        for (const b of mine) if (b.type === type && g.canUpgrade(b) && (!best || b.level < best.level)) best = b;
        if (best && best.level === 1) break;
      }
      if (best && g.cost(upCost(best.type, best.level), p)) g.upgrade(best);
    }
  }

  // train
  const enemyAir = g.ents.filter(e => e.k === 'u' && e.owner !== p.id && e.air && !e.dead).length;
  const enemyAll = g.ents.filter(e => e.k === 'u' && e.owner !== p.id && !e.dead).length || 1;
  const airHeavy = enemyAir / enemyAll > 0.35;
  for (const b of mine) {
    if (!b.done || !BUILDS[b.type].trains || b.queue.length >= (rich ? 4 : 2)) continue;
    if (g.popOf(p.id) + b.queue.length >= D.cap) break;
    const type = aiPick(g, b.type, t, airHeavy);
    const c = UNITS[type].cost;
    if (saving && t > 40 && (p.grain - (c.grain || 0) < (saving.grain || 0) || p.coins - (c.coins || 0) < (saving.coins || 0))) continue;
    g.train(b, type);
  }

  aiArmy(g, p, barn, mine);
}

function aiPick(g, from, t, airHeavy) {
  const r = Math.random();
  if (from === 'shed') {
    if (airHeavy) return r < 0.7 ? 'pellet' : 'owlet';
    if (t < 240) return r < 0.6 ? 'owlet' : 'pellet';
    return r < 0.42 ? 'owlet' : r < 0.75 ? 'pellet' : 'tractor';
  }
  if (airHeavy) return r < 0.8 ? 'barnowl' : 'screech';
  return r < 0.12 ? 'screech' : r < 0.65 ? 'barnowl' : 'horned';
}

// Somewhere near the barn with a ring of open ground around it. Towers go out toward the
// nearest other farm.
function aiSpot(g, p, type, barn) {
  const d = BUILDS[type], bx = barn.tx + 2, by = barn.ty + 2;
  let toward = null;
  if (type === 'tower') {
    const foe = aiNearestFoe(g, p, bx, by);
    if (foe) toward = Math.atan2(foe.ty + 2 - by, foe.tx + 2 - bx);
  }
  let best = null, bs = 1e9;
  const reach = bArea(barn) + 4;
  for (let k = 0; k < 90; k++) {
    const a = toward !== null ? toward + (Math.random() - 0.5) * 1.6 : Math.random() * Math.PI * 2;
    const rad = toward !== null ? 6 + Math.random() * 5 : 3.5 + Math.random() * reach;
    const tx = Math.round(bx + Math.cos(a) * rad - d.w / 2), ty = Math.round(by + Math.sin(a) * rad - d.h / 2);
    if (g.whyNot(type, p.id, tx, ty, 1)) continue;
    const s = rad + Math.random() * 2;
    if (s < bs) { bs = s; best = { x: tx, y: ty }; }
  }
  return best;
}

function aiNearestFoe(g, p, x, y) {
  let best = null, bd = 1e9;
  for (const q of g.players) {
    if (q.id === p.id || !q.alive) continue;
    // its barn, or while that's down, whatever of it is closest
    let b = g.get(q.barn);
    if (!b) for (const o of g.buildingsOf(q.id)) if (!b || Math.hypot(o.tx - x, o.ty - y) < Math.hypot(b.tx - x, b.ty - y)) b = o;
    if (!b) continue;
    const d = Math.hypot(b.tx + 2 - x, b.ty + 2 - y) * (0.8 + Math.random() * 0.4);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

function aiArmy(g, p, barn, mine) {
  const D = DIFF[g.diff], br = p.brain, t = g.time;
  const units = g.unitsOf(p.id);
  br.wave = br.wave.filter(id => g.get(id));
  // a wave that's mostly gone (or has been out a long time) is over: the rest fight on as
  // they are, and the next wave can gather
  if (br.wave.length && (br.wave.length < Math.max(3, br.waveSize * 0.3) || t - (br.waveAt || 0) > 200)) { br.wave = []; br.restUntil = t + D.rest; }
  const inWave = new Set(br.wave);
  const home = units.filter(u => !inWave.has(u.id));

  // defend: an enemy close to any of our buildings
  let threat = null, td = 1e9;
  for (const e of g.ents) {
    if (e.k !== 'u' || e.dead || e.owner === p.id || e.doom) continue;
    for (const b of mine) {
      const d = g.gapB(b, e.x, e.y);
      if (d < (b.type === 'barn' ? 14 : 7) && d < td) { td = d; threat = e; }
    }
  }
  if (threat) {
    for (const u of home) {
      if (!g.canHit(UNITS[u.type].hits, threat) && u.order.t !== 'idle') continue;
      if (u.order.t === 'amove' && Math.hypot(u.order.x - threat.x, u.order.y - threat.y) < 4) continue;
      if (u.tgt) continue;
      g.command([u], 'amove', threat.x, threat.y);
    }
    br.defending = t;
  } else if (t - br.defending > 4) {
    // gather at the rally point
    const lost = home.filter(u => u.order.t === 'idle' && Math.hypot(u.x - br.rally.x, u.y - br.rally.y) > 5 && !u.tgt);
    if (lost.length) g.command(lost, 'amove', br.rally.x, br.rally.y);
  }

  // send a wave
  const size = Math.min(D.wave + br.waves * D.grow, D.maxWave);
  const ready = home.filter(u => Math.hypot(u.x - br.rally.x, u.y - br.rally.y) < 8);
  const full = units.length >= Math.min(D.cap, UNIT_CAP * 0.6);
  if (!br.wave.length && t >= D.firstWave && t >= (br.restUntil || 0) && !threat && (ready.length >= size || (full && ready.length >= 6))) {
    const foe = aiNearestFoe(g, p, barn.tx + 2, barn.ty + 2);
    if (foe) {
      const keep = D.keep;
      const go = ready.slice(0, Math.max(0, Math.min(full ? ready.length : size + 2, ready.length - keep)));
      br.wave = go.map(u => u.id); br.waveSize = go.length; br.target = foe.id; br.waves++; br.waveAt = t;
      g.command(go.filter(u => !u.air), 'amove', foe.tx + 2, foe.ty + 2);
    }
  }

  // keep the wave going: flying owls stay with the land units until close, then everyone
  // goes for the barn (another farm's, if that one's gone)
  if (br.wave.length) {
    let foe = g.get(br.target);
    if (!foe) { foe = aiNearestFoe(g, p, barn.tx + 2, barn.ty + 2); br.target = foe ? foe.id : 0; }
    if (!foe) { br.wave = []; return; }
    const fx = foe.tx + 2, fy = foe.ty + 2;
    const wave = br.wave.map(id => g.get(id));
    const land = wave.filter(u => !u.air);
    let cx = fx, cy = fy;
    if (land.length) { cx = land.reduce((s, u) => s + u.x, 0) / land.length; cy = land.reduce((s, u) => s + u.y, 0) / land.length; }
    const close = !land.length || Math.hypot(cx - fx, cy - fy) < 14;
    for (const u of wave) {
      if (u.tgt) continue;
      if (u.air && !close) {
        const a = Math.atan2(fy - cy, fx - cx), ex = cx + Math.cos(a) * 1.5, ey = cy + Math.sin(a) * 1.5;
        if (u.order.t !== 'amove' || Math.hypot(u.order.x - ex, u.order.y - ey) > 3) g.command([u], 'amove', ex, ey);
      } else if (u.order.t === 'idle' || (u.order.t === 'amove' && Math.hypot(u.order.x - fx, u.order.y - fy) > 3)) {
        g.command([u], 'amove', fx, fy);
      }
    }
  }
}

function aiSpawned(g, p, u) {
  const br = p.brain;
  if (br) g.command([u], 'amove', br.rally.x + (Math.random() - 0.5) * 3, br.rally.y + (Math.random() - 0.5) * 3);
}
function aiHurt() {}
