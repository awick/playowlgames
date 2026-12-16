'use strict';
// Owlet Parade: steer a mother owl around the farm at night. Every mouse she
// catches adds an owlet to the line behind her, and barn cats come for the
// back of the line. Drawn with Owl Defense's art (../defense/js/data.js and
// render.js); the field is in Owl Defense's world units, CELL (20) per grid
// cell, scaled to fit the screen. Farm things sit on the grid; everything else
// moves freely.
//
// The game is played in nights of about a minute. The parade carries over from
// night to night, so a long one is worth more and is harder to keep.
(() => {
  const $ = s => document.querySelector(s);
  const DPR = () => Math.min(window.devicePixelRatio || 1, 2.5);
  const BEST_KEY = 'owlparade.best2', MUTE_KEY = 'owlparade.muted';
  // The first time each of these turns up on a device, the game pauses to explain it.
  const FIRSTS = {
    cat: ['A barn cat!', "Cats are bad news: this one is after your owlets. Run into it to chase it off. If it grabs an owlet it runs for the fence with it, and the owlets behind scatter: touch them to scoop them back up before they wander home. Catch up with a cat carrying an owlet and it drops it."],
    gold: ['A golden mouse!', "It's quicker than the others and only stays for a few seconds, but it's worth 5 times as much and adds two owlets to the parade. Catch it if you can."],
    feather: ['A golden feather!', "It wins back a life. It only turns up while you're missing one, and it blows away after 8 seconds, so go and get it."],
    rat: ['The Big Rat!', "A boss. It runs from her, and gets faster every time she catches it. Catch it 3 times before dawn for a big bonus and a life back. Each catch adds two owlets. Cats still come, too."],
    beetle: ['The Stag Beetle!', "A boss. It runs from her, and gets faster every time she catches it. Catch it 4 times before dawn for a big bonus and a life back. Each catch adds two owlets."],
  };
  const U = CELL;
  const MOM = { r: 12, shape: 'owlet' }, MOM_COLOR = '#8f5f36';
  const KID = { r: 7, shape: 'owlet' }, KID_COLORS = ['#d3a676', '#c9915e', '#dcb58a'];
  const MOUSE = ENEMIES.runner, GOLD = '#facc15';
  const SPARKS = ['#f472b6', '#67e8f9', '#facc15', '#fde68a'];
  const LIVES = 3;
  const MOM_R = 10, KID_R = 6.5;   // for touching things, in world units
  const SPACING = 14;              // owlets follow her path this far apart
  const TURN = 6.5;                // how fast she turns, radians a second
  const speedFor = n => Math.min(165, 115 + n * 1.0); // she speeds up as the parade grows
  const NIGHT_SECS = n => n === 1 ? 50 : 60;
  const MOUSE_SPEED = { flee: 83, gold: 108, dash: 158, wander: 27 }; // world units a second
  const STREAK_SECS = 3;           // catches this close together build a streak
  const STRAY_SECS = 6;            // scattered owlets wait this long to be scooped up
  const FEATHER_EVERY = 22;        // seconds between golden feathers while a life is missing
  const isBossNight = n => n % 3 === 0;
  const BOSSES = [
    { key: 'rat', name: 'The Big Rat', def: ENEMIES.runner, color: '#6f6259', scale: 2.3, hp: 3, speed: [100, 115, 130] },
    { key: 'beetle', name: 'The Stag Beetle', def: ENEMIES.swarm, color: '#6d4fb0', scale: 3, hp: 4, speed: [105, 118, 130, 142] },
  ];
  const bossFor = n => BOSSES[(n / 3 - 1) % BOSSES.length];
  const NEW_ON = { 2: 'Hay bales tonight.', 3: 'Trees, and a boss!', 4: 'Scarecrows!', 5: 'A silo.', 6: 'The barn, and another boss.' };

  const canvas = $('#board'), ctx = canvas.getContext('2d'), stage = $('#stage');
  const RULES = $('#ovText').textContent; // shown again on the pause card
  // The checkbox on the card turns these off (and back on), remembered per device.
  let tipsOn = true;
  try { tipsOn = localStorage.getItem('owlparade.tips') !== 'off'; } catch (e) { /* storage blocked */ }
  $('#optTips').checked = tipsOn;
  $('#optTips').addEventListener('change', () => {
    tipsOn = $('#optTips').checked;
    try { localStorage.setItem('owlparade.tips', tipsOn ? 'on' : 'off'); } catch (e) { /* storage blocked */ }
  });
  function firstTime(what) {
    if (!tipsOn) return;
    const key = `owlparade.seen.${what}`;
    try { if (localStorage.getItem(key) === '1') return; localStorage.setItem(key, '1'); } catch (e) { return; }
    mode = 'pause'; touching = false; input.x = null; input.keys.clear();
    showOverlay(FIRSTS[what][0], FIRSTS[what][1], '', 'Got it');
  }
  let cols = 0, rows = 0, cellPx = 24, FW = 0, FH = 0;
  let best = 0;
  try { best = Number(localStorage.getItem(BEST_KEY)) || 0; } catch (e) { /* storage blocked */ }
  let run = null;        // { night, score, lives, longest }
  let g = null;          // the current night
  let mode = 'start';    // start | play | dawn | pause | over
  let time = 0;
  const parts = [], texts = [];

  // ---- sound ------------------------------------------------------------------
  const sfx = (() => {
    const VOLUME = 2.2;
    let ac = null, master = null, muted = false, last = {};
    try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* blocked */ }
    const audio = () => {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ac = new AC(); master = ac.createGain(); master.gain.value = VOLUME;
        const lim = ac.createDynamicsCompressor();
        lim.threshold.value = -12; lim.knee.value = 8; lim.ratio.value = 8; lim.attack.value = 0.003; lim.release.value = 0.2;
        master.connect(lim); lim.connect(ac.destination);
      }
      if (ac.state === 'suspended') ac.resume();
      return ac;
    };
    const ok = (name, gap) => { const t = performance.now(); if (muted || t - (last[name] || 0) < gap * 1000 || !audio()) return false; last[name] = t; return true; };
    function tone(f, { f2 = f, type = 'sine', at = 0, dur = 0.15, vol = 0.2, attack = 0.005 } = {}) {
      const t = ac.currentTime + at, o = ac.createOscillator(), gn = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
      gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(vol, t + attack); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(gn); gn.connect(master); o.start(t); o.stop(t + dur + 0.05);
    }
    function noise({ at = 0, dur = 0.2, vol = 0.2, f = 1200, f2 = f, q = 1 } = {}) {
      const t = ac.currentTime + at, n = Math.ceil(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource(), bp = ac.createBiquadFilter(), gn = ac.createGain();
      src.buffer = buf; bp.type = 'bandpass'; bp.Q.value = q;
      bp.frequency.setValueAtTime(f, t); bp.frequency.exponentialRampToValueAtTime(Math.max(40, f2), t + dur);
      gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(vol, t + 0.02); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp); bp.connect(gn); gn.connect(master); src.start(t);
    }
    return {
      get muted() { return muted; },
      setMuted(m) { muted = m; try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) { /* blocked */ } },
      unlock() { if (!muted) audio(); },
      catch(streak) { if (!ok('catch', 0.05)) return; const f = 900 * Math.pow(1.06, Math.min(streak, 10)); tone(f, { f2: f * 1.5, dur: 0.09, vol: 0.09 }); tone(f * 1.5, { f2: f * 1.9, at: 0.07, dur: 0.1, vol: 0.07 }); },
      scoop() { if (!ok('scoop', 0.06)) return; tone(1300, { f2: 1800, dur: 0.08, vol: 0.07 }); },
      catIn() { if (!ok('catIn', 0.5)) return; tone(520, { f2: 760, dur: 0.18, vol: 0.06, type: 'triangle', attack: 0.03 }); tone(760, { f2: 470, at: 0.18, dur: 0.3, vol: 0.06, type: 'triangle' }); },
      grab() { if (!ok('grab', 0.2)) return; noise({ dur: 0.3, vol: 0.18, f: 3000, f2: 1800, q: 0.8 }); tone(1500, { f2: 900, at: 0.05, dur: 0.25, vol: 0.05 }); },
      shoo() { if (!ok('shoo', 0.15)) return; noise({ dur: 0.25, vol: 0.14, f: 600, f2: 2400, q: 1.2 }); },
      crash() { if (!ok('crash', 0.3)) return; tone(160, { f2: 60, dur: 0.3, vol: 0.25, type: 'triangle' }); noise({ dur: 0.15, vol: 0.15, f: 500, f2: 200 }); },
      tangle() { if (!ok('tangle', 0.3)) return; tone(600, { f2: 300, dur: 0.25, vol: 0.08, type: 'triangle' }); },
      life() { [659, 784, 988, 1319].forEach((f, i) => { if (!muted && audio()) tone(f, { at: i * 0.07, dur: 0.3, vol: 0.09, type: 'triangle' }); }); },
      dawn() { if (!ok('dawn', 1)) return; [523, 659, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.1, dur: 0.45, vol: 0.08, type: 'triangle' })); },
      boss() { if (!ok('boss', 0.1)) return; tone(220, { f2: 330, dur: 0.2, vol: 0.12, type: 'square' }); },
      over() { if (!ok('over', 1)) return; [392, 330, 262].forEach((f, i) => tone(f, { at: i * 0.22, dur: 0.4, vol: 0.12, type: 'triangle' })); },
    };
  })();
  function updateMuteBtn() {
    const b = $('#btnMute');
    b.classList.toggle('muted', sfx.muted);
    b.setAttribute('aria-label', sfx.muted ? 'Unmute sound' : 'Mute sound');
  }

  // ---- field size ---------------------------------------------------------------
  function room() { const r = stage.getBoundingClientRect(); return { w: Math.max(100, r.width - 20), h: Math.max(100, r.height - 20) }; }
  // Pick a grid that fills the screen with cells of a comfortable size.
  function pickGrid() {
    const { w, h } = room();
    const c = Math.max(18, Math.min(34, Math.floor(Math.min(w, h) / 15)));
    cols = Math.max(12, Math.min(40, Math.floor(w / c)));
    rows = Math.max(12, Math.min(30, Math.floor(h / c)));
    FW = cols * U; FH = rows * U;
  }
  // Size the canvas for the current grid (the grid never changes during a run).
  function fit() {
    const { w, h } = room(), d = DPR();
    cellPx = Math.max(8, Math.floor(Math.min(w / cols, h / rows)));
    canvas.style.width = `${cols * cellPx}px`; canvas.style.height = `${rows * cellPx}px`;
    canvas.width = Math.round(cols * cellPx * d); canvas.height = Math.round(rows * cellPx * d);
  }

  // ---- fields -------------------------------------------------------------------
  // Farm things for a night, scaled to the size of the field.
  function obstacleKinds(night) {
    const n = night - 1, area = cols * rows / 440;
    const k = x => Math.round(x * area);
    return [
      ['barn', 4, 3, night >= 6 ? 1 : 0],
      ['silo', 2, 3, night >= 5 ? Math.min(2, night - 4) : 0],
      ['scarecrow', 2, 2, k(Math.min(4, Math.max(0, n - 2)))],
      ['tree', 2, 2, k(Math.min(6, Math.max(0, n - 1)))],
      ['hay', 1, 1, k(Math.min(10, 2 * n))],
    ];
  }
  // Lay out a field: farm things a cell apart, clear of the edges and her
  // starting lane, with every open cell reachable.
  function layField(night, start) {
    for (let tries = 0; tries < 80; tries++) {
      const scale = tries < 60 ? 1 : 0.5;
      const obs = [], grid = new Uint8Array(cols * rows);
      const clear = (x, y, w, h) => {
        if (x < 1 || y < 1 || x + w > cols - 1 || y + h > rows - 1) return false;
        for (let yy = y - 1; yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) {
          if (xx >= 0 && yy >= 0 && xx < cols && yy < rows && grid[yy * cols + xx]) return false;
          if (Math.abs(yy - start.y) <= 1 && xx <= start.x + 6) return false;
        }
        return true;
      };
      for (const [kind, w, h, count] of obstacleKinds(night)) {
        for (let i = 0; i < Math.round(count * scale); i++) {
          for (let a = 0; a < 60; a++) {
            const x = 1 + Math.floor(Math.random() * (cols - w - 1)), y = 1 + Math.floor(Math.random() * (rows - h - 1));
            if (!clear(x, y, w, h)) continue;
            obs.push({ kind, x, y, w, h });
            for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) grid[yy * cols + xx] = 1;
            break;
          }
        }
      }
      if (allReachable(grid, start)) return obs;
    }
    return [];
  }
  function allReachable(grid, start) {
    const seen = new Uint8Array(cols * rows), stack = [start.y * cols + start.x];
    seen[stack[0]] = 1;
    let n = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % cols, y = (i / cols) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, j = ny * cols + nx;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || seen[j] || grid[j]) continue;
        seen[j] = 1; n++; stack.push(j);
      }
    }
    let open = 0;
    for (let i = 0; i < grid.length; i++) if (!grid[i]) open++;
    return n === open;
  }
  // The solid part of a farm thing, in world units (a little inside its cells,
  // since the drawings don't fill them).
  const INSET = { hay: 3, tree: 4, scarecrow: 9, silo: 5, barn: 3 };
  const solid = o => { const i = INSET[o.kind] || 3; return { x0: o.x * U + i, y0: o.y * U + i, x1: (o.x + o.w) * U - i, y1: (o.y + o.h) * U - i }; };
  // How far a circle overlaps a box, and which way pushes it out.
  function hitBox(x, y, r, b) {
    const cx = Math.max(b.x0, Math.min(b.x1, x)), cy = Math.max(b.y0, Math.min(b.y1, y));
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
    if (d >= r) return null;
    if (d > 0.001) return { nx: dx / d, ny: dy / d, depth: r - d };
    // centre inside: push out the nearest side
    const opts = [[x - b.x0, -1, 0], [b.x1 - x, 1, 0], [y - b.y0, 0, -1], [b.y1 - y, 0, 1]].sort((a, c) => a[0] - c[0])[0];
    return { nx: opts[1], ny: opts[2], depth: r + opts[0] };
  }
  function hitFarm(x, y, r) {
    for (const o of g.obs) { const h = hitBox(x, y, r, o.box); if (h) return h; }
    return null;
  }
  // Keep a moving thing on the field and out of the farm things; returns true if it bumped.
  function keepOut(m, r) {
    let bumped = false;
    if (m.x < r) { m.x = r; m.vx = Math.abs(m.vx); bumped = true; }
    if (m.x > FW - r) { m.x = FW - r; m.vx = -Math.abs(m.vx); bumped = true; }
    if (m.y < r) { m.y = r; m.vy = Math.abs(m.vy); bumped = true; }
    if (m.y > FH - r) { m.y = FH - r; m.vy = -Math.abs(m.vy); bumped = true; }
    for (let k = 0; k < 3; k++) {
      const h = hitFarm(m.x, m.y, r);
      if (!h) break;
      m.x += h.nx * h.depth; m.y += h.ny * h.depth;
      const vn = m.vx * h.nx + m.vy * h.ny;
      if (vn < 0) { m.vx -= 2 * vn * h.nx; m.vy -= 2 * vn * h.ny; }
      bumped = true;
    }
    return bumped;
  }
  function freeSpot(minFromMom = 110, r = 10) {
    for (let a = 0; a < 200; a++) {
      const x = r + 4 + Math.random() * (FW - 2 * r - 8), y = r + 4 + Math.random() * (FH - 2 * r - 8);
      if (hitFarm(x, y, r + 4)) continue;
      if (g.mom && Math.hypot(x - g.mom.x, y - g.mom.y) < minFromMom && a < 150) continue;
      return { x, y };
    }
    return { x: FW / 2, y: FH / 2 };
  }

  // ---- runs and nights ------------------------------------------------------------
  function newRun() {
    pickGrid(); fit();
    run = { night: 1, score: 0, lives: LIVES, longest: 0 };
    startNight(1, 0);
  }
  // A new field. The parade (n owlets) comes along, lined up behind her.
  function startNight(night, n) {
    run.night = night;
    const sx = 3.5 * U, sy = (Math.floor(rows / 2) + 0.5) * U;
    const obs = layField(night, { x: 3, y: Math.floor(rows / 2) });
    for (const o of obs) o.box = solid(o);
    g = {
      obs, n, mom: null, path: [], dist: 0, mice: [], cats: [], strays: [], item: null, boss: null, gaps: [],
      t: 0, len: NIGHT_SECS(night), streak: 0, lastCatch: -9, invUntil: 0, stunUntil: 0, shake: 0,
      nextCat: night === 1 ? 14 : 6 + Math.random() * 4, nextFeather: FEATHER_EVERY, mouseDue: [], caught: 0,
    };
    g.mom = { x: sx, y: sy, a: 0, vx: 0, vy: 0 };
    // a straight path behind her, so the owlets start in a line
    const back = (n + 4) * SPACING;
    for (let d = 0; d <= back; d += 4) g.path.push({ x: sx - back + d, y: sy, d });
    g.dist = back;
    for (let i = 0; i < (night >= 3 ? 4 : 3); i++) addMouse(false);
    if (isBossNight(night)) {
      const t = bossFor(night), at = freeSpot(200, 16);
      g.boss = { type: t, x: at.x, y: at.y, vx: 0, vy: 0, hp: t.hp, flash: 0, face: Math.PI, wander: Math.random() * 6 };
    }
    if (g.boss && mode === 'play') firstTime(g.boss.type.key);
    g.invUntil = time + 1.5;
    parts.length = 0; texts.length = 0;
    banner(isBossNight(night) ? `Night ${night}: ${bossFor(night).name}!` : `Night ${night}`, isBossNight(night) ? `Catch it ${bossFor(night).hp} times` : (NEW_ON[night] || ''));
    updateHud();
  }
  function addMouse(fresh = true) {
    const at = freeSpot(fresh ? 130 : 90, 8);
    const gold = fresh && Math.random() < 0.12;
    g.mice.push({ x: at.x, y: at.y, vx: 0, vy: 0, a: Math.random() * 6, gold, born: time, until: gold ? time + 9 : Infinity, dash: 0, nextDash: time + 1 + Math.random() * 3 });
    if (gold && mode === 'play') firstTime('gold');
  }
  let bannerMsg = null;
  function banner(title, sub) { bannerMsg = { title, sub, at: time }; }

  // ---- her path and the owlets ----------------------------------------------------
  // The owlets walk exactly where she walked: owlet i is (i + 1) spacings back along her path.
  function pointBack(back) {
    const p = g.path, target = g.dist - back;
    if (target <= p[0].d) return { x: p[0].x, y: p[0].y };
    let lo = 1, hi = p.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (p[mid].d < target) lo = mid + 1; else hi = mid; }
    const a = p[lo - 1], b = p[lo], k = (target - a.d) / Math.max(0.001, b.d - a.d);
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  }
  const owletAt = i => pointBack((i + 1) * SPACING);
  function recordPath() {
    const m = g.mom, last = g.path[g.path.length - 1], d = Math.hypot(m.x - last.x, m.y - last.y);
    if (d < 1.5) return;
    g.dist += d;
    g.path.push({ x: m.x, y: m.y, d: g.dist });
    const keep = g.dist - (g.n + 8) * SPACING;
    let cut = 0;
    while (cut < g.path.length - 2 && g.path[cut + 1].d < keep) cut++;
    if (cut > 30) g.path.splice(0, cut);
  }
  // Owlets from index i back leave the line and wander; she can scoop them up.
  function scatterFrom(i, kick = 60) {
    for (let j = i; j < g.n; j++) {
      const p = owletAt(j), a = Math.random() * Math.PI * 2;
      g.strays.push({ x: p.x, y: p.y, vx: Math.cos(a) * kick, vy: Math.sin(a) * kick, until: time + STRAY_SECS + Math.random() * 0.8, color: KID_COLORS[j % 3], wob: Math.random() * 6, free: time + 0.5 });
    }
    g.n = Math.min(g.n, i);
  }

  // ---- update -----------------------------------------------------------------------
  const input = { x: null, y: null, keys: new Set() };
  function steer(dt) {
    const m = g.mom;
    let want = null;
    const kx = (input.keys.has('right') ? 1 : 0) - (input.keys.has('left') ? 1 : 0);
    const ky = (input.keys.has('down') ? 1 : 0) - (input.keys.has('up') ? 1 : 0);
    if (kx || ky) want = Math.atan2(ky, kx);
    else if (input.x != null && Math.hypot(input.x - m.x, input.y - m.y) > 10) want = Math.atan2(input.y - m.y, input.x - m.x);
    if (want != null) {
      let d = want - m.a;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      m.a += Math.max(-TURN * dt, Math.min(TURN * dt, d));
    }
  }
  function update(dt) {
    g.t += dt;
    const m = g.mom, stunned = time < g.stunUntil;
    // her
    if (!stunned) steer(dt);
    const sp = stunned ? 0 : speedFor(g.n);
    m.vx = Math.cos(m.a) * sp; m.vy = Math.sin(m.a) * sp;
    m.x += m.vx * dt; m.y += m.vy * dt;
    // the fence turns her back in (no harm)
    if (m.x < MOM_R || m.x > FW - MOM_R) { m.x = Math.max(MOM_R, Math.min(FW - MOM_R, m.x)); m.a = Math.PI - m.a; }
    if (m.y < MOM_R || m.y > FH - MOM_R) { m.y = Math.max(MOM_R, Math.min(FH - MOM_R, m.y)); m.a = -m.a; }
    // a farm thing knocks her down: a life, and the parade scatters
    const hit = hitFarm(m.x, m.y, MOM_R);
    if (hit) {
      m.x += hit.nx * hit.depth; m.y += hit.ny * hit.depth;
      if (time > g.invUntil) crash(hit);
      else m.a = Math.atan2(hit.ny, hit.nx);
    }
    recordPath();
    // bumping into her own parade breaks it there
    if (time > g.invUntil) {
      for (let i = 4; i < g.n; i++) {
        const p = owletAt(i);
        if (Math.hypot(p.x - m.x, p.y - m.y) < MOM_R + KID_R - 5) {
          scatterFrom(i, 55);
          g.invUntil = time + 0.8;
          floatText(m.x, m.y - 18, 'tangled!', '#fda4af', 11);
          sfx.tangle();
          break;
        }
      }
    }
    updateMice(dt);
    updateStrays(dt);
    updateCats(dt);
    updateBoss(dt);
    updateItem(dt);
    if (g.streak && time - g.lastCatch > STREAK_SECS) g.streak = 0;
    run.longest = Math.max(run.longest, g.n);
    // dawn
    if (g.t >= g.len && mode === 'play') dawn();
    updateHud();
  }
  function crash(hit) {
    const m = g.mom;
    run.lives--;
    sfx.crash();
    feathers(m.x, m.y, 12);
    g.shake = 0.35;
    scatterFrom(0, 70);
    g.streak = 0;
    g.stunUntil = time + 0.6; g.invUntil = time + 2.2;
    m.a = Math.atan2(hit.ny, hit.nx);
    floatText(m.x, m.y - 20, 'bonk!', '#fb7185', 13);
    if (run.lives <= 0) gameOver();
  }
  function updateMice(dt) {
    const m = g.mom;
    for (const q of g.mice) {
      const d = Math.hypot(q.x - m.x, q.y - m.y), flee = d < (q.gold ? 120 : 85);
      if (time > q.nextDash) { q.dash = time + 0.28; q.nextDash = time + 1.5 + Math.random() * 3; q.dashA = (flee ? Math.atan2(q.y - m.y, q.x - m.x) : q.a) + (Math.random() < 0.5 ? -1.3 : 1.3); }
      let a, sp;
      if (time < q.dash) { a = q.dashA; sp = MOUSE_SPEED.dash; }
      else if (flee) { a = Math.atan2(q.y - m.y, q.x - m.x) + Math.sin(time * 3 + q.born) * 0.5; sp = q.gold ? MOUSE_SPEED.gold : MOUSE_SPEED.flee; }
      else { q.a += (Math.random() - 0.5) * 4 * dt; a = q.a; sp = MOUSE_SPEED.wander; }
      q.vx += (Math.cos(a) * sp - q.vx) * Math.min(1, dt * 8);
      q.vy += (Math.sin(a) * sp - q.vy) * Math.min(1, dt * 8);
      q.x += q.vx * dt; q.y += q.vy * dt;
      if (keepOut(q, 6)) q.a = Math.atan2(q.vy, q.vx);
      if (d < MOM_R + 7) catchMouse(q);
    }
    for (let i = g.mice.length - 1; i >= 0; i--) {
      const q = g.mice[i];
      if (q.caught) { g.mice.splice(i, 1); g.mouseDue.push(time + 0.6); }
      else if (time > q.until) { burst(q.x, q.y, 8, ['#a16207', GOLD], 40); g.mice.splice(i, 1); g.mouseDue.push(time + 0.6); }
    }
    for (let i = g.mouseDue.length - 1; i >= 0; i--) if (time > g.mouseDue[i]) { g.mouseDue.splice(i, 1); addMouse(true); }
  }
  // A mouse is worth more the longer the parade, and more again in a streak.
  const streakMult = () => 1 + 0.5 * Math.min(6, Math.max(0, g.streak - 1));
  function catchMouse(q) {
    q.caught = true;
    g.streak = time - g.lastCatch < STREAK_SECS ? g.streak + 1 : 1;
    g.lastCatch = time; g.caught++;
    const base = 10 * run.night * (1 + g.n / 10) * (q.gold ? 5 : 1);
    const pts = Math.round(base * streakMult());
    run.score += pts;
    g.n += q.gold ? 2 : 1;
    burst(q.x, q.y, q.gold ? 22 : 10, q.gold ? SPARKS : ['#e8b4c4', '#ffffff', '#b9aa9b'], 70);
    floatText(q.x, q.y - 8, g.streak > 1 ? `+${pts} ×${streakMult()}` : `+${pts}`, q.gold ? '#fde047' : '#ffffff', q.gold ? 13 : 11);
    sfx.catch(g.streak);
  }
  function updateStrays(dt) {
    const m = g.mom;
    for (const s of g.strays) {
      s.wob += dt * 2;
      if (time > (s.free || 0)) { // after the first scramble they toddle about
        s.vx += (Math.cos(s.wob) * 22 - s.vx) * Math.min(1, dt * 2);
        s.vy += (Math.sin(s.wob * 0.7) * 22 - s.vy) * Math.min(1, dt * 2);
      }
      s.x += s.vx * dt; s.y += s.vy * dt;
      keepOut(s, 6);
      if (!s.gone && time > (s.free || 0) && Math.hypot(s.x - m.x, s.y - m.y) < MOM_R + KID_R + 5) {
        s.gone = true; g.n++; run.score += 5 * run.night;
        // scoops close together share one label
        if (g.scoopText && time - g.scoopAt < 0.6 && g.scoopText.life > 0) { g.scoopText.count++; g.scoopText.text = `scooped ×${g.scoopText.count}`; g.scoopText.life = g.scoopText.max; }
        else { floatText(s.x, s.y - 8, 'scooped!', '#bbf7d0', 10); g.scoopText = texts[texts.length - 1]; g.scoopText.count = 1; }
        g.scoopAt = time;
        sfx.scoop();
      }
    }
    for (let i = g.strays.length - 1; i >= 0; i--) {
      const s = g.strays[i];
      if (s.gone) g.strays.splice(i, 1);
      else if (time > s.until) { feathers(s.x, s.y, 4); floatText(s.x, s.y - 6, 'went home', '#9b93ab', 9); g.strays.splice(i, 1); }
    }
  }
  // ---- barn cats ------------------------------------------------------------------------
  // A cat slinks in from the fence and goes for a stray, or the back of the line.
  // If it catches an owlet, the ones behind it scatter and the cat runs off with it;
  // she can make it drop it, or chase off a cat before it gets there.
  function updateCats(dt) {
    const m = g.mom, maxCats = 1 + Math.floor((run.night - 1) / 2);
    g.nextCat -= dt;
    if (g.nextCat <= 0) {
      g.nextCat = Math.max(5, 15 - 1.6 * run.night) + Math.random() * 5;
      if (g.cats.filter(c => c.state !== 'leave').length < maxCats && g.t < g.len - 4) spawnCat();
    }
    const stalk = Math.min(118, 72 + 6 * run.night);
    for (const c of g.cats) {
      c.t += dt;
      let tx, ty, sp;
      if (c.state === 'wait') { // pushes through a gap in the fence, then crouches a moment so you see it coming
        sp = 0; tx = c.x; ty = c.y;
        const k = Math.min(1, c.t / 0.8), e = 1 - Math.pow(1 - k, 2);
        c.x = c.from.x + (c.to.x - c.from.x) * e; c.y = c.from.y + (c.to.y - c.from.y) * e;
        if (c.t > 1.1) { c.state = 'stalk'; c.t = 0; }
      } else if (c.state === 'stalk') {
        const tgt = catTarget(c);
        if (tgt) { tx = tgt.x; ty = tgt.y; } else { tx = m.x; ty = m.y; }
        sp = stalk;
        if (!tgt && c.t > 6) { c.state = 'leave'; }
        // grab whatever it reaches
        if (tgt && Math.hypot(tgt.x - c.x, tgt.y - c.y) < KID_R + 9) grab(c, tgt);
      } else { // carrying an owlet off, or leaving
        const e = edgeOut(c); tx = e.x; ty = e.y; sp = c.state === 'carry' ? 88 : 160;
        if (!c.exitGap && Math.min(c.x, FW - c.x, c.y, FH - c.y) < 26) {
          const side = e.y === -40 ? 0 : e.y === FH + 40 ? 1 : e.x === -40 ? 2 : 3;
          c.exitGap = addGap(side, side < 2 ? c.x : c.y);
        }
        if (c.x < -20 || c.y < -20 || c.x > FW + 20 || c.y > FH + 20) { c.done = true; if (c.exitGap) c.exitGap.closeAt = time + 0.3; }
      }
      if (sp) {
        const a = Math.atan2(ty - c.y, tx - c.x);
        c.vx += (Math.cos(a) * sp - c.vx) * Math.min(1, dt * 5);
        c.vy += (Math.sin(a) * sp - c.vy) * Math.min(1, dt * 5);
        c.x += c.vx * dt; c.y += c.vy * dt;
        if (Math.abs(c.vx) > 8) c.dir = Math.sign(c.vx);
      }
      // she chases cats off, and makes a carrying cat drop its owlet
      if ((c.state === 'stalk' || c.state === 'carry' || c.state === 'wait') && Math.hypot(c.x - m.x, c.y - m.y) < MOM_R + 13) {
        if (c.state === 'carry') {
          g.strays.push({ x: c.x, y: c.y, vx: 0, vy: 0, until: time + STRAY_SECS, color: c.carry, wob: 0, free: time + 0.3 });
          floatText(c.x, c.y - 16, 'dropped it!', '#bbf7d0', 11);
          run.score += 20 * run.night;
        } else {
          run.score += 25 * run.night;
          floatText(c.x, c.y - 16, `shoo! +${25 * run.night}`, '#fde047', 11);
        }
        c.state = 'leave'; c.carry = null;
        burst(c.x, c.y, 10, ['#e7e3ee', '#9b93ab'], 80);
        sfx.shoo();
      }
    }
    for (let i = g.gaps.length - 1; i >= 0; i--) if (time > g.gaps[i].closeAt + 0.5) g.gaps.splice(i, 1);
    for (let i = g.cats.length - 1; i >= 0; i--) if (g.cats[i].done) {
      if (g.cats[i].carry) floatText(Math.max(30, Math.min(FW - 30, g.cats[i].x)), Math.max(20, Math.min(FH - 20, g.cats[i].y)), 'an owlet was taken', '#fda4af', 10);
      g.cats.splice(i, 1);
    }
  }
  function spawnCat() {
    // somewhere on the fence, away from her; it starts outside and pushes through
    let best = null;
    for (let k = 0; k < 12; k++) {
      const side = Math.floor(Math.random() * 4), t = 0.12 + Math.random() * 0.76;
      const pos = side < 2 ? t * FW : t * FH;
      const at = (inset) => side === 0 ? { x: pos, y: inset } : side === 1 ? { x: pos, y: FH - inset } : side === 2 ? { x: inset, y: pos } : { x: FW - inset, y: pos };
      const p = at(14), d = Math.hypot(p.x - g.mom.x, p.y - g.mom.y);
      if (!best || d > best.d) best = { side, pos, from: at(-16), to: p, d };
      if (d > 220) break;
    }
    const dir = best.side === 2 ? 1 : best.side === 3 ? -1 : (best.pos < FW / 2 ? 1 : -1);
    g.cats.push({ x: best.from.x, y: best.from.y, from: best.from, to: best.to, vx: 0, vy: 0, state: 'wait', t: 0, dir, carry: null });
    addGap(best.side, best.pos).closeAt = time + 1.6;
    sfx.catIn();
    firstTime('cat');
  }
  // A gap in the fence (side 0 top, 1 bottom, 2 left, 3 right; pos along that side)
  // that swings open for a cat and closes behind it.
  function addGap(side, pos) {
    const len = side < 2 ? FW : FH, gp = { side, pos: Math.max(20, Math.min(len - 20, pos)), at: time, closeAt: Infinity };
    g.gaps.push(gp);
    return gp;
  }
  const gapOpen = gp => Math.max(0, Math.min(1, (time - gp.at) / 0.3, 1 - (time - gp.closeAt) / 0.4));
  // Strays first (easy pickings), then the last owlet in the line.
  function catTarget(c) {
    let best = null, bd = Infinity;
    for (const s of g.strays) { if (s.gone) continue; const d = Math.hypot(s.x - c.x, s.y - c.y); if (d < bd) { bd = d; best = { x: s.x, y: s.y, stray: s }; } }
    if (best) return best;
    if (g.n > 0) { const p = owletAt(g.n - 1); return { x: p.x, y: p.y, index: g.n - 1 }; }
    return null;
  }
  function grab(c, tgt) {
    if (tgt.stray) { tgt.stray.gone = true; c.carry = tgt.stray.color; }
    else {
      // the owlet it touched goes with the cat, the rest behind it scatter
      let j = tgt.index;
      for (let i = 0; i < g.n; i++) { const p = owletAt(i); if (Math.hypot(p.x - c.x, p.y - c.y) < KID_R + 9) { j = i; break; } }
      c.carry = KID_COLORS[j % 3];
      scatterFrom(j + 1, 45);
      g.n = j;
    }
    c.state = 'carry';
    feathers(c.x, c.y, 6);
    floatText(c.x, c.y - 16, 'cat!', '#fb7185', 12);
    sfx.grab();
  }
  function edgeOut(c) {
    const opts = [{ x: -40, y: c.y, d: c.x }, { x: FW + 40, y: c.y, d: FW - c.x }, { x: c.x, y: -40, d: c.y }, { x: c.x, y: FH + 40, d: FH - c.y }];
    return opts.sort((a, b) => a.d - b.d)[0];
  }
  // ---- the boss --------------------------------------------------------------------------
  function updateBoss(dt) {
    const b = g.boss, m = g.mom;
    if (!b) return;
    const d = Math.hypot(b.x - m.x, b.y - m.y), sp = b.type.speed[Math.min(b.type.hp - b.hp, b.type.speed.length - 1)];
    b.wander += dt;
    let a = d < 170 ? Math.atan2(b.y - m.y, b.x - m.x) + Math.sin(b.wander * 1.7) * 0.6 : b.wander * 0.7;
    // steer away from the fence when cornered
    const cx = FW / 2 - b.x, cy = FH / 2 - b.y;
    if (b.x < 40 || b.x > FW - 40 || b.y < 40 || b.y > FH - 40) a = Math.atan2(Math.sin(a) + cy / FH * 3, Math.cos(a) + cx / FW * 3);
    b.vx += (Math.cos(a) * sp - b.vx) * Math.min(1, dt * 4);
    b.vy += (Math.sin(a) * sp - b.vy) * Math.min(1, dt * 4);
    b.x += b.vx * dt; b.y += b.vy * dt;
    keepOut(b, 10);
    b.face = Math.atan2(b.vy, b.vx);
    if (d < MOM_R + 14 && time > b.flash) hitBoss();
  }
  function hitBoss() {
    const b = g.boss, pts = 50 * run.night;
    b.hp--;
    run.score += pts; g.n += 2;
    burst(b.x, b.y, 22, ['#fda4af', '#ffffff', '#facc15'], 120);
    floatText(b.x, b.y - 14, `+${pts}`, '#fde047', 13);
    sfx.boss();
    if (b.hp <= 0) {
      const big = 300 * run.night;
      run.score += big;
      burst(b.x, b.y, 50, SPARKS, 180);
      floatText(b.x, b.y - 30, `boss beaten! +${big}`, '#e9d5ff', 12);
      if (run.lives < LIVES) { run.lives++; floatText(b.x, b.y - 44, '+1 life', '#fda4af', 12); sfx.life(); }
      g.boss = null; g.shake = 0.2;
    } else { // it dashes off somewhere else, faster
      burst(b.x, b.y, 12, ['#9b93ab', '#e7e3ee'], 60);
      const s2 = freeSpot(200, 16);
      b.x = s2.x; b.y = s2.y; b.vx = b.vy = 0; b.flash = time + 0.6;
      burst(b.x, b.y, 12, ['#9b93ab', '#e7e3ee'], 60);
    }
  }
  // ---- a golden feather, while a life is missing ------------------------------------------
  function updateItem(dt) {
    if (run.lives < LIVES && !g.item) {
      g.nextFeather -= dt;
      if (g.nextFeather <= 0) { const at = freeSpot(120, 10); g.item = { x: at.x, y: at.y, until: time + 8 }; g.nextFeather = FEATHER_EVERY; firstTime('feather'); }
    }
    const it = g.item;
    if (!it) return;
    if (time > it.until) { burst(it.x, it.y, 8, ['#9b93ab', '#e7e3ee'], 40); g.item = null; return; }
    if (Math.hypot(it.x - g.mom.x, it.y - g.mom.y) < MOM_R + 9) {
      if (run.lives < LIVES) run.lives++;
      burst(it.x, it.y, 26, ['#fde68a', '#ffffff', '#fda4af'], 110);
      floatText(it.x, it.y - 12, '+1 life', '#fda4af', 12);
      g.item = null;
      sfx.life();
    }
  }

  // ---- dawn, and the end ---------------------------------------------------------------------
  function dawn() {
    // strays come home for the night's count
    const back = g.strays.filter(s => !s.gone).length;
    g.n += back; g.strays.length = 0;
    const bonus = 20 * run.night * g.n;
    run.score += bonus;
    saveBest();
    mode = 'dawn';
    sfx.dawn();
    banner(`Night ${run.night} survived!`, `${g.n} owlet${g.n === 1 ? '' : 's'} in the parade: +${bonus.toLocaleString()}`);
    g.dawnAt = time;
  }
  function saveBest() {
    if (run.score <= best) return false;
    best = run.score;
    try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* storage blocked */ }
    return true;
  }
  function gameOver() {
    mode = 'over';
    const isBest = saveBest();
    sfx.over();
    updateHud();
    setTimeout(() => showOverlay('The parade scattered!', '',
      `Score <b>${run.score.toLocaleString()}</b> · night ${run.night} · longest parade <b>${run.longest}</b>${isBest ? ' · <b>new best!</b>' : `<br>best ${best.toLocaleString()}`}`,
      'Play again'), 900);
  }

  // ---- input ---------------------------------------------------------------------------------
  const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right' };
  document.addEventListener('keydown', ev => {
    const k = KEYS[ev.key];
    if (k) {
      ev.preventDefault();
      sfx.unlock();
      if (mode === 'start' || mode === 'over') start();
      input.keys.add(k); input.x = null;
      return;
    }
    if (ev.key === ' ' || ev.key === 'p' || ev.key === 'P' || ev.key === 'Escape') { ev.preventDefault(); togglePause(); }
    else if (ev.key === 'Enter' && mode !== 'play') { ev.preventDefault(); $('#btnPlay').click(); }
    else if (ev.key === 'm' || ev.key === 'M') { sfx.setMuted(!sfx.muted); updateMuteBtn(); }
  });
  document.addEventListener('keyup', ev => { const k = KEYS[ev.key]; if (k) input.keys.delete(k); });
  window.addEventListener('blur', () => input.keys.clear());
  // She heads for your finger (or the mouse pointer) on the field.
  function aim(ev) {
    const r = canvas.getBoundingClientRect();
    input.x = (ev.clientX - r.left) / cellPx * U;
    input.y = (ev.clientY - r.top) / cellPx * U;
  }
  let touching = false;
  stage.addEventListener('pointerdown', ev => {
    if (ev.pointerType !== 'mouse') document.body.classList.add('touch');
    if (ev.target.closest('.card')) return;
    sfx.unlock();
    touching = true; aim(ev);
  });
  stage.addEventListener('pointermove', ev => { if (touching || ev.pointerType === 'mouse') aim(ev); });
  for (const e of ['pointerup', 'pointercancel']) stage.addEventListener(e, ev => { touching = false; if (ev.pointerType !== 'mouse') input.x = null; });
  stage.addEventListener('pointerleave', () => { touching = false; input.x = null; });
  if (window.matchMedia && matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');

  // ---- screens --------------------------------------------------------------------------------
  function showOverlay(title, text, scoreHtml, button) {
    $('#overlay h1').textContent = title;
    $('#ovText').textContent = text;
    $('#ovText').classList.toggle('hidden', !text);
    $('#ovScore').innerHTML = scoreHtml || '';
    $('#ovScore').classList.toggle('hidden', !scoreHtml);
    $('#btnPlay').textContent = button;
    $('#overlay').classList.remove('hidden');
  }
  function start() {
    if (mode === 'pause') mode = g && g.dawnAt && time - g.dawnAt < 3 ? 'dawn' : 'play';
    else { newRun(); mode = 'play'; }
    $('#overlay').classList.add('hidden');
  }
  function togglePause() {
    if (mode === 'play' || mode === 'dawn') { mode = 'pause'; showOverlay('Paused', RULES, run ? `Score <b>${run.score.toLocaleString()}</b> · night ${run.night}` : '', 'Resume'); }
    else if (mode === 'pause') start();
  }
  $('#btnPlay').onclick = () => { sfx.unlock(); start(); };
  $('#btnPause').onclick = togglePause;
  window.ogPause = () => { if (mode === 'play' || mode === 'dawn') togglePause(); }; // the ? help in the header (../defense/js/og.js)
  $('#btnMute').onclick = () => { sfx.setMuted(!sfx.muted); updateMuteBtn(); if (!sfx.muted) sfx.unlock(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden && (mode === 'play' || mode === 'dawn')) togglePause(); });
  window.addEventListener('resize', () => { if (mode === 'start') newRun(); else fit(); });

  function updateHud() {
    $('#score').textContent = run.score.toLocaleString();
    $('#level').textContent = run.night;
    const box = $('#goalBox'), left = Math.max(0, Math.ceil(g.len - g.t));
    box.classList.toggle('boss', !!g.boss);
    const html = g.boss ? `<span class="wide">boss </span><b>${'●'.repeat(g.boss.hp)}${'○'.repeat(g.boss.type.hp - g.boss.hp)}</b>` : `<b>${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</b><span class="wide"> to dawn</span>`;
    if (box.innerHTML !== html) box.innerHTML = html;
    $('#owlets').textContent = g.n;
    $('#best').textContent = best.toLocaleString();
    const chip = $('#slowChip'), st = g.streak > 1 ? `<span class="wide">streak </span>×${streakMult()}` : '';
    chip.classList.toggle('hidden', !st);
    if (chip.innerHTML !== st) chip.innerHTML = st;
    const lives = $('#lives');
    lives.setAttribute('aria-label', `${run.lives} ${run.lives === 1 ? 'life' : 'lives'} left`);
    lives.querySelectorAll('img').forEach((img, i) => img.classList.toggle('lost', i >= run.lives));
  }

  // ---- effects -------------------------------------------------------------------------------
  function burst(x, y, n, colors, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random() * 0.6);
      parts.push({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.3, max: 0.8, color: colors[i % colors.length], size: 1 + Math.random() });
    }
  }
  function feathers(x, y, n) {
    for (let i = 0; i < n; i++) {
      parts.push({ kind: 'feather', x, y, vx: (Math.random() - 0.5) * 120, vy: (Math.random() - 0.7) * 100, life: 1.2 + Math.random() * 0.6, max: 1.8,
        color: Math.random() < 0.5 ? '#d6a575' : '#f5e6d3', size: 3 + Math.random() * 2, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 6 });
    }
  }
  function floatText(x, y, text, color, size = 11) { texts.push({ x: Math.max(30, Math.min(FW - 30, x)), y: Math.max(12, y), text, color, size, life: 0.9, max: 0.9 }); }
  function updateEffects(dt) {
    for (const q of parts) {
      q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.kind === 'feather') { q.vx *= 0.95; q.vy = Math.min(q.vy + 90 * dt, 30); q.rot += q.spin * dt; }
      else { q.vx *= 0.92; q.vy *= 0.92; }
    }
    for (const t of texts) { t.life -= dt; t.y -= 22 * dt; }
    for (const arr of [parts, texts]) { let j = 0; for (const v of arr) if (v.life > 0) arr[j++] = v; arr.length = j; }
  }

  // ---- drawing ---------------------------------------------------------------------------------
  function drawOwl(def, x, y, s, angle, bob, color) {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(x + 1.5, y + def.r * s * 0.95, def.r * s * 0.8, def.r * s * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    drawEnemyShape(ctx, def, 0, 0, angle, time, bob, color);
    ctx.restore();
  }
  // Owl Defense's mouse is drawn side on and only flips left/right, so a mouse
  // heading up or down is turned to point its nose that way.
  function drawCritter(def, angle, color) {
    if (def.shape === 'mouse' && Math.abs(Math.sin(angle)) > 0.7) {
      ctx.rotate(Math.sin(angle) > 0 ? Math.PI / 2 : -Math.PI / 2);
      drawEnemyShape(ctx, def, 0, 0, 0, time, 0, color);
    } else drawEnemyShape(ctx, def, 0, 0, angle, time, 0, color);
  }
  // A barn cat, side on (the same cat as Owl Clicker's).
  function drawCat(c) {
    const moving = Math.hypot(c.vx, c.vy) > 10, crouch = c.state === 'wait' ? 1 : 0;
    const step = moving ? Math.sin(time * 18) : 0, s = 0.95;
    if (c.state === 'stalk' || c.state === 'carry') { // a red "!" so it's clearly trouble
      ctx.font = '700 13px "IBM Plex Sans", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.fillStyle = '#fb7185';
      const by = c.y - 24 + Math.sin(time * 8) * 1.5;
      ctx.strokeText('!', c.x, by); ctx.fillText('!', c.x, by);
    }
    if (c.state === 'wait') { // a warning ring while it crouches at the fence
      ctx.strokeStyle = `rgba(251,113,133,${0.4 + 0.3 * Math.sin(time * 10)})`; ctx.lineWidth = 1.6;
      circle(ctx, c.x, c.y, 20); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(c.x + 1.5, c.y + 9, 14, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(c.x, c.y); ctx.scale(c.dir * s, s);
    const fur = '#34313d', rim = 'rgba(203,213,225,0.45)';
    ctx.lineCap = 'round'; ctx.strokeStyle = fur;
    ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(-12, -2); ctx.quadraticCurveTo(-23, -5 + Math.sin(time * 3) * 3, -21, -16 + Math.sin(time * 3) * 4); ctx.stroke();
    ctx.lineWidth = 2.6;
    for (const [lx, sg] of [[-9, 1], [-5, -1], [6, -1], [10, 1]]) { ctx.beginPath(); ctx.moveTo(lx, 2); ctx.lineTo(lx + step * 2.5 * sg, 9); ctx.stroke(); }
    ctx.fillStyle = fur; ctx.strokeStyle = rim; ctx.lineWidth = 0.8;
    const hy = -6 + crouch * 3;
    ctx.beginPath(); ctx.ellipse(0, -1 + crouch * 1.5, 13, 6.5 - crouch * 1.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(13, hy, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(9.3, hy - 3); ctx.lineTo(10.3, hy - 9.5); ctx.lineTo(13, hy - 4.6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(14, hy - 4.6); ctx.lineTo(17.2, hy - 8.8); ctx.lineTo(17.8, hy - 2.6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.beginPath(); ctx.ellipse(14.5, hy - 0.8, 1.3, 1.05, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(17.2, hy - 0.6, 1.1, 1, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.fillRect(14.3, hy - 1.7, 0.45, 1.8); ctx.fillRect(17, hy - 1.5, 0.4, 1.7);
    if (c.carry) { ctx.save(); ctx.translate(19, hy + 5); ctx.scale(0.8, 0.8); drawEnemyShape(ctx, KID, 0, 0, Math.PI / 2, time * 2, 0, c.carry); ctx.restore(); }
    ctx.restore();
    ctx.lineCap = 'butt';
  }
  // A gap in the fence: the field shows through, with a board swung in on its hinge.
  function drawGap(gp) {
    const o = gapOpen(gp);
    if (o <= 0) return;
    const half = 15 * o, p = gp.pos;
    const r = gp.side === 0 ? [p - half, 0, half * 2, 6] : gp.side === 1 ? [p - half, FH - 6, half * 2, 6]
      : gp.side === 2 ? [0, p - half, 6, half * 2] : [FW - 6, p - half, 6, half * 2];
    ctx.save(); // the grass under the fence
    ctx.beginPath(); ctx.rect(r[0], r[1], r[2], r[3]); ctx.clip();
    for (let y = Math.floor(r[1] / U); y * U < r[1] + r[3]; y++) for (let x = Math.floor(r[0] / U); x * U < r[0] + r[2]; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#16301f' : '#193623';
      ctx.fillRect(x * U, y * U, U, U);
    }
    ctx.restore();
    // in the side's own frame: x along the fence, y into the field
    ctx.save();
    if (gp.side === 0) ctx.translate(p, 0);
    else if (gp.side === 1) { ctx.translate(p, FH); ctx.rotate(Math.PI); }
    else if (gp.side === 2) { ctx.translate(0, p); ctx.rotate(-Math.PI / 2); }
    else { ctx.translate(FW, p); ctx.rotate(Math.PI / 2); }
    ctx.fillStyle = '#4a321c'; // posts either side
    ctx.fillRect(-16 - 2, 0, 4, 6); ctx.fillRect(16 - 2, 0, 4, 6);
    ctx.strokeStyle = '#8a6239'; ctx.lineWidth = 3; ctx.lineCap = 'round'; // the board, swung in
    const a = o * 1.25;
    ctx.beginPath(); ctx.moveTo(-15, 1.5); ctx.lineTo(-15 + Math.cos(a) * 29, 1.5 + Math.sin(a) * 29); ctx.stroke();
    ctx.restore();
  }
  function drawFeatherItem(it) {
    const left = Math.max(0, (it.until - time) / 8);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1.6; circle(ctx, it.x, it.y, U * 0.55); ctx.stroke();
    ctx.strokeStyle = '#fde68a'; ctx.beginPath(); ctx.arc(it.x, it.y, U * 0.55, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); ctx.stroke();
    ctx.save();
    ctx.translate(it.x, it.y + Math.sin(time * 3) * 1.2); ctx.rotate(-0.6);
    ctx.shadowColor = '#fde68a'; ctx.shadowBlur = 12;
    ctx.fillStyle = '#fff7d6';
    ctx.beginPath(); ctx.ellipse(0, 0, 3.6, 8.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#facc15';
    ctx.beginPath(); ctx.ellipse(0, -2, 2.4, 5.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#a16207'; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(0, 10); ctx.stroke();
    ctx.restore();
  }
  function draw() {
    const d = DPR(), z = cellPx / U;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, cols * cellPx, rows * cellPx);
    let sx = 0, sy = 0;
    if (g && g.shake > 0) { sx = (Math.random() - 0.5) * 8 * g.shake; sy = (Math.random() - 0.5) * 8 * g.shake; }
    ctx.setTransform(d * z, 0, 0, d * z, sx * d, sy * d);
    // a mown field at night
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#16301f' : '#193623';
      ctx.fillRect(x * U, y * U, U, U);
    }
    ctx.strokeStyle = '#6b4a2b'; ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, FW - 3, FH - 3);
    ctx.strokeStyle = 'rgba(214,168,67,0.25)'; ctx.lineWidth = 1;
    ctx.strokeRect(4, 4, FW - 8, FH - 8);
    if (!g) return;
    for (const gp of g.gaps) drawGap(gp);
    // dawn creeping in over the last ten seconds of a night
    const dk = Math.max(0, Math.min(1, (g.t - (g.len - 10)) / 10));
    if (dk > 0) { ctx.fillStyle = `rgba(251,191,140,${0.1 * dk})`; ctx.fillRect(0, 0, FW, FH); }

    for (const o of [...g.obs].sort((a, b) => (a.y + a.h) - (b.y + b.h))) drawObstacle(ctx, o);
    if (g.item) drawFeatherItem(g.item);
    for (const q of g.mice) { // mice, a golden one now and then
      ctx.save(); ctx.translate(q.x, q.y); ctx.scale(1.2, 1.2);
      if (q.gold) { ctx.shadowColor = GOLD; ctx.shadowBlur = 10; }
      const sp = Math.hypot(q.vx, q.vy);
      drawCritter(MOUSE, sp > 5 ? Math.atan2(q.vy, q.vx) : (Math.sin(time + q.born) > 0 ? 0 : Math.PI), q.gold ? GOLD : MOUSE.color);
      ctx.restore();
    }
    if (g.boss) {
      const b = g.boss, sc = b.type.scale;
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath(); ctx.ellipse(b.x + 2, b.y + U * 0.42, U * 0.55, U * 0.18, 0, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.translate(b.x, b.y); ctx.scale(sc, sc);
      drawCritter(b.type.def, b.face, time < b.flash ? '#ffffff' : b.type.color);
      ctx.restore();
      for (let i = 0; i < b.type.hp; i++) {
        circle(ctx, b.x + (i - (b.type.hp - 1) / 2) * 6, b.y - U * 0.85, 2.3);
        ctx.fillStyle = i < b.hp ? '#fb7185' : 'rgba(255,255,255,0.22)'; ctx.fill();
      }
    }
    // strays, peeping and blinking when they're about to give up
    for (const s of g.strays) {
      const left = s.until - time;
      if (left < 1.5 && Math.floor(time * 8) % 2) continue;
      ctx.strokeStyle = 'rgba(187,247,208,0.55)'; ctx.lineWidth = 1.2;
      circle(ctx, s.x, s.y, 10 + Math.sin(time * 8 + s.wob) * 1.5); ctx.stroke();
      drawOwl(KID, s.x, s.y, 1.05, Math.atan2(s.vy, s.vx), s.wob, s.color);
    }
    // the parade, back to front so she's on top
    const pos = [];
    for (let i = 0; i < g.n; i++) pos.push(owletAt(i));
    const m = g.mom;
    for (let i = pos.length - 1; i >= 0; i--) {
      const p = pos[i], a = i ? pos[i - 1] : m;
      drawOwl(KID, p.x, p.y, 1.05, Math.atan2(a.y - p.y, a.x - p.x), i * 0.8, KID_COLORS[i % KID_COLORS.length]);
    }
    if (!(time < g.invUntil && Math.floor(time * 10) % 2 && mode === 'play')) drawOwl(MOM, m.x, m.y, 1.12, m.a, 0, MOM_COLOR);
    for (const c of g.cats) drawCat(c);

    for (const q of parts) {
      ctx.globalAlpha = Math.min(1, q.life / q.max * 1.6);
      ctx.fillStyle = q.color;
      if (q.kind === 'feather') {
        ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.rot);
        ctx.beginPath(); ctx.ellipse(0, 0, q.size, q.size * 0.38, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else { circle(ctx, q.x, q.y, q.size); ctx.fill(); }
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const t of texts) {
      ctx.globalAlpha = Math.min(1, t.life / t.max * 2);
      ctx.font = `700 ${t.size}px "IBM Plex Mono", ui-monospace, monospace`;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
    // the night's banner
    if (bannerMsg) {
      const age = time - bannerMsg.at, a = Math.max(0, Math.min(1, age * 4, (2.4 - age) * 2));
      if (a > 0) {
        ctx.globalAlpha = a;
        ctx.font = '700 20px "IBM Plex Sans", sans-serif';
        ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(10,8,14,0.8)'; ctx.fillStyle = '#e9d5ff';
        ctx.strokeText(bannerMsg.title, FW / 2, FH * 0.3); ctx.fillText(bannerMsg.title, FW / 2, FH * 0.3);
        if (bannerMsg.sub) {
          ctx.font = '600 12px "IBM Plex Mono", monospace'; ctx.lineWidth = 4; ctx.fillStyle = '#fde68a';
          ctx.strokeText(bannerMsg.sub, FW / 2, FH * 0.3 + 22); ctx.fillText(bannerMsg.sub, FW / 2, FH * 0.3 + 22);
        }
        ctx.globalAlpha = 1;
      }
    }
  }

  // ---- main loop -------------------------------------------------------------------------------
  let last = performance.now();
  function step(dt) {
    if (mode !== 'pause') time += dt;
    if (g && mode === 'play') update(dt);
    if (g && mode === 'dawn' && time - g.dawnAt > 2.6) { mode = 'play'; startNight(run.night + 1, g.n); }
    if (g && g.shake > 0) g.shake = Math.max(0, g.shake - dt);
    if (mode !== 'pause') updateEffects(dt);
  }
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    step(dt);
    draw();
    requestAnimationFrame(frame);
  }

  newRun();
  updateMuteBtn();
  showOverlay('Owlet Parade', $('#ovText').textContent, '', 'Play');
  requestAnimationFrame(frame);

  // for testing in the console
  window.owlparade = {
    get g() { return g; }, get run() { return run; }, get mode() { return mode; }, get time() { return time; }, input,
    get grid() { return { cols, rows, cellPx, FW, FH }; }, step: (dt = 1 / 60) => { step(dt); draw(); }, start, startNight, owletAt, spawnCat, hitBoss,
  };
})();
