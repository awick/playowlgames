/* Whisker Woods: an owl runs, climbs, ducks and swings through the night woods to bring
   the owlets home from the barn cats. Plain canvas; levels come from levels.js. */
(() => {
  'use strict';
  const T = 32;
  const STEP = 1 / 120;
  const DEFS = window.WOODS_LEVELS;
  const $ = s => document.querySelector(s);
  const cv = $('#woods'), ctx = cv.getContext('2d');
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const approach = (v, t, d) => v < t ? Math.min(t, v + d) : Math.max(t, v - d);
  const hash = (a, b = 0) => {
    let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  // ---- save: furthest level, best score per level, sound -----------------------------
  const SAVE_KEY = 'owlwoods.v1';
  const save = { unlocked: 1, best: [], muted: false };
  try { Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY)) || {}); } catch (e) { /* a fresh start */ }
  const store = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* private mode */ } };

  // ---- the owl's moves --------------------------------------------------------------------
  const P = {
    w: 18, h: 28, hDuck: 16,
    run: 150, accG: 1500, accA: 950,
    grav: 1500, jump: 520, cut: 0.45, maxFall: 640,
    glideFall: 150, glideTime: 0.5,   // hold ↑ (or Space) while falling to flutter
    climb: 115, coyote: 0.1, buffer: 0.13,
  };

  // ---- sound: all synthesized --------------------------------------------------------------
  const sfx = (() => {
    let ac = null, out = null, muted = !!save.muted;
    function ensure() {
      if (ac) return ac;
      try {
        ac = new (window.AudioContext || window.webkitAudioContext)();
        out = ac.createGain(); out.gain.value = 0.45; out.connect(ac.destination);
      } catch (e) { ac = null; }
      return ac;
    }
    function tone(f0, f1, dur, type = 'square', vol = 0.12, delay = 0) {
      if (muted) return;
      const a = ensure(); if (!a) return;
      const t0 = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t0);
      if (f1) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(out); o.start(t0); o.stop(t0 + dur + 0.03);
    }
    function noise(dur, vol, freq, delay = 0) {
      if (muted) return;
      const a = ensure(); if (!a) return;
      const n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
      s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8; g.gain.value = vol;
      s.connect(f); f.connect(g); g.connect(out); s.start(a.currentTime + delay);
    }
    return {
      unlock() { const a = ensure(); if (a && a.state === 'suspended') a.resume(); },
      get muted() { return muted; },
      setMuted(m) { muted = m; save.muted = m; store(); },
      jump: () => tone(300, 560, 0.12, 'square', 0.06),
      flap: () => noise(0.06, 0.08, 1400),
      land: () => noise(0.05, 0.06, 300),
      pick: () => { tone(880, 0, 0.06, 'square', 0.06); tone(1320, 0, 0.09, 'square', 0.06, 0.05); },
      fly: () => tone(1600, 2300, 0.07, 'sine', 0.07),
      life: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0, 0.12, 'triangle', 0.1, i * 0.07)),
      grab: () => noise(0.14, 0.12, 900),
      climb: () => noise(0.03, 0.04, 2200),
      stomp: () => { tone(320, 110, 0.15, 'square', 0.1); noise(0.08, 0.1, 500); },
      hurt: () => { tone(560, 90, 0.55, 'sawtooth', 0.1); noise(0.2, 0.08, 1200); },
      thud: () => noise(0.16, 0.16, 160),
      throw: () => tone(700, 380, 0.09, 'triangle', 0.06),
      check: () => { tone(988, 0, 0.1, 'triangle', 0.09); tone(1319, 0, 0.18, 'triangle', 0.09, 0.08); },
      yowl: () => { tone(480, 950, 0.2, 'sawtooth', 0.07); tone(950, 330, 0.45, 'sawtooth', 0.07, 0.2); },
      roar: () => { tone(110, 60, 0.9, 'sawtooth', 0.12); noise(0.9, 0.22, 140); },
      hit: () => { tone(220, 880, 0.12, 'square', 0.09); tone(660, 220, 0.3, 'sawtooth', 0.06, 0.1); },
      win: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0, i === 5 ? 0.5 : 0.14, 'triangle', 0.11, i * 0.11)),
      gate: () => { noise(0.3, 0.2, 200); tone(90, 50, 0.3, 'square', 0.08); },
    };
  })();

  // ---- input: arrow keys (WASD and Space too), or the touch pads ----------------------
  const keys = { left: false, right: false, up: false, down: false, jump: false };
  const pressed = { up: false, down: false, jump: false };
  const KEYMAP = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ' ': 'jump', a: 'left', d: 'right', w: 'up', s: 'down', A: 'left', D: 'right', W: 'up', S: 'down' };
  function press(k, on) {
    if (on && !keys[k] && k in pressed) pressed[k] = true;
    keys[k] = on;
  }

  // ---- the level being played --------------------------------------------------------------
  let G = null;
  let mode = 'menu';      // menu | play | pause
  const view = { w: 800, h: 448, s: 1, cssW: 800, cssH: 448, dpr: 1 };

  const tile = (tx, ty) => (tx < 0 || tx >= G.W) ? '#' : (ty < 0 || ty >= G.H) ? ' ' : G.grid[ty][tx];
  const solid = c => c === '#' || c === 'G';
  const oneWayTop = (tx, ty) => { const c = tile(tx, ty); return c === '=' || (c === 'H' && tile(tx, ty - 1) !== 'H'); };
  const floorAt = (tx, ty) => solid(tile(tx, ty)) || oneWayTop(tx, ty);

  function newOwl(p) {
    return { x: p.x, y: p.y, prevY: p.y, vx: 0, vy: 0, face: 1, ground: true, duck: false, climb: false, vine: null, vineF: 0, vineCool: 0,
      coyote: 0, buffer: 0, glide: 0, jumping: false, inv: 0, anim: 0, climbAnim: 0, landT: 0 };
  }
  const BOSS = {
    ginger: { name: 'Ginger', hp: 3, w: 46, h: 30,
      intro: 'Ginger the barn cat! She pounces where you stand. Dodge, then land on her while she washes or sees stars.' },
    mittens: { name: 'Mittens', hp: 3, w: 44, h: 28,
      intro: 'Mittens wants to play. Jump the rolling yarn, duck the flying yarn, and get up on the branch when she chases it.' },
    tuft: { name: 'Old Tuft', hp: 4, w: 64, h: 40,
      intro: 'Old Tuft, the bobcat. Dodge his pounces and the falling pinecones, then land on him while he pants.' },
  };
  function makeBoss(d) {
    const k = BOSS[d.type], x = (d.x + 0.5) * T, y = (d.row + 1) * T;
    return { type: d.type, name: k.name, intro: k.intro, x, y, hx: x, floor: y, w: k.w, h: k.h, hp: k.hp, max: k.hp, hits: 0,
      a0: (d.a0 + 1) * T, a1: (d.a1 + 1) * T, state: 'idle', t: 0, vx: 0, vy: 0, face: -1, n: 0, cd: 0, wall: false, flash: 0, gone: false };
  }

  function startLevel(i) {
    const L = DEFS[i]();
    const spot = p => ({ x: (p.x + 0.5) * T, y: (p.row + 1) * T });
    G = {
      li: i, L, W: L.w, H: L.h, grid: L.grid.map(r => r.slice()),
      t: 0, time: 0, score: 0, lives: 5, mice: 0, flies: 0, state: 'play', dieT: 0, wonT: 0, shake: 0,
      owl: newOwl(spot(L.start)), respawn: spot(L.start),
      ents: L.ents.map(spawnEnt), shots: [], parts: [], pops: [],
      vines: L.vines.map(v => ({ ...v, ax: v.x * T, ay: v.row * T, L: v.len * T, w: 2 * Math.PI / v.period })),
      checks: L.checks.map(c => ({ ...spot(c), lit: false })),
      goal: { ...spot(L.goal), free: !L.boss, hop: 0 },
      boss: L.boss ? makeBoss(L.boss) : null, arena: null, gate: [], banner: null,
      cam: { x: 0, y: 0 },
    };
    mode = 'play';
    hideCard();
    updCam(0, true);
    hud();
  }

  function spawnEnt(d) {
    const x = (d.x + 0.5) * T, y = (d.row + 1) * T;
    const e = { type: d.type, x, y, x0: x, y0: y, t: hash(d.x * 7, d.row) * 10, alive: true, face: -1, vx: 0, vy: 0 };
    switch (d.type) {
      case 'bat': e.range = (d.range || 3) * T; e.y = y - 24; e.yy = e.y; e.vx = 85; break;
      case 'spider': e.ay = d.row * T; e.len = (d.len || 2.4) * T; e.cur = 6; break;
      case 'hedgehog': case 'weasel':
        e.vx = d.type === 'weasel' ? -75 : -35;
        e.lo = d.range ? d.range[0] * T : -1e9; e.hi = d.range ? (d.range[1] + 1) * T : 1e9;
        e.w = d.type === 'weasel' ? 28 : 24; e.h = d.type === 'weasel' ? 14 : 16; break;
      case 'pinecones': e.every = d.every || 2.6; e.cd = 0.4; break;
      case 'squirrel': e.cd = 1; e.wind = 0; break;
      case 'feather': e.y = (d.row + 0.5) * T + 12; break;
      case 'firefly': e.y = (d.row + 0.5) * T + 10; break;
    }
    return e;
  }

  // ---- collisions with the tiles -------------------------------------------------------------
  // o.x is the middle, o.y the feet
  function moveX(o, dx, w, h) {
    o.x += dx;
    const ty0 = Math.floor((o.y - h + 1) / T), ty1 = Math.floor((o.y - 1) / T);
    if (dx > 0) {
      const tx = Math.floor((o.x + w / 2 - 1e-6) / T);
      for (let ty = ty0; ty <= ty1; ty++) if (solid(tile(tx, ty))) { o.x = tx * T - w / 2; o.vx = 0; return true; }
    } else if (dx < 0) {
      const tx = Math.floor((o.x - w / 2) / T);
      for (let ty = ty0; ty <= ty1; ty++) if (solid(tile(tx, ty))) { o.x = (tx + 1) * T + w / 2; o.vx = 0; return true; }
    }
    return false;
  }
  function moveY(o, dy, w, h, oneWay) {
    const old = o.y;
    o.y += dy;
    const tx0 = Math.floor((o.x - w / 2 + 1) / T), tx1 = Math.floor((o.x + w / 2 - 1) / T);
    if (dy > 0) {
      for (let ty = Math.floor(old / T); ty <= Math.floor(o.y / T); ty++) {
        const top = ty * T;
        if (top < old - 0.01 || top > o.y) continue;
        for (let tx = tx0; tx <= tx1; tx++) {
          if (solid(tile(tx, ty)) || (oneWay && oneWayTop(tx, ty))) { o.y = top; o.vy = 0; return 'land'; }
        }
      }
    } else if (dy < 0) {
      const ty = Math.floor((o.y - h) / T);
      for (let tx = tx0; tx <= tx1; tx++) if (solid(tile(tx, ty))) { o.y = (ty + 1) * T + h; o.vy = 0; return 'head'; }
    }
    return null;
  }
  // a ladder tile anywhere in the owl's body, in the column under its middle
  function ladderInBody(o, y = o.y) {
    const tx = Math.floor(o.x / T);
    for (let ty = Math.floor((y - P.h + 4) / T); ty <= Math.floor((y - 1) / T); ty++) if (tile(tx, ty) === 'H') return true;
    return false;
  }
  const ladderBelow = o => tile(Math.floor(o.x / T), Math.floor((o.y + 1) / T)) === 'H';

  // ---- the owl -------------------------------------------------------------------------------
  function updOwl(dt) {
    const o = G.owl;
    o.prevY = o.y;
    o.anim += dt;
    if (o.inv > 0) o.inv -= dt;
    if (o.vineCool > 0) o.vineCool -= dt;
    if (o.landT > 0) o.landT -= dt;
    const held = keys.up || keys.jump;
    const want = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const nearLadder = ladderInBody(o);
    const jumpReq = pressed.jump || (pressed.up && !nearLadder);
    if (jumpReq) o.buffer = P.buffer; else o.buffer = Math.max(0, o.buffer - dt);

    if (o.vine) return onVine(dt, want);
    if (o.climb) return onLadder(dt, want);

    // grab a ladder: ↑ with one in front of you, or ↓ standing on its top
    if ((keys.up && nearLadder && !pressed.jump) || (pressed.down && o.ground && ladderBelow(o))) {
      o.climb = true; o.vx = 0; o.vy = 0; o.duck = false; o.jumping = false;
      o.x = (Math.floor(o.x / T) + 0.5) * T;
      if (!nearLadder) o.y += 3;
      o.buffer = 0;
      return;
    }

    o.duck = o.ground && keys.down && !ladderBelow(o);
    const target = o.duck ? 0 : want * P.run;
    o.vx = approach(o.vx, target, (o.ground ? P.accG : P.accA) * dt);
    if (want) o.face = want;

    if (o.ground) { o.coyote = P.coyote; o.glide = P.glideTime; } else o.coyote -= dt;
    if (o.buffer > 0 && o.coyote > 0) {
      o.vy = -P.jump; o.buffer = 0; o.coyote = 0; o.ground = false; o.jumping = true; o.duck = false; o.jumpT = 0;
      sfx.jump();
    }
    // letting go early makes a smaller hop, but even a quick tap clears a pinecone
    o.jumpT = (o.jumpT || 0) + dt;
    if (o.jumping && o.vy < 0 && !held && o.jumpT > 0.07) { o.vy *= P.cut; o.jumping = false; }
    if (o.vy >= 0) o.jumping = false;

    o.vy += P.grav * dt;
    o.gliding = !o.ground && o.vy > 0 && held && o.glide > 0;
    if (o.gliding) {
      if (o.glide === P.glideTime) sfx.flap();
      o.glide -= dt; o.vy = Math.min(o.vy, P.glideFall);
    }
    o.vy = Math.min(o.vy, P.maxFall);

    const h = o.duck ? P.hDuck : P.h;
    moveX(o, o.vx * dt, P.w, h);
    const fallV = o.vy;
    const r = moveY(o, o.vy * dt, P.w, h, true);
    const was = o.ground;
    o.ground = r === 'land';
    if (o.ground && !was && fallV > 260) { o.landT = 0.12; sfx.land(); dust(o.x, o.y, 4); }
    if (!o.ground && o.vineCool <= 0) grabVine();
  }

  function onLadder(dt, want) {
    const o = G.owl;
    o.vx = 0; o.vy = 0;
    if (pressed.jump) {
      o.climb = false; o.vy = -P.jump * 0.85; o.vx = want * P.run; o.jumping = true; if (want) o.face = want;
      sfx.jump(); return;
    }
    if (want && !keys.up && !keys.down) { o.climb = false; o.vx = want * 90; o.face = want; return; }
    const dir = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
    if (!dir) return;
    o.climbAnim += dt;
    if (Math.floor(o.climbAnim * 6) !== Math.floor((o.climbAnim - dt) * 6)) sfx.climb();
    const tx = Math.floor(o.x / T);
    const ny = o.y + dir * P.climb * dt;
    if (dir < 0) {
      const rowFeet = Math.floor((ny - 1) / T);
      if (tile(tx, rowFeet) !== 'H') { o.y = (rowFeet + 1) * T; o.climb = false; o.ground = true; return; }
    } else {
      const below = Math.floor(ny / T);
      if ((solid(tile(tx, below)) || (tile(tx, below) !== 'H' && floorAt(tx, below))) && ny >= below * T) {
        o.y = below * T; o.climb = false; o.ground = true; return;
      }
      if (!ladderInBody(o, ny) && tile(tx, Math.floor((ny - 1) / T)) !== 'H') { o.climb = false; o.y = ny; o.ground = false; return; }
    }
    o.y = ny;
  }

  function vinePoint(v, f, t = G.t) {
    const ph = v.w * t + v.phase, a = v.amp * Math.sin(ph), da = v.amp * v.w * Math.cos(ph), r = v.L * f;
    return { x: v.ax + Math.sin(a) * r, y: v.ay + Math.cos(a) * r, vx: Math.cos(a) * da * r, vy: -Math.sin(a) * da * r, a };
  }
  function grabVine() {
    const o = G.owl, gx = o.x, gy = o.y - 22;
    for (const v of G.vines) {
      const tip = vinePoint(v, 1), dx = tip.x - v.ax, dy = tip.y - v.ay;
      const f = clamp(((gx - v.ax) * dx + (gy - v.ay) * dy) / (dx * dx + dy * dy), 0, 1);
      const px = v.ax + dx * f, py = v.ay + dy * f;
      const cx = o.x, cy = o.y - 14;
      // the rope near the owl's head or its middle
      const near = Math.hypot(gx - px, gy - py) < 20 || distToSeg(cx, cy, v.ax, v.ay, tip.x, tip.y) < 18;
      if (near && f > 0.35) {
        o.vine = v; o.vineF = clamp(f, 0.55, 0.92); o.vx = 0; o.vy = 0; o.jumping = false; o.glide = P.glideTime;
        sfx.grab();
        return;
      }
    }
  }
  function distToSeg(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, f = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0.35, 1);
    return Math.hypot(px - ax - dx * f, py - ay - dy * f);
  }
  function onVine(dt, want) {
    const o = G.owl, v = o.vine;
    o.vineF = approach(o.vineF, 0.9, 0.4 * dt);
    const p = vinePoint(v, o.vineF);
    o.x = p.x; o.y = p.y + 24; o.ground = false;
    if (want) o.face = want;
    if (pressed.jump || pressed.up) {
      // let go: the swing carries you, and holding a direction always sends you that way
      let vx = p.vx;
      if (want) vx = Math.sign(vx) === want ? want * Math.max(Math.abs(vx), 175) : want * 175;
      o.vx = clamp(vx, -260, 260); o.vy = Math.min(0, p.vy) - 380;
      o.vine = null; o.vineCool = 0.35; o.jumping = true; o.glide = P.glideTime; o.buffer = 0;
      sfx.jump();
    } else if (pressed.down) {
      o.vx = p.vx; o.vy = Math.max(0, p.vy); o.vine = null; o.vineCool = 0.45;
    }
  }

  // ---- dying, checkpoints, winning ---------------------------------------------------------
  function die() {
    if (G.state !== 'play') return;
    const o = G.owl;
    G.state = 'dying'; G.dieT = 0;
    o.vine = null; o.climb = false; o.duck = false; o.vy = -330; o.vx = -o.face * 40;
    sfx.hurt();
    for (let i = 0; i < 10; i++) G.parts.push({ kind: 'feather', x: o.x, y: o.y - 14, vx: (Math.random() - 0.5) * 160, vy: -Math.random() * 200 - 40, r: Math.random() * 6, vr: (Math.random() - 0.5) * 8, life: 1.4 });
    G.shake = 0.25;
  }
  function updDying(dt) {
    const o = G.owl;
    G.dieT += dt;
    o.vy += P.grav * 0.6 * dt; o.y += o.vy * dt; o.x += o.vx * dt;
    if (G.dieT > 1.3) {
      G.lives--;
      hud();
      if (G.lives <= 0) { G.state = 'over'; showCard('over'); return; }
      respawn();
    }
  }
  function respawn() {
    G.owl = newOwl(G.respawn);
    G.owl.inv = 1.6;
    G.shots = [];
    if (G.arena) leaveArena();
    G.state = 'play';
    updCam(0, true);
  }
  function win() {
    G.state = 'won'; G.wonT = 0; G.owl.vx = 0; G.owl.duck = false;
    const bonus = Math.max(0, Math.round((G.L.par - G.time) * 10));
    G.bonus = bonus; G.score += bonus + 1000;
    sfx.win();
    const best = save.best[G.li] || 0;
    G.newBest = G.score > best;
    if (G.newBest) save.best[G.li] = G.score;
    save.unlocked = Math.max(save.unlocked, Math.min(DEFS.length, G.li + 2));
    store();
    hud();
  }
  function updWon(dt) {
    G.wonT += dt;
    const o = G.owl, g = G.goal;
    g.hop = Math.abs(Math.sin(G.wonT * 7)) * 10;
    if (G.wonT > 0.6) { o.vy += P.grav * dt; o.y += o.vy * dt; if (o.y >= g.y) { o.y = g.y; o.vy = -260; } }
    if (G.wonT > 2.4 && mode === 'play' && !G.cardShown) { G.cardShown = true; showCard('won'); }
  }

  function addScore(n, x, y, text) {
    G.score += n;
    G.pops.push({ x, y, text: text || `+${n}`, t: 0 });
    hud();
  }
  function dust(x, y, n) {
    for (let i = 0; i < n; i++) G.parts.push({ kind: 'dust', x: x + (Math.random() - 0.5) * 14, y, vx: (Math.random() - 0.5) * 60, vy: -Math.random() * 40, life: 0.4, r: 2 + Math.random() * 2 });
  }
  function sparkle(x, y, n, col) {
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = 40 + Math.random() * 80; G.parts.push({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5, col }); }
  }

  // ---- creatures --------------------------------------------------------------------------------
  function entBox(e) {
    switch (e.type) {
      case 'mouse': return { l: e.x - 10, r: e.x + 10, t: e.y - 12, b: e.y };
      case 'firefly': { const y = e.y + Math.sin(e.t * 2.2) * 4; return { l: e.x - 9, r: e.x + 9, t: y - 9, b: y + 9 }; }
      case 'feather': { const y = e.y + Math.sin(e.t * 2) * 4; return { l: e.x - 10, r: e.x + 10, t: y - 14, b: y + 10 }; }
      case 'bat': return { l: e.x - 11, r: e.x + 11, t: e.yy - 6, b: e.yy + 6 };
      case 'spider': return { l: e.x - 8, r: e.x + 8, t: e.ay + e.cur - 7, b: e.ay + e.cur + 7 };
      case 'hedgehog': case 'weasel': return { l: e.x - e.w / 2, r: e.x + e.w / 2, t: e.y - e.h, b: e.y };
    }
    return null;
  }
  function owlBox() {
    const o = G.owl, h = o.duck ? P.hDuck : P.h;
    return { l: o.x - 7, r: o.x + 7, t: o.y - h + 3, b: o.y - 1 };
  }
  const overlap = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

  function walker(e, dt) {
    e.x += e.vx * dt;
    const dir = Math.sign(e.vx), ahead = e.x + dir * (e.w / 2 + 2);
    const tx = Math.floor(ahead / T), tyF = Math.floor(e.y / T), tyB = Math.floor((e.y - 4) / T);
    const c = tile(tx, tyB);
    if (solid(c) || c === '^' || !floorAt(tx, tyF) || ahead < e.lo || ahead > e.hi) { e.vx = -e.vx; e.x -= dir * 2; }
    e.face = Math.sign(e.vx);
  }

  function updEnts(dt) {
    const o = G.owl, playing = G.state === 'play';
    for (const e of G.ents) {
      if (!e.alive) { if (e.squish != null) e.squish += dt; continue; }
      e.t += dt;
      switch (e.type) {
        case 'bat':
          e.x += e.vx * dt;
          if (e.x > e.x0 + e.range) { e.x = e.x0 + e.range; e.vx = -Math.abs(e.vx); }
          if (e.x < e.x0 - e.range) { e.x = e.x0 - e.range; e.vx = Math.abs(e.vx); }
          e.face = Math.sign(e.vx); e.yy = e.y + Math.sin(e.t * 5) * 2.5;
          break;
        case 'spider': {
          // down, wait, back up, wait longer
          const c = e.t % 4.2;
          const f = c < 0.7 ? c / 0.7 : c < 1.7 ? 1 : c < 2.4 ? 1 - (c - 1.7) / 0.7 : 0;
          e.cur = 6 + (f * f * (3 - 2 * f)) * e.len;
          break;
        }
        case 'hedgehog': case 'weasel': walker(e, dt); break;
        case 'pinecones': {
          e.cd -= dt;
          const dx = o.x - e.x;
          if (e.cd <= 0 && playing && Math.abs(dx) > 2 * T && Math.abs(dx) < 15 * T && Math.abs(o.y - e.y) < 3 * T) {
            e.cd = e.every;
            G.shots.push({ kind: 'cone', x: e.x, y: e.y - 20, vx: Math.sign(dx) * 100, vy: 0, w: 14, h: 14, life: 14, spin: 0 });
            e.drop = 0.3;
          }
          if (e.drop > 0) e.drop -= dt;
          break;
        }
        case 'squirrel': {
          e.face = o.x < e.x ? -1 : 1;
          const dx = Math.abs(o.x - e.x), near = playing && dx > 2.5 * T && dx < 11 * T && Math.abs(o.y - e.y) < 1.5 * T;
          if (e.wind > 0) {
            e.wind -= dt;
            if (e.wind <= 0) {
              G.shots.push({ kind: 'acorn', x: e.x + e.face * 10, y: e.y - 24, vx: e.face * 185, vy: 0, life: 5, spin: 0 });
              e.cd = 2.4; sfx.throw();
            }
          } else { e.cd -= dt; if (e.cd <= 0 && near) e.wind = 0.45; }
          break;
        }
      }
      if (!playing) continue;
      const b = entBox(e);
      if (!b || !overlap(owlBox(), b)) continue;
      switch (e.type) {
        case 'mouse': e.alive = false; G.mice++; addScore(100, e.x, e.y - 16); sfx.pick(); sparkle(e.x, e.y - 6, 6, '#fde68a'); break;
        case 'firefly': e.alive = false; G.flies++; addScore(25, e.x, e.y - 8); sfx.fly(); sparkle(e.x, e.y, 5, '#d9f99d'); break;
        case 'feather': e.alive = false; G.lives = Math.min(9, G.lives + 1); addScore(0, e.x, e.y - 12, '+1 owl'); sfx.life(); sparkle(e.x, e.y, 10, '#facc15'); break;
        case 'weasel':
          if (o.vy > 0 && o.prevY <= b.t + 8) {
            e.alive = false; e.squish = 0; o.vy = -360; o.jumping = false; o.y = b.t;
            addScore(200, e.x, e.y - 20); sfx.stomp(); dust(e.x, e.y, 6);
          } else if (o.inv <= 0) die();
          break;
        default: if (o.inv <= 0) die();
      }
    }
  }

  function updShots(dt) {
    const ob = G.state === 'play' ? owlBox() : null;
    for (const s of G.shots) {
      s.life -= dt;
      if (s.delay > 0) { s.delay -= dt; continue; }
      switch (s.kind) {
        case 'cone': case 'yarnLow': {
          s.vy = Math.min(s.vy + P.grav * dt, 600);
          if (moveX(s, s.vx * dt, s.w, s.h)) s.life = 0;
          if (moveY(s, s.vy * dt, s.w, s.h, true) === 'land' && s.kind === 'yarnLow' && s.bounce > 0) { s.vy = -s.bounce; s.bounce *= 0.5; }
          s.spin += s.vx * dt / 7;
          const c = tile(Math.floor(s.x / T), Math.floor((s.y - 2) / T));
          if (c === '~' || s.y > G.H * T + 40) s.life = 0;
          if (s.kind === 'yarnLow' && G.boss && (s.x < G.boss.a0 + 10 || s.x > G.boss.a1 - 4)) s.life = 0;
          break;
        }
        case 'acorn': case 'yarnHigh':
          s.x += s.vx * dt; s.spin += dt * 14;
          if (solid(tile(Math.floor(s.x / T), Math.floor(s.y / T)))) s.life = 0;
          if (s.kind === 'yarnHigh' && G.boss && s.x < G.boss.a0 + 10) s.life = 0;
          break;
        case 'fall':
          s.vy += 1200 * dt; s.y += s.vy * dt; s.spin += dt * 6;
          if (s.y >= s.floor) { s.life = 0; dust(s.x, s.floor, 5); sfx.thud(); }
          break;
      }
      if (!ob || s.life <= 0) continue;
      let b;
      if (s.kind === 'cone' || s.kind === 'yarnLow') b = { l: s.x - 6, r: s.x + 6, t: s.y - 13, b: s.y };
      else if (s.kind === 'acorn') b = { l: s.x - 5, r: s.x + 5, t: s.y - 5, b: s.y + 5 };
      else b = { l: s.x - 8, r: s.x + 8, t: s.y - 8, b: s.y + 8 };
      if (overlap(ob, b) && G.owl.inv <= 0) { die(); break; }
    }
    G.shots = G.shots.filter(s => s.life > 0);
  }

  // ---- the cats ----------------------------------------------------------------------------------
  const VULN = { ginger: ['dizzy', 'groom'], mittens: ['play'], tuft: ['pant'] };
  const HARM = { ginger: ['stalk', 'crouch', 'pounce'], mittens: ['bat', 'wiggle', 'dash', 'return'], tuft: ['prowl', 'crouch', 'pounce', 'roar'] };

  function enterArena() {
    const b = G.boss, d = G.L.boss;
    G.arena = { x0: b.a0, x1: b.a1 };
    G.gate = [];
    for (let ty = 0; ty <= d.row; ty++) { G.gate.push([d.a0, ty, G.grid[ty][d.a0]]); G.grid[ty][d.a0] = 'G'; }
    b.state = 'intro'; b.t = 0;
    G.banner = { text: b.intro, t: 0, dur: 5.5 };
    sfx.gate(); sfx.yowl();
  }
  function leaveArena() {
    for (const [x, y, c] of G.gate) G.grid[y][x] = c;
    G.gate = []; G.arena = null;
    const b = G.boss;
    if (b && !b.dead) { b.x = b.hx; b.y = b.floor; b.vx = b.vy = 0; b.state = 'idle'; b.t = 0; b.n = 0; }
  }
  function bossSet(b, s) { b.state = s; b.t = 0; }
  function pounce(b, tx, vy) {
    const air = 2 * vy / P.grav;
    b.vy = -vy; b.vx = clamp((tx - b.x) / air, -480, 480); b.wall = false;
    if (Math.abs(b.vx) > 5) b.face = Math.sign(b.vx);
  }
  function bossAir(b, dt) {
    b.vy += P.grav * dt; b.x += b.vx * dt; b.y += b.vy * dt;
    const lo = b.a0 + b.w / 2, hi = b.a1 - b.w / 2;
    if (b.x < lo) { b.x = lo; b.vx = 0; b.wall = true; }
    if (b.x > hi) { b.x = hi; b.vx = 0; b.wall = true; }
    if (b.y >= b.floor && b.vy > 0) { b.y = b.floor; b.vy = 0; return true; }
    return false;
  }
  function bossWalk(b, sp, dt) {
    const lo = b.a0 + b.w / 2, hi = b.a1 - b.w / 2;
    b.x = clamp(b.x + sp * dt, lo, hi);
    return b.x === lo || b.x === hi;
  }

  function updBoss(dt) {
    const b = G.boss, o = G.owl;
    if (!b || b.gone) return;
    b.t += dt;
    if (b.flash > 0) b.flash -= dt;
    const lo = b.a0 + b.w / 2, hi = b.a1 - b.w / 2, k = b.hits;
    const faceOwl = () => { if (Math.abs(o.x - b.x) > 6) b.face = o.x < b.x ? -1 : 1; };
    if (b.state === 'idle') { faceOwl(); return; }
    if (b.state === 'beaten') {
      if (b.t > 0.6 && b.t - dt <= 0.6) { b.vy = -640; b.vx = 260; b.face = 1; }
      if (b.t > 0.6) { b.vy += P.grav * dt; b.x += b.vx * dt; b.y += b.vy * dt; }
      if (b.t > 1.8) {
        b.gone = true; G.goal.free = true;
        for (const [x, y, c] of G.gate) G.grid[y][x] = c;
        G.gate = []; G.arena = null;
        G.banner = { text: 'The owlet is free! Go and get it.', t: 0, dur: 3 };
        sfx.gate();
      }
      return;
    }
    if (G.state !== 'play' && b.state !== 'pounce') return;

    switch (b.type) {
      case 'ginger':
        switch (b.state) {
          case 'intro': if (b.t > 1.3) bossSet(b, 'stalk'); break;
          case 'stalk':
            faceOwl(); bossWalk(b, b.face * (70 + 22 * k), dt);
            if (b.t > Math.max(0.5, 1.1 - 0.15 * k) || Math.abs(o.x - b.x) < 50) bossSet(b, 'crouch');
            break;
          case 'crouch':
            faceOwl();
            if (b.t > Math.max(0.34, 0.62 - 0.09 * k)) { pounce(b, clamp(o.x, lo, hi), 560); bossSet(b, 'pounce'); sfx.yowl(); }
            break;
          case 'pounce':
            if (bossAir(b, dt)) {
              sfx.thud(); dust(b.x, b.y, 8);
              bossSet(b, b.wall || b.x - lo < 24 || hi - b.x < 24 ? 'dizzy' : 'groom');
            }
            break;
          case 'dizzy': if (b.t > 2.0) bossSet(b, 'stalk'); break;
          case 'groom': if (b.t > Math.max(0.9, 1.5 - 0.15 * k)) bossSet(b, 'stalk'); break;
          case 'hurt': if (b.t > 0.45) { pounce(b, b.x - lo < hi - b.x ? hi : lo, 520); bossSet(b, 'retreat'); } break;
          case 'retreat': if (bossAir(b, dt)) bossSet(b, 'stalk'); break;
        }
        break;

      case 'mittens':
        switch (b.state) {
          case 'intro': if (b.t > 1.3) { bossSet(b, 'bat'); b.n = 0; b.cd = 0.5; } break;
          case 'bat':
            b.face = -1; b.cd -= dt;
            if (b.cd <= 0) {
              const high = (b.n % 3 === 1) || (b.n > 2 && Math.random() < 0.4);
              const col = ['#f472b6', '#60a5fa', '#facc15', '#4ade80'][b.n % 4];
              // the flying yarn comes at head height, on the ground or up on the branch
              const hy = (o.y < b.floor - 16 && G.state === 'play' ? o.y : b.floor) - 24;
              if (high) G.shots.push({ kind: 'yarnHigh', x: b.x - 20, y: hy, vx: -(200 + 20 * k), vy: 0, life: 6, spin: 0, col });
              else G.shots.push({ kind: 'yarnLow', x: b.x - 22, y: b.floor - 2, vx: -(165 + 20 * k), vy: -160, w: 14, h: 14, life: 8, spin: 0, col, bounce: 120 });
              b.n++; b.cd = Math.max(0.8, 1.3 - 0.15 * k); b.paw = 0.25; sfx.throw();
              if (b.n >= 4 + k) bossSet(b, 'wiggle');
            }
            if (b.paw > 0) b.paw -= dt;
            break;
          case 'wiggle': b.face = -1; if (b.t > 1.0) { bossSet(b, 'dash'); sfx.yowl(); } break;
          case 'dash': b.face = -1; if (bossWalk(b, -(300 + 40 * k), dt) && b.x <= lo) bossSet(b, 'play'); break;
          case 'play': b.face = -1; if (b.t > Math.max(1.7, 2.6 - 0.3 * k)) bossSet(b, 'return'); break;
          case 'return': b.face = 1; bossWalk(b, 210, dt); if (b.x >= Math.min(hi, b.hx)) { b.x = Math.min(hi, b.hx); bossSet(b, 'bat'); b.n = 0; b.cd = 0.7; } break;
          case 'hurt': if (b.t > 0.5) bossSet(b, 'flee'); break;
          case 'flee': b.face = 1; bossWalk(b, 320, dt); if (b.x >= Math.min(hi, b.hx)) { b.x = Math.min(hi, b.hx); bossSet(b, 'bat'); b.n = 0; b.cd = 1.0; } break;
        }
        break;

      case 'tuft':
        switch (b.state) {
          case 'intro': if (b.t > 1.6) bossSet(b, 'prowl'); if (b.t < dt * 2) sfx.roar(); break;
          case 'prowl':
            faceOwl(); bossWalk(b, b.face * (85 + 15 * k), dt);
            if (b.t > Math.max(0.5, 0.95 - 0.1 * k) || Math.abs(o.x - b.x) < 60) bossSet(b, 'crouch');
            break;
          case 'crouch':
            faceOwl();
            if (b.t > Math.max(0.32, 0.55 - 0.06 * k)) { pounce(b, clamp(o.x, lo, hi), 600); bossSet(b, 'pounce'); sfx.yowl(); }
            break;
          case 'pounce':
            if (bossAir(b, dt)) {
              sfx.thud(); dust(b.x, b.y, 10); G.shake = 0.15; b.n++;
              if (b.n >= (k >= 2 ? 3 : 2)) { b.n = 0; bossSet(b, 'roar'); sfx.roar(); } else bossSet(b, 'prowl');
            }
            break;
          case 'roar':
            if (b.t > 0.25 && b.t - dt <= 0.25) {
              // pinecones shaken down from the trees: one over the owl, the rest anywhere
              G.shake = 0.6;
              const n = 5 + k, top = G.cam.y - 30;
              for (let i = 0; i < n; i++) {
                const x = i === 0 ? clamp(o.x, b.a0 + 12, b.a1 - 12) : b.a0 + 16 + Math.random() * (b.a1 - b.a0 - 32);
                G.shots.push({ kind: 'fall', x, y: top, vy: 120, floor: b.floor, life: 6, delay: 0.25 + i * 0.28 + Math.random() * 0.2, spin: 0 });
              }
            }
            if (b.t > 1.5) bossSet(b, 'pant');
            break;
          case 'pant': if (b.t > Math.max(1.8, 2.6 - 0.2 * k)) bossSet(b, 'prowl'); break;
          case 'hurt': if (b.t > 0.5) { pounce(b, b.x - lo < hi - b.x ? hi : lo, 560); bossSet(b, 'retreat'); } break;
          case 'retreat': if (bossAir(b, dt)) bossSet(b, 'prowl'); break;
        }
        break;
    }

    // the owl and the cat
    if (G.state !== 'play') return;
    const bb = { l: b.x - b.w / 2 + 5, r: b.x + b.w / 2 - 5, t: b.y - b.h, b: b.y };
    if (!overlap(owlBox(), bb)) return;
    if (VULN[b.type].includes(b.state) && o.vy > 0 && o.prevY <= bb.t + 12) {
      b.hp--; b.hits++; b.flash = 0.6;
      o.vy = -440; o.y = bb.t; o.jumping = false;
      sfx.hit(); sfx.yowl(); G.shake = 0.2; sparkle(b.x, bb.t, 12, '#fde68a');
      addScore(500, b.x, bb.t - 10);
      G.shots = G.shots.filter(s => s.kind !== 'fall');
      if (b.hp <= 0) { bossSet(b, 'beaten'); addScore(2000, b.x, bb.t - 34, `${b.name} runs off! +2000`); }
      else bossSet(b, 'hurt');
    } else if (HARM[b.type].includes(b.state) && o.inv <= 0) die();
  }

  // ---- one tick -----------------------------------------------------------------------------
  function step(dt) {
    G.t += dt;
    if (G.shake > 0) G.shake -= dt;
    if (G.banner) { G.banner.t += dt; if (G.banner.t > G.banner.dur) G.banner = null; }
    if (G.state === 'play') { G.time += dt; updOwl(dt); }
    else if (G.state === 'dying') updDying(dt);
    else if (G.state === 'won') updWon(dt);
    updEnts(dt);
    updShots(dt);
    updBoss(dt);
    if (G.state === 'play') {
      const o = G.owl;
      if (o.y > G.H * T + 40) die();
      else {
        // water and brambles
        const h = o.duck ? P.hDuck : P.h;
        const x0 = Math.floor((o.x - 6) / T), x1 = Math.floor((o.x + 6) / T);
        for (let ty = Math.floor((o.y - h) / T); ty <= Math.floor((o.y - 1) / T); ty++) {
          for (let tx = x0; tx <= x1; tx++) {
            const c = tile(tx, ty);
            // brambles only where the stems are drawn, a few pixels in from each side
            if ((c === '~' && o.y > ty * T + 10) || (c === '^' && o.y > ty * T + 13 && o.x + 4 > tx * T + 4 && o.x - 4 < tx * T + T - 4)) die();
          }
        }
      }
      for (const c of G.checks) {
        if (!c.lit && o.x > c.x - 10 && Math.abs(o.y - c.y) < 3 * T && G.state === 'play') {
          c.lit = true; G.respawn = { x: c.x, y: c.y }; sfx.check(); G.pops.push({ x: c.x, y: c.y - 50, text: 'Checkpoint', t: 0 });
          for (const d of G.checks) if (d.x < c.x) d.lit = true;
        }
      }
      if (G.boss && !G.arena && !G.boss.dead && !G.boss.gone && G.boss.state === 'idle' && o.x > (G.L.boss.a0 + 2) * T && G.state === 'play') enterArena();
      if (G.boss && G.boss.state === 'beaten') G.boss.dead = true;
      const g = G.goal;
      if (g.free && G.state === 'play' && Math.abs(o.x - g.x) < 22 && Math.abs(o.y - g.y) < 30) win();
    }
    for (const p of G.parts) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === 'feather') { p.vy = Math.min(p.vy + 300 * dt, 60); p.vx *= 0.98; p.r += p.vr * dt; }
      else if (p.kind === 'dust') { p.vy += 60 * dt; }
      else { p.vx *= 0.94; p.vy *= 0.94; }
    }
    G.parts = G.parts.filter(p => p.life > 0);
    for (const p of G.pops) p.t += dt;
    G.pops = G.pops.filter(p => p.t < 1.1);
    updCam(dt);
    pressed.up = pressed.down = pressed.jump = false;
  }

  function updCam(dt, snap) {
    const o = G.owl, c = G.cam, LW = G.W * T, LH = G.H * T;
    let tx = o.x - view.w * 0.45 + o.face * view.w * 0.05, ty = o.y - view.h * 0.6;
    let lo = 0, hi = LW - view.w;
    if (G.arena) {
      const aw = G.arena.x1 - G.arena.x0;
      if (aw <= view.w) lo = hi = G.arena.x0 + aw / 2 - view.w / 2;
      else { lo = G.arena.x0; hi = G.arena.x1 - view.w; }
    }
    tx = LW <= view.w ? (LW - view.w) / 2 : clamp(tx, Math.max(0, lo), Math.min(LW - view.w, Math.max(lo, hi)));
    if (G.arena && G.arena.x1 - G.arena.x0 <= view.w) tx = lo;
    ty = LH <= view.h ? LH - view.h : clamp(ty, 0, LH - view.h);
    const k = snap ? 1 : 1 - Math.exp(-dt * 7);
    c.x += (tx - c.x) * k; c.y += (ty - c.y) * k;
  }

  // ---- drawing --------------------------------------------------------------------------------
  function ell(x, y, rx, ry, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2); }
  function circ(x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r), 0, Math.PI * 2); }
  function tri(a, b, c, d, e, f) { ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.lineTo(e, f); ctx.closePath(); }
  function rrect(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }

  function draw() {
    const { dpr, cssW, cssH } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // sky
    const g = ctx.createLinearGradient(0, 0, 0, cssH);
    g.addColorStop(0, '#0a0f24'); g.addColorStop(0.55, '#1b1640'); g.addColorStop(1, '#2b1f3e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, cssW, cssH);
    if (!G) return;
    const t = G.t, cam = G.cam;
    for (let i = 0; i < 90; i++) {
      const sx = ((hash(i, 1) * 2400 - cam.x * view.s * 0.04) % 2400 + 2400) % 2400 - 200, sy = hash(i, 2) * cssH * 0.6;
      if (sx < -4 || sx > cssW + 4) continue;
      ctx.globalAlpha = 0.35 + 0.45 * Math.abs(Math.sin(t * (0.6 + hash(i, 3)) + i));
      ctx.fillStyle = '#e8e4ff'; ctx.fillRect(sx, sy, hash(i, 4) < 0.2 ? 2 : 1.3, hash(i, 4) < 0.2 ? 2 : 1.3);
    }
    ctx.globalAlpha = 1;
    // the moon
    const mx = cssW * 0.8, my = Math.min(80, cssH * 0.16);
    const mg = ctx.createRadialGradient(mx, my, 10, mx, my, 90);
    mg.addColorStop(0, 'rgba(255,244,200,0.35)'); mg.addColorStop(1, 'rgba(255,244,200,0)');
    ctx.fillStyle = mg; ctx.fillRect(mx - 90, my - 90, 180, 180);
    ctx.fillStyle = '#fdf4c9'; circ(mx, my, 26); ctx.fill();
    ctx.fillStyle = 'rgba(200,190,150,0.35)'; circ(mx - 8, my - 5, 6); ctx.fill(); circ(mx + 7, my + 8, 4); ctx.fill();

    const k = view.s * dpr;
    let sx = 0, sy = 0;
    if (G.shake > 0) { sx = (Math.random() - 0.5) * 8 * G.shake / 0.25; sy = (Math.random() - 0.5) * 6 * G.shake / 0.25; }
    // far hills and trees, slower than the woods
    farLayer(k, 0.2, '#141d33', 160, 0.55, 1);
    farLayer(k, 0.45, '#111a2b', 96, 0.8, 2);
    ctx.setTransform(k, 0, 0, k, -(cam.x + sx) * k, -(cam.y + sy) * k);
    const x0 = Math.max(0, Math.floor(cam.x / T) - 3), x1 = Math.min(G.W - 1, Math.ceil((cam.x + view.w) / T) + 3);
    for (const tr of G.L.trees) if (tr.x >= x0 - 4 && tr.x <= x1 + 4) drawTree(tr);
    drawTiles(x0, x1);
    for (const c of G.checks) drawLantern(c);
    for (const v of G.vines) if (v.ax > cam.x - 200 && v.ax < cam.x + view.w + 200) drawVine(v);
    drawGoal();
    for (const e of G.ents) if (e.x > cam.x - 80 && e.x < cam.x + view.w + 80) drawEnt(e);
    if (G.boss && !G.boss.gone) drawBoss(G.boss);
    for (const s of G.shots) drawShot(s);
    drawOwlNow();
    for (const p of G.parts) drawPart(p);
    drawHints();
    ctx.textAlign = 'center';
    for (const p of G.pops) {
      ctx.globalAlpha = Math.min(1, 2.2 - p.t * 2);
      ctx.font = '600 13px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#1a1030'; ctx.fillText(p.text, p.x + 1, p.y - p.t * 30 + 1);
      ctx.fillStyle = '#fde68a'; ctx.fillText(p.text, p.x, p.y - p.t * 30);
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBossBar();
    drawBanner();
  }

  function farLayer(k, par, col, height, base, seed) {
    const cam = G.cam, LH = G.H * T;
    ctx.setTransform(k, 0, 0, k, -cam.x * par * k, -(cam.y * par + (LH - view.h) * (1 - par)) * k);
    const gy = LH - 3 * T + T * 0.5 * seed;
    const left = cam.x * par - 100, right = left + view.w + 200;
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(left, gy + 400);
    const sp = seed === 1 ? 70 : 46;
    for (let i = Math.floor(left / sp); i <= Math.ceil(right / sp); i++) {
      const x = i * sp, hgt = height * (base + hash(i, seed * 9) * (1 - base));
      // pointed pines in front, rounder ones behind
      ctx.lineTo(x - sp * 0.5, gy - hgt * 0.35);
      ctx.lineTo(x, gy - hgt);
      ctx.lineTo(x + sp * 0.5, gy - hgt * 0.35);
    }
    ctx.lineTo(right, gy + 400); ctx.closePath(); ctx.fill();
  }

  function drawTree(tr) {
    const x = (tr.x + 0.5) * T, top = tr.top * T, base = tr.base * T;
    ctx.fillStyle = '#3a2819';
    ctx.beginPath();
    ctx.moveTo(x - 13, base); ctx.quadraticCurveTo(x - 11, (top + base) / 2, x - 10, top);
    ctx.lineTo(x + 10, top); ctx.quadraticCurveTo(x + 11, (top + base) / 2, x + 13, base);
    ctx.lineTo(x + 22, base); ctx.lineTo(x - 22, base); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#2a1c11'; ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const bx = x - 7 + i * 4.5;
      ctx.beginPath(); ctx.moveTo(bx, base - 4);
      for (let y = base - 4; y > top + 10; y -= 26) ctx.lineTo(bx + (hash(tr.x * 3 + i, y | 0) - 0.5) * 3, y - 26);
      ctx.stroke();
    }
    ctx.fillStyle = '#20140c'; ell(x + 2, base - 50, 4, 6); ctx.fill();   // a knot hole
    // the crown
    const blobs = [[0, 0, 62], [-50, 18, 44], [50, 16, 46], [-26, -30, 44], [28, -32, 42], [0, 26, 40]];
    for (const [dx, dy, r] of blobs) { ctx.fillStyle = '#16382a'; circ(x + dx, top + dy, r); ctx.fill(); }
    for (const [dx, dy, r] of blobs) { ctx.fillStyle = '#1d4a35'; circ(x + dx - r * 0.18, top + dy - r * 0.22, r * 0.62); ctx.fill(); }
  }

  function drawTiles(x0, x1) {
    const cam = G.cam, t = G.t;
    const y0 = Math.max(0, Math.floor(cam.y / T) - 1), y1 = Math.min(G.H - 1, Math.ceil((cam.y + view.h) / T) + 1);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const c = G.grid[ty][tx], x = tx * T, y = ty * T;
        if (c === '#') {
          ctx.fillStyle = '#33241b'; ctx.fillRect(x, y, T + 0.5, T + 0.5);
          ctx.fillStyle = '#2a1d15';
          for (let i = 0; i < 3; i++) { const h = hash(tx * 5 + i, ty); circ(x + 4 + h * 24, y + 6 + hash(ty * 3 + i, tx) * 22, 1.5 + h * 1.5); ctx.fill(); }
          if (!solid(tile(tx, ty - 1)) && tile(tx, ty - 1) !== '~') {
            ctx.fillStyle = '#2f5a2c'; ctx.fillRect(x, y, T + 0.5, 7);
            ctx.fillStyle = '#3f7737';
            for (let i = 0; i < 4; i++) { const bx = x + 3 + i * 8 + hash(tx, i) * 3; tri(bx - 2, y + 2, bx, y - 4 - hash(tx * 2, i) * 3, bx + 2, y + 2); ctx.fill(); }
          }
          if (tile(tx - 1, ty) === '~' || tile(tx - 1, ty) === ' ') { ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x, y, 3, T); }
          if (tile(tx + 1, ty) === '~' || tile(tx + 1, ty) === ' ') { ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + T - 3, y, 3, T); }
        } else if (c === '=') {
          ctx.fillStyle = '#5a3c26'; rrect(x - 1, y + 2, T + 2, 11, 5); ctx.fill();
          ctx.fillStyle = '#74503a'; ctx.fillRect(x, y + 4, T, 2);
          if (hash(tx, ty * 7) < 0.45) { ctx.fillStyle = '#2f6a3a'; ell(x + 10 + hash(tx, ty) * 12, y + 1, 9, 5, -0.3); ctx.fill(); ctx.fillStyle = '#3f8247'; ell(x + 12 + hash(tx, ty) * 12, y, 5, 3, -0.3); ctx.fill(); }
        } else if (c === 'H') {
          ctx.fillStyle = '#7d5f3e'; ctx.fillRect(x + 5, y, 4, T); ctx.fillRect(x + T - 9, y, 4, T);
          ctx.fillStyle = '#a07c52';
          for (let i = 0; i < 4; i++) ctx.fillRect(x + 5, y + 4 + i * 8, T - 10, 3);
        } else if (c === '~') {
          const surf = tile(tx, ty - 1) !== '~';
          ctx.fillStyle = '#163552'; ctx.fillRect(x, y + (surf ? 6 : 0), T + 0.5, T - (surf ? 6 : 0) + 0.5);
          if (surf) {
            ctx.strokeStyle = 'rgba(160,200,255,0.55)'; ctx.lineWidth = 1.5; ctx.beginPath();
            for (let i = 0; i <= 8; i++) { const wx = x + i * 4, wy = y + 6 + Math.sin(t * 3 + wx * 0.15) * 1.5; i ? ctx.lineTo(wx, wy) : ctx.moveTo(wx, wy); }
            ctx.stroke();
            ctx.fillStyle = 'rgba(253,244,201,0.18)'; ctx.fillRect(x + ((t * 20 + tx * 13) % T), y + 12 + (tx % 3) * 5, 6, 1.5);
          }
        } else if (c === '^') {
          // brambles: thorny stems on the ground
          ctx.strokeStyle = '#4b2d4f'; ctx.lineWidth = 2.4;
          for (let i = 0; i < 3; i++) {
            const bx = x + 4 + i * 11, h = 14 + hash(tx, i) * 8;
            ctx.beginPath(); ctx.moveTo(bx, y + T); ctx.quadraticCurveTo(bx + 8, y + T - h * 0.6, bx + 3, y + T - h); ctx.stroke();
            ctx.fillStyle = '#9b6aa0';
            tri(bx + 4, y + T - h * 0.5, bx + 9, y + T - h * 0.55 - 2, bx + 5, y + T - h * 0.42); ctx.fill();
            tri(bx + 2, y + T - h * 0.8, bx - 3, y + T - h * 0.85, bx + 2, y + T - h * 0.7); ctx.fill();
          }
          ctx.fillStyle = '#7a2340'; circ(x + 8 + hash(tx, 9) * 16, y + T - 12, 2); ctx.fill();
        } else if (c === 'G') {
          ctx.fillStyle = '#4f3522'; rrect(x + 4, y, 24, T, 6); ctx.fill();
          ctx.fillStyle = '#6b4a30'; ctx.fillRect(x + 8, y, 3, T); ctx.fillRect(x + 19, y, 2, T);
        }
      }
    }
  }

  function drawVine(v) {
    const tip = vinePoint(v, 1);
    ctx.strokeStyle = '#3e7a3a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    const mxp = (v.ax + tip.x) / 2 - (tip.x - v.ax) * 0.12, myp = (v.ay + tip.y) / 2;
    ctx.beginPath(); ctx.moveTo(v.ax, v.ay); ctx.quadraticCurveTo(mxp, myp, tip.x, tip.y); ctx.stroke();
    ctx.fillStyle = '#4f9a46';
    for (let i = 1; i < 7; i++) {
      const f = i / 7, q = 1 - f;
      const px = q * q * v.ax + 2 * q * f * mxp + f * f * tip.x, py = q * q * v.ay + 2 * q * f * myp + f * f * tip.y;
      ell(px + (i % 2 ? 4 : -4), py, 4, 2.2, i % 2 ? 0.5 : -0.5); ctx.fill();
    }
    ctx.fillStyle = '#285a2c'; circ(v.ax, v.ay, 9); ctx.fill(); circ(v.ax - 9, v.ay - 3, 7); ctx.fill(); circ(v.ax + 9, v.ay - 2, 7); ctx.fill();
  }

  function drawLantern(c) {
    const x = c.x, y = c.y;
    ctx.fillStyle = '#5a3c26'; ctx.fillRect(x - 2, y - 36, 4, 36);
    ctx.fillRect(x - 2, y - 36, 12, 3);
    if (c.lit) {
      const g = ctx.createRadialGradient(x + 9, y - 26, 2, x + 9, y - 26, 40);
      g.addColorStop(0, 'rgba(253,224,130,0.5)'); g.addColorStop(1, 'rgba(253,224,130,0)');
      ctx.fillStyle = g; ctx.fillRect(x - 32, y - 66, 82, 80);
    }
    ctx.fillStyle = c.lit ? '#fde68a' : '#4b4458'; rrect(x + 4, y - 32, 10, 13, 3); ctx.fill();
    ctx.strokeStyle = '#2b2233'; ctx.lineWidth = 1.2; ctx.stroke();
  }

  function drawGoal() {
    const g = G.goal;
    if (g.x < G.cam.x - 80 || g.x > G.cam.x + view.w + 80) return;
    // the nest
    ctx.fillStyle = '#6b4a2e'; ell(g.x, g.y - 6, 22, 8); ctx.fill();
    ctx.strokeStyle = '#8a6440'; ctx.lineWidth = 1.5;
    for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(g.x + i * 6 - 6, g.y - 10); ctx.lineTo(g.x + i * 6 + 6, g.y - 3); ctx.stroke(); }
    ctx.save(); ctx.translate(g.x, g.y - 8 - (g.hop || 0)); ctx.scale(0.62, 0.62);
    drawOwlSprite('stand', g.x < G.owl.x ? 1 : -1, G.t, '#c9915e', true);
    ctx.restore();
    if (!g.free) {
      ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = 2.2;
      for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(g.x + i * 7, g.y - 2); ctx.lineTo(g.x + i * 7, g.y - 40); ctx.stroke(); }
      ctx.beginPath(); ctx.ellipse(g.x, g.y - 40, 16, 6, 0, Math.PI, 0); ctx.stroke();
      ctx.fillStyle = '#6b7280'; ctx.fillRect(g.x - 17, g.y - 4, 34, 4);
    } else if (G.state === 'play') {
      ctx.fillStyle = `rgba(253,230,138,${0.5 + 0.4 * Math.sin(G.t * 5)})`;
      ctx.font = '600 12px "IBM Plex Sans", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('peep!', g.x + 14, g.y - 34 - Math.abs(Math.sin(G.t * 3)) * 4);
    }
  }

  function drawHints() {
    ctx.textAlign = 'center';
    ctx.font = '600 13px "IBM Plex Sans", sans-serif';
    for (const h of G.L.hints) {
      const x = h.x * T, y = h.row * T;
      if (x < G.cam.x - 300 || x > G.cam.x + view.w + 300) continue;
      const w = ctx.measureText(h.text).width + 16;
      ctx.fillStyle = 'rgba(12,10,24,0.62)'; rrect(x - w / 2, y - 14, w, 22, 6); ctx.fill();
      ctx.fillStyle = '#e7e3ee'; ctx.fillText(h.text, x, y + 2);
    }
  }

  // the owl, standing at (0,0) facing `face`
  function drawOwlSprite(pose, face, t, col = '#a87b52', small = false) {
    const dark = '#76512f', belly = '#ecd5ad';
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    if (pose === 'duck') ctx.scale(1.2, 0.6);
    const air = pose === 'jump' || pose === 'fall' || pose === 'glide';
    // feet
    if (pose !== 'vine' && pose !== 'climb') {
      const k = pose === 'run' ? Math.sin(t * 16) * 3 : 0;
      ctx.fillStyle = '#e8962f';
      ell(-4 + k, -1.2, 3.2, 1.8); ctx.fill(); ell(4 - k, -1.2, 3.2, 1.8); ctx.fill();
    }
    // wings out in the air, up when hanging or climbing
    if (air || pose === 'vine' || pose === 'climb') {
      ctx.fillStyle = dark;
      for (const s of [-1, 1]) {
        // phi: the wing's angle out from hanging straight down (PI is straight up)
        let phi;
        if (pose === 'glide') phi = 1.7 + Math.sin(t * 28) * 0.6;
        else if (pose === 'vine') phi = Math.PI - 0.35;
        else if (pose === 'climb') phi = 2.6 + Math.sin(t * 9 + (s > 0 ? Math.PI : 0)) * 0.35;
        else phi = pose === 'jump' ? 1.1 : 1.9;
        ctx.save(); ctx.translate(s * 8, -16); ctx.rotate(-s * phi);
        ell(0, 8, 4, 10); ctx.fill(); ctx.stroke(); ctx.restore();
      }
    }
    // body
    ctx.fillStyle = col; ell(0, -14, 11, 14); ctx.fill(); ctx.stroke();
    if (pose === 'climb') {
      // from behind: a mottled back and two ear tufts
      ctx.fillStyle = dark;
      for (const [dx, dy] of [[-4, -12], [3, -8], [-1, -4], [4, -16]]) { ell(dx, dy, 2, 1.4); ctx.fill(); }
      ctx.fillStyle = col; tri(-9, -23, -10, -31, -4, -26); ctx.fill(); ctx.stroke(); tri(9, -23, 10, -31, 4, -26); ctx.fill(); ctx.stroke();
      return;
    }
    const fx = face * 2;
    ctx.fillStyle = belly; ell(fx, -10, 7, 9); ctx.fill();
    ctx.strokeStyle = '#b88d5e'; ctx.lineWidth = 1;
    for (const [dx, dy] of [[-2, -12], [2, -9], [-2, -6], [2, -3]]) { ctx.beginPath(); ctx.moveTo(fx + dx - 1.5, dy); ctx.lineTo(fx + dx, dy + 1.5); ctx.lineTo(fx + dx + 1.5, dy); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    if (!air && pose !== 'vine') {
      // folded wings
      ctx.fillStyle = dark;
      const sw = pose === 'run' ? Math.sin(t * 16) * 0.15 : 0;
      ell(-10, -13, 3.6, 9, 0.12 + sw); ctx.fill(); ell(10, -13, 3.6, 9, -0.12 - sw); ctx.fill();
    }
    // ear tufts
    ctx.fillStyle = col;
    tri(-8 + fx * 0.5, -23, -10 + fx * 0.5, -31, -4 + fx * 0.5, -26); ctx.fill(); ctx.stroke();
    tri(8 + fx * 0.5, -23, 10 + fx * 0.5, -31, 4 + fx * 0.5, -26); ctx.fill(); ctx.stroke();
    // face
    ctx.fillStyle = '#f2e4c6';
    circ(fx - 4.3, -19.5, 5.2); ctx.fill(); circ(fx + 4.3, -19.5, 5.2); ctx.fill();
    const blink = pose === 'dead' ? 2 : (Math.sin(t * 1.3 + (small ? 2 : 0)) > 0.985 || pose === 'duck') ? 1 : 0;
    for (const s of [-1, 1]) {
      const ex = fx + s * 4.3, ey = -19.8;
      if (blink === 2) {
        ctx.strokeStyle = '#1c1917'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(ex - 2.2, ey - 2.2); ctx.lineTo(ex + 2.2, ey + 2.2); ctx.moveTo(ex + 2.2, ey - 2.2); ctx.lineTo(ex - 2.2, ey + 2.2); ctx.stroke();
      } else if (blink) {
        ctx.strokeStyle = '#1c1917'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(ex, ey - 0.5, 2.6, 0.2, Math.PI - 0.2); ctx.stroke();
      } else {
        ctx.fillStyle = '#fbbf24'; circ(ex, ey, 3.4); ctx.fill();
        ctx.fillStyle = '#1c1917'; circ(ex + face * 0.9, ey + 0.2, 1.8); ctx.fill();
        ctx.fillStyle = '#fff'; circ(ex + face * 0.9 - 0.6, ey - 0.7, 0.6); ctx.fill();
      }
    }
    ctx.fillStyle = '#e8902f'; tri(fx - 1.7, -17, fx + 1.7, -17, fx + face * 0.4, -13.2); ctx.fill();
  }

  function drawOwlNow() {
    const o = G.owl;
    if (G.state === 'play' && o.inv > 0 && Math.floor(o.inv * 12) % 2) return;
    let pose = 'stand';
    if (G.state === 'dying') pose = 'dead';
    else if (o.vine) pose = 'vine';
    else if (o.climb) pose = 'climb';
    else if (o.duck) pose = 'duck';
    else if (!o.ground) pose = o.gliding ? 'glide' : o.vy < 0 ? 'jump' : 'fall';
    else if (Math.abs(o.vx) > 20) pose = 'run';
    ctx.save();
    ctx.translate(o.x, o.y);
    if (pose === 'vine') ctx.rotate(vinePoint(o.vine, 1).a * -0.6);
    if (pose === 'dead') ctx.rotate(G.dieT * 6 * -o.face);
    if (o.landT > 0 && pose === 'stand') ctx.scale(1.1, 0.9);
    const bob = pose === 'run' ? -Math.abs(Math.sin(o.anim * 16)) * 1.5 : 0;
    ctx.translate(0, bob);
    drawOwlSprite(pose, o.face, o.climb ? o.climbAnim : o.anim);
    ctx.restore();
  }

  function drawEnt(e) {
    if (!e.alive) {
      if (e.type === 'weasel' && e.squish != null && e.squish < 0.5) {
        ctx.save(); ctx.translate(e.x, e.y); ctx.scale(e.face || 1, 0.35); ctx.globalAlpha = 1 - e.squish * 2; drawWeasel(0); ctx.restore();
      }
      return;
    }
    const t = e.t;
    ctx.save();
    switch (e.type) {
      case 'mouse': {
        ctx.translate(e.x, e.y); ctx.scale(Math.sin(t * 0.7) > 0 ? 1 : -1, 1);
        const nib = Math.sin(t * 9) > 0.6 ? 1 : 0;
        ctx.strokeStyle = '#e8b4c4'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-6, -3); ctx.quadraticCurveTo(-12, -2, -14, -7); ctx.stroke();
        ctx.fillStyle = '#b9aa9b'; ell(-1, -5, 7, 4.6); ctx.fill();
        ctx.beginPath(); ctx.moveTo(3, -8); ctx.quadraticCurveTo(9, -8 + nib, 10, -4); ctx.quadraticCurveTo(6, -2, 3, -2); ctx.fill();
        circ(3, -9, 3); ctx.fill(); ctx.fillStyle = '#f9a8d4'; circ(3, -9, 1.7); ctx.fill();
        ctx.fillStyle = '#0f172a'; circ(7, -6.5, 0.9); ctx.fill();
        break;
      }
      case 'firefly': {
        const y = e.y + Math.sin(t * 2.2) * 4, glow = 0.55 + 0.45 * Math.sin(t * 5);
        const g = ctx.createRadialGradient(e.x, y, 1, e.x, y, 14);
        g.addColorStop(0, `rgba(217,249,157,${0.8 * glow})`); g.addColorStop(1, 'rgba(217,249,157,0)');
        ctx.fillStyle = g; ctx.fillRect(e.x - 14, y - 14, 28, 28);
        ctx.fillStyle = '#ecfccb'; circ(e.x, y, 2.6); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.5)'; ell(e.x - 2, y - 3, 2.4, 1.4, 0.5); ctx.fill(); ell(e.x + 2, y - 3, 2.4, 1.4, -0.5); ctx.fill();
        break;
      }
      case 'feather': {
        const y = e.y + Math.sin(t * 2) * 4;
        const g = ctx.createRadialGradient(e.x, y, 2, e.x, y, 20);
        g.addColorStop(0, 'rgba(250,204,21,0.45)'); g.addColorStop(1, 'rgba(250,204,21,0)');
        ctx.fillStyle = g; ctx.fillRect(e.x - 20, y - 20, 40, 40);
        ctx.translate(e.x, y); ctx.rotate(0.5 + Math.sin(t * 1.5) * 0.15);
        ctx.fillStyle = '#facc15'; ell(0, -2, 4.5, 11); ctx.fill();
        ctx.strokeStyle = '#a16207'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(0, 11); ctx.lineTo(0, -12); ctx.stroke();
        break;
      }
      case 'bat': {
        ctx.translate(e.x, e.yy); ctx.scale(e.face, 1);
        const f = Math.sin(t * 22);
        ctx.fillStyle = '#4c3a63';
        for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(s * 10, -10 * f - 2, s * 16, -6 * f); ctx.quadraticCurveTo(s * 10, 2, s * 4, 3); ctx.closePath(); ctx.fill(); }
        ctx.fillStyle = '#5d4878'; ell(0, 0, 5, 4.4); ctx.fill();
        tri(2, -3, 3, -8, 5, -3); ctx.fill(); tri(-1, -3, 0, -8, 2, -3); ctx.fill();
        ctx.fillStyle = '#f87171'; circ(3.2, -0.8, 1); ctx.fill(); circ(0.6, -0.8, 1); ctx.fill();
        break;
      }
      case 'spider': {
        const y = e.ay + e.cur;
        ctx.strokeStyle = 'rgba(230,230,240,0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(e.x, e.ay); ctx.lineTo(e.x, y - 5); ctx.stroke();
        ctx.translate(e.x, y);
        ctx.strokeStyle = '#1f1a26'; ctx.lineWidth = 1.6;
        const w = Math.sin(t * 10) * 1.5;
        for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(s * 7, -3 + i * 3 + w * (i % 2 ? 1 : -1)); ctx.lineTo(s * 10, i * 3.5 - 1); ctx.stroke(); }
        ctx.fillStyle = '#2a2236'; circ(0, 0, 6); ctx.fill(); circ(0, -6, 3.6); ctx.fill();
        ctx.fillStyle = '#e11d48'; ell(0, 1.5, 2.2, 3); ctx.fill();
        ctx.fillStyle = '#fef08a'; circ(-1.3, -6.5, 0.9); ctx.fill(); circ(1.3, -6.5, 0.9); ctx.fill();
        break;
      }
      case 'hedgehog': {
        ctx.translate(e.x, e.y); ctx.scale(e.face || -1, 1);
        const step = Math.sin(t * 12) * 1.5;
        ctx.fillStyle = '#3f2e22'; ell(-5 + step, -1.5, 2.5, 1.6); ctx.fill(); ell(5 - step, -1.5, 2.5, 1.6); ctx.fill();
        ctx.fillStyle = '#5b4330';
        ctx.beginPath(); ctx.moveTo(-13, -3);
        for (let i = 0; i <= 10; i++) { const a = Math.PI + (i / 10) * Math.PI, r = i % 2 ? 11 : 15; ctx.lineTo(Math.cos(a) * r * 0.95 - 1, -3 + Math.sin(a) * r * 0.85); }
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#c9a27e'; ell(9, -5, 5, 4); ctx.fill();
        ctx.fillStyle = '#1c1917'; circ(13.5, -5.5, 1.4); ctx.fill(); circ(9.5, -7, 1); ctx.fill();
        break;
      }
      case 'weasel': ctx.translate(e.x, e.y); ctx.scale(e.face || -1, 1); drawWeasel(t); break;
      case 'squirrel': {
        ctx.translate(e.x, e.y); ctx.scale(e.face, 1);
        const flick = e.wind > 0 ? 0.6 : Math.sin(t * 3) * 0.12;
        ctx.fillStyle = '#9a6b45';
        ctx.save(); ctx.translate(-5, -6); ctx.rotate(-0.4 + flick); ell(-4, -10, 6, 12, -0.3); ctx.fill(); ctx.restore();
        ctx.fillStyle = '#b07a50'; ell(1, -8, 6, 8); ctx.fill();
        ctx.fillStyle = '#e8d0b0'; ell(3, -7, 3, 5); ctx.fill();
        ctx.fillStyle = '#b07a50'; circ(4, -17, 4.6); ctx.fill(); tri(1, -20, 2, -25, 4, -20); ctx.fill();
        ctx.fillStyle = '#1c1917'; circ(6, -18, 1.1); ctx.fill();
        if (e.wind > 0) { ctx.fillStyle = '#8b5a2b'; circ(8, -12, 3); ctx.fill(); }
        break;
      }
      case 'pinecones': {
        // a little pine that drops its cones
        ctx.translate(e.x, e.y);
        ctx.fillStyle = '#4a3423'; ctx.fillRect(-3, -14, 6, 14);
        ctx.fillStyle = '#1f4a33';
        tri(-20, -12, 0, -44, 20, -12); ctx.fill(); tri(-16, -28, 0, -58, 16, -28); ctx.fill();
        ctx.fillStyle = '#7c5530';
        for (const [cx, cy] of [[-9, -20], [7, -30], [-4, -38]]) { ell(cx, cy, 3, 4); ctx.fill(); }
        break;
      }
    }
    ctx.restore();
  }
  function drawWeasel(t) {
    const run = Math.sin(t * 18) * 2;
    ctx.fillStyle = '#7a4f2c';
    ctx.lineCap = 'round'; ctx.strokeStyle = '#7a4f2c'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-12, -6); ctx.quadraticCurveTo(-18, -10, -20, -4); ctx.stroke();
    ctx.fillStyle = '#3b2616'; ell(-8 + run, -1.5, 2.4, 1.6); ctx.fill(); ell(7 - run, -1.5, 2.4, 1.6); ctx.fill();
    ctx.fillStyle = '#8b5a33'; ell(-1, -7, 13, 5); ctx.fill();
    ctx.fillStyle = '#efe0c4'; ell(1, -4.5, 9, 2.4); ctx.fill();
    ctx.fillStyle = '#8b5a33'; ell(12, -10, 5.5, 4.2); ctx.fill();
    ctx.fillStyle = '#efe0c4'; ell(14, -8.4, 3.2, 2); ctx.fill();
    ctx.fillStyle = '#8b5a33'; circ(10, -14, 2); ctx.fill();
    ctx.fillStyle = '#1c1917'; circ(14, -11, 1.1); ctx.fill(); circ(17.3, -9.5, 1); ctx.fill();
  }

  function drawShot(s) {
    if (s.delay > 0) {
      // a shadow growing where it will land
      const f = 1 - Math.min(1, s.delay / 1.2);
      ctx.fillStyle = `rgba(0,0,0,${0.25 + 0.35 * f})`; ell(s.x, s.floor - 1, 6 + 8 * f, 2.5 + 1.5 * f); ctx.fill();
      return;
    }
    ctx.save();
    if (s.kind === 'fall') { ctx.fillStyle = 'rgba(0,0,0,0.5)'; ell(s.x, s.floor - 1, 14, 4); ctx.fill(); }
    const cy = s.kind === 'cone' || s.kind === 'yarnLow' ? s.y - 7 : s.y;
    ctx.translate(s.x, cy); ctx.rotate(s.spin);
    if (s.kind === 'cone' || s.kind === 'fall') {
      ctx.fillStyle = '#7c5530'; ell(0, 0, 6, 8); ctx.fill();
      ctx.strokeStyle = '#4a321b'; ctx.lineWidth = 1.2;
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(-6, i * 4); ctx.lineTo(0, i * 4 + 2.5); ctx.lineTo(6, i * 4); ctx.stroke(); }
    } else if (s.kind === 'acorn') {
      ctx.fillStyle = '#b07a3c'; ell(0, 1, 4, 5); ctx.fill();
      ctx.fillStyle = '#5b3a1e'; ell(0, -2.5, 4.6, 2.6); ctx.fill();
    } else {
      ctx.fillStyle = s.col || '#f472b6'; circ(0, 0, 7.5); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1.2;
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(0, i * 9, 8, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); }
    }
    ctx.restore();
  }

  function drawPart(p) {
    ctx.globalAlpha = Math.min(1, p.life * 2);
    if (p.kind === 'feather') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = '#c9a27e'; ell(0, 0, 2, 5); ctx.fill(); ctx.restore(); }
    else if (p.kind === 'dust') { ctx.fillStyle = 'rgba(200,180,160,0.5)'; circ(p.x, p.y, p.r); ctx.fill(); }
    else { ctx.fillStyle = p.col; ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3); }
    ctx.globalAlpha = 1;
  }

  // ---- the cats, drawn facing right at (0,0) then flipped -------------------------------------------
  const CAT_LOOK = {
    ginger: { body: '#e08a3c', dark: '#b45f1f', belly: '#f6d3a7', eye: '#84cc16', stripes: true, scale: 1 },
    mittens: { body: '#9aa1ad', dark: '#6b7280', belly: '#f8fafc', eye: '#38bdf8', paws: true, scale: 0.95 },
    tuft: { body: '#c4a274', dark: '#8a6a44', belly: '#efe2c8', eye: '#eab308', spots: true, tufts: true, bob: true, scale: 1.4 },
  };
  function drawBoss(b) {
    const L = CAT_LOOK[b.type], t = G.t, s = b.state;
    ctx.save();
    ctx.translate(b.x, b.y);
    if (b.flash > 0 && Math.floor(b.flash * 14) % 2) ctx.globalAlpha = 0.45;
    if (s === 'beaten' && b.t > 0.6) ctx.globalAlpha = Math.max(0, 1 - (b.t - 0.6) / 1.2);
    ctx.scale(b.face * L.scale, L.scale);
    const sit = ['idle', 'intro', 'groom', 'dizzy', 'play', 'pant', 'bat', 'hurt', 'wiggle'].includes(s);
    const walk = ['stalk', 'prowl', 'dash', 'return', 'flee'].includes(s);
    const air = ['pounce', 'retreat'].includes(s) || (s === 'beaten' && b.t > 0.6);
    const step = walk ? Math.sin(t * (s === 'dash' || s === 'flee' ? 26 : 14)) : 0;
    const crouch = s === 'crouch' || s === 'wiggle';
    const lw = 1.1; ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    // tail
    ctx.strokeStyle = L.body; ctx.lineCap = 'round'; ctx.lineWidth = L.bob ? 5 : 4.5;
    ctx.beginPath();
    if (L.bob) { ctx.moveTo(-16, -16); ctx.lineTo(-22, -22 + Math.sin(t * 6) * 2); }
    else {
      const sway = Math.sin(t * (crouch ? 14 : 3)) * (crouch ? 6 : 4);
      ctx.moveTo(-17, -14); ctx.quadraticCurveTo(-30, -16 + sway, -28, sit ? -2 : -32 + sway);
    }
    ctx.stroke();
    if (L.bob) { ctx.strokeStyle = '#1c1917'; ctx.beginPath(); ctx.moveTo(-21, -21); ctx.lineTo(-23, -23); ctx.stroke(); }
    ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    let hx = 16, hy = -22;
    if (sit) {
      // sitting up
      ctx.fillStyle = L.body; ell(-4, -13, 13, 13); ctx.fill(); ctx.stroke();
      ctx.fillStyle = L.belly; ell(1, -11, 6, 9); ctx.fill();
      ctx.fillStyle = L.paws ? '#f8fafc' : L.body;
      const paw = (s === 'play' || (s === 'bat' && b.paw > 0)) ? Math.sin(t * 14) * 5 : 0;
      ell(5, -2, 4, 2.6); ctx.fill(); ctx.stroke();
      if (s === 'groom') { ell(10, -24, 3, 4); ctx.fill(); } else { ell(11 + paw * 0.5, -2 - Math.abs(paw), 4, 2.6); ctx.fill(); ctx.stroke(); }
      hx = 7; hy = -29;
      if (s === 'play') { ctx.fillStyle = '#f472b6'; circ(20 + paw, -5, 6); ctx.fill(); }
    } else {
      // on four legs
      const by = crouch ? -10 : -14, rearUp = s === 'wiggle' ? Math.sin(t * 22) * 0.06 : 0;
      ctx.save(); ctx.rotate(crouch ? -0.08 + rearUp : air ? clamp(b.vy * 0.0006, -0.3, 0.3) : 0);
      ctx.fillStyle = L.dark;
      const legs = air ? [[-12, 4], [-6, 4], [8, 4], [14, 4]] : [[-12, step], [-6, -step], [8, -step], [13, step]];
      for (const [lx, sw] of legs) { ctx.fillRect(lx + sw * 2 - 2, by + 2, 4.5, (crouch ? 8 : 12) - (air ? 3 : 0)); }
      ctx.fillStyle = L.body; ell(0, by - 2, 20, 9); ctx.fill(); ctx.stroke();
      ctx.fillStyle = L.belly; ell(2, by + 3, 13, 3.6); ctx.fill();
      if (L.paws) { ctx.fillStyle = '#f8fafc'; for (const [lx, sw] of legs) ell(lx + sw * 2 + 0.3, by + (crouch ? 10 : 14) - (air ? 3 : 0), 3, 2); ctx.fill(); }
      if (L.stripes) { ctx.strokeStyle = L.dark; ctx.lineWidth = 2; for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * 6 - 2, by - 10); ctx.quadraticCurveTo(i * 6, by - 4, i * 6 - 1, by + 1); ctx.stroke(); } }
      if (L.spots) { ctx.fillStyle = L.dark; for (let i = 0; i < 7; i++) { circ(-14 + i * 4.5, by - 3 + (i % 2) * 4, 1.4); ctx.fill(); } }
      ctx.restore();
      hx = 18; hy = crouch ? -16 : -21;
      if (air) hy -= 2;
    }
    if (L.stripes && sit) { ctx.strokeStyle = L.dark; ctx.lineWidth = 2; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-14, -18 + i * 6); ctx.quadraticCurveTo(-9, -16 + i * 6, -8, -14 + i * 6); ctx.stroke(); } }
    if (L.spots && sit) { ctx.fillStyle = L.dark; for (let i = 0; i < 6; i++) { circ(-12 + (i % 3) * 5, -18 + Math.floor(i / 3) * 7, 1.3); ctx.fill(); } }
    // head
    ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.fillStyle = L.body;
    tri(hx - 7, hy - 5, hx - 6, hy - 16, hx - 1, hy - 8); ctx.fill(); ctx.stroke();
    tri(hx + 1, hy - 8, hx + 5, hy - 17, hx + 8, hy - 5); ctx.fill(); ctx.stroke();
    if (L.tufts) { ctx.strokeStyle = '#1c1917'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(hx - 6, hy - 16); ctx.lineTo(hx - 6.5, hy - 21); ctx.moveTo(hx + 5, hy - 17); ctx.lineTo(hx + 5.5, hy - 22); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = lw;
    ctx.fillStyle = '#f9a8d4'; tri(hx + 2.5, hy - 8.5, hx + 5, hy - 14, hx + 6.5, hy - 6.5); ctx.fill();
    ctx.fillStyle = L.body; circ(hx, hy, 9.5); ctx.fill(); ctx.stroke();
    if (L.tufts) { ctx.fillStyle = L.belly; ell(hx + 1, hy + 5, 8, 4); ctx.fill(); }
    ctx.fillStyle = L.belly; ell(hx + 6, hy + 3, 4.5, 3.6); ctx.fill();
    // eyes
    const closed = s === 'groom' || (s === 'hurt' && b.type !== 'tuft') || s === 'pant' && Math.sin(t * 3) > 0.7;
    for (const [ex, er] of [[hx + 4.5, 2.6], [hx - 1, 2.2]]) {
      if (s === 'dizzy' || s === 'beaten') {
        ctx.strokeStyle = '#1c1917'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(ex, hy - 2, 1.8, t * 8, t * 8 + 4.5); ctx.stroke();
      } else if (closed) {
        ctx.strokeStyle = '#1c1917'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(ex, hy - 2.5, er, 0.2, Math.PI - 0.2); ctx.stroke();
      } else {
        ctx.fillStyle = L.eye; ell(ex, hy - 2, er, er * 1.1); ctx.fill();
        ctx.fillStyle = '#111'; ell(ex + 0.5, hy - 2, crouch || air ? 1.2 : 0.6, er * 0.95); ctx.fill();
      }
    }
    ctx.fillStyle = '#e879a6'; tri(hx + 8.5, hy + 1, hx + 11, hy + 1, hx + 10, hy + 3); ctx.fill();
    if (s === 'pant' || s === 'roar' || s === 'intro' && b.type === 'tuft' || s === 'crouch' && b.type === 'tuft') {
      ctx.fillStyle = '#3b0f1a'; ell(hx + 7, hy + 6, 3.4, s === 'roar' || s === 'intro' ? 3.6 : 2.2); ctx.fill();
      if (s === 'pant') { ctx.fillStyle = '#f472b6'; ell(hx + 8, hy + 8 + Math.sin(t * 16), 2, 3); ctx.fill(); }
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(hx + 9, hy + 3); ctx.lineTo(hx + 17, hy + 1); ctx.moveTo(hx + 9, hy + 4); ctx.lineTo(hx + 17, hy + 5); ctx.stroke();
    if (s === 'dizzy') {
      for (let i = 0; i < 3; i++) {
        const a = t * 4 + i * 2.1;
        ctx.fillStyle = '#fde68a'; drawStar(hx + Math.cos(a) * 12, hy - 16 + Math.sin(a) * 4, 3);
      }
    }
    ctx.restore();
  }
  function drawStar(x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath(); ctx.fill();
  }

  function drawBossBar() {
    const b = G.boss;
    if (!b || !G.arena || b.gone) return;
    const w = Math.min(240, view.cssW * 0.5), x = (view.cssW - w) / 2, y = 10;
    ctx.fillStyle = 'rgba(10,8,20,0.7)'; rrect(x - 8, y - 4, w + 16, 30, 8); ctx.fill();
    ctx.fillStyle = '#e7e3ee'; ctx.font = '600 12px "IBM Plex Mono", monospace'; ctx.textAlign = 'left';
    ctx.fillText(b.name, x, y + 11);
    const pw = (w - 90) / b.max;
    for (let i = 0; i < b.max; i++) {
      ctx.fillStyle = i < b.hp ? '#f472b6' : 'rgba(255,255,255,0.12)';
      rrect(x + 86 + i * pw, y + 2, pw - 5, 12, 4); ctx.fill();
    }
    if (VULN[b.type].includes(b.state)) { ctx.fillStyle = '#fde68a'; ctx.font = '600 11px "IBM Plex Sans", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('Now! Land on her head', view.cssW / 2, y + 40); }
  }
  function drawBanner() {
    const bn = G.banner;
    if (!bn) return;
    const a = Math.min(1, bn.t * 4, (bn.dur - bn.t) * 2);
    ctx.globalAlpha = a;
    ctx.font = '600 14px "IBM Plex Sans", sans-serif'; ctx.textAlign = 'center';
    const maxW = Math.min(520, view.cssW - 40);
    const lines = wrap(bn.text, maxW - 24);
    const h = lines.length * 19 + 16, y = G.arena ? 50 : 14;
    ctx.fillStyle = 'rgba(12,10,24,0.82)'; rrect(view.cssW / 2 - maxW / 2, y, maxW, h, 9); ctx.fill();
    ctx.fillStyle = '#fde68a';
    lines.forEach((l, i) => ctx.fillText(l, view.cssW / 2, y + 22 + i * 19));
    ctx.globalAlpha = 1;
  }
  function wrap(text, w) {
    const out = []; let line = '';
    for (const word of text.split(' ')) {
      const tryL = line ? line + ' ' + word : word;
      if (ctx.measureText(tryL).width > w && line) { out.push(line); line = word; } else line = tryL;
    }
    if (line) out.push(line);
    return out;
  }

  // ---- the page around the canvas -----------------------------------------------------------------
  function hud() {
    if (!G) return;
    $('#lvName').textContent = G.L.name;
    $('#score').textContent = G.score.toLocaleString();
    const lives = $('#lives');
    if (lives.childElementCount !== G.lives) {
      lives.innerHTML = '';
      for (let i = 0; i < G.lives; i++) { const im = document.createElement('img'); im.src = '../owl.svg'; im.alt = ''; lives.appendChild(im); }
      lives.setAttribute('aria-label', `${G.lives} owls left`);
    }
  }
  const card = $('#overlay');
  function hideCard() { card.classList.add('hidden'); }
  function showCard(kind) {
    card.classList.remove('hidden');
    const title = $('#ovTitle'), text = $('#ovText'), score = $('#ovScore'), list = $('#levelList'), btns = $('#ovButtons');
    const go = $('#btnGo'), alt = $('#btnLevels');
    score.classList.add('hidden'); list.classList.add('hidden'); btns.classList.remove('hidden'); alt.classList.remove('hidden');
    card.dataset.kind = kind;
    if (kind === 'menu') {
      mode = 'menu';
      title.textContent = 'Whisker Woods';
      text.textContent = 'The barn cats have chased the owlets deep into the woods. Run, jump, climb and swing through the trees to bring them home, and duck when things come flying.';
      btns.classList.add('hidden'); list.classList.remove('hidden');
      renderLevels();
    } else if (kind === 'pause') {
      mode = 'pause';
      title.textContent = 'Paused'; text.textContent = `${G.L.name}. ${G.lives} ${G.lives === 1 ? 'owl' : 'owls'} left.`;
      go.textContent = 'Resume'; alt.textContent = 'Levels';
    } else if (kind === 'over') {
      mode = 'pause';
      title.textContent = 'Out of owls';
      text.textContent = 'The woods win this time. Every level starts you with five owls, and the checkpoints are where you left them.';
      go.textContent = 'Try again'; alt.textContent = 'Levels';
    } else if (kind === 'won') {
      mode = 'pause';
      const last = G.li === DEFS.length - 1;
      title.textContent = last ? 'Every owlet is home!' : 'Owlet saved!';
      text.textContent = last ? 'Ginger, Mittens and Old Tuft have gone back to the barn, and the owlets are tucked up in the old oak. The woods are quiet again.' : `${G.L.name} is done.${G.boss ? ` ${G.boss.name} has slunk back to the barn.` : ''}`;
      score.classList.remove('hidden');
      score.innerHTML = `${G.mice} mice · ${G.flies} fireflies · time bonus ${G.bonus.toLocaleString()}<br>score <b>${G.score.toLocaleString()}</b>${G.newBest ? ' · new best!' : ` · best ${(save.best[G.li] || 0).toLocaleString()}`}`;
      go.textContent = last ? 'Play again' : 'Next level'; alt.textContent = 'Levels';
    }
  }
  function renderLevels() {
    const list = $('#levelList');
    list.innerHTML = '';
    DEFS.forEach((f, i) => {
      const L = f(), locked = i >= save.unlocked;
      const b = document.createElement('button');
      b.className = 'level'; b.disabled = locked;
      b.innerHTML = `<b>${i + 1}. ${L.name}</b><small>${locked ? 'Save the owlet before this to open it.' : L.blurb}</small><span class="pct${save.best[i] ? ' done' : ''}">${locked ? 'locked' : save.best[i] ? save.best[i].toLocaleString() : 'new'}</span>`;
      b.onclick = () => { sfx.unlock(); startLevel(i); };
      list.appendChild(b);
    });
  }
  $('#btnGo').onclick = () => {
    sfx.unlock();
    const kind = card.dataset.kind;
    if (kind === 'pause') { mode = 'play'; hideCard(); }
    else if (kind === 'over') startLevel(G.li);
    else if (kind === 'won') startLevel(G.li === DEFS.length - 1 ? 0 : G.li + 1);
  };
  $('#btnLevels').onclick = () => showCard('menu');
  function togglePause() {
    if (!G) return;
    if (mode === 'play' && G.state !== 'won' && G.state !== 'over') showCard('pause');
    else if (mode === 'pause' && card.dataset.kind === 'pause') { mode = 'play'; hideCard(); }
  }
  $('#btnPause').onclick = togglePause;
  const muteBtn = $('#btnMute');
  function updMute() { muteBtn.classList.toggle('muted', sfx.muted); muteBtn.setAttribute('aria-label', sfx.muted ? 'Unmute sound' : 'Mute sound'); }
  muteBtn.onclick = () => { sfx.setMuted(!sfx.muted); updMute(); };
  updMute();

  window.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    sfx.unlock();
    const k = KEYMAP[e.key];
    if (k) { e.preventDefault(); if (!e.repeat || !keys[k]) press(k, true); return; }
    if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') { togglePause(); e.preventDefault(); }
    else if (e.key === 'm' || e.key === 'M') { sfx.setMuted(!sfx.muted); updMute(); }
    else if (e.key === 'Enter' && !card.classList.contains('hidden')) {
      if (card.dataset.kind === 'menu') { const first = [...document.querySelectorAll('.level:not([disabled])')].pop(); if (first) first.click(); }
      else $('#btnGo').click();
    }
  });
  window.addEventListener('keyup', e => { const k = KEYMAP[e.key]; if (k) press(k, false); });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play' && G && G.state === 'play' && !api.manual) showCard('pause'); });
  // the header's ? (../defense/js/og.js) pauses before showing How to play
  window.ogPause = () => { if (mode === 'play' && G && G.state !== 'won' && G.state !== 'over') showCard('pause'); };

  // touch: ◀ ▶ under the left thumb, ▲ ▼ under the right; slide between them without lifting
  const touches = new Map();
  function padRead() {
    const held = { left: false, right: false, up: false, down: false };
    for (const v of touches.values()) if (v) held[v] = true;
    for (const k of ['left', 'right', 'up', 'down']) if (held[k] !== keys[k]) press(k, held[k]);
    document.querySelectorAll('#pad [data-k]').forEach(el => el.classList.toggle('on', held[el.dataset.k]));
  }
  function padWhich(pad, e) {
    const r = pad.getBoundingClientRect();
    if (pad.id === 'padL') return e.clientX < r.left + r.width / 2 ? 'left' : 'right';
    return e.clientY < r.top + r.height / 2 ? 'up' : 'down';
  }
  for (const pad of document.querySelectorAll('#pad .padhalf')) {
    pad.addEventListener('pointerdown', e => { e.preventDefault(); sfx.unlock(); pad.setPointerCapture(e.pointerId); touches.set(e.pointerId, padWhich(pad, e)); padRead(); });
    pad.addEventListener('pointermove', e => { if (touches.has(e.pointerId)) { touches.set(e.pointerId, padWhich(pad, e)); padRead(); } });
    const end = e => { touches.delete(e.pointerId); padRead(); };
    pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  }
  // pads show on a touch screen, and hide again once the arrow keys are used (a laptop with a touchscreen)
  const markTouch = () => document.body.classList.add('touch');
  window.addEventListener('touchstart', markTouch, { passive: true });
  window.addEventListener('keydown', e => { if (KEYMAP[e.key]) document.body.classList.remove('touch'); });
  if (window.matchMedia && matchMedia('(pointer: coarse)').matches) markTouch();

  function resize() {
    const r = $('#stage').getBoundingClientRect();
    view.cssW = Math.max(1, r.width); view.cssH = Math.max(1, r.height);
    view.dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(view.cssW * view.dpr); cv.height = Math.round(view.cssH * view.dpr);
    const rows = view.cssH < 520 ? 11 : 14;
    view.s = Math.min(view.cssH / (rows * T), view.cssW / (16 * T));
    view.w = view.cssW / view.s; view.h = view.cssH / view.s;
    if (G) updCam(0, true);
  }
  window.addEventListener('resize', resize);
  resize();

  // ---- the loop --------------------------------------------------------------------------------
  let last = 0, acc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    last = now;
    if (G && mode === 'play' && !api.manual) {
      acc += dt;
      while (acc >= STEP) { step(STEP); acc -= STEP; }
    } else acc = 0;
    draw();
  }

  // for testing: window.woods.run(seconds) steps the game without the clock
  const api = window.woods = {
    manual: false,
    get G() { return G; }, keys, pressed, P, DEFS, save, view,
    start: startLevel, step, draw, showCard,
    run(sec, each) { const n = Math.round(sec / STEP); for (let i = 0; i < n; i++) { if (each) each(G); step(STEP); if (mode !== 'play') break; } draw(); },
    warp(tx, row) { G.owl = newOwl({ x: (tx + 0.5) * T, y: (row + 1) * T }); updCam(0, true); },
    press,
  };

  showCard('menu');
  requestAnimationFrame(frame);
})();
