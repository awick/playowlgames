'use strict';
// Moonlight Swoop: an owl flies across the farm at night. Tap to flap; hold
// to fold her wings and dive, to snatch mice from the grass. The ground, the
// farm things and bats end the flight. Drawn with Owl Defense's art
// (../defense/js/render.js). World units are metres with y up and the ground
// at y = 0; she stays put on screen and the farm scrolls past.
(() => {
  const $ = s => document.querySelector(s);
  const DPR = () => Math.min(window.devicePixelRatio || 1, 2.5);
  const BEST_KEY = 'owlswoop.best', MUTE_KEY = 'owlswoop.muted';
  const SKY = 8.5;                // metres of sky above the ground on screen (she can't fly higher)
  const BELOW = 0.9;              // and this much ground below it
  const OWL_R = 0.36;             // her size for bumping into things
  const FLAP = 7.0;               // upward speed a flap gives (m/s)
  const GLIDE_G = 15, GLIDE_MAX = 4.2;   // gliding: gravity and fastest fall
  const DIVE_G = 40, DIVE_MAX = 15;      // diving: folding her wings stops any climb at once
  const ZOOM = 11.5;              // a flap out of a swoop, or from low over the grass, shoots her up
  const BELLY_SECS = 13;          // a full belly lasts this long; mice fill it back up
  const MOUSE_FOOD = 0.3, GOLD_FOOD = 0.7;
  const HOLD_TO_DIVE = 0.13;      // a press held this long folds her wings
  const SKIM_SECS = 1.2, SKIM_G = 4, SKIM_MAX = 1.4; // letting go of a dive levels her out low over the grass
  const CATCH_H = 1.2;            // she snatches a mouse with her middle this low
  const CATCH_DX = 0.8;           // and this close to it along the ground
  const speedAt = d => Math.min(8.5, 4.6 + d * 0.012); // she speeds up as she goes
  const R = 12;                   // Owl Defense draws owls at this size; scaled from it
  const MOUSE = ENEMIES.runner;
  const SPARKS = ['#facc15', '#fde68a', '#ffffff', '#f472b6'];

  const canvas = $('#sky'), ctx = canvas.getContext('2d'), stage = $('#stage');
  let W = 300, H = 300, ppm = 30;
  let best = 0;
  try { best = Number(localStorage.getItem(BEST_KEY)) || 0; } catch (e) { /* storage blocked */ }
  let mode = 'start';             // start | ready | play | pause | over
  let time = 0, run = null;
  const parts = [], texts = [];
  let banner = null;

  // ---- sound --------------------------------------------------------------------
  const sfx = (() => {
    const VOLUME = 2.2;
    let ac = null, master = null, muted = false;
    const last = {};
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
      const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
    }
    function noise({ at = 0, dur = 0.2, vol = 0.2, f = 1200, f2 = f, q = 1 } = {}) {
      const t = ac.currentTime + at, n = Math.ceil(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource(), bp = ac.createBiquadFilter(), g = ac.createGain();
      src.buffer = buf; bp.type = 'bandpass'; bp.Q.value = q;
      bp.frequency.setValueAtTime(f, t); bp.frequency.exponentialRampToValueAtTime(Math.max(40, f2), t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp); bp.connect(g); g.connect(master); src.start(t);
    }
    return {
      get muted() { return muted; },
      setMuted(m) { muted = m; try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) { /* blocked */ } },
      unlock() { if (!muted) audio(); },
      zoom() { if (ok('zoom', 0.15)) noise({ dur: 0.3, vol: 0.12, f: 500, f2: 1800, q: 1.2 }); },
      hungry() { if (ok('hungry', 1)) { tone(520, { f2: 440, dur: 0.14, vol: 0.08, type: 'triangle' }); tone(440, { f2: 330, at: 0.16, dur: 0.2, vol: 0.08, type: 'triangle' }); } },
      flap() { if (ok('flap', 0.05)) noise({ dur: 0.12, vol: 0.14, f: 800, f2: 450, q: 1.4 }); },
      dive() { if (ok('dive', 0.3)) noise({ dur: 0.5, vol: 0.08, f: 900, f2: 2600, q: 1.8 }); },
      catch(n) { if (!ok('catch', 0.04)) return; const f = 880 * Math.pow(1.12, Math.min(n - 1, 8)); tone(f, { f2: f * 1.5, dur: 0.09, vol: 0.09 }); tone(f * 1.5, { f2: f * 2, at: 0.07, dur: 0.1, vol: 0.07 }); },
      gold() { if (ok('gold', 0.2)) [988, 1319, 1568, 1976].forEach((f, i) => tone(f, { at: i * 0.05, dur: 0.15, vol: 0.06, type: 'triangle' })); },
      firefly() { if (ok('firefly', 0.05)) { tone(1500, { f2: 2100, dur: 0.12, vol: 0.05 }); tone(2100, { f2: 2600, at: 0.07, dur: 0.12, vol: 0.04 }); } },
      bump() { if (ok('bump', 0.3)) { tone(140, { f2: 90, dur: 0.12, vol: 0.12, type: 'triangle' }); noise({ dur: 0.1, vol: 0.06, f: 500, f2: 250 }); } },
      crash() { if (ok('crash', 0.5)) { tone(170, { f2: 60, dur: 0.35, vol: 0.25, type: 'triangle' }); noise({ dur: 0.25, vol: 0.18, f: 600, f2: 150 }); } },
      milestone() { if (ok('milestone', 1)) [523, 659, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.08, dur: 0.35, vol: 0.07, type: 'triangle' })); },
      hoot() { if (ok('hoot', 1)) { tone(440, { f2: 400, dur: 0.22, vol: 0.07, attack: 0.04 }); tone(400, { f2: 360, at: 0.28, dur: 0.3, vol: 0.06, attack: 0.05 }); } },
    };
  })();
  function updateMuteBtn() {
    const b = $('#btnMute');
    b.classList.toggle('muted', sfx.muted);
    b.setAttribute('aria-label', sfx.muted ? 'Unmute sound' : 'Mute sound');
  }

  // ---- screen ---------------------------------------------------------------------
  function fit() {
    const r = stage.getBoundingClientRect(), d = DPR();
    W = Math.max(200, r.width); H = Math.max(200, r.height);
    canvas.width = Math.round(W * d); canvas.height = Math.round(H * d);
    ppm = Math.min(H / (SKY + BELOW), W / 11); // at least 11 m across; a tall screen shows sky above
  }
  const viewW = () => W / ppm;
  const owlX = () => Math.min(viewW() * 0.3, 7);          // where she sits on screen, metres from the left
  const sx = x => (x - run.dist + owlX()) * ppm;
  const sy = y => H - (y + BELOW) * ppm;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[Math.floor(Math.random() * a.length)];

  // ---- the farm, built just ahead of her --------------------------------------------
  // Each farm thing has boxes and circles to bump into (a little inside the drawing).
  function makeThing(kind, x) {
    switch (kind) {
      case 'hay': return { kind, x, w: 1.3, boxes: [[0.08, 0, 1.22, 0.95]] };
      case 'hay2': return { kind, x, w: 1.3, boxes: [[0.08, 0, 1.22, 1.9]] };
      case 'fence': return { kind, x, w: 3.2, boxes: [[0, 0, 3.2, 0.95]] };
      case 'scarecrow': return { kind, x, w: 1.5, boxes: [[0.5, 0, 1.0, 2.35], [0.1, 1.25, 1.4, 1.65]] };
      case 'silo': { const h = rand(4.2, 5.6); return { kind, x, w: 2.3, h, boxes: [[0.2, 0, 2.1, h - 0.3]] }; }
      case 'barn': return { kind, x, w: 5.2, boxes: [[0.1, 0, 5.1, 2.7], [1.1, 2.7, 4.1, 3.7], [1.9, 3.7, 3.3, 4.2]] };
      case 'tree': { const h = rand(2.0, 3.5); return { kind, x, w: 3, h, boxes: [[1.25, 0, 1.75, h]], circles: [[1.5, h + 1.2, 1.35]] }; }
      case 'meadow': return { kind, x, w: rand(8, 12), boxes: [] }; // open grass with a group of mice
      case 'bats': { const y = rand(3.4, 5.2); return { kind, x, w: 1.6, y, bats: [0, 1, 2].map(i => ({ dx: 0.3 + i * 0.5, dy: (i - 1) * 0.55, ph: i * 1.7 })) }; }
    }
  }
  function kindsAt(d) {
    const k = ['hay', 'hay', 'fence', 'scarecrow', 'tree', 'meadow', 'meadow'];
    if (d > 40) k.push('hay2', 'silo', 'tree', 'meadow');
    if (d > 90) k.push('barn', 'bats', 'silo', 'meadow');
    if (d > 180) k.push('bats', 'barn', 'silo', 'meadow');
    return k;
  }
  // How high a farm thing reaches, so mice are only put where there's room to climb after them.
  function topOf(t) {
    let top = 0;
    for (const b of t.boxes || []) top = Math.max(top, b[3]);
    for (const c of t.circles || []) top = Math.max(top, c[1] + c[2]);
    if (t.bats) top = t.y - 1.9; // she can pass under a flock
    return top;
  }
  function buildAhead() {
    while (run.nextX < run.dist + viewW() + 6) {
      const t = run.upcoming || makeThing(pick(kindsAt(run.nextX)), run.nextX);
      t.x = run.nextX;
      // she speeds up, so gaps and meadows stretch to keep about the same time in them
      const sc = speedAt(t.x) / speedAt(0);
      if (t.kind === 'meadow') t.w *= sc;
      run.things.push(t);
      if (t.kind === 'meadow') { // a group to scoop up in one swoop
        const n = 3 + (Math.random() < 0.5 ? 1 : 0), lo = t.x + 1.2, hi = t.x + t.w - 2.5;
        for (let i = 0; i < n; i++) run.mice.push({ x: lo + (hi - lo) * (i + 0.5) / n, lo, hi, dir: Math.random() < 0.5 ? -1 : 1, sp: rand(0.4, 0.8), gold: Math.random() < 0.06, ph: Math.random() * 6 });
      }
      const gap = rand(5.5, 9.5) * sc - Math.min(2.5, run.nextX / 160);
      const next = run.upcoming = makeThing(pick(kindsAt(t.x + t.w + gap)), 0);
      // room to dive after clearing this one, and to zoom back up over what comes next
      const from = t.x + t.w + 0.8 + sc * topOf(t) * 0.2, to = t.x + t.w + gap - Math.max(1.6, sc * (topOf(next) * 0.9 + 0.6));
      // mice scurry about in the gaps; fireflies drift above them
      if (to - from > 0.8) {
        const n = Math.random() < 0.7 ? 1 : 2;
        for (let i = 0; i < n; i++) run.mice.push({ x: rand(from, to), lo: from, hi: to, dir: Math.random() < 0.5 ? -1 : 1, sp: rand(0.5, 1.1), gold: Math.random() < 0.08, ph: Math.random() * 6 });
        if (Math.random() < 0.35) run.flies.push({ x: rand(from, to), y: rand(2.5, 7.2), ph: Math.random() * 6 });
      }
      run.nextX = t.x + t.w + gap;
    }
    const gone = run.dist - owlX() - 6;
    run.things = run.things.filter(t => t.x + t.w > gone);
    run.mice = run.mice.filter(m => m.x > gone && !m.caught);
    run.flies = run.flies.filter(f => f.x > gone && !f.caught);
  }

  // ---- a flight ---------------------------------------------------------------------------
  function newRun() {
    run = { dist: 0, y: 5.5, vy: 0, belly: 1, weak: false, warned: false, held: false, pressAt: 0, diving: false, flapT: -9, wing: 0, alive: true,
      things: [], mice: [], flies: [], upcoming: null, nextX: 14, score: 0, caught: 0, combo: 0, comboBest: 0, overAt: 0, nextMark: 100 };
    buildAhead();
    hud();
  }
  function press() {
    if (mode === 'ready') { mode = 'play'; }
    if (mode !== 'play') return;
    run.held = true; run.pressAt = time;
    if (run.weak) { // too hungry to flap: she can still fold her wings and dive for a mouse
      if (time - (run.weakT || -9) > 0.8) { run.weakT = time; texts.push({ x: run.dist, y: run.y + 0.9, text: 'too hungry!', color: '#fca5a5', life: 0.8, max: 0.8, size: 14 }); }
      return;
    }
    // every press is a flap; a swoop ends with it. Out of a swoop or low down it's a big zoom up.
    const zoom = run.diving || time < (run.skimUntil || 0) || run.y < 2.2;
    run.vy = Math.max(run.vy, zoom ? ZOOM : FLAP); run.flapT = time; run.skimUntil = 0;
    if (zoom) { sfx.zoom(); for (let i = 0; i < 8; i++) parts.push({ x: run.dist - 0.2, y: run.y - 0.2, vx: rand(-4, -1), vy: rand(-2, 0.5), life: 0.45, max: 0.45, color: '#e9d5ff', kind: 'spark' }); }
    if (run.combo > 1) { texts.push({ x: run.dist, y: run.y + 0.9, text: `swoop ×${run.combo}!`, color: '#fde047', life: 1, max: 1, size: 15 }); }
    run.combo = 0;
    sfx.flap();
  }
  function release() { run && (run.held = false); }

  function update(dt) {
    time += dt;
    if (mode === 'ready') { run.y = 5.5 + Math.sin(time * 3) * 0.25; run.wing += dt * 0.8; }
    if (mode === 'play') step(dt);
    for (const p of parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= (p.kind === 'feather' ? 1.2 : 4) * dt; if (p.kind === 'feather') p.vx *= 0.97; }
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life <= 0) parts.splice(i, 1);
    for (const t of texts) { t.life -= dt; t.y += 0.7 * dt; }
    for (let i = texts.length - 1; i >= 0; i--) if (texts[i].life <= 0) texts.splice(i, 1);
    if (banner) { banner.life -= dt; if (banner.life <= 0) banner = null; }
  }
  function step(dt) {
    const r = run;
    const wasDiving = r.diving;
    r.diving = r.held && time - r.pressAt > HOLD_TO_DIVE;
    if (r.diving && !wasDiving) { sfx.dive(); r.vy = Math.min(r.vy, -2); } // wings folded: down at once
    if (wasDiving && !r.diving) { r.skimUntil = time + SKIM_SECS; r.vy = Math.max(r.vy, -1); } // pulls out of the dive
    const skim = !r.diving && time < (r.skimUntil || 0);
    const g = r.diving ? DIVE_G : skim ? SKIM_G : GLIDE_G, maxFall = r.diving ? DIVE_MAX : skim ? SKIM_MAX : GLIDE_MAX;
    r.vy = Math.max(-maxFall, r.vy - g * dt);
    r.y += r.vy * dt;
    if (r.y > SKY - 0.5) { r.y = SKY - 0.5; r.vy = Math.min(0, r.vy); }
    r.wing += dt * (time - r.flapT < 0.3 ? 2.2 : 0.7);
    const sp = speedAt(r.dist);
    r.dist += sp * dt;
    r.belly = Math.max(0, r.belly - dt / BELLY_SECS);
    if (r.belly < 0.3 && !r.warned) { r.warned = true; banner = { text: 'Hungry! Swoop for mice', life: 1.8, max: 1.8 }; sfx.hungry(); }
    if (r.belly > 0.45) r.warned = false;
    if (r.belly <= 0 && !r.weak) { r.weak = true; sfx.hungry(); banner = { text: 'Too hungry to flap!', life: 1.6, max: 1.6 }; }
    buildAhead();
    // the ground and the farm
    // the grass is soft: she bounces back up, but the swoop is over
    if (r.y - OWL_R < 0) {
      if (r.weak) return crash('hungry'); // she lands in the grass, too tired to go on
      r.y = OWL_R; r.vy = 4.2;
      if (time - (r.bumpT || -9) > 0.4) {
        r.bumpT = time;
        if (r.combo > 1) texts.push({ x: r.dist, y: r.y + 0.9, text: `swoop ×${r.combo}!`, color: '#fde047', life: 1, max: 1, size: 15 });
        r.combo = 0;
        for (let i = 0; i < 6; i++) parts.push({ x: r.dist, y: 0.2, vx: rand(-2, 1), vy: rand(0.5, 2.5), life: 0.6, max: 0.6, color: '#25502f', kind: 'spark' });
        sfx.bump();
      }
    }
    const ox = r.dist;
    for (const t of r.things) {
      if (t.x > ox + 6 || t.x + t.w < ox - 1) continue;
      for (const [x0, y0, x1, y1] of t.boxes || []) {
        const cx = Math.max(t.x + x0, Math.min(t.x + x1, ox)), cy = Math.max(y0, Math.min(y1, r.y));
        if (Math.hypot(ox - cx, r.y - cy) < OWL_R) return crash();
      }
      for (const [x, y, rr] of t.circles || []) if (Math.hypot(ox - (t.x + x), r.y - y) < OWL_R + rr) return crash();
      if (t.bats) for (const b of t.bats) { const p = batAt(t, b); if (Math.hypot(ox - p.x, r.y - p.y) < OWL_R + 0.28) return crash(); }
    }
    // mice in the grass
    for (const m of r.mice) {
      m.x += m.dir * m.sp * dt;
      if (m.x < m.lo || m.x > m.hi) { m.dir *= -1; m.x = Math.max(m.lo, Math.min(m.hi, m.x)); }
      if (!m.caught && Math.abs(m.x - ox) < CATCH_DX && r.y < CATCH_H) {
        m.caught = true; r.caught++; r.combo++; r.comboBest = Math.max(r.comboBest, r.combo);
        const pts = 10 * r.combo * (m.gold ? 5 : 1);
        r.score += pts;
        r.belly = Math.min(1, r.belly + (m.gold ? GOLD_FOOD : MOUSE_FOOD));
        if (r.weak) { r.weak = false; texts.push({ x: r.dist, y: r.y + 1.4, text: 'phew!', color: '#bbf7d0', life: 1, max: 1, size: 15 }); }
        burst(m.x, 0.3, m.gold ? 22 : 10, m.gold ? SPARKS : ['#e8b4c4', '#ffffff', '#b9aa9b'], 3);
        texts.push({ x: m.x, y: 1.3, text: r.combo > 1 ? `+${pts} ×${r.combo}` : `+${pts}`, color: m.gold ? '#fde047' : '#ffffff', life: 0.9, max: 0.9, size: m.gold ? 17 : 14 });
        if (m.gold) sfx.gold(); else sfx.catch(r.combo);
        hud();
      }
    }
    for (const f of r.flies) {
      if (!f.caught && Math.hypot(f.x - ox, (f.y + Math.sin(time * 2 + f.ph) * 0.3) - r.y) < 0.7) {
        f.caught = true; r.score += 3;
        burst(f.x, f.y, 12, ['#fef08a', '#bef264', '#ffffff'], 2);
        texts.push({ x: f.x, y: f.y + 0.4, text: '+3', color: '#fef08a', life: 0.8, max: 0.8, size: 13 });
        sfx.firefly(); hud();
      }
    }
    if (r.dist >= r.nextMark) { banner = { text: `${r.nextMark} m!`, life: 1.6, max: 1.6 }; r.nextMark += 100; sfx.milestone(); }
    hudScore();
  }
  const batAt = (t, b) => ({ x: t.x + b.dx + Math.sin(time * 2.2 + b.ph) * 0.15, y: t.y + b.dy + Math.sin(time * 1.6 + b.ph) * 1.3 });
  const totalScore = () => Math.floor(run.dist) + run.score;
  function crash(why) {
    const r = run;
    r.alive = false;
    mode = 'over'; r.overAt = time;
    for (let i = 0; i < 14; i++) parts.push({ x: r.dist, y: Math.max(0.3, r.y), vx: rand(-3, 3), vy: rand(-1, 4), life: rand(0.8, 1.4), max: 1.4, color: Math.random() < 0.5 ? '#a87b52' : '#f5e6d3', kind: 'feather', rot: rand(0, 6) });
    sfx.crash();
    const total = totalScore(), isBest = total > best;
    if (isBest) { best = total; try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* blocked */ } }
    hud();
    setTimeout(() => showCard(isBest ? 'A new best!' : why === 'hungry' ? 'Too hungry to fly on. She needs mice to keep going!' : 'Bump!', `<b>${total}</b> score · <b>${Math.floor(r.dist)} m</b> · <b>${r.caught}</b> mice${r.comboBest > 1 ? ` · best swoop ×${r.comboBest}` : ''}<br>best <b>${best}</b>`, 'Fly again'), 500);
  }
  function burst(x, y, n, colors, speed) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), v = rand(0.3, 1) * speed;
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.4, 0.8), max: 0.8, color: pick(colors), kind: 'spark' });
    }
  }

  // ---- drawing ---------------------------------------------------------------------------------
  const STARS = Array.from({ length: 120 }, () => ({ x: Math.random(), y: Math.random() * 0.8, r: rand(0.6, 1.6), tw: rand(0, 6) }));
  function draw() {
    const d = DPR();
    ctx.setTransform(d, 0, 0, d, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b1230'); g.addColorStop(0.75, '#22365c'); g.addColorStop(1, '#2b3f5e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const dist = run ? run.dist : 0;
    for (const s of STARS) { // stars drift slowly
      const x = ((s.x * W - dist * ppm * 0.03) % W + W) % W;
      ctx.globalAlpha = 0.45 + 0.4 * Math.sin(time * 1.5 + s.tw);
      ctx.fillStyle = '#e2e8f0'; ctx.fillRect(x, s.y * H * 0.7, s.r, s.r);
    }
    ctx.globalAlpha = 1;
    const mr = Math.min(W, H) * 0.07, mx = W * 0.82, my = H * 0.15; // the moon
    const glow = ctx.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 3);
    glow.addColorStop(0, 'rgba(254,249,195,0.25)'); glow.addColorStop(1, 'rgba(254,249,195,0)');
    ctx.fillStyle = glow; ctx.fillRect(mx - mr * 3, my - mr * 3, mr * 6, mr * 6);
    circle(ctx, mx, my, mr); ctx.fillStyle = '#fef9c3'; ctx.fill();
    ctx.fillStyle = 'rgba(180,170,120,0.25)';
    for (const [cx, cy, cr] of [[-0.3, -0.2, 0.22], [0.25, 0.1, 0.16], [-0.05, 0.4, 0.12]]) { circle(ctx, mx + cx * mr, my + cy * mr, cr * mr); ctx.fill(); }
    // far hills and a line of trees, slower than the farm
    hills(0.15, '#16233d', 2.2, 0.8);
    hills(0.4, '#14261f', 1.2, 1.7);
    if (!run) return;
    // a band of cloud at the top of her flying height: she can't climb through it
    const cy = sy(SKY + 0.25), cOff = run.dist * ppm * 0.6;
    ctx.fillStyle = 'rgba(203,213,225,0.10)';
    for (let k = -1; k < W / (2.2 * ppm) + 2; k++) {
      const x = k * 2.2 * ppm - (cOff % (2.2 * ppm));
      ctx.beginPath(); ctx.ellipse(x, cy + Math.sin(k * 1.7) * 0.15 * ppm, 1.5 * ppm, 0.45 * ppm, 0, 0, Math.PI * 2); ctx.fill();
    }
    // the ground
    const gy = sy(0);
    ctx.fillStyle = '#1d3b24'; ctx.fillRect(0, gy, W, H - gy);
    ctx.fillStyle = '#25502f'; ctx.fillRect(0, gy, W, 3);
    ctx.strokeStyle = 'rgba(74,222,128,0.18)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = 0; k < 60; k++) { const x = ((k * 37.7 - dist * ppm) % (W + 40) + W + 40) % (W + 40) - 20; ctx.moveTo(x, gy + 2); ctx.lineTo(x - 2, gy - 5); ctx.moveTo(x + 3, gy + 2); ctx.lineTo(x + 4, gy - 4); }
    ctx.stroke();
    for (const t of run.things) drawThing(t);
    for (const f of run.flies) if (!f.caught) drawFly(f);
    for (const m of run.mice) if (!m.caught) drawMouse(m);
    if (mode !== 'over' || time - run.overAt < 0.05) drawOwl();
    for (const p of parts) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      if (p.kind === 'feather') { ctx.save(); ctx.translate(sx(p.x), sy(p.y)); ctx.rotate(p.rot + p.life * 4); ctx.beginPath(); ctx.ellipse(0, 0, 0.12 * ppm, 0.04 * ppm, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
      else { circle(ctx, sx(p.x), sy(p.y), 2.2); ctx.fill(); }
    }
    ctx.globalAlpha = 1; ctx.textAlign = 'center';
    for (const t of texts) {
      ctx.globalAlpha = Math.min(1, t.life / t.max * 2);
      ctx.font = `600 ${t.size}px "IBM Plex Sans", sans-serif`;
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,8,20,0.75)'; ctx.fillStyle = t.color;
      ctx.strokeText(t.text, sx(t.x), sy(t.y)); ctx.fillText(t.text, sx(t.x), sy(t.y));
    }
    ctx.globalAlpha = 1;
    if (banner) {
      const k = banner.life / banner.max;
      ctx.globalAlpha = Math.min(1, k * 3, (1 - k) * 6);
      ctx.font = `600 ${Math.round(Math.min(28, W / 14))}px "IBM Plex Sans", sans-serif`;
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(10,8,20,0.8)'; ctx.fillStyle = '#fde68a';
      ctx.strokeText(banner.text, W / 2, H * 0.14); ctx.fillText(banner.text, W / 2, H * 0.14);
      ctx.globalAlpha = 1;
    }
    drawBelly();
    if (mode === 'ready') {
      ctx.font = '600 16px "IBM Plex Sans", sans-serif'; ctx.fillStyle = '#e9d5ff';
      ctx.globalAlpha = 0.7 + 0.3 * Math.sin(time * 4);
      ctx.fillText(document.body.classList.contains('touch') ? 'Tap to flap' : 'Click or Space to flap', sx(run.dist), sy(run.y + 1.4));
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = 'left';
  }
  // How full she is, top left: green, then amber, then flashing red.
  function drawBelly() {
    if (!run) return;
    const b = run.belly, x = 12, y = 12, w = Math.min(150, W * 0.36), h = 9;
    const low = b < 0.3, flash = low && Math.sin(time * 10) > 0;
    ctx.font = '600 11px "IBM Plex Mono", monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = low ? '#fca5a5' : 'rgba(226,232,240,0.75)';
    ctx.fillText(run.weak ? 'starving' : low ? 'hungry' : 'belly', x, y + h / 2);
    const bx = x + 64;
    ctx.fillStyle = 'rgba(10,8,20,0.55)'; ctx.fillRect(bx, y, w, h);
    ctx.fillStyle = b > 0.5 ? '#4ade80' : b >= 0.3 ? '#fbbf24' : flash ? '#fecaca' : '#ef4444';
    ctx.fillRect(bx, y, w * b, h);
    ctx.strokeStyle = 'rgba(226,232,240,0.35)'; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, y + 0.5, w - 1, h - 1);
    ctx.textBaseline = 'alphabetic';
  }
  function hills(par, color, amp, base) {
    const off = (run ? run.dist : 0) * ppm * par, y0 = sy(0);
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W + 20; x += 16) { const wx = (x + off) / ppm; ctx.lineTo(x, y0 - (base + amp * (0.5 + 0.5 * Math.sin(wx * 0.35 * (par + 0.6)) * Math.sin(wx * 0.13 + 1))) * ppm); }
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  }
  // Owl Defense's farm things, drawn in metres from the bottom left.
  function obstacle(kind, cw, ch, x, y, w, h) {
    ctx.save();
    ctx.translate(sx(x), sy(y + h));
    ctx.scale(w * ppm / (cw * CELL), h * ppm / (ch * CELL));
    drawObstacle(ctx, { kind, x: 0, y: 0, w: cw, h: ch });
    ctx.restore();
  }
  function drawThing(t) {
    if (sx(t.x + t.w) < -20 || sx(t.x) > W + 20) return;
    switch (t.kind) {
      case 'hay': obstacle('hay', 1, 1, t.x, 0, 1.3, 1.0); break;
      case 'hay2': obstacle('hay', 1, 1, t.x, 0, 1.3, 1.0); obstacle('hay', 1, 1, t.x, 0.95, 1.3, 1.0); break;
      case 'scarecrow': obstacle('scarecrow', 2, 2, t.x, 0, 1.5, 2.5); break;
      case 'silo': obstacle('silo', 2, 3, t.x, 0, 2.3, t.h); break;
      case 'barn': obstacle('barn', 4, 3, t.x, 0, 5.2, 4.3); break;
      case 'tree': {
        ctx.fillStyle = '#3b2a1c';
        ctx.fillRect(sx(t.x + 1.2), sy(t.h + 0.6), 0.6 * ppm, (t.h + 0.6) * ppm);
        obstacle('tree', 2, 2, t.x, t.h - 0.25, 3, 2.9);
        break;
      }
      case 'fence': {
        ctx.strokeStyle = '#7a5a34'; ctx.lineWidth = Math.max(2, 0.12 * ppm); ctx.lineCap = 'round';
        ctx.beginPath();
        for (let k = 0; k <= 3; k++) { const x = sx(t.x + k * 1.05 + 0.05); ctx.moveTo(x, sy(0)); ctx.lineTo(x, sy(1.0)); }
        for (const h of [0.45, 0.85]) { ctx.moveTo(sx(t.x), sy(h)); ctx.lineTo(sx(t.x + 3.2), sy(h)); }
        ctx.stroke();
        break;
      }
      case 'bats': for (const b of t.bats) drawBat(batAt(t, b), b.ph); break;
    }
  }
  // Bats are trouble, so they stand out: a pale rim and glowing red eyes.
  function drawBat(p, ph) {
    const x = sx(p.x), y = sy(p.y), s = 0.4 * ppm, f = Math.sin(time * 14 + ph);
    ctx.fillStyle = '#2a2440'; ctx.strokeStyle = 'rgba(226,232,240,0.6)'; ctx.lineWidth = 1.2;
    for (const g of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(x + g * s * 0.2, y - s * 0.1);
      ctx.quadraticCurveTo(x + g * s * 1.0, y - s * (0.2 + f * 0.8), x + g * s * 1.4, y + s * (0.1 - f * 0.4));
      ctx.quadraticCurveTo(x + g * s * 0.9, y + s * 0.15, x + g * s * 0.2, y + s * 0.2);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.beginPath(); ctx.ellipse(x, y, s * 0.35, s * 0.45, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - s * 0.28, y - s * 0.3); ctx.lineTo(x - s * 0.18, y - s * 0.62); ctx.lineTo(x - s * 0.05, y - s * 0.38);
    ctx.moveTo(x + s * 0.28, y - s * 0.3); ctx.lineTo(x + s * 0.18, y - s * 0.62); ctx.lineTo(x + s * 0.05, y - s * 0.38); ctx.fill(); // ears
    ctx.shadowColor = '#fb7185'; ctx.shadowBlur = 6; ctx.fillStyle = '#fb7185';
    circle(ctx, x - s * 0.13, y - s * 0.12, s * 0.07); ctx.fill(); circle(ctx, x + s * 0.13, y - s * 0.12, s * 0.07); ctx.fill();
    ctx.shadowBlur = 0;
  }
  function drawMouse(m) {
    ctx.save();
    ctx.translate(sx(m.x), sy(0.22));
    const s = 0.62 * ppm / 14;
    ctx.scale(s, s);
    if (m.gold) { ctx.shadowColor = '#facc15'; ctx.shadowBlur = 10; }
    drawEnemyShape(ctx, MOUSE, 0, 0, m.dir > 0 ? 0 : Math.PI, time * 0.4, m.ph, m.gold ? '#facc15' : MOUSE.color);
    ctx.restore();
  }
  function drawFly(f) {
    const x = sx(f.x), y = sy(f.y + Math.sin(time * 2 + f.ph) * 0.3), pulse = 0.7 + 0.3 * Math.sin(time * 5 + f.ph);
    const g = ctx.createRadialGradient(x, y, 0, x, y, 0.45 * ppm);
    g.addColorStop(0, `rgba(254,240,138,${0.55 * pulse})`); g.addColorStop(1, 'rgba(190,242,100,0)');
    ctx.fillStyle = g; ctx.fillRect(x - 0.45 * ppm, y - 0.45 * ppm, 0.9 * ppm, 0.9 * ppm);
    circle(ctx, x, y, Math.max(2, 0.06 * ppm)); ctx.fillStyle = '#fefce8'; ctx.fill();
  }
  // Wings out while flying (Owl Defense's night owl), folded into a dive.
  function drawOwl() {
    const r = run, x = sx(r.dist), y = sy(r.y);
    ctx.save();
    ctx.translate(x, y);
    if (r.diving) {
      const a = Math.atan2(-r.vy, speedAt(r.dist)); // nose along her path
      ctx.rotate(a - Math.PI / 2 + 0.25);
      const s = 0.85 * ppm / (2.1 * R);
      ctx.scale(s * 0.85, s);
      drawEnemyShape(ctx, { r: R, shape: 'owlet' }, 0, 0, Math.PI / 2, 0, 0, '#a87b52');
    } else {
      ctx.rotate(Math.max(-0.35, Math.min(0.35, -r.vy * 0.05)));
      const s = 0.8 * ppm / (1.9 * R);
      ctx.scale(s, s);
      drawEnemyShape(ctx, { r: R, shape: 'nightowl' }, 0, 0, 0.3, r.wing, 0, '#a87b52');
    }
    ctx.restore();
  }

  // ---- header and cards ------------------------------------------------------------------------
  function hud() {
    $('#mice').textContent = run ? run.caught : 0;
    hudScore();
    $('#best').textContent = best;
  }
  let shownScore = -1;
  function hudScore() { const s = run ? totalScore() : 0; if (s !== shownScore) { shownScore = s; $('#score').textContent = s; } }
  function showCard(text, scoreHtml, button) {
    $('#ovText').textContent = text;
    $('#ovScore').classList.toggle('hidden', !scoreHtml);
    if (scoreHtml) $('#ovScore').innerHTML = scoreHtml;
    $('#btnPlay').textContent = button;
    $('#overlay').classList.remove('hidden');
  }
  const RULES = $('#ovText').textContent;
  function start() {
    newRun();
    parts.length = 0; texts.length = 0; banner = null;
    mode = 'ready';
    $('#overlay').classList.add('hidden');
    sfx.hoot();
  }
  function pause(on) {
    if (on && (mode === 'play' || mode === 'ready')) { run.held = false; mode = 'pause'; showCard(RULES, `Paused · <b>${totalScore()}</b> score · <b>${Math.floor(run.dist)} m</b>`, 'Resume'); }
    else if (!on && mode === 'pause') { mode = 'ready'; $('#overlay').classList.add('hidden'); }
  }

  // ---- input --------------------------------------------------------------------------------------
  stage.addEventListener('pointerdown', ev => {
    if (ev.pointerType !== 'mouse') document.body.classList.add('touch');
    if (ev.target.closest('.card')) return;
    sfx.unlock();
    if (mode === 'over' && time - run.overAt > 0.6) { start(); return; }
    press();
  });
  for (const e of ['pointerup', 'pointercancel', 'pointerleave']) stage.addEventListener(e, release);
  document.addEventListener('keydown', ev => {
    if (ev.repeat) { if (ev.key === ' ' || ev.key === 'ArrowUp') ev.preventDefault(); return; }
    if (ev.target.closest && ev.target.closest('button') && (ev.key === ' ' || ev.key === 'Enter')) return;
    if (ev.key === ' ' || ev.key === 'ArrowUp' || ev.key === 'w' || ev.key === 'W') {
      ev.preventDefault(); sfx.unlock();
      if (mode === 'start' || (mode === 'over' && time - run.overAt > 0.6)) start();
      else press();
    } else if (ev.key === 'Enter' && mode !== 'play') { ev.preventDefault(); $('#btnPlay').click(); }
    else if (ev.key === 'p' || ev.key === 'P' || ev.key === 'Escape') pause(mode === 'play' || mode === 'ready');
    else if (ev.key === 'm' || ev.key === 'M') { sfx.setMuted(!sfx.muted); updateMuteBtn(); }
  });
  document.addEventListener('keyup', ev => { if (ev.key === ' ' || ev.key === 'ArrowUp' || ev.key === 'w' || ev.key === 'W') release(); });
  $('#btnPlay').addEventListener('click', () => { sfx.unlock(); if (mode === 'pause') pause(false); else start(); });
  $('#btnPause').addEventListener('click', () => pause(mode === 'play' || mode === 'ready'));
  window.ogPause = () => pause(true); // the ? help in the header (../defense/js/og.js)
  $('#btnMute').addEventListener('click', () => { sfx.setMuted(!sfx.muted); updateMuteBtn(); if (!sfx.muted) sfx.unlock(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
  if (window.matchMedia && matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  window.addEventListener('resize', fit);

  // ---- loop -----------------------------------------------------------------------------------------
  let last = performance.now();
  function tick(now = last + 16.7) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (mode !== 'pause') update(dt);
    draw();
  }
  function frame(now) { tick(now); requestAnimationFrame(frame); }
  fit();
  newRun();
  hud();
  updateMuteBtn();
  requestAnimationFrame(frame);
  window.owlswoop = { get run() { return run; }, get mode() { return mode; }, tick, start, press, release, get time() { return time; } };
})();
