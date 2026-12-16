'use strict';
// Night Watch: an owl on the barn roof hoots down waves of moths, beetles and
// bats. They swoop in along curves, line up in a formation that marches back
// and forth and creeps down the sky, and peel off to dive at her. Every fifth
// wave the Luna Queen comes. Drawn partly with Owl Defense's art
// (../defense/js/render.js).
//
// The field is 300 units wide and 400 to 540 tall (taller on a phone held
// upright), scaled to fit the screen; y is down.
(() => {
  const $ = s => document.querySelector(s);
  const DPR = () => Math.min(window.devicePixelRatio || 1, 2.5);
  const BEST_KEY = 'owlwatch.best', MUTE_KEY = 'owlwatch.muted';
  const R = 12;                       // Owl Defense draws its creatures at this size
  const FW = 300;
  let FH = 400;
  const canvas = $('#sky'), ctx = canvas.getContext('2d'), stage = $('#stage');
  let W = 300, H = 400, S = 1, OX = 0, OY = 0;
  const X = x => OX + x * S, Y = y => OY + y * S;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

  // the formation
  const COLS = 8, DX = 30, DY = 24, TOP = 54;
  // the owl
  const OWL_SPEED = 210, OWL_HIT = 8;
  const owlY = () => FH - 44;
  const baleY = () => FH - 104;
  const ROOF = 26;                    // the barn roof along the bottom: lives and the screech ring sit on it

  // ---- kinds of foe ---------------------------------------------------------------------------------
  const KINDS = {
    moth:   { hp: 1, pts: 50,  dive: 100, r: 10, color: '#cdb48e' },
    beetle: { hp: 1, pts: 80,  dive: 160, r: 10, color: '#3fbf9a' },
    bat:    { hp: 2, pts: 150, dive: 400, r: 12, color: '#5b4a78' },
  };

  // ---- state ---------------------------------------------------------------------------------------
  let mode = 'menu';                  // menu | play | pause | over
  let time = 0, last = performance.now();
  let score = 0, best = 0, lives = 3, wave = 0, nextLife = 10000;
  let owl = null;
  const hoots = [], foes = [], shots = [], drops = [], parts = [], texts = [], rings = [];
  let form = null, spawnQ = [], entering = false, diveT = 0, shotT = 0, goldT = 0, gold = null, queen = null;
  let screech = 0, stunT = 0, hitThisWave = false, clearAt = -1, waveAt = 0, overAt = -1;
  let bales = [];
  let pulseT = 0, pulseN = 0;
  try { best = +localStorage.getItem(BEST_KEY) || 0; } catch (e) { /* storage blocked */ }

  // ---- sound ------------------------------------------------------------------------------------------
  const audio = (() => {
    const VOLUME = 2.2;
    let ac = null, master = null, muted = false;
    try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* blocked */ }
    const last = {};
    function get() {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        // loud enough to hear on a phone or laptop speaker; a limiter keeps a burst of sounds from distorting
        ac = new AC(); master = ac.createGain(); master.gain.value = muted ? 0 : VOLUME;
        const lim = ac.createDynamicsCompressor();
        lim.threshold.value = -12; lim.knee.value = 8; lim.ratio.value = 8; lim.attack.value = 0.003; lim.release.value = 0.2;
        master.connect(lim); lim.connect(ac.destination);
      }
      if (ac.state === 'suspended') ac.resume();
      return ac;
    }
    const ok = (name, gap) => { const t = performance.now(); if (muted || t - (last[name] || 0) < gap * 1000 || !get()) return false; last[name] = t; return true; };
    function tone(f, { f2 = f, type = 'sine', at = 0, dur = 0.15, vol = 0.2, attack = 0.005 } = {}) {
      const t = at || ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t);
      if (f2 !== f) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let out = g;
      if (type === 'sawtooth' || type === 'square') { const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400; g.connect(lp); out = lp; }
      o.connect(g); out.connect(master); o.start(t); o.stop(t + dur + 0.05);
    }
    let noiseBuf = null;
    function noise({ at = 0, dur = 0.2, vol = 0.2, f = 1200, f2 = f, q = 1 } = {}) {
      const t = at || ac.currentTime;
      if (!noiseBuf) { const n = ac.sampleRate; noiseBuf = ac.createBuffer(1, n, n); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
      const src = ac.createBufferSource(), bp = ac.createBiquadFilter(), g = ac.createGain();
      src.buffer = noiseBuf; bp.type = 'bandpass'; bp.Q.value = q;
      bp.frequency.setValueAtTime(f, t); if (f2 !== f) bp.frequency.exponentialRampToValueAtTime(Math.max(40, f2), t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp); bp.connect(g); g.connect(master); src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
    }
    const midi = m => 440 * Math.pow(2, (m - 69) / 12);
    const arp = (notes, gap, vol = 0.08, type = 'triangle') => notes.forEach((m, i) => tone(midi(m), { at: ac.currentTime + i * gap, dur: 0.3, vol, type }));
    return {
      get muted() { return muted; },
      setMuted(m) { muted = m; try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) { /* blocked */ } if (master) master.gain.value = m ? 0 : VOLUME; },
      unlock() { get(); },
      hoot() { if (ok('hoot', 0.05)) { tone(620, { f2: 470, dur: 0.1, vol: 0.06, attack: 0.012 }); tone(930, { f2: 700, dur: 0.07, vol: 0.02 }); } },
      hit() { if (ok('hit', 0.04)) noise({ dur: 0.07, vol: 0.09, f: 1800, f2: 700 }); },
      kill(kind) {
        if (!ok('kill', 0.03)) return;
        if (kind === 'bat') { noise({ dur: 0.18, vol: 0.14, f: 900, f2: 250 }); tone(300, { f2: 120, dur: 0.2, vol: 0.08, type: 'triangle' }); }
        else { noise({ dur: 0.09, vol: 0.1, f: 2400, f2: 900, q: 1.4 }); tone(kind === 'beetle' ? 520 : 880, { f2: kind === 'beetle' ? 260 : 1500, dur: 0.08, vol: 0.05, type: 'triangle' }); }
      },
      eshot() { if (ok('eshot', 0.07)) tone(380, { f2: 240, dur: 0.07, vol: 0.022, type: 'square' }); },
      dive() { if (ok('dive', 0.35)) tone(1300, { f2: 480, dur: 0.55, vol: 0.035 }); },
      die() { if (ok('die', 0.3)) { tone(320, { f2: 60, dur: 0.7, vol: 0.22, type: 'triangle' }); noise({ dur: 0.45, vol: 0.18, f: 800, f2: 120 }); } },
      shieldPop() { if (ok('pop', 0.2)) { tone(900, { f2: 300, dur: 0.25, vol: 0.1, type: 'triangle' }); } },
      power() { if (ok('power', 0.2)) arp([72, 76, 79, 84], 0.06); },
      life() { if (ok('life', 0.5)) arp([67, 72, 76, 79, 84, 88], 0.07, 0.09); },
      screech() { if (ok('screech', 0.5)) { tone(1500, { f2: 280, dur: 0.7, vol: 0.1, type: 'sawtooth', attack: 0.02 }); tone(1100, { f2: 240, dur: 0.75, vol: 0.06, type: 'sawtooth', attack: 0.03 }); noise({ dur: 0.6, vol: 0.12, f: 3500, f2: 700, q: 0.8 }); } },
      full() { if (ok('full', 1)) arp([79, 84], 0.08, 0.06, 'sine'); },
      gold() { if (ok('gold', 0.3)) arp([84, 88, 91, 96], 0.05, 0.07, 'sine'); },
      wave() { if (ok('wave', 1)) arp([60, 67, 72], 0.1, 0.07); },
      clear() { if (ok('clear', 1)) arp([67, 71, 74, 79, 83, 86], 0.08); },
      queen() { if (ok('queen', 1)) { tone(110, { f2: 82, dur: 1.2, vol: 0.14, type: 'sawtooth', attack: 0.1 }); tone(165, { f2: 123, dur: 1.2, vol: 0.08, type: 'sawtooth', attack: 0.1 }); } },
      queenHit() { if (ok('qhit', 0.06)) noise({ dur: 0.08, vol: 0.08, f: 600, f2: 300 }); },
      // the formation's slow two-note hoo... hoo, quicker as it thins out
      pulse(n) { if (ok('pulse', 0.12)) tone(n % 2 ? 98 : 110, { f2: n % 2 ? 92 : 104, dur: 0.16, vol: 0.13, type: 'triangle', attack: 0.01 }); },
      over() { if (ok('over', 1)) arp([72, 67, 64, 60, 55], 0.16, 0.08); },
    };
  })();
  function updateMuteBtn() {
    const b = $('#btnMute');
    b.classList.toggle('muted', audio.muted);
    b.setAttribute('aria-label', audio.muted ? 'Unmute sound' : 'Mute sound');
  }

  // ---- screen -----------------------------------------------------------------------------------------
  function fit() {
    const r = stage.getBoundingClientRect(), d = DPR();
    W = Math.max(200, r.width); H = Math.max(200, r.height);
    canvas.width = Math.round(W * d); canvas.height = Math.round(H * d);
    const oldBale = baleY();
    FH = clamp(FW * H / W, 400, 540);
    for (const b of bales) b.y += baleY() - oldBale; // keep the bales just above the roof
    S = Math.min(W / FW, H / FH);
    OX = (W - FW * S) / 2; OY = H - FH * S; // the barn roof along the bottom edge; any spare room is sky
    if (owl) owl.y = owlY();
  }

  // ---- hay bales: blocks of straw that shots chip away ---------------------------------------------
  const BC = 4.5, BW = 8, BH = 4;
  function buildBales() {
    bales = [];
    for (let k = 0; k < 4; k++) {
      const cx = FW * (k + 0.5) / 4, x0 = cx - BW * BC / 2, y0 = baleY();
      for (let i = 0; i < BW; i++) for (let j = 0; j < BH; j++) {
        if (j === 0 && (i === 0 || i === BW - 1)) continue; // rounded corners
        bales.push({ x: x0 + i * BC, y: y0 + j * BC, k, i, j, hp: 2 });
      }
    }
  }
  // Chips the bale where (x, y) is, within r; true if something was there.
  function hitBale(x, y, r, dmg = 1) {
    let hit = false;
    for (const b of bales) {
      if (b.hp <= 0) continue;
      if (x + r > b.x && x - r < b.x + BC && y + r > b.y && y - r < b.y + BC) {
        b.hp -= dmg; hit = true;
        if (b.hp <= 0) for (let n = 0; n < 2; n++) parts.push({ x: b.x + 2, y: b.y + 2, vx: rand(-30, 30), vy: rand(-20, 30), g: 120, life: 0.5, max: 0.5, color: '#d9b35a', size: 1.6 });
        if (dmg < 9) break;
      }
    }
    return hit;
  }

  // ---- the formation and its slots --------------------------------------------------------------
  const slotX = col => form.x + (col - (COLS - 1) / 2) * DX;
  const slotY = row => TOP + form.drop + row * DY + Math.sin(time * 2 + row) * 1.2;
  function waveRows(n) {
    if (n % 5 === 0) return [['moth', 0, 7], ['moth', 1, 6]];
    const rows = [['bat', 2, 5], ['beetle', 1, 6]];
    if (n >= 2) rows.push(['beetle', 1, 6]);
    rows.push(['moth', 0, 7]);
    if (n >= 3) rows.push(['moth', 0, 7]);
    return rows;
  }
  // Paths in from off the screen: down from a top corner, or in from a side, then a loop.
  function loopPts(cx, cy, r, a0, d, sweep = Math.PI * 1.5, n = 7) {
    const out = [];
    for (let i = 1; i <= n; i++) { const a = a0 + d * sweep * i / n; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    return out;
  }
  function entryPath(p) {
    // each loop stays on its own side, so no one spot catches every group
    const cy = Math.min(210, FH * 0.48) + rand(-15, 15), mirror = p % 2 === 1, cx = rand(84, 104);
    let start, h, wps;
    if (p % 4 < 2) { start = [40, -20]; h = Math.PI / 2; wps = [[40, cy * 0.5], [cx - 48, cy - 10], ...loopPts(cx, cy, 44, Math.PI, -1)]; }
    else { start = [-20, cy + 50]; h = 0; wps = [[cx - 30, cy + 44], ...loopPts(cx, cy, 44, Math.PI / 2, -1)]; }
    if (mirror) { start = [FW - start[0], start[1]]; h = Math.PI - h; wps = wps.map(([x, y]) => [FW - x, y]); }
    return { start, h, wps };
  }
  function startWave(n) {
    wave = n; $('#wave').textContent = wave;
    form = { x: FW / 2, dir: 1, drop: n % 5 === 0 ? 62 : 0, total: 0 }; // lower under the Queen
    foes.length = 0; shots.length = 0; spawnQ = []; gold = null; queen = null; // a jar still falling stays catchable
    buildBales();
    hitThisWave = false; clearAt = -1; waveAt = time;
    const rows = waveRows(n);
    let t = time + 1.6, p = Math.floor(Math.random() * 4);
    // enter in groups: each row in halves, a pair of groups at a time from mirrored sides
    rows.forEach(([kind, c0, c1], row) => {
      const cols = []; for (let c = c0; c <= c1; c++) cols.push(c);
      const halves = cols.length > 4 ? [cols.slice(0, cols.length / 2), cols.slice(cols.length / 2)] : [cols];
      halves.forEach((hc, hi) => {
        const path = entryPath(p + hi);
        hc.forEach((col, i) => spawnQ.push({ at: t + i * 0.17, kind, col, row, path }));
      });
      p += 2;
      t += 0.17 * Math.max(...halves.map(h => h.length)) + 0.9;
    });
    form.total = spawnQ.length;
    entering = true;
    if (n % 5 === 0) {
      const lvl = n / 5;
      queen = { x: FW / 2, y: -60, hp: 24 + 12 * lvl, max: 24 + 12 * lvl, t: 0, fanT: 3, spawnT: 5, flash: 0, in: true };
      audio.queen();
    } else audio.wave();
    diveT = 2.5; shotT = 2; goldT = rand(14, 22);
    texts.push({ x: FW / 2, y: FH * 0.42, text: n % 5 === 0 ? `Wave ${n}: the Luna Queen` : `Wave ${n}`, color: '#e9d5ff', life: 1.8, max: 1.8, size: 26, still: true });
  }
  function spawnFoe(q) {
    const k = KINDS[q.kind];
    foes.push({ kind: q.kind, col: q.col, row: q.row, hp: k.hp + (q.kind === 'beetle' && wave >= 8 ? 1 : 0), x: q.path.start[0], y: q.path.start[1], h: q.path.h, v: 165, turn: 4.4, wps: q.path.wps.slice(), wpT: 0, state: 'enter', flash: 0, fire: [], ph: rand(0, 6) });
  }

  // ---- dives --------------------------------------------------------------------------------------
  function diveSpeed(kind) { return Math.min(kind === 'beetle' ? 220 : 190, (kind === 'beetle' ? 150 : 128) + wave * 5); }
  function startDive(f, escortOf = null, dx = 0) {
    const side = f.x < FW / 2 ? -1 : 1, ox = owl ? owl.x : FW / 2;
    f.state = 'dive'; f.wpT = 0; f.turn = 3.6; f.v = diveSpeed(f.kind);
    if (f.kind === 'bat' || escortOf) {
      // up and out, down at her, a loop around her, and back up to its place
      const b = escortOf || f, lx = clamp(ox, 70, FW - 70), ly = FH - 150;
      f.wps = [[b.x + side * 26 + dx, b.y - 22], [b.x + side * 56 + dx, b.y + 24], [lx + dx, ly - 70], ...loopPts(lx, ly, 56, -Math.PI / 2, side, Math.PI * 1.6, 7).map(([x, y]) => [x + dx, y]), [lx + dx - side * 70, ly - 120]];
      f.v = escortOf ? diveSpeed('bat') : f.v; f.turn = 4.2;
      f.fire = [FH * 0.42];
    } else if (f.kind === 'beetle') {
      f.wps = [[f.x + side * 20, f.y - 14], [f.x + side * 34, f.y + 22], [ox + rand(-20, 20), FH - 70], [ox + side * 40, FH + 40]];
      f.fire = [FH * 0.34, FH * 0.5];
    } else {
      f.wps = [[f.x + side * 28, f.y - 18], [f.x + side * 50, f.y + 22], [ox + rand(-40, 40), FH * 0.62], [ox + rand(-60, 60), FH + 40]];
      f.fire = Math.random() < Math.min(0.7, 0.3 + wave * 0.06) ? [FH * 0.45] : [];
    }
    if (!escortOf) f.h = -Math.PI / 2 + side * 0.4;
    else f.h = escortOf.h;
    audio.dive();
  }
  function launchDive() {
    const ready = foes.filter(f => f.state === 'form');
    if (!ready.length) return;
    const diving = foes.filter(f => f.state === 'dive').length;
    if (diving >= Math.min(2 + Math.floor(wave / 2), 6)) return;
    // bats lead now and then, with moths from beside them as escorts
    const bats = ready.filter(f => f.kind === 'bat');
    if (bats.length && Math.random() < 0.35) {
      const b = pick(bats);
      startDive(b);
      const esc = ready.filter(f => f !== b && f.kind !== 'bat' && Math.abs(f.col - b.col) <= 1 && f.row <= b.row + 2).slice(0, wave >= 3 ? 2 : 1);
      esc.forEach((e, i) => startDive(e, b, i === 0 ? -22 : 22));
      return;
    }
    // otherwise one from the edges of the formation, where Galaga-ish dives come from
    const cols = ready.map(f => f.col), lo = Math.min(...cols), hi = Math.max(...cols);
    const edge = ready.filter(f => f.col === lo || f.col === hi);
    startDive(pick(edge.length && Math.random() < 0.6 ? edge : ready));
  }

  // ---- shooting -----------------------------------------------------------------------------------
  function fireFoe(f, aimed) {
    const ox = owl && owl.alive ? owl.x : FW / 2;
    const sp = Math.min(205, 125 + wave * 6);
    const vx = aimed ? clamp((ox - f.x) * sp / Math.max(60, owlY() - f.y), -45, 45) : clamp((ox - f.x) * 0.15, -22, 22);
    shots.push({ x: f.x, y: f.y + 8, vx, vy: sp, kind: f.kind });
    audio.eshot();
  }
  function formationFire() {
    const byCol = {};
    for (const f of foes) if (f.state === 'form' && (!byCol[f.col] || f.row > byCol[f.col].row)) byCol[f.col] = f;
    const cands = Object.values(byCol);
    if (!cands.length) return;
    // more often from right above her
    const ox = owl ? owl.x : FW / 2;
    const near = cands.filter(f => Math.abs(f.x - ox) < 40);
    fireFoe(near.length && Math.random() < 0.45 ? pick(near) : pick(cands), false);
  }
  function owlFire() {
    if (!owl || !owl.alive || owl.cool > 0) return;
    const max = owl.rapid > 0 ? 4 : 2;
    if (hoots.length >= max) return;
    owl.cool = owl.rapid > 0 ? 0.12 : 0.24;
    const y = owl.y - 14;
    hoots.push({ x: owl.x, y, vx: 0, vy: -480 });
    if (owl.spread > 0) { hoots.push({ x: owl.x - 6, y, vx: -120, vy: -465, side: true }); hoots.push({ x: owl.x + 6, y, vx: 120, vy: -465, side: true }); }
    owl.shotsFired++;
    audio.hoot();
  }
  function doScreech() {
    if (mode !== 'play' || !owl || !owl.alive || screech < 1) return;
    screech = 0; stunT = 3.5;
    rings.push({ x: owl.x, y: owl.y, r: 0, life: 0.7, max: 0.7 });
    for (const s of shots) burst(s.x, s.y, 3, ['#e9d5ff', '#ffffff'], 40);
    shots.length = 0;
    audio.screech();
    texts.push({ x: owl.x, y: owl.y - 40, text: 'SCREECH!', color: '#f5d0fe', life: 1, max: 1, size: 18 });
  }

  // ---- scoring ------------------------------------------------------------------------------------
  function addScore(n, x, y, show) {
    score += n;
    if (show) texts.push({ x, y, text: String(n), color: n >= 400 ? '#fde68a' : '#e2e8f0', life: 0.8, max: 0.8, size: n >= 400 ? 15 : 12 });
    while (score >= nextLife) {
      nextLife += nextLife === 10000 ? 20000 : 30000;
      if (lives < 6) { lives++; audio.life(); texts.push({ x: FW / 2, y: FH * 0.55, text: 'Extra owl!', color: '#86efac', life: 1.4, max: 1.4, size: 18 }); }
    }
    if (score > best) best = score;
    hud();
  }
  function killFoe(f) {
    const k = KINDS[f.kind], diving = f.state === 'dive';
    const pts = diving ? k.dive : k.pts;
    addScore(pts, f.x, f.y - 10, diving || f.kind === 'bat');
    burst(f.x, f.y, f.kind === 'bat' ? 16 : 10, f.kind === 'moth' ? ['#e7d5b0', '#cdb48e', '#ffffff'] : f.kind === 'beetle' ? ['#6ee7b7', '#3fbf9a', '#a7f3d0'] : ['#a78bfa', '#5b4a78', '#f0abfc'], 70);
    audio.kill(f.kind);
    if (screech < 1) { screech = Math.min(1, screech + 0.05); if (screech >= 1) { audio.full(); texts.push({ x: FW - 46, y: FH - ROOF - 8, text: 'screech ready', color: '#f5d0fe', life: 1.4, max: 1.4, size: 12, still: true }); } }
    if (f.kind === 'bat' && Math.random() < 0.12) dropJar(f.x, f.y);
    foes.splice(foes.indexOf(f), 1);
  }
  const JARS = ['spread', 'rapid', 'shield'];
  function dropJar(x, y, kind = pick(JARS)) { drops.push({ x, y, kind, t: 0 }); }

  // ---- the owl ------------------------------------------------------------------------------------
  function newOwl() { return { x: FW / 2, y: owlY(), tx: null, alive: true, deadAt: 0, inv: 2, cool: 0, spread: 0, rapid: 0, shield: false, lean: 0, shotsFired: 0 }; }
  function hurtOwl() {
    if (!owl.alive || owl.inv > 0) return false;
    if (owl.shield) {
      owl.shield = false; owl.inv = 1.2; audio.shieldPop();
      rings.push({ x: owl.x, y: owl.y, r: 0, life: 0.35, max: 0.35, small: true });
      return true;
    }
    owl.alive = false; owl.deadAt = time; lives--; hitThisWave = true;
    owl.spread = 0; owl.rapid = 0;
    audio.die();
    for (let i = 0; i < 22; i++) parts.push({ x: owl.x, y: owl.y, vx: rand(-90, 90), vy: rand(-140, 30), g: 160, life: rand(0.8, 1.4), max: 1.4, color: Math.random() < 0.5 ? '#a87b52' : '#f5e6d3', kind: 'feather', rot: rand(0, 6) });
    if (lives <= 0) { overAt = time; }
    return true;
  }

  // ---- update -------------------------------------------------------------------------------------
  function steer(f, tx, ty, dt) {
    const want = Math.atan2(ty - f.y, tx - f.x);
    let d = want - f.h; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    const near = dist(f.x, f.y, tx, ty) < 30 ? 1.8 : 1;
    f.h += clamp(d, -f.turn * near * dt, f.turn * near * dt);
    f.x += Math.cos(f.h) * f.v * dt; f.y += Math.sin(f.h) * f.v * dt;
  }
  function updateFoe(f, dt) {
    f.flash = Math.max(0, f.flash - dt);
    if (stunT > 0) return;
    if (f.state === 'form') { f.x = slotX(f.col); f.y = slotY(f.row); return; }
    if (f.wps.length) {
      const [tx, ty] = f.wps[0];
      steer(f, tx, ty, dt);
      f.wpT += dt;
      if (dist(f.x, f.y, tx, ty) < 16 || f.wpT > 2.2) { f.wps.shift(); f.wpT = 0; }
      if (f.state === 'dive') {
        for (let i = f.fire.length - 1; i >= 0; i--) if (f.y > f.fire[i] && owl && owl.alive) { f.fire.splice(i, 1); fireFoe(f, true); }
        hitBale(f.x, f.y, 7, 9);
        if (owl && owl.alive && dist(f.x, f.y, owl.x, owl.y) < OWL_HIT + KINDS[f.kind].r - 2) { if (hurtOwl() && !owl.alive) { killFoe(f); return; } }
      }
      return;
    }
    // done with its path: off the bottom it comes around from the top, then back to its place
    if (f.y > FH + 10) { if (f.col == null) { foes.splice(foes.indexOf(f), 1); return; } f.y = -24; f.x = slotX(f.col); f.h = Math.PI / 2; }
    if (f.col == null) { f.wps = [[f.x, FH + 40]]; return; }
    f.state = 'return';
    const tx = slotX(f.col), ty = slotY(f.row), d = dist(f.x, f.y, tx, ty);
    if (d < 4) { f.state = 'form'; f.h = Math.PI / 2; f.v = 165; return; }
    if (d < 40) { // straight in, so it doesn't circle a moving spot
      const s = Math.min(d, f.v * dt); f.x += (tx - f.x) / d * s; f.y += (ty - f.y) / d * s;
      f.h = Math.atan2(ty - f.y, tx - f.x);
    } else steer(f, tx, ty, dt);
  }
  function updateForm(dt) {
    if (!form || stunT > 0) return;
    const alive = foes.filter(f => f.col != null);
    if (!alive.length) return;
    const frac = alive.length / Math.max(1, form.total);
    const spd = 12 + 30 * (1 - frac) + Math.min(18, wave * 1.5);
    form.spd = spd;
    let lo = 99, hi = -99, lowRow = 0;
    for (const f of alive) { lo = Math.min(lo, f.col); hi = Math.max(hi, f.col); lowRow = Math.max(lowRow, f.row); }
    form.x += form.dir * spd * dt;
    const step = () => {
      // once everyone is in, each turn brings the formation a little lower, down to just above the bales
      if (!entering) form.drop = Math.min(form.drop + 5, Math.max(0, baleY() - 40 - (TOP + lowRow * DY)));
    };
    if (form.dir > 0 && slotX(hi) > FW - 18) { form.dir = -1; step(); }
    else if (form.dir < 0 && slotX(lo) < 18) { form.dir = 1; step(); }
    // the formation hums along with its march
    pulseT -= dt;
    if (pulseT <= 0 && foes.some(f => f.state === 'form')) { pulseT = clamp(1.1 - spd * 0.014, 0.28, 1); audio.pulse(pulseN++); }
  }
  function updateQueen(dt) {
    const q = queen;
    q.flash = Math.max(0, q.flash - dt);
    if (stunT > 0) return;
    q.t += dt;
    if (q.in) { q.y += 55 * dt; if (q.y >= 48) { q.y = 48; q.in = false; q.t = 0; } return; } // her sway starts from the middle, where she came in
    q.x = FW / 2 + Math.sin(q.t * 0.55) * (FW / 2 - 50);
    q.y = 48 + Math.sin(q.t * 1.3) * 5;
    const angry = q.hp < q.max / 2;
    q.fanT -= dt;
    if (q.fanT <= 0) {
      q.fanT = angry ? 1.6 : 2.4;
      const n = angry ? 7 : 5, sp = Math.min(170, 115 + wave * 3);
      for (let i = 0; i < n; i++) { const a = Math.PI / 2 + (i - (n - 1) / 2) * 0.2; shots.push({ x: q.x, y: q.y + 16, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, kind: 'queen' }); }
      audio.eshot();
    }
    q.spawnT -= dt;
    if (q.spawnT <= 0) {
      q.spawnT = angry ? 3 : 4.5;
      for (const side of [-1, 1]) {
        const f = { kind: 'moth', col: null, row: null, hp: 1, x: q.x + side * 20, y: q.y + 10, h: Math.PI / 2, v: 150, turn: 3.6, wps: [], wpT: 0, state: 'dive', flash: 0, fire: [], ph: rand(0, 6) };
        const ox = owl ? owl.x : FW / 2;
        f.wps = [[f.x + side * 40, f.y + 60], [ox + side * 30, FH * 0.6], [ox - side * 40, FH + 40]];
        f.fire = [FH * 0.4];
        foes.push(f);
      }
      audio.dive();
    }
  }
  function updateOwl(dt) {
    if (!owl.alive) {
      if (lives > 0 && time - owl.deadAt > 1.6 && !foes.some(f => f.state === 'dive' && f.y > FH * 0.6)) { owl = newOwl(); owl.inv = 2.2; }
      return;
    }
    owl.y = owlY();
    owl.inv = Math.max(0, owl.inv - dt); owl.cool -= dt;
    owl.spread = Math.max(0, owl.spread - dt); owl.rapid = Math.max(0, owl.rapid - dt);
    const ox = owl.x;
    if (keys.left || keys.right) { owl.tx = null; owl.x += ((keys.right ? 1 : 0) - (keys.left ? 1 : 0)) * OWL_SPEED * dt; }
    else if (owl.tx != null) { const d = owl.tx - owl.x; owl.x += clamp(d, -480 * dt, 480 * dt); }
    owl.x = clamp(owl.x, 14, FW - 14);
    owl.lean += (clamp((owl.x - ox) / Math.max(dt, 1e-3) / 300, -1, 1) - owl.lean) * Math.min(1, dt * 10);
    if (keys.fire || ptr.down) owlFire();
  }
  function update(dt) {
    if (mode !== 'play') return;
    if (stunT > 0) stunT = Math.max(0, stunT - dt);
    // arrivals
    while (spawnQ.length && spawnQ[0].at <= time) spawnFoe(spawnQ.shift());
    if (entering && !spawnQ.length && !foes.some(f => f.state === 'enter')) entering = false;
    updateForm(dt);
    for (const f of foes.slice()) updateFoe(f, dt);
    if (queen) updateQueen(dt);
    updateOwl(dt);
    // the formation fires and dives once everyone is in
    if (!entering && stunT <= 0 && owl.alive) {
      shotT -= dt;
      if (shotT <= 0) { formationFire(); shotT = rand(0.5, 1.5) / Math.min(2.4, 0.32 + wave * 0.15); }
      diveT -= dt;
      if (diveT <= 0) { launchDive(); diveT = rand(0.7, 1.3) * Math.max(1.1, 4 - wave * 0.25); }
      if (wave % 5 !== 0) {
        goldT -= dt;
        if (goldT <= 0 && !gold) { const l = Math.random() < 0.5; gold = { x: l ? -20 : FW + 20, y: 30, vx: l ? 62 : -62, ph: 0 }; goldT = rand(18, 28); }
      }
    }
    if (gold) { if (stunT <= 0) gold.x += gold.vx * dt; gold.ph += dt; if (gold.x < -30 || gold.x > FW + 30) gold = null; }
    // the owl's hoots
    for (let i = hoots.length - 1; i >= 0; i--) {
      const h = hoots[i];
      h.x += h.vx * dt; h.y += h.vy * dt;
      let gone = h.y < -10 || h.x < -10 || h.x > FW + 10;
      if (!gone && hitBale(h.x, h.y, 2)) gone = true;
      if (!gone) for (const f of foes) {
        if (dist(h.x, h.y, f.x, f.y) < KINDS[f.kind].r + 3) {
          gone = true; f.hp--; f.flash = 0.15; owl && (owl.hits = (owl.hits || 0) + 1);
          if (f.hp <= 0) killFoe(f); else audio.hit();
          break;
        }
      }
      if (!gone && queen && !queen.in && Math.abs(h.x - queen.x) < 34 && Math.abs(h.y - queen.y) < 20) {
        gone = true; queen.hp--; queen.flash = 0.1; audio.queenHit(); screech = Math.min(1, screech + 0.012);
        burst(h.x, h.y, 3, ['#bbf7d0', '#ffffff'], 40);
        if (queen.hp <= 0) {
          const pts = 2000 + 1000 * (wave / 5 - 1);
          burst(queen.x, queen.y, 50, ['#bbf7d0', '#86efac', '#fef9c3', '#ffffff'], 140);
          addScore(pts, queen.x, queen.y + 10, true); audio.clear();
          dropJar(queen.x - 20, queen.y); dropJar(queen.x + 20, queen.y);
          queen = null;
        }
      }
      if (!gone && gold && dist(h.x, h.y, gold.x, gold.y) < 13) {
        gone = true;
        const pts = pick([300, 500, 800, 1000]);
        addScore(pts, gold.x, gold.y + 14, true);
        burst(gold.x, gold.y, 18, ['#fde68a', '#facc15', '#ffffff'], 80);
        dropJar(gold.x, gold.y); audio.gold();
        gold = null;
      }
      if (gone) hoots.splice(i, 1);
    }
    // their shots
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i];
      if (stunT <= 0) { s.x += s.vx * dt; s.y += s.vy * dt; }
      let gone = s.y > FH + 10 || s.x < -10 || s.x > FW + 10;
      if (!gone && hitBale(s.x, s.y, 2)) gone = true;
      if (!gone && owl.alive && dist(s.x, s.y, owl.x, owl.y) < OWL_HIT + 2) { if (hurtOwl()) gone = true; }
      if (!gone) for (let j = hoots.length - 1; j >= 0; j--) if (dist(s.x, s.y, hoots[j].x, hoots[j].y) < 5) { hoots.splice(j, 1); gone = true; burst(s.x, s.y, 4, ['#ffffff', '#e9d5ff'], 40); break; }
      if (gone) shots.splice(i, 1);
    }
    // firefly jars
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.y += 58 * dt; d.t += dt;
      if (owl.alive && dist(d.x, d.y, owl.x, owl.y) < 20) {
        if (d.kind === 'spread') owl.spread = 12; else if (d.kind === 'rapid') owl.rapid = 12; else owl.shield = true;
        texts.push({ x: owl.x, y: owl.y - 30, text: d.kind === 'spread' ? 'Triple hoot!' : d.kind === 'rapid' ? 'Quick hoots!' : 'Feather shield!', color: '#fef08a', life: 1.2, max: 1.2, size: 14 });
        audio.power(); addScore(100, d.x, d.y, false);
        drops.splice(i, 1);
      } else if (d.y > FH + 10) drops.splice(i, 1);
    }
    // the wave is over when every foe is gone
    if (clearAt < 0 && !entering && !spawnQ.length && !foes.length && !queen) {
      clearAt = time;
      audio.clear();
      if (!hitThisWave) { const b = 200 * wave; addScore(b, FW / 2, FH * 0.5, false); texts.push({ x: FW / 2, y: FH * 0.5, text: `Not a feather lost! +${b}`, color: '#fde68a', life: 1.8, max: 1.8, size: 16, still: true }); }
    }
    if (clearAt >= 0 && time - clearAt > 2) startWave(wave + 1);
    if (overAt >= 0 && time - overAt > 1.6) gameOver();
  }

  // ---- particles ----------------------------------------------------------------------------------
  function burst(x, y, n, colors, speed) {
    for (let i = 0; i < n; i++) { const a = rand(0, Math.PI * 2), v = rand(0.3, 1) * speed; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 60, life: rand(0.35, 0.7), max: 0.7, color: pick(colors) }); }
  }
  function updateFx(dt) {
    for (const p of parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; if (p.kind === 'feather') { p.vx *= 0.97; p.vy = Math.min(p.vy, 40); } }
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life <= 0) parts.splice(i, 1);
    for (const t of texts) { t.life -= dt; if (!t.still) t.y -= 18 * dt; }
    for (let i = texts.length - 1; i >= 0; i--) if (texts[i].life <= 0) texts.splice(i, 1);
    for (const r of rings) { r.life -= dt; r.r = (1 - r.life / r.max) * (r.small ? 40 : Math.max(FW, FH) * 1.2); }
    for (let i = rings.length - 1; i >= 0; i--) if (rings[i].life <= 0) rings.splice(i, 1);
  }

  // ---- drawing ------------------------------------------------------------------------------------
  const STARS = Array.from({ length: 160 }, () => ({ x: Math.random(), y: Math.random(), r: rand(0.6, 1.8), tw: rand(0, 6), sp: rand(4, 14) }));
  function draw() {
    const d = DPR();
    ctx.setTransform(d, 0, 0, d, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#070b22'); g.addColorStop(0.75, '#16224a'); g.addColorStop(1, '#22305a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    for (const s of STARS) { // drifting slowly down: she's on watch, the night goes by
      const y = ((s.y * H + time * s.sp) % H);
      ctx.globalAlpha = Math.min(1, 0.4 + 0.35 * Math.sin(time * 1.5 + s.tw));
      ctx.fillStyle = '#e2e8f0'; ctx.fillRect(s.x * W, y, s.r, s.r);
    }
    ctx.globalAlpha = 1;
    // the moon, off to one side of the field
    const mr = 20 * S, mx = X(FW - 40), my = Y(FH * 0.5);
    const glow = ctx.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 3);
    glow.addColorStop(0, 'rgba(254,249,195,0.08)'); glow.addColorStop(1, 'rgba(254,249,195,0)');
    ctx.fillStyle = glow; ctx.fillRect(mx - mr * 3, my - mr * 3, mr * 6, mr * 6);
    circle(ctx, mx, my, mr); ctx.fillStyle = 'rgba(254,249,195,0.26)'; ctx.fill();
    // outside the field, a little darker, so its edges are clear on a wide screen
    if (OX > 2) { ctx.fillStyle = 'rgba(4,6,16,0.45)'; ctx.fillRect(0, 0, OX, H); ctx.fillRect(OX + FW * S, 0, W - OX - FW * S, H); }
    ctx.save();
    ctx.translate(OX, OY); ctx.scale(S, S);
    drawBarn();
    drawBales();
    for (const dp of drops) drawJar(dp);
    if (gold) drawMoth(gold.x, gold.y, 1, gold.ph, true, false, 0);
    if (queen) drawQueen();
    for (const f of foes) drawFoe(f);
    for (const h of hoots) drawHoot(h);
    for (const s of shots) drawShot(s);
    if (owl && owl.alive && !(owl.inv > 0 && Math.floor(time * 12) % 2)) drawOwl();
    for (const p of parts) {
      ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.color;
      if (p.kind === 'feather') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot + p.life * 4); ctx.beginPath(); ctx.ellipse(0, 0, 5, 1.6, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
      else ctx.fillRect(p.x - (p.size || 1.2), p.y - (p.size || 1.2), (p.size || 1.2) * 2, (p.size || 1.2) * 2);
    }
    ctx.globalAlpha = 1;
    for (const r of rings) {
      ctx.globalAlpha = Math.max(0, r.life / r.max);
      ctx.strokeStyle = r.small ? '#bae6fd' : '#f5d0fe'; ctx.lineWidth = r.small ? 3 : 6;
      circle(ctx, r.x, r.y, r.r); ctx.stroke();
      if (!r.small) { ctx.lineWidth = 2; circle(ctx, r.x, r.y, r.r * 0.8); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    for (const t of texts) {
      ctx.globalAlpha = Math.min(1, t.life / t.max * 2.5);
      ctx.font = `600 ${t.size}px "IBM Plex Sans", sans-serif`;
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,8,20,0.8)'; ctx.fillStyle = t.color;
      ctx.strokeText(t.text, t.x, t.y); ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1; ctx.textAlign = 'left';
    drawHud();
    ctx.restore();
    if (stunT > 0) { ctx.fillStyle = `rgba(245,208,254,${Math.min(0.08, stunT * 0.05)})`; ctx.fillRect(0, 0, W, H); }
  }
  // The barn's roof along the bottom, the ridge she walks along.
  function drawBarn() {
    const y = FH - ROOF;
    ctx.fillStyle = '#5c1f1f'; ctx.fillRect(0, y, FW, FH - y + 30);
    ctx.fillStyle = '#7a2a26'; ctx.fillRect(0, y, FW, 3);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = 6; x < FW; x += 12) { ctx.moveTo(x, y + 4); ctx.lineTo(x, FH + 30); }
    for (let yy = y + 8; yy < FH + 30; yy += 7) { ctx.moveTo(0, yy); ctx.lineTo(FW, yy); }
    ctx.stroke();
    // a weathervane at one end
    ctx.strokeStyle = '#3b2a1a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(FW / 2, y); ctx.lineTo(FW / 2, y - 14); ctx.moveTo(FW / 2 - 7, y - 10); ctx.lineTo(FW / 2 + 7, y - 10); ctx.stroke();
  }
  function drawBales() {
    for (const b of bales) {
      if (b.hp <= 0) continue;
      ctx.fillStyle = b.hp > 1 ? ((b.i + b.j) % 2 ? '#d9b35a' : '#cfa64c') : '#9c7a36';
      ctx.fillRect(b.x, b.y, BC + 0.3, BC + 0.3);
    }
    // straw lines and twine over each bale, where it still stands
    ctx.strokeStyle = 'rgba(120,80,30,0.45)'; ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (const b of bales) if (b.hp > 1 && (b.i * 3 + b.j) % 4 === 0) { ctx.moveTo(b.x + 1, b.y + 1); ctx.lineTo(b.x + 3.5, b.y + 3); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(90,50,20,0.55)';
    for (const b of bales) if (b.hp > 0 && (b.i === 2 || b.i === 5)) ctx.fillRect(b.x + 2, b.y, 1, BC);
  }
  function drawJar(dp) {
    const col = dp.kind === 'spread' ? '#fde047' : dp.kind === 'rapid' ? '#fb923c' : '#7dd3fc';
    const p = 0.7 + 0.3 * Math.sin(dp.t * 6);
    const gl = ctx.createRadialGradient(dp.x, dp.y, 1, dp.x, dp.y, 16);
    gl.addColorStop(0, col + '88'); gl.addColorStop(1, col + '00');
    ctx.fillStyle = gl; ctx.globalAlpha = p; ctx.fillRect(dp.x - 16, dp.y - 16, 32, 32); ctx.globalAlpha = 1;
    roundRectPath(ctx, dp.x - 6, dp.y - 7, 12, 15, 3);
    ctx.fillStyle = 'rgba(254,249,195,0.3)'; ctx.fill(); ctx.strokeStyle = 'rgba(226,232,240,0.85)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#5b3a29'; ctx.fillRect(dp.x - 5, dp.y - 9.5, 10, 3);
    ctx.fillStyle = col; ctx.font = '600 8px "IBM Plex Mono", monospace'; ctx.textAlign = 'center';
    ctx.fillText(dp.kind === 'spread' ? '3' : dp.kind === 'rapid' ? '»' : 'o', dp.x, dp.y + 4); ctx.textAlign = 'left';
  }
  // A moth: two pairs of fluttering wings with eye spots, a furry body, feathery feelers.
  function drawMoth(x, y, scale, t, golden, stunned, flash) {
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    const fl = stunned ? 0.55 : 0.45 + 0.55 * Math.abs(Math.sin(t * 13));
    const wing = flash ? '#ffffff' : stunned ? '#a5b4c8' : golden ? '#facc15' : '#cdb48e';
    const dark = golden ? '#a16207' : '#8b7355';
    if (golden) { const gl = ctx.createRadialGradient(0, 0, 2, 0, 0, 22); gl.addColorStop(0, 'rgba(250,204,21,0.45)'); gl.addColorStop(1, 'rgba(250,204,21,0)'); ctx.fillStyle = gl; ctx.fillRect(-22, -22, 44, 44); }
    for (const s of [-1, 1]) {
      ctx.save(); ctx.scale(s * fl, 1);
      ctx.fillStyle = wing; ctx.strokeStyle = dark; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(1, -2); ctx.quadraticCurveTo(10, -12, 15, -6); ctx.quadraticCurveTo(14, 0, 2, 1); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(1, 1); ctx.quadraticCurveTo(11, 2, 10, 8); ctx.quadraticCurveTo(5, 10, 1, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = dark; circle(ctx, 9, -5, 1.8); ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = golden ? '#ca8a04' : '#6b5844'; ctx.beginPath(); ctx.ellipse(0, 1, 2.2, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = golden ? '#fde68a' : '#d6c4a2'; ctx.lineWidth = 0.8; ctx.beginPath();
    ctx.moveTo(-1, -5); ctx.quadraticCurveTo(-4, -10, -6, -10); ctx.moveTo(1, -5); ctx.quadraticCurveTo(4, -10, 6, -10); ctx.stroke();
    ctx.restore();
  }
  // A bat: scalloped wings that beat, big ears, small red eyes.
  function drawBat(x, y, t, hurt, stunned, flash) {
    ctx.save(); ctx.translate(x, y);
    const fl = stunned ? 0 : Math.sin(t * 10);
    const body = flash ? '#ffffff' : stunned ? '#8a94ad' : hurt ? '#8b3a62' : '#4f3f6e';
    ctx.fillStyle = body; ctx.strokeStyle = 'rgba(226,232,240,0.35)'; ctx.lineWidth = 0.8;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 3, -2);
      ctx.quadraticCurveTo(s * 10, -9 - fl * 5, s * 17, -4 - fl * 7);
      ctx.lineTo(s * 15, 3 - fl * 4); ctx.quadraticCurveTo(s * 13, 0, s * 11, 4 - fl * 2);
      ctx.quadraticCurveTo(s * 9, 1, s * 7, 5); ctx.quadraticCurveTo(s * 5, 2, s * 3, 4);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.beginPath(); ctx.ellipse(0, 1, 4, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-3.5, -3); ctx.lineTo(-3, -9); ctx.lineTo(-0.8, -4); ctx.moveTo(3.5, -3); ctx.lineTo(3, -9); ctx.lineTo(0.8, -4); ctx.fill();
    ctx.fillStyle = stunned ? '#e2e8f0' : '#f87171'; circle(ctx, -1.6, -1, 1); ctx.fill(); circle(ctx, 1.6, -1, 1); ctx.fill();
    ctx.restore();
  }
  function drawFoe(f) {
    const stunned = stunT > 0, flash = f.flash > 0;
    if (f.kind === 'moth') drawMoth(f.x, f.y, 0.85, time + f.ph, false, stunned, flash);
    else if (f.kind === 'bat') drawBat(f.x, f.y, time + f.ph, f.hp < KINDS.bat.hp, stunned, flash);
    else {
      ctx.save(); ctx.translate(f.x, f.y);
      // open wing cases and a blur of wings behind, as it flies
      if (!stunned) { ctx.fillStyle = 'rgba(200,230,255,0.25)'; for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 7, -2, 6, 3 + Math.abs(Math.sin(time * 30 + f.ph)) * 2, s * 0.4, 0, Math.PI * 2); ctx.fill(); } }
      const sc = 0.78;
      ctx.scale(sc, sc);
      drawEnemyShape(ctx, { r: 9, shape: 'beetle' }, 0, 0, f.state === 'form' ? Math.PI / 2 : f.h, stunned ? 0 : time, f.ph, flash ? '#ffffff' : stunned ? '#94a3b8' : f.hp > 1 ? '#2f8f9a' : KINDS.beetle.color);
      ctx.restore();
    }
    if (stunned) { ctx.fillStyle = 'rgba(245,208,254,0.8)'; ctx.font = '600 7px "IBM Plex Mono", monospace'; ctx.fillText('z', f.x + 7, f.y - 8 - (time * 6 % 4)); }
  }
  // The Luna Queen: a great pale-green moth with long tails and eye spots.
  function drawQueen() {
    const q = queen, stunned = stunT > 0;
    ctx.save(); ctx.translate(q.x, q.y);
    const fl = stunned ? 0.7 : 0.6 + 0.4 * Math.abs(Math.sin(q.t * 4));
    const gl = ctx.createRadialGradient(0, 0, 4, 0, 0, 60); gl.addColorStop(0, 'rgba(187,247,208,0.25)'); gl.addColorStop(1, 'rgba(187,247,208,0)');
    ctx.fillStyle = gl; ctx.fillRect(-60, -60, 120, 120);
    const wing = q.flash > 0 ? '#ffffff' : stunned ? '#b5c4d1' : q.hp < q.max / 2 ? '#d9f99d' : '#bbf7d0';
    for (const s of [-1, 1]) {
      ctx.save(); ctx.scale(s * fl, 1);
      ctx.fillStyle = wing; ctx.strokeStyle = '#65a30d'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(3, -6); ctx.quadraticCurveTo(22, -30, 40, -18); ctx.quadraticCurveTo(38, -2, 4, 2); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(3, 2); ctx.quadraticCurveTo(26, 4, 26, 16); ctx.quadraticCurveTo(22, 26, 18, 40); ctx.quadraticCurveTo(12, 24, 3, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fde68a'; circle(ctx, 22, -13, 4.5); ctx.fill(); ctx.fillStyle = '#7c2d12'; circle(ctx, 22, -13, 2); ctx.fill();
      ctx.fillStyle = '#a3e635'; circle(ctx, 17, 12, 3); ctx.fill();
      ctx.strokeStyle = '#a16207'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(4, -4); ctx.quadraticCurveTo(20, -14, 38, -17); ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#f0fdf4'; ctx.beginPath(); ctx.ellipse(0, 2, 5, 15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#d9f99d'; ctx.lineWidth = 1.2; ctx.beginPath();
    ctx.moveTo(-2, -11); ctx.quadraticCurveTo(-8, -22, -13, -22); ctx.moveTo(2, -11); ctx.quadraticCurveTo(8, -22, 13, -22); ctx.stroke();
    // a little crown
    ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.moveTo(-5, -12); ctx.lineTo(-5, -17); ctx.lineTo(-2.5, -14); ctx.lineTo(0, -18); ctx.lineTo(2.5, -14); ctx.lineTo(5, -17); ctx.lineTo(5, -12); ctx.closePath(); ctx.fill();
    ctx.restore();
    // health bar
    if (!q.in) {
      const w = 110, x = FW / 2 - w / 2 + 18, y = 6;
      ctx.fillStyle = 'rgba(10,8,20,0.6)'; ctx.fillRect(x, y, w, 4);
      ctx.fillStyle = '#86efac'; ctx.fillRect(x, y, w * q.hp / q.max, 4);
      ctx.fillStyle = '#bbf7d0'; ctx.font = '600 7px "IBM Plex Mono", monospace'; ctx.textAlign = 'right';
      ctx.fillText('Luna Queen', x - 5, y + 4.5); ctx.textAlign = 'left';
    }
  }
  // A hoot: rings of sound, curved like a voice going up.
  function drawHoot(h) {
    const a = Math.atan2(h.vy, h.vx);
    const gl = ctx.createRadialGradient(h.x, h.y + 3, 0.5, h.x, h.y + 3, 9);
    gl.addColorStop(0, 'rgba(254,249,195,0.55)'); gl.addColorStop(1, 'rgba(254,249,195,0)');
    ctx.fillStyle = gl; ctx.fillRect(h.x - 9, h.y - 6, 18, 18);
    ctx.strokeStyle = h.side ? '#fde68a' : '#fefce8'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    for (const [r, al] of [[4, 1], [7.5, 0.75], [11, 0.4]]) {
      ctx.globalAlpha = al; ctx.beginPath(); ctx.arc(h.x - Math.cos(a) * r, h.y - Math.sin(a) * r + 2, r, a - 0.7, a + 0.7); ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.lineCap = 'butt';
  }
  function drawShot(s) {
    const col = s.kind === 'beetle' ? '#4ade80' : s.kind === 'bat' ? '#c084fc' : s.kind === 'queen' ? '#bef264' : '#f9a8d4';
    const gl = ctx.createRadialGradient(s.x, s.y, 0.5, s.x, s.y, 6);
    gl.addColorStop(0, col); gl.addColorStop(1, col + '00');
    ctx.fillStyle = gl; ctx.fillRect(s.x - 6, s.y - 6, 12, 12);
    ctx.fillStyle = '#ffffff'; circle(ctx, s.x, s.y, 1.6); ctx.fill();
  }
  function drawOwl() {
    ctx.save(); ctx.translate(owl.x, owl.y);
    ctx.rotate(owl.lean * 0.18);
    if (owl.shield) {
      ctx.strokeStyle = `rgba(125,211,252,${0.55 + 0.25 * Math.sin(time * 5)})`; ctx.lineWidth = 1.6;
      circle(ctx, 0, -1, 17); ctx.stroke();
    }
    const s = 0.72; ctx.scale(s, s);
    drawEnemyShape(ctx, { r: R, shape: 'nightowl' }, 0, 0, -Math.PI / 2, time * (owl.lean ? 1.6 : 0.9), 0, '#a87b52');
    ctx.restore();
  }
  // Lives in the corner, power-up timers, and the screech ring.
  function screechBtn() { return { x: FW - 26, y: FH - ROOF / 2, r: 11 }; }
  function drawHud() {
    for (let i = 0; i < Math.max(0, lives - (owl && owl.alive ? 1 : 0)); i++) {
      ctx.save(); ctx.translate(14 + i * 15, FH - ROOF / 2 + 1); ctx.scale(0.34, 0.34);
      drawEnemyShape(ctx, { r: R, shape: 'owlet' }, 0, 0, 0, 0, 0, '#a87b52');
      ctx.restore();
    }
    if (owl && owl.alive) {
      let x = FW / 2 + 16;
      ctx.font = '600 8px "IBM Plex Mono", monospace';
      for (const [t, label, col] of [[owl.spread, 'triple', '#fde047'], [owl.rapid, 'quick', '#fb923c']]) if (t > 0) {
        ctx.fillStyle = col; ctx.globalAlpha = t < 3 && Math.floor(time * 6) % 2 ? 0.35 : 1;
        ctx.fillText(`${label} ${Math.ceil(t)}`, x, FH - ROOF / 2 + 3); x += 46;
      }
      ctx.globalAlpha = 1;
    }
    if (mode === 'play' || mode === 'pause') {
      const b = screechBtn(), full = screech >= 1;
      ctx.fillStyle = full ? `rgba(245,208,254,${0.25 + 0.15 * Math.sin(time * 6)})` : 'rgba(10,8,20,0.45)';
      circle(ctx, b.x, b.y, b.r); ctx.fill();
      ctx.strokeStyle = 'rgba(226,232,240,0.2)'; ctx.lineWidth = 2.5; circle(ctx, b.x, b.y, b.r); ctx.stroke();
      ctx.strokeStyle = full ? '#f5d0fe' : '#c084fc'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * screech); ctx.stroke();
      ctx.fillStyle = full ? '#fdf4ff' : 'rgba(226,232,240,0.55)'; ctx.font = `600 ${full ? 7 : 6.5}px "IBM Plex Mono", monospace`; ctx.textAlign = 'center';
      ctx.fillText(full ? 'SCREECH' : 'screech', b.x, b.y + 2.5); ctx.textAlign = 'left';
    }
  }

  // ---- header and cards ---------------------------------------------------------------------------
  let shown = {};
  function hud() {
    const v = { score, best, wave: Math.max(1, wave) };
    for (const k in v) if (shown[k] !== v[k]) { shown[k] = v[k]; $('#' + k).textContent = v[k].toLocaleString(); }
  }
  let goAction = null;
  function showCard(title, text, scoreLine, button, action) {
    $('#ovTitle').textContent = title;
    $('#ovText').textContent = text;
    const sl = $('#ovScore');
    sl.classList.toggle('hidden', !scoreLine);
    if (scoreLine) sl.innerHTML = scoreLine;
    $('#btnGo').textContent = button;
    goAction = action;
    $('#overlay').classList.remove('hidden');
  }
  function newGame() {
    score = 0; lives = 3; nextLife = 10000; screech = 0; stunT = 0; overAt = -1;
    hoots.length = 0; parts.length = 0; texts.length = 0; rings.length = 0; drops.length = 0;
    owl = newOwl();
    mode = 'play';
    $('#overlay').classList.add('hidden');
    startWave(1);
    hud();
  }
  function gameOver() {
    mode = 'over'; overAt = -1;
    const isBest = score > 0 && score >= best;
    try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* blocked */ }
    audio.over();
    showCard('Game over', isBest ? 'A new best watch!' : 'The night got the better of her this time.',
      `score <b>${score.toLocaleString()}</b> · wave <b>${wave}</b> · best <b>${best.toLocaleString()}</b>`, 'Fly again', newGame);
  }
  function pause(on) {
    if (on && mode === 'play') {
      mode = 'pause'; ptr.down = false; keys.left = keys.right = keys.fire = false;
      showCard('Paused', `Wave ${wave} · ${score.toLocaleString()} points · ${lives} ${lives === 1 ? 'owl' : 'owls'} left`, null, 'Resume', resume);
    } else if (!on && mode === 'pause') resume();
  }
  function resume() { $('#overlay').classList.add('hidden'); mode = 'play'; last = performance.now(); }

  // ---- input --------------------------------------------------------------------------------------
  const keys = { left: false, right: false, fire: false };
  const ptr = { down: false, id: null, sx: 0, ox: 0 };
  const toField = ev => { const r = canvas.getBoundingClientRect(); return { x: (ev.clientX - r.left - OX) / S, y: (ev.clientY - r.top - OY) / S }; };
  stage.addEventListener('pointerdown', ev => {
    if (ev.pointerType !== 'mouse') document.body.classList.add('touch');
    if (ev.target.closest('.card')) return;
    audio.unlock();
    if (mode !== 'play' || !owl) return;
    const p = toField(ev), b = screechBtn();
    if (dist(p.x, p.y, b.x, b.y) < b.r + 14) { doScreech(); return; }
    ptr.down = true; ptr.id = ev.pointerId; ptr.sx = p.x; ptr.ox = owl.x;
    owl.tx = owl.x;
    owlFire(); // right away, so a quick tap still hoots
    try { stage.setPointerCapture(ev.pointerId); } catch (e) { /* fine */ }
  });
  stage.addEventListener('pointermove', ev => {
    if (!ptr.down || ev.pointerId !== ptr.id || !owl) return;
    // she moves as far as your finger does, from wherever you put it down
    owl.tx = clamp(ptr.ox + (toField(ev).x - ptr.sx), 14, FW - 14);
  });
  const up = ev => { if (ev.pointerId === ptr.id) { ptr.down = false; ptr.id = null; } };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  const LEFT = ['ArrowLeft', 'a', 'A'], RIGHT = ['ArrowRight', 'd', 'D'], FIRE = [' ', 'ArrowUp', 'w', 'W'];
  document.addEventListener('keydown', ev => {
    if (LEFT.includes(ev.key)) { keys.left = true; ev.preventDefault(); }
    else if (RIGHT.includes(ev.key)) { keys.right = true; ev.preventDefault(); }
    else if (FIRE.includes(ev.key)) {
      ev.preventDefault(); audio.unlock();
      if (mode === 'play') { keys.fire = true; if (!ev.repeat) owlFire(); }
      else if (!ev.repeat && goAction && !$('#overlay').classList.contains('hidden')) goAction();
    } else if (ev.key === 'x' || ev.key === 'X' || ev.key === 'Shift') doScreech();
    else if (ev.key === 'p' || ev.key === 'P' || ev.key === 'Escape') pause(mode === 'play');
    else if (ev.key === 'm' || ev.key === 'M') { audio.setMuted(!audio.muted); updateMuteBtn(); }
    else if (ev.key === 'Enter' && goAction && !$('#overlay').classList.contains('hidden')) { ev.preventDefault(); audio.unlock(); goAction(); }
  });
  document.addEventListener('keyup', ev => {
    if (LEFT.includes(ev.key)) keys.left = false;
    else if (RIGHT.includes(ev.key)) keys.right = false;
    else if (FIRE.includes(ev.key)) keys.fire = false;
  });
  $('#btnGo').addEventListener('click', () => { audio.unlock(); if (goAction) goAction(); });
  $('#btnPause').addEventListener('click', () => { if (mode === 'play') pause(true); else if (mode === 'pause') resume(); });
  $('#btnMute').addEventListener('click', () => { audio.setMuted(!audio.muted); updateMuteBtn(); audio.unlock(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
  window.ogPause = () => pause(true); // the ? help in the header (../defense/js/og.js)
  window.addEventListener('blur', () => { keys.left = keys.right = keys.fire = false; });
  if (window.matchMedia && matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  window.addEventListener('resize', fit);

  // ---- loop ---------------------------------------------------------------------------------------
  function tick(now = last + 16.7) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (mode === 'play') { time += dt; update(dt); }
    else time += dt * (mode === 'menu' || mode === 'over' ? 1 : 0);
    if (mode !== 'pause') updateFx(dt);
    if (mode === 'menu' || mode === 'over') menuSky(dt);
    draw();
  }
  // Behind the menu, a formation idles in the sky.
  function menuSky() {
    if (!form) { form = { x: FW / 2, dir: 1, drop: 0, total: 1 }; }
    if (!foes.length && mode === 'menu') {
      waveRows(2).forEach(([kind, c0, c1], row) => { for (let c = c0; c <= c1; c++) foes.push({ kind, col: c, row, hp: 1, x: 0, y: 0, h: Math.PI / 2, v: 0, turn: 0, wps: [], state: 'form', flash: 0, fire: [], ph: rand(0, 6) }); });
      buildBales();
    }
    form.x = FW / 2 + Math.sin(time * 0.5) * 30;
    for (const f of foes) if (f.state === 'form') { f.x = slotX(f.col); f.y = slotY(f.row); }
  }
  function frame(now) { tick(now); requestAnimationFrame(frame); }
  fit();
  owl = newOwl(); owl.inv = 0;
  hud();
  showCard('Night Watch', $('#ovText').textContent, best ? `best <b>${best.toLocaleString()}</b>` : null, 'Fly', newGame);
  updateMuteBtn();
  requestAnimationFrame(frame);
  window.owlwatch = {
    get mode() { return mode; }, get owl() { return owl; }, get foes() { return foes; }, get shots() { return shots; }, get hoots() { return hoots; },
    get queen() { return queen; }, get gold() { return gold; }, get drops() { return drops; }, get wave() { return wave; }, get score() { return score; },
    get lives() { return lives; }, set lives(v) { lives = v; }, get screech() { return screech; }, set screech(v) { screech = v; }, get entering() { return entering; },
    get FH() { return FH; }, keys, ptr, tick, newGame, startWave, doScreech, pause, dropJar,
  };
})();
