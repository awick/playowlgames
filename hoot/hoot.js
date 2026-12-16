'use strict';
// Hootenanny: an owl hops across the farm at night in time with a hoedown.
// The rules and levels are in sim.js and levels.js; this draws them, plays
// the band, and turns taps into hops. The physics runs on a fixed step against
// the page clock, and the music is scheduled on the same clock, so a hop on
// the beat sounds on the beat. Drawn with Owl Defense's art (../defense/js/render.js).
(() => {
  const $ = s => document.querySelector(s);
  const S = HootSim, LEVELS = HOOT_LEVELS;
  const DPR = () => Math.min(window.devicePixelRatio || 1, 2.5);
  const SAVE_KEY = 'owlhoot.progress', MUTE_KEY = 'owlhoot.muted';
  const R = 12;                      // Owl Defense draws owls at this size; scaled from it
  const LEAD = 0.15;                 // a moment before the count-in starts, so its first hoot isn't late
  const canvas = $('#sky'), ctx = canvas.getContext('2d'), stage = $('#stage');
  let W = 300, H = 300, ppu = 30, groundY = 200, camY = 0;
  let mode = 'menu';                 // menu | play | pause | dead | clear
  let lvIndex = 0, lv = null, owl = null, tries = 1, deadAt = 0, clearAt = 0;
  let clockStart = 0;                // page time (ms) when the owl's clock reads 0
  let held = false;
  const pressQ = [];
  let time = 0, last = performance.now();
  const parts = [], texts = [];
  let squash = 0, landT = -9;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[Math.floor(Math.random() * a.length)];

  // ---- saved progress -------------------------------------------------------------------------
  let prog = { best: [], cleared: [], tries: [] };
  try { prog = Object.assign(prog, JSON.parse(localStorage.getItem(SAVE_KEY)) || {}); } catch (e) { /* storage blocked */ }
  function saveProg() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(prog)); } catch (e) { /* blocked */ } }

  // ---- sound and the band ---------------------------------------------------------------------
  const audio = (() => {
    const VOLUME = 1.2; // the band plays under everything, so less of a boost than the other games
    let ac = null, master = null, muted = false;
    try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* blocked */ }
    const last = {};
    function get() {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ac = new AC(); master = ac.createGain(); master.gain.value = muted ? 0 : VOLUME;
        const lim = ac.createDynamicsCompressor();
        lim.threshold.value = -12; lim.knee.value = 8; lim.ratio.value = 8; lim.attack.value = 0.003; lim.release.value = 0.2;
        master.connect(lim); lim.connect(ac.destination);
      }
      if (ac.state === 'suspended') ac.resume();
      return ac;
    }
    const ok = (name, gap) => { const t = performance.now(); if (muted || t - (last[name] || 0) < gap * 1000 || !get()) return false; last[name] = t; return true; };
    function tone(f, { f2 = f, type = 'sine', at = 0, dur = 0.15, vol = 0.2, attack = 0.005, dest = master, vib = 0 } = {}) {
      const t = at || ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t);
      if (f2 !== f) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
      if (vib) { const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 5.5; lg.gain.value = f * vib; l.connect(lg); lg.connect(o.frequency); l.start(t + 0.08); l.stop(t + dur + 0.05); }
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let out = g;
      if (type === 'sawtooth') { const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; g.connect(lp); out = lp; }
      o.connect(g); out.connect(dest); o.start(t); o.stop(t + dur + 0.05);
    }
    let noiseBuf = null;
    function noise({ at = 0, dur = 0.2, vol = 0.2, f = 1200, f2 = f, q = 1, dest = master } = {}) {
      const t = at || ac.currentTime;
      if (!noiseBuf) { const n = ac.sampleRate; noiseBuf = ac.createBuffer(1, n, n); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
      const src = ac.createBufferSource(), bp = ac.createBiquadFilter(), g = ac.createGain();
      src.buffer = noiseBuf; bp.type = 'bandpass'; bp.Q.value = q;
      bp.frequency.setValueAtTime(f, t); if (f2 !== f) bp.frequency.exponentialRampToValueAtTime(Math.max(40, f2), t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp); bp.connect(g); g.connect(dest); src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
    }
    const midi = m => 440 * Math.pow(2, (m - 69) / 12);

    // The band: a hoedown made up from each level's key and seed.
    const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    const PROGS = {
      G: ['G', 'C', 'G', 'D', 'G', 'C', 'D', 'G'],
      D: ['D', 'G', 'D', 'A', 'Bm', 'G', 'A', 'D'],
      A: ['Am', 'Am', 'G', 'G', 'Am', 'F', 'E', 'Am'],
    };
    function chord(name) { const minor = name.endsWith('m'); const root = NOTE[name[0]]; return { root, tones: [0, minor ? 3 : 4, 7].map(i => (root + i) % 12), minor }; }
    function compose(def) {
      let seed = def.seed * 9301 + 49297;
      const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
      const prog = PROGS[def.key].map(chord);
      const minorKey = prog[0].minor, key = NOTE[def.key];
      const scale = (minorKey ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9]).map(i => (key + i) % 12);
      const inScale = m => scale.includes(((m % 12) + 12) % 12);
      const RHYTHMS = [[1, 1, 1, 1, 1, 1, 1, 1], [2, 1, 1, 2, 1, 1], [1, 1, 2, 1, 1, 2], [3, 1, 2, 2], [1, 1, 1, 1, 2, 2], [2, 2, 1, 1, 1, 1]];
      // a 4-bar phrase: notes as [eighth, length in eighths, midi]
      function phrase(bars, startNote) {
        let m = startNote; const out = [];
        for (let b = 0; b < 4; b++) {
          const ch = prog[bars[b] % prog.length], rhythm = RHYTHMS[Math.floor(rnd() * RHYTHMS.length)];
          let e = 0;
          for (const len of rhythm) {
            let step = Math.round((rnd() - 0.5) * 4.2); m += step;
            while (!inScale(m)) m += step >= 0 ? 1 : -1;
            m = Math.max(67, Math.min(86, m));
            if (e % 2 === 0) { // on the beat: the nearest chord tone
              let best = m, bd = 99;
              for (let d = -3; d <= 3; d++) if (ch.tones.includes((((m + d) % 12) + 12) % 12) && Math.abs(d) < bd) { bd = Math.abs(d); best = m + d; }
              m = best;
            }
            out.push([b * 8 + e, len, m]); e += len;
          }
        }
        return out;
      }
      const A = phrase([0, 1, 2, 3], 74 + (key % 5)), B = phrase([4, 5, 6, 7], 79);
      return { prog, A, B, key };
    }
    // music state
    let bus = null, timer = null, song = null, nextStep = 0, simToAc = 0, endStep = 0;
    const STEP = S.BEAT / 4;          // a sixteenth
    const simOf = k => (k + 16) * STEP; // step 0 is beat 0, four beats after the owl's clock starts
    function playStep(k, t) {
      const beat = Math.floor(k / 4), sub = ((k % 4) + 4) % 4, bar = Math.floor(beat / 4), bb = ((beat % 4) + 4) % 4;
      if (k < 0) { // the count-in: four hoots and a tick of the hat
        if (sub === 0) { const last = beat === -1; tone(last ? 523 : 440, { f2: last ? 494 : 392, at: t, dur: 0.22, vol: 0.12, attack: 0.03, dest: bus }); }
        if (sub === 2) noise({ at: t, dur: 0.03, vol: 0.05, f: 8000, q: 0.8, dest: bus });
        return;
      }
      const ch = song.prog[bar % song.prog.length], root = ch.root;
      // drums
      if (sub === 0 && (bb === 0 || bb === 2)) tone(130, { f2: 45, at: t, dur: 0.18, vol: 0.55, dest: bus });
      if (sub === 0 && (bb === 1 || bb === 3)) { noise({ at: t, dur: 0.12, vol: 0.22, f: 1800, q: 0.9, dest: bus }); tone(210, { f2: 160, at: t, dur: 0.06, vol: 0.08, type: 'triangle', dest: bus }); }
      if (sub === 2) noise({ at: t, dur: 0.035, vol: 0.06, f: 8500, q: 0.8, dest: bus });
      // boom-chick: bass on 1 and 3 (root, then fifth), a strum on the off-beats
      if (sub === 0 && (bb === 0 || bb === 2)) { const n = 36 + 12 + ((root + (bb === 2 ? 7 : 0)) % 12); tone(midi(n), { at: t, dur: 0.28, vol: 0.32, type: 'triangle', dest: bus }); }
      if (sub === 2) ch.tones.forEach((p, i) => tone(midi(60 + ((p - 60) % 12 + 12) % 12 + (p < 5 ? 12 : 0)), { at: t + i * 0.008, dur: 0.11, vol: 0.035, type: 'sawtooth', dest: bus }));
      // the fiddle, after two bars of the band
      if (bar >= 2 && sub % 2 === 0) {
        const phraseBar = bar - 2, which = Math.floor(phraseBar / 4) % 4 === 2 ? song.B : song.A;
        const e8 = (phraseBar % 4) * 8 + bb * 2 + sub / 2;
        for (const [e, len, m] of which) if (e === e8) {
          tone(midi(m), { at: t, dur: len * STEP * 2 * 0.92, vol: 0.06, type: 'sawtooth', attack: 0.02, vib: 0.006, dest: bus });
          if (bar >= 10) tone(midi(m - 12), { at: t, dur: len * STEP * 2 * 0.9, vol: 0.03, type: 'square', attack: 0.01, dest: bus }); // a second voice joins later
        }
      }
    }
    function schedule() {
      if (!ac || !song) return;
      while (nextStep <= endStep && simOf(nextStep) + simToAc < ac.currentTime + 0.2) {
        const t = simOf(nextStep) + simToAc;
        if (t >= ac.currentTime) playStep(nextStep, t);
        nextStep++;
      }
    }
    return {
      get muted() { return muted; },
      setMuted(m) { muted = m; try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) { /* blocked */ } if (master) master.gain.value = m ? 0 : VOLUME; },
      unlock() { get(); },
      // Play the level's tune from the owl's clock time simNow, with the page clock at simNow.
      start(def, simNow, beats) {
        this.stop();
        if (!get()) return;
        song = compose(def);
        bus = ac.createGain(); bus.gain.value = 0.9; bus.connect(master);
        const lat = ac.outputLatency || ac.baseLatency || 0;
        simToAc = ac.currentTime - simNow - lat;
        nextStep = Math.max(-16, Math.ceil(simNow / STEP) - 16);
        endStep = beats * 4;
        schedule();
        timer = setInterval(schedule, 25);
      },
      stop(fade = 0.06) {
        if (timer) { clearInterval(timer); timer = null; }
        if (bus && ac) { const b = bus; b.gain.setTargetAtTime(0, ac.currentTime, fade / 3); setTimeout(() => b.disconnect(), 400); }
        bus = null; song = null;
      },
      hop() { if (ok('hop', 0.05)) noise({ dur: 0.08, vol: 0.05, f: 900, f2: 1600, q: 1.2 }); },
      land() { if (ok('land', 0.08)) noise({ dur: 0.06, vol: 0.06, f: 300, f2: 150, q: 1 }); },
      spring() { if (ok('spring', 0.1)) { tone(180, { f2: 720, dur: 0.28, vol: 0.12, type: 'triangle' }); } },
      lantern() { if (ok('lantern', 0.05)) { tone(1320, { dur: 0.4, vol: 0.07 }); tone(1980, { at: ac.currentTime + 0.04, dur: 0.45, vol: 0.05 }); } },
      crash() { if (ok('crash', 0.3)) { tone(220, { f2: 70, dur: 0.4, vol: 0.25, type: 'triangle' }); noise({ dur: 0.25, vol: 0.18, f: 700, f2: 150 }); } },
      clear() { if (ok('clear', 1)) [67, 71, 74, 79, 83, 86].forEach((m, i) => tone(midi(m), { at: ac.currentTime + i * 0.09, dur: 0.4, vol: 0.08, type: 'triangle' })); },
    };
  })();
  function updateMuteBtn() {
    const b = $('#btnMute');
    b.classList.toggle('muted', audio.muted);
    b.setAttribute('aria-label', audio.muted ? 'Unmute sound' : 'Mute sound');
  }

  // ---- screen -------------------------------------------------------------------------------------
  function fit() {
    const r = stage.getBoundingClientRect(), d = DPR();
    W = Math.max(200, r.width); H = Math.max(200, r.height);
    canvas.width = Math.round(W * d); canvas.height = Math.round(H * d);
    ppu = Math.min(H / 9.5, W / 12);
    // the ground near the bottom of a wide screen; about two thirds down a tall one
    groundY = Math.min(H - 1.6 * ppu, Math.max(H * 0.62, 9 * ppu));
  }
  const owlCol = () => Math.min(W / ppu * 0.28, 6);         // where she is on screen, in cells from the left
  const camX = () => (owl ? owl.x : S.START_X) - owlCol();
  const sx = x => (x - camX()) * ppu;
  const sy = y => groundY - (y - camY) * ppu;

  // ---- a level ------------------------------------------------------------------------------------
  function beatsOf(l) { return Math.ceil((l.end - 0.5) / S.UPB) + 2; }
  function begin(i) {
    lvIndex = i; lv = S.build(LEVELS[i]);
    lv.cells.sort((a, b) => a.x - b.x);
    tries = 1;
    $('#lvName').textContent = LEVELS[i].name;
    restart();
  }
  function restart() {
    owl = S.newOwl();
    parts.length = 0; texts.length = 0; pressQ.length = 0; camY = 0;
    clockStart = performance.now() + LEAD * 1000;
    mode = 'play';
    $('#overlay').classList.add('hidden');
    audio.start(LEVELS[lvIndex], -LEAD, beatsOf(lv));
    hud();
  }
  const clockNow = now => (now - clockStart) / 1000;
  function advance(now) {
    const target = clockNow(now);
    let n = 0;
    while (owl.t + S.DT <= target && n < 240) {
      const stepT = owl.t + S.DT;
      let press = false;
      while (pressQ.length && pressQ[0] <= stepT) { pressQ.shift(); press = true; }
      const ev = S.step(owl, lv, press, held);
      n++;
      if (ev) onEvent(ev);
      if (mode !== 'play') break;
    }
    if (target - owl.t > 0.5) clockStart = now - owl.t * 1000; // fell far behind (a stall): don't race to catch up
  }
  function onEvent(ev) {
    if (ev === 'hop') { audio.hop(); squash = -0.18; }
    else if (ev === 'land') { audio.land(); squash = 0.22; landT = time; dust(owl.x, owl.y - S.HALF, 5); }
    else if (ev === 'spring') { audio.spring(); squash = -0.3; burst(owl.x, owl.y - S.HALF, 10, ['#fde68a', '#facc15', '#ffffff'], 4); }
    else if (ev === 'lantern') { audio.lantern(); burst(owl.x + 0.3, owl.y, 16, ['#fef08a', '#bef264', '#ffffff'], 4); }
    else if (ev === 'crash') die();
    else if (ev === 'done') cleared();
  }
  function die() {
    mode = 'dead'; deadAt = time;
    audio.stop(0.03); audio.crash();
    for (let i = 0; i < 16; i++) parts.push({ x: owl.x, y: Math.max(owl.y, 0.3), vx: rand(-4, 4), vy: rand(-1, 6), g: 3, life: rand(0.7, 1.2), max: 1.2, color: Math.random() < 0.5 ? '#a87b52' : '#f5e6d3', kind: 'feather', rot: rand(0, 6) });
    const pct = Math.floor(S.progress(owl, lv) * 100);
    if (pct > (prog.best[lvIndex] || 0)) { prog.best[lvIndex] = pct; saveProg(); texts.push({ x: owl.x, y: owl.y + 1.2, text: `new best ${pct}%`, color: '#fde68a', life: 1.2, max: 1.2, size: 16 }); }
  }
  function cleared() {
    mode = 'clear'; clearAt = time;
    audio.stop(0.4); audio.clear();
    prog.best[lvIndex] = 100;
    const first = !prog.cleared[lvIndex];
    prog.cleared[lvIndex] = true;
    if (!prog.tries[lvIndex] || tries < prog.tries[lvIndex]) prog.tries[lvIndex] = tries;
    saveProg();
    burst(owl.x, owl.y, 30, ['#facc15', '#fde68a', '#ffffff', '#f472b6'], 6);
    hud();
    setTimeout(() => {
      if (mode !== 'clear') return;
      const next = lvIndex + 1 < LEVELS.length;
      showCard('Cleared!', `${LEVELS[lvIndex].name} in ${tries} ${tries === 1 ? 'try' : 'tries'}.${first ? '' : ` Fewest: ${prog.tries[lvIndex]}.`}`, null, next ? 'Next level' : 'Play again', () => begin(next ? lvIndex + 1 : lvIndex));
    }, 1400);
  }

  // ---- particles ----------------------------------------------------------------------------------
  function burst(x, y, n, colors, speed) {
    for (let i = 0; i < n; i++) { const a = rand(0, Math.PI * 2), v = rand(0.3, 1) * speed; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 4, life: rand(0.4, 0.8), max: 0.8, color: pick(colors), kind: 'spark' }); }
  }
  function dust(x, y, n) {
    for (let i = 0; i < n; i++) parts.push({ x: x + rand(-0.2, 0.2), y: y + 0.05, vx: rand(-2.5, -0.5), vy: rand(0.3, 1.4), g: 3, life: 0.4, max: 0.4, color: 'rgba(214,190,140,0.8)', kind: 'spark' });
  }
  function updateFx(dt) {
    for (const p of parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= p.g * dt; if (p.kind === 'feather') p.vx *= 0.97; }
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life <= 0) parts.splice(i, 1);
    for (const t of texts) { t.life -= dt; t.y += 0.6 * dt; }
    for (let i = texts.length - 1; i >= 0; i--) if (texts[i].life <= 0) texts.splice(i, 1);
    squash += (0 - squash) * Math.min(1, dt * 12);
    // the camera rises when she's high up
    if (owl) { const above = groundY / ppu; const want = Math.max(0, owl.y + 1.6 - above); camY += (want - camY) * Math.min(1, dt * 5); }
  }

  // ---- drawing ------------------------------------------------------------------------------------
  const STARS = Array.from({ length: 140 }, () => ({ x: Math.random(), y: Math.random(), r: rand(0.6, 1.7), tw: rand(0, 6) }));
  // How strongly the beat is felt right now: 1 on the beat, fading after.
  function pulse() {
    if (!owl || mode !== 'play') return 0;
    const b = (S.timeAt(owl.x) / S.BEAT) % 1;
    return S.timeAt(owl.x) < -4 * S.BEAT ? 0 : Math.pow(1 - ((b + 1) % 1), 3);
  }
  function draw() {
    const d = DPR();
    ctx.setTransform(d, 0, 0, d, 0, 0);
    const pl = pulse();
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b1230'); g.addColorStop(0.7, '#1f3157'); g.addColorStop(1, '#2b3f5e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const cx = camX();
    for (const s of STARS) {
      const x = ((s.x * W - cx * ppu * 0.04) % W + W) % W, y = s.y * Math.max(60, groundY - 40);
      ctx.globalAlpha = Math.min(1, 0.4 + 0.35 * Math.sin(time * 1.5 + s.tw) + pl * 0.35);
      ctx.fillStyle = '#e2e8f0'; ctx.fillRect(x, y, s.r, s.r);
    }
    ctx.globalAlpha = 1;
    const mr = Math.min(W, H) * 0.07, mx = W * 0.8, my = Math.min(H * 0.16, groundY * 0.3);
    const glow = ctx.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * (3 + pl * 0.6));
    glow.addColorStop(0, `rgba(254,249,195,${0.22 + pl * 0.12})`); glow.addColorStop(1, 'rgba(254,249,195,0)');
    ctx.fillStyle = glow; ctx.fillRect(mx - mr * 4, my - mr * 4, mr * 8, mr * 8);
    circle(ctx, mx, my, mr); ctx.fillStyle = '#fef9c3'; ctx.fill();
    ctx.fillStyle = 'rgba(180,170,120,0.25)';
    for (const [ax, ay, ar] of [[-0.3, -0.2, 0.22], [0.25, 0.1, 0.16], [-0.05, 0.4, 0.12]]) { circle(ctx, mx + ax * mr, my + ay * mr, ar * mr); ctx.fill(); }
    hills(0.12, '#16233d', 2.6, 1.0);
    hills(0.35, '#14261f', 1.3, 0.5);
    farFence(0.6);
    // the ground, with ponds cut out of it
    const gy = sy(0);
    ctx.fillStyle = '#1d3b24'; ctx.fillRect(0, gy, W, H - gy);
    const wet = x => lv && lv.ponds.has(Math.floor(x));
    ctx.fillStyle = `rgba(74,222,128,${0.25 + pl * 0.35})`;
    for (let x = Math.floor(cx) - 1; x < cx + W / ppu + 1; x++) if (!wet(x)) ctx.fillRect(Math.floor(sx(x)), gy, Math.ceil(ppu) + 1, 2);
    ctx.strokeStyle = 'rgba(74,222,128,0.16)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = 0; k < 70; k++) { const x = ((k * 29.3 - cx * ppu) % (W + 40) + W + 40) % (W + 40) - 20; if (wet(cx + x / ppu) || wet(cx + (x + 4) / ppu)) continue; ctx.moveTo(x, gy + 3); ctx.lineTo(x - 2, gy - 4); ctx.moveTo(x + 3, gy + 3); ctx.lineTo(x + 4, gy - 3); }
    ctx.stroke();
    if (lv) {
      const x0 = cx - 2, x1 = cx + W / ppu + 2;
      for (let x = Math.floor(x0); x < x1; x++) if (lv.ponds.has(x)) drawPond(x);
      // branches first (behind), then everything else
      for (const c of lv.cells) if (c.x >= x0 && c.x <= x1 && c.kind === 'branch') drawBranch(c);
      for (const c of lv.cells) {
        if (c.x < x0 || c.x > x1) continue;
        if (c.kind === 'hay') hay(c.x, c.y);
        else if (c.kind === 'thistle') drawThistle(c);
        else if (c.kind === 'bramble') drawBramble(c);
        else if (c.kind === 'spring') drawSpring(c);
        else if (c.kind === 'lantern') drawLantern(c, lv.lanterns.find(l => l.x === c.x + 0.5 && l.y === c.y + 0.5));
      }
      drawNest(lv.end + 1.5);
      if (owl && (mode !== 'dead' || time - deadAt < 0.04)) drawOwl();
    }
    for (const p of parts) {
      ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.color;
      if (p.kind === 'feather') { ctx.save(); ctx.translate(sx(p.x), sy(p.y)); ctx.rotate(p.rot + p.life * 4); ctx.beginPath(); ctx.ellipse(0, 0, 0.16 * ppu, 0.05 * ppu, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
      else { circle(ctx, sx(p.x), sy(p.y), Math.max(1.5, 0.06 * ppu)); ctx.fill(); }
    }
    ctx.globalAlpha = 1; ctx.textAlign = 'center';
    for (const t of texts) {
      ctx.globalAlpha = Math.min(1, t.life / t.max * 2);
      ctx.font = `600 ${t.size}px "IBM Plex Sans", sans-serif`;
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,8,20,0.75)'; ctx.fillStyle = t.color;
      ctx.strokeText(t.text, sx(t.x), sy(t.y)); ctx.fillText(t.text, sx(t.x), sy(t.y));
    }
    ctx.globalAlpha = 1;
    if (lv && owl) drawProgress();
    if (H > W * 1.25 && H - gy > 6 * ppu) { // a tall phone: suggest turning it
      ctx.textAlign = 'center'; ctx.font = '600 13px "IBM Plex Mono", monospace'; ctx.fillStyle = 'rgba(226,232,240,0.3)';
      ctx.fillText('turn your phone sideways for a bigger view', W / 2, gy + (H - gy) * 0.55); ctx.textAlign = 'left';
    }
    // the count-in
    if (mode === 'play' && owl) {
      const beat = Math.floor(S.timeAt(owl.x) / S.BEAT);
      if (beat >= -4 && beat < 0) {
        const f = (S.timeAt(owl.x) / S.BEAT) - beat;
        ctx.globalAlpha = 1 - f * 0.7;
        ctx.font = `600 ${Math.round(Math.min(44, W / 9) * (1 + (1 - f) * 0.15))}px "IBM Plex Sans", sans-serif`;
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(10,8,20,0.8)'; ctx.fillStyle = beat === -1 ? '#fde68a' : '#e9d5ff';
        const txt = beat === -1 ? 'Hoot!' : String(-beat - 1);
        ctx.strokeText(txt, W / 2, Math.min(H * 0.3, groundY - 4 * ppu)); ctx.fillText(txt, W / 2, Math.min(H * 0.3, groundY - 4 * ppu));
        ctx.globalAlpha = 1;
      }
    }
    ctx.textAlign = 'left';
  }
  function hills(par, color, amp, base) {
    const off = camX() * ppu * par, y0 = sy(0);
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W + 20; x += 16) { const wx = (x + off) / ppu; ctx.lineTo(x, y0 - (base + amp * (0.5 + 0.5 * Math.sin(wx * 0.3 * (par + 0.6)) * Math.sin(wx * 0.11 + 1))) * ppu); }
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  }
  function farFence(par) { // small and dim, up on the far field, so it doesn't look like part of the course
    const off = camX() * par, y0 = sy(0) - 0.9 * ppu, k0 = 0.5;
    ctx.strokeStyle = 'rgba(122,90,52,0.22)'; ctx.lineWidth = Math.max(1, 0.04 * ppu);
    ctx.beginPath();
    const step = 2.4;
    for (let k = Math.floor(off / step) - 1; k * step - off < W / ppu + step; k++) { const x = (k * step - off) * ppu; ctx.moveTo(x, y0); ctx.lineTo(x, y0 - 0.75 * k0 * ppu); }
    for (const h of [0.35, 0.65]) { ctx.moveTo(0, y0 - h * k0 * ppu); ctx.lineTo(W, y0 - h * k0 * ppu); }
    ctx.stroke();
  }
  function hay(x, y) {
    ctx.save();
    ctx.translate(sx(x), sy(y + 1));
    ctx.scale(ppu / CELL, ppu / CELL);
    drawObstacle(ctx, { kind: 'hay', x: 0, y: 0, w: 1, h: 1 });
    ctx.restore();
  }
  function drawPond(x) {
    const X = Math.floor(sx(x)), Y = sy(0), w = Math.ceil(sx(x + 1)) - X + 1;
    ctx.fillStyle = '#0d1a33'; ctx.fillRect(X, Y, w, H - Y);
    ctx.fillStyle = '#1d3a6b'; ctx.fillRect(X, Y + 0.25 * ppu, w, H - Y);
    ctx.fillStyle = 'rgba(254,249,195,0.18)';
    const s = Math.sin(time * 2 + x * 1.3);
    ctx.fillRect(X + (0.2 + 0.1 * s) * ppu, Y + 0.45 * ppu, 0.4 * ppu, 2);
    ctx.fillRect(X + (0.45 - 0.1 * s) * ppu, Y + 0.75 * ppu, 0.3 * ppu, 2);
    // the banks
    if (!lv.ponds.has(x - 1)) { ctx.fillStyle = '#25502f'; ctx.fillRect(X - 2, Y, 3, 0.5 * ppu); }
    if (!lv.ponds.has(x + 1)) { ctx.fillStyle = '#25502f'; ctx.fillRect(X + ppu - 1, Y, 3, 0.5 * ppu); }
  }
  // A thistle: a spiky green rosette with a purple flower, rimmed so it shows at night.
  function drawThistle(c) {
    const X = sx(c.x + 0.5), Y = sy(c.y), u = ppu;
    ctx.fillStyle = '#2f5e34'; ctx.strokeStyle = 'rgba(226,232,240,0.45)'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(X - 0.32 * u, Y);
    const pts = [[-0.36, 0.12], [-0.2, 0.08], [-0.26, 0.26], [-0.08, 0.18], [-0.06, 0.38], [0.06, 0.38], [0.08, 0.18], [0.26, 0.26], [0.2, 0.08], [0.36, 0.12], [0.32, 0]];
    for (const [px, py] of pts) ctx.lineTo(X + px * u, Y - py * u);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#a3b18a'; ctx.beginPath(); ctx.ellipse(X, Y - 0.38 * u, 0.1 * u, 0.08 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c084fc'; ctx.lineWidth = Math.max(1, 0.04 * u); ctx.beginPath();
    for (let k = -3; k <= 3; k++) { const a = -Math.PI / 2 + k * 0.28; ctx.moveTo(X, Y - 0.42 * u); ctx.lineTo(X + Math.cos(a) * 0.16 * u, Y - 0.42 * u + Math.sin(a) * 0.16 * u); }
    ctx.stroke();
  }
  // A bramble hanging from the hay above: a thorny loop with dark berries.
  function drawBramble(c) {
    const X = sx(c.x + 0.5), top = sy(c.y + 1), u = ppu;
    ctx.strokeStyle = '#5b3a29'; ctx.lineWidth = Math.max(2, 0.08 * u); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(X - 0.25 * u, top); ctx.quadraticCurveTo(X - 0.3 * u, top + 0.5 * u, X, top + 0.5 * u); ctx.quadraticCurveTo(X + 0.3 * u, top + 0.5 * u, X + 0.25 * u, top); ctx.stroke();
    ctx.strokeStyle = 'rgba(226,232,240,0.55)'; ctx.lineWidth = 1; ctx.beginPath();
    for (const [px, py, dx, dy] of [[-0.24, 0.2, -0.12, 0.04], [-0.14, 0.45, -0.08, 0.1], [0.14, 0.45, 0.08, 0.1], [0.24, 0.2, 0.12, 0.04], [0, 0.5, 0, 0.12]]) { ctx.moveTo(X + px * u, top + py * u); ctx.lineTo(X + (px + dx) * u, top + (py + dy) * u); }
    ctx.stroke();
    ctx.fillStyle = '#7f1d1d';
    for (const [px, py] of [[-0.1, 0.42], [0.08, 0.38], [0.2, 0.3]]) { circle(ctx, X + px * u, top + py * u, 0.06 * u); ctx.fill(); }
  }
  function drawBranch(c) {
    const X = sx(c.x), Y = sy(c.y + 1), u = ppu;
    const left = !lv.cells.some(o => o.kind === 'branch' && o.y === c.y && o.x === c.x - 1);
    const right = !lv.cells.some(o => o.kind === 'branch' && o.y === c.y && o.x === c.x + 1);
    ctx.fillStyle = '#6b4a2b'; ctx.fillRect(X - (left ? 0 : 1), Y, u + (left ? 0 : 1), 0.18 * u);
    ctx.fillStyle = '#8b6a43'; ctx.fillRect(X - (left ? 0 : 1), Y, u + (left ? 0 : 1), 0.05 * u);
    if (left || right) { // a twig and leaves at each end
      const ex = left ? X + 0.1 * u : X + 0.9 * u, sgn = left ? -1 : 1;
      ctx.strokeStyle = '#6b4a2b'; ctx.lineWidth = Math.max(1.5, 0.06 * u);
      ctx.beginPath(); ctx.moveTo(ex, Y + 0.08 * u); ctx.lineTo(ex + sgn * 0.3 * u, Y - 0.15 * u); ctx.stroke();
      ctx.fillStyle = '#3f6b3a';
      ctx.beginPath(); ctx.ellipse(ex + sgn * 0.33 * u, Y - 0.2 * u, 0.13 * u, 0.07 * u, sgn * 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(ex + sgn * 0.1 * u, Y + 0.25 * u, 0.12 * u, 0.06 * u, -sgn * 0.6, 0, Math.PI * 2); ctx.fill();
    }
  }
  // A springy bale: a round golden heap that squashes when she bounces on it.
  function drawSpring(c) {
    const X = sx(c.x + 0.5), Y = sy(c.y), u = ppu;
    const near = owl && Math.abs(owl.x - (c.x + 0.5)) < 1.2 && owl.t - owl.sprung < 0.25 ? 1 - (owl.t - owl.sprung) / 0.25 : 0;
    const h = (0.42 - 0.18 * near) * u, w = (0.46 + 0.08 * near) * u;
    const glow = ctx.createRadialGradient(X, Y - h * 0.5, 2, X, Y - h * 0.5, u * 0.9);
    glow.addColorStop(0, 'rgba(250,204,21,0.35)'); glow.addColorStop(1, 'rgba(250,204,21,0)');
    ctx.fillStyle = glow; ctx.fillRect(X - u, Y - u * 1.4, 2 * u, 1.4 * u);
    ctx.fillStyle = '#e8b84f'; ctx.strokeStyle = '#a67c25'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(X, Y, w, h, 0, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,200,0.55)'; ctx.lineWidth = 1; ctx.beginPath();
    for (const k of [-0.3, -0.1, 0.1, 0.3]) { ctx.moveTo(X + k * w * 2, Y - 2); ctx.lineTo(X + k * w * 1.6, Y - h * 0.8); }
    ctx.stroke();
    // little arrows: this one bounces
    ctx.strokeStyle = `rgba(254,240,138,${0.5 + 0.4 * Math.sin(time * 6)})`; ctx.lineWidth = Math.max(1.5, 0.05 * u);
    ctx.beginPath(); ctx.moveTo(X - 0.12 * u, Y - h - 0.12 * u); ctx.lineTo(X, Y - h - 0.24 * u); ctx.lineTo(X + 0.12 * u, Y - h - 0.12 * u); ctx.stroke();
  }
  // A jar of fireflies: tap as you pass it for a hop in mid-air.
  function drawLantern(c, l) {
    const X = sx(c.x + 0.5), Y = sy(c.y + 0.5), u = ppu, used = l && owl && owl.used.has(l.id);
    const p = 0.7 + 0.3 * Math.sin(time * 5 + c.x);
    if (!used) {
      const g = ctx.createRadialGradient(X, Y, 2, X, Y, u * 1.1);
      g.addColorStop(0, `rgba(254,240,138,${0.45 * p})`); g.addColorStop(1, 'rgba(190,242,100,0)');
      ctx.fillStyle = g; ctx.fillRect(X - 1.1 * u, Y - 1.1 * u, 2.2 * u, 2.2 * u);
      // the reach, as a faint ring
      ctx.strokeStyle = 'rgba(254,240,138,0.18)'; ctx.lineWidth = 1; circle(ctx, X, Y, S.REACH * u * 0.8); ctx.stroke();
    }
    roundRectPath(ctx, X - 0.18 * u, Y - 0.2 * u, 0.36 * u, 0.44 * u, 0.08 * u);
    ctx.fillStyle = used ? 'rgba(148,163,184,0.25)' : 'rgba(254,249,195,0.35)'; ctx.fill();
    ctx.strokeStyle = 'rgba(226,232,240,0.7)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#5b3a29'; ctx.fillRect(X - 0.15 * u, Y - 0.27 * u, 0.3 * u, 0.08 * u);
    if (!used) { ctx.fillStyle = '#fefce8'; for (let k = 0; k < 3; k++) { circle(ctx, X + Math.sin(time * 3 + k * 2.1) * 0.09 * u, Y + 0.02 * u + Math.cos(time * 2.3 + k) * 0.1 * u, Math.max(1.2, 0.035 * u)); ctx.fill(); } }
  }
  // At the end: a post with a nest, and two owlets waiting.
  function drawNest(x) {
    const X = sx(x), Y = sy(0), u = ppu;
    if (X < -2 * u || X > W + 2 * u) return;
    ctx.fillStyle = '#6b4a2b'; ctx.fillRect(X - 0.12 * u, Y - 1.6 * u, 0.24 * u, 1.6 * u);
    ctx.fillStyle = '#7a5a34'; ctx.beginPath(); ctx.ellipse(X, Y - 1.6 * u, 0.7 * u, 0.22 * u, 0, 0, Math.PI * 2); ctx.fill();
    for (const [dx, ph] of [[-0.28, 0], [0.28, 1.7]]) {
      ctx.save(); ctx.translate(X + dx * u, Y - 1.85 * u); const s = 0.38 * u / (2 * R); ctx.scale(s, s);
      drawEnemyShape(ctx, { r: R, shape: 'owlet' }, 0, Math.sin(time * 4 + ph) * 2, Math.PI, time * 0.4, ph, '#b48a60');
      ctx.restore();
    }
  }
  function drawOwl() {
    const X = sx(owl.x), Y = sy(owl.y);
    ctx.save();
    ctx.translate(X, Y + S.HALF * ppu); // from her feet, so squash keeps them on the ground
    const sq = squash;
    ctx.scale(1 + sq * 0.6, 1 - sq);
    ctx.translate(0, -S.HALF * ppu);
    const flying = !owl.ground && (owl.t - owl.flapT < 0.35 || owl.t - owl.sprung < 0.35);
    ctx.rotate(owl.ground ? 0 : Math.max(-0.3, Math.min(0.3, -owl.vy * 0.012)));
    if (flying) {
      const s = 0.9 * ppu / (1.9 * R); ctx.scale(s, s);
      drawEnemyShape(ctx, { r: R, shape: 'nightowl' }, 0, 0, 0, time * 1.6, 0, '#a87b52');
    } else {
      const s = 0.82 * ppu / (2 * R); ctx.scale(s, s);
      drawEnemyShape(ctx, { r: R, shape: 'owlet' }, 0, 0, 0, owl.ground ? time * 1.2 : 0, 0, '#a87b52');
    }
    ctx.restore();
  }
  function drawProgress() {
    const f = S.progress(owl, lv), w = Math.min(260, W * 0.5), x = (W - w) / 2, y = 10;
    ctx.fillStyle = 'rgba(10,8,20,0.5)'; ctx.fillRect(x, y, w, 6);
    ctx.fillStyle = '#b69cf2'; ctx.fillRect(x, y, w * f, 6);
    const best = (prog.best[lvIndex] || 0) / 100;
    if (best > 0 && best < 1) { ctx.fillStyle = '#fde68a'; ctx.fillRect(x + w * best - 1, y - 2, 2, 10); }
  }

  // ---- header and cards ---------------------------------------------------------------------------
  function hud() {
    $('#tries').textContent = tries;
    $('#pct').textContent = owl && lv ? Math.floor(S.progress(owl, lv) * 100) : 0;
  }
  let shownPct = -1;
  function hudPct() { const p = owl && lv ? Math.floor(S.progress(owl, lv) * 100) : 0; if (p !== shownPct) { shownPct = p; $('#pct').textContent = p; } }
  const RULES = $('#ovText').textContent;
  let goAction = null;
  function showCard(title, text, levels, button, action) {
    $('#ovTitle').textContent = title;
    $('#ovText').textContent = text;
    $('#ovScore').classList.add('hidden');
    $('#levelList').classList.toggle('hidden', !levels);
    if (levels) renderLevels();
    $('#ovButtons').classList.toggle('hidden', !button);
    if (button) $('#btnGo').textContent = button;
    goAction = action;
    $('#overlay').classList.remove('hidden');
  }
  function renderLevels() {
    const list = $('#levelList'); list.textContent = '';
    LEVELS.forEach((def, i) => {
      const b = document.createElement('button'); b.className = 'level';
      const name = document.createElement('b'); name.textContent = `${i + 1}. ${def.name}`;
      const blurb = document.createElement('small'); blurb.textContent = def.blurb;
      const pct = document.createElement('span'); pct.className = 'pct' + (prog.cleared[i] ? ' done' : '');
      pct.textContent = prog.cleared[i] ? `✓ ${prog.tries[i]} ${prog.tries[i] === 1 ? 'try' : 'tries'}` : `${prog.best[i] || 0}%`;
      b.append(name, pct, blurb);
      b.addEventListener('click', ev => { ev.stopPropagation(); audio.unlock(); begin(i); });
      list.append(b);
    });
  }
  function menu() {
    audio.stop(); mode = 'menu';
    showCard('Hootenanny', RULES, true, null, null);
  }
  function pause(on) {
    if (on && mode === 'play') {
      mode = 'pause'; audio.stop(); held = false;
      showCard('Paused', `${LEVELS[lvIndex].name} · ${Math.floor(S.progress(owl, lv) * 100)}% · try ${tries}`, false, 'Resume', resume);
    } else if (!on && mode === 'pause') resume();
  }
  function resume() {
    $('#overlay').classList.add('hidden');
    // half a second to get ready, then on from where she was, music and all
    clockStart = performance.now() - owl.t * 1000 + 500;
    mode = 'play'; pressQ.length = 0;
    audio.start(LEVELS[lvIndex], owl.t - 0.5, beatsOf(lv));
  }

  // ---- input --------------------------------------------------------------------------------------
  function press() {
    audio.unlock();
    if (mode !== 'play') return;
    held = true;
    pressQ.push(clockNow(performance.now()));
  }
  function release() { held = false; }
  stage.addEventListener('pointerdown', ev => {
    if (ev.pointerType !== 'mouse') document.body.classList.add('touch');
    if (ev.target.closest('.card')) return;
    press();
  });
  for (const e of ['pointerup', 'pointercancel', 'pointerleave']) stage.addEventListener(e, release);
  const HOP_KEYS = [' ', 'ArrowUp', 'w', 'W'];
  document.addEventListener('keydown', ev => {
    if (HOP_KEYS.includes(ev.key)) {
      ev.preventDefault();
      if (ev.repeat) return;
      if (mode === 'play') press();
      else if (mode === 'pause') resume();
      else if (mode === 'clear' && !$('#overlay').classList.contains('hidden') && goAction) goAction();
      return;
    }
    if (ev.key === 'p' || ev.key === 'P' || ev.key === 'Escape') pause(mode === 'play');
    else if (ev.key === 'm' || ev.key === 'M') { audio.setMuted(!audio.muted); updateMuteBtn(); }
    else if (ev.key === 'Enter' && goAction && !$('#overlay').classList.contains('hidden')) { ev.preventDefault(); goAction(); }
  });
  document.addEventListener('keyup', ev => { if (HOP_KEYS.includes(ev.key)) release(); });
  $('#btnGo').addEventListener('click', () => { audio.unlock(); if (goAction) goAction(); });
  $('#btnLevels').addEventListener('click', () => menu());
  $('#btnPause').addEventListener('click', () => { if (mode === 'play') pause(true); else if (mode === 'pause') resume(); });
  $('#btnMute').addEventListener('click', () => { audio.setMuted(!audio.muted); updateMuteBtn(); audio.unlock(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
  window.ogPause = () => pause(true); // the ? help in the header (../defense/js/og.js)
  if (window.matchMedia && matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  window.addEventListener('resize', fit);

  // ---- loop ---------------------------------------------------------------------------------------
  function tick(now = last + 16.7) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now; time += dt;
    if (mode === 'play') advance(now);
    if (mode === 'dead' && time - deadAt > 0.75) { tries++; restart(); }
    updateFx(dt);
    hudPct();
    draw();
  }
  function frame(now) { tick(now); requestAnimationFrame(frame); }
  fit();
  lv = S.build(LEVELS[0]); lv.cells.sort((a, b) => a.x - b.x); owl = S.newOwl(); // a farm behind the menu
  menu();
  updateMuteBtn();
  requestAnimationFrame(frame);
  window.owlhoot = { get owl() { return owl; }, get lv() { return lv; }, get mode() { return mode; }, get tries() { return tries; }, tick, begin, press, release, pause, get clockStart() { return clockStart; }, set clockStart(v) { clockStart = v; } };
})();
