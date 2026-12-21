'use strict';
// Barnstorm: the page. Mouse and keys, the panel at the bottom (map, selection, buttons),
// the start, pause and end cards, settings, the tech tree, saving, and the loop.
(() => {
  const $ = id => document.getElementById(id);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };
  const GAME_KEY = 'owlbarnstorm.game', SET_KEY = 'owlbarnstorm.settings', SETUP_KEY = 'owlbarnstorm.setup';
  const settings = Object.assign({ fog: true, edge: true, speed: 1, tutorial: true }, store.get(SET_KEY, {}));
  const setup = Object.assign({ size: 'medium', ais: 1, diff: 'normal' }, store.get(SETUP_KEY, {}));
  // each button's key, by what it is (the building ones only while nothing, or the barn, is selected)
  const BUILD_KEYS = { field: 'c', stand: 'f', school: 's', tower: 't', shed: 'l', roost: 'r', wall: 'w' };
  const keyName = k => k === 'delete' ? 'Del' : k.toUpperCase();
  const HUD = 172;

  const view = new View($('view'), $('mini'));
  const ui = { selSet: new Set(), placing: null, box: null, marks: [], hud: HUD, aim: null, groups: {}, alert: null,
    mouse: { x: 0, y: 0, in: false, out: true }, keys: {}, drag: null };
  let g = null, running = false, paused = false, ended = false;

  // ---- formatting ----------------------------------------------------------------------
  const fmt = n => Math.floor(n).toLocaleString('en-US');
  const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const costHtml = (c, p) => ['grain', 'coins'].filter(k => c[k]).map(k =>
    `<span class="${p && p[k] < c[k] ? 'no' : ''}">${c[k]} ${k}</span>`).join('');
  const shortOf = (c, p) => {
    const miss = ['grain', 'coins'].filter(k => (c[k] || 0) > p[k] + 1e-6).map(k => `${Math.ceil(c[k] - p[k])} more ${k}`);
    return miss.length ? `Need ${miss.join(' and ')}` : '';
  };
  function toast(text, kind = '') {
    const box = $('toasts');
    if ([...box.children].some(c => c.textContent === text)) return;
    const el = document.createElement('div');
    el.className = `toast ${kind}`; el.textContent = text;
    box.appendChild(el);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 400); }, 2600);
  }

  // ---- selection -------------------------------------------------------------------------
  const selected = () => [...ui.selSet].map(id => g.get(id)).filter(Boolean);
  function select(list, add) {
    if (!add) ui.selSet.clear();
    for (const e of list) ui.selSet.add(e.id);
    ui.aim = null;
    refreshSoon();
  }
  const myUnits = () => selected().filter(e => e.k === 'u' && e.owner === 0);
  function selKind() {
    const s = selected();
    if (!s.length) return 'none';
    if (s[0].owner !== 0) return 'enemy';
    if (s.every(e => e.k === 'u')) return 'units';
    return 'building';
  }

  // what's under the mouse (world tiles): units first (yours first), then buildings
  function pick(wx, wy, enemyOnly) {
    let best = null, bd = 1e9;
    for (const e of g.ents) {
      if (e.k !== 'u' || e.dead || !g.shows(e) || (enemyOnly && e.owner === 0)) continue;
      const ey = e.air ? e.y - 0.4 : e.y, d = Math.hypot(e.x - wx, ey - wy) - UNITS[e.type].r - 0.2;
      if (d < 0 && d - (e.owner === 0 && !enemyOnly ? 1 : 0) < bd) { bd = d - (e.owner === 0 && !enemyOnly ? 1 : 0); best = e; }
    }
    if (best) return best;
    for (const e of g.ents) {
      if (e.k !== 'b' || e.dead || (enemyOnly && e.owner === 0)) continue;
      if (e.owner !== 0 && !g.fogOff && !e.seen) continue;
      if (wx >= e.tx && wx < e.tx + e.w && wy >= e.ty && wy < e.ty + e.h) return e;
    }
    return null;
  }

  // ---- orders ----------------------------------------------------------------------------
  function orderAt(wx, wy, forceAttack) {
    const units = myUnits();
    const target = pick(wx, wy, true);
    if (units.length) {
      if (target && !forceAttack) { g.command(units, 'attack', 0, 0, target); mark(g.cx(target), g.cy(target), true); return; }
      // a tree: tractors knock it down (and the ones around it), the rest go next to it
      const tx = Math.floor(wx), ty = Math.floor(wy);
      const tractors = units.filter(u => u.type === 'tractor');
      if (!forceAttack && tractors.length && g.explored[ty * g.N + tx] && g.tiles[ty * g.N + tx] === T_TREE && g.treesNear(wx, wy, 1).length) {
        g.command(tractors, 'clear', wx, wy);
        const rest = units.filter(u => u.type !== 'tractor');
        if (rest.length) g.command(rest, 'move', wx, wy);
        mark(tx + 0.5, ty + 0.5, false);
        return;
      }
      g.command(units, forceAttack ? 'amove' : 'move', wx, wy); mark(wx, wy, forceAttack);
      return;
    }
    const fac = selected().filter(e => e.k === 'b' && e.owner === 0 && BUILDS[e.type].trains);
    for (const b of fac) { b.rally = { x: wx, y: wy }; b.rallyAttack = !!target; }
    if (fac.length) mark(wx, wy, !!target);
  }
  function mark(x, y, attack) { ui.marks.push({ x, y, t: 0, attack }); }

  // ---- placing buildings -------------------------------------------------------------------
  function startPlacing(type) {
    const p = g.players[0];
    if (!g.cost(bCost(type, p), p)) { toast(shortOf(bCost(type, p), p), 'bad'); return; }
    ui.placing = { type, spots: [], drag: null };
    ui.aim = null;
    updatePlacing();
    refreshSoon();
  }
  const WHY = { edge: 'Too close to the edge of the map', ground: "Can't build on trees, water or rocks", taken: 'Something is in the way',
    unseen: "You haven't seen that ground yet", far: 'Too far from your buildings and land owls', units: 'Enemy units are in the way' };
  function updatePlacing() {
    const pl = ui.placing;
    if (!pl || !ui.mouse.in) { if (pl) pl.spots = []; return; }
    const d = BUILDS[pl.type], w = view.toWorld(ui.mouse.x, ui.mouse.y);
    const tx = Math.floor(w.x - d.w / 2 + 0.5), ty = Math.floor(w.y - d.h / 2 + 0.5);
    const p = g.players[0];
    let tiles = [{ x: tx, y: ty }];
    if (pl.drag) tiles = line(pl.drag.x, pl.drag.y, tx, ty);
    let grain = p.grain, coins = p.coins;
    pl.spots = tiles.map(t => {
      const why = g.whyNot(pl.type, 0, t.x, t.y);
      let ok = !why;
      const c = bCost(pl.type, g.players[0]);
      if (ok) { grain -= c.grain || 0; coins -= c.coins || 0; if (grain < 0 || coins < 0) ok = false; }
      return { x: t.x, y: t.y, ok, why };
    });
  }
  function line(x0, y0, x1, y1) { // tiles from one to the other, along the longer side, then the other
    const out = [], dx = x1 - x0, dy = y1 - y0, n = Math.max(Math.abs(dx), Math.abs(dy));
    for (let i = 0; i <= n && i < 60; i++) {
      const x = Math.round(x0 + dx * i / (n || 1)), y = Math.round(y0 + dy * i / (n || 1));
      if (!out.some(o => o.x === x && o.y === y)) out.push({ x, y });
    }
    return out;
  }
  function place(keep) {
    const pl = ui.placing;
    if (!pl) return;
    let n = 0, why = '';
    for (const s of pl.spots) {
      if (s.ok && g.build(pl.type, 0, s.x, s.y)) n++;
      else if (!why) why = s.why ? WHY[s.why] : shortOf(bCost(pl.type, g.players[0]), g.players[0]);
    }
    if (!n && why) toast(why, 'bad');
    pl.drag = null;
    if (n && !keep) ui.placing = null;
    updatePlacing();
    refreshSoon();
  }

  // ---- the buttons (bottom right) ------------------------------------------------------------
  function slots() {
    const out = Array(12).fill(null), p = g.players[0], kind = selKind(), s = selected();
    const buildMenu = () => {
      BUILD_MENU.forEach((type, i) => {
        const d = BUILDS[type];
        out[i] = { key: BUILD_KEYS[type], icon: iconFor('b', type), name: d.name, cost: d.cost, text: d.blurb, poor: !g.cost(d.cost, p),
          on: ui.placing && ui.placing.type === type, act: () => startPlacing(type) };
      });
      if (p.homeless) out[7] = { key: 'b', icon: iconFor('b', 'barn'), name: 'New barn', cost: bCost('barn', p), poor: !g.cost(bCost('barn', p), p),
        text: 'Your barn fell. Put up a new one before time runs out, or your farm is out.',
        on: ui.placing && ui.placing.type === 'barn', act: () => startPlacing('barn') };
    };
    if (kind === 'none' || kind === 'enemy') { if (p.alive) buildMenu(); return out; }
    if (kind === 'units') {
      out[4] = { key: 'a', svg: '<path d="M5 19L19 5M14 5h5v5"/><path d="M5 14l5 5"/>', name: 'Attack-move', text: 'Then click where to go. They fight anything they meet on the way.',
        on: ui.aim === 'amove', act: () => { ui.aim = 'amove'; refreshSoon(); } };
      out[5] = { key: 's', svg: '<rect x="6" y="6" width="12" height="12" rx="2"/>', name: 'Stop', text: 'Stop where they are.', act: () => g.command(myUnits(), 'stop') };
      out[6] = { key: 'h', svg: '<path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z"/>', name: 'Hold', text: 'Stay put and only fight what comes in range.', act: () => g.command(myUnits(), 'hold') };
      out[7] = { key: 'e', svg: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>', name: 'Explore',
        text: "Go and look at ground you haven't seen yet, each to a different place. They don't stop to fight.",
        act: () => g.command(myUnits(), 'explore') };
      out[8] = { key: 'd', svg: '<path d="M4 17c3 0 3-5 6-5s3 5 6 5 3-8 5-10"/><circle cx="4" cy="17" r="1.5"/>', name: 'Wander',
        text: 'Roam from spot to spot around here, fighting anything they meet.', act: () => g.command(myUnits(), 'wander') };
      return out;
    }
    const b = s[0], d = BUILDS[b.type];
    if (b.type === 'barn') buildMenu();
    if (b.type === 'school' && b.done) {
      // the tech tree, with a bar while something is being learned
      out[0] = { key: 'k', svg: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3.5 2.5 8.5 2.5 12 0v-5"/>', name: 'Tech tree',
        text: 'Spend wisdom to learn techs, one at a time.',
        status: () => p.learning ? { text: `Learning ${TECH[p.learning.id].name}, ${clock(g.learnLeft(p))} left`, kind: 'busy' } : null,
        prog: () => p.learning ? p.learning.t / techTime(TECH[p.learning.id]) : null,
        act: () => openTech() };
    }
    if (d.trains && b.done) {
      d.trains.forEach((type, i) => {
        const u = UNITS[type];
        out[i] = { key: 'qwe'[i], icon: iconFor('u', type), name: u.name, cost: u.cost, text: u.blurb, poor: !g.cost(u.cost, p),
          stats: unitStats(type, p), act: () => trainAt(s, type) };
      });
      const facs = s.filter(e => e.k === 'b' && e.owner === 0 && e.done && BUILDS[e.type].trains);
      out[4] = { key: 'd', svg: '<path d="M6 21V4"/><path d="M6 4h11l-3 4 3 4H6"/>', name: 'Destination',
        text: 'Then click where new units should go. Click an enemy and they attack it.',
        on: ui.aim === 'rally', act: () => { ui.aim = ui.aim === 'rally' ? null : 'rally'; refreshSoon(); } };
      out[5] = { key: 'r', svg: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
        name: b.again ? 'Repeat is on' : 'Repeat',
        text: 'Keep training: each unit that comes out is queued again. It waits while you are short.',
        on: !!b.again, act: () => { const on = !b.again; for (const f of facs) g.setAgain(f, on); refreshSoon(); } };
    }
    if (!d.noUp && b.done) {
      const need = LEVEL.need[b.level], c = b.level < 3 ? upCost(b.type, b.level) : null;
      out[11] = b.level >= 3 ? null : {
        key: 'u',
        svg: '<path d="M12 19V5M6 11l6-6 6 6"/>', name: b.up ? `Upgrading to level ${b.level + 1}` : `Upgrade to level ${b.level + 1}`, cost: c,
        text: upText(b), poor: !!b.up || (need && !p.techs[need]) || !g.cost(c, p),
        status: () => upStatus(b),
        // on the button itself: a lock while it needs a tech, a bar while that tech or the upgrade is going
        badge: !b.up && need && !p.techs[need] ? (p.learning && p.learning.id === need ? 'wait' : 'lock') : '',
        prog: () => b.up ? b.up.t / b.up.total : need && !p.techs[need] && p.learning && p.learning.id === need ? p.learning.t / techTime(TECH[need]) : null,
        act: () => {
          if (b.up) return;
          if (need && !p.techs[need]) { toast(upStatus(b).text, 'bad'); return; }
          if (!g.upgrade(b)) toast(shortOf(c, p), 'bad');
          refreshSoon();
        } };
    }
    if (b.type !== 'barn') {
      out[9] = { key: 'delete', svg: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>', name: 'Tear down', text: b.done ? 'Get half of what it cost back.' : 'Get three quarters of what it cost back.',
        act: () => { if (confirm(`Tear down this ${d.name}?`)) { g.raze(b); select([]); } } };
    }
    return out;
  }
  function trainAt(list, type) {
    const facs = list.filter(b => b.k === 'b' && b.owner === 0 && b.done && BUILDS[b.type].trains && BUILDS[b.type].trains.includes(type))
      .sort((a, b) => a.queue.length - b.queue.length);
    if (!facs.length) return;
    const why = g.train(facs[0], type);
    if (why === 'cost') toast(shortOf(UNITS[type].cost, g.players[0]), 'bad');
    else if (why === 'cap') toast(`You have the most units you can (${UNIT_CAP})`, 'bad');
    else if (why === 'full') toast('That queue is full', 'bad');
    refreshSoon();
  }
  function unitStats(type, p) {
    const u = UNITS[type];
    const hits = u.hits === 'both' ? 'land and air' : u.hits === 'ground' ? 'land only' : 'air only';
    return `Health ${uMaxHp(type, p)} · damage ${Math.round(uDmg(type, p))} · hits ${hits}`;
  }
  // what an upgrade is waiting on, for the top of its tooltip
  function upStatus(b) {
    const p = g.players[0], need = LEVEL.need[b.level];
    if (b.up) return { text: `${clock(b.up.total - b.up.t)} left`, kind: 'busy' };
    if (need && !p.techs[need]) {
      if (p.learning && p.learning.id === need) return { text: `Waiting on ${TECH[need].name}: ${clock(g.learnLeft(p))} left to learn`, kind: 'busy' };
      return { text: `Needs ${TECH[need].name} from the tech tree`, kind: 'no' };
    }
    const short = shortOf(upCost(b.type, b.level), p);
    return short ? { text: short, kind: 'no' } : null;
  }
  function upText(b) {
    const d = BUILDS[b.type], n = b.level; // n: current level, upgrading to n + 1
    const parts = [`health ${bMaxHp(b.type, n, g.players[0])} → ${bMaxHp(b.type, n + 1, g.players[0])}`];
    if (d.make) parts.push(`makes ${Math.round(LEVEL.make[n] / LEVEL.make[n - 1] * 100 - 100)}% more`);
    if (d.trains) parts.push(`trains ${Math.round(LEVEL.train[n] / LEVEL.train[n - 1] * 100 - 100)}% faster`);
    if (d.attack) parts.push(`damage ${Math.round(d.attack.dmg * LEVEL.dmg[n - 1])} → ${Math.round(d.attack.dmg * LEVEL.dmg[n])}, reaches 1 tile farther`);
    if (b.type === 'barn') parts.push('you can build 3 tiles farther out');
    return parts.join('; ') + '.';
  }

  const BADGES = {
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    wait: '<path d="M6 3h12M6 21h12M7 3v3l5 6-5 6v3M17 3v3l-5 6 5 6v3"/>',
  };
  let cmdSig = '', cmdSlots = [];
  function renderCmds() {
    cmdSlots = slots();
    const sig = cmdSlots.map(s => s ? `${s.name}|${s.poor ? 1 : 0}|${s.on ? 1 : 0}|${s.badge || ''}|${s.prog && s.prog() != null ? 1 : 0}` : '-').join(',') + '|' + g.coach;
    // bars fill in place, without redrawing the buttons
    const bars = () => cmdSlots.forEach((s, i) => {
      const bar = s && s.prog && $('cmds').querySelector(`.cmd[data-i="${i}"] .pbar i`);
      if (bar) bar.style.width = `${Math.min(1, s.prog() || 0) * 100}%`;
    });
    if (sig === cmdSig) { bars(); return; }
    cmdSig = sig;
    const glow = g.coach != null && COACH[g.coach] ? COACH[g.coach].slot : null;
    $('cmds').innerHTML = cmdSlots.map((s, i) => !s ? '<div class="cmd empty"></div>' :
      `<button class="cmd${s.poor ? ' poor' : ''}${s.on ? ' on' : ''}${i === glow && !s.on ? ' coach-on' : ''}" data-i="${i}" type="button" aria-label="${s.name}">` +
      `<span class="k">${keyName(s.key)}</span>` +
      (s.icon ? `<img src="${s.icon}" alt="">` : `<svg viewBox="0 0 24 24" aria-hidden="true">${s.svg}</svg>`) +
      (s.badge ? `<svg class="badge ${s.badge}" viewBox="0 0 24 24" aria-hidden="true">${BADGES[s.badge]}</svg>` : '') +
      (s.prog && s.prog() != null ? `<i class="pbar ${s.badge === 'wait' ? 'wait' : ''}"><i></i></i>` : '') + '</button>').join('');
    bars();
    if (tipFor !== null) showTip(tipFor);
  }
  // on press, not on click: the buttons can be redrawn between press and release
  const pressCmd = e => {
    const b = e.target.closest('.cmd[data-i]');
    if (!b || !g) return;
    e.preventDefault();
    const s = cmdSlots[+b.dataset.i];
    if (s) { s.act(); renderCmds(); }
  };
  $('cmds').addEventListener('mousedown', e => { if (e.button === 0) pressCmd(e); });
  $('cmds').addEventListener('click', e => { if (e.detail === 0) pressCmd(e); }); // Enter or Space on a focused button
  let tipFor = null;
  // over the buttons when they're at the bottom (the stylesheet's spot); beside them when they float
  function placeTip() {
    const tip = $('tip'), p = $('pCmds');
    if (!p.classList.contains('float')) { tip.style.left = tip.style.top = tip.style.right = tip.style.bottom = ''; return; }
    const s = $('stage').getBoundingClientRect(), r = p.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = r.right - s.left - tw, y = r.top - s.top - th - 8;
    if (y < 0) y = r.bottom - s.top + 8;
    if (y + th > s.height) { y = Math.max(0, r.top - s.top); x = r.left - s.left - tw - 8; if (x < 0) x = r.right - s.left + 8; }
    tip.style.right = tip.style.bottom = 'auto';
    tip.style.left = `${Math.max(0, Math.min(s.width - tw, x))}px`; tip.style.top = `${Math.max(0, y)}px`;
  }
  function showTip(i) {
    const s = cmdSlots[i], tip = $('tip');
    tipFor = i;
    if (!s) { tip.classList.add('hidden'); return; }
    const p = g.players[0];
    // under the name: what it's waiting on, if anything
    const st = s.status ? s.status() : s.cost && shortOf(s.cost, p) ? { text: shortOf(s.cost, p), kind: 'no' } : null;
    tip.innerHTML = `<h4>${s.name} <span class="small">(${keyName(s.key)})</span></h4>` +
      (st ? `<div class="status ${st.kind}">${st.text}</div>` : '') +
      (s.cost ? `<div class="cost">${costHtml(s.cost, p)}</div>` : '') + `<p>${s.text || ''}</p>` +
      (s.stats ? `<p>${s.stats}</p>` : '');
    tip.classList.remove('hidden');
    placeTip();
  }
  $('cmds').addEventListener('mouseover', e => { const b = e.target.closest('.cmd[data-i]'); if (b) showTip(+b.dataset.i); });
  $('cmds').addEventListener('mouseleave', () => { tipFor = null; $('tip').classList.add('hidden'); });

  // ---- what's selected (bottom middle) ---------------------------------------------------------
  let selSig = '';
  function renderSel() {
    const s = selected(), box = $('sel'), p = g.players[0];
    let html = '';
    if (s.length === 1) {
      const e = s[0], max = g.maxHp(e), f = Math.max(0, e.hp / max);
      const who = e.owner === 0 ? '' : `<span class="who" style="color:${TEAMS[e.owner].light}">${TEAMS[e.owner].name}</span>`;
      const hpbar = `<div class="hp"><i style="width:${f * 100}%;background:${f > 0.5 ? '#4ade80' : f > 0.25 ? '#facc15' : '#f87171'}"></i></div>`;
      const q = g.players[e.owner];
      if (e.k === 'u') {
        const u = UNITS[e.type];
        html = `<div class="big"><img src="${iconFor('u', e.type)}" alt=""></div><div class="info"><h3>${u.name} ${who}</h3>${hpbar}` +
          `<div class="line"><b>${Math.ceil(e.hp)}</b> / ${max} health</div>` +
          `<div class="line">Damage <b>${Math.round(uDmg(e.type, q))}</b> · reach <b>${uRange(e.type, q) < 1.5 ? 'close' : uRange(e.type, q) + ' tiles'}</b> · hits <b>${u.hits === 'both' ? 'land and air' : 'land only'}</b></div>` +
          `<div class="line">${u.blurb}</div></div>`;
      } else {
        const d = BUILDS[e.type];
        const level = e.owner === 0 || g.fogOff ? e.level : e.seenLevel || 1;
        const lines = [];
        if (!e.done) lines.push(`Being built: <b>${Math.floor(e.prog * 100)}%</b>`);
        else if (e.up) lines.push(`Upgrading to level ${e.level + 1}: <b>${Math.floor(e.up.t / e.up.total * 100)}%</b>`);
        if (d.make && e.done) lines.push('Makes ' + Object.keys(d.make).map(r => `<b>${rate(e, r).toFixed(r === 'wisdom' ? 2 : 1)}</b> ${r}`).join(', ') + ' a second');
        if (d.attack) lines.push(`Damage <b>${Math.round(d.attack.dmg * LEVEL.dmg[level - 1])}</b> · reach <b>${bRange(e.type, level, q)}</b> tiles`);
        if (!lines.length || e.owner !== 0) lines.push(d.blurb);
        let queue = '';
        if (e.owner === 0 && d.trains && e.done) {
          queue = '<div class="queue">' + [0, 1, 2, 3, 4].map(i => {
            const it = e.queue[i];
            if (!it) return '<div class="slot"></div>';
            const k = i === 0 ? Math.min(1, it.t / UNITS[it.type].time) : 0;
            if (it.unpaid) return `<button class="later" data-q="${i}" type="button" title="Repeating: paid for when its turn comes. Click to take it off"><img src="${iconFor('u', it.type)}" alt="${UNITS[it.type].name}"></button>`;
            return `<button data-q="${i}" type="button" title="Cancel (get it all back)"><img src="${iconFor('u', it.type)}" alt="${UNITS[it.type].name}"><i style="width:${k * 100}%"></i></button>`;
          }).join('') + '</div>';
        }
        html = `<div class="big"><img src="${iconFor('b', e.type)}" alt=""></div><div class="info"><h3>${d.name} ` +
          `${level > 1 ? `<span class="stars">${'★'.repeat(level - 1)}</span>` : ''}${who}</h3>${hpbar}` +
          `<div class="line"><b>${Math.ceil(e.hp)}</b> / ${max} health${level > 1 || e.owner === 0 ? ` · level <b>${level}</b>` : ''}</div>` +
          lines.map(l => `<div class="line">${l}</div>`).join('') + queue + '</div>';
      }
    } else if (s.length > 1) {
      html = '<div class="group">' + s.slice(0, 60).map(e => {
        const f = Math.max(0, e.hp / g.maxHp(e));
        return `<button data-id="${e.id}" type="button" title="${e.k === 'u' ? UNITS[e.type].name : BUILDS[e.type].name}"><img src="${iconFor(e.k, e.type)}" alt=""><i><b style="width:${f * 100}%;background:${f > 0.5 ? '#4ade80' : f > 0.25 ? '#facc15' : '#f87171'}"></b></i></button>`;
      }).join('') + '</div>';
    }
    if (html !== selSig) { box.innerHTML = html; selSig = html; }
  }
  $('sel').addEventListener('mousedown', e => {
    if (!g) return;
    const q = e.target.closest('[data-q]');
    if (q) { const b = selected()[0]; if (b) g.untrain(b, +q.dataset.q); renderSel(); return; }
    const one = e.target.closest('[data-id]');
    if (one) {
      const u = g.get(+one.dataset.id);
      if (!u) return;
      if (e.shiftKey) { ui.selSet.delete(u.id); refreshSoon(); }
      else select([u]);
    }
  });
  function rate(b, r) {
    const p = g.players[b.owner], d = BUILDS[b.type];
    if (g.pested(b)) return 0; // a mouse or cat in it
    let m = d.make[r] * LEVEL.make[b.level - 1] * (p.ai ? DIFF[g.diff].income : 1) * (p.techs.harvest ? 1.25 : 1);
    if (b.type === 'field' && p.techs.seeds) m *= 1.3;
    if (b.type === 'stand' && p.techs.haggle) m *= 1.3;
    return m;
  }

  // ---- the tutorial: five first steps at the start of your first game ----------------------------
  // g.coach is the step (null when there's none); the rival farms wait until it's done.
  const COACH = [
    { text: 'Build a cornfield: click the glowing cornfield button, then click a spot near your barn.', slot: 0,
      done: () => g.buildingsOf(0).some(b => b.type === 'field') },
    { text: 'Cornfields grow grain. Now build a farm stand, which sells grain for coins.', slot: 1,
      done: () => g.buildingsOf(0).some(b => b.type === 'stand') },
    { text: 'Click your Screech Owl, the grey owl with the yellow ring.', ring: () => g.unitsOf(0).find(u => u.type === 'screech'),
      done: () => selected().some(u => u.type === 'screech') },
    { text: 'Click somewhere dark on the map. Your owl flies there and you see what\'s around it.',
      start: () => { const u = g.unitsOf(0).find(u => u.type === 'screech'); coachFrom = u ? { x: u.x, y: u.y } : null; },
      done: () => { const u = g.unitsOf(0).find(u => u.type === 'screech'); return !u || !coachFrom || Math.hypot(u.x - coachFrom.x, u.y - coachFrom.y) > 6; } },
    { text: 'Last one: build a Tool Shed, where land units are trained.', slot: 4,
      done: () => g.buildingsOf(0).some(b => b.type === 'shed') },
  ];
  let coachFrom = null, coachShown = -1;
  function coach() {
    const box = $('coach');
    const hl = g && running && !ended && g.players[0].alive && g.players[0].homeless;
    box.classList.toggle('alarm', !!hl);
    if (hl && g.coach == null) { // your barn fell: how long you have to start a new one
      const c = bCost('barn', g.players[0]);
      $('coachStep').textContent = `Your barn fell · ${clock(Math.max(0, hl.until - g.time))} left`;
      $('coachText').textContent = `Press B and build a new one (${fmt(c.grain)} grain, ${fmt(c.coins)} coins), or your farm is out.`;
      box.classList.remove('hidden'); $('toasts').classList.add('low'); ui.coachRing = null;
      return;
    }
    if (!g || g.coach == null || !running || ended) {
      box.classList.add('hidden'); $('toasts').classList.remove('low'); ui.coachRing = null; coachShown = -1;
      return;
    }
    let step = COACH[g.coach];
    if (coachShown !== g.coach) { coachShown = g.coach; if (step.start) step.start(); cmdSig = ''; }
    if (step.done()) {
      g.coach++;
      if (g.coach >= COACH.length) {
        g.coach = null; settings.tutorial = false; store.set(SET_KEY, settings);
        toast('Now grow your farm and knock down the other barns. The ? at the top has the rest.', 'good');
        cmdSig = ''; coach();
        return;
      }
      step = COACH[g.coach];
      coachShown = g.coach; if (step.start) step.start(); cmdSig = '';
    }
    let text = step.text;
    if (step.slot != null && selKind() !== 'none' && !(selKind() === 'building' && selected()[0].type === 'barn')) text = (selKind() === 'units' ? 'Press Esc so nothing is selected. ' : 'Press Esc (or click empty ground) so nothing is selected. ') + text;
    $('coachStep').textContent = `Step ${g.coach + 1} of ${COACH.length}`;
    $('coachText').textContent = text;
    box.classList.remove('hidden'); $('toasts').classList.add('low');
    ui.coachRing = step.ring ? step.ring() : null;
  }

  // ---- the top bar ------------------------------------------------------------------------
  const shown = {};
  function setText(id, v) { if (shown[id] !== v) { shown[id] = v; $(id).textContent = v; } }
  function renderTop() {
    const p = g.players[0], r = { grain: 0, coins: 0, wisdom: 0 };
    for (const b of g.ents) if (b.k === 'b' && b.owner === 0 && b.done && !b.dead && BUILDS[b.type].make) for (const k in BUILDS[b.type].make) r[k] += rate(b, k);
    setText('rGrain', fmt(p.grain)); setText('rCoins', fmt(p.coins)); setText('rWisdom', fmt(p.wisdom));
    setText('rGrainRate', `+${r.grain.toFixed(1)}/s`); setText('rCoinsRate', `+${r.coins.toFixed(1)}/s`); setText('rWisdomRate', `+${r.wisdom.toFixed(2)}/s`);
    setText('rPop', `${g.popOf(0)}/${UNIT_CAP}`);
    setText('clock', clock(g.time));
    const can = !p.learning && TECHS.some(t => !p.techs[t.id] && (!techNeeds(t) || p.techs[techNeeds(t).id]) && p.wisdom >= t.cost);
    $('techDot').classList.toggle('hidden', !can);
    const f = p.learning ? p.learning.t / techTime(TECH[p.learning.id]) : 0;
    $('techBar').style.width = `${f * 100}%`;
    $('btnTech').title = p.learning ? `Tech tree (K): learning ${TECH[p.learning.id].name}, ${clock(g.learnLeft(p))} left` : 'Tech tree (K)';
  }

  // ---- tech tree --------------------------------------------------------------------------
  // redrawn only when something changes, so a click isn't lost; the time left is updated in place
  let techSig = '';
  function renderTech() {
    const p = g.players[0], L = p.learning;
    setText('techWis', `${fmt(p.wisdom)} wisdom`);
    const sig = TECHS.map(t => p.techs[t.id] ? 'h' : L && L.id === t.id ? 'l' : p.wisdom < t.cost ? 'p' : 'r').join('') + (L ? 1 : 0);
    if (sig !== techSig) {
      techSig = sig;
      $('techGrid').innerHTML = TECH_COLS.map((name, c) => `<div class="tech-col"><h4>${name}</h4>` +
        TECHS.filter(t => t.col === c).map(t => {
          const need = techNeeds(t), have = p.techs[t.id], now = L && L.id === t.id, locked = need && !p.techs[need.id], poor = p.wisdom < t.cost;
          const cls = have ? 'have' : now ? 'learning' : locked ? 'locked' : poor ? 'poor' : L ? 'busy' : 'ready';
          return `<button class="tech ${cls}" data-t="${t.id}" type="button"${now ? ' title="Click to stop learning it and get the wisdom back"' : ''}><b>${t.name}</b><span>${t.text}</span>` +
            `<em>${have ? 'Learned' : now ? '' : `${t.cost} wisdom, ${techTime(t)} seconds`}</em>${now ? '<i class="bar"><i></i></i>' : ''}</button>`;
        }).join('') + '</div>').join('');
    }
    const cur = $('techGrid').querySelector('.tech.learning');
    if (cur && L) {
      cur.querySelector('em').textContent = `Learning, ${clock(g.learnLeft(p))} left`;
      cur.querySelector('.bar i').style.width = `${L.t / techTime(TECH[L.id]) * 100}%`;
    }
  }
  $('techGrid').addEventListener('click', e => {
    const b = e.target.closest('[data-t]');
    if (!b || !g) return;
    const t = TECH[b.dataset.t], p = g.players[0], need = techNeeds(t);
    if (p.techs[t.id]) return;
    if (p.learning && p.learning.id === t.id) { if (confirm(`Stop learning ${t.name}? You get the wisdom back.`)) g.unlearn(0); }
    else if (p.learning) toast(`One at a time: ${TECH[p.learning.id].name} has ${clock(g.learnLeft(p))} left`, 'bad');
    else if (need && !p.techs[need.id]) toast(`Learn ${need.name} first`, 'bad');
    else if (!g.research(0, t.id)) toast(`Need ${Math.ceil(t.cost - p.wisdom)} more wisdom`, 'bad');
    renderTech(); cmdSig = ''; refreshSoon();
  });
  function openTech() { if (!g || !running) return; renderTech(); $('dlgTech').showModal(); }
  $('btnTech').addEventListener('click', openTech);

  // ---- settings -----------------------------------------------------------------------------
  function renderSettings() {
    $('setFog').checked = settings.fog; $('setEdge').checked = settings.edge; $('setTut').checked = settings.tutorial;
    for (const b of $('setSpeed').children) b.classList.toggle('on', +b.dataset.v === settings.speed);
  }
  $('btnSettings').addEventListener('click', () => { renderSettings(); $('dlgSettings').showModal(); });
  $('setFog').addEventListener('change', e => { settings.fog = e.target.checked; store.set(SET_KEY, settings); if (g) { g.fogOff = !settings.fog; g.updFog(); } });
  $('setEdge').addEventListener('change', e => { settings.edge = e.target.checked; store.set(SET_KEY, settings); });
  $('setTut').addEventListener('change', e => { settings.tutorial = e.target.checked; store.set(SET_KEY, settings); });
  $('setSpeed').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; settings.speed = +b.dataset.v; store.set(SET_KEY, settings); renderSettings(); });
  for (const d of [$('dlgSettings'), $('dlgTech')]) {
    d.addEventListener('click', e => { if (e.target === d || e.target.closest('.og-x, .og-done')) d.close(); });
  }

  // ---- cards: start, pause, end ----------------------------------------------------------------
  function showCard(id) {
    for (const c of ['cardStart', 'cardPause', 'cardEnd']) $(c).classList.toggle('hidden', c !== id);
    $('overlay').classList.toggle('hidden', !id);
  }
  function renderSetup() {
    for (const seg of document.querySelectorAll('#cardStart .seg')) for (const b of seg.children) b.classList.toggle('on', String(setup[seg.dataset.k]) === b.dataset.v);
  }
  document.querySelector('#cardStart .opts').addEventListener('click', e => {
    const b = e.target.closest('[data-v]'), seg = b && b.closest('.seg');
    if (!seg) return;
    setup[seg.dataset.k] = seg.dataset.k === 'ais' ? +b.dataset.v : b.dataset.v;
    store.set(SETUP_KEY, setup);
    renderSetup();
  });
  $('btnStart').addEventListener('click', () => newGame());
  $('btnResume').addEventListener('click', () => { if (g && running) { showCard(null); paused = false; } });
  $('btnUnpause').addEventListener('click', () => setPaused(false));
  $('btnNew').addEventListener('click', () => { paused = true; $('rowResume').classList.toggle('hidden', !(g && running && !ended)); renderSetup(); showCard('cardStart'); });
  $('btnAgain').addEventListener('click', () => { renderSetup(); $('rowResume').classList.add('hidden'); showCard('cardStart'); });
  $('btnLook').addEventListener('click', () => showCard(null));
  $('btnPause').addEventListener('click', () => { if (running && !ended) setPaused(!paused); });
  function setPaused(v) {
    if (!running || ended) return;
    paused = v;
    showCard(v ? 'cardPause' : null);
    if (v) saveGame();
  }
  window.ogPause = () => setPaused(true);

  function newGame() {
    g = new World({ size: setup.size, ais: setup.ais, diff: setup.diff });
    if (settings.tutorial) g.coach = 0;
    begin();
  }
  function begin() {
    g.fogOff = !settings.fog;
    g.buildGrid(); g.updFog();
    view.newWorld(g);
    view.cam.z = 1;
    const barn = g.get(g.players[0].barn);
    if (barn) view.centerOn(barn.tx + 2, barn.ty + 2, HUD);
    ui.selSet.clear(); ui.placing = null; ui.aim = null; ui.groups = {}; ui.alert = null; ui.marks = [];
    running = true; paused = false; ended = !!g.result;
    cmdSig = ''; selSig = '';
    showCard(null);
    if (!ended) saveGame();
  }
  function saveGame() {
    if (!g || !running || ended) return;
    store.set(GAME_KEY, g.save());
  }
  function endGame() {
    ended = true;
    store.del(GAME_KEY);
    const r = g.result;
    $('endTitle').textContent = r.win ? 'Your farm wins!' : 'Your barn fell';
    const fell = g.lastFell;
    $('endText').textContent = r.win
      ? `Every other barn is down, in ${clock(r.time)}.`
      : `${fell && fell.by > 0 ? TEAMS[fell.by].name + ' knocked it down' : 'It came down'} after ${clock(r.time)}.`;
    $('endStats').innerHTML = '<tr><th>Farm</th><th>Trained</th><th>Lost</th><th>Beat</th><th>Knocked down</th></tr>' +
      g.players.map((p, i) => `<tr><td style="color:${TEAMS[i].light}">${TEAMS[i].name}</td><td>${p.stats.made}</td><td>${p.stats.lost}</td><td>${p.stats.kills}</td><td>${p.stats.razed}</td></tr>`).join('');
    showCard('cardEnd');
  }

  // ---- what happened this frame ------------------------------------------------------------------
  let alertAt = -99;
  function events() {
    for (const ev of g.events) {
      if (ev.t === 'hit') {
        ui.alert = { x: ev.x, y: ev.y };
        const s = view.toScreen(ev.x, ev.y);
        const onScreen = s.x > 0 && s.y > 0 && s.x < view.w && s.y < view.h - HUD;
        if (g.time - alertAt > 15 && !onScreen) { toast('Your farm is under attack (Space to look)', 'bad'); view.pings.push({ x: ev.x, y: ev.y, t: 0 }); }
        if (!onScreen || g.time - alertAt > 15) alertAt = g.time;
      } else if (ev.t === 'barnDown') {
        if (ev.owner !== 0) toast(`${TEAMS[ev.owner].name}'s barn is down`, 'good');
        else { if (ui.placing && ui.placing.type !== 'barn') ui.placing = null; cmdSig = ''; }
      } else if (ev.t === 'fell') {
        g.lastFell = ev;
        if (ev.owner !== 0) toast(`${TEAMS[ev.owner].name} is out`, 'good');
      } else if (ev.t === 'pest') { // a mouse in your corn or a cat on your stand
        ui.alert = { x: ev.x, y: ev.y };
        view.pings.push({ x: ev.x, y: ev.y, t: 0 });
        toast(ev.kind === 'mouse' ? 'A mouse is eating your corn (Space to look)' : 'A cat is asleep on your farm stand (Space to look)', 'bad');
      } else if (ev.t === 'tile') {
        view.retile(ev.x, ev.y);
      } else if (ev.t === 'explored') {
        toast("There's nothing left to explore");
      } else if (ev.t === 'tech') {
        toast(`Learned ${TECH[ev.id].name}`, 'good');
      }
    }
    g.events.length = 0;
    if (g.result && !ended) endGame();
  }

  // ---- mouse -------------------------------------------------------------------------------
  const cv = $('view');
  const local = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  let lastClick = { t: 0, id: 0 };
  // a right-click, or Control-click (or Command-click) for a Mac without an easy right-click
  const isRight = e => e.button === 2 || (e.button === 0 && (e.ctrlKey || e.metaKey));
  let rightDown = false;
  cv.addEventListener('contextmenu', e => e.preventDefault());
  $('mini').addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('mousedown', e => {
    if (!g || !running) return;
    const m = local(e), w = view.toWorld(m.x, m.y);
    ui.mouse.x = m.x; ui.mouse.y = m.y; ui.mouse.in = true; ui.mouse.out = false;
    updatePlacing();
    if (e.button === 1) { ui.drag = { x: m.x, y: m.y, cx: view.cam.x, cy: view.cam.y }; e.preventDefault(); return; }
    if (isRight(e)) {
      rightDown = e.button === 0;
      if (ui.placing) { ui.placing = null; refreshSoon(); return; }
      if (ui.aim) { ui.aim = null; refreshSoon(); return; }
      orderAt(w.x, w.y, false);
      return;
    }
    if (e.button !== 0) return;
    if (ui.placing) {
      if (ui.placing.type === 'wall') { const d = BUILDS.wall; ui.placing.drag = { x: Math.floor(w.x - d.w / 2 + 0.5), y: Math.floor(w.y - d.h / 2 + 0.5) }; updatePlacing(); }
      else place(e.shiftKey);
      return;
    }
    if (ui.aim === 'amove') { orderAt(w.x, w.y, true); if (!e.shiftKey) ui.aim = null; refreshSoon(); return; }
    if (ui.aim === 'rally') { orderAt(w.x, w.y, false); ui.aim = null; refreshSoon(); return; }
    ui.box = { x0: m.x, y0: m.y, x1: m.x, y1: m.y, shift: e.shiftKey };
  });
  window.addEventListener('mousemove', e => {
    if (!g) return;
    const m = local(e);
    ui.mouse.x = m.x; ui.mouse.y = m.y; ui.mouse.out = false;
    if (ui.drag) { view.cam.x = ui.drag.cx - (m.x - ui.drag.x) / view.cam.z; view.cam.y = ui.drag.cy - (m.y - ui.drag.y) / view.cam.z; }
    if (ui.box) { ui.box.x1 = m.x; ui.box.y1 = m.y; }
    if (miniDrag) miniTo(e);
    updatePlacing();
  });
  cv.addEventListener('mouseenter', () => { ui.mouse.in = true; });
  cv.addEventListener('mouseleave', () => { ui.mouse.in = false; updatePlacing(); });
  document.addEventListener('mouseleave', () => { ui.mouse.out = true; });
  document.addEventListener('mouseenter', () => { ui.mouse.out = false; });
  window.addEventListener('mouseup', e => {
    if (!g) return;
    if (e.button === 1) { ui.drag = null; return; }
    if (e.button !== 0) return;
    miniDrag = false;
    if (rightDown) { rightDown = false; return; } // the end of a Control-click
    if (ui.placing && ui.placing.drag) { place(e.shiftKey); return; }
    const box = ui.box;
    if (!box) return;
    ui.box = null;
    const small = Math.abs(box.x1 - box.x0) < 6 && Math.abs(box.y1 - box.y0) < 6;
    if (small) {
      const w = view.toWorld(box.x0, box.y0), e2 = pick(w.x, w.y);
      const now = performance.now();
      // with your owls selected, a plain click on the ground or an enemy sends them there
      if (selKind() === 'units' && (!e2 || e2.owner !== 0)) { orderAt(w.x, w.y, false); lastClick = { t: now, id: 0 }; return; }
      if (e2 && lastClick.id === e2.id && now - lastClick.t < 350) { // double-click: all of that kind on screen
        const same = g.ents.filter(o => o.owner === e2.owner && o.type === e2.type && o.k === e2.k && !o.dead && g.shows(o) && onScreen(o));
        select(e2.owner === 0 ? same : [e2]);
      } else if (!e2) { if (!box.shift) select([]); }
      else if (box.shift && e2.k === 'u' && e2.owner === 0 && selKind() === 'units') {
        if (ui.selSet.has(e2.id)) { ui.selSet.delete(e2.id); refreshSoon(); } else select([e2], true);
      } else select([e2]);
      lastClick = { t: now, id: e2 ? e2.id : 0 };
      return;
    }
    const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1), y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
    const inBox = g.ents.filter(o => o.k === 'u' && o.owner === 0 && !o.dead && (() => {
      const s = view.toScreen(o.x, o.air ? o.y - 0.4 : o.y); return s.x >= x0 - 6 && s.x <= x1 + 6 && s.y >= y0 - 6 && s.y <= y1 + 6;
    })());
    if (inBox.length) select(box.shift && selKind() === 'units' ? inBox : inBox, box.shift && selKind() === 'units');
    else if (!box.shift) select([]);
  });
  function onScreen(o) {
    const s = view.toScreen(g.cx(o), g.cy(o));
    return s.x > -20 && s.y > -20 && s.x < view.w + 20 && s.y < view.h - HUD + 20;
  }
  // trackpads send small pixel steps (Chrome and Safari: wheelDeltaY is -3 x deltaY);
  // wheels send notches (wheelDeltaY in 120s, or deltaMode in lines)
  const wheel = { pad: null, at: -1e9 };
  const isPad = e => {
    if (e.deltaMode !== 0) return false;
    if (e.wheelDeltaY) return e.wheelDeltaY % 120 !== 0 && e.wheelDeltaY === -3 * e.deltaY;
    return Math.abs(e.deltaY) < 50;
  };
  cv.addEventListener('wheel', e => {
    if (!g) return;
    e.preventDefault();
    // a trackpad: two fingers move the map and a pinch (which comes with ctrlKey) zooms.
    // A mouse wheel zooms. Decided at the start of each gesture and kept until a pause.
    if (e.timeStamp - wheel.at > 250) wheel.pad = null;
    wheel.at = e.timeStamp;
    if (e.deltaX !== 0) wheel.pad = true; // wheels don't go sideways
    else if (wheel.pad == null && !e.ctrlKey) wheel.pad = isPad(e);
    if (wheel.pad && !e.ctrlKey) {
      view.cam.x += e.deltaX / view.cam.z; view.cam.y += e.deltaY / view.cam.z;
      view.clamp(HUD);
      return;
    }
    const m = local(e), before = view.toWorld(m.x, m.y);
    view.cam.z = Math.max(0.55, Math.min(1.6, view.cam.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
    view.cam.x = before.x * TS - m.x / view.cam.z; view.cam.y = before.y * TS - m.y / view.cam.z;
  }, { passive: false });

  // the small map: click or drag to look, right-click to send
  let miniDrag = false;
  function miniPoint(e) {
    const r = $('mini').getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * g.N, y: (e.clientY - r.top) / r.height * g.N };
  }
  function miniTo(e) { const p = miniPoint(e); view.centerOn(p.x, p.y, HUD); }
  $('mini').addEventListener('mousedown', e => {
    if (!g || !running) return;
    e.preventDefault();
    if (isRight(e)) { const p = miniPoint(e); orderAt(p.x, p.y, ui.aim === 'amove'); ui.aim = null; return; }
    if (e.button === 0) {
      if (ui.aim) { const p = miniPoint(e); orderAt(p.x, p.y, ui.aim === 'amove'); ui.aim = null; refreshSoon(); return; }
      miniDrag = true; miniTo(e);
    }
  });

  // ---- keys --------------------------------------------------------------------------------
  const blocked = () => !!document.querySelector('dialog[open]');
  // the game keeps going behind the tech tree; other dialogs pause it
  const stopped = () => !!document.querySelector('dialog[open]:not(#dlgTech)');
  let groupTap = { n: -1, t: 0 };
  window.addEventListener('keydown', e => {
    if (g && $('dlgTech').open && e.key.toLowerCase() === 'k') { $('dlgTech').close(); return; }
    if (!g || blocked()) return;
    const k = e.key.toLowerCase();
    if (k.startsWith('arrow')) { ui.keys[k] = true; e.preventDefault(); return; }
    if (!running || ended) return;
    if (k === 'p') { setPaused(!paused); return; }
    if (paused) return;
    if (k === 'a' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); select(g.unitsOf(0)); return; } // all your units
    // groups: Shift (or Ctrl) and a number saves the selected units, the number picks them again.
    // e.code, since Shift turns 1 into ! and so on
    const digit = (/^Digit([1-9])$/.exec(e.code) || /^Numpad([1-9])$/.exec(e.code) || [])[1];
    if (e.metaKey && !digit) return;
    if (digit) {
      e.preventDefault();
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        const ids = myUnits().map(u => u.id);
        if (!ids.length) { toast('Select some units first'); return; }
        ui.groups[digit] = ids; toast(`Group ${digit} saved (${ids.length} unit${ids.length > 1 ? 's' : ''})`); return;
      }
      const list = (ui.groups[digit] || []).map(id => g.get(id)).filter(u => u && !u.dead);
      if (!list.length) { toast(`Group ${digit} is empty. Select units and press Shift + ${digit}`); return; }
      select(list);
      const now = performance.now();
      if (groupTap.n === digit && now - groupTap.t < 400) view.centerOn(list.reduce((s, u) => s + u.x, 0) / list.length, list.reduce((s, u) => s + u.y, 0) / list.length, HUD);
      groupTap = { n: digit, t: now };
      return;
    }
    if (k === 'escape') {
      if (ui.placing) ui.placing = null; else if (ui.aim) ui.aim = null; else select([]);
      refreshSoon(); return;
    }
    if (k === 'k') { openTech(); return; }
    if (k === 'i' && !e.ctrlKey && !e.altKey) { // units standing around with nothing to do
      const idle = g.unitsOf(0).filter(u => u.order.t === 'idle' && !u.tgt);
      if (idle.length) select(idle); else toast('No idle units');
      return;
    }
    if (k === 'b' && !e.ctrlKey && !e.altKey) {
      const b = g.get(g.players[0].barn);
      if (b) { view.centerOn(b.tx + 2, b.ty + 2, HUD); select([b]); }
      else if (g.players[0].homeless) { if (g.cost(bCost('barn', g.players[0]), g.players[0])) select([]); startPlacing('barn'); renderCmds(); }
      return;
    }
    if (k === ' ') { e.preventDefault(); if (ui.alert) view.centerOn(ui.alert.x, ui.alert.y, HUD); return; }
    if (k === '+' || k === '=') { view.cam.z = Math.min(1.6, view.cam.z * 1.15); return; }
    if (k === '-') { view.cam.z = Math.max(0.55, view.cam.z / 1.15); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const s = slots().find(o => o && (o.key === k || (o.key === 'delete' && k === 'backspace')));
    if (s) { e.preventDefault(); s.act(); renderCmds(); return; }
    // a build key with something else selected: let go of it and start placing
    const type = BUILD_MENU.find(t => BUILD_KEYS[t] === k), p = g.players[0];
    if (type && p.alive) {
      e.preventDefault();
      if (g.cost(BUILDS[type].cost, p)) select([]);
      startPlacing(type); renderCmds();
    }
  });
  window.addEventListener('keyup', e => { const k = e.key.toLowerCase(); if (k.startsWith('arrow')) ui.keys[k] = false; });
  window.addEventListener('blur', () => { ui.keys = {}; ui.drag = null; });

  function pan(dt) {
    let dx = 0, dy = 0;
    if (ui.keys.arrowleft) dx--; if (ui.keys.arrowright) dx++;
    if (ui.keys.arrowup) dy--; if (ui.keys.arrowdown) dy++;
    if (settings.edge && running && !paused && !ended && !blocked() && !ui.mouse.out && document.hasFocus()) {
      const r = $('stage').getBoundingClientRect(), mx = ui.mouse.x, my = ui.mouse.y, E = 12;
      if (mx >= 0 && mx <= r.width && my >= 0 && my <= r.height) {
        if (mx < E) dx--; else if (mx > r.width - E) dx++;
        if (my < E) dy--; else if (my > r.height - E) dy++;
      }
    }
    if (dx || dy) { view.cam.x += dx * 900 * dt / view.cam.z; view.cam.y += dy * 900 * dt / view.cam.z; }
    view.clamp(HUD);
  }

  // ---- the loop -------------------------------------------------------------------------------
  let refreshAt = 0, miniAt = 0, last = performance.now(), acc = 0, saveAt = 0;
  function refreshSoon() { refreshAt = 0; }
  function frame(now) {
    const real = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (g) {
      pan(real);
      if (running && !paused && !stopped() && $('overlay').classList.contains('hidden')) {
        acc += real * settings.speed;
        const STEP = 1 / 30;
        let n = 0;
        while (acc >= STEP && n < 6) { g.update(STEP); acc -= STEP; n++; }
        if (n === 6) acc = 0;
        events();
        saveAt += real;
        if (saveAt > 15) { saveAt = 0; saveGame(); }
      }
      // drop dead things from the selection
      for (const id of ui.selSet) if (!g.get(id)) { ui.selSet.delete(id); refreshAt = 0; }
      for (const m of ui.marks) m.t += real;
      ui.marks = ui.marks.filter(m => m.t < 0.6);
      for (const p of view.pings) p.t += real;
      view.pings = view.pings.filter(p => p.t < 2);
      cv.classList.toggle('aim', !!ui.aim);
      view.draw(ui, now / 1000);
      if (now - miniAt > 100) { miniAt = now; view.drawMini(ui); }
      if (now - refreshAt > 200) { refreshAt = now; coach(); renderTop(); renderSel(); renderCmds(); if (tipFor !== null) showTip(tipFor); if ($('dlgTech').open) renderTech(); }
    }
    requestAnimationFrame(frame);
  }

  // ---- start up ----------------------------------------------------------------------------------
  window.addEventListener('resize', () => { view.resize(); placePanels(); });

  // ---- the map and the buttons: drag one out by its grip and it floats where it's put --------
  // (kept as a share of the room around it, so it stays put when the window changes size)
  const stage = $('stage'), hudEl = $('hud');
  settings.panels = settings.panels || {};
  function dock(el) {
    el.classList.remove('float'); el.style.left = el.style.top = '';
    if (el.dataset.p === 'mini') hudEl.insertBefore(el, $('sel')); else hudEl.appendChild(el);
    delete settings.panels[el.dataset.p];
  }
  function floatAt(el, x, y) {
    if (el.parentNode !== stage) { stage.appendChild(el); el.classList.add('float'); }
    const W = stage.clientWidth - el.offsetWidth, H = stage.clientHeight - el.offsetHeight;
    x = Math.max(0, Math.min(W, x)); y = Math.max(0, Math.min(H, y));
    el.style.left = `${x}px`; el.style.top = `${y}px`;
    settings.panels[el.dataset.p] = { fx: W > 0 ? x / W : 0, fy: H > 0 ? y / H : 0 };
  }
  function placePanels() {
    for (const el of [$('pMini'), $('pCmds')]) {
      const at = settings.panels[el.dataset.p];
      if (!at) continue;
      if (el.parentNode !== stage) { stage.appendChild(el); el.classList.add('float'); }
      floatAt(el, at.fx * (stage.clientWidth - el.offsetWidth), at.fy * (stage.clientHeight - el.offsetHeight));
    }
  }
  for (const el of [$('pMini'), $('pCmds')]) {
    const grip = el.querySelector('.grip');
    let off = null;
    grip.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      const r = el.getBoundingClientRect(), s = stage.getBoundingClientRect();
      off = { x: e.clientX - r.left, y: e.clientY - r.top };
      floatAt(el, r.left - s.left, r.top - s.top);
      el.classList.add('moving');
      grip.setPointerCapture(e.pointerId);
    });
    grip.addEventListener('pointermove', e => {
      if (!off) return;
      const s = stage.getBoundingClientRect();
      floatAt(el, e.clientX - s.left - off.x, e.clientY - s.top - off.y);
      if (tipFor !== null) placeTip();
    });
    const drop = () => { if (!off) return; off = null; el.classList.remove('moving'); store.set(SET_KEY, settings); };
    grip.addEventListener('pointerup', drop);
    grip.addEventListener('pointercancel', drop);
    grip.addEventListener('dblclick', () => { dock(el); store.set(SET_KEY, settings); view.resize(); });
  }
  $('setDock').addEventListener('click', () => { dock($('pMini')); dock($('pCmds')); store.set(SET_KEY, settings); view.resize(); });
  placePanels();
  document.addEventListener('visibilitychange', () => { if (document.hidden) { saveGame(); if (running && !ended && !paused) setPaused(true); } });
  window.addEventListener('pagehide', saveGame);
  renderSetup();
  const saved = store.get(GAME_KEY, null);
  let resumed = false;
  if (saved && saved.v === 1) {
    try { g = new World(null, saved); begin(); setPaused(true); resumed = true; } catch (err) { console.warn('Barnstorm: saved game did not load', err); store.del(GAME_KEY); }
  }
  if (!resumed) {
    // a farm to look at behind the start card
    g = new World({ size: setup.size, ais: setup.ais, diff: setup.diff });
    g.fogOff = true; g.buildGrid(); g.updFog();
    view.newWorld(g);
    view.centerOn(g.N / 2, g.N / 2, HUD);
    view.cam.z = 0.7;
    showCard('cardStart');
  }
  window.barnstorm = { get g() { return g; }, view, ui, settings };
  requestAnimationFrame(frame);
})();
