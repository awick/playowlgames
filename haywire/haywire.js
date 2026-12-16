'use strict';
// Haywire: an owl bounces hoots up into the barn's haystack. Mice have dug
// tunnels all through it and trapped owlets inside; free every owlet and chase
// out every critter to clear the level. The haystack is a grid of small hay
// blocks, made up fresh for each level from its number, so there's no end to them.
// Drawn partly with Owl Defense's art (../defense/js/render.js).
//
// The field is 300 units wide and 440 to 490 tall (taller on a phone held
// upright), scaled to fit the screen; y is down.
(() => {
  const $ = s => document.querySelector(s);
  const DPR = () => Math.min(window.devicePixelRatio || 1, 2.5);
  const BEST_KEY = 'owlhaywire.best', MUTE_KEY = 'owlhaywire.muted';
  const R12 = 12;                     // Owl Defense draws its creatures at this size
  const FW = 300;
  let FH = 440;
  const canvas = $('#sky'), ctx = canvas.getContext('2d'), stage = $('#stage');
  let W = 300, H = 420, S = 1, OX = 0, OY = 0;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

  // the haystack: COLS x ROWS blocks of CW x CH, its top TOPY below the rafters
  const COLS = 30, ROWS = 36, CW = 10, CH = 7, TOPY = 34;
  const STACK_BOTTOM = TOPY + ROWS * CH;
  const EMPTY = 0, HAY = 1, PACKED = 2, CRATE = 3, BEAM = 9;
  const FLOOR = 24;                   // the barn floor along the bottom: lives and counts
  const BR = 3.6;                     // a hoot's radius
  const PUNCH = 4;                    // hay a hoot breaks straight through after each bounce off her wings (packed hay counts two)
  const owlY = () => FH - FLOOR - 18;

  // ---- state ---------------------------------------------------------------------------------------
  let mode = 'menu';                  // menu | play | pause | over
  let time = 0, last = performance.now();
  let score = 0, best = 0, lives = 3, level = 0;
  let grid = new Uint8Array(COLS * ROWS), hp = new Uint8Array(COLS * ROWS), fresh = new Float32Array(COLS * ROWS);
  const inside = new Uint8Array(COLS * ROWS); // inside the stack's outline as it started: hollows here draw as tunnels
  let owl = null, balls = [], foes = [], owlets = [], drops = [], parts = [], texts = [];
  let speed = 225, baseSpeed = 225, clearAt = -1, overAt = -1, lostAt = -1;
  let fx = { drill: 0, slow: 0, wide: 0, blast: 0 };
  let punch = 4;                      // hay a hoot breaks through after each bounce off her wings: more on level 1
  let allFreeAt = 0;                  // when the last owlet got out (0: not yet); stragglers glow a while after
  let packedHp = 2;                   // packed hay takes two hits, except on level 1, where everything breaks at a touch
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
    let rustleN = 0;
    return {
      get muted() { return muted; },
      setMuted(m) { muted = m; try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) { /* blocked */ } if (master) master.gain.value = m ? 0 : VOLUME; },
      unlock() { get(); },
      // hay crunches a little higher each time in quick succession, so a run through a tunnel sings
      hay(packed) { if (ok('hay', 0.025)) { rustleN = Math.min(12, rustleN + 1); noise({ dur: 0.06, vol: 0.07, f: (packed ? 1500 : 2600) + rustleN * 120, q: 1.6 }); } },
      calm() { rustleN = Math.max(0, rustleN - 1); },
      beam() { if (ok('beam', 0.04)) tone(190, { f2: 150, dur: 0.12, vol: 0.12, type: 'triangle' }); },
      wings(n) { if (ok('wings', 0.04)) { tone(560 + n * 6, { f2: 430 + n * 6, dur: 0.1, vol: 0.07, attack: 0.012 }); noise({ dur: 0.05, vol: 0.04, f: 700, q: 0.7 }); } },
      wall() { if (ok('wall', 0.04)) noise({ dur: 0.04, vol: 0.05, f: 500, q: 1 }); },
      squeak(kind) {
        if (!ok('squeak', 0.04)) return;
        if (kind === 'badger') { tone(220, { f2: 110, dur: 0.25, vol: 0.12, type: 'triangle' }); noise({ dur: 0.15, vol: 0.1, f: 600, f2: 200 }); }
        else if (kind === 'beetle') { noise({ dur: 0.08, vol: 0.1, f: 3200, f2: 1200, q: 2 }); }
        else { tone(1900, { f2: 2600, dur: 0.07, vol: 0.06 }); tone(2400, { at: ac.currentTime + 0.06, f2: 1700, dur: 0.07, vol: 0.05 }); }
      },
      bonk() { if (ok('bonk', 0.05)) tone(330, { f2: 260, dur: 0.08, vol: 0.08, type: 'triangle' }); },
      owlet() { if (ok('owlet', 0.1)) arp([76, 81, 84], 0.07, 0.07, 'sine'); },
      crate() { if (ok('crate', 0.05)) { noise({ dur: 0.12, vol: 0.12, f: 900, f2: 400 }); } },
      power() { if (ok('power', 0.2)) arp([72, 76, 79, 84], 0.06); },
      boom() { if (ok('boom', 0.1)) { noise({ dur: 0.35, vol: 0.2, f: 500, f2: 120 }); tone(120, { f2: 50, dur: 0.3, vol: 0.15, type: 'triangle' }); } },
      lose() { if (ok('lose', 0.5)) { tone(440, { f2: 160, dur: 0.6, vol: 0.12, type: 'triangle' }); } },
      patch() { if (ok('patch', 0.2)) noise({ dur: 0.1, vol: 0.03, f: 3000, q: 2 }); },
      life() { if (ok('life', 0.5)) arp([67, 72, 76, 79, 84, 88], 0.07, 0.09); },
      clear() { if (ok('clear', 1)) arp([67, 71, 74, 79, 83, 86, 91], 0.08); },
      level() { if (ok('level', 1)) arp([60, 64, 67, 72], 0.09, 0.07); },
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
    FH = clamp(FW * H / W, 440, 490);
    S = Math.min(W / FW, H / FH);
    OX = (W - FW * S) / 2; OY = H - FH * S; // the barn floor along the bottom edge; any spare room is rafters
    if (owl) owl.y = owlY();
  }

  // ---- the haystack -----------------------------------------------------------------------------
  const idx = (c, r) => r * COLS + c;
  const inStack = (c, r) => c >= 0 && c < COLS && r >= 0 && r < ROWS;
  const cellAt = (c, r) => inStack(c, r) ? grid[idx(c, r)] : EMPTY;
  const solid = (c, r) => cellAt(c, r) !== EMPTY;
  const colOf = x => Math.floor(x / CW), rowOf = y => Math.floor((y - TOPY) / CH);
  // The first levels are drawn by hand (on the owl, shafts lead from the mouse tunnels straight up to the eyes, for an easy start), as left halves mirrored to make the whole stack:
  //   # hay   P packed hay (two hits)   C crate   B beam (never breaks)   . empty
  //   O an owlet   m a mouse   b a beetle   d a badger (each standing in that empty cell)
  const DESIGNS = [
    { name: 'The Owl', rows: [
      '..PP...........',
      '..PPP..........',
      '..P#PP.........',
      '..P##PP########',
      '..P############',
      '.P#############',
      '.P###PPPPPPP###',
      '.P##PP.....PP##',
      '.P#PP.......PP#',
      'P##P.........P#',
      'P##P....O....P#',
      'P##PP.......PP#',
      'P###PPPPPPPPP##',
      'P######..#####B',
      'P####C#..####BB',
      'P######..####BB',
      '.P#####..#####B',
      '.P#####.......#',
      '.P#####....m..#',
      '..P############',
      '...PP##########',
      '.....PPPPPPPPPP',
    ] },
    { name: 'The Cat', rows: [
      '.P.............',
      '.PP............',
      '.P#P...........',
      '.P##P..........',
      '.P###P.........',
      '.P####PPPPPPPPP',
      '.P#############',
      'P##############',
      'P###PPPPPP#####',
      'P##PP....PP####',
      'P##P...O..P####',
      'P##PPPPPPPP####',
      'P##############',
      'P#############C',
      'PBBB#########PP',
      'P#####PPPP###P#',
      'P###########P##',
      'P##.........###',
      'P##..m......###',
      '.P#############',
      '..P############',
      '...PP##########',
      '.....PPPPPPPPPP',
    ] },
    { name: 'The Butterfly', rows: [
      '...........P...',
      '............P..',
      'P............P.',
      'PPP...........B',
      'P##PP........PB',
      'P####PP.....P#B',
      'P##PPP#PP...P#B',
      'P#P...P##P.P##B',
      'P#P.O.P###PP##B',
      'P#P...P#######B',
      'P##PPP########B',
      'P#######CC####B',
      'P#####......##B',
      'P#####...m..##B',
      '.P############B',
      '..PPP#########B',
      '.....PPPPPP##PB',
      '.....P#######PB',
      '....P##PPP###PB',
      '...P##P...P##PB',
      '...P##P.O.P##PB',
      '...P###PPP###PB',
      '....P#########B',
      '.....P###C###PB',
      '......PPPPPPP.B',
      '..............B',
    ] },
    { name: 'The Maze', make: (rnd, n) => fromMaze(rnd, n) },
  ];
  // A classic maze: 9 x 11 rooms, each two blocks square, with hay walls one block thick between them.
  // Two ways in from underneath; owlets shut in the dead ends farthest from them.
  function fromMaze(rnd, n) {
    grid.fill(HAY); hp.fill(1); fresh.fill(0); inside.fill(1);
    owlets = []; foes = [];
    const MX = 9, MY = 11, cx = x => 2 + 3 * x, cy = y => 1 + 3 * y;
    const set = (c, r, t) => { if (inStack(c, r)) { grid[idx(c, r)] = t; hp[idx(c, r)] = t === PACKED ? packedHp : 1; } };
    const room = (x, y, t = EMPTY) => { for (let r = cy(y); r < cy(y) + 2; r++) for (let c = cx(x); c < cx(x) + 2; c++) set(c, r, t); };
    const links = Array.from({ length: MX * MY }, () => []);
    const seen = new Uint8Array(MX * MY), stack = [[Math.floor(MX / 2), MY - 1]];
    seen[(MY - 1) * MX + Math.floor(MX / 2)] = 1; room(Math.floor(MX / 2), MY - 1);
    while (stack.length) {
      const [x, y] = stack[stack.length - 1];
      const next = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [x + dx, y + dy]).filter(([a, b]) => a >= 0 && a < MX && b >= 0 && b < MY && !seen[b * MX + a]);
      if (!next.length) { stack.pop(); continue; }
      const [a, b] = next[Math.floor(rnd() * next.length)];
      seen[b * MX + a] = 1; room(a, b);
      // knock out the wall between
      if (a !== x) { const c = Math.max(cx(a), cx(x)) - 1; set(c, cy(y), EMPTY); set(c, cy(y) + 1, EMPTY); }
      else { const r = Math.max(cy(b), cy(y)) - 1; set(cx(x), r, EMPTY); set(cx(x) + 1, r, EMPTY); }
      links[y * MX + x].push(b * MX + a); links[b * MX + a].push(y * MX + x);
      stack.push([a, b]);
    }
    // the ways in, cut up through the base
    const doors = [1, MX - 2];
    for (const x of doors) for (let r = cy(MY - 1) + 2; r < ROWS; r++) { set(cx(x), r, EMPTY); set(cx(x) + 1, r, EMPTY); }
    // owlets in the dead ends highest up, each plugged in with packed hay
    const ends = [];
    for (let i = 0; i < MX * MY; i++) if (links[i].length === 1) ends.push(i);
    ends.sort((p, q) => Math.floor(p / MX) - Math.floor(q / MX) || rnd() - 0.5);
    const want = n === 1 ? 2 : Math.min(5, 3 + Math.floor((n - 1) / 6));
    for (const i of ends) {
      if (owlets.length >= want) break;
      const x = i % MX, y = Math.floor(i / MX), ox = cx(x) * CW + CW, oy = TOPY + (cy(y) + 2) * CH;
      if (owlets.some(o => Math.abs(o.x - ox) < 50 && Math.abs(o.y - oy) < 30)) continue;
      const j = links[i][0], jx = j % MX, jy = Math.floor(j / MX);
      if (jx !== x) { const c = Math.max(cx(jx), cx(x)) - 1; set(c, cy(y), PACKED); set(c, cy(y) + 1, PACKED); }
      else { const r = Math.max(cy(jy), cy(y)) - 1; set(cx(x), r, PACKED); set(cx(x) + 1, r, PACKED); }
      owlets.push({ x: ox, y: oy, freed: false, t: 0, c0: cx(x) - 1, r0: cy(y) - 1 });
    }
    // a few walls are packed hay, more on later mazes, and a few hold crates
    for (let k = 0; k < 10 + n * 2; k++) { const c = Math.floor(rnd() * COLS), r = Math.floor(rnd() * (ROWS - 3)); if (grid[idx(c, r)] === HAY) set(c, r, PACKED); }
    for (let k = 0, t = 0; k < 6 && t < 200; t++) { const c = Math.floor(rnd() * COLS), r = Math.floor(rnd() * (ROWS - 3)); if (grid[idx(c, r)] === HAY && (!solid(c, r - 1) || !solid(c, r + 1) || !solid(c - 1, r) || !solid(c + 1, r))) { set(c, r, CRATE); k++; } }
  }
  function fromArt(design, rnd, n) {
    if (design.make) { design.make(rnd, n); return; }
    grid.fill(EMPTY); hp.fill(1); fresh.fill(0);
    owlets = []; foes = [];
    const rows = design.rows.map(l => l + [...l].reverse().join(''));
    const top = ROWS - rows.length - 1;
    rows.forEach((row, i) => {
      const r = top + i;
      for (let c = 0; c < COLS; c++) {
        const ch = row[c], t = { '#': HAY, P: PACKED, C: CRATE, B: BEAM }[ch];
        if (t) { grid[idx(c, r)] = t; hp[idx(c, r)] = t === PACKED ? packedHp : 1; }
        else if (ch === 'O') owlets.push({ x: c * CW + CW / 2, y: TOPY + (r + 1) * CH, freed: false, t: 0, c0: c - 2, r0: r - 2 });
        else if (FOE_CH[ch]) foes.push(newFoe(FOE_CH[ch], c * CW + CW / 2, TOPY + (r + 1) * CH, c < COLS / 2 ? 1 : -1));
      }
    });
    // everything not reachable from the edges through empty cells is inside the picture
    inside.fill(1);
    const q = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if ((r === 0 || r === ROWS - 1 || c === 0 || c === COLS - 1) && !grid[idx(c, r)]) { inside[idx(c, r)] = 0; q.push(idx(c, r)); }
    while (q.length) {
      const i = q.pop(), c = i % COLS, r = Math.floor(i / COLS);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nc = c + dc, nr = r + dr; if (inStack(nc, nr) && inside[idx(nc, nr)] && !grid[idx(nc, nr)]) { inside[idx(nc, nr)] = 0; q.push(idx(nc, nr)); } }
    }
  }
  const FOE_CH = { m: 'mouse', b: 'beetle', d: 'badger' };
  // A seeded random generator, so a level number always makes the same haystack.
  function seeded(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  // Odd levels are mazes (a new one each time); even levels are the animals, round and round, harder each time.
  const MAZE = DESIGNS.find(d => d.make), ANIMALS = DESIGNS.filter(d => d.rows);
  const designFor = n => n % 2 ? MAZE : ANIMALS[(n / 2 - 1) % ANIMALS.length];
  const levelName = n => n % 2 ? (n === 1 ? 'The Maze' : `Maze ${(n + 1) / 2}`) : designFor(n).name + (n > ANIMALS.length * 2 ? ', again' : '');
  function makeLevel(n) {
    packedHp = n === 1 ? 1 : 2;
    punch = n === 1 ? 8 : PUNCH;
    const design = designFor(n), rnd = seeded(n * 104729 + 3);
    fromArt(design, rnd, n);
    // from level 3, some stacks have stretches of beam along the bottom: find the way in
    if (n >= 3 && rnd() < 0.6) solidBottom(rnd);
    for (const o of owlets) Object.assign(o, ringOf(o));
    const kinds = [];
    if (design === MAZE) {
      for (let k = 0; k < Math.min(6, 2 + Math.floor(n / 3)); k++) kinds.push('mouse');
      for (let k = 0; k < Math.min(4, Math.floor((n - 1) / 3)); k++) kinds.push('beetle');
      for (let k = 0; k < Math.min(3, Math.floor((n - 3) / 4)); k++) kinds.push('badger');
    } else {
      for (let k = 0; k < Math.min(4, Math.floor(n / 4)); k++) kinds.push('beetle');
      for (let k = 0; k < Math.min(3, Math.floor(n / 6)); k++) kinds.push('badger');
    }
    placeFoes(kinds, rnd);
    // bats from level 5, in the open air: above an animal, under a maze
    for (let k = 0; k < Math.min(5, Math.floor((n - 3) / 2)); k++) placeBat(rnd, n);
  }
  // Beams along the lowest block of a few stretches of columns.
  function solidBottom(rnd) {
    for (let k = 0; k < 2 + Math.floor(rnd() * 2); k++) {
      const c0 = Math.floor(rnd() * (COLS - 4)), len = 4 + Math.floor(rnd() * 5);
      for (let c = c0; c < Math.min(COLS, c0 + len); c++) {
        let r = ROWS - 1; while (r >= 0 && !grid[idx(c, r)]) r--;
        if (r >= 0 && grid[idx(c, r)] !== EMPTY) grid[idx(c, r)] = BEAM;
      }
    }
  }
  // A bat somewhere in the open air, away from the hay.
  function placeBat(rnd, n) {
    for (let t = 0; t < 200; t++) {
      const x = 20 + rnd() * (FW - 40), y = 12 + rnd() * (owlY() - 110);
      if (airAt(x, y, 10)) {
        const a = rnd() * Math.PI * 2, sp = Math.min(60, 32 + n * 2);
        const f = newFoe('bat', x, y + FOE.bat.r * 0.9, 1);
        f.vx = Math.cos(a) * sp; f.vy = Math.sin(a) * sp; f.sp = sp; f.y = y;
        foes.push(f); return;
      }
    }
  }
  // Open air at (x, y): no hay within pad, and not inside a picture's outline.
  function airAt(x, y, pad) {
    for (const [dx, dy] of [[0, 0], [-pad, 0], [pad, 0], [0, -pad], [0, pad]]) {
      const c = colOf(x + dx), r = rowOf(y + dy);
      if (inStack(c, r) && (grid[idx(c, r)] || inside[idx(c, r)])) return false;
    }
    return true;
  }
  // Critters go where there's a floor under them, room over their heads, and hay somewhere above.
  function placeFoes(kinds, rnd) {
    const spots = [];
    for (let r = 2; r < ROWS - 1; r++) for (let c = 0; c < COLS; c++) {
      if (cellAt(c, r) || cellAt(c, r - 1) || !solid(c, r + 1)) continue;
      let covered = false; for (let r2 = r - 2; r2 >= 0; r2--) if (solid(c, r2)) { covered = true; break; }
      if (!covered || owlets.some(o => o.inside.has(idx(c, r)) || dist(o.x, o.y, c * CW + 5, TOPY + (r + 1) * CH) < 22)) continue;
      if (foes.some(f => Math.abs(f.x - (c * CW + 5)) < 25 && Math.abs(f.footY - TOPY - (r + 1) * CH) < 3)) continue;
      spots.push([c, r]);
    }
    for (const kind of kinds) {
      if (!spots.length) break;
      const [c, r] = spots.splice(Math.floor(rnd() * spots.length), 1)[0];
      for (let i = spots.length - 1; i >= 0; i--) if (Math.abs(spots[i][0] - c) < 3 && spots[i][1] === r) spots.splice(i, 1);
      foes.push(newFoe(kind, c * CW + CW / 2, TOPY + (r + 1) * CH, rnd() < 0.5 ? -1 : 1));
    }
  }
  // The blocks walling an owlet in: break any one of them and she gets out.
  function ringOf(o) {
    const start = idx(colOf(o.x), rowOf(o.y - 1)), seen = new Set([start]), ring = new Set(), q = [start];
    while (q.length) {
      const i = q.pop(), c = i % COLS, r = Math.floor(i / COLS);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc, nr = r + dr;
        if (!inStack(nc, nr)) return { ring: [], inside: seen };  // open to the outside already: she needs a touch
        const j = idx(nc, nr);
        if (grid[j]) { if (grid[j] !== BEAM) ring.add(j); }
        else if (!seen.has(j)) { seen.add(j); q.push(j); if (seen.size > 80) return { ring: [], inside: new Set() }; }
      }
    }
    return { ring: [...ring], inside: seen };
  }
  const FOE = {
    mouse:  { hp: 1, pts: 100, speed: 22, r: 4.4, color: '#b9aa9b', drop: 0.08 },
    beetle: { hp: 2, pts: 150, speed: 11, r: 4.2, color: '#7c5cc4', drop: 0.15 },
    badger: { hp: 3, pts: 300, speed: 7,  r: 5.6, color: '#7b8494', drop: 0.5 },
    bat:    { hp: 1, pts: 250, speed: 0,  r: 5,   color: '#5b4a78', drop: 0.2 },
  };
  function newFoe(kind, x, footY, dir) {
    return { kind, x, footY, dir, vy: 0, hp: FOE[kind].hp, falling: false, patchT: rand(3, 7), digT: 0, ph: rand(0, 6), flash: 0, out: false };
  }
  // A block takes a hit; true if it gave way.
  function hitCell(c, r, power = 1) {
    if (!inStack(c, r)) return false;
    const i = idx(c, r), t = grid[i];
    if (t === EMPTY) return false;
    if (t === BEAM) { audio.beam(); return false; }
    hp[i] = Math.max(0, hp[i] - power);
    const x = c * CW + CW / 2, y = TOPY + r * CH + CH / 2;
    if (hp[i] > 0) { audio.hay(true); straw(x, y, 2); return false; }
    grid[i] = EMPTY;
    addScore(t === PACKED ? 3 : t === CRATE ? 10 : 1);
    if (t === CRATE) { audio.crate(); dropJar(x, y); for (let k = 0; k < 6; k++) parts.push({ x, y, vx: rand(-60, 60), vy: rand(-60, 20), g: 200, life: 0.6, max: 0.6, color: '#8b5a2b', size: 1.6 }); }
    else { audio.hay(t === PACKED); straw(x, y, 3); }
    return true;
  }
  function straw(x, y, n) { for (let k = 0; k < n; k++) parts.push({ x, y, vx: rand(-40, 40), vy: rand(-40, 30), g: 160, life: rand(0.3, 0.6), max: 0.6, color: pick(['#e0bd66', '#d9b35a', '#f3dc9a']), size: 1.2, straw: true, rot: rand(0, 3) }); }
  function blast(x, y) {
    audio.boom();
    const c0 = colOf(x), r0 = rowOf(y);
    for (let r = r0 - 3; r <= r0 + 3; r++) for (let c = c0 - 3; c <= c0 + 3; c++) if ((c - c0) ** 2 + ((r - r0) * 0.8) ** 2 <= 9) { if (cellAt(c, r) !== BEAM) hitCell(c, r, 9); }
    for (const f of foes.slice()) if (dist(f.x, f.footY - 4, x, y) < 30) hurtFoe(f, 9);
    for (let k = 0; k < 24; k++) { const a = rand(0, Math.PI * 2), v = rand(30, 130); parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 60, life: 0.5, max: 0.5, color: pick(['#fde68a', '#fb923c', '#ffffff']), size: 1.6 }); }
  }

  // ---- critters -----------------------------------------------------------------------------------
  function hurtFoe(f, dmg = 1) {
    f.hp -= dmg; f.flash = 0.15;
    if (f.hp > 0) { audio.bonk(); return; }
    const k = FOE[f.kind];
    addScore(k.pts, f.x, f.footY - 10, true);
    audio.squeak(f.kind);
    for (let i = 0; i < 10; i++) parts.push({ x: f.x, y: f.footY - 4, vx: rand(-70, 70), vy: rand(-80, 10), g: 200, life: 0.6, max: 0.6, color: pick(['#ffffff', k.color, '#fde68a']), size: 1.3 });
    if (Math.random() < k.drop) dropJar(f.x, f.footY - 4);
    foes.splice(foes.indexOf(f), 1);
  }
  function updateFoe(f, dt) {
    const k = FOE[f.kind];
    f.flash = Math.max(0, f.flash - dt);
    if (f.kind === 'bat') { updateBat(f, dt); return; }
    if (f.falling) {
      f.vy = Math.min(220, f.vy + 380 * dt);
      const was = f.footY;
      f.footY += f.vy * dt;
      const c = colOf(f.x), r = rowOf(f.footY);
      if (f.footY < STACK_BOTTOM && solid(c, r) && rowOf(was) < r) { f.footY = TOPY + r * CH; f.falling = false; f.vy = 0; return; }
      // out of the bottom of the stack: catch it on her wings for the points, or it runs off
      if (f.footY > STACK_BOTTOM) f.out = true;
      if (owl && f.out && Math.abs(f.x - owl.x) < owl.w + 4 && f.footY > owl.y - 8 && f.footY < owl.y + 10) {
        const pts = FOE[f.kind].pts * 2;
        addScore(pts, owl.x, owl.y - 22, true);
        texts.push({ x: owl.x, y: owl.y - 36, text: 'caught!', color: '#86efac', life: 0.9, max: 0.9, size: 12 });
        audio.squeak(f.kind); owl.flap = 0.3;
        foes.splice(foes.indexOf(f), 1);
        return;
      }
      if (f.footY > FH - FLOOR) { foes.splice(foes.indexOf(f), 1); texts.push({ x: f.x, y: FH - FLOOR - 6, text: 'ran off', color: '#94a3b8', life: 0.9, max: 0.9, size: 10 }); }
      return;
    }
    const br = rowOf(f.footY - 0.5), tall = f.kind === 'badger';
    const ahead = colOf(f.x + f.dir * (k.r + 1.5));
    const blocked = ahead < 0 || ahead >= COLS || solid(ahead, br) || (tall && solid(ahead, br - 1));
    if (blocked) {
      if (f.kind === 'badger' && ahead >= 0 && ahead < COLS && cellAt(ahead, br) !== BEAM && cellAt(ahead, br - 1) !== BEAM) {
        // badgers chew straight through
        f.digT += dt;
        if (f.digT > 0.8) { f.digT = 0; for (const rr of [br, br - 1]) if (inStack(ahead, rr) && grid[idx(ahead, rr)] !== EMPTY) { grid[idx(ahead, rr)] = EMPTY; straw(ahead * CW + 5, TOPY + rr * CH + 3, 2); } }
      } else f.dir = -f.dir;
    } else f.x += f.dir * k.speed * dt;
    f.x = clamp(f.x, 3, FW - 3);
    if (!solid(colOf(f.x), br + 1)) { f.falling = true; f.vy = 0; return; }
    // mice stuff hay back into the tunnel behind them (until the owlets are all out: then they panic)
    if (f.kind === 'mouse' && !allFreeAt) {
      f.patchT -= dt;
      if (f.patchT <= 0) {
        f.patchT = rand(5, 9) * Math.max(0.5, 1 - level * 0.05);
        const c = colOf(f.x) - f.dir * 2;
        for (const rr of [br, br - 1]) {
          if (!inStack(c, rr) || grid[idx(c, rr)] !== EMPTY) continue;
          const cx = c * CW + 5, cy = TOPY + rr * CH + 3.5;
          if (balls.some(b => dist(b.x, b.y, cx, cy) < 16) || owlets.some(o => !o.freed && dist(o.x, o.y - 5, cx, cy) < 14) || foes.some(o => o !== f && dist(o.x, o.footY - 3, cx, cy) < 10)) continue;
          grid[idx(c, rr)] = HAY; hp[idx(c, rr)] = 1; fresh[idx(c, rr)] = 1;
          audio.patch();
        }
      }
    }
  }

  // Bats flit about the open air, turning a little at random and veering off hay and walls.
  function updateBat(f, dt) {
    const a = Math.atan2(f.vy, f.vx) + (Math.random() - 0.5) * 5 * dt;
    f.vx = Math.cos(a) * f.sp; f.vy = Math.sin(a) * f.sp;
    const nx = f.x + f.vx * dt, ny = f.y + f.vy * dt, low = owlY() - 75;
    if (nx < 8 || nx > FW - 8 || !airAt(nx, f.y, 7)) f.vx = -f.vx; else f.x = nx;
    if (ny < 8 || ny > low || !airAt(f.x, ny, 7)) f.vy = -f.vy; else f.y = ny;
    if (f.y > low + 4) f.y -= 30 * dt; // if the hay around it went, it never sinks toward the owl
    f.footY = f.y + FOE.bat.r * 0.9;
  }
  // ---- hoots (the balls) --------------------------------------------------------------------------
  function newBall(stuck) { return { x: owl.x, y: owl.y - 9, vx: 0, vy: 0, stuck, off: rand(-6, 6), trail: [], punch }; }
  function launch() {
    for (const b of balls) if (b.stuck) {
      b.stuck = false;
      const a = clamp(b.off / owl.w, -0.6, 0.6) + rand(-0.15, 0.15);
      b.vx = Math.sin(a) * speed; b.vy = -Math.cos(a) * speed;
      audio.wings(0);
    }
  }
  // Blocks the ball would overlap at (x, y).
  function blocksAt(x, y) {
    const out = [];
    const c0 = colOf(x - BR), c1 = colOf(x + BR - 0.001), r0 = rowOf(y - BR), r1 = rowOf(y + BR - 0.001);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (solid(c, r)) out.push([c, r]);
    return out;
  }
  // Move along one axis; bounce off whatever's there (or bore through it).
  function moveAxis(b, dx, dy) {
    const nx = b.x + dx, ny = b.y + dy;
    const hits = blocksAt(nx, ny);
    if (!hits.length) { b.x = nx; b.y = ny; return; }
    const beam = hits.some(([c, r]) => cellAt(c, r) === BEAM);
    if (fx.drill > 0 && !beam) { for (const [c, r] of hits) hitCell(c, r, 9); b.x = nx; b.y = ny; return; }
    // fresh off her wings, a hoot punches through a little loose hay before it bounces
    // (packed hay costs two)
    const cost = hits.reduce((n, [c, r]) => n + (cellAt(c, r) === HAY ? 1 : cellAt(c, r) === PACKED ? packedHp : 99), 0);
    if (b.punch >= cost) { b.punch -= cost; for (const [c, r] of hits) hitCell(c, r, 2); b.x = nx; b.y = ny; return; }
    if (dx) b.vx = -b.vx; else b.vy = -b.vy;
    // the block nearest the middle of the hoot takes the hit
    let best = hits[0], bd = 1e9;
    for (const h of hits) { const d = dist(h[0] * CW + 5, TOPY + h[1] * CH + 3.5, nx, ny); if (d < bd) { bd = d; best = h; } }
    if (fx.blast > 0 && cellAt(best[0], best[1]) !== BEAM) { fx.blast--; blast(best[0] * CW + 5, TOPY + best[1] * CH + 3.5); }
    else hitCell(best[0], best[1]);
  }
  function keepAngle(b) { // never too flat, so a hoot can't skate sideways forever
    const s = Math.hypot(b.vx, b.vy) || speed, min = 0.28 * s;
    if (Math.abs(b.vy) < min) { b.vy = (b.vy < 0 ? -1 : 1) * min; b.vx = Math.sign(b.vx || 1) * Math.sqrt(Math.max(0, s * s - min * min)); }
  }
  function updateBall(b, dt) {
    if (b.stuck) { b.x = owl.x + b.off; b.y = owl.y - 9; return; }
    // a hoot that's been away from her wings a while gets faster while it's up in the stack, so it never
    // dawdles up there; back down below the stack it's its usual speed again, so it stays fair to catch
    b.away = (b.away || 0) + dt;
    // the glow eases toward how much punch-through is left, so you can watch it shrink as she digs
    const pw = fx.drill > 0 ? 1 : clamp(b.punch / punch, 0, 1);
    b.glow = b.glow == null ? pw : b.glow + (pw - b.glow) * Math.min(1, dt * 14);
    b.hot = b.y < STACK_BOTTOM ? clamp((b.away - 2) / 4, 0, 1) : 0;
    const k = (fx.slow > 0 ? 0.65 : 1) * (1 + b.hot);
    // keep its speed matched to the level's (it rises a little with each bounce off her wings)
    const s = Math.hypot(b.vx, b.vy) || 1; b.vx *= speed / s; b.vy *= speed / s;
    const travel = speed * k * dt, n = Math.max(1, Math.ceil(travel / 2)), sub = dt * k / n;
    for (let i = 0; i < n; i++) {
      moveAxis(b, b.vx * sub, 0);
      moveAxis(b, 0, b.vy * sub);
      if (b.x < BR) { b.x = BR; b.vx = Math.abs(b.vx); audio.wall(); }
      if (b.x > FW - BR) { b.x = FW - BR; b.vx = -Math.abs(b.vx); audio.wall(); }
      if (b.y < BR) { b.y = BR; b.vy = Math.abs(b.vy); audio.wall(); }
      // her wings
      const top = owl.y - 6;
      if (b.vy > 0 && b.y + BR >= top && b.y - BR <= top + 7 && Math.abs(b.x - owl.x) <= owl.w + BR) {
        const a = clamp((b.x - owl.x) / owl.w, -1, 1) * 1.05;
        speed = Math.min(baseSpeed + 55, speed + 1.2);
        b.vx = Math.sin(a) * speed; b.vy = -Math.cos(a) * speed; b.y = top - BR; b.punch = punch; b.away = 0;
        owl.flap = 0.25; audio.wings(Math.round(a * 10)); audio.calm();
      }
      // critters
      for (const f of foes) {
        const fy = f.footY - FOE[f.kind].r * 0.9, d = dist(b.x, b.y, f.x, fy), rr = FOE[f.kind].r + BR;
        if (d < rr) {
          if (fx.drill <= 0) { const nx = (b.x - f.x) / (d || 1), ny = (b.y - fy) / (d || 1), dot = b.vx * nx + b.vy * ny; if (dot < 0) { b.vx -= 2 * dot * nx; b.vy -= 2 * dot * ny; } b.x = f.x + nx * rr; b.y = fy + ny * rr; }
          hurtFoe(f, fx.drill > 0 ? 9 : 1);
          break;
        }
      }
      // owlets: one touch and they're free
      for (const o of owlets) if (!o.freed && dist(b.x, b.y, o.x, o.y - 5) < 9 + BR) freeOwlet(o);
    }
    keepAngle(b);
    b.trail.push(b.x, b.y); while (b.trail.length > 12 + Math.round(b.hot * 8) * 2) b.trail.splice(0, 2);
  }
  function freeOwlet(o) {
    o.freed = true; o.t = 0;
    addScore(500, o.x, o.y - 14, true);
    audio.owlet();
    texts.push({ x: o.x, y: o.y - 26, text: 'free!', color: '#fde68a', life: 1, max: 1, size: 12 });
    // the last owlet out, but critters still about: say what's left
    if (owlets.every(q => q.freed)) allFreeAt = time;
    if (owlets.every(q => q.freed) && foes.length) {
      for (let i = texts.length - 1; i >= 0; i--) if (texts[i].still) texts.splice(i, 1);
      texts.push({ x: FW / 2, y: STACK_BOTTOM + 50, text: `All owlets free! Now ${critters(foes.length)} to go`, color: '#86efac', life: 2.4, max: 2.4, size: 14, still: true });
    }
  }
  // What it takes to clear the level: "Free 2 owlets · chase out 2 mice"
  const critters = n => foes.every(f => f.kind === 'mouse') ? `${n} ${n === 1 ? 'mouse' : 'mice'}` : `${n} ${n === 1 ? 'critter' : 'critters'}`;
  function goalText() {
    const n = owlets.length;
    return `Free ${n} ${n === 1 ? 'owlet' : 'owlets'} · chase out ${critters(foes.length)}`;
  }

  // ---- power-ups ----------------------------------------------------------------------------------
  const JARS = [['triple', 3], ['wide', 3], ['drill', 2], ['slow', 2], ['blast', 2], ['life', 0.6]];
  const JAR_LOOK = { triple: ['#fde047', '3'], wide: ['#86efac', '↔'], drill: ['#fb923c', '↑'], slow: ['#7dd3fc', '~'], blast: ['#f87171', '*'], life: ['#f0abfc', '+'] };
  function dropJar(x, y) {
    let t = rand(0, JARS.reduce((a, j) => a + j[1], 0));
    for (const [kind, w] of JARS) { t -= w; if (t <= 0) { drops.push({ x, y, kind, t: 0 }); return; } }
  }
  function catchJar(d) {
    const msg = { triple: 'Triple hoot!', wide: 'Wide wings!', drill: 'Drill hoot!', slow: 'Slow hoots', blast: 'Blast hoots!', life: 'Extra owl!' }[d.kind];
    if (d.kind === 'triple') {
      const add = [];
      for (const b of balls) {
        if (b.stuck) continue;
        for (const da of [-0.4, 0.4]) { if (balls.length + add.length >= 8) break; const a = Math.atan2(b.vy, b.vx) + da; add.push({ x: b.x, y: b.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, stuck: false, off: 0, trail: [], punch }); }
      }
      if (!add.length) { launch(); for (const b of balls) for (const da of [-0.4, 0.4]) { const a = Math.atan2(b.vy, b.vx) + da; add.push({ x: b.x, y: b.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, stuck: false, off: 0, trail: [], punch }); } }
      balls.push(...add);
    } else if (d.kind === 'wide') fx.wide = 15;
    else if (d.kind === 'drill') fx.drill = 7;
    else if (d.kind === 'slow') fx.slow = 10;
    else if (d.kind === 'blast') fx.blast = 3;
    else if (d.kind === 'life') { if (lives < 6) lives++; audio.life(); }
    if (d.kind !== 'life') audio.power();
    addScore(50);
    texts.push({ x: owl.x, y: owl.y - 26, text: msg, color: JAR_LOOK[d.kind][0], life: 1.2, max: 1.2, size: 13 });
  }

  // ---- scoring and flow ---------------------------------------------------------------------------
  function addScore(n, x, y, show) {
    score += n;
    if (show) texts.push({ x, y, text: String(n), color: n >= 300 ? '#fde68a' : '#e2e8f0', life: 0.8, max: 0.8, size: n >= 300 ? 13 : 11 });
    if (score > best) best = score;
    hud();
  }
  function newOwl() { return { x: FW / 2, y: owlY(), tx: null, w: 22, flap: 0 }; }
  function startLevel(n) {
    level = n;
    makeLevel(n);
    baseSpeed = Math.min(300, 185 + (n - 1) * 12); speed = baseSpeed;
    fx = { drill: 0, slow: 0, wide: 0, blast: 0 };
    balls = [newBall(true)]; drops.length = 0;
    clearAt = -1; lostAt = -1; allFreeAt = 0;
    for (let i = texts.length - 1; i >= 0; i--) if (texts[i].still) texts.splice(i, 1);
    audio.level();
    texts.push({ x: FW / 2, y: STACK_BOTTOM + 40, text: `Level ${n}: ${levelName(n)}`, color: '#e9d5ff', life: 2.6, max: 2.6, size: 22, still: true });
    texts.push({ x: FW / 2, y: STACK_BOTTOM + 62, text: goalText(), color: '#fde68a', life: 3.4, max: 3.4, size: 14, still: true });
    hud();
  }
  function update(dt) {
    owl.y = owlY();
    owl.flap = Math.max(0, owl.flap - dt);
    for (const k of ['drill', 'slow', 'wide']) fx[k] = Math.max(0, fx[k] - dt);
    const w = (fx.wide > 0 ? 34 : 22) + (level === 1 ? 6 : 0); owl.w += (w - owl.w) * Math.min(1, dt * 8);
    if (keys.left || keys.right) { owl.tx = null; owl.x += ((keys.right ? 1 : 0) - (keys.left ? 1 : 0)) * 260 * dt; }
    else if (owl.tx != null) owl.x += clamp(owl.tx - owl.x, -620 * dt, 620 * dt);
    owl.x = clamp(owl.x, owl.w * 0.6, FW - owl.w * 0.6);
    for (const b of balls.slice()) updateBall(b, dt);
    for (let i = balls.length - 1; i >= 0; i--) if (balls[i].y > FH + 8) balls.splice(i, 1);
    if (!balls.length && lostAt < 0 && clearAt < 0) {
      lostAt = time; lives--; audio.lose();
      fx = { drill: 0, slow: 0, wide: 0, blast: 0 };
      if (lives <= 0) overAt = time;
      else texts.push({ x: FW / 2, y: STACK_BOTTOM + 40, text: lives === 1 ? 'Last owl!' : `${lives} owls left`, color: '#fca5a5', life: 1.4, max: 1.4, size: 15, still: true });
    }
    if (lostAt >= 0 && lives > 0 && time - lostAt > 1.2) { lostAt = -1; speed = baseSpeed; balls = [newBall(true)]; }
    for (const f of foes.slice()) updateFoe(f, dt);
    for (const o of owlets) { if (o.freed) o.t += dt; else if (o.ring && o.ring.some(i => !grid[i])) freeOwlet(o); }
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.y += 60 * dt; d.t += dt;
      if (Math.abs(d.x - owl.x) < owl.w + 6 && Math.abs(d.y - owl.y) < 10) { catchJar(d); drops.splice(i, 1); }
      else if (d.y > FH) drops.splice(i, 1);
    }
    for (let i = 0; i < fresh.length; i++) if (fresh[i] > 0) fresh[i] = Math.max(0, fresh[i] - dt);
    if (clearAt < 0 && owlets.every(o => o.freed) && !foes.length) {
      clearAt = time;
      const bonus = 500 * level;
      addScore(bonus);
      audio.clear();
      texts.push({ x: FW / 2, y: STACK_BOTTOM + 36, text: `Haystack clear! +${bonus}`, color: '#fde68a', life: 2.2, max: 2.2, size: 17, still: true });
    }
    if (clearAt >= 0 && time - clearAt > 2.4) startLevel(level + 1);
    if (overAt >= 0 && time - overAt > 1.4) gameOver();
  }
  function updateFx(dt) {
    for (const p of parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; }
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life <= 0) parts.splice(i, 1);
    for (const t of texts) { t.life -= dt; if (!t.still) t.y -= 18 * dt; }
    for (let i = texts.length - 1; i >= 0; i--) if (texts[i].life <= 0) texts.splice(i, 1);
  }

  // ---- drawing ------------------------------------------------------------------------------------
  const HAY_TONES = ['#d9b35a', '#cfa64c', '#e0bd66'], PACK_TONES = ['#a8792f', '#b5853a'];
  function draw() {
    const d = DPR();
    ctx.setTransform(d, 0, 0, d, 0, 0);
    // the barn inside at night: dark boards, moonlight through a gap
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#120d16'); g.addColorStop(1, '#22182a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.translate(OX, OY); ctx.scale(S, S);
    ctx.strokeStyle = 'rgba(120,90,70,0.12)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = 0; x <= FW; x += 15) { ctx.moveTo(x, -OY / S); ctx.lineTo(x, FH); }
    ctx.stroke();
    const beam = ctx.createLinearGradient(40, 0, 140, FH);
    beam.addColorStop(0, 'rgba(226,232,255,0.10)'); beam.addColorStop(1, 'rgba(226,232,255,0)');
    ctx.fillStyle = beam; ctx.beginPath(); ctx.moveTo(30, -OY / S); ctx.lineTo(80, -OY / S); ctx.lineTo(230, FH); ctx.lineTo(150, FH); ctx.closePath(); ctx.fill();
    // the roof above the stack: a dark truss, and a beam across the top of the field
    const top = -OY / S;
    if (top < -4) {
      ctx.strokeStyle = '#2a1c12'; ctx.lineWidth = 5; ctx.beginPath();
      ctx.moveTo(0, 2); ctx.lineTo(FW / 2, top); ctx.lineTo(FW, 2);
      ctx.moveTo(FW / 2, top); ctx.lineTo(FW / 2, 2);
      ctx.moveTo(FW / 4, (top + 2) / 2); ctx.lineTo(FW / 2, 2); ctx.lineTo(FW * 3 / 4, (top + 2) / 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#3a2618'; ctx.fillRect(0, 0, FW, 4);
    ctx.fillStyle = '#4e3421'; ctx.fillRect(0, 3, FW, 1.5);
    drawStack();
    for (const o of owlets) drawOwlet(o);
    for (const f of foes) drawFoe(f);
    for (const dp of drops) drawJar(dp);
    drawFloor();
    drawOwl();
    for (const b of balls) drawBall(b);
    for (const p of parts) {
      ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.color;
      if (p.straw) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot + p.life * 6); ctx.fillRect(-2.2, -0.5, 4.4, 1); ctx.restore(); }
      else ctx.fillRect(p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
    }
    ctx.globalAlpha = 1; ctx.textAlign = 'center';
    for (const t of texts) {
      ctx.globalAlpha = Math.min(1, t.life / t.max * 2.5);
      ctx.font = `600 ${t.size}px "IBM Plex Sans", sans-serif`;
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,8,20,0.85)'; ctx.fillStyle = t.color;
      ctx.strokeText(t.text, t.x, t.y); ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
    if (mode === 'play' && balls.some(b => b.stuck) && lostAt < 0) {
      ctx.font = '600 10px "IBM Plex Mono", monospace'; ctx.fillStyle = `rgba(233,213,255,${0.6 + 0.3 * Math.sin(time * 4)})`;
      ctx.fillText(document.body.classList.contains('touch') ? 'tap to let the hoot go' : 'click or Space to let the hoot go', FW / 2, owl.y - 30);
    }
    ctx.textAlign = 'left';
    ctx.restore();
    if (OX > 2) { ctx.fillStyle = 'rgba(4,3,8,0.5)'; ctx.fillRect(0, 0, OX, H); ctx.fillRect(OX + FW * S, 0, W - OX - FW * S, H); }
  }
  function drawStack() {
    // tunnels first: inside the stack (hay above and below in that column) it's dark where the hay's gone;
    // outside it, and once a column is eaten away from the bottom, you see the barn
    ctx.fillStyle = '#2a1c12';
    for (let c = 0; c < COLS; c++) {
      let r0 = -1, r1 = -1;
      for (let r = 0; r < ROWS; r++) if (grid[idx(c, r)]) { if (r0 < 0) r0 = r; r1 = r; }
      for (let r = r0 + 1; r < r1; r++) if (!grid[idx(c, r)] && inside[idx(c, r)]) ctx.fillRect(c * CW, TOPY + r * CH, CW, CH);
    }
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const i = idx(c, r), t = grid[i];
      if (!t) continue;
      const x = c * CW, y = TOPY + r * CH, v = (c * 7 + r * 13) % 3;
      if (t === HAY) ctx.fillStyle = fresh[i] > 0 ? '#f3dc9a' : HAY_TONES[v];
      else if (t === PACKED) ctx.fillStyle = hp[i] >= packedHp ? PACK_TONES[v % 2] : '#c99a48';
      else if (t === CRATE) ctx.fillStyle = '#7a4a22';
      else ctx.fillStyle = '#5b3a1e';
      ctx.fillRect(x, y, CW + 0.4, CH + 0.4);
      if (t === CRATE) {
        ctx.strokeStyle = '#b07a3e'; ctx.lineWidth = 0.8; ctx.strokeRect(x + 0.8, y + 0.8, CW - 1.6, CH - 1.6);
        ctx.fillStyle = `rgba(253,224,71,${0.6 + 0.3 * Math.sin(time * 4 + c)})`; ctx.fillRect(x + 4, y + 2.5, 2, 2);
      } else if (t === BEAM) { ctx.fillStyle = '#6f4826'; ctx.fillRect(x, y, CW + 0.4, 1.4); ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + (c % 2 ? 2 : 6), y + 3.5, 3, 0.8); }
    }
    // straw strokes and twine, and a shadow under each overhang so the tunnels read
    ctx.strokeStyle = 'rgba(120,80,30,0.45)'; ctx.lineWidth = 0.6; ctx.beginPath();
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const t = grid[idx(c, r)];
      if ((t === HAY || t === PACKED) && (c * 5 + r * 3) % 4 === 0) { const x = c * CW, y = TOPY + r * CH; ctx.moveTo(x + 2, y + 2); ctx.lineTo(x + 6, y + 4.5); }
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (let r = 1; r < ROWS - 1; r++) for (let c = 0; c < COLS; c++) if (!grid[idx(c, r)] && grid[idx(c, r - 1)]) ctx.fillRect(c * CW, TOPY + r * CH, CW, 2);
    ctx.fillStyle = 'rgba(90,55,20,0.6)';
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (grid[idx(c, r)] === PACKED && hp[idx(c, r)] >= packedHp && c % 3 === 1) ctx.fillRect(c * CW + 4, TOPY + r * CH, 1, CH);
    // the bottom edge of the stack: loose straw hanging down
    ctx.strokeStyle = 'rgba(224,189,102,0.5)'; ctx.beginPath();
    for (let c = 0; c < COLS; c++) {
      let r = ROWS - 1; while (r >= 0 && !grid[idx(c, r)]) r--;
      if (r < 0 || grid[idx(c, r)] === BEAM) continue;
      const yb = TOPY + (r + 1) * CH;
      for (let k = 0; k < 3; k++) { const x = c * CW + 2 + k * 3; ctx.moveTo(x, yb); ctx.lineTo(x + ((c + k) % 3 - 1), yb + 2 + (c * 7 + k) % 3); }
    }
    ctx.stroke();
  }
  function drawOwlet(o) {
    if (o.freed) {
      // she flies up out of the stack, and away
      if (o.t > 2) return;
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - o.t / 2);
      ctx.translate(o.x + Math.sin(o.t * 6) * 6, o.y - 5 - o.t * 90); const s = 0.38; ctx.scale(s, s);
      drawEnemyShape(ctx, { r: R12, shape: 'nightowl' }, 0, 0, -Math.PI / 2, time * 1.5, 0, '#c9915e');
      ctx.restore(); return;
    }
    // a nest, with a glow so you can find her in the hay
    const gl = ctx.createRadialGradient(o.x, o.y - 5, 1, o.x, o.y - 5, 16);
    gl.addColorStop(0, 'rgba(253,230,138,0.35)'); gl.addColorStop(1, 'rgba(253,230,138,0)');
    ctx.fillStyle = gl; ctx.fillRect(o.x - 16, o.y - 21, 32, 32);
    ctx.fillStyle = '#7a5a34'; ctx.beginPath(); ctx.ellipse(o.x, o.y - 1, 9, 2.8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(o.x, o.y - 6); const s = 0.42; ctx.scale(s, s);
    drawEnemyShape(ctx, { r: R12, shape: 'owlet' }, 0, Math.sin(time * 3 + o.x) * 1.5, Math.PI / 2, time * 0.5, o.x, '#c9915e');
    ctx.restore();
  }
  function drawFoe(f) {
    const k = FOE[f.kind], col = f.flash > 0 ? '#ffffff' : k.color;
    if (allFreeAt && time - allFreeAt > 15 && !f.out) { const p = 0.4 + 0.3 * Math.sin(time * 5); ctx.strokeStyle = `rgba(253,224,71,${p})`; ctx.lineWidth = 1.5; circle(ctx, f.x, f.kind === 'bat' ? f.y : f.footY - k.r, k.r + 6 + Math.sin(time * 5) * 1.5); ctx.stroke(); }
    if (f.kind === 'bat') { drawBat(f.x, f.y, time + f.ph, f.flash > 0); return; }
    if (f.out) { ctx.strokeStyle = `rgba(134,239,172,${0.5 + 0.3 * Math.sin(time * 12)})`; ctx.lineWidth = 1.2; circle(ctx, f.x, f.footY - k.r, k.r + 4); ctx.stroke(); }
    const y = f.footY - k.r * (f.kind === 'badger' ? 1.1 : 0.75);
    if (f.kind === 'beetle') { ctx.save(); ctx.translate(f.x, y + 0.5); ctx.scale(0.95, 0.75); drawEnemyShape(ctx, { r: k.r, shape: 'beetle' }, 0, 0, f.dir > 0 ? 0 : Math.PI, f.falling ? 0 : time, f.ph, col); ctx.restore(); }
    else drawEnemyShape(ctx, { r: k.r, shape: f.kind }, f.x, y, f.dir > 0 ? 0 : Math.PI, f.falling ? 0 : time, f.ph, col);
    if (f.kind !== 'mouse' && f.hp < k.hp) { ctx.fillStyle = '#fca5a5'; for (let i = 0; i < f.hp; i++) ctx.fillRect(f.x - 4 + i * 3, y - k.r - 4, 2, 2); }
  }
  // A bat: scalloped wings that beat, big ears, small red eyes.
  function drawBat(x, y, t, flash) {
    ctx.save(); ctx.translate(x, y); ctx.scale(0.62, 0.62);
    const fl = Math.sin(t * 12);
    ctx.fillStyle = flash ? '#ffffff' : '#5b4a78'; ctx.strokeStyle = 'rgba(226,232,240,0.45)'; ctx.lineWidth = 1;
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
    ctx.fillStyle = '#f87171'; circle(ctx, -1.6, -1, 1); ctx.fill(); circle(ctx, 1.6, -1, 1); ctx.fill();
    ctx.restore();
  }
  function drawJar(dp) {
    const [col, glyph] = JAR_LOOK[dp.kind], p = 0.7 + 0.3 * Math.sin(dp.t * 6);
    const gl = ctx.createRadialGradient(dp.x, dp.y, 1, dp.x, dp.y, 15);
    gl.addColorStop(0, col + '88'); gl.addColorStop(1, col + '00');
    ctx.globalAlpha = p; ctx.fillStyle = gl; ctx.fillRect(dp.x - 15, dp.y - 15, 30, 30); ctx.globalAlpha = 1;
    roundRectPath(ctx, dp.x - 6, dp.y - 7, 12, 15, 3);
    ctx.fillStyle = 'rgba(254,249,195,0.3)'; ctx.fill(); ctx.strokeStyle = 'rgba(226,232,240,0.85)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#5b3a29'; ctx.fillRect(dp.x - 5, dp.y - 9.5, 10, 3);
    ctx.fillStyle = col; ctx.font = '600 9px "IBM Plex Mono", monospace'; ctx.textAlign = 'center';
    ctx.fillText(glyph, dp.x, dp.y + 4); ctx.textAlign = 'left';
  }
  function drawBall(b) {
    const drill = fx.drill > 0, hot = b.hot || 0;
    const col = drill ? '251,146,60' : fx.blast > 0 ? '248,113,113' : hot > 0.05 ? `254,${Math.round(249 - hot * 120)},${Math.round(195 - hot * 160)}` : '254,249,195';
    for (let i = 0; i < b.trail.length; i += 2) { ctx.globalAlpha = (i / b.trail.length) * 0.4; ctx.fillStyle = `rgb(${col})`; circle(ctx, b.trail[i], b.trail[i + 1], BR * (0.4 + i / b.trail.length * 0.5)); ctx.fill(); }
    ctx.globalAlpha = 1;
    // the glow is her punch-through: big and bright fresh off the wings, gone once she'll bounce off the next hay
    const g = b.stuck ? 1 : b.glow ?? 1, gr = BR + 0.5 + g * 11;
    if (g > 0.02) {
      const gl = ctx.createRadialGradient(b.x, b.y, 0.5, b.x, b.y, gr);
      gl.addColorStop(0, `rgba(${col},${0.25 + g * 0.45})`); gl.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = gl; ctx.fillRect(b.x - gr, b.y - gr, gr * 2, gr * 2);
    }
    circle(ctx, b.x, b.y, BR); ctx.fillStyle = `rgb(${col})`; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 0.8; circle(ctx, b.x, b.y, BR + 1.8 + Math.sin(time * 10) * 0.6); ctx.stroke();
  }
  function drawOwl() {
    ctx.save(); ctx.translate(owl.x, owl.y);
    const sx = owl.w / 22;
    const s = 0.9; ctx.scale(s * sx, s);
    drawEnemyShape(ctx, { r: R12, shape: 'nightowl' }, 0, 0, -Math.PI / 2, owl.flap > 0 ? time * 2.5 : time * 0.6, 0, '#a87b52');
    ctx.restore();
  }
  // The barn floor: owls left, owlets to free, critters left, and what's on.
  function drawFloor() {
    const y = FH - FLOOR;
    ctx.fillStyle = '#3a2618'; ctx.fillRect(0, y, FW, FLOOR + 40);
    ctx.fillStyle = '#4e3421'; ctx.fillRect(0, y, FW, 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = 20; x < FW; x += 37) { ctx.moveTo(x, y + 2); ctx.lineTo(x, FH + 40); }
    ctx.stroke();
    const my = y + FLOOR / 2;
    for (let i = 0; i < lives - 1 + (lostAt >= 0 ? 1 : 0) && i < 6; i++) { circle(ctx, 10 + i * 10, my, 3); ctx.fillStyle = '#fef9c3'; ctx.fill(); }
    // owlets: bright when free
    let x = FW / 2 - owlets.length * 7;
    for (const o of owlets) {
      ctx.save(); ctx.translate(x + 7, my + 1); ctx.scale(0.26, 0.26); ctx.globalAlpha = o.freed ? 1 : 0.35;
      drawEnemyShape(ctx, { r: R12, shape: 'owlet' }, 0, 0, 0, 0, 0, '#c9915e'); ctx.restore(); x += 14;
    }
    ctx.globalAlpha = 1;
    drawEnemyShape(ctx, { r: 3, shape: 'mouse' }, FW - 30, my, 0, 0, 0, '#b9aa9b');
    ctx.fillStyle = '#e2e8f0'; ctx.font = '600 9px "IBM Plex Mono", monospace'; ctx.fillText(`×${foes.length}`, FW - 22, my + 3);
    // what's on, above the floor
    ctx.font = '600 8px "IBM Plex Mono", monospace';
    let tx = 6;
    for (const [on, label, colr] of [[fx.wide, 'wide', '#86efac'], [fx.drill, 'drill', '#fb923c'], [fx.slow, 'slow', '#7dd3fc']]) if (on > 0) {
      ctx.globalAlpha = on < 3 && Math.floor(time * 6) % 2 ? 0.35 : 1; ctx.fillStyle = colr; ctx.fillText(`${label} ${Math.ceil(on)}`, tx, y - 4); tx += 44;
    }
    if (fx.blast > 0) { ctx.fillStyle = '#f87171'; ctx.fillText(`blast ×${fx.blast}`, tx, y - 4); }
    ctx.globalAlpha = 1;
  }

  // ---- header and cards ---------------------------------------------------------------------------
  const shown = {};
  function hud() {
    const v = { score, best, level: Math.max(1, level) };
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
    score = 0; lives = 3; overAt = -1;
    parts.length = 0; texts.length = 0;
    owl = newOwl();
    mode = 'play';
    $('#overlay').classList.add('hidden');
    startLevel(1);
  }
  function gameOver() {
    mode = 'over'; overAt = -1;
    const isBest = score > 0 && score >= best;
    try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* blocked */ }
    audio.over();
    const freed = owlets.filter(o => o.freed).length;
    showCard('Out of owls', isBest ? 'A new best!' : `Level ${level}: ${freed} of ${owlets.length} owlets freed, ${foes.length} ${foes.length === 1 ? 'critter' : 'critters'} left.`,
      `score <b>${score.toLocaleString()}</b> · level <b>${level}</b> · best <b>${best.toLocaleString()}</b>`, 'Play again', newGame);
  }
  function pause(on) {
    if (on && mode === 'play') {
      mode = 'pause'; ptr.down = false; keys.left = keys.right = false;
      showCard('Paused', `Level ${level} · ${score.toLocaleString()} points · ${lives} ${lives === 1 ? 'owl' : 'owls'} left`, null, 'Resume', resume);
    } else if (!on && mode === 'pause') resume();
  }
  function resume() { $('#overlay').classList.add('hidden'); mode = 'play'; last = performance.now(); }

  // ---- input --------------------------------------------------------------------------------------
  const keys = { left: false, right: false };
  const ptr = { down: false, id: null, sx: 0, ox: 0, px: 0, t0: 0, moved: 0 };
  const toField = ev => { const r = canvas.getBoundingClientRect(); return { x: (ev.clientX - r.left - OX) / S, y: (ev.clientY - r.top - OY) / S }; };
  stage.addEventListener('pointerdown', ev => {
    if (ev.pointerType !== 'mouse') document.body.classList.add('touch');
    if (ev.target.closest('.card')) return;
    audio.unlock();
    if (mode !== 'play' || !owl) return;
    if (ev.pointerType === 'mouse') { launch(); return; }
    const p = toField(ev);
    ptr.down = true; ptr.id = ev.pointerId; ptr.sx = p.x; ptr.ox = owl.x; ptr.px = ev.clientX; ptr.t0 = performance.now(); ptr.moved = 0;
    owl.tx = owl.x;
    try { stage.setPointerCapture(ev.pointerId); } catch (e) { /* fine */ }
  });
  stage.addEventListener('pointermove', ev => {
    if (mode !== 'play' || !owl) return;
    // a mouse: she follows it. A finger: she moves as far as it does, from wherever it went down.
    if (ev.pointerType === 'mouse') { owl.tx = clamp(toField(ev).x, 0, FW); return; }
    if (!ptr.down || ev.pointerId !== ptr.id) return;
    ptr.moved = Math.max(ptr.moved, Math.abs(ev.clientX - ptr.px));
    owl.tx = clamp(ptr.ox + (toField(ev).x - ptr.sx), 0, FW);
  });
  const up = ev => {
    if (ev.pointerId !== ptr.id) return;
    if (ptr.down && ptr.moved < 10 && performance.now() - ptr.t0 < 400) launch(); // a tap
    ptr.down = false; ptr.id = null;
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', ev => { if (ev.pointerId === ptr.id) { ptr.down = false; ptr.id = null; } });
  const LEFT = ['ArrowLeft', 'a', 'A'], RIGHT = ['ArrowRight', 'd', 'D'], GO = [' ', 'ArrowUp', 'w', 'W'];
  document.addEventListener('keydown', ev => {
    if (LEFT.includes(ev.key)) { keys.left = true; ev.preventDefault(); }
    else if (RIGHT.includes(ev.key)) { keys.right = true; ev.preventDefault(); }
    else if (GO.includes(ev.key)) {
      ev.preventDefault(); audio.unlock();
      if (mode === 'play') launch();
      else if (!ev.repeat && goAction && !$('#overlay').classList.contains('hidden')) goAction();
    } else if (ev.key === 'p' || ev.key === 'P' || ev.key === 'Escape') pause(mode === 'play');
    else if (ev.key === 'm' || ev.key === 'M') { audio.setMuted(!audio.muted); updateMuteBtn(); }
    else if (ev.key === 'Enter' && goAction && !$('#overlay').classList.contains('hidden')) { ev.preventDefault(); audio.unlock(); goAction(); }
  });
  document.addEventListener('keyup', ev => {
    if (LEFT.includes(ev.key)) keys.left = false;
    else if (RIGHT.includes(ev.key)) keys.right = false;
  });
  $('#btnGo').addEventListener('click', () => { audio.unlock(); if (goAction) goAction(); });
  window.ogPause = () => pause(true); // the ? help in the header (../defense/js/og.js)
  $('#btnPause').addEventListener('click', () => { if (mode === 'play') pause(true); else if (mode === 'pause') resume(); });
  $('#btnMute').addEventListener('click', () => { audio.setMuted(!audio.muted); updateMuteBtn(); audio.unlock(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
  window.addEventListener('blur', () => { keys.left = keys.right = false; });
  if (window.matchMedia && matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  window.addEventListener('resize', fit);

  // ---- loop ---------------------------------------------------------------------------------------
  function tick(now = last + 16.7) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (mode === 'play') { time += dt; update(dt); }
    else if (mode !== 'pause') time += dt;
    if (mode !== 'pause') updateFx(dt);
    draw();
  }
  function frame(now) { tick(now); requestAnimationFrame(frame); }
  fit();
  owl = newOwl();
  makeLevel(1); balls = [];
  hud();
  showCard('Haywire', $('#ovText').textContent, best ? `best <b>${best.toLocaleString()}</b>` : null, 'Play', newGame);
  updateMuteBtn();
  requestAnimationFrame(frame);
  window.owlhaywire = {
    get mode() { return mode; }, get owl() { return owl; }, get balls() { return balls; }, get foes() { return foes; }, get owlets() { return owlets; },
    get drops() { return drops; }, get level() { return level; }, get score() { return score; }, get lives() { return lives; }, set lives(v) { lives = v; },
    get fx() { return fx; }, get grid() { return grid; }, get FH() { return FH; }, get speed() { return speed; },
    COLS, ROWS, CW, CH, TOPY, keys, ptr, tick, newGame, startLevel, launch, dropJar, catchJar, makeLevel,
  };
})();
