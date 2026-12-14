// Drum & Hoot Corps Internatowl: the rules, with no drawing or sound, so Node can run
// seasons with it too (tools/sim.js). The page reads everything from window.CorpsModel.
(function (root) {
  'use strict';

  // ---- what you can own ----
  // Members, one per purchase. sec: which caption they count for. front: plays at the front
  // of the field instead of marching. Price is base + step for each one you already have.
  const KINDS = {
    trumpet: { name: 'Trumpet', plural: 'Trumpets', sec: 'brass', base: 18, step: 3, max: 16, start: 3, blurb: 'Plays the tune. More trumpets, bigger sound.' },
    mello:   { name: 'Mellophone', plural: 'Mellophones', sec: 'brass', base: 30, step: 4, max: 8, blurb: 'Plays a harmony under the tune.' },
    bari:    { name: 'Baritone', plural: 'Baritones', sec: 'brass', base: 34, step: 4, max: 8, blurb: 'Fills in the middle of the sound.' },
    tuba:    { name: 'Tuba', plural: 'Tubas', sec: 'brass', base: 40, step: 5, max: 6, blurb: 'The low notes that hold it all up.' },
    snare:   { name: 'Snare drum', plural: 'Snare drums', sec: 'drums', base: 22, step: 3, max: 8, start: 2, blurb: 'The crisp, quick beat.' },
    tenor:   { name: 'Tenor drums', plural: 'Tenor drums', sec: 'drums', base: 45, step: 6, max: 4, blurb: 'A set of four drums for runs and fills.' },
    bass:    { name: 'Bass drum', plural: 'Bass drums', sec: 'drums', base: 26, step: 4, max: 5, start: 1, blurb: 'The deep boom on the big beats.' },
    cymbal:  { name: 'Cymbals', plural: 'Cymbals', sec: 'drums', base: 20, step: 4, max: 4, blurb: 'Crashes on the big moments.' },
    marimba: { name: 'Marimba', plural: 'Marimbas', sec: 'drums', front: true, base: 50, step: 8, max: 4, blurb: 'Plays at the front of the field, not marching. Adds sparkle to every tune.' },
    timpani: { name: 'Timpani', plural: 'Timpani', sec: 'drums', front: true, base: 60, step: 10, max: 2, blurb: 'Big tuned drums at the front of the field.' },
    flag:    { name: 'Flag', plural: 'Flags', sec: 'guard', base: 25, step: 4, max: 16, blurb: 'Flag spinners. The first one starts a color guard, which the judges score too.' },
    rifle:   { name: 'Rifle', plural: 'Rifles', sec: 'guard', base: 40, step: 5, max: 8, needs: ['flag', 4], blurb: 'Wooden rifles, spun and tossed high.' },
  };
  const BRASS = ['trumpet', 'mello', 'bari', 'tuba'];
  const BATTERY = ['snare', 'tenor', 'bass', 'cymbal'];
  const FRONT = ['marimba', 'timpani'];
  const DRUMS = BATTERY.concat(FRONT);
  const GUARD = ['flag', 'rifle'];

  // Music. energy: 1 quiet to 5 loud. diff: 1 easy to 5 hard (scores more once learned, learned
  // slower). The sound itself (tune, chords, beat) comes from these in music.js.
  const PIECES = {
    moonrise:   { name: 'Moonrise Fanfare', energy: 4, diff: 1, tempo: 116, key: 0, mode: 'major', prog: [0, 3, 4, 0, 5, 3, 4, 0], groove: 'march', price: 0, blurb: 'A bold, bright march.' },
    hush:       { name: 'Hush of the Woods', energy: 1, diff: 1, tempo: 72, key: 5, mode: 'major', prog: [0, 5, 3, 4], groove: 'ballad', price: 0, blurb: 'A slow, quiet song.' },
    flight:     { name: 'Night Flight', energy: 3, diff: 2, tempo: 128, key: 2, mode: 'minor', prog: [0, 5, 2, 6, 0, 5, 3, 4], groove: 'drive', price: 0, blurb: 'Quick and a little spooky.' },
    hollow:     { name: 'Hollow Log Groove', energy: 3, diff: 2, tempo: 108, key: -3, mode: 'dorian', prog: [0, 0, 3, 3, 0, 0, 4, 3], groove: 'drumline', price: 70, blurb: 'Made for the drums to show off.' },
    starfield:  { name: 'Starfield', energy: 2, diff: 2, tempo: 80, key: 3, mode: 'major', prog: [0, 3, 5, 4], groove: 'ballad', price: 80, blurb: 'A soft, sweeping song.' },
    mischief:   { name: 'Midnight Mischief', energy: 3, diff: 3, tempo: 120, key: -2, mode: 'mixolydian', prog: [0, 0, 3, 3, 0, 6, 4, 4], groove: 'swing', price: 130, blurb: 'A sneaky, swinging tune.' },
    waltz:      { name: 'Feather Waltz', energy: 2, diff: 3, tempo: 138, key: 1, meter: 3, mode: 'major', prog: [0, 3, 4, 0, 5, 1, 4, 0], groove: 'waltz', price: 140, blurb: 'A graceful waltz, in threes.' },
    thunder:    { name: 'Thunder in the Pines', energy: 5, diff: 3, tempo: 144, key: -1, mode: 'minor', prog: [0, 0, 5, 5, 3, 3, 4, 4], groove: 'drive', price: 170, blurb: 'Fast, loud and stormy.' },
    parliament: { name: 'Parliament of Owls', energy: 4, diff: 4, tempo: 100, key: -4, mode: 'minor', prog: [0, 5, 3, 4, 0, 5, 1, 4], groove: 'march', price: 240, blurb: 'Grand and serious. Hard to play.' },
    dawn:       { name: 'Dawn Chorus', energy: 5, diff: 5, tempo: 126, key: 2, mode: 'major', prog: [0, 4, 5, 3, 0, 4, 3, 4], groove: 'drive', price: 340, blurb: 'A huge, joyful finish. The hardest piece.' },
  };

  // Drill shapes. diff: how hard to march clean. wow: how much the crowd likes it (more with
  // more owls marching).
  const FORMS = {
    block:   { name: 'Block', diff: 1, wow: 0.15, price: 0, blurb: 'Rows and columns.' },
    line:    { name: 'Lines', diff: 1, wow: 0.2, price: 0, blurb: 'Two long lines across the field.' },
    arc:     { name: 'Arc', diff: 2, wow: 0.35, price: 0, blurb: 'A curve opening toward the crowd.' },
    wedge:   { name: 'Wedge', diff: 2, wow: 0.42, price: 45, blurb: 'A V pointing at the crowd.' },
    circle:  { name: 'Circle', diff: 3, wow: 0.5, price: 70, blurb: 'A ring that turns slowly.' },
    diamond: { name: 'Diamond', diff: 3, wow: 0.55, price: 90, blurb: 'A diamond outline.' },
    spiral:  { name: 'Spiral', diff: 4, wow: 0.75, price: 150, blurb: 'A spiral that spins as it plays.' },
    owl:     { name: 'Owl face', diff: 5, wow: 0.92, price: 220, blurb: 'Two big eyes and a beak. The crowd loves it.' },
    front:   { name: 'Company front', diff: 4, wow: 0.85, price: 260, blurb: 'One long line marching straight at the crowd. Best saved for the closer.' },
  };

  const TRACKS = ['brass', 'drums', 'march', 'guard', 'run'];
  const TRACK_NAMES = { brass: 'Horns', drums: 'Drums', march: 'Marching', guard: 'Color guard', run: 'Run-throughs' };

  // Teachers make practice count for more; two levels each.
  const STAFF = {
    brass: { name: 'Horn teacher', prices: [120, 300], blurb: 'Horn practice counts for more.' },
    drums: { name: 'Drum teacher', prices: [120, 300], blurb: 'Drum practice counts for more.' },
    march: { name: 'Marching teacher', prices: [120, 300], blurb: 'Marching practice counts for more.' },
    guard: { name: 'Guard teacher', prices: [100, 260], blurb: 'Color guard practice counts for more.' },
  };
  const STAFF_MULT = [1, 1.45, 1.85];
  const EXTRAS = {
    uniform: { name: 'Uniforms', levels: ['T-shirts', 'Jackets', 'Hats with plumes', 'Capes and gloves'], prices: [90, 220, 450], blurb: 'Sharper uniforms help the judges’ Effect score.' },
    bus:     { name: 'Tour bus', levels: ['Borrowed vans', 'A bus', 'A sleeper bus'], prices: [160, 420], blurb: 'Less time on the road: one more practice before every show.' },
  };

  const CLASSES = [
    { name: 'Fledgling Class', start: [36, 48], end: [52, 69] },
    { name: 'Flight Class', start: [48, 61], end: [67, 83] },
    { name: 'World Class', start: [57, 70], end: [79, 92.5] },
  ];
  const RIVALS = [
    ['Pinecone Pipers', 'Burrow Brigade', 'Little Hoot Lanterns', 'Elf Owl Ensemble', 'Mossy Hollow Marchers', 'Screech Street Strutters', 'Acorn Avenue Owls', 'Twig & Thistle Corps'],
    ['Barn Owl Brass', 'Tawny Thunder', 'Snowy Ridge Rovers', 'Hollow Oak Heralds', 'Moonbeam Marching Owls', 'Long-Eared Lamplighters', 'Spotted Owl Sparks', 'Cedar Creek Hooters'],
    ['Great Horned Guard', 'Night Parliament', 'Eagle Owl Empire', 'Silver Moon Owls', 'Midnight Monarchs', 'Northern Lights Corps', 'Stormwing', 'Grand Hoot Legion'],
  ];
  const RIVAL_COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#06b6d4', '#3b82f6', '#a855f7', '#ec4899', '#84cc16'];
  const VENUES = ['Pinecone Park', 'Maple Hollow Stadium', 'Barnside Field', 'Moonlit Meadow Bowl', 'Cedar Creek Stadium', 'Old Oak Arena', 'Riverbend Field', 'Thistledown Park', 'Willow Lake Stadium', 'Foxglove Field', 'Hayloft Bowl', 'Birch Hill Stadium'];
  const SHOWS = 8;          // a season; the last is Championships
  const PRACTICES = 3;      // between shows, plus one per bus level
  const SPRING = 8;         // before the first show of a season
  const START_LEARN = 0.15; // how well a part is known when it's new
  const PROMOTE = 3;        // top 3 at Championships move up a class

  // ---- a seeded random so a season's rivals and a show's scores can be replayed ----
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const sum = (o, ks) => ks.reduce((s, k) => s + (o[k] || 0), 0);
  const kinds = (o, ks) => ks.filter(k => (o[k] || 0) > 0).length;

  function fresh(name, colors) {
    const owned = {};
    for (const k in KINDS) owned[k] = KINDS[k].start || 0;
    const s = {
      v: 1,
      name: name || 'The Night Owls',
      colors: colors || 0,
      points: 0,
      earned: 0,
      season: 1,
      cls: 0,
      showNo: 0,          // shows done this season (0..8)
      practices: SPRING,
      owned,
      pieces: ['moonrise', 'hush', 'flight'],
      forms: ['block', 'line', 'arc'],
      staff: { brass: 0, drums: 0, march: 0, guard: 0 },
      extras: { uniform: 0, bus: 0 },
      show: [
        { piece: 'moonrise', form: 'block', feature: 'all' },
        { piece: 'hush', form: 'arc', feature: 'brass' },
        { piece: 'flight', form: 'line', feature: 'drums' },
        { piece: 'moonrise', form: 'arc', feature: 'all' },
      ],
      learn: null,
      rivals: null,
      results: [],        // this season: { venue, total, place, captions, field: [{name, total}] }
      history: [],        // past seasons: { season, cls, place, total }
      titles: 0,          // World Class championships won
      seed: (Math.random() * 2 ** 31) | 0,
    };
    s.learn = s.show.map(() => freshLearn());
    s.rivals = makeRivals(s);
    return s;
  }
  function freshLearn() { const o = {}; for (const t of TRACKS) o[t] = START_LEARN; return o; }

  function makeRivals(s) {
    const r = rng(s.seed + s.season * 7919);
    const C = CLASSES[s.cls];
    const names = RIVALS[s.cls].slice();
    for (let i = names.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [names[i], names[j]] = [names[j], names[i]]; }
    const n = 7;
    // World Class gets a little tougher each season after a title
    const lift = s.cls === 2 ? Math.min(2.5, s.titles * 0.6) : 0;
    return names.slice(0, n).map((name, i) => {
      const f = 1 - i / (n - 1);                      // strongest first
      const end = Math.min(97.5, C.end[0] + (C.end[1] - C.end[0]) * f + (r() - 0.5) * 2 + lift);
      const start = C.start[0] + (C.start[1] - C.start[0]) * (0.7 * f + 0.3 * r());
      return { name, start, end, color: RIVAL_COLORS[RIVALS[s.cls].indexOf(name) % RIVAL_COLORS.length] };
    });
  }
  // a rival's score at show k (0-based) of the season: climbs fast early, then levels off
  function rivalScore(rv, k, r) {
    const p = k / (SHOWS - 1);
    const curve = 1 - Math.pow(1 - p, 1.6);
    return clamp(rv.start + (rv.end - rv.start) * curve + (r() - 0.5) * 1.6, 0, 99.4);
  }

  // ---- counts ----
  function counts(s) {
    const o = s.owned;
    return {
      brass: sum(o, BRASS), battery: sum(o, BATTERY), front: sum(o, FRONT), guard: sum(o, GUARD),
      drums: sum(o, DRUMS), marchers: sum(o, BRASS) + sum(o, BATTERY), total: sum(o, Object.keys(KINDS)),
    };
  }
  function price(s, kind) { const K = KINDS[kind]; return K.base + K.step * (s.owned[kind] || 0); }
  function canBuyKind(s, kind) {
    const K = KINDS[kind];
    if ((s.owned[kind] || 0) >= K.max) return 'full';
    if (K.needs && (s.owned[K.needs[0]] || 0) < K.needs[1]) return 'needs';
    return s.points >= price(s, kind) ? 'ok' : 'poor';
  }

  // how hard part i is for a track, 1 to 5
  function partDiff(s, i, track) {
    const p = PIECES[s.show[i].piece], f = FORMS[s.show[i].form];
    if (track === 'march') return f.diff;
    if (track === 'guard') return (p.diff + f.diff) / 2;
    if (track === 'run') return (p.diff + f.diff) / 2;
    return p.diff;
  }
  function staffMult(s, track) { return track === 'run' ? 1 : STAFF_MULT[s.staff[track] || 0]; }

  // One practice. track: brass, drums, march, guard, or run (a full run-through: it's the only
  // way to raise Run-throughs, which the Effect judge watches, and it nudges everything else).
  const RATE = 0.25;
  function practice(s, track) {
    if (s.practices <= 0 || !practiceHelps(s, track)) return null;
    s.practices--;
    return drill(s, s.learn, track);
  }
  // what one practice would add to each track (learn is changed in place)
  function drill(s, learn, track) {
    const before = avgLearn({ learn });
    const gain = (i, t, k) => {
      const d = partDiff(s, i, t);
      const g = RATE * k * staffMult(s, t) * (1.3 - 0.12 * d);
      learn[i][t] = Math.min(0.995, learn[i][t] + (1 - learn[i][t]) * g);
    };
    for (let i = 0; i < s.show.length; i++) {
      if (track === 'run') { gain(i, 'run', 1); for (const t of ['brass', 'drums', 'march', 'guard']) gain(i, t, 0.22); }
      else gain(i, track, 1);
    }
    const after = avgLearn({ learn });
    const out = {};
    for (const t of TRACKS) out[t] = after[t] - before[t];
    return out;
  }
  // Would a practice still make a difference you can see? Once a track is as good as it
  // gets, practicing it is a wasted practice, so the page doesn't offer it.
  function practiceHelps(s, track) {
    const d = drill(s, s.learn.map(L => ({ ...L })), track);
    const guard = counts(s).guard > 0;
    return Object.keys(d).some(t => d[t] > 0.004 && (t !== 'guard' || guard));
  }
  function avgLearn(s) {
    const o = {};
    for (const t of TRACKS) o[t] = s.learn.reduce((a, L) => a + L[t], 0) / s.learn.length;
    return o;
  }

  // Changing a part means learning it again.
  function setPart(s, i, field, value) {
    const P = s.show[i], L = s.learn[i];
    if (P[field] === value) return;
    P[field] = value;
    if (field === 'piece') { L.brass = Math.min(L.brass, START_LEARN); L.drums = Math.min(L.drums, START_LEARN); L.guard = Math.max(START_LEARN, L.guard * 0.6); L.run = Math.max(START_LEARN, L.run * 0.7); }
    if (field === 'form') { L.march = Math.min(L.march, START_LEARN); L.guard = Math.max(START_LEARN, L.guard * 0.6); L.run = Math.max(START_LEARN, L.run * 0.7); }
    if (field === 'feature') { L.run = Math.max(START_LEARN, L.run * 0.85); }
  }
  // what a change would cost, for the warning before it's made
  function changeCost(s, i, field) {
    const L = s.learn[i];
    if (field === 'piece') return Math.max(L.brass, L.drums) > START_LEARN + 0.05;
    if (field === 'form') return L.march > START_LEARN + 0.05;
    return false;
  }

  // New members start out not knowing the show, so the section's average drops a little.
  function buyKind(s, kind) {
    if (canBuyKind(s, kind) !== 'ok') return false;
    const c = counts(s), K = KINDS[kind];
    s.points -= price(s, kind);
    const dilute = (t, n) => { for (const L of s.learn) L[t] = (L[t] * n + START_LEARN) / (n + 1); };
    if (K.sec === 'brass') { dilute('brass', c.brass); dilute('march', c.marchers); }
    else if (K.sec === 'drums') { dilute('drums', c.drums); if (!K.front) dilute('march', c.marchers); }
    else dilute('guard', c.guard);
    s.owned[kind] = (s.owned[kind] || 0) + 1;
    return true;
  }
  function buyThing(s, kind, id) {
    if (kind === 'piece') { const p = PIECES[id]; if (s.pieces.includes(id) || s.points < p.price) return false; s.points -= p.price; s.pieces.push(id); return true; }
    if (kind === 'form') { const f = FORMS[id]; if (s.forms.includes(id) || s.points < f.price) return false; s.points -= f.price; s.forms.push(id); return true; }
    if (kind === 'staff') { const lv = s.staff[id], pr = STAFF[id].prices[lv]; if (pr == null || s.points < pr) return false; s.points -= pr; s.staff[id]++; return true; }
    if (kind === 'extra') { const lv = s.extras[id], pr = EXTRAS[id].prices[lv]; if (pr == null || s.points < pr) return false; s.points -= pr; s.extras[id]++; return true; }
    return false;
  }

  // ---- what the judges see in the show's design (no luck, no practice) ----
  function designChecks(s) {
    const c = counts(s);
    const e = s.show.map(p => PIECES[p.piece].energy);
    const pieces = new Set(s.show.map(p => p.piece)).size;
    const feats = new Set(s.show.map(p => p.feature)).size;
    const maxE = Math.max(...e);
    return [
      { id: 'opener', ok: e[0] >= 3, w: 0.2, yes: 'A loud opener grabs the crowd.', no: 'Open with something loud to grab the crowd.' },
      { id: 'ballad', ok: Math.min(e[1], e[2]) <= 2, w: 0.25, yes: 'A quiet song in the middle makes the loud parts hit harder.', no: 'Put a slow, quiet song in the middle: it makes the loud parts hit harder.' },
      { id: 'closer', ok: e[3] >= maxE && e[3] >= 4, half: e[3] >= maxE, w: 0.25, yes: 'The closer is the biggest moment.', no: 'Save your loudest music for the closer.' },
      { id: 'fresh', ok: pieces === 4, half: pieces === 3, w: 0.15, yes: 'Four different pieces of music.', no: c && pieces < 4 ? 'The same music plays twice. New music from the shop would help.' : '' },
      { id: 'feature', ok: feats >= (c.guard ? 4 : 3), half: feats >= 2, w: 0.15, yes: 'Every part shows off a different section.', no: 'Show off a different section in each part.' },
    ];
  }
  function arcScore(s) {
    return designChecks(s).reduce((a, k) => a + (k.ok ? k.w : k.half ? k.w * 0.4 : 0), 0);
  }
  function formScore(s) {
    const c = counts(s);
    const size = Math.min(1, Math.sqrt(c.marchers / 40));
    const wow = s.show.reduce((a, p) => a + FORMS[p.form].wow, 0) / s.show.length;
    const distinct = new Set(s.show.map(p => p.form)).size;
    return Math.min(1, wow * size * 0.6 + (distinct / 4) * 0.25 + (s.show[3].form === 'front' ? 0.15 * size : 0));
  }

  // ---- judging ----
  const CAPTIONS = [
    { id: 'effect', name: 'Effect', what: 'How exciting the whole show is', max: 40 },
    { id: 'brass', name: 'Horns', what: 'How the horns sound', max: 15 },
    { id: 'drums', name: 'Drums', what: 'How the drums sound', max: 15 },
    { id: 'march', name: 'Marching', what: 'How sharp the marching is', max: 20 },
    { id: 'guard', name: 'Color guard', what: 'Flags and rifles', max: 10 },
  ];
  const ach = r => 0.45 + 0.55 * r;               // how much of the show's worth comes across
  const cap = (max, content, a) => max * (0.25 + 0.75 * content * a);

  function breakdown(s) {
    const c = counts(s), o = s.owned, L = avgLearn(s);
    const pd = s.show.reduce((a, p) => a + PIECES[p.piece].diff, 0) / 20;
    const fd = s.show.reduce((a, p) => a + FORMS[p.form].diff, 0) / 20;
    const parts = {};
    parts.brass = { size: Math.pow(Math.min(1, c.brass / 36), 0.6), variety: kinds(o, BRASS) / 4, diff: pd, learn: L.brass };
    parts.brass.content = 0.15 + 0.35 * parts.brass.size + 0.2 * parts.brass.variety + 0.3 * pd;
    parts.drums = { size: Math.pow(Math.min(1, c.drums / 24), 0.6), variety: kinds(o, DRUMS) / 6, diff: pd, learn: L.drums };
    parts.drums.content = 0.15 + 0.35 * parts.drums.size + 0.2 * parts.drums.variety + 0.3 * pd;
    const forms = new Set(s.show.map(p => p.form)).size / 4;
    parts.march = { size: Math.pow(Math.min(1, c.marchers / 56), 0.6), variety: forms, diff: fd, learn: L.march };
    parts.march.content = 0.15 + 0.35 * parts.march.size + 0.2 * forms + 0.3 * fd;
    parts.guard = { size: Math.pow(Math.min(1, c.guard / 20), 0.6), variety: kinds(o, GUARD) / 2, diff: (pd + fd) / 2, learn: L.guard, none: c.guard === 0 };
    parts.guard.content = 0.15 + 0.4 * parts.guard.size + 0.15 * parts.guard.variety + 0.3 * (pd + fd) / 2;
    const arc = arcScore(s), fs = formScore(s), size = Math.pow(Math.min(1, c.total / 80), 0.6), uni = s.extras.uniform / 3;
    const learnAll = (L.brass + L.drums + L.march + (c.guard ? L.guard : L.march)) / 4;
    parts.effect = { arc, forms: fs, size, uniform: uni, learn: 0.5 * L.run + 0.5 * learnAll };
    parts.effect.content = 0.35 * arc + 0.25 * fs + 0.25 * size + 0.15 * uni;
    return parts;
  }

  // The judges' sheet for one show: a score per caption (with a little luck) and a comment
  // naming the thing that would help most.
  function judge(s, r) {
    r = r || Math.random;
    const B = breakdown(s);
    const out = CAPTIONS.map(C => {
      const b = B[C.id];
      let score = b.none ? 0 : cap(C.max, b.content, ach(b.learn));
      if (score > 0) score = clamp(score + (r() - 0.5) * C.max * 0.03, 0, C.max);
      return { id: C.id, name: C.name, what: C.what, max: C.max, score: Math.round(score * 10) / 10, comment: comment(s, C.id, b) };
    });
    const total = Math.round(out.reduce((a, c) => a + c.score, 0) * 10) / 10;
    return { captions: out, total };
  }

  function comment(s, id, b) {
    const c = counts(s), o = s.owned;
    const tips = [];
    const learnTip = what => b.learn < 0.55 ? `${what} need more practice: you can hear the mistakes.` : b.learn < 0.8 ? `${what} are getting there. More practice would clean it up.` : '';
    if (id === 'brass') {
      tips.push(learnTip('The horns'));
      if (c.brass < 8) tips.push('More horn players would fill out the sound.');
      if (!o.tuba) tips.push('No tubas: the low end of the sound is missing.');
      else if (!o.mello) tips.push('Mellophones would add a harmony under the tune.');
      else if (!o.bari) tips.push('Baritones would fill in the middle of the sound.');
      if (c.brass < 20) tips.push('A bigger horn line would sound grander.');
      if (b.diff < 0.5) tips.push('The music is easy. Harder music scores more once it’s learned.');
    } else if (id === 'drums') {
      tips.push(learnTip('The drums'));
      if (!o.tenor) tips.push('Tenor drums would add runs and fills.');
      else if (!o.cymbal) tips.push('Cymbals would make the big moments crash.');
      else if (!o.marimba) tips.push('A marimba at the front would add sparkle.');
      else if (!o.timpani) tips.push('Timpani would give the big moments more weight.');
      if (c.drums < 14) tips.push('A bigger drum line would hit harder.');
      if (b.diff < 0.5) tips.push('The music is easy. Harder music scores more once it’s learned.');
    } else if (id === 'march') {
      tips.push(learnTip('The lines'));
      if (b.variety < 1) tips.push('Use a different drill shape in each part.');
      if (b.diff < 0.5) tips.push('The drill is easy. Fancier shapes score more once they’re learned.');
      if (c.marchers < 30) tips.push('More marchers make every shape look bigger.');
    } else if (id === 'guard') {
      if (b.none) return 'No color guard yet. Buy a flag in the shop to start one.';
      tips.push(learnTip('The flags'));
      if (c.guard < 6) tips.push('A bigger guard would fill the field with color.');
      if (!o.rifle && o.flag >= 4) tips.push('Rifles would add tosses.');
    } else {
      const miss = designChecks(s).find(k => !k.ok && k.no);
      if (miss) tips.push(miss.no);
      if (b.learn < 0.55) tips.push('More full run-throughs would make the show flow.');
      if (b.forms < 0.5) tips.push('Fancier drill shapes would wow the crowd.');
      if (s.extras.uniform < 2) tips.push('Sharper uniforms would help the look.');
      if (b.size < 0.8) tips.push('A bigger corps would fill the field.');
    }
    const t = tips.filter(Boolean)[0];
    return t || (id === 'effect' ? 'A thrilling show!' : 'Excellent!');
  }

  // Perform the next show: the judges score you and every rival; you keep the points.
  function perform(s) {
    const r = rng(s.seed + s.season * 1000003 + s.showNo * 101);
    const k = s.showNo;
    const champs = k === SHOWS - 1;
    const sheet = judge(s, r);
    const field = s.rivals.map(rv => ({ name: rv.name, color: rv.color, total: Math.round(rivalScore(rv, k, r) * 10) / 10 }));
    field.push({ name: s.name, you: true, total: sheet.total });
    field.sort((a, b) => b.total - a.total || (a.you ? -1 : 1));
    const place = field.findIndex(f => f.you) + 1;
    const points = Math.round(sheet.total) * (champs ? 2 : 1);
    const res = { venue: venue(s, k), champs, total: sheet.total, captions: sheet.captions, place, of: field.length, field, points };
    s.results.push(res);
    s.points += points;
    s.earned += points;
    s.showNo++;
    s.practices = PRACTICES + s.extras.bus;
    return res;
  }

  // After Championships: move up a class for a top-3 finish, then start the next season.
  function endSeason(s) {
    const last = s.results[s.results.length - 1];
    const up = last.place <= PROMOTE && s.cls < CLASSES.length - 1;
    const champ = last.place === 1;
    const rec = { season: s.season, cls: s.cls, place: last.place, of: last.of, total: last.total, up, champ };
    s.history.push(rec);
    if (champ && s.cls === CLASSES.length - 1) s.titles++;
    if (up) s.cls++;
    s.season++;
    s.showNo = 0;
    s.results = [];
    s.practices = SPRING + s.extras.bus;
    s.learn = s.show.map(() => freshLearn());
    s.rivals = makeRivals(s);
    return rec;
  }

  function venue(s, k) {
    if (k === SHOWS - 1) return 'Championships';
    return VENUES[(k + (s.season - 1) * 3) % VENUES.length];
  }

  const api = {
    KINDS, BRASS, BATTERY, FRONT, DRUMS, GUARD, PIECES, FORMS, STAFF, STAFF_MULT, EXTRAS, CLASSES, TRACKS, TRACK_NAMES,
    CAPTIONS, SHOWS, PRACTICES, SPRING, PROMOTE, START_LEARN,
    rng, fresh, freshLearn, makeRivals, rivalScore, counts, price, canBuyKind, practice, practiceHelps, avgLearn, setPart, changeCost,
    buyKind, buyThing, designChecks, breakdown, judge, perform, endSeason, venue, partDiff,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CorpsModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
