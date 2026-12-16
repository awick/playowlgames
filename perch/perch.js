'use strict';
// Perch: owls swoop in over the farm one at a time. Tap to drop each one onto
// the pile on an old fence post. Owls are boxes in physics.js and are drawn with Owl Defense's
// art (../defense/js/render.js). World units are metres with y up; the top of
// the post is y = 0 and the field is at GROUND.
(() => {
  const $ = s => document.querySelector(s);
  const DPR = () => Math.min(window.devicePixelRatio || 1, 2.5);
  const BEST_KEY = 'owlperch.best', HIGH_KEY = 'owlperch.height', MUTE_KEY = 'owlperch.muted';
  const LIVES = 3;
  const STEP = 1 / 120;            // physics step
  const GROUND = -3.2;             // the field
  const PERCH_W = 3.0, PERCH_H = 0.32;
  const FALL_Y = -1.0;             // an owl below this has fallen off the post
  const FLY_ABOVE = 2.7;           // owls fly in this far above the top of the pile
  const SLEEP_BELOW = 4.5;          // owls this far under the top fall asleep and stop moving
  const PERFECT_DX = 0.14;         // a landing this close to the middle of the owl below is perfect
  const SETTLE_SECS = 2.5;
  const BALANCE = 3;               // how fast landed owls damp their wobble (per second)
  const TUMBLE_SECS = 2;
  const FEATHER_EVERY = 5;         // while a life is missing, a golden feather turns up after this many owls
  const FEATHER_STAYS = 3;         // and waits for this many owls before it blows away           // owls falling this close together cost one life between them         // count a landed owl after this long even if the pile still sways
  const R = 12;                    // owls are drawn at Owl Defense's size, then scaled
  // Sizes in metres. Shapes come from Owl Defense: owlet and horned owl sitting, night owl flying.
  const KINDS = {
    owlet:  { w: 0.85, h: 0.9,  mass: 0.8, shape: 'owlet', colors: ['#d3a676', '#c9915e', '#dcb58a'] },
    owl:    { w: 1.05, h: 1.1,  mass: 1.2, shape: 'owlet', colors: ['#8f5f36', '#a87b52', '#9b6a40'] },
    barn:   { w: 1.4,  h: 0.92, mass: 1.3, shape: 'owlet', colors: ['#ead7b4', '#e2c79a'] },
    horned: { w: 1.0,  h: 1.38, mass: 1.6, shape: 'hornedowl', colors: ['#a86b3c', '#96603a'] },
  };
  // How much of the drawn owl's body the box covers (in units of r), per shape.
  const EXTENT = { owlet: { w: 1.9, h: 2.1, eye: 0.36 }, hornedowl: { w: 1.96, h: 2.24, eye: 0.3 } };
  const MILESTONES = [[3.5, 'Higher than the barn!'], [6, 'Past the silo!'], [12.5, 'Treetop height!'], [20, 'Halfway to the clouds!'], [30, 'In the clouds!'], [45, 'The moon is getting closer!']];
  const SPARKS = ['#facc15', '#fde68a', '#ffffff', '#f472b6'];

  const canvas = $('#sky'), ctx = canvas.getContext('2d'), stage = $('#stage');
  const RULES = $('#ovText').textContent; // shown again on the pause card
  let W = 300, H = 300, ppm = 50;  // css pixels and pixels per metre
  let best = 0, bestHeight = 0;
  try { best = Number(localStorage.getItem(BEST_KEY)) || 0; bestHeight = Number(localStorage.getItem(HIGH_KEY)) || 0; } catch (e) { /* storage blocked */ }

  let mode = 'start';              // start | play | pause | over
  let time = 0, acc = 0;
  let world, perch, owls, cur, run, camY = GROUND - 0.5, flyY = FLY_ABOVE;
  const parts = [], texts = [], rings = [], fleeing = [], fireflies = [];
  let feather = null;               // a golden feather: drop an owl through it to win back a life
  let banner = null, windArrow = 0;

  // ---- sound ------------------------------------------------------------------
  // Synthesized with Web Audio, like Owl Clicker. Starts on the first tap.
  const sfx = (() => {
    const VOLUME = 2.2;
    let ac = null, master = null, muted = false;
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
    function tone(f, { f2 = f, type = 'sine', at = 0, dur = 0.15, vol = 0.2, attack = 0.005 } = {}) {
      if (muted || !audio()) return;
      const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
    }
    function noise({ at = 0, dur = 0.2, vol = 0.2, f = 1200, f2 = f, q = 1 } = {}) {
      if (muted || !audio()) return;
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
      hoot() { tone(440, { f2: 400, dur: 0.22, vol: 0.07, attack: 0.04 }); tone(400, { f2: 360, at: 0.28, dur: 0.3, vol: 0.06, attack: 0.05 }); },
      drop() { noise({ dur: 0.35, vol: 0.12, f: 2200, f2: 500, q: 2 }); },
      land(v) { const k = Math.min(1, v / 8); tone(150, { f2: 60, dur: 0.18, vol: 0.12 + 0.25 * k, type: 'triangle' }); noise({ dur: 0.12, vol: 0.06 + 0.12 * k, f: 500, f2: 200 }); },
      perfect(n) { const b = 523 * Math.pow(1.06, Math.min(n, 8)); [1, 1.26, 1.5, 2].forEach((m, i) => tone(b * m, { at: i * 0.06, dur: 0.22, vol: 0.09, type: 'triangle' })); },
      firefly() { tone(1500, { f2: 2100, dur: 0.12, vol: 0.06 }); tone(2100, { f2: 2600, at: 0.07, dur: 0.12, vol: 0.05 }); },
      fall() { tone(700, { f2: 180, dur: 0.6, vol: 0.12, type: 'triangle' }); },
      featherIn() { tone(1175, { f2: 1400, dur: 0.25, vol: 0.06 }); tone(1568, { at: 0.12, dur: 0.3, vol: 0.05 }); },
      life() { [659, 784, 988, 1319].forEach((f, i) => tone(f, { at: i * 0.07, dur: 0.3, vol: 0.09, type: 'triangle' })); },
      milestone() { [523, 659, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.09, dur: 0.4, vol: 0.08, type: 'triangle' })); },
      over() { [392, 330, 262].forEach((f, i) => tone(f, { at: i * 0.22, dur: 0.4, vol: 0.12, type: 'triangle' })); },
    };
  })();
  function updateMuteBtn() {
    const b = $('#btnMute');
    b.classList.toggle('muted', sfx.muted);
    b.setAttribute('aria-label', sfx.muted ? 'Unmute sound' : 'Mute sound');
  }

  // ---- screen -----------------------------------------------------------------
  function fit() {
    const r = stage.getBoundingClientRect(), d = DPR();
    W = Math.max(200, r.width); H = Math.max(200, r.height);
    canvas.width = Math.round(W * d); canvas.height = Math.round(H * d);
    ppm = Math.min(W / 7.4, H / 11);
  }
  const viewW = () => W / ppm, viewH = () => H / ppm;
  const sx = x => W / 2 + x * ppm;
  const sy = y => H - (y - camY) * ppm;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[Math.floor(Math.random() * a.length)];

  // ---- a run --------------------------------------------------------------------
  function newRun() {
    world = new Phys.World(-10);
    perch = world.add(new Phys.Body(PERCH_W, PERCH_H, 0, 0.9));
    perch.y = -PERCH_H / 2;
    owls = []; cur = null;
    parts.length = texts.length = rings.length = fleeing.length = fireflies.length = 0;
    feather = null;
    run = { score: 0, lives: LIVES, lostAt: -9, featherWait: FEATHER_EVERY, perched: 0, streak: 0, top: 0, maxTop: 0, milestone: 0, nextOwl: 0.6, overT: 0, newBest: false };
    camY = GROUND - 0.5; flyY = FLY_ABOVE; banner = null; acc = 0;
    hud();
  }
  function kindFor(n) {
    const pool = ['owlet', 'owlet', 'owl'];
    if (n >= 3) pool.push('owl', 'barn');
    if (n >= 8) pool.push('horned', 'barn');
    if (n >= 16) pool.push('horned');
    return pick(pool);
  }
  // The next owl swoops in from one side, flying back and forth until you tap.
  function spawnOwl() {
    const kind = kindFor(run.perched), k = KINDS[kind], dir = Math.random() < 0.5 ? 1 : -1;
    const range = flyRange();
    const speed = Math.min(4.4, 2.0 + run.perched * 0.07) * rand(0.9, 1.1);
    let wind = 0;
    if (run.perched >= 10 && Math.random() < 0.45) wind = (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.min(1.6, (run.perched - 10) * 0.05));
    cur = { kind, k, color: pick(k.colors), state: 'fly', dir, speed, x: -dir * (range + 1.5), y: flyY, t: rand(0, 6), wind, body: null, landedAt: 0, calmT: 0, impact: 0 };
    if (Math.random() < 0.55 && fireflies.length < 2) addFirefly();
    if (!feather && run.lives < LIVES && run.featherWait <= 0) {
      // just above the top owl, so a good drop onto the pile flies right through it
      const topOwl = owls.filter(o => o.state !== 'fall').sort((a, b) => b.body.y - a.body.y)[0];
      const fx = (topOwl ? topOwl.body.x : 0) + rand(-0.15, 0.15);
      feather = { x: Math.max(-1.4, Math.min(1.4, fx)), y: rand(run.top + 0.95, run.top + 1.4), t: 0, left: FEATHER_STAYS, gone: 0 };
      run.featherWait = FEATHER_EVERY;
      texts.push({ x: feather.x, y: feather.y + 0.5, text: 'Drop through the feather: +1 life', color: '#fde047', life: 2.6, max: 2.6, size: 15 });
      sfx.featherIn();
    }
    sfx.hoot();
  }
  const flyRange = () => Math.max(1.6, Math.min(viewW() / 2 - 0.8, 4.2));
  const featherBob = () => feather ? 0.12 * Math.sin(feather.t * 2.2) : 0;
  function addFirefly() {
    fireflies.push({ x: rand(-2.2, 2.2), y: rand(run.top + 0.9, run.top + FLY_ABOVE - 0.7), ph: rand(0, 6), t: 0 });
  }

  // Tap: drop the flying owl. It falls with the speed it was flying at.
  function act() {
    if (mode !== 'play' || !cur) return;
    if (cur.state === 'fly') {
      const k = cur.k, b = new Phys.Body(k.w, k.h, k.mass, 0.8);
      b.x = cur.x; b.y = cur.y;
      b.vx = cur.dir * cur.speed; b.vy = 0.3 * 2.4 * Math.cos(2.4 * cur.t);
      b.owl = cur;
      world.add(b);
      cur.body = b; cur.state = 'fall';
      owls.push(cur);
      // a few feathers as it folds its wings
      for (let i = 0; i < 6; i++) parts.push({ x: b.x, y: b.y, vx: rand(-1.5, 1.5), vy: rand(-0.5, 1), life: 0.7, max: 0.7, color: cur.color, kind: 'feather', rot: rand(0, 6) });
      sfx.drop();
    }
  }

  // ---- update --------------------------------------------------------------------
  const speedOf = b => Math.hypot(b.vx, b.vy);
  function topOf(b) { // highest point of a turned box
    const c = Math.abs(Math.cos(b.rot)), s = Math.abs(Math.sin(b.rot));
    return b.y + (s * b.w + c * b.h) / 2;
  }
  function update(dt) {
    time += dt;
    if (mode === 'play') {
      // the flying owl
      flyY += (run.top + FLY_ABOVE - flyY) * Math.min(1, dt * 2);
      if (cur && cur.state === 'fly') {
        cur.t += dt;
        const range = flyRange();
        cur.x += cur.dir * cur.speed * dt + cur.wind * 0.25 * dt;
        if (cur.x > range && cur.dir > 0) cur.dir = -1;
        if (cur.x < -range && cur.dir < 0) cur.dir = 1;
        cur.y = flyY + 0.3 * Math.sin(2.4 * cur.t);
      }
      // physics
      acc = Math.min(acc + dt, STEP * 10);
      while (acc >= STEP) {
        if (cur && cur.state === 'fall' && !cur.landedAt && cur.wind) cur.body.fx += cur.body.mass * cur.wind;
        if (cur && cur.body && !cur.landedAt) cur.impact = speedOf(cur.body);
        world.step(STEP);
        acc -= STEP;
        // owls that have landed keep their balance a little: their wobble dies down
        for (const o of owls) {
          if (o.state === 'sleep' || (o.state === 'fall' && !o.landedAt)) continue;
          o.body.av *= 1 - STEP * BALANCE; o.body.vx *= 1 - STEP * BALANCE * 0.3;
        }
        if (cur && cur.body && !cur.landedAt && world.touching(cur.body).length) land(cur);
      }
      // the landed owl: count it once the pile calms down
      if (cur && cur.landedAt) {
        const calm = owls.every(o => o.state === 'sleep' || (speedOf(o.body) < 0.15 && Math.abs(o.body.av) < 0.3));
        cur.calmT = calm ? cur.calmT + dt : 0;
        if (cur.calmT > 0.3 || time - cur.landedAt > SETTLE_SECS) {
          cur.state = 'perch';
          run.perched++; run.score++;
          cur = null; run.nextOwl = 0.35;
          if (feather) { if (--feather.left <= 0 && !feather.gone) feather.gone = time; }
          else if (run.lives < LIVES) run.featherWait--;
          hud();
        }
      }
      // owls that fell off
      for (const o of owls.slice()) {
        if (o.body.y > FALL_Y && Math.abs(o.body.x) < 14) continue;
        owlFell(o);
      }
      // the pile's top, and owls deep down falling asleep
      let top = 0;
      for (const o of owls) if (o.state !== 'fall') top = Math.max(top, topOf(o.body));
      run.top = top;
      if (top > run.maxTop) { run.maxTop = top; checkMilestones(); $('#height').textContent = top.toFixed(1); }
      for (const o of owls) {
        if (o.state !== 'perch' || top - o.body.y < SLEEP_BELOW || speedOf(o.body) > 0.08) continue;
        o.state = 'sleep'; o.body.setMass(0); o.body.vx = o.body.vy = o.body.av = 0;
      }
      for (const o of owls) if (o.state === 'sleep' && o.inWorld !== false && top - o.body.y > SLEEP_BELOW + 8) { world.remove(o.body); o.inWorld = false; }
      // fireflies
      for (const f of fireflies) {
        f.t += dt;
        f.x += Math.sin(f.t * 0.8 + f.ph) * 0.35 * dt;
        f.y += Math.cos(f.t * 0.6 + f.ph * 1.3) * 0.2 * dt;
        if (cur && cur.body && !cur.landedAt && Math.hypot(cur.body.x - f.x, cur.body.y - f.y) < 0.65) {
          f.caught = true; run.score++;
          burst(f.x, f.y, 14, ['#fef08a', '#bef264', '#ffffff'], 2.5);
          texts.push({ x: f.x, y: f.y + 0.3, text: '+1', color: '#fef08a', life: 0.9, max: 0.9, size: 18 });
          sfx.firefly(); hud();
        }
      }
      for (let i = fireflies.length - 1; i >= 0; i--) if (fireflies[i].caught || fireflies[i].y < run.top - 1) fireflies.splice(i, 1);
      // the golden feather
      if (feather) {
        feather.t += dt;
        feather.y = Math.max(feather.y, run.top + 0.9); // never buried by the pile
        if (feather.gone && time - feather.gone > 0.8) feather = null;
        else if (!feather.gone && cur && cur.body && !cur.landedAt && Math.hypot(cur.body.x - feather.x, cur.body.y - (feather.y + featherBob())) < 0.75) {
          run.lives = Math.min(LIVES, run.lives + 1);
          burst(feather.x, feather.y, 24, ['#fde047', '#facc15', '#ffffff'], 3);
          rings.push({ x: feather.x, y: feather.y, r0: 0.2, r1: 1.6, life: 0.6, max: 0.6, color: '#fde047' });
          texts.push({ x: feather.x, y: feather.y + 0.4, text: '+1 life!', color: '#fde047', life: 1.4, max: 1.4, size: 22 });
          feather = null;
          sfx.life(); hud();
        }
      }
      // next owl, or the end
      if (run.lives <= 0) {
        run.overT += dt;
        if (run.overT > 1.4) gameOver();
      } else if (!cur) {
        run.nextOwl -= dt;
        if (run.nextOwl <= 0) spawnOwl();
      }
    }
    // camera: keep the flying owl in the upper part of the screen
    const target = Math.max(GROUND - 0.5, (mode === 'start' ? 0 : run.top) + FLY_ABOVE + 1 - 0.8 * viewH());
    camY += (target - camY) * Math.min(1, dt * 2.5);
    const windNow = (cur && !cur.landedAt && cur.wind) || 0;
    windArrow += Math.max(-dt * 3, Math.min(dt * 3, windNow - windArrow));
    // effects
    for (const p of parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= (p.kind === 'feather' ? 1.5 : 4) * dt; if (p.kind === 'feather') p.vx *= 0.97; }
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life <= 0) parts.splice(i, 1);
    for (const t of texts) { t.life -= dt; t.y += 0.8 * dt; }
    for (let i = texts.length - 1; i >= 0; i--) if (texts[i].life <= 0) texts.splice(i, 1);
    for (const r of rings) r.life -= dt;
    for (let i = rings.length - 1; i >= 0; i--) if (rings[i].life <= 0) rings.splice(i, 1);
    for (const f of fleeing) { f.t += dt; f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 1.2 * dt; }
    for (let i = fleeing.length - 1; i >= 0; i--) if (fleeing[i].t > 3) fleeing.splice(i, 1);
    if (banner) { banner.life -= dt; if (banner.life <= 0) banner = null; }
  }
  function land(o) {
    o.landedAt = time;
    const b = o.body;
    // owls grab on when they land: most of the sideways speed and bounce goes
    b.vx *= 0.25; b.vy *= 0.4; b.av *= 0.3;
    const under = world.touching(b).filter(x => x.y < b.y).sort((p, q) => q.y - p.y)[0];
    sfx.land(o.impact);
    if (!under) return;
    const dx = b.x - under.x;
    if (Math.abs(dx) < PERFECT_DX && Math.abs(b.rot) < 0.12) {
      run.streak++;
      const bonus = Math.min(5, 1 + run.streak);
      run.score += bonus;
      // a perfect landing settles the whole pile
      for (const q of owls) if (q.state !== 'sleep') { q.body.vx = q.body.vy = q.body.av = 0; }
      texts.push({ x: b.x, y: b.y + b.h / 2 + 0.4, text: run.streak > 1 ? `Perfect perch! ×${run.streak}  +${bonus}` : `Perfect perch!  +${bonus}`, color: '#fde047', life: 1.4, max: 1.4, size: 20 });
      rings.push({ x: b.x, y: b.y - b.h / 2, r0: 0.3, r1: 2.2, life: 0.6, max: 0.6, color: '#fde047' });
      burst(b.x, b.y - b.h / 2, 18, SPARKS, 3);
      sfx.perfect(run.streak);
      hud();
    } else run.streak = 0;
  }
  function owlFell(o) {
    world.remove(o.body);
    owls.splice(owls.indexOf(o), 1);
    fleeing.push({ x: o.body.x, y: Math.max(o.body.y, GROUND + 0.6), vx: o.body.x < 0 ? -2.2 : 2.2, vy: 1.2, color: o.color, k: o.k, t: 0 });
    if (time - run.lostAt > TUMBLE_SECS) texts.push({ x: Math.max(-viewW() / 2 + 1.2, Math.min(viewW() / 2 - 1.2, o.body.x)), y: Math.max(o.body.y, camY + 1.5), text: 'Oops!', color: '#fb7185', life: 1.2, max: 1.2, size: 20 });
    if (o === cur) { cur = null; run.nextOwl = 0.9; }
    run.streak = 0;
    // one tumble costs one life, however many owls go with it
    if (time - run.lostAt > TUMBLE_SECS) { run.lives--; sfx.fall(); }
    run.lostAt = time;
    hud();
  }
  function checkMilestones() {
    let m = MILESTONES[run.milestone];
    if (!m && run.maxTop >= 60 + 15 * (run.milestone - MILESTONES.length)) m = [60 + 15 * (run.milestone - MILESTONES.length), null];
    if (!m || run.maxTop < m[0]) return;
    run.milestone++;
    banner = { text: m[1] || `${m[0]} m up!`, life: 2.2, max: 2.2 };
    sfx.milestone();
  }
  function burst(x, y, n, colors, speed) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), v = rand(0.3, 1) * speed;
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.4, 0.8), max: 0.8, color: pick(colors), kind: 'spark' });
    }
  }

  // ---- drawing --------------------------------------------------------------------
  const STARS = Array.from({ length: 140 }, () => ({ x: Math.random(), y: Math.random(), r: rand(0.5, 1.6), tw: rand(0, 6) }));
  const CLOUDS = Array.from({ length: 22 }, (_, i) => ({ x: rand(-12, 12), y: 24 + i * 3 + rand(0, 3), w: rand(2.5, 5), a: rand(0.08, 0.18) }));
  function draw() {
    const d = DPR();
    ctx.setTransform(d, 0, 0, d, 0, 0);
    drawSky();
    drawFarm();
    drawPerch();
    drawBestLine();
    for (const f of fireflies) drawFirefly(f);
    if (feather) drawFeather();
    for (const o of owls) if (o !== cur) drawOwl(o);
    if (cur) drawOwl(cur);
    for (const f of fleeing) drawFleeing(f);
    drawEffects();
    drawWind();
    if (banner) {
      const k = banner.life / banner.max, a = Math.min(1, k * 3, (1 - k) * 6);
      ctx.save();
      ctx.globalAlpha = a; ctx.textAlign = 'center';
      ctx.font = `600 ${Math.round(Math.min(30, W / 14))}px "IBM Plex Sans", sans-serif`;
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(10,8,20,0.8)'; ctx.fillStyle = '#fde68a';
      const y = H * 0.16 + (1 - k) * -14;
      ctx.strokeText(banner.text, W / 2, y); ctx.fillText(banner.text, W / 2, y);
      ctx.restore();
    }
  }
  function drawSky() {
    const h = Math.max(0, camY + viewH() / 2), k = Math.min(1, h / 50);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, mix('#101a3a', '#05040c', k));
    g.addColorStop(1, mix('#243a63', '#120d24', k));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // stars drift a little as the camera climbs
    const shift = camY * ppm * 0.12;
    for (const s of STARS) {
      const y = ((s.y * H + shift) % H + H) % H;
      ctx.globalAlpha = (0.35 + 0.65 * k) * (0.6 + 0.4 * Math.sin(time * 1.5 + s.tw));
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(s.x * W, y, s.r, s.r);
    }
    ctx.globalAlpha = 1;
    // clouds high up
    for (const c of CLOUDS) {
      const x = sx(c.x + Math.sin(time * 0.05 + c.y) * 1.5), y = sy(c.y);
      if (y < -60 || y > H + 60) continue;
      ctx.fillStyle = `rgba(203,213,225,${c.a})`;
      for (const [ox, oy, r] of [[-0.35, 0, 0.32], [0, -0.12, 0.42], [0.35, 0, 0.3]]) {
        ctx.beginPath(); ctx.ellipse(x + ox * c.w * ppm, y + oy * c.w * ppm, r * c.w * ppm, r * c.w * ppm * 0.55, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  function drawMoon() {
    // the moon grows as the pile gets taller
    const mr = Math.min(W, H) * 0.06 * (1 + Math.min(2.2, Math.max(0, camY) / 25)), mx = W * 0.8, my = H * 0.17 + mr * 0.3;
    const glow = ctx.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 3);
    glow.addColorStop(0, 'rgba(254,249,195,0.25)'); glow.addColorStop(1, 'rgba(254,249,195,0)');
    ctx.fillStyle = glow; ctx.fillRect(mx - mr * 3, my - mr * 3, mr * 6, mr * 6);
    circle(ctx, mx, my, mr); ctx.fillStyle = '#fef9c3'; ctx.fill();
    ctx.fillStyle = 'rgba(180,170,120,0.25)';
    for (const [cx, cy, cr] of [[-0.3, -0.2, 0.22], [0.25, 0.1, 0.16], [-0.05, 0.4, 0.12], [0.35, -0.35, 0.09]]) { circle(ctx, mx + cx * mr, my + cy * mr, cr * mr); ctx.fill(); }
  }
  function mix(a, b, k) {
    const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), A = p(a), B = p(b);
    return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',')})`;
  }
  // Farm things from Owl Defense, drawn in metres and dimmed so the owls stand out.
  function obstacle(kind, cw, ch, x, y, w, h) { // x, y: bottom left in metres
    const top = sy(y + h);
    if (top > H + 10 || sy(y) < -10) return;
    ctx.save();
    ctx.translate(sx(x), top);
    ctx.scale(w * ppm / (cw * CELL), h * ppm / (ch * CELL));
    drawObstacle(ctx, { kind, x: 0, y: 0, w: cw, h: ch });
    ctx.restore();
  }
  function drawFarm() {
    // far hills
    const hy = sy(GROUND + 1.2 - Math.max(0, camY) * 0.3);
    if (hy < H + 40) {
      ctx.fillStyle = '#16233d';
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 20) ctx.lineTo(x, hy - 26 * Math.sin(x / W * 5 + 1) - 14 * Math.sin(x / W * 13));
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    }
    // the tree (left), silo and barn (right)
    const trunkTop = sy(9.5), tx = sx(-5.1);
    if (trunkTop < H) {
      ctx.fillStyle = '#3b2a1c';
      ctx.fillRect(tx - 0.35 * ppm, trunkTop, 0.7 * ppm, sy(GROUND) - trunkTop);
      ctx.strokeStyle = '#3b2a1c'; ctx.lineWidth = 0.22 * ppm; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(tx, sy(5)); ctx.lineTo(sx(-3.6), sy(7.5)); ctx.moveTo(tx, sy(7)); ctx.lineTo(sx(-6.8), sy(9.2)); ctx.stroke();
    }
    obstacle('tree', 2, 2, -9.3, 6.5, 8.4, 6.2);
    obstacle('silo', 2, 3, 2.6, GROUND, 2.3, 9.2);
    obstacle('barn', 4, 3, 5.4, GROUND, 6.8, 6.7);
    ctx.fillStyle = 'rgba(8, 10, 28, 0.38)'; // night over the background
    ctx.fillRect(0, 0, W, H);
    drawMoon();
    // the field and a fence
    const gy = sy(GROUND);
    if (gy < H) {
      ctx.fillStyle = '#1d3b24'; ctx.fillRect(0, gy, W, H - gy);
      ctx.fillStyle = '#25502f'; ctx.fillRect(0, gy, W, 4);
      ctx.strokeStyle = '#6b4f2e'; ctx.lineWidth = Math.max(2, 0.08 * ppm);
      const step = 1.6 * ppm, off = ((W / 2) % step);
      ctx.beginPath();
      for (let x = off - step; x < W + step; x += step) { ctx.moveTo(x, gy); ctx.lineTo(x, gy - 0.9 * ppm); }
      ctx.moveTo(0, gy - 0.75 * ppm); ctx.lineTo(W, gy - 0.75 * ppm);
      ctx.moveTo(0, gy - 0.4 * ppm); ctx.lineTo(W, gy - 0.4 * ppm);
      ctx.stroke();
      obstacle('scarecrow', 2, 2, -3.4, GROUND, 1.5, 1.9);
    }
  }
  function drawPerch() {
    const pw = 0.38 * ppm, top = sy(-PERCH_H), bottom = sy(GROUND);
    ctx.fillStyle = '#6b4a2b';
    ctx.fillRect(sx(0) - pw / 2, top, pw, bottom - top);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(sx(0) + pw * 0.15, top, pw * 0.35, bottom - top);
    roundRectPath(ctx, sx(-PERCH_W / 2), sy(0), PERCH_W * ppm, PERCH_H * ppm, 4);
    ctx.fillStyle = '#8a6239'; ctx.fill();
    ctx.strokeStyle = '#4a321c'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,230,190,0.18)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(sx(-PERCH_W / 2) + 6, sy(-0.1)); ctx.lineTo(sx(PERCH_W / 2) - 10, sy(-0.12)); ctx.stroke();
  }
  function drawBestLine() {
    if (bestHeight < 2) return;
    const y = sy(bestHeight);
    if (y < 0 || y > H) return;
    ctx.save();
    ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(182,156,242,0.55)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '600 11px "IBM Plex Mono", monospace'; ctx.fillStyle = 'rgba(182,156,242,0.9)'; ctx.textAlign = 'right';
    ctx.fillText(`best ${bestHeight.toFixed(1)} m`, W - 8, y - 5);
    ctx.restore();
  }
  // An owl: flying (wings out, as Owl Defense's night owl), falling or sitting.
  function drawOwl(o) {
    const k = o.k, flying = o.state === 'fly';
    const x = o.body ? o.body.x : o.x, y = o.body ? o.body.y : o.y, rot = o.body ? o.body.rot : 0;
    ctx.save();
    ctx.translate(sx(x), sy(y));
    if (flying) {
      const s = k.h * ppm / (1.9 * R);
      ctx.scale(s, s);
      const dir = o.state === 'fly' ? o.dir : (o.body.vx >= 0 ? 1 : -1);
      drawEnemyShape(ctx, { r: R, shape: 'nightowl' }, 0, 0, o.state === 'fly' ? (dir > 0 ? 0.6 : Math.PI - 0.6) : Math.PI / 2, time, 0, o.color);
    } else {
      ctx.rotate(-rot);
      const ext = EXTENT[k.shape], s = k.h * ppm / (ext.h * R);
      ctx.scale(s * (k.w / k.h) * (ext.h / ext.w), s);
      // sitting owls watch the one coming in
      let look = Math.PI / 2;
      if (o.state !== 'fall' && cur && cur !== o) {
        const cx = cur.body ? cur.body.x : cur.x, cy = cur.body ? cur.body.y : cur.y;
        look = Math.atan2(-(cy - y), cx - x) + rot;
      }
      drawEnemyShape(ctx, { r: R, shape: k.shape }, 0, -0.1 * R, look, 0, 0, o.color);
      if (o.state === 'sleep') sleepyEyes(ext.eye, o.color);
    }
    ctx.restore();
    if (o.state === 'sleep' && ((time * 0.45 + o.body.id * 0.37) % 3) < 1.3) {
      const t = ((time * 0.45 + o.body.id * 0.37) % 3) / 1.3;
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = '#cbd5e1'; ctx.font = `600 ${Math.round(0.3 * ppm)}px "IBM Plex Sans", sans-serif`;
      ctx.fillText('z', sx(x + k.w * 0.35 + t * 0.2), sy(y + k.h * 0.45 + t * 0.5));
      ctx.globalAlpha = 1;
    }
  }
  function sleepyEyes(eye, color) {
    const er = R * eye, ex = R * 0.4, ey = -0.1 * R - R * 0.2;
    for (const sgn of [-1, 1]) {
      circle(ctx, sgn * ex, ey, er * 1.08); ctx.fillStyle = color; ctx.fill();
      ctx.strokeStyle = 'rgba(30,20,10,0.8)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(sgn * ex, ey - er * 0.2, er * 0.7, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
    }
  }
  function drawFleeing(f) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - f.t / 3);
    ctx.translate(sx(f.x), sy(f.y));
    const s = f.k.h * ppm / (1.9 * R);
    ctx.scale(s, s);
    drawEnemyShape(ctx, { r: R, shape: 'nightowl' }, 0, 0, f.vx > 0 ? 0 : Math.PI, time * 1.6, 0, f.color);
    ctx.restore();
  }
  // A golden quill that bobs and glows; it fades when it blows away.
  function drawFeather() {
    const x = sx(feather.x), y = sy(feather.y + featherBob()), L = 0.82 * ppm;
    const a = feather.gone ? Math.max(0, 1 - (time - feather.gone) / 0.8) : 1;
    ctx.save();
    ctx.globalAlpha = a;
    const g = ctx.createRadialGradient(x, y, 0, x, y, L * 1.1);
    g.addColorStop(0, `rgba(253,224,71,${0.35 + 0.15 * Math.sin(time * 4)})`); g.addColorStop(1, 'rgba(253,224,71,0)');
    ctx.fillStyle = g; ctx.fillRect(x - L * 1.1, y - L * 1.1, L * 2.2, L * 2.2);
    ctx.translate(x, y + (feather.gone ? (time - feather.gone) * -40 : 0));
    ctx.rotate(-0.7 + 0.12 * Math.sin(feather.t * 1.7));
    ctx.beginPath();
    ctx.moveTo(0, -L / 2);
    ctx.quadraticCurveTo(L * 0.22, -L * 0.1, L * 0.05, L * 0.32);
    ctx.lineTo(-L * 0.05, L * 0.32);
    ctx.quadraticCurveTo(-L * 0.22, -L * 0.1, 0, -L / 2);
    ctx.fillStyle = '#facc15'; ctx.fill();
    ctx.strokeStyle = '#a16207'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -L / 2 + 2); ctx.lineTo(0, L / 2); ctx.strokeStyle = '#fef9c3'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.restore();
  }
  function drawFirefly(f) {
    const x = sx(f.x), y = sy(f.y), pulse = 0.7 + 0.3 * Math.sin(time * 5 + f.ph);
    const g = ctx.createRadialGradient(x, y, 0, x, y, 0.45 * ppm);
    g.addColorStop(0, `rgba(254,240,138,${0.55 * pulse})`); g.addColorStop(1, 'rgba(190,242,100,0)');
    ctx.fillStyle = g; ctx.fillRect(x - 0.45 * ppm, y - 0.45 * ppm, 0.9 * ppm, 0.9 * ppm);
    circle(ctx, x, y, Math.max(2, 0.06 * ppm)); ctx.fillStyle = '#fefce8'; ctx.fill();
  }
  function drawEffects() {
    for (const r of rings) {
      const k = 1 - r.life / r.max;
      ctx.globalAlpha = 1 - k; ctx.strokeStyle = r.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(sx(r.x), sy(r.y), (r.r0 + (r.r1 - r.r0) * k) * ppm, (r.r0 + (r.r1 - r.r0) * k) * ppm * 0.3, 0, 0, Math.PI * 2); ctx.stroke();
    }
    for (const p of parts) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      if (p.kind === 'feather') {
        ctx.save(); ctx.translate(sx(p.x), sy(p.y)); ctx.rotate(p.rot + p.life * 4);
        ctx.beginPath(); ctx.ellipse(0, 0, 0.09 * ppm, 0.03 * ppm, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else { circle(ctx, sx(p.x), sy(p.y), 2.2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    for (const t of texts) {
      ctx.globalAlpha = Math.min(1, t.life / t.max * 2);
      ctx.font = `600 ${t.size}px "IBM Plex Sans", sans-serif`;
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,8,20,0.75)'; ctx.fillStyle = t.color;
      const x = Math.max(80, Math.min(W - 80, sx(t.x)));
      ctx.strokeText(t.text, x, sy(t.y)); ctx.fillText(t.text, x, sy(t.y));
    }
    ctx.globalAlpha = 1; ctx.textAlign = 'left';
  }
  // Wind: a label and streaks blowing across.
  function drawWind() {
    if (Math.abs(windArrow) < 0.05) return;
    const a = Math.min(1, Math.abs(windArrow) / 0.8), dir = Math.sign(windArrow);
    ctx.save();
    ctx.globalAlpha = 0.35 * a; ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.5;
    for (let i = 0; i < 9; i++) {
      const y = (i * 97.3) % H, len = 40 + (i * 37) % 50;
      const x = ((time * 260 * dir + i * 211) % (W + 200) + W + 200) % (W + 200) - 100;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dir * len, y); ctx.stroke();
    }
    ctx.globalAlpha = a;
    ctx.font = '600 13px "IBM Plex Mono", monospace'; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'left';
    ctx.fillText(dir > 0 ? 'wind →' : '← wind', 10, 22);
    ctx.restore();
  }

  // ---- header and cards ------------------------------------------------------------
  function hud() {
    $('#score').textContent = run.score;
    $('#height').textContent = run.maxTop.toFixed(1);
    $('#best').textContent = Math.max(best, run.score);
    const imgs = $('#lives').querySelectorAll('img');
    imgs.forEach((im, i) => im.classList.toggle('lost', i >= run.lives));
    $('#lives').setAttribute('aria-label', `${run.lives} ${run.lives === 1 ? 'life' : 'lives'} left`);
  }
  function showCard(text, scoreHtml, button) {
    $('#ovText').textContent = text;
    $('#ovScore').classList.toggle('hidden', !scoreHtml);
    if (scoreHtml) $('#ovScore').innerHTML = scoreHtml;
    $('#btnPlay').textContent = button;
    $('#overlay').classList.remove('hidden');
  }
  function start() {
    newRun();
    mode = 'play';
    $('#overlay').classList.add('hidden');
  }
  function gameOver() {
    mode = 'over';
    const newBest = run.score > best, newHigh = run.maxTop > bestHeight;
    if (newBest) best = run.score;
    if (newHigh) bestHeight = run.maxTop;
    try { localStorage.setItem(BEST_KEY, String(best)); localStorage.setItem(HIGH_KEY, String(bestHeight)); } catch (e) { /* blocked */ }
    sfx.over();
    hud();
    showCard(newBest ? 'A new best!' : 'The pile is done for now.',
      `<b>${run.score}</b> score · <b>${run.perched}</b> owls · <b>${run.maxTop.toFixed(1)} m</b> high<br>best <b>${best}</b> · highest <b>${bestHeight.toFixed(1)} m</b>`,
      'Play again');
  }
  function pause(on) {
    if (on && mode === 'play') { mode = 'pause'; showCard(RULES, `Paused · <b>${run.score}</b> score · <b>${run.maxTop.toFixed(1)} m</b>`, 'Resume'); }
    else if (!on && mode === 'pause') { mode = 'play'; $('#overlay').classList.add('hidden'); }
  }

  // ---- input ---------------------------------------------------------------------------
  stage.addEventListener('pointerdown', ev => {
    if (ev.pointerType !== 'mouse') document.body.classList.add('touch');
    if (ev.target.closest('.card')) return;
    sfx.unlock();
    act();
  });
  document.addEventListener('keydown', ev => {
    if (ev.target.closest && ev.target.closest('button') && (ev.key === ' ' || ev.key === 'Enter')) return;
    if (ev.key === ' ' || ev.key === 'ArrowDown' || ev.key === 'Enter') {
      ev.preventDefault(); sfx.unlock();
      if (mode === 'play') act();
      else if (mode !== 'pause') start();
    } else if (ev.key === 'p' || ev.key === 'P' || ev.key === 'Escape') pause(mode === 'play');
    else if (ev.key === 'm' || ev.key === 'M') { sfx.setMuted(!sfx.muted); updateMuteBtn(); }
  });
  $('#btnPlay').addEventListener('click', () => { sfx.unlock(); if (mode === 'pause') pause(false); else start(); });
  $('#btnPause').addEventListener('click', () => pause(mode === 'play'));
  $('#btnMute').addEventListener('click', () => { sfx.setMuted(!sfx.muted); updateMuteBtn(); if (!sfx.muted) sfx.unlock(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
  window.ogPause = () => pause(true); // the ? help in the header (../defense/js/og.js)
  if (window.matchMedia && matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  window.addEventListener('resize', fit);

  // ---- loop ------------------------------------------------------------------------------
  let last = performance.now();
  function tick(now = last + 16.7) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    update(dt);
    draw();
  }
  function frame(now) { tick(now); requestAnimationFrame(frame); }
  fit();
  newRun();
  $('#best').textContent = best;
  updateMuteBtn();
  requestAnimationFrame(frame);
  window.owlperch = { get run() { return run; }, get feather() { return feather; }, get owls() { return owls; }, get cur() { return cur; }, get world() { return world; }, act, tick, start, get mode() { return mode; } };
})();
