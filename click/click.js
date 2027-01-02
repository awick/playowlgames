'use strict';
// Owl Clicker. The owls and the farm are drawn with Owl Defense's own art
// (../js/data.js and ../js/render.js): drawEnemyShape for owls, drawTower
// for the farm things.
(() => {
  const $ = s => document.querySelector(s);
  const DPR = () => Math.min(window.devicePixelRatio || 1, 2.5);
  const SAVE_KEY = 'owlclicker.v1';
  const BACKUP_KEY = 'owlclicker.v1.backup'; // the furthest farm this browser has seen
  const OFFLINE_CAP = 8 * 3600; // seconds of hooting while away
  const GROWTH = 1.15;          // each one you own makes the next 15% dearer
  const SPARK_COLORS = ['#f472b6', '#67e8f9', '#facc15', '#fde68a'];

  // ---- sound ------------------------------------------------------------------
  // Every sound is made on the fly with Web Audio (no files to load). Browsers
  // only allow sound after a tap or key press, so the audio starts on the
  // first one. Mute is kept in its own key so starting over doesn't reset it.
  const MUTE_KEY = 'owlclicker.muted';
  const sfx = (() => {
    const VOLUME = 2.2;
    let ac = null, out = null, muted = false, armed = false;
    try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* storage blocked */ }
    const last = {};
    function audio() {
      if (muted || !armed) return null;
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ac = new AC();
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 8; comp.attack.value = 0.003; comp.release.value = 0.2;
        out = ac.createGain(); out.gain.value = VOLUME;
        out.connect(comp); comp.connect(ac.destination);
      }
      if (ac.state === 'suspended') ac.resume();
      return ac;
    }
    // Not more often than every `gap` seconds, so a burst of buys or mice
    // doesn't turn into a buzz.
    function ok(name, gap) {
      const now = performance.now() / 1000;
      if (last[name] && now - last[name] < gap) return false;
      last[name] = now; return true;
    }
    // One note: frequency f (gliding to f2), a quick attack and a decay.
    function tone(f, { f2 = f, type = 'sine', at = 0, dur = 0.15, vol = 0.2, attack = 0.006, vib = 0 } = {}) {
      const a = audio(); if (!a) return;
      const t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      if (vib) { // a little wobble, for hoots
        const l = a.createOscillator(), lg = a.createGain();
        l.frequency.value = 7; lg.gain.value = vib; l.connect(lg); lg.connect(o.frequency);
        l.start(t); l.stop(t + dur + 0.05);
      }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(out);
      o.start(t); o.stop(t + dur + 0.05);
    }
    // A short burst of filtered noise: clicks, thuds and pops.
    function noise({ at = 0, dur = 0.05, vol = 0.15, freq = 2000, q = 1, type = 'bandpass' } = {}) {
      const a = audio(); if (!a) return;
      const t = a.currentTime + at, n = Math.ceil(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const src = a.createBufferSource(), flt = a.createBiquadFilter(), g = a.createGain();
      src.buffer = buf; flt.type = type; flt.frequency.value = freq; flt.Q.value = q; g.gain.value = vol;
      src.connect(flt); flt.connect(g); g.connect(out);
      src.start(t);
    }
    // A smooth curve through points [[time 0..1, value], ...], for setValueCurveAtTime.
    function curve(pts, n = 64) {
      const c = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = i / (n - 1); let k = 0;
        while (k < pts.length - 2 && x > pts[k + 1][0]) k++;
        const [x0, y0] = pts[k], [x1, y1] = pts[k + 1], u = Math.min(1, Math.max(0, (x - x0) / (x1 - x0 || 1)));
        c[i] = y0 + (y1 - y0) * (u * u * (3 - 2 * u));
      }
      return c;
    }
    // A voice: a buzzy note through two formant filters, so it sounds like a mouth ("mee-ow").
    function voice({ at = 0, dur = 0.6, pitch, f1, f2, vol = 0.2, vib = 0 }) {
      const a = audio(); if (!a) return;
      const t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
      o.type = 'sawtooth'; o.frequency.setValueCurveAtTime(curve(pitch), t, dur);
      if (vib) {
        const l = a.createOscillator(), lg = a.createGain();
        l.frequency.value = 6; lg.gain.value = vib; l.connect(lg); lg.connect(o.frequency);
        l.start(t); l.stop(t + dur + 0.05);
      }
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.08, dur * 0.15));
      g.gain.setValueAtTime(vol, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      for (const [fs, q, v] of [[f1, 6, 1], [f2, 8, 0.6]]) {
        const b = a.createBiquadFilter(), bg = a.createGain();
        b.type = 'bandpass'; b.Q.value = q; bg.gain.value = v;
        b.frequency.setValueCurveAtTime(curve(fs), t, dur);
        o.connect(b); b.connect(bg); bg.connect(g);
      }
      g.connect(out);
      o.start(t); o.stop(t + dur + 0.05);
    }
    const NOTE = n => 440 * Math.pow(2, (n - 69) / 12); // MIDI note number to Hz
    const arp = (notes, { gap = 0.07, type = 'triangle', dur = 0.25, vol = 0.14, at = 0 } = {}) =>
      notes.forEach((n, i) => tone(NOTE(n), { type, dur, vol, at: at + i * gap }));
    const STREAK_PITCH = { 1: 1, 1.5: 1.12, 2: 1.26, 3: 1.5 };
    return {
      get muted() { return muted; },
      setMuted(m) {
        muted = m;
        try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) { /* storage blocked */ }
        if (m && ac) ac.suspend(); else audio();
      },
      unlock() { if (!armed) { armed = true; audio(); } },
      // the big owl: a soft "hoo", higher as the tap streak climbs
      hoot(mult) {
        if (!ok('hoot', 0.035)) return;
        const p = (STREAK_PITCH[mult] || 1) * (0.97 + Math.random() * 0.06);
        tone(470 * p, { f2: 390 * p, dur: 0.16, vol: 0.2, attack: 0.02, vib: 6 });
        noise({ dur: 0.06, vol: 0.025, freq: 900, q: 0.7 });
      },
      streakUp(mult) { arp(mult >= 3 ? [76, 79, 84, 88] : mult === 2 ? [74, 79, 83] : [72, 76], { gap: 0.05, vol: 0.12, dur: 0.18 }); },
      buy() { if (ok('buy', 0.05)) tone(620, { f2: 990, type: 'triangle', dur: 0.09, vol: 0.13 }); },
      land(tower) {
        if (!ok('land', 0.06)) return;
        if (tower) { tone(150, { f2: 70, dur: 0.16, vol: 0.22 }); noise({ dur: 0.08, vol: 0.08, freq: 400 }); }
        else tone(330 + Math.random() * 120, { f2: 620, dur: 0.07, vol: 0.09 });
      },
      milestone() { arp([72, 76, 79, 84, 88], { gap: 0.08, vol: 0.15, dur: 0.4 }); tone(NOTE(96), { at: 0.4, dur: 0.6, vol: 0.05 }); },
      upgrade(n) { arp(n > 1 ? [72, 76, 79, 84, 88, 91] : [79, 83, 86], { gap: n > 1 ? 0.05 : 0.065, vol: 0.13 }); },
      goldenAppear() { arp([93, 96, 100], { gap: 0.09, type: 'sine', vol: 0.05, dur: 0.3 }); },
      golden() { arp([79, 83, 86, 91, 95], { gap: 0.05, vol: 0.14, dur: 0.3 }); },
      flipStart() { tone(1500, { f2: 2400, dur: 0.12, vol: 0.08 }); },
      flipTick() { noise({ dur: 0.025, vol: 0.06, freq: 4500, q: 2 }); },
      win() { tone(2100, { dur: 0.25, vol: 0.08 }); tone(2650, { dur: 0.3, vol: 0.06, at: 0.03 }); arp([72, 76, 79, 84], { gap: 0.09, vol: 0.15, dur: 0.35, at: 0.08 }); },
      lose() { tone(160, { f2: 70, dur: 0.35, vol: 0.25 }); noise({ dur: 0.12, vol: 0.08, freq: 300 }); },
      moon() { for (const [n, v] of [[72, 0.1], [79, 0.08], [84, 0.07], [88, 0.05]]) tone(NOTE(n), { dur: 1.8, vol: v, attack: 0.02, at: (n - 72) * 0.012 }); },
      ach() { arp([79, 86], { gap: 0.1, vol: 0.12, dur: 0.35 }); },
      star(done) { arp(done ? [76, 81, 84, 88, 93] : [84, 88, 91], { gap: 0.09, vol: 0.1, dur: 0.6 }); },
      starLand() { if (ok('starLand', 0.2)) tone(NOTE(96), { dur: 1.2, vol: 0.06, attack: 0.01 }); },
      coachStep() { arp([72, 79], { gap: 0.08, vol: 0.1, dur: 0.25 }); },
      squeak() { if (ok('squeak', 0.12)) tone(1900, { f2: 2700, dur: 0.06, vol: 0.04 }); },
      mice() { arp([76, 81, 84], { gap: 0.06, vol: 0.12, type: 'square', dur: 0.12 }); },
      feast() { arp([67, 71, 74, 79], { gap: 0.07, vol: 0.13 }); tone(NOTE(55), { dur: 0.5, vol: 0.12 }); },
      migrate() { for (const n of [60, 67, 72, 76, 79]) tone(NOTE(n), { dur: 2.2, vol: 0.06, attack: 0.4 }); arp([84, 88, 91, 96], { gap: 0.12, vol: 0.08, at: 0.5 }); },
      firework() { if (ok('firework', 0.25)) noise({ dur: 0.25, vol: 0.05, freq: 700, q: 0.5 }); },
      // barn cats
      // a big, grumpy farm cat: a low, slow "mee-ow" with a wide mouth
      meow() { voice({ dur: 1.0, vol: 0.3, vib: 5, pitch: [[0, 260], [0.3, 380], [0.65, 345], [1, 215]], f1: [[0, 360], [0.35, 790], [1, 430]], f2: [[0, 1730], [0.35, 1220], [1, 650]] }); },
      shoo() { noise({ dur: 0.22, vol: 0.14, freq: 1600, q: 0.6 }); tone(500, { f2: 1300, type: 'triangle', dur: 0.16, vol: 0.1, at: 0.05 }); arp([84, 88], { gap: 0.07, vol: 0.1, at: 0.15 }); },
      hiss() { noise({ dur: 0.6, vol: 0.12, freq: 4500, q: 0.5, type: 'highpass' }); for (let i = 0; i < 5; i++) tone(700 + Math.random() * 500, { f2: 400, dur: 0.15, vol: 0.05, at: 0.1 + i * 0.07, vib: 8 }); },
      // the ending
      greatHoot(i) { const p = 1 + i * 0.06; tone(300 * p, { f2: 250 * p, dur: 0.55, vol: 0.26, attack: 0.04, vib: 5 }); tone(450 * p, { f2: 375 * p, dur: 0.5, vol: 0.08, attack: 0.04 }); },
      chorus() { const f = 380 + Math.random() * 420; tone(f, { f2: f * 0.82, dur: 0.3, vol: 0.06, attack: 0.02, vib: 6 }); },
      hush() { tone(NOTE(48), { dur: 3, vol: 0.08, attack: 1 }); tone(NOTE(55), { dur: 3, vol: 0.05, attack: 1.2 }); },
      moonWake() { for (const [n, v] of [[57, 0.08], [64, 0.06], [69, 0.05], [76, 0.04]]) tone(NOTE(n), { dur: 2.5, vol: v, attack: 0.3 }); },
      moonHoot() {
        tone(140, { f2: 105, dur: 2.2, vol: 0.4, attack: 0.08, vib: 4 }); tone(210, { f2: 158, dur: 2, vol: 0.15, attack: 0.08, vib: 4 });
        noise({ dur: 1.2, vol: 0.1, freq: 200, q: 0.5, type: 'lowpass' });
        arp([72, 76, 79, 84, 88, 91, 96], { gap: 0.11, vol: 0.09, dur: 0.8, at: 0.9 });
      },
      endLine(i) { const r = i ? 79 : 72; for (const [n, v, at] of [[r, 0.07, 0], [r + 7, 0.05, 0.06], [r + 12, 0.04, 0.12]]) tone(NOTE(n), { type: 'triangle', dur: 1.6, vol: v, attack: 0.03, at }); },
      // every achievement: each star lands with a rising note, then a fanfare
      partyTick(i, n) { const P = [0, 2, 4, 7, 9], k = Math.floor(i * 13 / Math.max(1, n - 1)); tone(NOTE(67 + 12 * Math.floor(k / 5) + P[k % 5]), { type: 'triangle', dur: 0.18, vol: 0.07 }); },
      fanfare() {
        for (const [n, v] of [[48, 0.1], [55, 0.08], [60, 0.08], [64, 0.07], [67, 0.06], [72, 0.05]]) tone(NOTE(n), { dur: 2.6, vol: v, attack: 0.03 });
        noise({ dur: 0.5, vol: 0.12, freq: 2500, q: 0.4 });
        arp([72, 76, 79, 84, 88, 91, 96], { gap: 0.07, vol: 0.1, dur: 0.5, at: 0.05 });
        arp([84, 88, 91, 96], { gap: 0.16, vol: 0.07, dur: 0.9, at: 0.7 });
      },
      endChord() { for (const [n, v] of [[60, 0.08], [64, 0.07], [67, 0.06], [72, 0.06], [76, 0.04]]) tone(NOTE(n), { dur: 3, vol: v, attack: 0.15 }); },
    };
  })();

  // ---- what you can buy ---------------------------------------------------
  // enemy: an Owl Defense enemy to draw; tower: an Owl Defense tower.
  const FLOCK = [
    { id: 'owlet', name: 'Owlet', plural: 'Owlets', enemy: 'grunt', base: 15, hps: 0.1, desc: 'A fluffy young owl. Hoots when it remembers to.' },
    { id: 'fence', name: 'Fence Perch', plural: 'Fence Perches', tower: 'dart', base: 100, hps: 1, desc: 'A good fence post. Passing owls stop to hoot.' },
    { id: 'night', name: 'Night Owl', plural: 'Night Owls', enemy: 'wisp', base: 1100, hps: 8, desc: 'Hoots all night long on silent wings.' },
    { id: 'pumpkin', name: 'Pumpkin Catapult', plural: 'Pumpkin Catapults', tower: 'scatter', base: 12000, hps: 47, desc: 'Flings pumpkins. The owls hoot with delight.' },
    { id: 'sprinkler', name: 'Sprinkler', plural: 'Sprinklers', tower: 'frost', base: 130000, hps: 260, desc: 'Keeps the meadow green and full of mice.' },
    { id: 'firefly', name: 'Firefly Jar', plural: 'Firefly Jars', tower: 'arc', base: 1.4e6, hps: 1400, desc: 'A glowing jar the owls gather round.' },
    { id: 'horned', name: 'Great Horned Owl', plural: 'Great Horned Owls', enemy: 'boss', base: 2e7, hps: 7800, desc: 'Big, loud and very proud of it.' },
    { id: 'firework', name: 'Firework Rack', plural: 'Firework Racks', tower: 'flak', base: 3.3e8, hps: 44000, desc: 'Every rocket sets the whole farm hooting.' },
    { id: 'search', name: 'Searchlight', plural: 'Searchlights', tower: 'lance', base: 5.1e9, hps: 260000, desc: 'Lights up the sky so no owl misses the party.' },
    { id: 'parliament', name: 'Parliament of Owls', plural: 'Parliaments of Owls', enemy: 'parliament', base: 7.5e10, hps: 1.6e6, desc: 'A whole gathering of owls, hooting in session.' },
    // late: only after the Great Hoot wakes the moon (on every farm after that)
    { id: 'snowy', name: 'Snowy Owl', plural: 'Snowy Owls', art: 'snowy', late: true, base: 1.1e12, hps: 1e7, desc: 'Flew south to hear the moon hoot back, and stayed.' },
    { id: 'star', name: 'Shooting Star', plural: 'Shooting Stars', art: 'star', late: true, base: 1.7e13, hps: 6.5e7, desc: 'Every owl makes a wish. Every wish is for more hooting.' },
    { id: 'choir', name: 'Moon Choir', plural: 'Moon Choirs', art: 'choir', late: true, base: 2.6e14, hps: 4.3e8, desc: 'Owls singing from the moon itself, now that it is awake.' },
  ];
  // Each kind gets fifteen x2 upgrades, unlocked by how many you own. From 50 up
  // they come every 50, which is about as many as 1,000 times the hoots will buy.
  const TIERS = [
    { need: 1, costX: 10, name: 'Cosy nests' },
    { need: 10, costX: 60, name: 'Louder hoots' },
    { need: 25, costX: 600, name: 'Moonlit nights' },
    { need: 50, costX: 60000, name: 'Harvest moon' },
    { need: 100, costX: 6e6, name: 'Farm legend' },
    { need: 150, costX: 6e9, name: 'Silver moon' },
    { need: 200, costX: 6e12, name: 'Starry chorus' },
    { need: 250, costX: 6e15, name: 'Hoot of ages' },
    { need: 300, costX: 6e18, name: 'Northern lights' },
    { need: 350, costX: 6e21, name: 'Comet season' },
    { need: 400, costX: 6e24, name: 'Second sunrise' },
    { need: 450, costX: 6e27, name: 'Solar winds' },
    { need: 500, costX: 6e30, name: 'Milky Way' },
    { need: 550, costX: 6e33, name: 'Deep space' },
    { need: 600, costX: 6e36, name: 'Edge of the map' },
  ];
  const UPGRADES = [];
  for (const p of FLOCK) TIERS.forEach((t, i) => UPGRADES.push({
    id: `${p.id}${i}`, name: `${t.name}: ${p.name}`, cost: p.base * t.costX, art: p, tier: i,
    desc: `${p.plural} hoot twice as much.`, unlocked: () => owned(p) >= t.need, prod: p.id,
  }));
  [
    { cost: 100, name: 'Soft feathers', x2: true },
    { cost: 500, name: 'Big round eyes', x2: true },
    { cost: 1e4, name: 'Tall ear tufts', x2: true },
    { cost: 1e5, name: 'Talon tap', pct: 0.01 },
    { cost: 1e7, name: 'Echoing hoot', pct: 0.01 },
    { cost: 1e9, name: 'Moon call', pct: 0.01 },
    { cost: 1e11, name: 'Thunder hoot', pct: 0.01 },
    { cost: 1e13, name: 'Hoot heard round the world', pct: 0.01 },
  ].forEach((u, i) => UPGRADES.push({
    id: `click${i}`, name: u.name, cost: u.cost, art: 'click', x2: !!u.x2, pct: u.pct || 0,
    desc: u.x2 ? 'Each tap on the owl hoots twice as much.' : 'Each tap also earns 1% of your hoots per second.',
    unlocked: () => state.total >= u.cost / 2 && !(u.pct && onLand('quiet')), // no hoots per second there
  }));
  UPGRADES.push(
    { id: 'gold0', name: 'Lucky feather', cost: 7.7e4, art: 'gold', desc: 'Golden owls fly by twice as often.', unlocked: () => state.golden >= 1 },
    { id: 'gold1', name: 'Golden glow', cost: 7.7e7, art: 'gold', desc: 'Golden owls stay twice as long, and their gifts last 50% longer.', unlocked: () => state.golden >= 5 },
    { id: 'coin', name: 'Lucky Coin', cost: 1000, art: 'coin', desc: "Unlocks the Owl's wager: stake your hoots on a coin flip.", unlocked: () => state.total >= 500 && !mainFarm },
  );
  // Lucky Talon: each level tips the coin 0.25 points toward the owl's face,
  // up to 60%. Each costs 2.5x the last, and only the next one is offered. The
  // steps are bigger on the Coin Farm, so only the first 20 are sold there.
  const LUCK_STEP = 0.0025, LUCK_LEVELS = 40, LUCK_LAND = 20;
  const luckMax = () => onLand('coin') ? LUCK_LAND : LUCK_LEVELS;
  const luckStep = () => onLand('coin') ? 0.01 : LUCK_STEP;
  const pct = x => `${(x * 100).toFixed(2).replace(/\.?0+$/, '')}%`;
  for (let i = 0; i < LUCK_LEVELS; i++) UPGRADES.push({
    id: `luck${i}`, name: `Lucky Talon ${i + 1}`, cost: 1e4 * Math.pow(2.5, i), art: 'luck',
    get desc() { const o = 0.5 + landOdds(), st = luckStep(); return `Owl-face odds ${pct(o + st * i)} → ${pct(o + st * (i + 1))}.`; },
    unlocked: () => has('coin') && i < luckMax() && (i === 0 || has(`luck${i - 1}`)),
  });
  // Thrifty owls (a moon wish) makes every upgrade cheaper, so a cost is worked out when it's asked for.
  for (const u of UPGRADES) { const full = u.cost; Object.defineProperty(u, 'cost', { get: () => Math.ceil(full / thrift()) }); }

  // ---- state and saving ---------------------------------------------------
  // total: hoots on this farm. allTotal: hoots on every farm, ever.
  const fresh = () => ({ v: 1, hoots: 0, total: 0, allTotal: 0, clickTotal: 0, clicks: 0, golden: 0, owned: {}, ups: [], buyN: 1, started: Date.now(), lastSave: Date.now(),
    wagerPct: 1, wagers: 0, wagersWon: 0, wagerNet: 0, wagerBest: 0, wagerBestStreak: 0, wagerLast: [], pending: null,
    moons: 0, maxMoons: 0, ach: [], bestStreak: 1, feathers: 0, farms: 0, huntOn: false, farmOn: false,
    mice: 0, huntPct: 0, mproj: [], feasts: 0, feastUntil: 0,
    catsShooed: 0, endOn: false, ended: false, endHidden: false, creditsSeen: true, lateSeen: false, partied: false,
    coach: 0, stars: [], skySeen: false, miceAll: 0, catRun: 0, catRunBest: 0, goldTimes: [], goldBurstBest: 0, giftBest: 0,
    stormTapsBest: 0, frenzyTapsBest: 0, tapBest: 0, s3Best: 0, allInRun: 0, allInBest: 0, feastFrenzy: false,
    strange: { lv: {}, best: {}, worn: [], seen: false, visit: null }, hot: 0, hotUntil: 0, casino: OwlCasino.blank(),
    wishes: [], wishOffer: [], wishSeen: false, jar: 0,
    journal: ['A quiet farm at night. One owl on a stump, and a lot of hooting to do.'] });
  // While you visit a strange farm, `state` is that visit's own little farm and
  // your real one waits in mainFarm (still hooting; see settle). land is the
  // strange farm you're on. Both are null at home.
  let mainFarm = null, mainUps = null, land = null;
  let quietCatchUp = false; // a save from before full moons and achievements
  let readFailed = false, fromBackup = false; // set by load(), below
  let state = load() || fresh();
  let upSet = new Set(state.ups);
  if (state.wagers > 0) upSet.add('coin'); // flipped before the wager needed a Lucky Coin

  // ---- keeping the save safe ----
  // A phone can hand back an empty or unreadable save now and then. Starting a
  // new farm is fine, but writing it over the real one isn't, so: if storage
  // can't be read at the start, nothing is saved this visit; a save never
  // replaces a farm that's further along unless you said so (Start over, Load
  // save code, or answering the question); and a backup copy keeps the
  // furthest farm, which loads if the main save is missing.
  function parseSave(raw) {
    try { const s = JSON.parse(raw); return s && s.v === 1 && typeof s.hoots === 'number' ? s : null; } catch (e) { return null; }
  }
  const progress = s => (s.allTotal !== undefined ? s.allTotal : s.total) || 0;
  function load() {
    let main = null, bak = null;
    try { main = parseSave(localStorage.getItem(SAVE_KEY)); bak = parseSave(localStorage.getItem(BACKUP_KEY)); }
    catch (e) { readFailed = true; return null; } // private mode or storage trouble: play, but don't save over anything
    const s = main || bak;
    if (!s) return null;
    fromBackup = !main;
    const st = Object.assign(fresh(), s);
    st.casino = Object.assign(OwlCasino.blank(), st.casino);
    if (s.allTotal === undefined) { st.allTotal = s.total; quietCatchUp = true; }
    if (s.coach === undefined && (s.allTotal || s.total || 0) >= 50) st.coach = 4; // a farm from before the first-steps spotlight
    if (st.farmOn && !st.farms && st.maxMoons <= 9) st.farmOn = false; // it used to unlock at 1B, now 1T
    return st;
  }
  let allowSmaller = false, biggerAsked = false, lastBackup = 0;
  // A bigger farm turned up in storage (another tab, or one this visit couldn't
  // read at first). Ask once, between saves, never while the page is closing.
  function askBigger(stored) {
    biggerAsked = true;
    setTimeout(() => {
      if (document.hidden) { biggerAsked = false; return; }
      if (confirm(`This browser has a bigger farm saved: ${fmt(progress(stored))} hoots on every farm and ${(stored.ach || []).length} achievements.\n\nOK loads that farm. Cancel keeps the one on screen (the bigger one stays in the backup copy, in the menu).`)) location.reload();
      else { allowSmaller = true; save(); }
    }, 0);
  }
  // Hoots earned since the last tick. Called every frame and before every
  // save, so time in a background tab is never lost.
  let lastTick = performance.now();
  function settle() {
    const now = performance.now(), real = Math.min(OFFLINE_CAP, Math.max(0, (now - lastTick) / 1000));
    lastTick = now;
    if (real > 0) {
      atHome(() => { earn(hps() * real); const m = mps() * real; state.mice += m; state.miceAll += m; });
      if (mainFarm) { // a visit waits while the page is hidden or a card is open
        const v = document.hidden || modalOpen() ? 0 : Math.min(real, 1);
        state.visit.t += v;
        earn(hps() * v);
      }
    }
    return real;
  }
  function save() {
    settle();
    state.lastSave = Date.now();
    state.ups = [...upSet];
    const main = mainFarm || state; // a visit is saved inside your real farm
    if (mainFarm) { main.lastSave = state.lastSave; main.ups = [...mainUps]; main.strange.visit = state; }
    if (readFailed) return; // couldn't read the saved farm at the start: never write over it
    let stored, bak;
    try { stored = parseSave(localStorage.getItem(SAVE_KEY)); bak = parseSave(localStorage.getItem(BACKUP_KEY)); }
    catch (e) { return; } // can't read it now: don't write blind
    if (stored && progress(stored) > progress(main) * 1.05 + 1000) {
      if (!allowSmaller) { if (!biggerAsked) askBigger(stored); return; }
      // replacing a bigger farm on purpose: the backup keeps the biggest
      if (!bak || progress(stored) > progress(bak)) { try { localStorage.setItem(BACKUP_KEY, JSON.stringify(stored)); bak = stored; } catch (e) { /* full */ } }
    }
    allowSmaller = false;
    const json = JSON.stringify(main);
    try { localStorage.setItem(SAVE_KEY, json); } catch (e) { /* storage full or blocked */ }
    if (Date.now() - lastBackup > 60000 && (!bak || progress(main) >= progress(bak))) {
      try { localStorage.setItem(BACKUP_KEY, json); lastBackup = Date.now(); } catch (e) { /* full */ }
    }
  }
  // Ask the browser to keep this site's storage when the phone runs low on space.
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {}); } catch (e) { /* not offered */ }

  // ---- numbers --------------------------------------------------------------
  const UNITS = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'oc', 'No', 'Dc', 'Ud', 'Dd', 'Td', 'Qad', 'Qid', 'Sxd', 'Spd', 'Ocd', 'Nod', 'Vg']; // a capital O looks like a zero: 181Oc
  function fmt(n, small) {
    if (!isFinite(n)) return '∞';
    if (n < 1000) return small && n < 100 && n % 1 ? n.toFixed(1) : Math.floor(n).toLocaleString();
    let i = 0;
    while (n >= 1000 && i < UNITS.length - 1) { n /= 1000; i++; }
    return (n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : n.toFixed(0)) + UNITS[i];
  }
  function fmtTime(sec) {
    sec = Math.floor(sec);
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return h ? `${h}h ${m}m` : m ? (s ? `${m}m ${s}s` : `${m}m`) : `${s}s`;
  }

  // ---- full moons -------------------------------------------------------------
  // The moon fills as this farm hoots, from one full moon to the next (each is
  // 10x the last). A full moon gives +5% hoots on this farm, a journal line,
  // and two of them unlock something new.
  const MOON_FIRST = 1e3; // and each full moon gives moonBonus()
  const MOON_HUNT = 3, MOON_FARM = 9; // the 4th full moon (1M hoots) and the 10th (1T)
  const moonNeed = k => MOON_FIRST * Math.pow(10, k);
  const MOON_STORY = [
    'The first full moon over the farm. Somewhere in the barn, a small voice hoots back.',
    'Word travels fast among owls. Mostly because they shout it.',
    'The farmer bought earplugs. The owls took this as a compliment.',
    'All this hooting makes an owl hungry. Time to send some of the flock out hunting.',
    'Owls from three counties fly in to see what the noise is about.',
    'The moon seems to lean a little closer to listen.',
    'Sheep in the next valley have stopped sleeping. Nobody minds.',
    "Astronomers report that the moon is 'slightly hooting'.",
    'The Parliament of Owls passes a motion for more hooting. Carried unanimously.',
    'Other farms are calling. The flock could start again somewhere new and bring its golden feathers along.',
    'The hooting can be heard from orbit. Satellites wobble politely.',
    'Other moons are getting jealous.',
    'The moon is listening now. All it would take is one great hoot.',
  ];
  const MOON_LATE = 'Another full moon. The owls hoot it a welcome.';
  const moonUnlock = k => k === MOON_HUNT ? 'Hunting' : k === MOON_FARM ? 'A new farm' : k === 12 ? 'The Great Hoot' : null;
  function moonProgress() {
    if (mainFarm) return goalShare(); // on a strange farm the moon fills as you near the goal
    const a = state.moons ? moonNeed(state.moons - 1) : 0, b = moonNeed(state.moons);
    return Math.max(0, Math.min(1, (state.total - a) / (b - a)));
  }

  // ---- moon wishes --------------------------------------------------------------
  // From the 30th full moon on, each one you've never reached before (on any
  // farm) gives a wish: pick one of three, kept on every farm. By then a farm's
  // own growth is so slow that each moon took about four times as long as the
  // last; most wishes are worth about double, which makes that about twice.
  // text says what the wish comes to at level l.
  const WISH_FROM = 30;
  const TIMES = ['', 'twice', 'three times'];
  const JAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="lid" d="M7.5 3h9v2.8h-9z"/><path class="glass" d="M8 5.8v1.4C6.2 8 5 9.3 5 11.2V18.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5v-7.3C19 9.3 17.8 8 16 7.2V5.8"/><path class="bolt" d="M13 9.5l-4 5h2.6L10.8 18.7l4.4-5.6h-2.7z"/></svg>';
  const VOICE_X = [1, 8, 20];
  const WISHES = [
    { id: 'jar', name: 'Storm jar', icon: JAR_SVG, max: 3, text: l => l === 1
      ? 'When you catch a tap storm, it waits in a jar. Tap the jar to let it out when you like, and it lasts half as long again.'
      : `The jar holds ${l} tap storms, and they last ${l === 2 ? 'twice' : '2½ times'} as long.` },
    { id: 'help', name: 'Helping wings', icon: '🪶', max: 3, text: l => `The flock taps the big owl for you, ${l * 3} times a second.` },
    { id: 'voice', name: 'Strong voice', icon: '📣', max: 2, text: l => `Taps hoot ×${VOICE_X[l]} whenever there's no tap storm.` },
    { id: 'long', name: 'Long storms', icon: '⏳', max: 2, text: l => `Tap storms last ${TIMES[l]} as long.` },
    { id: 'stormy', name: 'Stormy weather', icon: '⚡', max: 2, text: l => `Golden owls bring tap storms ${TIMES[l]} as often.` },
    { id: 'feast', name: 'Finer feasts', icon: '🥧', max: 2, text: l => `Feasts hoot ×${3 * (l + 1)} instead of ×3.` },
    { id: 'frenzy', name: 'Wilder frenzies', icon: '🎉', max: 2, text: l => `Hoot frenzies are ${TIMES[l]} as strong.` },
    { id: 'thrift', name: 'Thrifty owls', icon: '🏷️', max: 3, text: l => `The flock, the farm and upgrades cost ${Math.pow(1000, l).toLocaleString()} times less.` },
    { id: 'flock', name: 'Louder everything', icon: '🦉', max: Infinity, text: l => `All hoots ×${fmt(Math.pow(2, l))}.` },
  ];
  // How many times you've wished for it. Never on a visit to a strange farm.
  const wish = id => mainFarm ? 0 : state.wishes.reduce((a, w) => a + (w === id), 0);
  const thrift = () => Math.pow(1000, wish('thrift'));
  const wishesEarned = () => state.ended ? Math.max(0, state.maxMoons - WISH_FROM + 1) : 0;
  const wishesLeft = () => mainFarm ? 0 : Math.max(0, wishesEarned() - state.wishes.length);
  // The three on offer are drawn once and saved, so a reload doesn't draw again.
  // The first three are the ones that make a storm less a matter of luck.
  function wishOffer() {
    if (!wishesLeft()) return [];
    const open = WISHES.filter(w => wish(w.id) < w.max).map(w => w.id);
    if (!state.wishOffer.length || state.wishOffer.some(id => !open.includes(id))) {
      const pool = state.wishes.length ? open : ['jar', 'help', 'voice'];
      state.wishOffer = pool.map(id => [Math.random(), id]).sort((a, b) => a[0] - b[0]).slice(0, 3).map(x => x[1]);
    }
    return state.wishOffer.map(id => WISHES.find(w => w.id === id));
  }

  // ---- hunting: mice and what they buy ------------------------------------------
  // Owls sent hunting don't hoot, but they bring back mice, and mice buy
  // things hoots can't. All of it is for this farm only.
  const HUNT_STEPS = [0, 0.1, 0.25, 0.5];
  const MPROJ = [
    { id: 'm0', name: 'Full bellies', cost: 30, mult: 1.5, desc: 'All hoots ×1.5.', story: 'Fed owls hoot louder. Everyone knows this.' },
    { id: 'm1', name: 'Owlet school', cost: 80, prod: 'owlet', pmult: 4, desc: 'Owlets hoot ×4.', story: 'The owlets learn their first proper hoot. It is mostly a squeak.' },
    { id: 'm2', name: 'Barn cat treaty', cost: 200, miceX: 2, desc: 'Mice come in twice as fast.', story: 'The barn cats agree to stay indoors after dark. Nobody asks what the owls offered them.' },
    { id: 'm3', name: 'Midnight banquet', cost: 500, mult: 2, desc: 'All hoots ×2.', story: 'Long tables in the hayloft. The owls dress for dinner.' },
    { id: 'm6', name: 'Dinner bell', cost: 750, bell: true, desc: 'Golden owls can ring for a feast by themselves: tick tap storm or frenzy under Hunting.', story: 'A small brass bell hangs in the barn. The owls hear it from three fields away.' },
    { id: 'm4', name: 'Night school', cost: 1500, drain: 0.5, desc: 'Tap streaks drain half as fast.', story: 'The big owl practises every night. Its hoots come quicker now.' },
    { id: 'm15', name: 'The shopping mouse', cost: 2500, shopper: true, desc: 'Can do your shopping: tick the box under Flock & farm.', story: 'She has a tiny basket and expensive taste.' },
    { id: 'm5', name: 'The Great Feast', cost: 5000, mult: 3, desc: 'All hoots ×3.', story: 'They will sing of this feast for generations. Loudly. At three in the morning.' },
    { id: 'm7', name: 'Second helpings', cost: 10000, feastX: 2, desc: 'Feasts last twice as long.', story: 'Nobody asked for seconds. Everybody took them.' },
    { id: 'm8', name: 'Packed lunches', cost: 20000, lunch: 0.5, desc: 'Owls out hunting hoot too, half as loud.', story: 'Each hunter gets a small paper bag. They hoot with their beaks full.' },
    { id: 'm9', name: 'Carrot soup', cost: 35000, miceX: 3, desc: 'Mice come in three times as fast.', story: 'Good for the eyes. The mice find out too late.' },
    { id: 'm10', name: 'A bigger pantry', cost: 60000, mult: 2, desc: 'All hoots ×2.', story: 'Shelves all the way up to the rafters. The ladder needs a ladder.' },
    { id: 'm11', name: 'Hot cocoa', cost: 100000, tapX: 5, desc: 'Every tap hoots ×5.', story: "For the big owl's throat. Two marshmallows, or it sulks." },
    { id: 'm12', name: "Grandma Owl's cookbook", cost: 160000, thrift: 1.3, desc: 'Feasts go up in price more slowly.', story: 'One pot feeds the whole barn. The secret is gravy.' },
    { id: 'm13', name: 'Harvest supper', cost: 250000, mult: 3, desc: 'All hoots ×3.', story: 'Every farm in the valley brings a dish. Every dish is mouse.' },
    { id: 'm14', name: 'The hundredth course', cost: 400000, mult: 5, desc: 'All hoots ×5.', story: 'It is a very small mint. The whole flock hoots for joy, then has a lie down.' },
  ];
  // What the projects you've bought come to, for one kind of effect.
  const mprojX = key => MPROJ.reduce((a, m) => m[key] && hasM(m.id) ? a * m[key] : a, 1);
  const feastX = () => 3 * (1 + wish('feast')); // for feastSecs() seconds (longer with the Mouser)
  const feastCost = () => Math.ceil(20 * Math.pow(hasM('m12') ? 1.3 : 1.6, state.feasts));

  // ---- a new farm: golden feathers ----------------------------------------------
  // Feathers come from every hoot on every farm (10 at 1T, 20 at 8T, 100 at
  // 1Qa). Moving to a new farm starts over but keeps them: +10% hoots each.
  // It unlocks at the 10th full moon (1T hoots), so the first move about
  // doubles your hooting.
  const FEATHER_BONUS = 0.1, FEATHER_BASE = 1e12;
  const featherTotal = all => Math.floor(10 * Math.cbrt(Math.max(0, all) / FEATHER_BASE));
  const feathersPending = () => Math.max(0, featherTotal(state.allTotal) - state.feathers);
  const hootsForFeathers = f => FEATHER_BASE * Math.pow(f / 10, 3);

  // ---- tap streak -----------------------------------------------------------------
  // Fast taps fill a meter round the big owl: ×1.5, ×2, then ×3 per tap.
  // Stop tapping and it drains.
  const STREAK_ADD = 0.07, STREAK_HOLD = 0.35, STREAK_DRAIN = 0.4;
  const STREAK_LEVELS = [[0.85, 3], [0.55, 2], [0.25, 1.5]];
  let streak = 0, lastTapAt = -9;
  function streakMult(s = streak) { for (const [k, m] of STREAK_LEVELS) if (s >= k) return m === 3 && perk('bigowl') ? 5 : m; return 1; }
  const tapLog = []; // [ms, hoots] for the last two seconds of taps
  function tapRate() {
    const now = performance.now();
    while (tapLog.length && now - tapLog[0][0] > 2000) tapLog.shift();
    return tapLog.reduce((a, t) => a + t[1], 0) / 2;
  }

  // ---- achievements: +1% hoots each, on every farm ----------------------------------
  const ACH_BONUS = 0.01, ACH = [];
  const achAdd = (id, name, desc, test) => ACH.push({ id, name, desc, test });
  [[100, 'Hoot hoot'], [1e4, 'Loud neighbours'], [1e6, 'Millionhoot'], [1e9, 'Billionhoot'], [1e12, 'Trillionhoot'], [1e15, 'Too many hoots']]
    .forEach(([n, name]) => achAdd(`h${n}`, name, `Hoot ${fmt(n)} hoots in all.`, () => state.allTotal >= n));
  FLOCK.forEach(p => {
    const lc = p.plural.toLowerCase();
    achAdd(`o50${p.id}`, `Fifty ${lc}`, `Have 50 ${lc} on one farm.`, () => owned(p) >= 50);
    achAdd(`o100${p.id}`, `A hundred ${lc}`, `Have 100 ${lc} on one farm.`, () => owned(p) >= 100);
    if (p.late) ACH.slice(-2).forEach(a => { a.late = true; });
  });
  [[100, 'Tap tap'], [1000, 'Sore finger'], [1e4, 'Woodpecker']]
    .forEach(([n, name]) => achAdd(`t${n}`, name, `Tap the owl ${n.toLocaleString()} times.`, () => state.clicks >= n));
  achAdd('s2', 'Warming up', 'Reach a ×2 tap streak.', () => state.bestStreak >= 2);
  achAdd('s3', 'On a roll', 'Reach a ×3 tap streak.', () => state.bestStreak >= 3);
  [[1, 'Golden!'], [10, 'Gold rush'], [50, 'Owl of fortune']]
    .forEach(([n, name]) => achAdd(`g${n}`, name, n === 1 ? 'Catch a golden owl.' : `Catch ${n} golden owls.`, () => state.golden >= n));
  achAdd('w1', "Beginner's luck", 'Win a wager.', () => state.wagersWon >= 1);
  achAdd('w5', 'Hot coin', 'Win 5 wagers in a row.', () => state.wagerBestStreak >= 5);
  achAdd('wbig', 'High roller', 'Win a wager of 1M hoots or more.', () => state.wagerBest >= 1e6);
  [[3, 'Moonstruck'], [6, 'Over the moon'], [9, 'Moon dance'], [12, 'Lunatic']]
    .forEach(([n, name]) => achAdd(`moon${n}`, name, `See ${n} full moons on one farm.`, () => state.moons >= n));
  achAdd('mice1', 'Dinner time', 'Spend mice on something.', () => state.mproj.length >= 1 || state.feasts >= 1);
  achAdd('miceall', 'Well fed', 'Buy seven mouse projects on one farm.', () => state.mproj.length >= 7);
  achAdd('feast10', 'Feast mode', 'Hold 10 feasts on one farm.', () => state.feasts >= 10);
  achAdd('u25', 'Tinkerer', 'Own 25 upgrades at once.', () => upSet.size >= 25);
  achAdd('u50', 'Fully upgraded', 'Own 50 upgrades at once.', () => upSet.size >= 50);
  achAdd('farm1', 'Pastures new', 'Move to a new farm.', () => state.farms >= 1);
  achAdd('farm5', 'Owl nomad', 'Move to a new farm 5 times.', () => state.farms >= 5);
  achAdd('cat1', 'Shoo!', 'Shoo away a barn cat.', () => state.catsShooed >= 1);
  achAdd('cat25', 'Cat herder', 'Shoo away 25 barn cats.', () => state.catsShooed >= 25);
  achAdd('end', 'The Great Hoot', 'Wake the moon.', () => state.ended);
  const beaten = () => STRANGE.reduce((a, f) => a + lvBeat(f.id), 0);
  achAdd('strange1', 'A strange night', 'Beat a strange farm.', () => beaten() >= 1);
  achAdd('strange5', 'Charmed', 'Win all five charms.', () => STRANGE.every(f => lvBeat(f.id) >= 1));
  achAdd('strange15', 'Stranger than owls', 'Beat every strange farm at every level.', () => STRANGE.every(f => lvBeat(f.id) >= 3));
  achAdd('casHouse', 'The house always hoots', 'Save the casino from the mole.', () => state.casino.ends.house >= 1);
  achAdd('casPolice', 'Double feather agent', 'Double-cross the casino.', () => state.casino.ends.police >= 1);
  achAdd('casBJ', 'Twenty-hoot', 'Be dealt a blackjack.', () => state.casino.naturals >= 1);
  achAdd('mice15', 'Fifteen courses', 'Buy 15 mouse projects on one farm.', () => state.mproj.length >= 15);
  ACH.slice(-7).forEach(a => { a.late = true; });
  // Partied: the all-achievements party has happened, so its replay button
  // stays even after the late flock adds new achievements. A save that had
  // every achievement before those existed counts too.
  if (!state.partied && ACH.every(a => a.late || state.ach.includes(a.id))) state.partied = true;

  // ---- the star chart: goals once the moon is awake ----------------------------------
  // Five constellations of five stars. Each star is a goal; once it's met the star
  // lights up in the sky for good (on every farm): ×1.2 hoots each. A whole
  // constellation adds a perk, and all 25 wake the sky owl for ×3 more.
  // `at` is where it sits in the sky (a share of the field), `pts` its shape.
  const STAR_X = 1.2, SKY_ALL_X = 3, STARS_ALL = 25;
  const SKY = [
    { id: 'mouser', name: 'The Mouser', perk: 'Mice come in three times as fast, and a feast lasts two minutes.',
      at: [0.03, 0.1], pts: [[0, 0.7], [0.28, 0.35], [0.55, 0.55], [0.8, 0.1], [1, 0.6]], lines: [[0, 1], [1, 2], [2, 3], [2, 4], [3, 4]],
      stars: [
        { id: 'k1', desc: 'Shoo 150 barn cats.', cur: () => state.catsShooed, need: 150 },
        { id: 'k5', desc: 'Hold a feast during a hoot frenzy.', cur: () => state.feastFrenzy ? 1 : 0, need: 1, flag: true },
        { id: 'k2', desc: 'Hold 15 feasts on one farm.', cur: () => state.feasts, need: 15 },
        { id: 'k3', desc: 'Shoo 10 barn cats in a row, without one reaching the flock.', cur: () => state.catRunBest, need: 10 },
        { id: 'k4', desc: 'Bring home 50,000 mice.', cur: () => state.miceAll, need: 5e4 },
      ] },
    { id: 'golden', name: 'The Golden Owl', perk: 'Golden owls fly by twice as often.',
      at: [0.03, 0.33], pts: [[0.5, 0], [0.15, 0.4], [0.85, 0.4], [0.3, 1], [0.7, 1]], lines: [[0, 1], [0, 2], [1, 3], [2, 4], [3, 4]],
      stars: [
        { id: 'g1', desc: 'Catch 500 golden owls.', cur: () => state.golden, need: 500 },
        { id: 'g2', desc: 'Catch 5 golden owls within 10 minutes.', cur: () => state.goldBurstBest, need: 5 },
        { id: 'g3', desc: 'Tap 150 times in one tap storm.', cur: () => state.stormTapsBest, need: 150 },
        { id: 'g4', desc: 'Catch 1,000 golden owls.', cur: () => state.golden, need: 1000 },
        { id: 'g5', desc: 'Get a gift of 1Sp hoots from one golden owl.', cur: () => state.giftBest, need: 1e24, big: true },
      ] },
    { id: 'coin', name: 'The Coin', perk: "Owl-face odds go up 5 points, to as much as 65%.",
      at: [0.79, 0.3], pts: [[0.5, 0], [0.95, 0.3], [0.8, 0.9], [0.2, 0.9], [0.05, 0.3]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0]],
      stars: [
        { id: 'w1', desc: 'Flip the coin 500 times.', cur: () => state.wagers, need: 500 },
        { id: 'w3', desc: 'Win 3 all-in wagers in a row.', cur: () => state.allInBest, need: 3 },
        { id: 'w2', desc: 'Win 300 wagers.', cur: () => state.wagersWon, need: 300 },
        { id: 'w4', desc: 'Win a wager of 1Sp hoots.', cur: () => state.wagerBest, need: 1e24, big: true },
        { id: 'w5', desc: 'Be 1oc hoots ahead on wagers.', cur: () => Math.max(0, state.wagerNet), need: 1e27, big: true },
      ] },
    { id: 'bigowl', name: 'The Big Owl', perk: 'The top tap streak hoots ×5 instead of ×3.',
      at: [0.03, 0.56], pts: [[0.1, 0], [0.9, 0], [0.5, 0.45], [0.2, 1], [0.8, 1]], lines: [[0, 2], [1, 2], [2, 3], [2, 4], [3, 4]],
      stars: [
        { id: 't1', desc: 'Tap the owl 60,000 times.', cur: () => state.clicks, need: 6e4 },
        { id: 't2', desc: 'Keep a ×3 tap streak going for a whole minute.', cur: () => state.s3Best, need: 60, secs: true },
        { id: 't3', desc: 'Tap 500 times in one hoot frenzy.', cur: () => state.frenzyTapsBest, need: 500 },
        { id: 't4', desc: 'Hoot 1Sx with a single tap.', cur: () => state.tapBest, need: 1e21, big: true },
        { id: 't5', desc: 'Tap the owl 100,000 times.', cur: () => state.clicks, need: 1e5 },
      ] },
    { id: 'wander', name: 'The Wanderer', perk: 'Every full moon gives +10% hoots instead of +5%.',
      at: [0.79, 0.53], pts: [[0, 0.8], [0.3, 0.55], [0.5, 0.75], [0.75, 0.3], [1, 0]], lines: [[0, 1], [1, 2], [2, 3], [3, 4]],
      stars: [
        { id: 'f1', desc: 'Move to a new farm 15 times.', cur: () => state.farms, need: 15 },
        { id: 'f2', desc: 'See 21 full moons on one farm.', cur: () => state.maxMoons, need: 21 },
        { id: 'f3', desc: 'Gather 100,000 golden feathers.', cur: () => state.feathers, need: 1e5 },
        { id: 'f4', desc: 'See 25 full moons on one farm.', cur: () => state.maxMoons, need: 25 },
        { id: 'f5', desc: 'Hoot 1oc hoots in all.', cur: () => state.allTotal, need: 1e27, big: true },
      ] },
  ];
  SKY.forEach(k => k.stars.forEach(s => { s.k = k; }));
  const SKY_STARS = SKY.flatMap(k => k.stars);
  const skyOpen = () => !!state.ended; // the chart opens when the moon wakes
  const lit = id => state.stars.includes(id);
  const skyDone = k => k.stars.every(s => lit(s.id));
  const perk = id => skyDone(SKY.find(k => k.id === id));
  const allLit = () => state.stars.length >= STARS_ALL;
  const skyMult = () => Math.pow(STAR_X, state.stars.length) * (allLit() ? SKY_ALL_X : 1);
  const feastSecs = () => (perk('mouser') ? 120 : 60) * mprojX('feastX');
  const moonBonus = () => perk('wander') ? 0.1 : 0.05;
  const starShare = s => s.flag ? (s.cur() ? 1 : 0) : Math.max(0, Math.min(1, s.cur() / s.need));
  function starNums(s) {
    if (lit(s.id)) return 'lit';
    if (s.flag) return 'not yet';
    const v = Math.min(s.cur(), s.need);
    if (s.secs) return `${Math.floor(v)}s of ${s.need}s`;
    if (s.big) return `${fmt(v)} of ${fmt(s.need)}`;
    return `${Math.floor(v).toLocaleString()} of ${s.need.toLocaleString()}`;
  }

  // ---- strange farms: short visits with odd rules ------------------------------------
  // They open at 100,000 golden feathers. A visit starts from nothing with none of
  // your bonuses, breaks one rule, and is won by reaching a goal. Your real farm
  // hoots on meanwhile. Each has three levels; beating one wins (or strengthens)
  // its charm, and you wear up to three charms on your real farm.
  const STRANGE_AT = 1e5, WORN_MAX = 3;
  const STRANGE = [
    { id: 'quiet', name: 'The Quiet Farm', rule: "The flock won't hoot here. Every owl makes your taps louder instead.",
      sky: ['#0b0720', '#1d1440', '#2a2050'], ground: ['#17142e', '#201c40'],
      lv: [{ goal: 1e9, need: 1 }, { goal: 3e9, need: 1.5, more: 'Only taps at a ×1.5 streak or better count.' }, { goal: 5e9, need: 2, more: 'Only taps at a ×2 streak or better count.' }],
      charm: { id: 'voice', name: 'Big Voice', icon: '📣', x: [3, 6, 10], text: x => `Your taps hoot ×${x}.` } },
    { id: 'owlets', name: 'Owlet Farm', rule: 'Only owlets live here, and they keep each other hooting: the more you have, the louder each one is. But they nod off unless you tap the owl.',
      sky: ['#1a0a24', '#4a1f45', '#7a3b52'], ground: ['#2a1a2c', '#3a2438'],
      lv: [{ goal: 1e7, sleep: 40 }, { goal: 2e7, sleep: 25, more: 'They nod off faster.' }, { goal: 5e7, sleep: 15, more: 'They nod off in no time.' }],
      charm: { id: 'owlets', name: 'Owlet Chorus', icon: '🐣', x: [1, 2, 3], text: x => `Every owlet makes Moon Choirs ${x}% louder.` } },
    { id: 'night', name: 'The Short Night', rule: 'Reach the goal before the sun comes up. Golden owls are everywhere tonight.',
      sky: ['#060a16', '#0d1a33', '#12233a'], ground: ['#0f2219', '#163022'],
      lv: [{ goal: 8e7, secs: 600 }, { goal: 1.6e8, secs: 540 }, { goal: 2.5e8, secs: 480 }],
      charm: { id: 'nap', name: 'Night Shift', icon: '🌙', x: [3, 5, 8], text: x => `The flock hoots ×${x} once you haven't tapped for a minute, and while you're away.` } },
    { id: 'cats', name: 'Cat Country', rule: "Barn cats keep coming. Tap them to shoo them, or they'll scare off some of the flock for good.",
      sky: ['#170b06', '#43200f', '#7a4316'], ground: ['#241a0d', '#332613'],
      lv: [{ goal: 5e7, every: 16, creep: 7, lose: 0.12 }, { goal: 2e8, every: 11, creep: 5.5, lose: 0.16, more: 'More cats, and quicker.' }, { goal: 6e8, every: 9, creep: 4.5, lose: 0.2, more: 'Cats everywhere, and they hardly stop.' }],
      charm: { id: 'pairs', name: 'Golden Pair', icon: '✨', x: [1, 1.5, 2], text: x => `Golden owls come in pairs${x > 1 ? `, and their gifts are ×${x} as big` : ''}.` } },
    { id: 'coin', name: 'The Coin Farm', rule: 'Owls hoot at a tenth here, but the coin is kind. Have the goal in hand all at once.',
      sky: ['#07150f', '#12341f', '#2c5226'], ground: ['#14261a', '#1f3a22'],
      lv: [{ goal: 1e9, odds: 0.7 }, { goal: 1e10, odds: 0.66, more: 'The coin is a little less kind.' }, { goal: 3e10, odds: 0.62, more: 'The coin is hardly kind at all.' }],
      charm: { id: 'hot', name: 'Hot Coin', icon: '🔥', x: [60, 120, 200], text: x => `Each coin win in a row gives +${x}% hoots, up to 5 wins. It lasts 5 minutes from your last win, and a loss ends it.` } },
  ];
  const LAND_PACE = 5; // visits are short, so everything there hoots this much louder
  const HOT_MAX = 5, HOT_SECS = 300, IDLE_SECS = 60;
  const onLand = id => !!land && land.id === id;
  const landLv = () => land.lv[state.visit.lvl];
  const landOdds = () => onLand('coin') ? landLv().odds - 0.5 : 0;
  const lvBeat = id => (mainFarm || state).strange.lv[id] || 0;
  const landStars = id => { const n = lvBeat(id); return `<span class="land-stars" role="img" aria-label="${n} of 3 levels beaten">${'★'.repeat(n)}${'☆'.repeat(3 - n)}</span>`; };
  // The strength of a charm you're wearing at home, or 0. Never on a visit.
  const charm = id => {
    if (mainFarm || !state.strange.worn.includes(id)) return 0;
    const f = STRANGE.find(q => q.charm.id === id);
    return lvBeat(f.id) ? f.charm.x[lvBeat(f.id) - 1] : 0;
  };
  // Do something as if you were at home: `state` is the real farm while fn runs.
  function atHome(fn) {
    if (!mainFarm) return fn();
    const keep = [state, upSet, mainFarm, mainUps, land, buffs, flip, scaredUntil, lastHoot];
    state = mainFarm; upSet = mainUps; mainFarm = null; land = null; buffs = {}; flip = null; scaredUntil = 0; lastHoot = -1e9;
    try { return fn(); } finally { [state, upSet, mainFarm, mainUps, land, buffs, flip, scaredUntil, lastHoot] = keep; }
  }
  // Counts that light stars go on your real farm's tally too.
  function tally(key) { state[key]++; if (mainFarm) mainFarm[key]++; }
  let lastHoot = -1e9; // when you last tapped the owl (ms)
  const idleOn = () => charm('nap') > 0 && performance.now() - lastHoot > IDLE_SECS * 1000;
  const hotWins = () => charm('hot') && Date.now() < state.hotUntil ? state.hot : 0;
  const hotMult = () => 1 + hotWins() * charm('hot') / 100;
  const awakeX = () => onLand('owlets') ? 0.1 + 0.9 * state.visit.awake : 1;
  const goalHave = () => onLand('coin') ? shownHoots() : state.total; // the Coin Farm wants it in hand
  const goalShare = () => Math.max(0, Math.min(1, goalHave() / landLv().goal));

  // ---- the economy ----------------------------------------------------------
  const owned = p => state.owned[p.id] || 0;
  const ownOf = id => owned(FLOCK.find(p => p.id === id));
  const has = id => upSet.has(id);
  const hasM = id => state.mproj.includes(id);
  const totalOwned = () => FLOCK.reduce((a, p) => a + owned(p), 0);
  function prodMult(p) {
    let m = 1;
    for (let i = 0; i < TIERS.length; i++) if (has(`${p.id}${i}`)) m *= 2;
    for (const q of MPROJ) if (q.prod === p.id && hasM(q.id)) m *= q.pmult;
    if (p.id === 'choir') m *= 1 + charm('owlets') / 100 * ownOf('owlet');
    if (onLand('owlets')) m *= 1 + owned(p) * OWLET_PALS;
    if (onLand('coin')) m *= 0.1;
    return m;
  }
  const OWLET_PALS = 0.15; // on Owlet Farm, each owlet makes every owlet this much louder
  const growth = () => onLand('owlets') ? 1.08 : GROWTH;
  const feastOn = () => Date.now() < state.feastUntil;
  // Feasts add time rather than stacking the multiplier: each one adds a minute.
  const feastLeft = () => Math.ceil(Math.max(0, state.feastUntil - Date.now()) / 1000); // in seconds, like the frenzy and storm
  // Everything that multiplies all hoots: feathers, moons, achievements, mice.
  function globalMult() {
    let m = (1 + FEATHER_BONUS * state.feathers) * (1 + moonBonus() * state.moons) * (1 + ACH_BONUS * state.ach.length);
    m *= mprojX('mult');
    if (feastOn()) m *= feastX();
    if (state.ended) m *= 2; // the moon is awake
    m *= skyMult(); // stars lit on the star chart
    m *= hotMult();
    m *= Math.pow(2, wish('flock'));
    if (state.casino.ends.house) m *= OwlCasino.HOUSE_X; // your share of the casino
    if (land) m *= LAND_PACE;
    if (idleOn()) m *= charm('nap');
    return m;
  }
  // the share still hooting (with Packed lunches the hunters count for half)
  const huntLoss = () => state.huntOn ? state.huntPct * mprojX('lunch') : 0;
  const huntKeep = () => 1 - huntLoss();
  const eachHps = p => p.hps * prodMult(p) * globalMult() * huntKeep();
  const baseHps = () => FLOCK.reduce((a, p) => a + owned(p) * eachHps(p), 0);
  const mps = () => state.huntOn ? state.huntPct * (0.5 + 0.1 * Math.sqrt(totalOwned())) * mprojX('miceX') * (perk('mouser') ? 3 : 1) : 0;
  // What the golden owls brought. A frenzy and a storm run side by side, each with its own clock.
  let buffs = {}; // frenzy, storm: { taps, mult, until: ms, label }
  const buffOn = k => !!buffs[k] && performance.now() < buffs[k].until;
  const buffX = k => buffOn(k) ? buffs[k].mult : 1;
  const hps = () => onLand('quiet') ? 0 : baseHps() * buffX('frenzy') * (scaredOn() ? 0.5 : 1) * awakeX();
  const QUIET_TAP = 0.4; // on the Quiet Farm a tap hoots this many seconds of the flock
  // what a rate of v hoots per second is worth here, in words
  const rateText = v => onLand('quiet') ? `${fmt(v * QUIET_TAP, true)} a tap` : `${fmt(v, true)}/s`;
  function clickPower(s = streak) {
    if (onLand('quiet') && streakMult(s) < landLv().need) return 0;
    let c = 1, pct = 0;
    for (const u of UPGRADES) if (u.art === 'click' && has(u.id)) { if (u.x2) c *= 2; pct += u.pct; }
    c = c * globalMult() + (onLand('quiet') ? baseHps() * QUIET_TAP : hps() * pct);
    c *= streakMult(s) * (charm('voice') || 1) * mprojX('tapX');
    return c * (buffOn('storm') ? buffX('storm') : VOICE_X[wish('voice')]);
  }
  function price(p, n) { // n more of p, each 15% dearer than the last
    const o = owned(p);
    const g = growth();
    return Math.ceil(p.base / thrift() * Math.pow(g, o) * (Math.pow(g, n) - 1) / (g - 1));
  }
  // buyN 0 is Max: as many as the hoots will pay for
  function maxBuy(p) {
    const g = growth(), unit = p.base / thrift() * Math.pow(g, owned(p));
    if (state.hoots < price(p, 1)) return 0;
    let n = Math.max(1, Math.floor(Math.log(1 + state.hoots * (g - 1) / unit) / Math.log(g)));
    while (n > 1 && price(p, n) > state.hoots) n--;
    while (price(p, n + 1) <= state.hoots) n++;
    return n;
  }
  const buyCount = p => state.buyN || Math.max(1, maxBuy(p));
  const allowed = p => (!p.late || state.ended) && (!onLand('owlets') || p.id === 'owlet');
  const revealed = p => allowed(p) && (p === FLOCK[0] || owned(p) > 0 || state.total >= p.base / thrift() / 2);
  function earn(n) { state.hoots += n; state.total += n; state.allTotal += n; }

  // fromEl: the shop row bought from, so the new arrivals fly in from it
  function buy(p, fromEl, n = buyCount(p)) {
    if (!revealed(p)) return false;
    const cost = price(p, n);
    if (state.hoots < cost) return false;
    const before = hps(), had = owned(p);
    state.hoots -= cost;
    state.owned[p.id] = had + n;
    shopDirty = true;
    celebrateBuy(p, n, had, hps() - before, fromEl);
    save();
    return true;
  }
  function buyUpgrade(u, quiet) {
    if (has(u.id) || state.hoots < u.cost) return false;
    const before = hps(), tapBefore = clickPower(0);
    state.hoots -= u.cost;
    upSet.add(u.id);
    shopDirty = true;
    if (!quiet) {
      const gain = hps() - before, tapX = clickPower(0) / tapBefore;
      upgradeFx([u], gain, tapX);
      logHappening(`Upgrade: <b>${u.name}</b>. ${u.desc}${upEffect(gain, tapX)}`);
    }
    save();
    return true;
  }
  // Every upgrade you can afford, cheapest first (so Lucky Talons go in order).
  function buyAllUpgrades() {
    const before = hps(), tapBefore = clickPower(0), got = [];
    for (;;) {
      const u = UPGRADES.filter(x => !has(x.id) && x.unlocked() && state.hoots >= x.cost).sort((a, b) => a.cost - b.cost)[0];
      if (!u) break;
      buyUpgrade(u, true);
      got.push(u);
    }
    if (!got.length) return;
    const gain = hps() - before, tapX = clickPower(0) / tapBefore;
    upgradeFx(got, gain, tapX);
    if (got.length === 1) logHappening(`Upgrade: <b>${got[0].name}</b>. ${got[0].desc}${upEffect(gain, tapX)}`);
    else {
      const names = got.slice(0, 6).map(u => u.name).join(', ') + (got.length > 6 ? ` and ${got.length - 6} more` : '');
      toast(`Bought <b>${got.length} upgrades</b>: ${names}.${upEffect(gain, tapX)}`);
    }
  }
  // What an upgrade changed, for the messages: " (+1.2K/s hoots, taps ×2)"
  function upEffect(gain, tapX) {
    const bits = [];
    if (gain > 0) bits.push(`<b>+${fmt(gain, true)}/s</b> hoots`);
    if (tapX > 1.001) bits.push(`taps <b>×${tapX < 10 ? tapX.toFixed(1).replace(/\.0$/, '') : fmt(tapX)}</b>`);
    return bits.length ? ` (${bits.join(', ')})` : '';
  }
  // Which upgrades "Buy N" would get: cheapest first while the hoots last, the
  // same way buyAllUpgrades spends them (each Lucky Talon opens the next).
  function affordableUpgrades() {
    let left = state.hoots;
    const added = [];
    try {
      for (;;) {
        const u = UPGRADES.filter(x => !has(x.id) && x.unlocked() && left >= x.cost).sort((a, b) => a.cost - b.cost)[0];
        if (!u) break;
        left -= u.cost; upSet.add(u.id); added.push(u.id);
      }
    } finally { for (const id of added) upSet.delete(id); }
    return added;
  }

  // ---- the scene ------------------------------------------------------------
  const canvas = $('#field'), ctx = canvas.getContext('2d');
  let W = 0, H = 0;
  const owl = { x: 0, y: 0, r: 60, pulse: 0, look: 0, blink: 0, nextBlink: 2 };
  const pointer = { x: null, y: null };
  const parts = [], texts = [], rings = [], rockets = [];
  let stars = [], time = 0, golden = null, nextGolden = 60 + Math.random() * 60;
  const OWL_DEF = { r: 12, shape: 'owlet', color: '#b98552' };

  function resize() {
    const r = canvas.getBoundingClientRect(), d = DPR();
    W = r.width; H = r.height;
    canvas.width = Math.round(W * d); canvas.height = Math.round(H * d);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    owl.r = Math.max(36, Math.min(W * 0.2, H * 0.2));
    owl.x = W / 2;
    owl.y = Math.max(H * 0.56, 138 + owl.r * 1.2);
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    stars = Array.from({ length: Math.round(W * H / 5000) }, () => ({ x: rnd() * W, y: rnd() * H * 0.62, r: 0.4 + rnd() * 1.1, p: rnd() * 6.28 }));
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  const groundY = () => H * 0.82;
  const towerSlots = [0.08, 0.2, 0.32, 0.68, 0.8, 0.92];
  const towerLevel = n => n >= 100 ? 4 : n >= 50 ? 3 : n >= 25 ? 2 : n >= 10 ? 1 : 0;

  function drawParliament(c, x, y, s, t) { // three owls in a huddle
    const cols = ['#9db4d6', '#c9915e', '#a86b3c'];
    [[-1, 0.15], [1, 0.15], [0, -0.1]].forEach(([dx, dy], i) => {
      c.save(); c.translate(x + dx * 11 * s, y + dy * 12 * s); c.scale(s * 0.75, s * 0.75);
      drawEnemyShape(c, { r: 12, shape: 'owlet' }, 0, 0, Math.PI / 2, t * 0.3 + i, i, cols[i]);
      c.restore();
    });
  }
  // After the Great Hoot: snowy owls, shooting stars and the moon choir.
  const SNOWY = { r: 7, shape: 'nightowl', color: '#f1f5f9' };
  const CHOIR = ['#c4b5fd', '#f9a8d4', '#fde68a'].map(color => ({ r: 12, shape: 'owlet', color }));
  function drawShootingStar(c, x, y, size, t) { // a star with a tail down to the left
    const hx = x + size * 0.18, hy = y - size * 0.18, tx = x - size * 0.45, ty = y + size * 0.45;
    const g = c.createLinearGradient(hx, hy, tx, ty);
    g.addColorStop(0, 'rgba(254,240,138,0.9)'); g.addColorStop(1, 'rgba(254,240,138,0)');
    c.strokeStyle = g; c.lineCap = 'round';
    c.lineWidth = size * 0.16; c.beginPath(); c.moveTo(hx, hy); c.lineTo(tx, ty); c.stroke();
    c.save(); c.translate(hx, hy); c.rotate(Math.sin(t * 2) * 0.15);
    c.fillStyle = '#fde047'; c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 1;
    starPath(c, 0, 0, size * 0.24, 0); c.fill(); c.stroke(); // starPath is with the party, below
    c.restore();
  }
  function drawChoir(c, x, y, size, t) { // an owl singing in a crescent moon
    const R = size * 0.44;
    c.fillStyle = '#fef9c3';
    moonLitPath(c, x + size * 0.04, y, R, 0.3); c.fill();
    const k = size * 0.2 / 12;
    c.save(); c.translate(x - size * 0.06, y + size * 0.1); c.scale(k, k);
    drawEnemyShape(c, CHOIR[0], 0, 0, Math.PI / 2, t, 0, CHOIR[0].color);
    c.restore();
    c.fillStyle = '#f9a8d4'; c.font = `700 ${Math.round(size * 0.3)}px sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('♪', x - size * 0.3, y - size * 0.26 + Math.sin(t * 3) * size * 0.03);
  }
  // Any shop picture: a farm thing, an owl, or the parliament.
  function drawArt(c, p, x, y, size, t, level) {
    if (p.tower) { drawTower(c, p.tower, level, x, y, size, -Math.PI / 4, t, 0); return; }
    if (p.art === 'star') { drawShootingStar(c, x, y, size, t); return; }
    if (p.art === 'choir') { drawChoir(c, x, y, size, t); return; }
    if (p.art === 'snowy') {
      const k = size * 0.5 / (SNOWY.r * 2.1);
      c.save(); c.translate(x, y); c.scale(k, k);
      drawEnemyShape(c, SNOWY, 0, 0, Math.PI / 2, t, 0, SNOWY.color);
      c.restore(); return;
    }
    if (p.enemy === 'parliament') { drawParliament(c, x, y + size * 0.1, size / 44, t); return; }
    const def = ENEMIES[p.enemy], k = size * 0.42 / (def.r * (def.flying ? 2.1 : 1.6));
    c.save(); c.translate(x, y + (def.shape === 'hornedowl' ? def.r * 0.35 * k : def.r * 0.15 * k)); c.scale(k, k);
    drawEnemyShape(c, def, 0, 0, Math.PI / 2, t, 0, def.color);
    c.restore();
  }

  function drawSky() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    const [c0, c1, c2] = land ? landSky() : ['#060a16', '#0d1a33', '#12233a'];
    g.addColorStop(0, c0); g.addColorStop(0.6, c1); g.addColorStop(1, c2);
    ctx.fillStyle = g; ctx.fillRect(-12, -12, W + 24, H + 24); // a little extra for screen shake
    for (const s of stars) {
      ctx.globalAlpha = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(time * 1.3 + s.p));
      ctx.fillStyle = '#e2e8f0'; circle(ctx, s.x, s.y, s.r); ctx.fill();
    }
    ctx.globalAlpha = 1;
    drawMoon();
  }
  // A strange farm's own sky. The Short Night's turns to dawn as its time runs out.
  function landSky() {
    if (land.id !== 'night') return land.sky;
    const k = Math.pow(Math.max(0, state.visit.t / landLv().secs - 0.35) / 0.65, 1.5), dawn = [[62, 84, 140], [214, 122, 108], [253, 200, 120]];
    return land.sky.map((h, i) => `rgb(${[1, 3, 5].map((o, j) => { const a = parseInt(h.slice(o, o + 2), 16); return Math.round(a + (dawn[i][j] - a) * Math.min(1, k) * 0.85); }).join(',')})`);
  }
  function moonPos() {
    const mr = Math.max(16, Math.min(W, H) * 0.06);
    return { mx: W * 0.84, my: Math.max(H * 0.17, TICKER_H + mr + 12), mr };
  }
  const TICKER_H = 24; // the farm news bar along the top
  // The moon waxes from new to full as this farm hoots toward the next full moon.
  function drawMoon() {
    if (ending && ending.t >= 7) return; // the ending draws its own, rising moon
    const { mx, my, mr } = moonPos(), full = moonFlash > 0, f = full ? 1 : moonProgress();
    const glow = 0.06 + 0.22 * f + (full ? 0.35 * moonFlash / MOON_FLASH : 0);
    const mg = ctx.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * (3 + (full ? 2 * moonFlash / MOON_FLASH : 0)));
    mg.addColorStop(0, `rgba(254,249,195,${glow})`); mg.addColorStop(1, 'rgba(254,249,195,0)');
    ctx.fillStyle = mg; circle(ctx, mx, my, mr * 5); ctx.fill();
    ctx.fillStyle = '#1c2643'; circle(ctx, mx, my, mr); ctx.fill(); // the unlit part
    moonLitPath(ctx, mx, my, mr, f);
    ctx.save(); ctx.clip();
    ctx.fillStyle = '#fef9c3'; ctx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    ctx.fillStyle = 'rgba(203,213,225,0.35)';
    for (const [dx, dy, r] of [[-0.3, -0.2, 0.18], [0.25, 0.15, 0.13], [-0.05, 0.35, 0.1]]) { circle(ctx, mx + dx * mr, my + dy * mr, r * mr); ctx.fill(); }
    ctx.restore();
    // how full, as a thin ring, and what the next full moons bring
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(254,249,195,0.14)'; circle(ctx, mx, my, mr + 6); ctx.stroke();
    ctx.strokeStyle = 'rgba(253,224,71,0.85)';
    ctx.beginPath(); ctx.arc(mx, my, mr + 6, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
    if (wishesLeft()) { // a wish is waiting
      ctx.strokeStyle = `rgba(253,224,71,${0.35 + 0.3 * Math.sin(time * 4)})`;
      circle(ctx, mx, my, mr + 11 + 2 * Math.sin(time * 4)); ctx.stroke();
    }
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    if (state.ended && !ending) drawMoonFace(ctx, mx, my, mr, 1); // awake, after the ending
    if (ending) return;
    const label = land ? `Goal · ${Math.floor(f * 100)}%` : `Moon ${state.moons + 1} · ${Math.floor(f * 100)}%`;
    // what the next unlocking full moon brings ("when full" if it's this one)
    const at = land ? null : !state.huntOn ? [MOON_HUNT, 'hunting'] : !state.farmOn ? [MOON_FARM, 'a new farm'] : !state.endOn ? [MOON_END, 'a surprise'] : null;
    const next = !land && wishesLeft() ? 'tap to make a wish'
      : !land && state.ended && state.moons >= Math.max(state.maxMoons, WISH_FROM - 1) ? 'when full: a wish'
      : at && (at[0] === state.moons ? `when full: ${at[1]}` : `moon ${at[0] + 1}: ${at[1]}`);
    const w = Math.max(ctx.measureText(label).width, next ? ctx.measureText(next).width : 0);
    // centered under the moon, but kept inside the right edge on a narrow screen
    const tx = Math.min(mx, W - w / 2 - 4), y = my + mr + 12;
    ctx.fillStyle = 'rgba(226,232,240,0.7)'; ctx.fillText(label, tx, y);
    if (next) { ctx.fillStyle = 'rgba(253,224,71,0.65)'; ctx.fillText(next, tx, y + 14); }
  }
  // The lit part of a moon that is f full (0 new, 1 full), lit from the right.
  function moonLitPath(c, mx, my, mr, f) {
    c.beginPath();
    if (f >= 0.999) { c.arc(mx, my, mr, 0, Math.PI * 2); return; }
    c.arc(mx, my, mr, -Math.PI / 2, Math.PI / 2);
    const rx = mr * Math.abs(1 - 2 * f);
    if (f < 0.5) c.ellipse(mx, my, rx, mr, 0, Math.PI / 2, -Math.PI / 2, true);
    else c.ellipse(mx, my, rx, mr, 0, Math.PI / 2, Math.PI * 1.5, false);
    c.closePath();
  }
  function drawGround() {
    const gy = groundY();
    ctx.fillStyle = land ? land.ground[0] : '#0f2219';
    ctx.beginPath(); ctx.moveTo(0, gy + 6);
    for (let x = 0; x <= W; x += 24) ctx.lineTo(x, gy - 10 * Math.sin(x / W * Math.PI * 2.3 + 0.6) - 4);
    ctx.lineTo(W + 12, gy); ctx.lineTo(W + 12, H + 12); ctx.lineTo(-12, H + 12); ctx.lineTo(-12, gy); ctx.closePath(); ctx.fill();
    ctx.fillStyle = land ? land.ground[1] : '#163022';
    ctx.fillRect(-12, gy + 6, W + 24, H - gy + 12);
    ctx.strokeStyle = 'rgba(74,222,128,0.18)'; ctx.lineWidth = 1.2;
    for (let x = 6; x < W; x += 17) {
      const y = gy + 12 + (x * 7 % 13);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 2, y - 5); ctx.moveTo(x, y); ctx.lineTo(x + 2, y - 6); ctx.stroke();
    }
  }

  // The flock and the farm, drawn from what you own.
  function drawFarm() {
    const gy = groundY(), s = owl.r / 12;
    drawMeteors();
    // the moon choir stands in an arc over the moon (clear of its label
    // below), swaying and singing: one row of up to 7, then a second behind
    const nChoir = ending ? 0 : crowd(ownOf('choir'), 4, 14), gChoir = glowAmt('choir');
    if (nChoir) {
      const { mx, my, mr } = moonPos();
      ctx.fillStyle = '#f9a8d4'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(mr * 0.55)}px sans-serif`;
      for (let j = 0; j < Math.min(3, nChoir); j++) { // notes drift up and fade
        const k = (time * 0.3 + j / 3) % 1;
        ctx.globalAlpha = Math.sin(k * Math.PI) * 0.75 * (1 - fear); // too scared to sing
        ctx.fillText(j % 2 ? '♫' : '♪', mx + (j - 1) * mr * 1.3 + Math.sin(time + j) * 5, Math.max(TICKER_H + 10, my - mr * 1.2 - k * mr * 1.2));
      }
      ctx.globalAlpha = 1;
      for (let i = nChoir - 1; i >= 0; i--) {
        const row = i < 7 ? 0 : 1, inRow = row ? nChoir - 7 : Math.min(7, nChoir), j = row ? i - 7 : i;
        const a = Math.PI * (1.08 + 0.84 * (inRow > 1 ? j / (inRow - 1) : 0.5)) + Math.sin(time * 1.3 + i) * 0.03;
        // an ellipse, flattened when the moon sits close under the news bar (phones)
        const rx = mr * (row ? 1.95 : 1.5), ry = Math.min(rx, Math.max(mr * 1.1, (my - TICKER_H - 8) * (row ? 1 : 0.8)));
        ctx.globalAlpha = row ? 0.85 : 1;
        sprite(CHOIR[i % 3], mx + Math.cos(a) * rx + tremble(i), my + Math.sin(a) * ry - hop(gChoir, i) - Math.abs(Math.sin(time * 3 + i)) * 1.5, s * 0.07, Math.PI / 2, i, gChoir);
      }
      ctx.globalAlpha = 1;
    }
    // snowy owls glide across the top of the sky, the far ones smaller and dimmer
    const nSnowy = crowd(ownOf('snowy'), 6, 40), gSnowy = glowAmt('snowy');
    for (let i = nSnowy - 1; i >= 0; i--) {
      const d = i < 6 ? 1 : 0.4 + 0.45 * rnd(i, 20), dir = rnd(i, 24) < 0.5 ? 1 : -1;
      const u = (((rnd(i, 22) + dir * flyT * (0.015 + 0.02 * rnd(i, 21)) * d) % 1) + 1) % 1; // % keeps the sign
      const x = -40 + u * (W + 80), y = TICKER_H + H * (0.06 + 0.16 * rnd(i, 23)) + Math.sin(time * 0.8 + i) * 6 + Math.sin(time * 5 + i * 2) * 9 * fear;
      ctx.globalAlpha = 0.45 + 0.55 * d;
      sprite(SNOWY, x, y - hop(gSnowy, i), s * 0.13 * d, Math.PI / 2, i, gSnowy);
    }
    ctx.globalAlpha = 1;
    // searchlight beams first, behind everything
    const nSearch = owned(FLOCK[8]);
    if (nSearch) {
      const sx = W * towerSlots[5], sy = gy + (H - gy) * 0.35;
      for (let i = 0; i < Math.min(3, nSearch); i++) {
        const a = -Math.PI / 2 + Math.sin(time * 0.35 + i * 2.1) * 0.7, L = H * 1.1, wdt = 0.09;
        const g = ctx.createLinearGradient(sx, sy, sx + Math.cos(a) * L, sy + Math.sin(a) * L);
        g.addColorStop(0, 'rgba(236,252,203,0.22)'); g.addColorStop(1, 'rgba(236,252,203,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.cos(a - wdt) * L, sy + Math.sin(a - wdt) * L);
        ctx.lineTo(sx + Math.cos(a + wdt) * L, sy + Math.sin(a + wdt) * L);
        ctx.closePath(); ctx.fill();
      }
    }
    // night owls circle the sky: the first ten close, the rest a smaller,
    // dimmer flock further off
    const nNight = crowd(owned(FLOCK[2]), 10, 90), gNight = glowAmt('night');
    for (let i = nNight - 1; i >= 0; i--) {
      let a, rx, ry, cy, k, alpha = 1;
      if (i < 10) {
        a = flyT * (0.25 + (i % 3) * 0.05) + i * (Math.PI * 2 / Math.min(10, nNight));
        rx = W * (0.36 + (i % 2) * 0.06); ry = H * (0.16 + (i % 3) * 0.03); cy = H * 0.34; k = s * 0.15;
      } else {
        const d = rnd(i, 1), dir = rnd(i, 4) < 0.5 ? 1 : -1;
        a = dir * flyT * (0.12 + 0.2 * rnd(i, 2)) + rnd(i, 3) * 6.28;
        rx = W * (0.22 + 0.26 * rnd(i, 5)); ry = H * (0.06 + 0.12 * rnd(i, 6)); cy = H * (0.24 + 0.12 * rnd(i, 7));
        k = s * 0.15 * (0.4 + 0.4 * d); alpha = 0.45 + 0.45 * d;
        if (dir < 0) a = -a;
      }
      const x = W / 2 + Math.cos(a) * rx * (1 + 0.12 * fear) + Math.sin(time * 4.3 + i * 1.7) * 14 * fear;
      const y = cy + Math.sin(a) * ry * (1 + 0.25 * fear) + Math.sin(time * 5.1 + i * 2.3) * 12 * fear - hop(gNight, i) * 1.5;
      ctx.globalAlpha = alpha;
      sprite(ENEMIES.wisp, x, y, k, a + Math.PI / 2, i, gNight);
    }
    ctx.globalAlpha = 1;
    // parliaments and great horned owls sit along the hills, more and smaller
    // the more you have
    const hillX = i => i < 4 ? [0.05, 0.95, 0.2, 0.8][i] : rnd(i, 8) < 0.5 ? 0.02 + 0.27 * rnd(i, 9) : 0.71 + 0.27 * rnd(i, 9);
    const nPar = crowd(owned(FLOCK[9]), 3, 12), gPar = glowAmt('parliament');
    for (let i = nPar - 1; i >= 0; i--) {
      const f = flutter(W * (i < 3 ? [0.14, 0.86, 0.25][i] : hillX(i + 7)), i + 40), x = f.x, k = i < 3 ? 1 : 0.6 + 0.3 * rnd(i, 10);
      if (gPar) glowBlob(x, gy - f.up - 6 * s * 0.3, 14 * s * 0.2 * k, gPar);
      drawParliament(ctx, x, gy - 4 * s * 0.3 * k - f.up - hop(gPar, i), s * 0.2 * k, time + i);
    }
    const nHorn = crowd(owned(FLOCK[6]), 4, 22), gHorn = glowAmt('horned');
    for (let i = nHorn - 1; i >= 0; i--) {
      const f = flutter(W * hillX(i), i), x = f.x, k = s * 0.16 * (i < 4 ? 1 : 0.55 + 0.35 * rnd(i, 11));
      ctx.globalAlpha = i < 4 ? 1 : 0.85;
      sprite(ENEMIES.boss, x, gy - 2 - 12 * k - f.up - hop(gHorn, i), k, Math.atan2(owl.y - gy, owl.x - x), i, gHorn);
    }
    ctx.globalAlpha = 1;
    // farm things on the ground, one of each kind you own; they grow with how
    // many, and more copies crowd in behind
    const tSize = Math.max(26, Math.min(H * 0.11, W * 0.085));
    let slot = 0;
    for (const p of FLOCK) {
      if (!p.tower) continue;
      const i = slot++, n = owned(p);
      if (!n) continue;
      const x = W * towerSlots[i], y = gy + (H - gy) * 0.5, lvl = towerLevel(n), g = glowAmt(p.id);
      const pop = popT[p.id] !== undefined ? Math.max(0, 1 - (time - popT[p.id]) * 3) : 0;
      const extra = crowd(n, 1, 5) - 1;
      for (let j = extra; j >= 1; j--) {
        const side = j % 2 ? -1 : 1, step = Math.ceil(j / 2);
        ctx.globalAlpha = 0.8;
        drawTower(ctx, p.tower, lvl, x + side * step * tSize * 0.4, y - step * tSize * 0.2, tSize * 0.72, -Math.PI / 2 + Math.sin(time * 0.6 + i + j) * 0.9, time, 0);
      }
      ctx.globalAlpha = 1;
      if (g) glowBlob(x, y, tSize * 0.75, g);
      const sz = tSize * (1 + 0.3 * pop + 0.12 * g * Math.abs(Math.sin(time * 10)));
      drawTower(ctx, p.tower, lvl, x, y, sz, -Math.PI / 2 + Math.sin(time * 0.6 + i) * 0.9, time, 0);
      if (n > 1) {
        ctx.font = `700 ${Math.round(tSize * 0.28)}px -apple-system, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillStyle = 'rgba(226,232,240,0.7)';
        ctx.fillText(`×${n}`, x, y + tSize / 2 + 1);
      }
    }
    // fireflies drift over the grass (a soft halo instead of shadowBlur, which
    // is slow with lots of them)
    const nFly = Math.min(150, owned(FLOCK[5]) * 3);
    for (let i = 0; i < nFly; i++) {
      const x = (W * ((i * 0.618) % 1) + Math.sin(time * 0.4 + i) * 30 + W) % W;
      const y = gy - 20 - (i >= 30 ? rnd(i, 12) * H * 0.25 : 0) + Math.sin(time * 0.9 + i * 1.7) * 18;
      const a = 0.4 + 0.6 * Math.max(0, Math.sin(time * 2 + i * 2.3));
      ctx.fillStyle = '#fde047';
      ctx.globalAlpha = a * 0.25; circle(ctx, x, y, 4.5); ctx.fill();
      ctx.globalAlpha = a; circle(ctx, x, y, 1.6); ctx.fill();
    }
    ctx.globalAlpha = 1;
    drawHunt();
    // owlets waddle along the grass; past ten, more fill in further back,
    // drawn back to front
    const nOwlet = owletCount(), gOwl = glowAmt('owlet'), owlets = [];
    for (let i = 0; i < nOwlet; i++) {
      const o = owletBase(i), k = skit[i];
      o.i = i; o.lift = hop(gOwl, i);
      if (k) {
        o.x += k.dx; o.y += k.dy;
        o.lift += k.lift;
        if (k.face) o.dir = k.face;
        if (k.shiver) o.x += Math.sin(time * 55 + i * 2) * 1.2 * k.shiver;
      }
      owlets.push(o);
    }
    owlets.sort((a, b) => a.y - b.y);
    for (const o of owlets) sprite(ENEMIES.grunt, o.x, o.y - o.lift, o.k, o.dir > 0 ? 0 : Math.PI, o.i, gOwl);
  }
  // Where owlet i waddles when nothing's bothering it.
  const owletCount = () => crowd(owned(FLOCK[0]), 10, 120);
  function owletBase(i) {
    const gy = groundY(), s = owl.r / 12;
    let ph, sp, span, y, k;
    if (i < 10) { ph = i * 1.9; sp = 0.18; span = W * 0.42; y = gy + (H - gy) * (0.18 + (i % 3) * 0.12); k = s * 0.15; }
    else {
      const d = rnd(i, 13);
      ph = rnd(i, 14) * 6.28; sp = 0.1 + 0.16 * rnd(i, 15); span = W * (0.3 + 0.17 * rnd(i, 16));
      y = gy + (H - gy) * (0.04 + 0.5 * d); k = s * 0.15 * (0.55 + 0.45 * d);
    }
    return { x: W / 2 + Math.sin(time * sp + ph) * span, y, k, dir: Math.cos(time * sp + ph) };
  }
  // How many of something to draw: all of the first few, then more slowly.
  const crowd = (n, first, max) => n <= first ? n : Math.min(max, Math.round(first + Math.pow(n - first, 0.62)));
  // A steady random number for crowd member i.
  const rnd = (i, salt) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };
  // Upgrades make what they boost hop and glow for a moment.
  const glowT = {}, popT = {};
  const GLOW_SECS = 1.8;
  const glowAmt = key => Math.max(0, Math.max(glowT[key] || 0, glowT.all || 0) - time) / GLOW_SECS;
  const hop = (g, i) => g ? Math.abs(Math.sin(time * 12 + i * 0.7)) * 7 * g : 0;
  function glowBlob(x, y, r, g) {
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(250,204,21,${0.45 * g})`); gr.addColorStop(1, 'rgba(250,204,21,0)');
    ctx.fillStyle = gr; circle(ctx, x, y, r); ctx.fill();
  }
  function sprite(def, x, y, k, angle, i, g) {
    if (g) glowBlob(x, y, def.r * k * 2, g);
    ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
    drawEnemyShape(ctx, def, 0, 0, angle, time, i, def.color);
    ctx.restore();
  }

  // The big owl, perched on a stump, watching your pointer.
  function drawOwl(dt) {
    const gy = groundY(), s = owl.r / 12;
    // stump
    const sw = owl.r * 0.7, top = owl.y + owl.r * 0.95;
    ctx.fillStyle = '#5b3a22';
    roundRectPath(ctx, owl.x - sw / 2, top, sw, gy + 14 - top, 6); ctx.fill();
    ctx.fillStyle = '#7c4f2c';
    ctx.beginPath(); ctx.ellipse(owl.x, top, sw / 2, sw * 0.16, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(owl.x, top, sw * 0.3, sw * 0.09, 0, 0, Math.PI * 2); ctx.stroke();
    // glow behind
    const gr = ctx.createRadialGradient(owl.x, owl.y, owl.r * 0.5, owl.x, owl.y, owl.r * 2.2);
    gr.addColorStop(0, `rgba(253,224,71,${0.1 + owl.pulse * 0.15})`); gr.addColorStop(1, 'rgba(253,224,71,0)');
    ctx.fillStyle = gr; circle(ctx, owl.x, owl.y, owl.r * 2.2); ctx.fill();
    // where to look: the pointer, else a barn cat or a golden owl, else idly around
    let tx = pointer.x, ty = pointer.y;
    if (flip) { tx = flip.x; ty = flip.y; }
    else if (tx === null && cat) { tx = cat.x; ty = cat.y; }
    else if (tx === null && golden) { tx = golden.x; ty = golden.y; }
    const want = tx === null ? Math.sin(time * 0.5) * 1.2 + Math.PI / 2 : Math.atan2(ty - owl.y, tx - owl.x);
    let d = want - owl.look; d = Math.atan2(Math.sin(d), Math.cos(d));
    owl.look += d * Math.min(1, dt * 10);
    // blink now and then
    owl.nextBlink -= dt;
    if (owl.nextBlink <= 0) { owl.blink = 0.14; owl.nextBlink = 2.5 + Math.random() * 4; }
    if (owl.blink > 0) owl.blink -= dt;
    const p = owl.pulse;
    ctx.save();
    ctx.translate(owl.x + tremble(0), owl.y + owl.r * 0.06 * p);
    ctx.scale(s * (1 + 0.1 * p), s * (1 - 0.08 * p));
    drawEnemyShape(ctx, OWL_DEF, 0, 0, owl.look, time * 0.12, 0, OWL_DEF.color);
    if (owl.blink > 0) { // eyelids
      ctx.fillStyle = OWL_DEF.color;
      for (const sgn of [-1, 1]) { circle(ctx, sgn * 12 * 0.4, -12 * 0.2, 12 * 0.38); ctx.fill(); }
      ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 0.8;
      for (const sgn of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sgn * 12 * 0.4 - 3.5, -2.4); ctx.lineTo(sgn * 12 * 0.4 + 3.5, -2.4); ctx.stroke(); }
    }
    ctx.restore();
    owl.pulse = Math.max(0, owl.pulse - dt * 5);
  }

  // ---- effects --------------------------------------------------------------
  function burst(x, y, n, colors, speed = 140) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random() * 0.6);
      parts.push({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.4, max: 0.9, color: colors[i % colors.length], size: 1.5 + Math.random() * 1.5 });
    }
  }
  function feathers(x, y, n) {
    for (let i = 0; i < n; i++) {
      parts.push({ kind: 'feather', x, y, vx: (Math.random() - 0.5) * 120, vy: -60 - Math.random() * 80, life: 1.4 + Math.random() * 0.6, max: 2,
        color: Math.random() < 0.5 ? '#d6a575' : '#f5e6d3', size: 3 + Math.random() * 2.5, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 6 });
    }
  }
  function floatText(x, y, text, color, size = 18) { texts.push({ x, y, text, color, size, life: 1, max: 1 }); }
  // ---- buying: new arrivals fly in from the shop -------------------------------
  const MILESTONES = [10, 25, 50, 100];
  let shake = 0, moonFlash = 0;
  const MOON_FLASH = 1.8;
  const arrivals = [];
  // Where a new one of p settles on the farm.
  function homeOf(p) {
    const gy = groundY();
    if (p.tower) { const i = FLOCK.filter(q => q.tower).indexOf(p); return { x: W * towerSlots[i], y: gy + (H - gy) * 0.5 }; }
    if (p.id === 'owlet') return { x: W * (0.18 + Math.random() * 0.64), y: gy + (H - gy) * (0.2 + Math.random() * 0.25) };
    if (p.id === 'snowy' || p.id === 'star') return { x: W * (0.1 + Math.random() * 0.8), y: TICKER_H + H * (0.06 + Math.random() * 0.2) };
    if (p.id === 'choir') { const { mx, my, mr } = moonPos(); return { x: mx - mr * 2, y: my + mr }; }
    if (p.id === 'night') return { x: W * (0.15 + Math.random() * 0.7), y: H * (0.2 + Math.random() * 0.22) };
    const side = Math.random() < 0.5;
    return { x: W * (side ? 0.04 + Math.random() * 0.24 : 0.72 + Math.random() * 0.24), y: gy - 8 };
  }
  // Where the shop row is, pinned to the edge of the field nearest it
  // (the right on wide screens, the bottom on phones).
  function sourceOf(el) {
    if (!el) return { x: W + 30, y: H * 0.5 };
    const cr = canvas.getBoundingClientRect(), r = el.getBoundingClientRect();
    const x = r.left + 28 - cr.left, y = r.top + r.height / 2 - cr.top;
    return { x: Math.max(-30, Math.min(W + 30, x)), y: Math.max(-30, Math.min(H + 30, y)) };
  }
  function celebrateBuy(p, n, had, gain, fromEl) {
    const src = sourceOf(fromEl), home = homeOf(p), count = Math.min(n, 6);
    sfx.buy();
    for (let i = 0; i < count; i++) {
      const to = p.tower || i === 0 ? home : homeOf(p);
      arrivals.push({ p, x0: src.x, y0: src.y + (i % 3 - 1) * 8, x1: to.x, y1: to.y, t: -i * 0.09, dur: 0.75, x: src.x, y: src.y,
        text: i === 0 && gain > 0 ? `+${fmt(gain, true)}/s` : null });
    }
    flashRate();
    // milestones: 10, 25, 50, 100, then every 100
    const now = had + n;
    let ms = 0;
    for (const m of [...MILESTONES, ...TIERS.map(t => t.need)]) if (m > 1 && had < m && now >= m) ms = Math.max(ms, m);
    if (now >= 200 && Math.floor(now / 100) > Math.floor(had / 100)) ms = Math.floor(now / 100) * 100;
    if (ms) {
      shake = Math.max(shake, 7);
      glowT[p.id] = time + GLOW_SECS;
      setTimeout(() => {
        sfx.milestone();
        burst(home.x, home.y, 40, ['#facc15', '#fde68a', '#ffffff', '#f472b6'], 220);
        rings.push({ x: home.x, y: home.y, r0: 10, r1: Math.min(W, H) * 0.35, life: 0.8, max: 0.8, color: '#facc15' });
      }, 600);
      const tier = TIERS.find(t => t.need === ms), extra = [];
      if (tier) extra.push(`New upgrade: <b>${tier.name}</b>.`);
      if (p.tower && MILESTONES.includes(ms)) extra.push('They look fancier now.');
      extra.push(`Together they hoot <b>${rateText(owned(p) * eachHps(p))}</b>.`);
      toast(`<b>${ms.toLocaleString()} ${p.plural}!</b> ${extra.join(' ')}`);
    }
  }
  function updateArrivals(dt) {
    for (const a of arrivals) {
      a.t += dt;
      const k = Math.max(0, Math.min(1, a.t / a.dur)), e = 1 - Math.pow(1 - k, 2);
      const cx = (a.x0 + a.x1) / 2, cy = Math.min(a.y0, a.y1) - H * 0.22; // arc up and over
      a.x = (1 - e) * (1 - e) * a.x0 + 2 * (1 - e) * e * cx + e * e * a.x1;
      a.y = (1 - e) * (1 - e) * a.y0 + 2 * (1 - e) * e * cy + e * e * a.y1;
      if (a.t >= a.dur && !a.done) {
        a.done = true;
        burst(a.x1, a.y1, 10, SPARK_COLORS, 90);
        rings.push({ x: a.x1, y: a.y1, r0: 4, r1: 30, life: 0.35, max: 0.35, color: '#fde68a' });
        if (a.p.tower) { popT[a.p.id] = time; shake = Math.max(shake, 2.5); }
        if (a.text) floatText(a.x1, a.y1 - 26, a.text, '#86efac', 17);
        sfx.land(!!a.p.tower);
      }
    }
    for (let i = arrivals.length - 1; i >= 0; i--) if (arrivals[i].done) arrivals.splice(i, 1);
  }
  function drawArrivals() {
    const size = Math.max(26, owl.r * 0.55);
    for (const a of arrivals) {
      if (a.t < 0) continue;
      ctx.save();
      ctx.shadowColor = '#fde68a'; ctx.shadowBlur = 12;
      drawArt(ctx, a.p, a.x, a.y, size, time, a.p.tower ? towerLevel(owned(a.p)) : 0);
      ctx.restore();
    }
  }
  // An upgrade (or several): what it boosts hops and glows.
  function upgradeFx(list, gain, tapX) {
    sfx.upgrade(list.length);
    for (const u of list) {
      if (u.prod) glowT[u.prod] = time + GLOW_SECS;
      else if (u.art === 'click') owl.pulse = 1;
    }
    burst(owl.x, owl.y - owl.r * 0.4, 18 + 4 * Math.min(list.length, 8), ['#facc15', '#fde68a', '#ffffff']);
    rings.push({ x: owl.x, y: owl.y, r0: owl.r * 0.8, r1: owl.r * 1.8, life: 0.6, max: 0.6, color: '#fde68a' });
    if (gain > 0) { floatText(owl.x, owl.y - owl.r * 1.35, `+${fmt(gain, true)}/s`, '#86efac', 20); flashRate(); }
    if (tapX > 1.001) floatText(owl.x, owl.y - owl.r * 1.05, `taps ×${tapX < 10 ? tapX.toFixed(1).replace(/\.0$/, '') : fmt(tapX)}`, '#fde68a', 17);
    if (list.length > 2) shake = Math.max(shake, 4);
  }
  function flashRate() {
    const el = $('#hps');
    el.classList.remove('up'); void el.offsetWidth; el.classList.add('up');
  }

  function updateEffects(dt) {
    for (const q of parts) {
      q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.kind === 'feather') { q.vx *= 0.96; q.vy = Math.min(q.vy + 140 * dt, 40); q.rot += q.spin * dt; q.x += Math.sin(q.life * 5) * 20 * dt; }
      else { q.vx *= 0.93; q.vy *= 0.93; }
    }
    for (const t of texts) { t.life -= dt; t.y -= 46 * dt; }
    for (const r of rings) r.life -= dt;
    for (const arr of [parts, texts, rings]) {
      let j = 0;
      for (const v of arr) if (v.life > 0) arr[j++] = v;
      arr.length = j;
    }
    if (parts.length > 600) parts.splice(0, parts.length - 600);
  }
  function drawEffects() {
    for (const r of rings) {
      const k = 1 - r.life / r.max;
      ctx.globalAlpha = r.life / r.max;
      ctx.strokeStyle = r.color; ctx.lineWidth = 2;
      circle(ctx, r.x, r.y, r.r0 + (r.r1 - r.r0) * k); ctx.stroke();
    }
    for (const q of parts) {
      ctx.globalAlpha = Math.min(1, q.life / q.max * 1.6);
      ctx.fillStyle = q.color;
      if (q.kind === 'feather') {
        ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.rot);
        ctx.beginPath(); ctx.ellipse(0, 0, q.size, q.size * 0.38, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(120,80,40,0.6)'; ctx.lineWidth = 0.6;
        ctx.beginPath(); ctx.moveTo(-q.size, 0); ctx.lineTo(q.size, 0); ctx.stroke();
        ctx.restore();
      } else { circle(ctx, q.x, q.y, q.size); ctx.fill(); }
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const t of texts) {
      ctx.globalAlpha = Math.min(1, t.life / t.max * 2);
      ctx.font = `800 ${t.size}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(2,6,15,0.7)'; ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  // Shooting stars streak across the sky, more often the more you have.
  const meteors = [];
  let meteorT = 2;
  function updateMeteors(dt) {
    const n = ownOf('star');
    if (n && !ending) {
      meteorT -= dt;
      if (meteorT <= 0) {
        meteorT = Math.max(0.35, 6 / Math.sqrt(n)) * (0.5 + Math.random());
        const dir = Math.random() < 0.5 ? 1 : -1, sp = W * (0.7 + Math.random() * 0.5);
        meteors.push({ x: W * (0.1 + Math.random() * 0.8), y: TICKER_H + Math.random() * H * 0.3, vx: dir * sp, vy: sp * 0.45, life: 0.6 + Math.random() * 0.4 });
      }
    }
    for (const m of meteors) { m.life -= dt; m.x += m.vx * dt; m.y += m.vy * dt; }
    for (let i = meteors.length - 1; i >= 0; i--) if (meteors[i].life <= 0) meteors.splice(i, 1);
  }
  function drawMeteors() {
    ctx.lineCap = 'round';
    for (const m of meteors) {
      const a = Math.min(1, m.life / 0.3), tx = m.x - m.vx * 0.13, ty = m.y - m.vy * 0.13;
      const g = ctx.createLinearGradient(m.x, m.y, tx, ty);
      g.addColorStop(0, `rgba(254,249,195,${0.9 * a})`); g.addColorStop(1, 'rgba(254,249,195,0)');
      ctx.strokeStyle = g; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.globalAlpha = a; ctx.fillStyle = '#fffbea'; circle(ctx, m.x, m.y, 2.2); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  // Firework racks launch rockets now and then.
  let rocketT = 3;
  function updateRockets(dt) {
    const n = owned(FLOCK[7]);
    if (n) {
      rocketT -= dt;
      if (rocketT <= 0) {
        rocketT = Math.max(0.8, 7 / Math.sqrt(n)) * (0.6 + Math.random() * 0.8);
        const x = W * towerSlots[4], y = groundY() + (H - groundY()) * 0.4;
        rockets.push({ x, y, vx: (Math.random() - 0.5) * 120, vy: -(H * 0.9 + Math.random() * H * 0.4), fuse: 0.6 + Math.random() * 0.4, color: SPARK_COLORS[Math.floor(Math.random() * 4)] });
      }
    }
    for (const r of rockets) {
      r.fuse -= dt; r.x += r.vx * dt; r.y += r.vy * dt; r.vy += H * 0.9 * dt;
      parts.push({ kind: 'spark', x: r.x, y: r.y, vx: 0, vy: 20, life: 0.3, max: 0.3, color: '#fdba74', size: 1.2 });
      if (r.fuse <= 0) { burst(r.x, r.y, 26, [r.color, '#ffffff', r.color], 160); sfx.firework(); }
    }
    for (let i = rockets.length - 1; i >= 0; i--) if (rockets[i].fuse <= 0) rockets.splice(i, 1);
  }

  // ---- golden owls ----------------------------------------------------------
  const GOLD_DEF = Object.assign({}, ENEMIES.wisp, { color: '#facc15' });
  function updateGolden(dt) {
    if (document.querySelector('.og-dlg[open]') || casino.isOpen()) return; // waits while the ? help or the casino is open
    if (!golden) {
      const sent = !mainFarm && !goldSecond && state.casino.owls > 0; // bought with casino chips
      if (sent) nextGolden = Math.min(nextGolden, 0.7);
      nextGolden -= dt;
      if (nextGolden <= 0 && W > 0 && !ending) {
        const dir = Math.random() < 0.5 ? 1 : -1, life = 13 * (has('gold1') ? 2 : 1);
        if (sent) state.casino.owls--;
        sfx.goldenAppear();
        golden = { second: goldSecond, dir, t: 0, life, x0: dir > 0 ? -40 : W + 40, y0: H * (0.2 + Math.random() * 0.3), x: 0, y: 0 };
        goldSecond = false;
      }
      return;
    }
    const g = golden;
    g.t += dt;
    const k = g.t / g.life;
    g.x = g.x0 + g.dir * (W + 80) * k;
    g.y = g.y0 + Math.sin(g.t * 1.6) * H * 0.06;
    if (Math.random() < dt * 20) parts.push({ kind: 'spark', x: g.x - g.dir * 10, y: g.y + 4, vx: -g.dir * 20, vy: 10, life: 0.6, max: 0.6, color: '#fde68a', size: 1.3 });
    if (k >= 1) goldenGone();
  }
  let goldSecond = false; // the next one is the second of a pair (the Golden Pair charm)
  function goldenGone() {
    const first = golden && !golden.second;
    golden = null; scheduleGolden();
    if (first && charm('pairs')) { goldSecond = true; nextGolden = 0.7; }
  }
  function scheduleGolden() { goldSecond = false; nextGolden = mainFarm ? (onLand('night') ? 18 + Math.random() * 18 : 40 + Math.random() * 40) : (90 + Math.random() * 120) / (has('gold0') ? 2 : 1) / (perk('golden') ? 2 : 1); }
  function drawGolden() {
    if (!golden) return;
    const g = golden, s = owl.r / 12 * 0.42;
    ctx.save();
    ctx.shadowColor = '#facc15'; ctx.shadowBlur = 22;
    ctx.translate(g.x, g.y); ctx.scale(s, s);
    drawEnemyShape(ctx, GOLD_DEF, 0, 0, g.dir > 0 ? 0 : Math.PI, time, 0, GOLD_DEF.color);
    ctx.restore();
  }
  function catchGolden() {
    const g = golden;
    goldenGone();
    tally('golden');
    sfx.golden();
    if (mainFarm) { visitGift(g); return; }
    // how many in the last 10 minutes
    const now = Date.now();
    state.goldTimes = (state.goldTimes || []).concat(now).filter(t => now - t <= 600000).slice(-20);
    state.goldBurstBest = Math.max(state.goldBurstBest, state.goldTimes.length);
    const big = charm('pairs') || 1, longer = (has('gold1') ? 1.5 : 1) * big, roll = Math.random();
    burst(g.x, g.y, 30, ['#facc15', '#fde68a', '#ffffff'], 200);
    rings.push({ x: g.x, y: g.y, r0: 10, r1: 70, life: 0.6, max: 0.6, color: '#facc15' });
    const stormShare = 0.1 * (1 + wish('stormy')); // the rest of the time it's a frenzy (35%) or hoots
    if (roll < 0.65 - stormShare) {
      const gift = Math.min(state.hoots * 0.15, hps() * 900) * big + 13;
      earn(gift);
      state.giftBest = Math.max(state.giftBest, gift);
      floatText(g.x, g.y - 20, `+${fmt(gift)}`, '#fde047', 22);
      toast(`Golden owl! <b>+${fmt(gift)}</b> hoots`);
    } else if (roll < 1 - stormShare) {
      const fx = (state.casino.ends.police ? OwlCasino.POLICE_FRENZY : 7) * (1 + wish('frenzy'));
      buffs.frenzy = { taps: 0, mult: fx, until: performance.now() + 77000 * longer, label: `Hoot frenzy: ×${fx} hoots` };
      toast(`Golden owl! <b>Hoot frenzy</b>: ×${fx} hoots per second for ${Math.round(77 * longer)} seconds` + autoFeast('frenzy'));
    } else {
      const secs = 13 * longer * (1 + wish('long'));
      if (state.jar < wish('jar')) {
        state.jar++;
        toast('Golden owl! <b>A tap storm is in your jar.</b> Tap the jar to let it out');
      } else startStorm(secs, 'Golden owl! ');
    }
    refreshJar();
    save();
  }
  // A storm on top of a storm adds its time.
  function startStorm(secs, intro) {
    const on = buffOn('storm');
    buffs.storm = { taps: on ? buffs.storm.taps : 0, mult: 77, until: (on ? buffs.storm.until : performance.now()) + secs * 1000, label: 'Tap storm: ×77 per tap' };
    toast(`${intro}<b>Tap storm</b>: every tap hoots ×77 for ${Math.round((buffs.storm.until - performance.now()) / 1000)} seconds` + autoFeast('storm'));
  }

  // ---- the storm jar (a moon wish) ---------------------------------------------
  function openJar() {
    if (mainFarm || ending || state.jar < 1) return;
    state.jar--;
    const g = (has('gold1') ? 1.5 : 1) * (charm('pairs') || 1);
    sfx.golden();
    burst(owl.x, owl.y, 30, ['#fde68a', '#93c5fd', '#ffffff'], 220);
    rings.push({ x: owl.x, y: owl.y, r0: owl.r, r1: owl.r * 2.4, life: 0.6, max: 0.6, color: '#93c5fd' });
    startStorm(13 * g * (1 + wish('long')) * (1 + 0.5 * wish('jar')), 'Out of the jar! ');
    refreshJar();
    save();
  }
  function refreshJar() {
    const b = $('#jar'), n = wish('jar');
    b.classList.toggle('hidden', !n);
    if (!n) return;
    b.disabled = !state.jar;
    b.classList.toggle('now', state.jar > 0 && buffOn('frenzy') && !buffOn('storm')); // a good moment
    setText($('#jarN'), state.jar > 1 ? String(state.jar) : '');
    const say = state.jar ? `Let a tap storm out of the jar (${state.jar} in it)` : 'The storm jar is empty';
    if (b.title !== say) { b.title = say; b.setAttribute('aria-label', say); }
  }

  // Helping wings: the flock taps along, at whatever streak you have going.
  let helpT = 0;
  function updateHelpers(dt) {
    const n = wish('help');
    if (!n || ending) { helpT = 0; return; }
    helpT += dt * n * 3;
    const taps = Math.floor(helpT);
    if (!taps) return;
    helpT -= taps;
    const c = clickPower() * taps;
    earn(c);
    state.clickTotal += c;
    tapLog.push([performance.now(), c]);
    owl.pulse = Math.max(owl.pulse, 0.45);
    if (Math.random() < 0.2) feathers(owl.x + (Math.random() < 0.5 ? -1 : 1) * owl.r * 0.8, owl.y + owl.r * 0.3, 1);
  }

  // On a strange farm the gifts are smaller and quicker, so luck doesn't decide it.
  function visitGift(g) {
    burst(g.x, g.y, 30, ['#facc15', '#fde68a', '#ffffff'], 200);
    rings.push({ x: g.x, y: g.y, r0: 10, r1: 70, life: 0.6, max: 0.6, color: '#facc15' });
    const now = performance.now(), roll = Math.random();
    if (onLand('quiet')) {
      buffs.storm = { taps: 0, mult: 5, until: now + 15000, label: 'Tap storm: ×5 per tap' };
      toast('Golden owl! <b>Tap storm</b>: every tap hoots ×5 for 15 seconds');
    } else if (onLand('coin') || roll < 0.5) {
      const gift = Math.ceil(onLand('coin') ? state.hoots * 0.25 + 100 : hps() * 60 + 13);
      earn(gift);
      floatText(g.x, g.y - 20, `+${fmt(gift)}`, '#fde047', 22);
      toast(`Golden owl! <b>+${fmt(gift)}</b> hoots`);
    } else {
      buffs.frenzy = { taps: 0, mult: 4, until: now + 20000, label: 'Hoot frenzy: ×4 hoots' };
      toast('Golden owl! <b>Hoot frenzy</b>: ×4 hoots per second for 20 seconds');
    }
    shopDirty = true;
    save();
  }

  // ---- the owl's wager -------------------------------------------------------
  // Stake some of your hoots on a coin flip: owl face doubles it, acorn loses it.
  // The result is picked and saved when you flip, so closing the page mid-flip
  // never loses a win.
  // 50/50 to start; each Lucky Talon adds 0.25 points, up to 60%.
  const winChance = () => 0.5 + landOdds() + luckStep() * UPGRADES.filter(u => u.art === 'luck' && has(u.id)).length + (perk('coin') ? 0.05 : 0);
  const ACORN_DEF = ENEMIES.splitter;
  let flip = null; // { t, dur, stake, win, x, y, phase, landed }
  const stakeNow = () => Math.floor(state.hoots * state.wagerPct);
  // The stake leaves your hoots as soon as you flip (so it can't be spent
  // mid-air), but the counter keeps showing it until the coin lands.
  const shownHoots = () => state.hoots + (flip && !flip.landed ? flip.stake : 0);
  function startWager() {
    const stake = stakeNow();
    if (flip || stake < 1) return;
    state.hoots -= stake;
    state.pending = { stake, win: Math.random() < winChance(), all: state.wagerPct === 1 };
    save();
    flip = { t: 0, dur: land ? 1.3 : 1.8, stake, win: state.pending.win, x: owl.x, y: owl.y, phase: 0, landed: false, turns: 0 };
    sfx.flipStart();
    shopDirty = true;
  }
  function resolveWager(quiet) {
    const p = state.pending;
    if (!p) return;
    state.pending = null;
    tally('wagers');
    state.wagerLast = (state.wagerLast || []).concat(p.win ? 1 : 0).slice(-20);
    if (p.all) { state.allInRun = p.win ? state.allInRun + 1 : 0; state.allInBest = Math.max(state.allInBest, state.allInRun); }
    if (p.win) {
      state.hoots += p.stake * 2;
      state.total += p.stake;
      state.allTotal += p.stake;
      let run = 0;
      for (let i = state.wagerLast.length - 1; i >= 0 && state.wagerLast[i]; i--) run++;
      state.wagerBestStreak = Math.max(state.wagerBestStreak, run);
      tally('wagersWon');
      state.wagerNet += p.stake;
      state.wagerBest = Math.max(state.wagerBest, p.stake);
    } else state.wagerNet -= p.stake;
    if (charm('hot')) {
      state.hot = p.win ? Math.min(HOT_MAX, hotWins() + 1) : 0;
      state.hotUntil = p.win ? Date.now() + HOT_SECS * 1000 : 0;
    }
    save();
    if (quiet) return p;
    const { x, y } = flip;
    if (p.win) {
      burst(x, y, 40, ['#facc15', '#fde68a', '#ffffff', '#f472b6'], 220);
      rings.push({ x, y, r0: owl.r * 0.4, r1: owl.r * 1.8, life: 0.7, max: 0.7, color: '#facc15' });
      floatText(x, y - owl.r * 0.7, `+${fmt(p.stake)}`, '#fde047', 30);
      sfx.win();
      owl.pulse = 1;
      toast(`Owl face! Your wager doubled: <b>+${fmt(p.stake)}</b> hoots`);
    } else {
      feathers(x, y, 8);
      sfx.lose();
      floatText(x, y - owl.r * 0.7, `−${fmt(p.stake)}`, '#fb7185', 28);
      toast(`Acorn. The wager is lost: <b>−${fmt(p.stake)}</b> hoots`);
    }
    return p;
  }
  function updateFlip(dt) {
    if (!flip) return;
    const f = flip;
    f.t += dt;
    const k = Math.min(1, f.t / f.dur), ease = 1 - Math.pow(1 - k, 3);
    // eight half-turns, plus one more if it lands on the acorn
    f.phase = ease * (8 + (f.win ? 0 : 1)) * Math.PI;
    const turns = Math.floor(f.phase / Math.PI);
    if (turns > f.turns && !f.landed) { f.turns = turns; sfx.flipTick(); } // a click each half turn
    f.x = owl.x;
    f.y = owl.y - owl.r * 0.15 - Math.sin(Math.PI * k) * owl.r * 1.25;
    if (k >= 1 && !f.landed) { f.landed = true; resolveWager(false); shopDirty = true; }
    if (f.t >= f.dur + (land ? 0.3 : 1.1)) { flip = null; shopDirty = true; }
  }
  function drawFlip() {
    if (!flip) return;
    const f = flip, R = owl.r * 0.5, c = Math.cos(f.phase), front = c >= 0;
    const fade = f.landed ? Math.max(0, 1 - (f.t - f.dur) / 1.1) : 1;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(f.x, f.y);
    if (f.landed) { ctx.shadowColor = f.win ? '#facc15' : 'rgba(0,0,0,0)'; ctx.shadowBlur = 30; }
    ctx.scale(1, Math.max(0.06, Math.abs(c)));
    drawCoin(ctx, R, front);
    ctx.restore();
  }
  // A gold coin centred on (0,0): the owl's face on the front, an acorn on the back.
  function drawCoin(c, R, front) {
    circle(c, 0, 0, R); c.fillStyle = '#ca8a04'; c.fill();
    c.shadowBlur = 0;
    circle(c, 0, 0, R * 0.88); c.fillStyle = front ? '#facc15' : '#eab308'; c.fill();
    c.strokeStyle = 'rgba(120,53,15,0.5)'; c.lineWidth = Math.max(1, R * 0.05); circle(c, 0, 0, R * 0.78); c.stroke();
    const def = front ? OWL_DEF : ACORN_DEF, k = R * 0.62 / def.r;
    c.save(); c.translate(0, R * (front ? 0.08 : 0.05)); c.scale(k, k);
    drawEnemyShape(c, def, 0, 0, Math.PI / 2, 0, 0, def.color);
    c.restore();
  }
  document.querySelectorAll('#wagerPct button').forEach(b => {
    b.onclick = () => { state.wagerPct = Number(b.dataset.p); shopDirty = true; save(); };
  });
  $('#btnWager').onclick = startWager;
  function refreshWager() {
    const show = has('coin');
    $('#wagerBox').classList.toggle('hidden', !show);
    if (!show) return;
    const wc = winChance();
    setText($('#wagerOdds'), wc === 0.5
      ? 'Flip a fair coin: owl face doubles your wager, acorn loses it. 50/50.'
      : `Flip the coin: owl face (${pct(wc)}) doubles your wager, acorn (${pct(1 - wc)}) loses it.`);
    document.querySelectorAll('#wagerPct button').forEach(b => b.classList.toggle('active', Number(b.dataset.p) === state.wagerPct));
    const stake = stakeNow(), btn = $('#btnWager');
    setText(btn, flip ? 'Flipping…' : stake >= 1 ? `Wager ${fmt(stake)}` : 'Nothing to wager');
    btn.disabled = !!flip || stake < 1;
    // stats: wins, net, best win, streak, and the last 20 flips
    const last = state.wagerLast || [], n = state.wagers;
    let streak = 0;
    for (let i = last.length - 1; i >= 0 && last[i] === last[last.length - 1]; i--) streak++;
    const statsEl = $('#wagerStats');
    statsEl.classList.toggle('hidden', !n);
    if (n) {
      setText($('#wsWon'), `${state.wagersWon} of ${n} (${Math.round(100 * state.wagersWon / n)}%)`);
      setText($('#wsNet'), `${state.wagerNet < 0 ? '−' : '+'}${fmt(Math.abs(state.wagerNet))}`);
      $('#wsNet').className = state.wagerNet < 0 ? 'lose' : 'win';
      setText($('#wsBest'), state.wagerBest ? `+${fmt(state.wagerBest)}` : '—');
      setText($('#wsStreak'), `${streak} ${last[last.length - 1] ? (streak === 1 ? 'win' : 'wins') : (streak === 1 ? 'loss' : 'losses')}`);
      setHTMLc($('#wsLast'), last.map(w => `<i class="${w ? 'w' : 'l'}" title="${w ? 'Owl face' : 'Acorn'}"></i>`).join(''));
    }
  }
  const setHTMLc = (el, v) => { if (txt.get(el) !== v) { txt.set(el, v); el.innerHTML = v; } };

  // ---- input ----------------------------------------------------------------
  function hootAt(x, y) {
    const was = streakMult();
    streak = Math.min(1, streak + STREAK_ADD); lastTapAt = time;
    const m = streakMult(), c = clickPower();
    earn(c);
    tapLog.push([performance.now(), c]);
    sfx.hoot(m);
    lastHoot = performance.now();
    state.clickTotal += c; tally('clicks');
    if (onLand('owlets')) state.visit.awake = Math.min(1, state.visit.awake + 0.02);
    state.tapBest = Math.max(state.tapBest, c);
    if (buffOn('storm')) state.stormTapsBest = Math.max(state.stormTapsBest, ++buffs.storm.taps);
    if (buffOn('frenzy')) state.frenzyTapsBest = Math.max(state.frenzyTapsBest, ++buffs.frenzy.taps);
    owl.pulse = 1;
    burst(owl.x, owl.y - owl.r * 0.2, 6 + (m > 1 ? 4 : 0), SPARK_COLORS, 120);
    if (Math.random() < 0.5) feathers(owl.x + (Math.random() - 0.5) * owl.r, owl.y, 1);
    floatText(x + (Math.random() - 0.5) * 16, y - 14, `+${fmt(c, true)}`, buffOn('storm') ? '#fde68a' : m > 1 ? STREAK_COLOR[m] : '#ffffff', 18 + (m > 1 ? 3 : 0));
    if (m > was) { // up a level
      state.bestStreak = Math.max(state.bestStreak, m);
      floatText(owl.x + owl.r * 0.9, owl.y - owl.r * 1.15, `×${m} streak!`, STREAK_COLOR[m], 24);
      rings.push({ x: owl.x, y: owl.y, r0: owl.r * 1.1, r1: owl.r * 1.7, life: 0.45, max: 0.45, color: STREAK_COLOR[m] });
      if (m >= 3) shake = Math.max(shake, 3);
      sfx.streakUp(m);
    }
  }
  const STREAK_COLOR = { 1: '#ffffff', 1.5: '#93c5fd', 2: '#c4b5fd', 3: '#f472b6', 5: '#facc15' };
  let s3Run = 0; // seconds in a row at the top streak
  function updateStreak(dt) {
    s3Run = streakMult() >= 3 ? s3Run + dt : 0;
    if (s3Run > state.s3Best) state.s3Best = s3Run;
    if (time - lastTapAt > STREAK_HOLD) streak = Math.max(0, streak - dt * STREAK_DRAIN * (hasM('m4') ? 0.5 : 1));
  }
  // The streak meter: an arc round the big owl, with the multiplier beside it.
  function drawStreak() {
    if (streak < 0.01) return;
    const m = streakMult(), R = owl.r * 1.22, col = STREAK_COLOR[m];
    ctx.lineCap = 'round';
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.beginPath(); ctx.arc(owl.x, owl.y, R, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
    ctx.strokeStyle = col; ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.arc(owl.x, owl.y, R, Math.PI * 0.75, Math.PI * 0.75 + streak * Math.PI * 1.5); ctx.stroke();
    // notches at each level
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(2,6,15,0.8)';
    for (const [k] of STREAK_LEVELS) {
      const a = Math.PI * 0.75 + k * Math.PI * 1.5;
      ctx.beginPath(); ctx.moveTo(owl.x + Math.cos(a) * (R - 4), owl.y + Math.sin(a) * (R - 4)); ctx.lineTo(owl.x + Math.cos(a) * (R + 4), owl.y + Math.sin(a) * (R + 4)); ctx.stroke();
    }
    ctx.lineCap = 'butt'; ctx.globalAlpha = 1;
    if (m > 1) {
      const a = Math.PI * 0.75 + streak * Math.PI * 1.5, tx = owl.x + Math.cos(a) * (R + 20), ty = owl.y + Math.sin(a) * (R + 20);
      ctx.font = `800 ${Math.round(15 + (m === 3 ? 3 * Math.abs(Math.sin(time * 8)) : 0))}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(2,6,15,0.7)'; ctx.strokeText(`×${m}`, tx, ty);
      ctx.fillStyle = col; ctx.fillText(`×${m}`, tx, ty);
    }
  }
  const toLocal = ev => { const r = canvas.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  canvas.addEventListener('pointerdown', ev => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    const p = toLocal(ev);
    if (ev.pointerType === 'mouse') { pointer.x = p.x; pointer.y = p.y; }
    if (ending) return;
    if (overCat(p)) { shooCat(); return; }
    if (golden && Math.hypot(p.x - golden.x, p.y - golden.y) < owl.r * 0.9) { catchGolden(); return; }
    if (Math.hypot(p.x - owl.x, p.y - owl.y) < owl.r * 1.25) { hootAt(p.x, p.y); return; }
    if (overMoon(p)) { if (wishesLeft()) showWishes(true); else openInfo({ moon: true }); }
  });
  const overMoon = p => { const { mx, my, mr } = moonPos(); return Math.hypot(p.x - mx, p.y - (my + mr * 0.4)) < mr * 1.9; };
  canvas.addEventListener('pointermove', ev => {
    if (ev.pointerType !== 'mouse') return;
    const p = toLocal(ev); pointer.x = p.x; pointer.y = p.y;
    const over = Math.hypot(p.x - owl.x, p.y - owl.y) < owl.r * 1.25 || overMoon(p) || overCat(p) || (golden && Math.hypot(p.x - golden.x, p.y - golden.y) < owl.r * 0.9);
    canvas.style.cursor = over ? 'pointer' : 'default';
  });
  canvas.addEventListener('pointerleave', () => { pointer.x = pointer.y = null; });
  // Space hoots wherever focus is (clicking in the shop leaves it on a button there),
  // unless you're typing or a card is open. Enter still presses a focused button or
  // link, and hoots when nothing else would take it.
  const typing = el => !!el && (/INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable);
  const takesEnter = el => !!el && el !== canvas && !!el.closest('button, a, input, select, textarea, [tabindex], [role=button]');
  document.addEventListener('keydown', ev => {
    if (ev.defaultPrevented || ev.metaKey || ev.ctrlKey || ev.altKey || typing(ev.target) || modalOpen()) return;
    if (!(ev.key === ' ' || (ev.key === 'Enter' && !takesEnter(ev.target)))) return;
    ev.preventDefault(); // no page scroll, and no press of a focused button
    if (!ev.repeat && !ending) hootAt(owl.x, owl.y - owl.r * 0.6);
  });
  // a focused button would also be pressed when Space comes back up
  document.addEventListener('keyup', ev => { if (ev.key === ' ' && !typing(ev.target) && !modalOpen()) ev.preventDefault(); });
  canvas.addEventListener('contextmenu', ev => ev.preventDefault());

  // ---- shop -----------------------------------------------------------------
  let shopDirty = true;
  const txt = new Map();
  const setText = (el, v) => { if (txt.get(el) !== v) { txt.set(el, v); el.textContent = v; } };
  // A shop row: the row buys, its (i) button or a long press opens the info card.
  function shopRow(parent, cls, html, target, onBuy) {
    const wrap = document.createElement('div');
    wrap.className = 'row-wrap';
    const b = document.createElement('button');
    b.className = cls;
    b.innerHTML = html;
    const info = document.createElement('button');
    info.className = 'info-btn';
    info.setAttribute('aria-label', 'More about this');
    info.textContent = 'i';
    info.onclick = () => openInfo(target);
    longPress(b, () => openInfo(target));
    b.onclick = () => { if (b.dataset.lp) { delete b.dataset.lp; return; } onBuy(); };
    wrap.append(b, info);
    parent.appendChild(wrap);
    return { wrap, b };
  }
  // Hold a finger (or the mouse) down for half a second: fn instead of a click.
  function longPress(el, fn) {
    let t = null, sx = 0, sy = 0;
    const cancel = () => clearTimeout(t);
    el.addEventListener('pointerdown', e => {
      delete el.dataset.lp;
      sx = e.clientX; sy = e.clientY;
      cancel();
      t = setTimeout(() => { el.dataset.lp = '1'; if (navigator.vibrate) navigator.vibrate(12); fn(); }, 450);
    });
    el.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, cancel);
    el.addEventListener('contextmenu', e => e.preventDefault());
  }
  const rows = FLOCK.map(p => {
    const { wrap, b } = shopRow($('#flock'), 'item',
      `<canvas></canvas><span class="txt"><span class="cost"></span><span class="owned"></span><span class="name"></span><span class="desc"></span></span>`,
      { p }, () => buy(p, b));
    return { p, b, wrap, cv: b.querySelector('canvas'), name: b.querySelector('.name'), desc: b.querySelector('.desc'), cost: b.querySelector('.cost'), own: b.querySelector('.owned'), sig: '' };
  });
  function paintIcon(cv, css, draw) {
    const d = DPR();
    cv.width = css * d; cv.height = css * d;
    const c = cv.getContext('2d');
    c.setTransform(d, 0, 0, d, 0, 0);
    draw(c);
  }
  function refreshShop() {
    let mysteryShown = false;
    for (const r of rows) {
      const { p } = r, rev = revealed(p);
      const show = rev || (!mysteryShown && allowed(p));
      if (!rev && show) mysteryShown = true;
      r.wrap.classList.toggle('hidden', !show);
      if (!show) continue;
      const n = buyCount(p), cost = price(p, n), lvl = p.tower ? towerLevel(owned(p)) : 0;
      const sig = `${rev}:${lvl}`;
      if (sig !== r.sig) {
        r.sig = sig;
        r.b.classList.toggle('mystery', !rev);
        paintIcon(r.cv, 44, c => {
          drawArt(c, p, 22, 22, 40, 0.6, lvl);
          if (!rev) { // a dark silhouette until you can afford one
            c.globalCompositeOperation = 'source-atop';
            c.fillStyle = '#0b1222'; c.fillRect(0, 0, 44, 44);
          }
        });
      }
      setText(r.name, rev ? p.name : '? ? ?');
      setText(r.desc, rev ? `${p.desc} ${rateText(eachHps(p))}${onLand('quiet') ? '.' : ' each.'}` : 'Hoot more to find out.');
      // on Max, the count shows even at ×1 (and ×0 when none can be paid for yet)
      const mx = !state.buyN && rev;
      setText(r.cost, mx ? `×${state.hoots >= cost ? n : 0} ${fmt(cost)}` : (n > 1 ? `×${n} ` : '') + fmt(cost));
      setText(r.own, owned(p) ? String(owned(p)) : '');
      setOff(r.b, !rev || state.hoots < cost);
    }
    // upgrades: what's unlocked and not yet bought, cheapest first
    const avail = UPGRADES.filter(u => !has(u.id) && u.unlocked()).sort((a, b) => a.cost - b.cost).slice(0, 6);
    const sig = avail.map(u => u.id).join(',') + thrift(); // and again when prices change
    if (sig !== upSig) {
      upSig = sig;
      const box = $('#upgrades');
      box.innerHTML = '';
      upRows = avail.map(u => {
        const { b } = shopRow(box, 'upgrade',
          `<canvas></canvas><span><span class="name"></span><span class="desc"></span></span><span class="cost"></span>`,
          { u }, () => buyUpgrade(u));
        b.querySelector('.name').textContent = u.name;
        b.querySelector('.desc').textContent = u.desc;
        b.querySelector('.cost').textContent = fmt(u.cost);
        paintIcon(b.querySelector('canvas'), 36, c => drawUpgradeIcon(c, u));
        return { u, b };
      });
      $('#upgradesBox').classList.toggle('hidden', !avail.length);
    }
    const picks = affordableUpgrades(), nAfford = picks.length, all = $('#btnBuyAll');
    // with Buy N showing, outline the ones it will buy: buying cheapest first
    // can run out before every upgrade you could buy on its own
    for (const { u, b } of upRows) { setOff(b, state.hoots < u.cost); b.classList.toggle('pick', nAfford > 1 && picks.includes(u.id)); }
    all.classList.toggle('hidden', nAfford < 2);
    setText(all, `Buy ${nAfford}`);
    $('#autoBuyRow').classList.toggle('hidden', !hasM('m15'));
    refreshHunt();
    refreshFarm();
    refreshEnd();
    if (infoFor) renderInfo();
  }
  $('#btnBuyAll').onclick = buyAllUpgrades;

  // ---- the shopping mouse ----------------------------------------------------------
  // Once her project (m15) is bought, a checkbox under Flock & farm has her buy
  // the priciest kind you have, saving up for it rather than spending on
  // cheaper ones, and move on to a newer kind once one can be paid for. It goes
  // by the kind (its row), not by today's price: 15% dearer each time would
  // keep her on whichever you have most of. Only while the page is open. Kept
  // apart from the save, like the feast boxes.
  const AUTO_BUY = 'owlclicker.autoBuy';
  const autoBuyBox = $('#autoBuy');
  try { autoBuyBox.checked = localStorage.getItem(AUTO_BUY) === '1'; } catch (e) { /* storage blocked */ }
  autoBuyBox.onchange = () => { try { localStorage.setItem(AUTO_BUY, autoBuyBox.checked ? '1' : '0'); } catch (e) { /* storage blocked */ } };
  let autoBuyT = 0;
  function updateAutoBuy(real) {
    autoBuyT -= real;
    if (autoBuyT > 0 || !autoBuyBox.checked || !hasM('m15') || document.hidden || ending || party) return;
    autoBuyT = 1; // at most once a second, as many as the hoots will pay for
    for (const r of rows.filter(q => revealed(q.p)).reverse()) {
      const n = maxBuy(r.p);
      if (n) buy(r.p, r.b, n);
      if (n || owned(r.p)) return;
    }
  }

  // ---- hunting -------------------------------------------------------------------
  document.querySelectorAll('#huntPct button').forEach(b => {
    b.onclick = () => { settle(); state.huntPct = Number(b.dataset.p); shopDirty = true; save(); };
  });
  let projSig = null, projRows = [];
  function drawMouseIcon(c, size, feast) {
    c.save(); c.translate(size / 2 + 1, size / 2 + 2); c.scale(size / 22, size / 22);
    drawEnemyShape(c, ENEMIES.runner, 0, 0, 0, 0.3, 0, ENEMIES.runner.color);
    c.restore();
    if (feast) { c.fillStyle = '#f472b6'; polyPath(c, size - 7, 7, 5, 5, -Math.PI / 2); c.fill(); }
  }
  function refreshHunt() {
    const box = $('#huntBox');
    box.classList.toggle('hidden', !state.huntOn);
    if (!state.huntOn) return;
    setText($('#mice'), fmt(state.mice));
    $('#autoFeast').classList.toggle('hidden', !hasM('m6'));
    document.querySelectorAll('#huntPct button').forEach(b => b.classList.toggle('active', Number(b.dataset.p) === state.huntPct));
    const pc = Math.round(state.huntPct * 100);
    setText($('#huntText'), pc
      ? `${pc}% of the flock is hunting: −${pct(huntLoss())} hoots, +${fmt(mps(), true)} mice per second.`
      : `Send some of the flock hunting. Hunters ${hasM('m8') ? 'only hoot half as loud' : "don't hoot"}, but mice buy things hoots can't.`);
    // a feast first (it's the one you come back to), then the next three mouse projects
    const next = MPROJ.filter(m => !hasM(m.id)).slice(0, 3);
    const sig = next.map(m => m.id).join(',');
    if (sig !== projSig) {
      projSig = sig;
      const list = $('#mproj');
      list.innerHTML = '';
      const { b: fb } = shopRow(list, 'upgrade mouse feast',
        `<canvas></canvas><span><span class="name">Feast</span><span class="desc">×${feastX()} hoots for ${feastSecs()} seconds.</span></span><span class="cost"></span>`,
        { feast: true }, () => holdFeast(fb));
      paintIcon(fb.querySelector('canvas'), 36, c => drawMouseIcon(c, 36, true));
      projRows = next.map(m => {
        const { b } = shopRow(list, 'upgrade mouse',
          `<canvas></canvas><span><span class="name"></span><span class="desc"></span></span><span class="cost"></span>`,
          { m }, () => buyProj(m, b));
        b.querySelector('.name').textContent = m.name;
        b.querySelector('.desc').textContent = m.desc;
        b.querySelector('.cost').textContent = `${fmt(m.cost)} mice`;
        paintIcon(b.querySelector('canvas'), 36, c => drawMouseIcon(c, 36));
        return { cost: () => m.cost, b };
      });
      projRows.unshift({ cost: feastCost, b: fb, feast: true });
    }
    for (const r of projRows) {
      setOff(r.b, state.mice < r.cost());
      if (!r.feast) continue;
      // feasts add time: while one's on, the row says so
      setText(r.b.querySelector('.cost'), `${fmt(feastCost())} mice`);
      setText(r.b.querySelector('.name'), feastOn() ? 'Extend the feast' : 'Feast');
      setText(r.b.querySelector('.desc'), feastOn()
        ? `+${feastSecs()}s more of ×${feastX()} hoots (${feastLeft()}s left).`
        : `×${feastX()} hoots for ${feastSecs()} seconds.`);
    }
  }
  function buyProj(m, fromEl) {
    if (hasM(m.id) || state.mice < m.cost) return false;
    const before = hps();
    state.mice -= m.cost;
    state.mproj.push(m.id);
    sfx.mice();
    journal(m.story);
    if (m.prod) glowT[m.prod] = time + GLOW_SECS; else if (m.mult) glowT.all = time + GLOW_SECS;
    const gain = hps() - before, src = sourceOf(fromEl);
    burst(Math.min(W - 20, src.x), Math.min(H - 20, src.y), 20, ['#f472b6', '#fbcfe8', '#ffffff'], 160);
    if (gain > 0) { floatText(owl.x, owl.y - owl.r * 1.35, `+${fmt(gain, true)}/s`, '#86efac', 20); flashRate(); }
    shake = Math.max(shake, 3);
    toast(`<b>${m.name}</b>: ${m.desc}<span class="story">${m.story}</span>`, 6500);
    shopDirty = true;
    save();
    return true;
  }
  // The Hunting box's checkboxes, shown once the Dinner bell (m6) is bought: hold
  // a feast (or add to one) by itself when a
  // golden owl brings a tap storm or a frenzy. Kept apart from the save, like
  // mute, so they carry over to new farms. Storms are on to start.
  const AUTO_FEAST = { storm: 'owlclicker.feastStorm', frenzy: 'owlclicker.feastFrenzy' };
  const autoFeastOn = kind => { try { const v = localStorage.getItem(AUTO_FEAST[kind]); return v === null ? kind === 'storm' : v === '1'; } catch (e) { return kind === 'storm'; } };
  for (const [kind, id] of [['storm', '#feastStorm'], ['frenzy', '#feastFrenzy']]) {
    const box = $(id);
    box.checked = autoFeastOn(kind);
    box.onchange = () => { try { localStorage.setItem(AUTO_FEAST[kind], box.checked ? '1' : '0'); } catch (e) { /* storage blocked */ } };
  }
  // Feasts if that box is ticked and the mice are there; returns a line for the golden owl's message.
  function autoFeast(kind) {
    if (!state.huntOn || !hasM('m6') || !autoFeastOn(kind)) return '';
    const extending = feastOn();
    if (!holdFeast(null)) return '';
    return `<span class="story">${extending ? 'And the feast goes on' : 'And a feast'}: ×${feastX()} hoots for ${feastLeft()} seconds.</span>`;
  }
  function holdFeast(fromEl) {
    const cost = feastCost();
    if (state.mice < cost) return false;
    const before = hps(), extending = feastOn();
    state.mice -= cost;
    state.feasts++;
    sfx.feast();
    state.feastUntil = Math.max(Date.now(), state.feastUntil) + feastSecs() * 1000;
    glowT.all = time + GLOW_SECS;
    burst(owl.x, owl.y, 36, ['#f472b6', '#fde68a', '#ffffff'], 200);
    rings.push({ x: owl.x, y: owl.y, r0: owl.r, r1: owl.r * 2.4, life: 0.7, max: 0.7, color: '#f472b6' });
    if (extending) {
      floatText(owl.x, owl.y - owl.r * 1.35, `+${feastSecs()}s feast`, '#f9a8d4', 20);
      toast(`<b>Feast extended!</b> ${feastLeft()} seconds of ×${feastX()} hoots`);
    } else {
      floatText(owl.x, owl.y - owl.r * 1.35, `+${fmt(hps() - before, true)}/s`, '#86efac', 20); flashRate();
      toast(`<b>Feast!</b> ×${feastX()} hoots for ${feastLeft()} seconds`);
    }
    shopDirty = true;
    save();
    return true;
  }
  // Mice: little bundles run across the grass and get caught. Only for show:
  // the real mice are counted in settle().
  const huntMice = [];
  let miceVis = 0;
  function updateHunt(dt) {
    const r = mps();
    miceVis = r > 0 ? miceVis + r * dt : 0;
    if (miceVis >= 1 && huntMice.length < 6) {
      const n = Math.floor(miceVis), dir = Math.random() < 0.5 ? 1 : -1, gy = groundY();
      miceVis -= n;
      huntMice.push({ n, dir, x: dir > 0 ? -12 : W + 12, y: gy + (H - gy) * (0.12 + Math.random() * 0.6), life: 1 + Math.random() * 1.4, speed: 80 + Math.random() * 70, bob: Math.random() * 6 });
    }
    for (const m of huntMice) {
      m.x += m.dir * m.speed * dt; m.life -= dt;
      if (m.life <= 0) {
        feathers(m.x, m.y - 4, 3);
        rings.push({ x: m.x, y: m.y, r0: 3, r1: 18, life: 0.3, max: 0.3, color: '#f9a8d4' });
        floatText(m.x, m.y - 16, `+${fmt(m.n)} ${m.n === 1 ? 'mouse' : 'mice'}`, '#f9a8d4', 14);
        sfx.squeak();
      }
    }
    for (let i = huntMice.length - 1; i >= 0; i--) if (huntMice[i].life <= 0) huntMice.splice(i, 1);
  }
  function drawHunt() {
    const k = owl.r / 12 * 0.17;
    for (const m of huntMice) {
      ctx.save(); ctx.translate(m.x, m.y); ctx.scale(k, k);
      drawEnemyShape(ctx, ENEMIES.runner, 0, 0, m.dir > 0 ? 0 : Math.PI, time, m.bob, ENEMIES.runner.color);
      ctx.restore();
    }
  }

  // ---- a new farm -----------------------------------------------------------------
  function refreshFarm() {
    $('#farmBox').classList.toggle('hidden', !state.farmOn);
    if (!state.farmOn) return;
    const f = state.feathers, add = feathersPending(), nextAt = hootsForFeathers(featherTotal(state.allTotal) + 1);
    // what moving now would do to your hooting, and whether that's worth it
    // (moving pays off once it about doubles the feather bonus)
    const now = 1 + f * FEATHER_BONUS, then = 1 + (f + add) * FEATHER_BONUS, gain = then / now;
    const x = v => `×${v < 10 ? v.toFixed(1) : Math.round(v)}`;
    setHTMLc($('#farmStats'), [
      ['Golden feathers', `${f.toLocaleString()} (${x(now)} hoots)`],
      ['Move now for', `+${add.toLocaleString()} feathers`],
      ['Moving now', add >= 1 ? `${x(now)} → ${x(then)} hoots` : '—'],
      ['Next feather in', `${fmt(Math.max(0, nextAt - state.allTotal))} hoots`],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join(''));
    const hint = $('#farmHint');
    hint.className = `farm-hint small ${gain >= 2 ? 'go' : ''}`;
    setText(hint, add < 1 ? `Keep hooting to earn ${f ? 'more' : 'your first'} feathers.`
      : gain >= 2 ? `Worth moving: your new farm would hoot ${gain.toFixed(1)}x as fast and catch up quickly.`
      : `Moving now gives ${gain.toFixed(2)}x. It's usually worth waiting until it at least doubles (2x).`);
    const btn = $('#btnMigrate');
    setText(btn, add >= 1 ? `Move to a new farm (+${add.toLocaleString()} feathers)` : 'No new feathers yet');
    btn.disabled = add < 1 || !!flip;
  }
  $('#btnMigrate').onclick = () => {
    const add = feathersPending();
    if (add < 1 || flip) return;
    const f = state.feathers + add;
    if (!confirm(`Move to a new farm?\n\nYou start again from one owl, with ${f.toLocaleString()} golden feathers: +${Math.round(f * FEATHER_BONUS * 100)}% hoots on every farm from now on. Achievements, the journal and your Lucky Coin come too.`)) return;
    settle();
    const old = state, next = fresh();
    for (const k of ['allTotal', 'clickTotal', 'clicks', 'golden', 'buyN', 'started', 'wagerPct', 'wagers', 'wagersWon', 'wagerNet', 'wagerBest',
      'wagerBestStreak', 'wagerLast', 'ach', 'journal', 'bestStreak', 'huntOn', 'farmOn', 'maxMoons',
      'catsShooed', 'endOn', 'ended', 'endHidden', 'creditsSeen', 'lateSeen', 'partied', 'coach', 'stars', 'skySeen', 'miceAll', 'catRun',
      'catRunBest', 'goldTimes', 'goldBurstBest', 'giftBest', 'stormTapsBest', 'frenzyTapsBest', 'tapBest', 's3Best', 'allInRun', 'allInBest', 'feastFrenzy', 'strange', 'hot', 'hotUntil', 'casino', 'wishes', 'wishOffer', 'wishSeen', 'jar']) next[k] = old[k];
    next.feathers = f;
    next.farms = old.farms + 1;
    state = next;
    upSet = new Set([...upSet].filter(id => id === 'coin' || id.startsWith('luck')));
    buffs = {}; golden = null; scheduleGolden(); streak = 0; cat = null; scaredUntil = 0; calmFlock();
    arrivals.length = 0; huntMice.length = 0;
    rows.forEach(r => { r.sig = ''; }); upSig = null; projSig = null;
    journal(`Farm ${state.farms + 1}. The flock arrives at dusk carrying ${f.toLocaleString()} golden feathers, and the big owl finds a new stump.`);
    burst(owl.x, owl.y, 60, ['#facc15', '#fde68a', '#ffffff'], 260);
    feathers(owl.x, owl.y - owl.r, 24);
    sfx.migrate();
    rings.push({ x: owl.x, y: owl.y, r0: owl.r, r1: Math.max(W, H) * 0.6, life: 1, max: 1, color: '#facc15' });
    shake = 8;
    toast(`<b>Welcome to farm ${state.farms + 1}!</b> ${f.toLocaleString()} golden feathers: +${Math.round(f * FEATHER_BONUS * 100)}% hoots`, 6000);
    shopDirty = true;
    save();
  };

  // ---- farm news ----------------------------------------------------------------------
  // A headline at a time along the top of the field. Which ones can come up
  // depends on how far along you are, so they get stranger as the numbers grow.
  const nOwn = id => owned(FLOCK.find(p => p.id === id));
  const NEWS = [
    [() => true, 'Local owl hoots. Neighbours unimpressed.'],
    [() => true, "Farmer reports 'some hooting' overnight. Investigation continues."],
    [() => true, 'Weather: clear skies, light hooting, chance of more hooting by morning.'],
    [() => true, "Owl spotted on stump. Experts say it is 'just sitting there'."],
    [() => true, 'Study finds owls can turn their heads 270 degrees. Owls find study rude.'],
    [() => state.clicks >= 50, () => `Big owl tapped ${state.clicks.toLocaleString()} times. Owl says it is 'fine, honestly'.`],
    [() => state.clicks >= 1000, 'Doctors warn of rising cases of Owl Finger.'],
    [() => nOwn('owlet') >= 1, 'Owlet attempts first hoot. Produces sneeze.'],
    [() => nOwn('owlet') >= 5, () => `${nOwn('owlet')} owlets seen waddling in single file. Traffic delayed.`],
    [() => nOwn('owlet') >= 50, 'Owlet daycare reaches capacity. Owlets unbothered.'],
    [() => nOwn('fence') >= 1, 'Fence post sales soar. Fence posts unavailable for comment.'],
    [() => nOwn('fence') >= 25, 'Farmer gives up on fence. "It\'s more of a perch now."'],
    [() => nOwn('night') >= 1, "Night owls deny being out late. 'This is our normal time.'"],
    [() => nOwn('night') >= 30, 'Bats file complaint about crowded skies.'],
    [() => nOwn('pumpkin') >= 1, 'Pumpkin found on town hall roof. Owls deny all involvement.'],
    [() => nOwn('pumpkin') >= 20, 'Pie prices collapse as pumpkins rain from the sky.'],
    [() => nOwn('sprinkler') >= 1, 'Meadow declared "suspiciously green". Mice move in.'],
    [() => nOwn('firefly') >= 1, 'Fireflies form union, demand bigger jars.'],
    [() => nOwn('firefly') >= 25, 'Farm visible from space at night. Astronauts wave.'],
    [() => nOwn('horned') >= 1, "Great Horned Owl declines interview, citing 'being too great'."],
    [() => nOwn('horned') >= 20, 'Great Horned Owls start a book club. First pick: "Hoot".'],
    [() => nOwn('firework') >= 1, 'Fireworks over the farm again. Dogs file formal complaint.'],
    [() => nOwn('search') >= 1, 'Searchlight beams mistaken for alien landing. Aliens also confused.'],
    [() => nOwn('parliament') >= 1, 'Parliament of Owls votes 412 to 0 for more hooting. One abstention: was asleep.'],
    [() => nOwn('parliament') >= 10, "Parliament of Owls declares the farm a nation. Anthem is just 'hoot'."],
    [() => state.golden >= 1, 'Golden owl sighting confirmed. Jewellers baffled.'],
    [() => has('coin'), 'Coin flipping craze sweeps the barn. Hens refuse to bet.'],
    [() => has('luck5'), 'Coin seen leaning slightly toward the owl. Coin declines to comment.'],
    [() => state.wagersWon >= 20, 'Owl gambling ring under investigation. Coin claims innocence.'],
    [() => state.moons >= 2, "Moon reported 'a bit fuller than usual'. Moon blushes."],
    [() => state.moons >= 6, "Astronomers petition to rename the moon 'The Hooter'."],
    [() => state.huntOn, 'Mouse community issues travel advisory for the farm area.'],
    [() => state.huntOn, "Mice report 'an unusual number of eyes' in the dark."],
    [() => state.mproj.length >= 3, 'Owls hold banquet. Mice not invited, for obvious reasons.'],
    [() => feastOn(), 'Feast in progress. Owls ask not to be disturbed.'],
    [() => state.catsShooed >= 1, 'Barn cats hold emergency meeting. Agenda: "the tapping".'],
    [() => state.catsShooed >= 10, () => `${state.catsShooed} cats shooed so far. Cats insist they were "just passing".`],
    [() => state.farms >= 1, 'Old farm reports silence for the first time in years. Locals oddly sad.'],
    [() => state.farms >= 1, 'Owls buying farms with golden feathers. Banks unsure what to do.'],
    [() => state.farms >= 3, 'Real estate agents now list "hoot levels" on every farm.'],
    [() => state.allTotal >= 1e6, 'Hooting now registers on seismographs.'],
    [() => state.allTotal >= 1e9, 'Scientists confirm hoots now travel faster than sound. Sound annoyed.'],
    [() => state.allTotal >= 1e9, () => `Breaking: ${fmt(state.allTotal)} hoots and counting. Owls ask for a moment of quiet. It does not last.`],
    [() => state.allTotal >= 1e12, 'World hoot reserves at all-time high. Economists alarmed.'],
    [() => state.allTotal >= 1e12, 'Owls now outnumber people in three counties. Owls run for council.'],
    [() => state.allTotal >= 1e15, 'Hooting detected on Mars. Martians hoot back, out of politeness.'],
    [() => state.allTotal >= 1e15, 'The moon has started wearing earmuffs.'],
    [() => state.allTotal >= 1e18, 'Physicists: the universe is now 3% hoot by mass.'],
    [() => state.ended, "The moon gives its first interview. Full quote: 'Hoot.'"],
    [() => state.ended, 'Moon seen winking at the farm. Tides confused.'],
    [() => nOwn('snowy') >= 1, 'Snowy owls arrive from the north. They brought their own snow.'],
    [() => nOwn('star') >= 1, 'Shooting star lands in the duck pond. Ducks make a wish.'],
    [() => nOwn('choir') >= 1, 'Moon Choir tops the charts. The charts are also owls.'],
    [() => state.strange.seen, 'Strange farm seeks owl. Must bring own stump.'],
    [() => state.strange.worn.length >= 1, 'Owl seen wearing charm. Fashion world takes note.'],
    [() => state.casino.seen, 'The Velvet Owl casino opens. Dress code: feathers.'],
    [() => state.casino.seen, 'Casino staff deny having a mole. The one with the muddy feet denies it loudest.'],
    [() => state.casino.ends.house > 0, 'Mole returns underground. Describes surface as "too bright, but good snacks".'],
    [() => state.casino.ends.police > 0, "World's smallest handcuffs go on display at the town museum."],
    [() => onLand('quiet'), 'Quiet Farm noise complaint: "There is some."'],
    [() => onLand('owlets'), 'Owlets insist they were "just resting their eyes".'],
    [() => onLand('night'), 'Sun announces it will be early today. Will not say why.'],
    [() => onLand('cats'), 'Cat Country holds election. Every candidate is a cat.'],
    [() => onLand('coin'), 'Coin Farm bank closes. "Nobody would stop flipping the money."'],
  ];
  const newsRecent = [];
  let newsT = 1.5;
  // ---- lately on the farm ------------------------------------------------------------
  // Tapping the news bar opens a list of what popped up lately: the messages
  // and achievements, then the last few headlines. The bell on the bar counts
  // what's new. Only kept for this visit. The ticker waits while it's open so
  // the list doesn't shift.
  const happenings = [], HAPPEN_KEEP = 30, newsLog = [], NEWS_KEEP = 5;
  let unseen = 0;
  const latelyOpen = () => !$('#lately').classList.contains('hidden');
  const agoText = at => {
    const secs = (Date.now() - at) / 1000;
    return secs < 5 ? 'just now' : secs < 60 ? `${Math.floor(secs)}s ago` : `${fmtTime(Math.floor(secs / 60) * 60)} ago`;
  };
  function updateBell() {
    const el = $('#latelyCount');
    el.classList.toggle('hidden', !unseen);
    el.textContent = unseen > 9 ? '9+' : String(unseen);
    $('#ticker').setAttribute('aria-label', unseen ? `Lately on the farm, ${unseen} new` : 'Lately on the farm');
  }
  function logHappening(html) {
    happenings.unshift({ html, at: Date.now() });
    if (happenings.length > HAPPEN_KEEP) happenings.pop();
    if (latelyOpen()) renderLately(); else { unseen++; updateBell(); }
  }
  function renderLately() {
    $('#happenList').innerHTML = happenings.map(h => `<li>${h.html}<small>${agoText(h.at)}</small></li>`).join('')
      || '<li class="empty">Nothing yet. Golden owls, full moons, achievements and the like show up here.</li>';
    const list = $('#newsList');
    list.replaceChildren(...newsLog.map((n, i) => {
      const li = document.createElement('li'), small = document.createElement('small');
      small.textContent = i === 0 ? 'on the bar now' : agoText(n.at);
      li.append(n.text, small);
      return li;
    }));
    if (!newsLog.length) list.innerHTML = '<li class="empty">No news yet.</li>';
  }
  function showLately(open) {
    $('#lately').classList.toggle('hidden', !open);
    $('#ticker').setAttribute('aria-expanded', open);
    if (!open) return;
    unseen = 0; updateBell();
    renderLately();
    $('.lately-body').scrollTop = 0;
  }
  $('#latelyX').addEventListener('click', () => showLately(false));
  $('#ticker').addEventListener('click', () => showLately(!latelyOpen()));
  $('#ticker').addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); showLately(!latelyOpen()); } });
  document.addEventListener('pointerdown', ev => { if (latelyOpen() && !ev.target.closest('#lately, #ticker')) showLately(false); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && latelyOpen()) showLately(false); });
  function nextNews() {
    const ok = NEWS.filter(([when], i) => !newsRecent.includes(i) && when());
    if (!ok.length) { newsRecent.length = 0; return; }
    const pick = ok[Math.floor(Math.random() * ok.length)], i = NEWS.indexOf(pick);
    newsRecent.push(i);
    if (newsRecent.length > 12) newsRecent.shift();
    const el = $('#tickText'), win = el.parentElement, text = typeof pick[1] === 'function' ? pick[1]() : pick[1];
    el.getAnimations().forEach(a => a.cancel());
    el.textContent = text;
    newsLog.unshift({ text, at: Date.now() });
    if (newsLog.length > NEWS_KEEP) newsLog.pop();
    if (latelyOpen()) renderLately();
    el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 400, easing: 'ease-out' });
    // too long for the bar (phones): scroll it along once it's been read a bit
    const over = el.scrollWidth - win.clientWidth;
    newsT = 9;
    if (over > 0) {
      const secs = (over + 16) / 45;
      el.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-over - 16}px)` }], { duration: secs * 1000, delay: 1800, easing: 'linear', fill: 'forwards' });
      newsT = 9 + secs;
    }
  }

  // ---- barn cats --------------------------------------------------------------------
  // Only on a farm you've moved to (the 2nd onward), and only while someone's
  // playing: the page is showing and you've tapped or
  // pressed a key in the last 30 seconds, so a cat never costs you anything
  // while you're away. A cat creeps in toward the owlets; tap it to shoo it off
  // for a minute of hoots. If it gets there, the flock scatters and hoots at
  // half for 20 seconds.
  const CAT_ACTIVE_SECS = 30, CAT_CREEP = 9, CAT_SCARE_SECS = 20, CAT_FROM = 1e4;
  let cat = null, nextCat = 50 + Math.random() * 50, lastActive = -1e9, scaredUntil = 0;
  const scaredOn = () => performance.now() < scaredUntil;
  const playing = () => !document.hidden && (performance.now() - lastActive) / 1000 < CAT_ACTIVE_SECS;
  const modalOpen = () => !!document.querySelector('.og-dlg[open]') || !!infoFor || latelyOpen() || !$('#stats').classList.contains('hidden') || !$('#credits').classList.contains('hidden') || !$('#chart').classList.contains('hidden') || !$('#strange').classList.contains('hidden') || !$('#visitDone').classList.contains('hidden') || !$('#casino').classList.contains('hidden') || !$('#wishes').classList.contains('hidden');
  const catSize = () => Math.max(1.2, owl.r / 42);
  // The moon grows cat ears when one's on the way: a few seconds before it shows
  // up, and until it's shooed or gets through. ears goes from 0 to 1 and back.
  const EARS_EARLY = 4;
  let ears = 0, earsUp = false;
  function updateEars(dt) {
    ears = Math.max(0, Math.min(1, ears + (earsUp ? dt * 4 : -dt * 3)));
  }
  function drawMoonEars() {
    if (!ears || ending) return;
    const { mx, my, mr } = moonPos(), u = ears - 1, pop = 1 + 2.7 * u * u * u + 1.7 * u * u; // a little overshoot
    ctx.save(); ctx.lineJoin = 'round';
    for (const sg of [-1, 1]) {
      const twitch = Math.max(0, Math.sin(time * 2.3 + sg) - 0.8) * Math.sin(time * 28) * 0.5;
      ctx.save();
      ctx.translate(mx, my); ctx.rotate(sg * 0.62 + twitch * 0.35);
      ctx.translate(0, -mr * 0.82); ctx.scale(mr, mr * Math.max(0.01, pop));
      ctx.beginPath(); ctx.moveTo(-0.46, 0.06); ctx.quadraticCurveTo(-0.3, -0.5, sg * 0.1, -0.86); ctx.quadraticCurveTo(0.34, -0.45, 0.46, 0.06); ctx.quadraticCurveTo(0, -0.12, -0.46, 0.06);
      ctx.fillStyle = '#fef9c3'; ctx.fill();
      ctx.lineWidth = 0.07; ctx.strokeStyle = '#3b2f14'; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-0.24, -0.1); ctx.quadraticCurveTo(-0.14, -0.4, sg * 0.07, -0.62); ctx.quadraticCurveTo(0.2, -0.36, 0.24, -0.1); ctx.closePath();
      ctx.fillStyle = '#f472b6'; ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
  function updateCat(dt) {
    earsUp = !!cat && cat.mode === 'creep';
    if (!cat) {
      const cc = onLand('cats') ? landLv() : null;
      if (cc ? document.hidden || totalOwned() < 5 : !state.farms || !playing() || state.total < CAT_FROM) return;
      if (flip || ending || modalOpen()) return;
      nextCat -= dt;
      earsUp = nextCat < EARS_EARLY;
      if (nextCat > 0) return;
      nextCat = cc ? cc.every * (0.6 + Math.random() * 0.8) : 100 + Math.random() * 120;
      const dir = Math.random() < 0.5 ? 1 : -1, gy = groundY();
      cat = { dir, mode: 'creep', creep: cc ? cc.creep : CAT_CREEP, t: 0, x0: dir > 0 ? -40 : W + 40, x1: W / 2 - dir * W * 0.2, y: gy + (H - gy) * 0.3, x: dir > 0 ? -40 : W + 40 };
      sfx.meow();
      return;
    }
    const c = cat;
    if (c.mode === 'creep') {
      if (modalOpen()) return; // it waits while a card is open
      c.t += dt;
      const p = Math.min(1, c.t / c.creep), w = Math.PI * 2 * 3;
      c.x = c.x0 + (c.x1 - c.x0) * (p - Math.sin(p * w) / w * 0.85); // creep, pause, creep
      if (p >= 1) pounce();
    } else {
      c.x += c.dir * dt * (c.mode === 'flee' ? 520 : 300);
      c.t += dt;
      if (c.x < -80 || c.x > W + 80) cat = null;
    }
  }
  // How the flock takes it. Owlets hop out of a cat's way as it goes by and
  // wander back once it's past. If it gets there, every owl panics for as long
  // as the hooting is down: owlets bolt from the cat, then dash about and huddle
  // shivering, the hill owls flutter up, the ones in the sky fly faster and
  // wilder, and the choir stops singing. Only for looks.
  const PANIC_VISIT_SECS = 4; // Cat Country's cats take owls instead of scaring them
  const skit = []; // per owlet: how far it is from its usual spot, and what it's up to
  let fear = 0, flyT = 0, panicUntil = 0, fled = null;
  const tremble = i => fear ? Math.sin(time * 50 + i * 2) * 1.6 * fear : 0;
  function flutter(x, i) { // a hill owl: a hop as the cat goes by below, up and about in a panic
    const near = cat ? Math.max(0, 1 - Math.abs(x - cat.x) / (40 * catSize())) : 0;
    return {
      x: x + Math.sin(time * 2.1 + i * 2.7) * W * 0.05 * fear,
      up: near * Math.abs(Math.sin(time * 9 + i)) * 9 * (1 - fear) + fear * H * (0.03 + 0.045 * (1 + Math.sin(time * 2.7 + i * 1.9))),
    };
  }
  function updateFear(dt) {
    const now = performance.now(), scared = !ending && (scaredOn() || now < panicUntil);
    fear = scared ? Math.min(1, fear + dt * 5) : Math.max(0, fear - dt * 0.8);
    flyT += dt * (1 + 2.5 * fear);
    const n = owletCount(), gy = groundY(), gh = H - gy;
    skit.length = Math.min(skit.length, n);
    for (let i = 0; i < n; i++) {
      const k = skit[i] || (skit[i] = { dx: 0, dy: 0, lift: 0, hopT: 0, near: false, face: 0, shiver: 0, goal: null, wait: 0 });
      if (!cat && !scared && !k.goal && !k.dx && !k.dy && !k.hopT) continue;
      const b = owletBase(i);
      k.shiver = 0;
      if (scared) {
        if (!k.goal) { // off it bolts, away from the cat
          const x = b.x + k.dx, from = fled === null ? W / 2 : fled, side = x < from ? -1 : 1;
          k.goal = { x: Math.max(W * 0.03, Math.min(W * 0.97, x + side * W * (0.15 + 0.4 * Math.random()))), y: gy + gh * (0.05 + 0.6 * Math.random()) };
          k.wait = Math.random() * 0.15; k.run = 0.8 + Math.random() * 0.6;
        }
        const x = b.x + k.dx, y = b.y + k.dy, gx = k.goal.x - x, gyy = k.goal.y - y, d = Math.hypot(gx, gyy);
        let nx = x, ny = y;
        if (k.wait > 0) { k.wait -= dt; k.shiver = 1; }
        else {
          const v = Math.min(d, Math.max(150, W * 0.35) * k.run * dt);
          if (d > 0) { nx += gx / d * v; ny += gyy / d * v; }
          if (Math.abs(gx) > 1) k.face = Math.sign(gx);
          if (!k.hopT) k.hopT = 0.34;
          if (d - v < 2) { // there: huddle a moment, then somewhere else
            k.wait = 0.3 + Math.random() * 1.1; k.run = 0.6 + Math.random() * 0.6;
            k.goal = { x: Math.max(W * 0.03, Math.min(W * 0.97, x + (Math.random() - 0.5) * W * 0.6)), y: gy + gh * (0.05 + 0.6 * Math.random()) };
          }
        }
        k.dx = nx - b.x; k.dy = ny - b.y; k.near = false;
      } else {
        k.goal = null;
        // step out of the cat's way: everything inside an oval around it is
        // squeezed out toward the edge
        let wx = 0, wy = 0, near = false;
        if (cat) {
          const rx = 38 * catSize(), ry = 21 * catSize(), cy = cat.y - 2;
          let ex = (b.x - cat.x) / rx, ey = (b.y - cy) / ry;
          const d = Math.hypot(ex, ey);
          if (d < 1) {
            near = true;
            if (Math.abs(ey) < 0.15) ey = i % 2 ? 0.15 : -0.15; // straight ahead: pick a side
            const l = Math.hypot(ex, ey), to = 0.75 + 0.25 * d;
            wx = cat.x + ex / l * to * rx - b.x; wy = cy + ey / l * to * ry - b.y;
          }
        }
        if (near && !k.near) {
          k.hopT = 0.34; k.face = Math.sign(b.x + wx - cat.x) || 1;
          if (Math.random() < 0.35) feathers(b.x, b.y - 6, 1);
        }
        k.near = near;
        const e = 1 - Math.exp(-dt * (near ? 11 : 1.8));
        k.dx += (wx - k.dx) * e; k.dy += (wy - k.dy) * e;
        if (!near) {
          if (Math.abs(k.dx) < 0.5 && Math.abs(k.dy) < 0.5) k.dx = k.dy = k.face = 0;
          else if (Math.abs(k.dx) > 6) k.face = -Math.sign(k.dx); // heading home
          else k.face = 0;
        }
      }
      k.hopT = Math.max(0, k.hopT - dt);
      k.lift = Math.sin(Math.min(1, k.hopT / 0.34) * Math.PI) * (scared ? 5 : 11);
    }
  }
  function calmFlock() { skit.length = 0; fear = 0; panicUntil = 0; }
  function shooCat() {
    const c = cat, gift = land ? hps() * 6 + 10 : Math.max(100, hps() * 60);
    c.mode = 'flee'; c.dir = -c.dir; c.t = 0;
    earn(gift);
    tally('catsShooed');
    state.catRun++; state.catRunBest = Math.max(state.catRunBest, state.catRun);
    burst(c.x, c.y - 10, 24, ['#fde68a', '#ffffff', '#94a3b8'], 200);
    rings.push({ x: c.x, y: c.y, r0: 8, r1: 60, life: 0.45, max: 0.45, color: '#fde68a' });
    floatText(c.x, c.y - 40, 'Shoo!', '#ffffff', 26);
    floatText(c.x, c.y - 16, `+${fmt(gift)}`, '#fde047', 20);
    sfx.shoo();
    toast(`<b>Shoo!</b> The cat runs off. <b>+${fmt(gift)}</b> hoots`);
    shopDirty = true;
    save();
  }
  function pounce() {
    const c = cat;
    c.mode = 'leave'; c.dir = -c.dir; c.t = 0;
    fled = c.x;
    if (land) { panicUntil = performance.now() + PANIC_VISIT_SECS * 1000; scareOff(); return; }
    scaredUntil = performance.now() + CAT_SCARE_SECS * 1000;
    state.catRun = 0;
    feathers(W / 2, groundY() + (H - groundY()) * 0.3, 22);
    shake = Math.max(shake, 6);
    sfx.hiss();
    toast(`<b>A barn cat got to the flock!</b> They're too scared to hoot much: ×0.5 hoots for ${CAT_SCARE_SECS} seconds`);
  }
  // On Cat Country a cat that gets through costs you some of every kind.
  function scareOff() {
    let gone = 0;
    for (const p of FLOCK) { const n = Math.round(owned(p) * landLv().lose); if (n) { state.owned[p.id] -= n; gone += n; } }
    feathers(W / 2, groundY() + (H - groundY()) * 0.3, 30);
    shake = Math.max(shake, 8);
    sfx.hiss();
    toast(gone ? `<b>A cat got through!</b> It scared off ${gone.toLocaleString()} of the flock` : '<b>A cat got through!</b> Nobody left this time');
    shopDirty = true;
    save();
  }
  const overCat = p => cat && cat.mode === 'creep' && Math.hypot(p.x - cat.x, p.y - (cat.y - 6 * catSize())) < Math.max(30, 24 * catSize());
  // A slinking black cat with glowing eyes, facing dir.
  function drawCat() {
    if (!cat) return;
    const c = cat, s = catSize(), creeping = c.mode === 'creep', crouch = creeping ? 1 : 0;
    const step = Math.sin(time * (creeping ? 9 : 22));
    if (creeping) { // a pulsing ring says "tap me"
      ctx.strokeStyle = `rgba(253,224,71,${0.25 + 0.25 * Math.sin(time * 6)})`; ctx.lineWidth = 2;
      circle(ctx, c.x, c.y - 6 * s, 26 * s + 3 * Math.sin(time * 6)); ctx.stroke();
    }
    ctx.save(); ctx.translate(c.x, c.y); ctx.scale(c.dir * s, s);
    const fur = '#34313d', rim = 'rgba(203,213,225,0.4)';
    ctx.lineCap = 'round'; ctx.strokeStyle = fur;
    ctx.lineWidth = 3.2; // tail, swishing
    ctx.beginPath(); ctx.moveTo(-12, -2); ctx.quadraticCurveTo(-23, -5 + Math.sin(time * 3) * 3, -21, -16 + Math.sin(time * 3) * 4); ctx.stroke();
    ctx.lineWidth = 2.6; // legs
    for (const [lx, sg] of [[-9, 1], [-5, -1], [6, -1], [10, 1]]) { ctx.beginPath(); ctx.moveTo(lx, 2); ctx.lineTo(lx + step * 2.5 * sg, 9); ctx.stroke(); }
    ctx.fillStyle = fur; ctx.strokeStyle = rim; ctx.lineWidth = 0.8;
    const hy = -6 + crouch * 3;
    ctx.beginPath(); ctx.ellipse(0, -1 + crouch * 1.5, 13, 6.5 - crouch * 1.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(13, hy, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(9.3, hy - 3); ctx.lineTo(10.3, hy - 9.5); ctx.lineTo(13, hy - 4.6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(14, hy - 4.6); ctx.lineTo(17.2, hy - 8.8); ctx.lineTo(17.8, hy - 2.6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#facc15'; // eyes
    ctx.beginPath(); ctx.ellipse(14.5, hy - 0.8, 1.3, 1.05, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(17.2, hy - 0.6, 1.1, 1, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.fillRect(14.3, hy - 1.7, 0.45, 1.8); ctx.fillRect(17, hy - 1.5, 0.4, 1.7);
    ctx.restore();
    ctx.lineCap = 'butt';
  }

  // ---- the ending: The Great Hoot -----------------------------------------------------
  // Unlocked at the 13th full moon on a farm (1Qa hoots), costs 4Qa. It only happens if
  // you buy it, the card can be hidden, the scene can be skipped, and you keep
  // playing afterwards with the moon awake (×2 hoots on every farm).
  const MOON_END = 12, GREAT_COST = 4e15, END_LEN = 17; // about an hour of play after it unlocks
  let ending = null; // { t, fired: Set }
  function refreshEnd() {
    const show = state.endOn && !state.ended && !state.endHidden;
    $('#endBox').classList.toggle('hidden', !show);
    if (!show) return;
    const btn = $('#btnGreat');
    setText(btn, `Hoot to the moon · ${fmt(GREAT_COST)}`);
    btn.disabled = state.hoots < GREAT_COST || !!flip || !!ending;
  }
  $('#btnGreat').onclick = () => {
    if (state.hoots < GREAT_COST || ending || flip) return;
    if (!confirm('Play the ending?\n\nIt takes about 20 seconds and you can skip it. Afterwards you keep playing, with the moon awake: ×2 hoots on every farm.')) return;
    settle();
    state.hoots -= GREAT_COST;
    state.ended = true; state.creditsSeen = false;
    journal('The Great Hoot. For one night every owl on every farm hooted together, and the moon hooted back.');
    save();
    cat = null; golden = null; scheduleGolden();
    ending = { t: 0, fired: new Set() };
    document.body.classList.add('ending');
    $('#endSkip').classList.remove('hidden');
    shopDirty = true;
  };
  // Watch it again from the moon's sheet: free, no journal line, nothing saved.
  function replayEnding() {
    if (!state.ended || ending || flip) return;
    cat = null; golden = null; scheduleGolden();
    ending = { t: 0, fired: new Set(), replay: true };
    document.body.classList.add('ending');
    $('#endSkip').classList.remove('hidden');
    shopDirty = true;
  }
  $('#endHide').onclick = () => { state.endHidden = true; shopDirty = true; save(); toast('The Great Hoot is hidden. You can bring it back from the menu.'); };
  $('#endSkip').onclick = () => { if (ending) ending.t = END_LEN; else if (party) endParty(); };
  // Somewhere in the flock, for the chorus.
  function flockSpot() {
    const gy = groundY();
    return Math.random() < 0.5 ? { x: W * (0.05 + Math.random() * 0.9), y: gy + (H - gy) * (0.1 + Math.random() * 0.5) } : { x: W * (0.1 + Math.random() * 0.8), y: H * (0.2 + Math.random() * 0.3) };
  }
  function updateEnding(dt) {
    const e = ending;
    if (!e) return;
    e.t += dt;
    const once = (key, at, fn) => { if (e.t >= at && !e.fired.has(key)) { e.fired.add(key); fn(); } };
    // the big owl starts
    for (let i = 0; i < 5; i++) once(`owl${i}`, 0.2 + i * 0.6, () => {
      owl.pulse = 1; shake = Math.max(shake, 2 + i);
      rings.push({ x: owl.x, y: owl.y, r0: owl.r, r1: owl.r * (2 + i * 0.6), life: 0.8, max: 0.8, color: '#fde68a' });
      sfx.greatHoot(i);
    });
    // the whole flock joins in
    if (e.t > 3 && e.t < 7.5) {
      e.chorus = (e.chorus || 0) - dt;
      if (e.chorus <= 0) {
        e.chorus = 0.09;
        const p = flockSpot();
        rings.push({ x: p.x, y: p.y, r0: 4, r1: 30 + Math.random() * 40, life: 0.6, max: 0.6, color: SPARK_COLORS[Math.floor(Math.random() * 4)] });
        burst(p.x, p.y, 6, SPARK_COLORS, 90);
        sfx.chorus();
        if (Math.random() < 0.3) rockets.push({ x: W * Math.random(), y: H, vx: (Math.random() - 0.5) * 80, vy: -(H * 1.1 + Math.random() * H * 0.3), fuse: 0.7 + Math.random() * 0.4, color: SPARK_COLORS[Math.floor(Math.random() * 4)] });
        owl.pulse = 1;
      }
    }
    once('hush', 7.5, () => sfx.hush());
    once('wake', 10.6, () => sfx.moonWake());
    once('moonhoot', 12, () => {
      const m = endMoon();
      shake = 12;
      for (let i = 0; i < 4; i++) rings.push({ x: m.mx, y: m.my, r0: m.mr, r1: Math.max(W, H) * (0.5 + i * 0.25), life: 1 + i * 0.3, max: 1 + i * 0.3, color: '#fef9c3' });
      burst(m.mx, m.my, 80, ['#fef9c3', '#fde68a', '#ffffff'], 320);
      sfx.moonHoot();
    });
    once('credits', END_LEN, showCredits);
  }
  // The moon rises to the middle and grows while the flock goes quiet.
  function endMoon() {
    const m = moonPos(), k = ending ? Math.max(0, Math.min(1, (ending.t - 7) / 3)) : 0, e = k * k * (3 - 2 * k);
    const big = Math.min(W, H) * 0.15;
    return { mx: m.mx + (W / 2 - m.mx) * e, my: m.my + (Math.max(big + 34, H * 0.24) - m.my) * e, mr: m.mr + (big - m.mr) * e };
  }
  // The moon's owl face: once it's awake, it stays awake.
  function drawMoonFace(c, mx, my, mr, open) {
    if (open <= 0) return;
    const blink = state.ended && !ending && Math.sin(time * 0.7) > 0.985 ? 0.15 : 1;
    const look = pointer.x !== null ? Math.atan2(pointer.y - my, pointer.x - mx) : Math.atan2(owl.y - my, owl.x - mx);
    for (const sg of [-1, 1]) {
      const ex = mx + sg * mr * 0.34, ey = my - mr * 0.12, er = mr * 0.23;
      c.save(); c.translate(ex, ey); c.scale(1, open * blink);
      c.fillStyle = '#fffbeb'; c.strokeStyle = 'rgba(120,90,30,0.55)'; c.lineWidth = Math.max(1, mr * 0.04);
      circle(c, 0, 0, er); c.fill(); c.stroke();
      c.fillStyle = '#1e1b2e'; circle(c, Math.cos(look) * er * 0.35, Math.sin(look) * er * 0.35, er * 0.52); c.fill();
      c.restore();
    }
    c.fillStyle = '#f59e0b'; // beak
    c.beginPath(); c.moveTo(mx - mr * 0.09, my + mr * 0.08); c.lineTo(mx + mr * 0.09, my + mr * 0.08); c.lineTo(mx, my + mr * 0.28); c.closePath(); c.fill();
  }
  function drawEnding() {
    const e = ending;
    if (!e) return;
    const dark = Math.min(0.55, Math.max(0, (e.t - 2.5) / 3) * 0.55) * (e.t > 12 ? Math.max(0.35, 1 - (e.t - 12) / 2) : 1);
    ctx.fillStyle = `rgba(2,6,15,${dark})`; ctx.fillRect(-12, -12, W + 24, H + 24);
    if (e.t >= 7) {
      const m = endMoon();
      const g = ctx.createRadialGradient(m.mx, m.my, m.mr * 0.6, m.mx, m.my, m.mr * 3.2);
      g.addColorStop(0, 'rgba(254,249,195,0.45)'); g.addColorStop(1, 'rgba(254,249,195,0)');
      ctx.fillStyle = g; circle(ctx, m.mx, m.my, m.mr * 3.2); ctx.fill();
      ctx.fillStyle = '#fef9c3'; circle(ctx, m.mx, m.my, m.mr); ctx.fill();
      ctx.fillStyle = 'rgba(203,213,225,0.35)';
      for (const [dx, dy, r] of [[-0.3, -0.2, 0.18], [0.25, 0.15, 0.13], [-0.05, 0.35, 0.1]]) { circle(ctx, m.mx + dx * m.mr, m.my + dy * m.mr, r * m.mr); ctx.fill(); }
      drawMoonFace(ctx, m.mx, m.my, m.mr, Math.max(0, Math.min(1, (e.t - 10.4) / 0.6)));
    }
    if (e.t >= 12 && e.t < 12.5) { ctx.fillStyle = `rgba(255,255,240,${0.6 * (1 - (e.t - 12) / 0.5)})`; ctx.fillRect(-12, -12, W + 24, H + 24); }
    const lines = [[12.8, 'For one night, every owl on every farm hooted together.'], [14.6, 'And the moon hooted back.']];
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const size = Math.max(15, Math.min(26, W / 30)), y0 = H * 0.78;
    lines.forEach(([at, text], i) => {
      if (e.t < at) return;
      if (!e.fired.has(`line${i}`)) { e.fired.add(`line${i}`); if (e.t < at + 0.5) sfx.endLine(i); }
      ctx.globalAlpha = Math.min(1, (e.t - at) / 0.8);
      ctx.font = `${i ? 800 : 600} ${Math.round(size * (i ? 1.2 : 1))}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(2,6,15,0.85)';
      wrapText(text, W / 2, y0 + i * size * 1.9, W - 40, size * 1.25, true);
      ctx.fillStyle = i ? '#fde68a' : '#e2e8f0';
      wrapText(text, W / 2, y0 + i * size * 1.9, W - 40, size * 1.25, false);
    });
    ctx.globalAlpha = 1;
  }
  // Centred text that wraps to maxW (phones are narrow).
  function wrapText(text, x, y, maxW, lineH, stroke) {
    const words = text.split(' '), out = [];
    let line = '';
    for (const w of words) { const t = line ? `${line} ${w}` : w; if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
    out.push(line);
    out.forEach((l, i) => { const yy = y + (i - (out.length - 1) / 2) * lineH; if (stroke) ctx.strokeText(l, x, yy); else ctx.fillText(l, x, yy); });
  }
  function showCredits() {
    $('#endSkip').classList.add('hidden');
    const n = FLOCK.reduce((a, p) => a + owned(p), 0);
    $('#creditStats').innerHTML = [
      ['Hoots, every farm', fmt(state.allTotal)],
      ['Owl taps', state.clicks.toLocaleString()],
      ['Farms', String(state.farms + 1)],
      ['Flock on this farm', n.toLocaleString()],
      ['Golden owls caught', state.golden.toLocaleString()],
      ['Cats shooed', state.catsShooed.toLocaleString()],
      ['Achievements', `${state.ach.length} of ${ACH.length}`],
      ['Playing since', new Date(state.started).toLocaleDateString()],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    $('#credits').classList.remove('hidden');
    sfx.endChord();
  }
  $('#btnKeep').onclick = () => {
    $('#credits').classList.add('hidden');
    state.creditsSeen = true;
    const replay = ending && ending.replay;
    ending = null;
    document.body.classList.remove('ending');
    if (replay) { shopDirty = true; return; }
    glowT.all = time + GLOW_SECS;
    toast('<b>The moon is awake.</b> ×2 hoots on every farm, for good. Keep hooting!', 6000);
    shopDirty = true;
    save();
  };

  // ---- every achievement: a party ---------------------------------------------------
  // Every star you've earned flies into one big star, then it bursts into fireworks
  // and confetti. It plays once when the last one lands, and again from the menu.
  const PARTY_LEN = 9.5, PARTY_FLASH = 4.2;
  let party = null, partyWaiting = false;
  const allAch = () => state.ach.length >= ACH.length;
  function startParty(replay, kind = 'ach') {
    if (party || ending) return;
    const n = kind === 'sky' ? STARS_ALL : ACH.length;
    party = { t: 0, n, kind, landed: 0, fired: new Set(), conf: [], replay,
      stars: Array.from({ length: n }, (_, i) => ({ a: Math.random() * Math.PI * 2, at: 0.3 + i * (3.2 / n), done: false })) };
    $('#endSkip').classList.remove('hidden');
    if (kind === 'ach') {
      state.partied = true;
      if (!replay) journal('Every achievement, every one. The whole farm threw a party.');
    }
  }
  function endParty() {
    party = null;
    if (!ending) $('#endSkip').classList.add('hidden');
  }
  // the big star sits a little above the middle
  const partySpot = () => ({ x: W / 2, y: H * 0.4, r: Math.min(W, H) * 0.15 });
  function starPath(c, x, y, r, rot) {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = rot - Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
      c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    c.closePath();
  }
  // Once the moon is awake (and the credits are done), new visitors come.
  function updateLate() {
    if (!state.ended || state.lateSeen || ending || flip || party || !state.creditsSeen || modalOpen()) return;
    state.lateSeen = true;
    shopDirty = true;
    journal('With the moon awake, new visitors gather: snowy owls, shooting stars, and a choir on the moon itself.');
    toast('<b>New in the shop:</b> Snowy Owls, Shooting Stars and Moon Choirs have come to hear the moon. More upgrades too, at 150, 200 and 250 of a kind.', 8000);
    save();
  }
  function updateParty(dt) {
    const e = party;
    if (!e) {
      if (partyWaiting && !mainFarm && !ending && !flip && !achT && !achQueue.length && !modalOpen()) { partyWaiting = false; startParty(false); }
      return;
    }
    e.t += dt;
    const once = (key, at, fn) => { if (e.t >= at && !e.fired.has(key)) { e.fired.add(key); fn(); } };
    const c = partySpot();
    e.stars.forEach((st, i) => {
      if (st.done || e.t < st.at + 0.8) return;
      st.done = true; e.landed++;
      burst(c.x, c.y, 5, ['#facc15', '#fde68a'], 90);
      sfx.partyTick(i, e.n);
    });
    once('flash', PARTY_FLASH, () => {
      shake = 10;
      for (let i = 0; i < 3; i++) rings.push({ x: c.x, y: c.y, r0: c.r, r1: Math.max(W, H) * (0.4 + i * 0.25), life: 0.9 + i * 0.3, max: 0.9 + i * 0.3, color: '#fde68a' });
      burst(c.x, c.y, 90, ['#facc15', '#fde68a', '#ffffff', ...SPARK_COLORS], 340);
      sfx.fanfare();
    });
    for (const [k, at, m] of [['r0', PARTY_FLASH, 8], ['r1', PARTY_FLASH + 1.1, 6], ['r2', PARTY_FLASH + 2.2, 6]]) once(k, at, () => {
      for (let i = 0; i < m; i++) rockets.push({ x: W * (0.1 + Math.random() * 0.8), y: H, vx: (Math.random() - 0.5) * 80, vy: -(H * 1.05 + Math.random() * H * 0.3), fuse: 0.6 + Math.random() * 0.5, color: SPARK_COLORS[Math.floor(Math.random() * 4)] });
    });
    // confetti
    if (e.t > PARTY_FLASH && e.t < PARTY_LEN - 2) {
      e.confT = (e.confT || 0) - dt;
      while (e.confT <= 0) {
        e.confT += 0.018;
        e.conf.push({ x: Math.random() * W, y: -10, vx: (Math.random() - 0.5) * 40, vy: 70 + Math.random() * 90, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 10,
          w: 4 + Math.random() * 4, h: 2 + Math.random() * 3, sway: Math.random() * 6, color: ['#facc15', '#fde68a', ...SPARK_COLORS, '#86efac'][Math.floor(Math.random() * 7)] });
      }
    }
    for (const p of e.conf) { p.x += (p.vx + Math.sin(e.t * 3 + p.sway) * 30) * dt; p.y += p.vy * dt; p.rot += p.spin * dt; }
    e.conf = e.conf.filter(p => p.y < H + 12);
    if (e.t >= PARTY_LEN) endParty();
  }
  function drawParty() {
    const e = party;
    if (!e) return;
    const fade = e.t > PARTY_LEN - 1.2 ? Math.max(0, (PARTY_LEN - e.t) / 1.2) : 1;
    ctx.fillStyle = `rgba(2,6,15,${0.5 * Math.min(1, e.t / 0.8) * fade})`; ctx.fillRect(-12, -12, W + 24, H + 24);
    const c = partySpot();
    // the stars flying in, swirling
    ctx.fillStyle = '#facc15';
    for (const st of e.stars) {
      if (st.done || e.t < st.at) continue;
      const k = (e.t - st.at) / 0.8, q = k * k, d = Math.max(W, H) * 0.75 * (1 - q), a = st.a + (1 - q) * 1.6;
      starPath(ctx, c.x + Math.cos(a) * d, c.y + Math.sin(a) * d, 7, st.a + k * 4); ctx.fill();
    }
    // the big star grows with every one that lands, then pops
    const pop = e.t >= PARTY_FLASH ? Math.max(0, 1 - (e.t - PARTY_FLASH) / 0.6) : 0;
    const r = c.r * (e.t < PARTY_FLASH ? 0.2 + 0.8 * e.landed / e.n : 1 + 0.35 * pop + 0.04 * Math.sin(e.t * 4));
    ctx.globalAlpha = fade * Math.min(1, e.t / 0.5);
    const g = ctx.createRadialGradient(c.x, c.y, r * 0.3, c.x, c.y, r * 2.6);
    g.addColorStop(0, 'rgba(253,230,138,0.5)'); g.addColorStop(1, 'rgba(253,230,138,0)');
    ctx.fillStyle = g; circle(ctx, c.x, c.y, r * 2.6); ctx.fill();
    starPath(ctx, c.x, c.y, r, Math.sin(e.t * 0.8) * 0.12);
    ctx.fillStyle = '#facc15'; ctx.fill();
    ctx.lineWidth = Math.max(2, r * 0.05); ctx.strokeStyle = '#fef3c7'; ctx.stroke();
    if (pop) { ctx.fillStyle = `rgba(255,255,240,${0.5 * pop})`; ctx.fillRect(-12, -12, W + 24, H + 24); }
    // confetti
    for (const p of e.conf) {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.cos(p.rot * 1.7));
      ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
    }
    // the words
    const lines = e.kind === 'sky'
      ? [[PARTY_FLASH + 0.3, 'Every star in the sky!'], [PARTY_FLASH + 1.1, `${e.n} of ${e.n} · the sky owl wakes: ×${SKY_ALL_X} hoots on every farm`]]
      : [[PARTY_FLASH + 0.3, 'Every achievement!'], [PARTY_FLASH + 1.1, `${e.n} of ${e.n} · +${e.n}% hoots on every farm`]];
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const size = Math.max(15, Math.min(26, W / 30)), y0 = Math.min(H - size * 3.2, c.y + c.r * 1.5 + size);
    lines.forEach(([at, text], i) => {
      if (e.t < at) return;
      ctx.globalAlpha = Math.min(1, (e.t - at) / 0.6) * fade;
      ctx.font = `${i ? 600 : 800} ${Math.round(size * (i ? 0.85 : 1.5))}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(2,6,15,0.85)';
      const y = y0 + i * size * 1.9;
      wrapText(text, W / 2, y, W - 40, size * 1.25, true);
      ctx.fillStyle = i ? '#e2e8f0' : '#fde68a';
      wrapText(text, W / 2, y, W - 40, size * 1.25, false);
    });
    ctx.globalAlpha = 1;
  }
  $('#btnParty').onclick = () => { $('#stats').classList.add('hidden'); startParty(true); };

  // ---- full moons, achievements and the journal -------------------------------------
  function journal(line) {
    state.journal.push(line);
    if (state.journal.length > 80) state.journal.splice(0, state.journal.length - 80);
  }
  function checkMoons(quiet) {
    if (mainFarm) return 0;
    let got = 0;
    while (state.total >= moonNeed(state.moons)) {
      const k = state.moons++, first = k >= state.maxMoons, unlock = moonUnlock(k);
      state.maxMoons = Math.max(state.maxMoons, state.moons);
      got++;
      if (first) journal(MOON_STORY[k] || MOON_LATE);
      let unlocked = null;
      if (k === MOON_HUNT && !state.huntOn) { state.huntOn = true; unlocked = unlock; }
      if (k === MOON_FARM && !state.farmOn) { state.farmOn = true; unlocked = unlock; }
      if (k === MOON_END && !state.endOn) { state.endOn = true; unlocked = unlock; }
      if (!quiet) fullMoonFx(k, first ? (MOON_STORY[k] || MOON_LATE) : null, unlocked);
    }
    if (got) shopDirty = true;
    return got;
  }
  function fullMoonFx(k, story, unlocked) {
    const { mx, my, mr } = moonPos();
    moonFlash = MOON_FLASH;
    sfx.moon();
    shake = Math.max(shake, 5);
    burst(mx, my, 40, ['#fef9c3', '#fde68a', '#ffffff'], 220);
    for (let i = 0; i < 3; i++) rings.push({ x: mx, y: my, r0: mr, r1: mr * (3 + i * 1.5), life: 0.7 + i * 0.25, max: 0.7 + i * 0.25, color: '#fef9c3' });
    glowT.all = time + GLOW_SECS;
    toast(`<b>Full moon ${k + 1}!</b> +${Math.round(moonBonus() * 100)}% hoots on this farm.` +
      (unlocked ? ` <b>Unlocked: ${unlocked}</b>` : '') + (story && state.wishSeen && k + 1 >= WISH_FROM ? ' <b>You can make a wish.</b>' : '') + (story ? `<span class="story">${story}</span>` : ''), story ? 7000 : 4200);
  }
  const achQueue = [];
  function checkAch(quiet) {
    if (mainFarm) return 0;
    let got = 0;
    for (const a of ACH) {
      if (state.ach.includes(a.id) || !a.test()) continue;
      state.ach.push(a.id); got++;
      if (!quiet) { achQueue.push(a); logHappening(`★ Achievement: <b>${a.name}</b>. ${a.desc} Reward: <b>+1% hoots</b> on every farm.`); }
    }
    if (got) { shopDirty = true; if (!quiet) showAch(); }
    if (got && !quiet && allAch()) partyWaiting = true; // after the last one's popup
    return got;
  }
  let achT = null;
  function showAch() {
    if (achT || !achQueue.length) return;
    const a = achQueue.shift(), el = $('#achPop');
    if (a.star) { // a star lit on the star chart
      el.innerHTML = a.done
        ? `<span class="ach-star">✦</span><span><b>${a.star.k.name} is complete!</b><small>${a.star.k.perk}</small></span>`
        : `<span class="ach-star">✦</span><span><b>A star is lit in ${a.star.k.name}</b><small>${a.star.desc} ×${STAR_X} hoots</small></span>`;
      el.classList.add('sky');
      sfx.star(a.done);
    } else {
      el.innerHTML = `<span class="ach-star">★</span><span><b>${a.name}</b><small>${a.desc} +1% hoots</small></span>`;
      el.classList.remove('sky');
      sfx.ach();
    }
    el.classList.remove('hidden');
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    achT = setTimeout(() => { el.classList.add('hidden'); achT = null; setTimeout(showAch, 150); }, a.done ? 4500 : 2800);
  }
  // Greyed out but still pressable, so a long press works on what you can't afford yet.
  function setOff(b, off) {
    if (b.classList.contains('off') === off) return;
    b.classList.toggle('off', off);
    b.setAttribute('aria-disabled', off ? 'true' : 'false');
  }

  // ---- info card --------------------------------------------------------------
  let infoFor = null; // { p } for the flock, { u } for an upgrade
  function openInfo(target) {
    infoFor = target;
    const { p, u, m, feast, moon } = target;
    paintIcon($('#infoIcon'), 56, c => {
      if (moon) {
        c.fillStyle = '#1c2643'; circle(c, 28, 28, 22); c.fill();
        moonLitPath(c, 28, 28, 22, moonProgress()); c.fillStyle = '#fef9c3'; c.fill();
        return;
      }
      if (m || feast) { drawMouseIcon(c, 56, feast); return; }
      if (u) { c.save(); c.scale(56 / 36, 56 / 36); drawUpgradeIcon(c, u); c.restore(); return; }
      drawArt(c, p, 28, 28, 52, 0.6, p.tower ? towerLevel(owned(p)) : 0);
      if (!revealed(p)) { c.globalCompositeOperation = 'source-atop'; c.fillStyle = '#0b1222'; c.fillRect(0, 0, 56, 56); }
    });
    txt.delete($('#infoList'));
    renderInfo();
    $('#infoSheet').classList.remove('hidden');
  }
  function closeInfo() { infoFor = null; $('#infoSheet').classList.add('hidden'); }
  // What an upgrade would change, worked out by trying it.
  function withUpgrade(id, fn) { upSet.add(id); try { return fn(); } finally { upSet.delete(id); } }
  function renderInfo() {
    const { p, u, m, feast, moon } = infoFor, rowsOut = [];
    let name, desc, cost, can, label;
    const wait = (need, have, rate) => need <= have ? 'now' : rate > 0 ? fmtTime((need - have) / rate) : '—';
    if (moon && land) {
      name = land.name;
      desc = land.rule;
      rowsOut.push(['Goal', `${fmt(landLv().goal)} hoots`], ['So far', fmt(goalHave())], ['Time here', fmtTime(state.visit.t)]);
      label = null; can = false;
    } else if (moon) {
      const f = moonProgress(), k = state.moons;
      name = `Moon ${k + 1}`;
      desc = `The moon fills as this farm hoots. Each full moon gives +${Math.round(moonBonus() * 100)}% hoots on this farm, and some unlock something new.`;
      rowsOut.push(['Filled', `${Math.floor(f * 100)}%`],
        ['Hoots to go', fmt(Math.max(0, moonNeed(k) - state.total))],
        ['At this rate', wait(moonNeed(k), state.total, hps())],
        ['Full moons here', String(k)],
        ['Moon bonus now', `+${Math.round(k * moonBonus() * 100)}%`]);
      if (!state.huntOn) rowsOut.push(['Unlocks next', `Hunting at moon ${MOON_HUNT + 1}`]);
      else if (!state.farmOn) rowsOut.push(['Unlocks next', `A new farm at moon ${MOON_FARM + 1}`]);
      else if (state.ended) rowsOut.push(['Next wish', `full moon ${Math.max(state.maxMoons + 1, WISH_FROM)}`]);
      else if (!state.endOn) rowsOut.push(['Unlocks next', k === MOON_END ? 'A surprise when this moon is full' : `A surprise at moon ${MOON_END + 1}`]);
      // after the ending, the moon can play it again (free, and nothing changes)
      label = state.ended ? 'Replay the ending' : null;
      can = state.ended && !ending && !flip;
    } else if (m || feast) {
      const c = feast ? feastCost() : m.cost;
      name = feast ? (feastOn() ? 'Extend the feast' : 'Feast') : m.name;
      desc = feast ? `Spend mice on a feast: ×${feastX()} hoots for ${feastSecs()} seconds. Another feast while one is on adds ${feastSecs()} seconds more (the ×${feastX()} doesn't stack). Each feast costs more than the last.` : `${m.desc} ${m.story}`;
      can = state.mice >= c && !(m && hasM(m.id));
      label = m && hasM(m.id) ? 'Bought' : `${feast && feastOn() ? `Add ${feastSecs()}s` : 'Buy'} · ${fmt(c)} mice`;
      rowsOut.push(['Costs', `${fmt(c)} mice`], ['You have', `${fmt(state.mice)} mice`],
        ['Mice per second', fmt(mps(), true)], ['Ready in', wait(c, state.mice, mps())]);
      if (feast) rowsOut.push(['Feast time left', feastOn() ? `${feastLeft()}s` : 'none'], ['Feasts here', String(state.feasts)]);
    } else if (p) {
      const rev = revealed(p), n = owned(p), k = TIERS.filter((t, i) => has(`${p.id}${i}`)).length;
      name = rev ? p.name : '? ? ?';
      desc = rev ? p.desc : `Earn ${fmt(Math.max(0, p.base / thrift() / 2 - state.total))} more hoots to find out what this is.`;
      const bn = buyCount(p);
      cost = price(p, bn);
      can = rev && state.hoots >= cost;
      label = rev ? `Buy${bn > 1 || !state.buyN ? ` ×${bn}` : ''} · ${fmt(cost)}` : 'Not yet';
      if (rev) {
        const all = n * eachHps(p), tot = baseHps();
        rowsOut.push(['You own', n.toLocaleString()],
          ['Each makes', rateText(eachHps(p))],
          ['All of them', `${rateText(all)}${tot > 0 && n ? ` (${Math.round(100 * all / tot)}% of yours)` : ''}`],
          ['Upgrades', `${k} of ${TIERS.length} (×${Math.pow(2, k)})`]);
        const next = TIERS.findIndex((t, i) => !has(`${p.id}${i}`) && n < t.need);
        if (next >= 0) rowsOut.push(['Next unlock', `${TIERS[next].name} at ${TIERS[next].need} owned`]);
        rowsOut.push(['Next one costs', fmt(price(p, 1))]);
      }
    } else {
      name = u.name; desc = u.desc; cost = u.cost;
      can = !has(u.id) && state.hoots >= cost;
      label = has(u.id) ? 'Bought' : `Buy · ${fmt(cost)}`;
      const [h0, c0, w0] = [baseHps(), clickPower(), winChance()];
      const [h1, c1, w1] = withUpgrade(u.id, () => [baseHps(), clickPower(), winChance()]);
      if (u.prod) {
        const q = FLOCK.find(f => f.id === u.prod);
        rowsOut.push([`Each ${q.name}`, `${rateText(eachHps(q))} → ${rateText(withUpgrade(u.id, () => eachHps(q)))}`],
          ['You own', owned(q).toLocaleString()]);
      }
      if (h1 !== h0 && !onLand('quiet')) rowsOut.push(['Hoots per second', `${fmt(h0, true)} → ${fmt(h1, true)}`]);
      if (c1 !== c0) rowsOut.push(['Per tap', `${fmt(c0, true)} → ${fmt(c1, true)}`]);
      if (w1 !== w0) rowsOut.push(['Owl-face odds', `${pct(w0)} → ${pct(w1)}`]);
      if (u.id === 'coin') rowsOut.push(['Odds', '50/50 to start']);
      if (u.art === 'luck') rowsOut.push(['Talons', `${UPGRADES.filter(x => x.art === 'luck' && has(x.id)).length} of ${luckMax()}`]);
      if (u.id === 'gold0') rowsOut.push(['Golden owls', 'about every 1½–3½ min → ¾–1¾ min']);
      if (u.id === 'gold1') rowsOut.push(['Golden owls', 'stay 13s → 26s; gifts last 50% longer']);
      rowsOut.push(['You have', fmt(state.hoots)]);
    }
    setText($('#infoName'), name);
    setText($('#infoDesc'), desc);
    setHTMLc($('#infoList'), rowsOut.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join(''));
    const btn = $('#infoBuy');
    btn.classList.toggle('hidden', !label);
    if (label) setText(btn, label);
    btn.disabled = !can;
  }
  $('#infoBuy').onclick = () => {
    if (!infoFor) return;
    const { p, u, m, feast, moon } = infoFor;
    if (moon) { closeInfo(); replayEnding(); return; }
    if (p) buy(p, rows.find(r => r.p === p).b);
    else if (u) { if (buyUpgrade(u)) closeInfo(); }
    else if (m) { if (buyProj(m)) closeInfo(); }
    else if (feast) holdFeast();
    shopDirty = true;
  };
  $('#infoClose').onclick = closeInfo;
  $('#infoSheet').addEventListener('click', ev => { if (ev.target.id === 'infoSheet') closeInfo(); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && infoFor) closeInfo(); });
  let upSig = null, upRows = [];
  function drawUpgradeIcon(c, u) {
    if (u.art === 'click') {
      c.save(); c.translate(18, 19); c.scale(1.05, 1.05);
      drawEnemyShape(c, OWL_DEF, 0, 0, Math.PI / 2, 0.3, 0, OWL_DEF.color);
      c.restore();
    } else if (u.art === 'coin' || u.art === 'luck') {
      c.save(); c.translate(18, 19);
      drawCoin(c, 14, true);
      c.restore();
      if (u.art === 'luck') { // a green clover leaf of luck
        c.fillStyle = '#4ade80';
        for (let a = 0; a < 4; a++) { circle(c, 8 + Math.cos(a * Math.PI / 2) * 3, 29 + Math.sin(a * Math.PI / 2) * 3, 2.6); c.fill(); }
      }
    } else if (u.art === 'gold') {
      c.save(); c.translate(18, 20); c.scale(0.95, 0.95);
      c.shadowColor = '#facc15'; c.shadowBlur = 8;
      drawEnemyShape(c, GOLD_DEF, 0, 0, Math.PI / 2, 0.2, 0, GOLD_DEF.color);
      c.restore();
    } else {
      drawArt(c, u.art, 18, 18, 34, 0.6, u.tier);
    }
    // little gold star in the corner
    c.fillStyle = '#facc15';
    polyPath(c, 30, 7, 5, 5, -Math.PI / 2); c.fill();
  }
  // older saves may still have ×100 picked
  function fixBuyN() {
    if (![0, 1, 5, 10].includes(state.buyN)) state.buyN = state.buyN >= 10 ? 10 : state.buyN >= 5 ? 5 : 1;
    document.querySelectorAll('#buyAmt button').forEach(x => x.classList.toggle('active', Number(x.dataset.n) === state.buyN));
  }
  fixBuyN();
  document.querySelectorAll('#buyAmt button').forEach(b => {
    b.onclick = () => {
      state.buyN = Number(b.dataset.n);
      document.querySelectorAll('#buyAmt button').forEach(x => x.classList.toggle('active', x === b));
      save();
    };
  });

  // ---- top counter, buff and toast -------------------------------------------
  let toastT = null;
  function toast(html, ms = 4200) {
    logHappening(html);
    const el = $('#toast');
    el.innerHTML = html;
    el.classList.remove('hidden');
    el.style.top = '';
    refreshCounter(); // a pill this message is about, before finding room below it
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    clearTimeout(toastT);
    toastT = setTimeout(() => el.classList.add('hidden'), ms);
  }
  // Keep the message below the pills (frenzy, storm, feast), however many rows
  // they take. It only moves down while it's up, so it doesn't bob about.
  function placeToast() {
    const el = $('#toast');
    if (el.classList.contains('hidden')) return;
    const c = $('.counter'), top = Math.min(c.offsetTop + c.offsetHeight + 8, H - el.offsetHeight - 4);
    if (top > el.offsetTop) el.style.top = `${top}px`;
  }
  // The rate shown counts taps too, and glides to new values so you see it climb.
  let rateShown = 0, tapsNow = 0;
  function updateRate(dt) {
    tapsNow = tapRate();
    const target = hps() + tapsNow;
    rateShown += (target - rateShown) * Math.min(1, dt * 5);
    if (Math.abs(target - rateShown) <= target * 0.002) rateShown = target;
  }
  function refreshCounter() {
    setText($('#hoots'), fmt(shownHoots()));
    setText($('#hootsWord'), Math.floor(shownHoots()) === 1 ? 'hoot' : 'hoots');
    setText($('#hps'), fmt(rateShown, true));
    const tr = $('#tapRate');
    tr.classList.toggle('hidden', tapsNow <= 0);
    if (tapsNow > 0) setText(tr, `+${fmt(tapsNow, true)} from taps`);
    const chips = [];
    for (const k of ['frenzy', 'storm']) if (buffOn(k)) chips.push(['', `${buffs[k].label} · ${Math.ceil((buffs[k].until - performance.now()) / 1000)}s`]);
    if (scaredOn()) chips.push(['scared', `Scattered by a cat: ×0.5 hoots · ${Math.ceil((scaredUntil - performance.now()) / 1000)}s`]);
    if (land) {
      const L = landLv();
      if (L.secs) chips.push([L.secs - state.visit.t < 60 ? 'late' : 'land', `Sunrise in ${fmtTime(Math.max(0, Math.ceil(L.secs - state.visit.t)))}`]);
      if (onLand('owlets')) chips.push([state.visit.awake < 0.35 ? 'late' : 'land', `Owlets ${Math.round(state.visit.awake * 100)}% awake`]);
    }
    if (hotWins()) chips.push(['hot', `Hot coin: ${hotWins()} ${hotWins() === 1 ? 'win' : 'wins'}, ×${hotMult().toFixed(1).replace('.0', '')} hoots · ${fmtTime(Math.ceil((state.hotUntil - Date.now()) / 1000))}`]);
    if (idleOn()) chips.push(['land', `Night Shift: ×${charm('nap')} hoots`]);
    if (feastOn()) chips.push(['feast', `Feast: ×${feastX()} hoots · ${feastLeft()}s`]);
    setHTMLc($('#buffs'), chips.map(([c, t]) => `<span class="buff ${c}">${t}</span>`).join(''));
    placeToast();
  }

  // ---- stats, moving and starting over -------------------------------------
  function openStats() { atHome(fillStats); } // always your real farm's
  function fillStats() {
    const n = FLOCK.reduce((a, p) => a + owned(p), 0);
    const rowsHtml = [
      ['Hoots', fmt(shownHoots())],
      ['Per second', fmt(hps(), true)],
      ['Per tap', fmt(clickPower(), true)],
      ['All-time hoots', fmt(state.total)],
      ['Hoots from tapping', fmt(state.clickTotal)],
      ['Owl taps', state.clicks.toLocaleString()],
      ['Golden owls caught', state.golden.toLocaleString()],
      ['Wagers won', `${state.wagersWon.toLocaleString()} of ${state.wagers.toLocaleString()}`],
      ['Net from wagers', `${state.wagerNet < 0 ? '−' : '+'}${fmt(Math.abs(state.wagerNet))}`],
      ['Biggest win', fmt(state.wagerBest)],
      ['Owl-face odds', pct(winChance())],
      ['Flock & farm', n.toLocaleString()],
      ['Upgrades', `${upSet.size} of ${UPGRADES.length}`],
      ['Best tap streak', `×${state.bestStreak}`],
      ...(state.farms ? [['Cats shooed', state.catsShooed.toLocaleString()]] : []),
      ...(state.ended ? [['The moon', 'awake (×2 hoots)']] : []),
      ...(state.wishes.length ? [['Moon wishes', String(state.wishes.length)]] : []),
      ['Full moons here', `${state.moons} (+${Math.round(state.moons * moonBonus() * 100)}%)`],
      ...(state.huntOn ? [['Mice', fmt(state.mice)], ['Feasts here', String(state.feasts)]] : []),
      ['Golden feathers', `${state.feathers.toLocaleString()} (+${Math.round(state.feathers * FEATHER_BONUS * 100)}%)`],
      ['Farm', `${state.farms + 1}`],
      ['All hoots, every farm', fmt(state.allTotal)],
      ['Achievements', `${state.ach.length} of ${ACH.length} (+${state.ach.length}%)`],
      ['Playing since', new Date(state.started).toLocaleDateString()],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    $('#statList').innerHTML = rowsHtml;
    setText($('#achCount'), `${state.ach.length} of ${ACH.length}`);
    $('#achGrid').innerHTML = ACH.map(a => {
      const got = state.ach.includes(a.id);
      return `<span class="${got ? 'got' : ''}" title="${a.desc}">${got ? '★ ' : ''}${a.name}</span>`;
    }).join('');
    $('#journalList').innerHTML = state.journal.slice().reverse().map(l => `<li>${l}</li>`).join('');
    $('#endShowRow').classList.toggle('hidden', !(state.endOn && !state.ended && state.endHidden));
    $('#partyRow').classList.toggle('hidden', !(allAch() || state.partied) || !!party || !!ending);
    const b = backupFarm();
    $('#btnBackup').classList.toggle('hidden', !b);
    if (b) setText($('#btnBackup'), `Load backup · ${fmt(progress(b))}`);
    $('#stats').classList.remove('hidden');
  }
  $('#btnStats').onclick = openStats;
  $('#endShow').onclick = () => { state.endHidden = false; shopDirty = true; save(); $('#endShowRow').classList.add('hidden'); toast('The Great Hoot is back at the top of the shop.'); };
  function showMute() {
    const b = $('#btnMute');
    b.classList.toggle('muted', sfx.muted);
    b.setAttribute('aria-label', sfx.muted ? 'Turn sound on' : 'Mute sound');
    b.title = sfx.muted ? 'Sound off (M)' : 'Sound on (M)';
  }
  function toggleMute() { sfx.setMuted(!sfx.muted); showMute(); if (!sfx.muted) sfx.buy(); }
  $('#btnMute').onclick = toggleMute;
  // owldefensegame.com/ is Owl Defense itself, so the games page is on playowlgames.com.
  if (location.hostname.endsWith('owldefensegame.com')) $('#gamesLink').href = 'https://playowlgames.com/';
  document.addEventListener('keydown', ev => {
    if ((ev.key === 'm' || ev.key === 'M') && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !/INPUT|TEXTAREA/.test(ev.target.tagName)) toggleMute();
  });
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => { sfx.unlock(); lastActive = performance.now(); }, { capture: true });
  showMute();
  $('#btnClose').onclick = $('#statsX').onclick = () => $('#stats').classList.add('hidden');
  $('#stats').addEventListener('click', ev => { if (ev.target.id === 'stats') $('#stats').classList.add('hidden'); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') $('#stats').classList.add('hidden'); });
  $('#btnReset').onclick = () => {
    if (!confirm('Start over? Your hoots, flock and upgrades will be gone for good.')) return;
    allowSmaller = true; // the old farm stays in the backup copy
    mainFarm = null; mainUps = null; land = null;
    state = fresh(); upSet = new Set(); buffs = {}; golden = null; flip = null; scheduleGolden();
    streak = 0; arrivals.length = 0; huntMice.length = 0; rateShown = 0;
    rows.forEach(r => { r.sig = ''; }); upSig = null; projSig = null;
    save(); placeWager();
    $('#stats').classList.add('hidden');
    document.querySelectorAll('#buyAmt button').forEach(x => x.classList.toggle('active', Number(x.dataset.n) === 1));
  };
  $('#btnExport').onclick = async () => {
    save();
    const code = btoa(unescape(encodeURIComponent(JSON.stringify(mainFarm || state))));
    try { await navigator.clipboard.writeText(code); toast('Save code copied. Paste it into Owl Clicker on your other device.'); }
    catch (e) { prompt('Copy this save code:', code); }
  };
  $('#btnImport').onclick = () => {
    const code = prompt('Paste a save code. It replaces the farm you have now.');
    if (!code) return;
    let s = null;
    try { s = parseSave(decodeURIComponent(escape(atob(code.trim())))); } catch (e) { /* not base64 */ }
    if (!s) { alert("That save code didn't work. Check you copied all of it."); return; }
    loadFarm(s);
  };
  // On the Coin Farm the coin is what you're there for, so its box goes to the top.
  function placeWager() {
    if (onLand('coin')) $('#visitBox').after($('#wagerBox')); else $('#huntBox').after($('#wagerBox'));
  }
  function loadFarm(s, msg = 'Farm loaded.') {
    mainFarm = null; mainUps = null; land = null; buffs = {}; flip = null; cat = null;
    state = Object.assign(fresh(), s); upSet = new Set(state.ups);
    state.casino = Object.assign(OwlCasino.blank(), state.casino);
    if (s.allTotal === undefined) state.allTotal = state.total;
    if (state.wagers > 0) upSet.add('coin');
    checkMoons(true); checkAch(true); fixBuyN();
    rows.forEach(r => { r.sig = ''; }); upSig = null; projSig = null;
    allowSmaller = true; // the farm it replaces stays in the backup copy if it was bigger
    save();
    $('#stats').classList.add('hidden');
    resumeVisit(); placeWager();
    toast(msg);
  }
  // The backup copy, when it holds a different or bigger farm than this one.
  function backupFarm() {
    let b = null;
    try { b = parseSave(localStorage.getItem(BACKUP_KEY)); } catch (e) { return null; }
    const main = mainFarm || state;
    return b && (b.started !== main.started || progress(b) > progress(main) * 1.05 + 1000) ? b : null;
  }
  $('#btnBackup').onclick = () => {
    const b = backupFarm();
    if (!b) return;
    if (!confirm(`Load the backup farm? ${fmt(progress(b))} hoots on every farm, ${(b.ach || []).length} achievements, saved ${new Date(b.lastSave).toLocaleString()}.\n\nIt replaces the farm you have now.`)) return;
    loadFarm(b, 'Backup farm loaded.');
  };

  // ---- saving and time away -------------------------------------------------
  if (state.pending) {
    const p = resolveWager(true);
    setTimeout(() => toast(p.win
      ? `Your last coin landed on the owl's face: <b>+${fmt(p.stake)}</b> hoots`
      : `Your last coin landed on the acorn: <b>−${fmt(p.stake)}</b> hoots`, 5000), 300);
  }
  {
    const away = Math.min(OFFLINE_CAP, (Date.now() - state.lastSave) / 1000);
    const gain = baseHps() * away, mice = mps() * away; // the hunters keep hunting too
    if (away > 30 && (gain >= 1 || mice >= 1)) {
      earn(gain); state.mice += mice; state.miceAll += mice;
      const caught = mice >= 1 ? `${gain >= 1 ? ' and' : ''} your hunters caught <b>${fmt(mice)}</b> mice` : '';
      setTimeout(() => toast(`While you were away (${fmtTime(away)}),${gain >= 1 ? ` your flock hooted <b>${fmt(gain)}</b> hoots` : ''}${caught}.`, 6000), 400);
    }
    save();
  }
  // A save from before full moons and achievements: catch up on them quietly.
  if (quietCatchUp) {
    const m = checkMoons(true), a = checkAch(true);
    if (m || a) setTimeout(() => toast(`New: <b>full moons</b> and <b>achievements</b>. Your farm has seen ${m} full moon${m === 1 ? '' : 's'} and earned ${a} achievement${a === 1 ? '' : 's'}. Tap the moon to see the next.`, 8000), 900);
    save();
  }
  if (readFailed) setTimeout(() => toast("<b>Couldn't read your saved farm.</b> This one won't be saved, so nothing gets written over it. Reload the page to try again.", 12000), 1200);
  else if (fromBackup) setTimeout(() => toast('<b>Your farm was restored from its backup copy.</b>', 8000), 1200);
  if (state.ended && !state.creditsSeen) { ending = { t: END_LEN, fired: new Set(['credits']) }; document.body.classList.add('ending'); showCredits(); }
  resumeVisit(); // the page was closed on a strange farm: carry on there
  setInterval(save, 5000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
  window.addEventListener('pagehide', save);

  // ---- the star chart: lighting stars ---------------------------------------------------
  // Once the moon is awake and has said hello (after the late flock's notice), the
  // chart opens with a toast. Stars are checked with the achievements and light
  // one at a time, each flying up from the owl to its place in the sky.
  let skyFlyers = []; // { s, t, x0, y0 }
  function updateSkyIntro() {
    if (!skyOpen() || state.skySeen || !state.lateSeen || ending || flip || party || !state.creditsSeen || modalOpen()) return;
    state.skySeen = true;
    shopDirty = true;
    journal('Now that it is awake, the moon shows the owls the stars: five constellations, waiting to be lit.');
    toast('<b>The star chart is open.</b> Five constellations of five stars, each one a goal. Every star you light gives ×1.2 hoots on every farm, for good.', 9000);
    save();
  }
  function checkSky(quiet) {
    if (!skyOpen() || (!state.skySeen && !quiet)) return 0;
    if (feastOn() && buffOn('frenzy')) state.feastFrenzy = true;
    let got = 0;
    for (const s of SKY_STARS) {
      if (lit(s.id) || starShare(s) < 1) continue;
      const doneBefore = skyDone(s.k);
      state.stars.push(s.id); got++;
      if (quiet) continue;
      const { x, y } = skyStarPos(s);
      skyFlyers.push({ s, t: 0, x0: owl.x, y0: owl.y - owl.r * 0.6, x, y });
      achQueue.push({ star: s, done: !doneBefore && skyDone(s.k) });
      logHappening(`✦ Star lit in ${s.k.name}: <b>${s.desc}</b> Reward: <b>×${STAR_X} hoots</b> on every farm.`);
      if (!doneBefore && skyDone(s.k)) {
        journal(`${s.k.name} shines in full over the farm. ${s.k.perk}`);
        logHappening(`✦ <b>${s.k.name}</b> is complete: ${s.k.perk}`);
      }
    }
    if (got) {
      shopDirty = true;
      if (!quiet) showAch();
      if (!quiet && allLit()) { skyWaiting = true; journal('Every star in the sky is lit, and the stars make an owl. The sky owl hoots: ×3 hoots on every farm.'); }
      save();
    }
    return got;
  }
  let skyWaiting = false; // the finale waits for the last star's popup
  function updateSky(dt) {
    for (const f of skyFlyers) {
      f.t += dt;
      if (f.t >= 1 && !f.landed) {
        f.landed = true;
        burst(f.x, f.y, 26, ['#fde68a', '#ffffff', '#c4b5fd'], 160);
        rings.push({ x: f.x, y: f.y, r0: 4, r1: 46, life: 0.7, max: 0.7, color: '#fde68a' });
        if (skyDone(f.s.k)) rings.push({ x: f.x, y: f.y, r0: 10, r1: 120, life: 1.1, max: 1.1, color: '#c4b5fd' });
        sfx.starLand();
      }
    }
    skyFlyers = skyFlyers.filter(f => f.t < 1.2);
    if (skyWaiting && !mainFarm && !party && !ending && !flip && !achT && !achQueue.length && !modalOpen()) { skyWaiting = false; startParty(false, 'sky'); }
  }
  // Where a constellation's stars sit on the field: a box of about 0.17 of the
  // field's width, kept clear of the big owl in the middle and the moon.
  function skyBox(k) {
    const s = Math.min(W, H) * 0.15, w = Math.min(W * 0.17, s * 1.35), h = s * 0.75;
    const x = k.at[0] < 0.5 ? W * k.at[0] : W * (k.at[0] + 0.18) - w;
    const top = TICKER_H + 8, y = top + (groundY() - top - h) * (k.at[1] - 0.05) / 0.62;
    return { x, y, w, h };
  }
  function skyStarPos(s) {
    const k = s.k, b = skyBox(k), [px, py] = k.pts[k.stars.indexOf(s)];
    return { x: b.x + px * b.w, y: b.y + py * b.h };
  }
  function drawConstellation(c, k, b, t, bright) {
    const P = k.pts.map(([px, py]) => [b.x + px * b.w, b.y + py * b.h]), done = skyDone(k);
    c.lineCap = 'round';
    for (const [i, j] of k.lines) {
      const on = lit(k.stars[i].id) && lit(k.stars[j].id);
      c.strokeStyle = on ? `rgba(253,230,138,${done ? 0.55 : 0.35})` : 'rgba(203,213,225,0.08)';
      c.lineWidth = on ? (done ? 1.6 : 1.2) : 1;
      c.beginPath(); c.moveTo(P[i][0], P[i][1]); c.lineTo(P[j][0], P[j][1]); c.stroke();
    }
    k.stars.forEach((s, i) => {
      const [x, y] = P[i];
      if (!lit(s.id) || skyFlyers.some(f => f.s === s && !f.landed)) {
        c.globalAlpha = bright ? 0.6 : 0.28; c.fillStyle = '#cbd5e1'; circle(c, x, y, 1.4); c.fill(); c.globalAlpha = 1;
        return;
      }
      const tw = 0.85 + 0.15 * Math.sin(t * 2.1 + i * 1.7 + k.at[1] * 9), r = Math.max(3, b.w * 0.045) * tw * (done ? 1.2 : 1);
      const g = c.createRadialGradient(x, y, 0, x, y, r * 3.2);
      g.addColorStop(0, 'rgba(253,230,138,0.45)'); g.addColorStop(1, 'rgba(253,230,138,0)');
      c.fillStyle = g; circle(c, x, y, r * 3.2); c.fill();
      starPath(c, x, y, r, t * 0.3 + i);
      c.fillStyle = done ? '#fde68a' : '#fef3c7'; c.fill();
    });
    if (done && !bright) { // its name under it in the sky, once complete
      c.font = `600 ${Math.max(9, Math.round(b.w * 0.09))}px -apple-system, BlinkMacSystemFont, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'top'; c.fillStyle = 'rgba(253,230,138,0.5)';
      c.fillText(k.name, b.x + b.w / 2, b.y + b.h + 6);
    }
  }
  function drawSkyChart() {
    if (!skyOpen() || !state.skySeen || (ending && !ending.replay)) return;
    for (const k of SKY) drawConstellation(ctx, k, skyBox(k), time, false);
    // stars on their way up
    for (const f of skyFlyers) {
      if (f.landed) continue;
      const q = 1 - Math.pow(1 - Math.min(1, f.t), 3), arc = Math.sin(q * Math.PI) * 60;
      const x = f.x0 + (f.x - f.x0) * q, y = f.y0 + (f.y - f.y0) * q - arc;
      ctx.fillStyle = '#fde68a'; starPath(ctx, x, y, 6, f.t * 8); ctx.fill();
      if (Math.random() < 0.6) parts.push({ kind: 'spark', x, y, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30, life: 0.5, max: 0.9, color: '#fde68a', size: 1.6 });
    }
  }

  // ---- the star chart: in the shop and on its card ----------------------------------------
  function refreshSkyBox() {
    const show = skyOpen() && state.skySeen;
    $('#skyBox').classList.toggle('hidden', !show);
    if (!show) return;
    const n = state.stars.length;
    setText($('#skyCount'), `${n} of ${STARS_ALL} · ×${skyMult() < 100 ? skyMult().toFixed(2) : fmt(skyMult())} hoots`);
    // the next star in each constellation (they go roughly easiest first), the three furthest along
    const next = SKY.map(k => k.stars.find(s => !lit(s.id))).filter(Boolean).sort((a, b) => starShare(b) - starShare(a)).slice(0, 3);
    setHTMLc($('#skyNext'), next.length ? next.map(s => goalRow(s)).join('') : '<p class="small muted">Every star is lit. The sky owl watches over the farm.</p>');
  }
  function goalRow(s, inChart) {
    const on = lit(s.id), share = starShare(s), nums = on ? 'Lit' : starNums(s);
    return `<div class="goal${on ? ' lit' : ''}"><span class="g-star">${on ? '★' : '☆'}</span><span class="g-text">${s.desc}<small>${inChart ? nums : `${s.k.name} · ${nums}`}</small></span>` +
      (on ? '' : `<span class="g-bar"><i style="width:${(share * 100).toFixed(1)}%"></i></span>`) + '</div>';
  }
  const chartOpen = () => !$('#chart').classList.contains('hidden');
  function renderChart() {
    const n = state.stars.length;
    setHTMLc($('#chartSum'), `<b>${n} of ${STARS_ALL}</b> stars lit: <b>×${skyMult() < 100 ? skyMult().toFixed(2) : fmt(skyMult())}</b> hoots on every farm. Each star gives ×${STAR_X}; a whole constellation adds its perk${allLit() ? '. The sky owl is awake: ×3 more.' : ', and lighting all 25 wakes the sky owl for ×3 more.'}`);
    $('#btnSkyParty').classList.toggle('hidden', !allLit());
    const list = $('#chartList');
    if (!list.children.length) list.innerHTML = SKY.map(k => `<section class="const" data-k="${k.id}"><div class="const-head"><canvas></canvas><div><h3></h3><p class="perk small"></p></div></div><div class="const-goals"></div></section>`).join('');
    SKY.forEach((k, i) => {
      const sec = list.children[i], done = skyDone(k), m = k.stars.filter(s => lit(s.id)).length;
      sec.classList.toggle('done', done);
      setHTMLc(sec.querySelector('h3'), `${k.name} <span class="muted small">${m} of 5</span>`);
      setHTMLc(sec.querySelector('.perk'), `${done ? '✓ ' : 'All five: '}${k.perk}`);
      setHTMLc(sec.querySelector('.const-goals'), k.stars.map(s => goalRow(s, true)).join(''));
      const sig = `${m}`;
      if (sec.dataset.sig !== sig) {
        sec.dataset.sig = sig;
        paintIcon(sec.querySelector('canvas'), 64, c => {
          drawConstellation(c, k, { x: 7, y: 14, w: 50, h: 34 }, 0, true);
        });
      }
    });
  }
  $('#btnSkyParty').onclick = () => { showChart(false); startParty(true, 'sky'); };
  function showChart(open) {
    $('#chart').classList.toggle('hidden', !open);
    if (open) renderChart();
  }
  $('#btnSky').onclick = () => showChart(true);
  $('#chartX').onclick = $('#chartClose').onclick = () => showChart(false);
  $('#chart').addEventListener('click', ev => { if (ev.target.id === 'chart') showChart(false); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && chartOpen()) showChart(false); });

  // ---- moon wishes: the shop box and the card ---------------------------------------------
  function updateWishes() {
    if (mainFarm || state.wishSeen || !wishesLeft() || ending || flip || party || !state.creditsSeen || modalOpen()) return;
    state.wishSeen = true;
    shopDirty = true;
    journal('The moon has heard so much hooting that it starts taking requests.');
    toast('<b>The moon is granting wishes.</b> Tap it to make one', 7000);
    save();
  }
  function refreshWishes() {
    const show = !mainFarm && state.wishSeen && wishesEarned() > 0, left = wishesLeft();
    $('#wishBox').classList.toggle('hidden', !show);
    if (!show) return;
    setText($('#wishCount'), `${state.wishes.length} made`);
    setText($('#btnWish'), left ? `Make a wish${left > 1 ? ` (${left} waiting)` : ''}` : 'See your wishes');
    $('#btnWish').classList.toggle('ready', left > 0);
  }
  const wishRow = (w, l, pick) => `<div class="wish"><span class="wi" aria-hidden="true">${w.icon}</span><span class="w-text"><b>${w.name}</b>${w.text(l)}</span>` +
    (pick ? `<button class="sky-btn" data-w="${w.id}" aria-label="Wish for ${w.name}">Wish</button>` : '') + '</div>';
  function showWishes(open) {
    $('#wishes').classList.toggle('hidden', !open);
    if (!open) return;
    const left = wishesLeft(), offer = wishOffer(), made = WISHES.filter(w => wish(w.id));
    if (left) save(); // these three are the three
    $('#wishSum').textContent = left ? 'Pick one. You keep it on every farm.' : `Your next wish comes with full moon ${Math.max(state.maxMoons + 1, WISH_FROM)}.`;
    $('#wishOffer').innerHTML = offer.map(w => wishRow(w, wish(w.id) + 1, true)).join('');
    $('#wishMadeHead').classList.toggle('hidden', !made.length);
    $('#wishMade').innerHTML = made.map(w => wishRow(w, wish(w.id))).join('');
    $('#wishes .card').scrollTop = 0;
  }
  function makeWish(id) {
    const w = wishOffer().find(x => x.id === id);
    if (!w) return;
    state.wishes.push(id);
    state.wishOffer = [];
    showWishes(false); // one at a time, so a double tap can't spend two
    const { mx, my, mr } = moonPos(), l = wish(id);
    journal(`The owls wish on the moon: ${w.name.toLowerCase()}. The moon thinks it over, and nods.`);
    moonFlash = MOON_FLASH;
    glowT.all = time + GLOW_SECS;
    sfx.moon();
    burst(mx, my, 40, ['#fef9c3', '#c4b5fd', '#ffffff'], 220);
    for (let i = 0; i < 3; i++) rings.push({ x: mx, y: my, r0: mr, r1: mr * (3 + i * 1.5), life: 0.7 + i * 0.25, max: 0.7 + i * 0.25, color: '#c4b5fd' });
    toast(`<b>Wish granted: ${w.name}.</b> ${w.text(l)}`, 6000);
    shopDirty = true;
    save();
  }
  $('#wishOffer').addEventListener('click', ev => { const b = ev.target.closest('[data-w]'); if (b) makeWish(b.dataset.w); });
  $('#btnWish').onclick = () => showWishes(true);
  $('#wishX').onclick = $('#wishClose').onclick = () => showWishes(false);
  $('#wishes').addEventListener('click', ev => { if (ev.target.id === 'wishes') showWishes(false); });
  $('#jar').innerHTML = JAR_SVG + '<b id="jarN"></b>';
  $('#jar').onclick = openJar;
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') showWishes(false);
    if ((ev.key === 'j' || ev.key === 'J') && !ev.repeat && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !typing(ev.target) && !modalOpen()) openJar();
  });

  // ---- strange farms: going, coming home, and the charms --------------------------------
  const strangeOpen = () => state.ended && state.feathers >= STRANGE_AT;
  const cardOpen = id => !$(id).classList.contains('hidden');
  function updateStrange(dt) {
    if (!mainFarm) {
      if (state.strange.seen || !strangeOpen() || !state.lateSeen || !state.skySeen || ending || flip || party || !state.creditsSeen || modalOpen()) return;
      state.strange.seen = true;
      shopDirty = true;
      journal('Golden feathers by the hundred thousand draw odd letters from odd places: five strange farms, each asking for an owl.');
      toast('<b>Strange farms are open.</b> Short visits with odd rules, each with a charm to win for your own farm.', 9000);
      save();
      return;
    }
    if (document.hidden || modalOpen()) return;
    if (onLand('owlets')) state.visit.awake = Math.max(0, state.visit.awake - dt / landLv().sleep);
    if (goalShare() >= 1 && !(onLand('coin') && flip)) finishVisit(true);
    else if (landLv().secs && state.visit.t >= landLv().secs) finishVisit(false);
  }
  // Forget what's in the air: used when the farm on screen changes.
  function clearField() {
    buffs = {}; golden = null; flip = null; cat = null; ears = 0; scaredUntil = 0; calmFlock(); streak = 0; tapLog.length = 0;
    arrivals.length = 0; huntMice.length = 0; rateShown = 0;
    scheduleGolden(); nextCat = onLand('cats') ? 10 : 50 + Math.random() * 50;
    rows.forEach(r => { r.sig = ''; }); upSig = null; projSig = null;
    fixBuyN();
    placeWager();
    shopDirty = true;
  }
  function goVisit(id, lvl) {
    if (mainFarm || flip || ending || party) return;
    settle();
    const v = Object.assign(fresh(), { buyN: state.buyN, coach: 4, wagerPct: 0.25, journal: [], ups: id === 'coin' ? ['coin'] : [],
      visit: { id, lvl, t: 0, awake: 1, from: state.allTotal } });
    if (id === 'coin') v.hoots = 1000;
    startOn(v);
    save();
    sfx.migrate();
    burst(owl.x, owl.y, 50, ['#c4b5fd', '#fde68a', '#ffffff'], 240);
    feathers(owl.x, owl.y - owl.r, 16);
    toast(`<b>${land.name}</b>, level ${lvl + 1}`);
    $('#shop').scrollTop = 0; // the rule and the goal are at the top
  }
  function startOn(v) {
    mainFarm = state; mainUps = upSet;
    state = v; upSet = new Set(v.ups);
    land = STRANGE.find(f => f.id === v.visit.id);
    clearField();
  }
  function resumeVisit() {
    const v = state.strange && state.strange.visit;
    if (!v || !v.visit || !STRANGE.some(f => f.id === v.visit.id)) return;
    startOn(Object.assign(fresh(), v));
    if (state.pending) resolveWager(true);
  }
  function goHome() {
    settle();
    state = mainFarm; upSet = mainUps;
    mainFarm = null; mainUps = null; land = null;
    state.strange.visit = null;
    clearField();
    save();
  }
  let visitEnd = null; // { f, lvl, won } for the card you come home to
  function finishVisit(won) {
    const f = land, { lvl, t, from } = state.visit, share = goalShare(), S = mainFarm.strange;
    goHome();
    const earned = state.allTotal - from, had = lvBeat(f.id), up = won && lvl + 1 > had;
    if (won) {
      const k = `${f.id}${lvl}`;
      S.best[k] = Math.min(S.best[k] || Infinity, Math.round(t));
      if (up) {
        S.lv[f.id] = lvl + 1;
        if (!had && S.worn.length < WORN_MAX) S.worn.push(f.charm.id);
        journal(`${f.name}, level ${lvl + 1}: beaten in ${fmtTime(t)}. ${had ? `The ${f.charm.name} charm grows stronger.` : `The owls fly home with a charm: ${f.charm.name}.`}`);
      }
      sfx.fanfare();
      shake = 8;
      burst(owl.x, owl.y, 80, ['#facc15', '#fde68a', '#ffffff', ...SPARK_COLORS], 320);
      for (let i = 0; i < 9; i++) rockets.push({ x: W * (0.1 + Math.random() * 0.8), y: H, vx: (Math.random() - 0.5) * 80, vy: -(H * 1.05 + Math.random() * H * 0.3), fuse: 0.6 + Math.random() * 0.9, color: SPARK_COLORS[i % 4] });
    } else sfx.lose();
    save();
    visitEnd = { f, lvl, won };
    $('#doneTitle').textContent = won ? `${f.name} beaten!` : 'The sun came up';
    $('#doneText').textContent = won ? `Level ${lvl + 1} in ${fmtTime(t)}.` : `You got ${Math.floor(share * 100)}% of the way to ${fmt(f.lv[lvl].goal)} hoots.`;
    $('#doneHome').innerHTML = earned > 0 ? `Your own farm hooted <b>${fmt(earned)}</b> while you were out.` : '';
    const box = $('#doneCharm');
    box.classList.toggle('hidden', !up);
    if (up) box.innerHTML = `<span class="ch-icon">${f.charm.icon}</span><span><b>${f.charm.name}${had ? ` is now level ${lvl + 1}` : ''}</b><small>${f.charm.text(f.charm.x[lvl])}${S.worn.includes(f.charm.id) ? (had ? '' : " You're wearing it now.") : ' Put it on under Strange farms.'}</small></span>`;
    const again = $('#doneAgain'), more = won && lvl < 2;
    again.classList.toggle('hidden', won && !more);
    again.textContent = more ? `Try level ${lvl + 2}` : 'Try again';
    $('#visitDone').classList.remove('hidden');
  }
  const closeDone = () => { $('#visitDone').classList.add('hidden'); };
  $('#doneClose').onclick = closeDone;
  $('#doneAgain').onclick = () => { closeDone(); goVisit(visitEnd.f.id, visitEnd.won ? visitEnd.lvl + 1 : visitEnd.lvl); };
  $('#btnGoHome').onclick = () => {
    if (!mainFarm || flip || !confirm("Go home now? You'll lose what you've done on this visit.")) return;
    goHome();
    toast('<b>Home again.</b> Your farm kept hooting without you.');
  };
  // The shop: your charms and the way out at home, or the goal on a visit.
  function refreshStrange() {
    $('#visitBox').classList.toggle('hidden', !land);
    const show = !land && state.strange.seen;
    $('#strangeBox').classList.toggle('hidden', !show);
    if (land) {
      const L = landLv();
      setText($('#visitName'), `${land.name} · level ${state.visit.lvl + 1}`);
      setText($('#visitTime'), fmtTime(state.visit.t));
      setText($('#visitRule'), `${land.rule}${L.more ? ` ${L.more}` : ''}`);
      $('#visitBar').style.width = `${(goalShare() * 100).toFixed(1)}%`;
      setText($('#visitGoal'), `${fmt(goalHave())} of ${fmt(L.goal)} hoots`);
      $('#btnGoHome').disabled = !!flip;
    } else if (show) {
      setText($('#strangeCount'), `${beaten()} of ${STRANGE.length * 3} beaten`);
      setHTMLc($('#wornRow'), Array.from({ length: WORN_MAX }, (_, i) => {
        const f = STRANGE.find(q => q.charm.id === state.strange.worn[i]);
        return f ? `<span class="worn${lvBeat(f.id) >= 3 ? ' full' : ''}"><i>${f.charm.icon}</i>${f.charm.name}${landStars(f.id)}</span>` : '<span class="worn empty">No charm</span>';
      }).join(''));
    }
  }
  function renderStrange() {
    const S = state.strange;
    setText($('#strangeSum'), `Win charms and wear up to ${WORN_MAX}. Your own farm keeps hooting while you visit. Wearing ${S.worn.length} of ${WORN_MAX}.`);
    setHTMLc($('#strangeList'), STRANGE.map(f => {
      const n = lvBeat(f.id), lvl = Math.min(n, 2), L = f.lv[lvl], on = S.worn.includes(f.charm.id), best = S.best[`${f.id}${lvl}`];
      return `<section class="land" style="--c0:${f.sky[1]};--c1:${f.sky[2]}"><div class="land-head"><h3>${f.name}</h3>${landStars(f.id)}</div>
        <p class="small">${f.rule}${L.more ? ` <b>${L.more}</b>` : ''}</p>
        <div class="land-go"><span class="small">Level ${lvl + 1}: ${fmt(L.goal)} hoots${L.secs ? ` in ${fmtTime(L.secs)}` : ''}${best ? `<br>Best ${fmtTime(best)}` : ''}</span><button class="sky-btn" data-go="${f.id}" data-lvl="${lvl}">${n > 2 ? 'Visit again' : 'Visit'}</button></div>
        <div class="land-charm${n ? '' : ' locked'}"><span class="ch-icon">${f.charm.icon}</span><span><b>${f.charm.name}</b><small>${f.charm.text(f.charm.x[Math.max(0, n - 1)])}${n && n < 3 ? ` <i>Next: ${f.charm.text(f.charm.x[n])}</i>` : ''}</small></span>${n ? `<button class="mini" data-wear="${f.charm.id}" ${!on && S.worn.length >= WORN_MAX ? 'disabled' : ''}>${on ? 'Take off' : 'Wear'}</button>` : ''}</div></section>`;
    }).join(''));
  }
  function showStrange(open) {
    $('#strange').classList.toggle('hidden', !open);
    if (open) renderStrange();
  }
  $('#btnStrange').onclick = () => showStrange(true);
  $('#strangeX').onclick = $('#strangeClose').onclick = () => showStrange(false);
  $('#strange').addEventListener('click', ev => {
    if (ev.target.id === 'strange') { showStrange(false); return; }
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.go) { showStrange(false); goVisit(b.dataset.go, Number(b.dataset.lvl)); }
    if (b.dataset.wear) {
      const S = state.strange, i = S.worn.indexOf(b.dataset.wear);
      settle();
      if (i >= 0) S.worn.splice(i, 1); else if (S.worn.length < WORN_MAX) S.worn.push(b.dataset.wear);
      sfx.buy();
      projSig = null; shopDirty = true;
      save(); renderStrange();
    }
  });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') { if (cardOpen('#strange')) showStrange(false); if (cardOpen('#visitDone')) closeDone(); } });

  // ---- the casino: see casino.js ----------------------------------------------------------
  // It opens at 200,000 golden feathers, after the strange farms have said hello.
  const CASINO_AT = 2e5;
  const casino = OwlCasino.create({
    get: () => state.casino, save, sfx,
    closed: () => { shopDirty = true; save(); },
    won(side, mole) {
      const first = state.casino.ends[side] === 1;
      journal(side === 'house' ? `${mole} of the Velvet Owl turned out to be a mole. A real one. You sent it back underground and saved the casino.`
        : `${mole} of the Velvet Owl turned out to be a mole. A real one. You kept Madame Plume busy while it dug up to her safe.`);
      sfx.fanfare(); if (first) glowT.all = time + GLOW_SECS;
      save();
    },
  });
  function updateCasino() {
    if (mainFarm || state.casino.seen || !state.strange.seen || state.feathers < CASINO_AT || ending || flip || party || !state.creditsSeen || modalOpen()) return;
    state.casino.seen = true;
    shopDirty = true;
    journal('A velvet envelope arrives by owl: an invitation to a casino in town. The envelope has mud on it.');
    toast('<b>The Velvet Owl casino is open.</b> Three tables, one mole, and a side to choose.', 9000);
    save();
  }
  function refreshCasino() {
    const show = !land && state.casino.seen;
    $('#casinoBox').classList.toggle('hidden', !show);
    if (show) setText($('#casinoChips'), `${Math.floor(state.casino.chips).toLocaleString()} chips`);
  }
  $('#btnCasino').onclick = () => { if (!mainFarm && !flip) casino.open(); };

  // ---- first steps: a spotlight for new players ---------------------------------------------
  // Tap the owl, buy an owlet, get a few owls, buy an upgrade. Each step lights up
  // what to press (dimming the rest, but everything still works) with a bubble
  // saying what to do, and goes away as soon as it's done. state.coach counts
  // the steps done; saves from before this, with a farm going, skip it.
  const COACH_DONE = 4;
  const COACH = [
    { target: 'owl', dim: true, text: () => `<b>Tap the owl</b> to hoot! Hoots are what you spend.`, done: () => state.hoots >= FLOCK[0].base || totalOwned() > 0 },
    { target: 'owlet', dim: true, text: () => `You can afford an <b>owlet</b>. Buy it: owls hoot for you, even when you stop tapping.`, done: () => totalOwned() >= 1 },
    { target: 'flock', dim: false, text: () => `Keep tapping and buying. <b>Get 5 owls</b> (${Math.min(5, totalOwned())} of 5).`, done: () => totalOwned() >= 5 },
    { target: 'upgrade', dim: () => { const u = cheapestUp(); return !u || state.hoots >= u.cost; }, text: () => { const u = cheapestUp(); return u && state.hoots < u.cost ? `<b>Upgrades</b> make things hoot more. Save up for one: ${fmt(state.hoots)} of ${fmt(u.cost)} hoots.` : `<b>Upgrades</b> make things hoot more. Buy one!`; }, done: () => upSet.size >= 1 },
  ];
  const cheapestUp = () => UPGRADES.filter(u => !has(u.id) && u.unlocked()).sort((a, b) => a.cost - b.cost)[0];
  let coachShown = -1;
  function coachRect(step) {
    if (step.target === 'owl') {
      const r = canvas.getBoundingClientRect(), R = owl.r * 1.2;
      return { x: r.left + owl.x - R, y: r.top + owl.y - R, w: R * 2, h: R * 2, round: true };
    }
    let el = null;
    if (step.target === 'owlet') el = rows[0] && rows[0].b;
    else if (step.target === 'flock') el = $('#flock');
    else if (step.target === 'upgrade') el = upRows[0] && upRows[0].b; // the cheapest, first in the list
    if (!el || el.offsetParent === null) return null;
    const r = el.getBoundingClientRect(), shop = $('#shop').getBoundingClientRect();
    if (step.target === 'flock') return { x: r.left - 4, y: r.top - 4, w: r.width + 8, h: Math.min(r.height, 200) + 8 };
    // a shop row scrolled out of sight isn't much use
    if (r.bottom < shop.top || r.top > shop.bottom) return null;
    return { x: r.left - 4, y: r.top - 4, w: r.width + 8, h: r.height + 8 };
  }
  function updateCoach() {
    const box = $('#coach');
    while (state.coach < COACH_DONE && COACH[state.coach].done()) {
      state.coach++;
      sfx.coachStep();
      if (state.coach >= COACH_DONE) {
        toast("<b>That's the idea!</b> Tap, buy owls, buy upgrades. Golden owls, full moons and plenty more turn up as the farm grows.", 7000);
        save();
      }
    }
    const step = COACH[state.coach];
    const r = step && !modalOpen() && !ending && !party && !flip ? coachRect(step) : null;
    if (!r) { box.classList.add('hidden'); coachShown = -1; return; }
    if (coachShown !== state.coach) {
      coachShown = state.coach;
      box.classList.remove('hidden');
      box.classList.toggle('tap', step.target === 'owl');
      const b = $('.coach-bubble'); b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
      if (step.target === 'owlet' || step.target === 'upgrade') { const el = step.target === 'owlet' ? rows[0].b : $('#upgradesBox'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    }
    box.classList.toggle('dim', typeof step.dim === 'function' ? step.dim() : step.dim); // not while you still need to tap
    const spot = $('.coach-spot');
    Object.assign(spot.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, borderRadius: r.round ? '50%' : '12px' });
    setHTMLc($('#coachText'), step.text());
    // the bubble goes below the spot if there's room, else above, and stays on screen
    const bub = $('.coach-bubble'), bw = bub.offsetWidth, bh = bub.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    const below = r.y + r.h + 14 + bh < vh - 8 || r.y - bh - 14 < 8;
    const bx = Math.max(8, Math.min(vw - bw - 8, r.x + r.w / 2 - bw / 2));
    const by = below ? Math.min(vh - bh - 8, r.y + r.h + 14) : r.y - bh - 14;
    bub.style.left = `${bx}px`; bub.style.top = `${by}px`;
    bub.classList.toggle('above', !below);
    bub.style.setProperty('--ax', `${Math.max(16, Math.min(bw - 16, r.x + r.w / 2 - bx))}px`);
  }
  $('#coachSkip').onclick = () => { state.coach = COACH_DONE; $('#coach').classList.add('hidden'); save(); };

  // ---- main loop ------------------------------------------------------------
  let slowT = 0, titleT = 0, achCheckT = 0;
  function frame() { tick(); requestAnimationFrame(frame); }
  function tick() {
    const real = settle(); // hooting keeps going while the tab is in the background
    const dt = Math.min(real, 0.1);
    time += dt;
    updateGolden(dt);
    updateFlip(dt);
    updateRockets(dt);
    updateMeteors(dt);
    updateLate();
    updateSkyIntro();
    updateStrange(dt);
    updateCasino();
    updateSky(dt);
    updateStreak(dt);
    updateArrivals(dt);
    updateHunt(dt);
    updateCat(dt);
    updateEars(dt);
    updateFear(dt);
    updateEnding(dt);
    updateParty(dt);
    updateEffects(dt);
    updateRate(dt);
    updateAutoBuy(real);
    updateHelpers(Math.min(real, 1)); // real time, so a slow screen doesn't slow them
    updateWishes();
    moonFlash = Math.max(0, moonFlash - dt);

    ctx.save();
    if (shake > 0.2) ctx.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
    shake = Math.max(0, shake - dt * 22);
    drawSky();
    drawSkyChart();
    drawGround();
    drawFarm();
    drawMoonEars();
    drawOwl(dt);
    drawStreak();
    drawGolden();
    drawFlip();
    drawCat();
    drawArrivals();
    drawEnding();
    drawParty();
    drawEffects();
    ctx.restore();
    if (!latelyOpen()) newsT -= real;
    if (newsT <= 0) nextNews();

    slowT -= real;
    if (slowT <= 0 || shopDirty) {
      slowT = 0.1; shopDirty = false;
      checkMoons(false);
      achCheckT -= 1;
      if (achCheckT <= 0) { achCheckT = 5; checkAch(false); checkSky(false); }
      refreshShop(); refreshWager(); refreshCounter(); refreshSkyBox(); refreshStrange(); refreshCasino(); refreshWishes(); refreshJar(); updateCoach();
      if (chartOpen()) renderChart();
    }
    titleT -= real;
    if (titleT <= 0) { titleT = 1; document.title = `${fmt(shownHoots())} hoots · Owl Clicker`; }
  }
  requestAnimationFrame(frame);

  // for testing in the console
  window.owlclicker = { get state() { return state; }, get golden() { return golden; }, get buffs() { return buffs; }, get flip() { return flip; }, FLOCK, UPGRADES, hps, clickPower, save, spawnGolden: () => { nextGolden = 0; },
    get streak() { return streak; }, set streak(v) { streak = v; }, ACH, MPROJ, mps, sfx, get cat() { return cat; }, get ears() { return ears; }, get fear() { return fear; }, skit, spawnCat: (secs = 0) => { nextCat = secs; lastActive = performance.now(); }, get ending() { return ending; }, get party() { return party; }, startParty, nextNews, checkSky, SKY, updateCoach, buy, buyAllUpgrades, checkMoons, tick, withUpgrade, buyUpgrade, price, has, STRANGE, goVisit, goHome, get land() { return land; }, get mainFarm() { return mainFarm; }, startWager, winChance, casino, get arrivals() { return arrivals; }, WISHES, wish, wishesLeft, wishOffer, showWishes, makeWish, openJar, catchGolden };
})();
