// Wise Owl: a few minutes of brain games a day, with an owl to level up.
// Four games, each built on a kind of practice studied for keeping minds sharp:
//   Quick Sums  - simple mental arithmetic done fast (Kawashima's "learning therapy")
//   Owl Eyes    - speed-of-processing training, like ACTIVE's useful-field-of-view task
//   Word Nest   - crossword-style clues (Devanand et al., crosswords vs games)
//   Owl Pairs   - a card memory game (games, cards and puzzles in the ASPREE cohort)
// Each game adapts its own difficulty ("stage") and records a pace per session.
// Right answers earn feathers: they level up the owl and buy decorations for its tree.
(() => {
  'use strict';
  // the timer for answers and games: stops while the ? help is open (../defense/js/og.js)
  const clock = () => performance.now() - (window.ogHeld ? window.ogHeld() : 0);
  const $ = s => document.querySelector(s);
  const KEY = 'wiseowl.v1', BACKUP_KEY = 'wiseowl.v1.backup', MUTE_KEY = 'wiseowl.muted';
  const rnd = n => Math.floor(Math.random() * n);
  const pick = a => a[rnd(a.length)];
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fmtN = n => Math.round(n).toLocaleString();
  const dayStr = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = () => dayStr(new Date());
  const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dayStr(d); };

  // ---- sound: all synthesized ------------------------------------------------------
  const sfx = (() => {
    let ac = null, out = null, muted = false;
    try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* storage blocked */ }
    function audio() {
      if (muted) return null;
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ac = new AC(); out = ac.createGain(); out.gain.value = 0.7; out.connect(ac.destination);
      }
      if (ac.state === 'suspended') ac.resume();
      return ac;
    }
    function tone(f, { f2 = f, type = 'sine', dur = 0.2, vol = 0.15, at = 0, attack = 0.01, vib = 0 } = {}) {
      const a = audio(); if (!a) return;
      const t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t);
      if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      if (vib) { const l = a.createOscillator(), lg = a.createGain(); l.frequency.value = vib; lg.gain.value = f * 0.02; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + dur + 0.05); }
      o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
    }
    function noise({ dur = 0.1, vol = 0.05, freq = 1500, at = 0 } = {}) {
      const a = audio(); if (!a) return;
      const t = a.currentTime + at, n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
      s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; g.gain.value = vol;
      s.connect(f); f.connect(g); g.connect(out); s.start(t);
    }
    const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);
    const arp = (notes, { gap = 0.07, type = 'triangle', dur = 0.25, vol = 0.12, at = 0 } = {}) => notes.forEach((n, i) => tone(NOTE(n), { type, dur, vol, at: at + i * gap }));
    return {
      get muted() { return muted; },
      setMuted(m) { muted = m; try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) { /* storage blocked */ } if (m && ac) ac.suspend(); else audio(); },
      unlock() { audio(); },
      key() { tone(880, { type: 'triangle', dur: 0.05, vol: 0.06 }); },
      good(combo) { const k = Math.min(combo, 12); arp([72 + k, 76 + k, 79 + k], { gap: 0.06, vol: 0.12 }); },
      bad() { tone(330, { f2: 250, dur: 0.25, vol: 0.12 }); },
      word() { arp([72, 76, 79, 84, 88], { gap: 0.06, vol: 0.12, dur: 0.35 }); },
      look() { tone(1320, { dur: 0.05, vol: 0.05 }); },
      flip() { noise({ dur: 0.08, vol: 0.06, freq: 2500 }); },
      hoot() { tone(420, { f2: 360, dur: 0.22, vol: 0.2, attack: 0.03, vib: 6 }); tone(400, { f2: 330, dur: 0.35, vol: 0.2, attack: 0.03, vib: 6, at: 0.3 }); },
      buy() { arp([79, 84, 88, 91, 96], { gap: 0.05, vol: 0.1, type: 'sine', dur: 0.4 }); },
      done() { for (const [n, v] of [[60, 0.08], [64, 0.07], [67, 0.06], [72, 0.05]]) tone(NOTE(n), { dur: 1.6, vol: v, attack: 0.05 }); arp([72, 76, 79, 84], { gap: 0.09, vol: 0.1, at: 0.1 }); },
      levelUp() {
        for (const [n, v] of [[48, 0.08], [55, 0.07], [60, 0.07], [64, 0.06], [67, 0.05]]) tone(NOTE(n), { dur: 2.2, vol: v, attack: 0.03 });
        arp([72, 76, 79, 84, 88, 91, 96], { gap: 0.07, vol: 0.1, dur: 0.5, at: 0.05 });
      },
    };
  })();
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => sfx.unlock(), { capture: true, once: true });

  // ---- the save ------------------------------------------------------------------------
  const GAME_IDS = ['sums', 'eyes', 'words', 'pairs'];
  function fresh() {
    return {
      v: 1, started: Date.now(), feathers: 0, xp: 0, owned: [],
      days: [], streak: 0, bestStreak: 0, lastDay: null, done: { day: null, games: [], bonus: false },
      stage: { sums: 1, eyes: 1, words: 1, pairs: 1 }, eyesMs: 400, eyesV: 3,
      hist: { sums: [], eyes: [], words: [], pairs: [] }, best: {}, recentWords: [], plays: 0,
    };
  }
  function parse(raw) {
    if (!raw) return null;
    try { const s = JSON.parse(raw); return s && s.v === 1 ? upgrade(s) : null; } catch (e) { return null; }
  }
  // Owl Eyes went from 3 stages to 5 (4 mouse spots come first now): old 2 is new 4, old 3 is new 5.
  function upgrade(s) {
    if (!s.eyesV) {
      const map = { 1: 1, 2: 4, 3: 5 };
      if (s.stage && s.stage.eyes) s.stage.eyes = map[s.stage.eyes] || s.stage.eyes;
      if (s.hist && s.hist.eyes) s.hist.eyes.forEach(h => { h.s = map[h.s] || h.s; });
      if (s.best) for (const k of [3, 2]) if (s.best[`eyes${k}`] !== undefined) { s.best[`eyes${map[k]}`] = s.best[`eyes${k}`]; delete s.best[`eyes${k}`]; }
      s.eyesV = 2;
    }
    if (s.eyesV === 2) { // 5 stages became 7: old 4 (8 spots, 14 triangles) is new 5, old 5 is new 7
      const map = { 1: 1, 2: 2, 3: 3, 4: 5, 5: 7 };
      if (s.stage && s.stage.eyes) s.stage.eyes = map[s.stage.eyes] || s.stage.eyes;
      if (s.hist && s.hist.eyes) s.hist.eyes.forEach(h => { h.s = map[h.s] || h.s; });
      if (s.best) for (const k of [5, 4]) if (s.best[`eyes${k}`] !== undefined) { s.best[`eyes${map[k]}`] = s.best[`eyes${k}`]; delete s.best[`eyes${k}`]; }
      s.eyesV = 3;
    }
    return s;
  }
  // Guards, as in Owl Clicker: if storage can't be read, nothing is saved this visit
  // (so a blank owl never lands on top of a real one), and a save never writes over
  // one with more feathers earned (another tab, say).
  let readFailed = false, fromBackup = false, blockedBy = 0, allowSmaller = false; // allowSmaller: a save code loaded on purpose
  function load() {
    let s = null;
    try {
      s = parse(localStorage.getItem(KEY));
      if (!s) { s = parse(localStorage.getItem(BACKUP_KEY)); fromBackup = !!s; }
    } catch (e) { readFailed = true; }
    if (!s) return fresh();
    const f = fresh();
    return Object.assign(f, s, { stage: Object.assign(f.stage, s.stage), hist: Object.assign(f.hist, s.hist), done: Object.assign(f.done, s.done) });
  }
  let state = load();
  function save() {
    if (readFailed) return;
    try {
      const raw = JSON.stringify(state), stored = parse(localStorage.getItem(KEY));
      if (stored && stored.xp > state.xp && !allowSmaller) {
        if (blockedBy !== stored.xp) { blockedBy = stored.xp; toast('Your owl has more feathers saved in another tab or window. <b>Reload</b> to carry on from there.', 8000); }
      } else localStorage.setItem(KEY, raw);
      // the backup only ever moves forward
      const b = parse(localStorage.getItem(BACKUP_KEY));
      if (!b || state.xp >= b.xp) localStorage.setItem(BACKUP_KEY, raw);
    } catch (e) { /* storage blocked or full */ }
  }
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* not supported */ }
  // a new day clears the checklist
  function rollDay() { if (state.done.day !== today()) state.done = { day: today(), games: [], bonus: false }; }

  // ---- levels: feathers earned ever (xp) ------------------------------------------------
  const TITLES = ['Owlet', 'Fluffball', 'Fledgling', 'Branch Hopper', 'First Flight', 'Night Flyer', 'Barn Owl', 'Moon Watcher',
    'Tree Keeper', 'Star Gazer', 'Hoot Master', 'Feather Scholar', 'Book Owl', 'Puzzle Owl', 'Sage of the Barn', 'Elder Owl',
    'Wise Owl', 'Very Wise Owl', 'Owl Professor', 'Wise Old Owl'];
  const stepXp = L => 200 + 150 * (L - 1); // from level L to L+1
  function levelOf(xp) {
    let L = 1, need = 0;
    while (xp >= need + stepXp(L)) { need += stepXp(L); L++; }
    return { L, into: xp - need, step: stepXp(L) };
  }
  const titleOf = L => L <= TITLES.length ? TITLES[L - 1] : `Wise Old Owl ${'★'.repeat(Math.min(5, L - TITLES.length))}`;

  // ---- decorations for the tree ----------------------------------------------------------
  const DECOS = [
    { id: 'nest', name: 'A cozy nest', icon: '🪺', cost: 150, desc: 'Twigs and moss on the branch.' },
    { id: 'moon', name: 'The moon', icon: '🌕', cost: 300, desc: 'A big friendly moon in the sky.' },
    { id: 'lantern', name: 'A lantern', icon: '🏮', cost: 500, desc: 'Hangs from the branch and glows.' },
    { id: 'flowers', name: 'Flowers', icon: '🌷', cost: 800, desc: 'Color all along the grass.' },
    { id: 'fireflies', name: 'Fireflies', icon: '✨', cost: 1200, desc: 'Little lights that drift and blink.' },
    { id: 'owlet', name: 'An owlet friend', icon: '🦉', cost: 1800, desc: 'A little owl to keep yours company.' },
    { id: 'mushrooms', name: 'Mushrooms', icon: '🍄', cost: 2500, desc: 'A ring of red mushrooms.' },
    { id: 'birdhouse', name: 'A birdhouse', icon: '🏠', cost: 3500, desc: 'Nailed to the trunk.' },
    { id: 'stars', name: 'Stars', icon: '⭐', cost: 5000, desc: 'The sky fills with stars.' },
    { id: 'swing', name: 'A swing', icon: '🪢', cost: 7000, desc: 'Hangs from the end of the branch.' },
    { id: 'pond', name: 'A pond', icon: '💧', cost: 9000, desc: 'With a lily pad and a frog.' },
    { id: 'owlet2', name: 'Another owlet', icon: '🐣', cost: 12000, desc: 'Now there are three.' },
    { id: 'lights', name: 'Fairy lights', icon: '💡', cost: 16000, desc: 'Strung along the branch.' },
    { id: 'rainbow', name: 'A rainbow', icon: '🌈', cost: 22000, desc: 'Across the evening sky.' },
    { id: 'crown', name: 'A golden crown', icon: '👑', cost: 30000, desc: 'For a very wise owl.' },
  ];
  const owns = id => state.owned.includes(id);

  // ---- the scene: an owl in its tree, drawn in SVG --------------------------------------
  const OWL_BODY = 'M14 24 L11 7 L25 15 Q32 12 39 15 L53 7 L50 24 Q57 36 51 49 Q44 60 32 60 Q20 60 13 49 Q7 36 14 24Z';
  // An owl in a 64x64 box. kind: brown (the player's owl) or snowy.
  function owlArt(kind = 'brown') {
    const snowy = kind === 'snowy', body = snowy ? '#f8fafc' : '#c9915e', belly = snowy ? '#e2e8f0' : '#f1dcc0', ring = snowy ? '#ffffff' : '#f8efe2';
    const spots = snowy ? '<g fill="#475569"><circle cx="20" cy="46" r="1.6"/><circle cx="27" cy="51" r="1.6"/><circle cx="37" cy="51" r="1.6"/><circle cx="44" cy="46" r="1.6"/><circle cx="32" cy="45" r="1.6"/><circle cx="16" cy="38" r="1.4"/><circle cx="48" cy="38" r="1.4"/></g>' : '';
    return `<path d="${OWL_BODY}" fill="${body}" stroke="${snowy ? '#94a3b8' : 'none'}" stroke-width="1.5"/><ellipse cx="32" cy="48" rx="11" ry="9" fill="${belly}" opacity=".6"/>${spots}`
      + `<circle cx="22.5" cy="30" r="9.5" fill="${ring}"/><circle cx="41.5" cy="30" r="9.5" fill="${ring}"/>`
      + `<circle cx="22.5" cy="30" r="6" fill="${snowy ? '#facc15' : '#fbbf24'}"/><circle cx="41.5" cy="30" r="6" fill="${snowy ? '#facc15' : '#fbbf24'}"/>`
      + '<circle cx="22.5" cy="30" r="3.2" fill="#0f172a"/><circle cx="41.5" cy="30" r="3.2" fill="#0f172a"/><circle cx="24" cy="28.5" r="1.1" fill="#fff"/><circle cx="43" cy="28.5" r="1.1" fill="#fff"/>'
      + '<path d="M28.5 37 L35.5 37 L32 43Z" fill="#f97316"/>';
  }
  const owlSvg = (kind, cls = '') => `<svg viewBox="0 0 64 64" class="${cls}">${owlArt(kind)}</svg>`;
  function renderScene(newId) {
    const L = levelOf(state.xp).L, has = id => owns(id), deco = (id, svg) => has(id) ? `<g class="deco${id === newId ? ' new' : ''}">${svg}</g>` : '';
    const stars = [[30, 20], [90, 35], [140, 15], [200, 28], [330, 18], [370, 40], [300, 50], [110, 60], [20, 75], [380, 80], [250, 12], [170, 45]]
      .map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 3 ? 1.2 : 1.8}" fill="#fff"><animate attributeName="opacity" values="1;.3;1" dur="${2 + i % 4}s" repeatCount="indefinite"/></circle>`).join('');
    const flies = [[90, 150], [130, 175], [300, 160], [330, 120], [60, 120], [210, 190], [360, 185]]
      .map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="2.2" fill="#fde047"><animate attributeName="opacity" values="0;1;0" dur="${1.5 + i * 0.3}s" repeatCount="indefinite"/><animateTransform attributeName="transform" type="translate" values="0 0;6 -5;0 0" dur="${3 + i % 3}s" repeatCount="indefinite"/></circle>`).join('');
    const flowers = [[30, 212, '#f472b6'], [55, 216, '#fde047'], [80, 211, '#60a5fa'], [300, 213, '#f472b6'], [330, 217, '#c084fc'], [380, 212, '#fde047'], [355, 209, '#fb7185']]
      .map(([x, y, c]) => `<path d="M${x} ${y + 8} L${x} ${y}" stroke="#15803d" stroke-width="1.6"/><g fill="${c}"><circle cx="${x - 2.5}" cy="${y}" r="2.6"/><circle cx="${x + 2.5}" cy="${y}" r="2.6"/><circle cx="${x}" cy="${y - 2.5}" r="2.6"/><circle cx="${x}" cy="${y + 2.5}" r="2.6"/></g><circle cx="${x}" cy="${y}" r="1.6" fill="#fff7ed"/>`).join('');
    const lights = [125, 140, 155, 170, 185, 200, 215, 230].map((x, i) => `<circle cx="${x}" cy="${131 + Math.sin(i * 1.3) * 3 + 4}" r="2.4" fill="${['#f472b6', '#fde047', '#60a5fa', '#4ade80'][i % 4]}"><animate attributeName="opacity" values="1;.4;1" dur="${1 + (i % 3) * 0.4}s" repeatCount="indefinite"/></circle>`).join('');
    const glasses = L >= 5 ? '<g fill="none" stroke="#1f2937" stroke-width="2"><circle cx="22.5" cy="30" r="8"/><circle cx="41.5" cy="30" r="8"/><path d="M30.5 29 Q32 27.5 33.5 29"/></g>' : '';
    const cap = L >= 10 && !has('crown') ? '<g><path d="M12 12 L32 4 L52 12 L32 20Z" fill="#1f2937"/><path d="M22 15 L22 21 Q32 26 42 21 L42 15" fill="#111827"/><path d="M52 12 L54 24" stroke="#fbbf24" stroke-width="1.6"/><circle cx="54" cy="25" r="2" fill="#fbbf24"/></g>' : '';
    const crown = has('crown') ? `<g class="deco${newId === 'crown' ? ' new' : ''}"><path d="M18 14 L20 2 L26 9 L32 0 L38 9 L44 2 L46 14Z" fill="#facc15" stroke="#b45309" stroke-width="1"/><circle cx="32" cy="7" r="1.8" fill="#ef4444"/></g>` : '';
    const badge = L >= 20 ? '<path d="M32 46 l2 4.5 5 .5-3.8 3.3 1.2 4.9-4.4-2.6-4.4 2.6 1.2-4.9-3.8-3.3 5-.5z" fill="#facc15" stroke="#b45309" stroke-width=".8"/>' : '';
    const grow = 0.95 + Math.min(L, 20) * 0.02;
    $('#scene').innerHTML = `<svg viewBox="0 0 400 225" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e1b4b"/><stop offset=".55" stop-color="#6d28d9"/><stop offset="1" stop-color="#fb923c"/></linearGradient>
        <radialGradient id="glow"><stop offset="0" stop-color="#fef9c3" stop-opacity=".7"/><stop offset="1" stop-color="#fef9c3" stop-opacity="0"/></radialGradient></defs>
      <rect width="400" height="225" fill="url(#sky)"/>
      ${deco('rainbow', '<g fill="none" stroke-width="7" opacity=".55"><path d="M40 200 A150 150 0 0 1 340 200" stroke="#ef4444"/><path d="M47 200 A143 143 0 0 1 333 200" stroke="#f59e0b"/><path d="M54 200 A136 136 0 0 1 326 200" stroke="#fde047"/><path d="M61 200 A129 129 0 0 1 319 200" stroke="#22c55e"/><path d="M68 200 A122 122 0 0 1 312 200" stroke="#3b82f6"/><path d="M75 200 A115 115 0 0 1 305 200" stroke="#a855f7"/></g>')}
      ${deco('stars', stars)}
      ${deco('moon', '<circle cx="62" cy="48" r="40" fill="url(#glow)"/><circle cx="62" cy="48" r="20" fill="#fef9c3"/><circle cx="55" cy="43" r="4" fill="#fde68a"/><circle cx="68" cy="54" r="3" fill="#fde68a"/>')}
      <path d="M0 190 Q80 160 170 185 T400 175 V225 H0Z" fill="#4c1d95"/>
      <path d="M0 205 Q100 190 200 205 T400 200 V225 H0Z" fill="#14532d"/>
      ${deco('pond', '<ellipse cx="335" cy="214" rx="42" ry="8" fill="#38bdf8" opacity=".85"/><ellipse cx="322" cy="213" rx="8" ry="3" fill="#16a34a"/><circle cx="321" cy="210" r="3" fill="#22c55e"/><circle cx="319.5" cy="208.5" r="1" fill="#fff"/><circle cx="322.5" cy="208.5" r="1" fill="#fff"/>')}
      <path d="M262 225 Q258 160 266 60 L282 60 Q290 160 290 225Z" fill="#78350f"/>
      <path d="M268 140 Q200 128 110 132 L110 140 Q200 138 268 152Z" fill="#78350f"/>
      <g fill="#166534"><circle cx="270" cy="55" r="44"/><circle cx="315" cy="75" r="32"/><circle cx="230" cy="70" r="30"/><circle cx="290" cy="30" r="26"/></g>
      <g fill="#15803d"><circle cx="255" cy="45" r="20"/><circle cx="300" cy="55" r="18"/></g>
      ${deco('birdhouse', '<rect x="268" y="150" width="20" height="20" fill="#dc2626"/><path d="M265 151 L278 139 L291 151Z" fill="#7f1d1d"/><circle cx="278" cy="160" r="3.5" fill="#1f2937"/>')}
      ${deco('swing', '<path d="M122 136 L118 178 M140 136 L144 178" stroke="#e7e5e4" stroke-width="1.2"/><rect x="113" y="177" width="36" height="4" rx="2" fill="#a16207"/>')}
      ${deco('lantern', '<path d="M230 140 L230 152" stroke="#fde68a" stroke-width="1"/><circle cx="230" cy="161" r="16" fill="url(#glow)"/><rect x="224" y="152" width="12" height="15" rx="3" fill="#f59e0b"/><rect x="226" y="154" width="8" height="11" rx="2" fill="#fef3c7"/>')}
      ${deco('lights', lights)}
      ${deco('nest', '<ellipse cx="135" cy="130" rx="20" ry="8" fill="#a16207"/><path d="M117 128 Q135 136 153 128 M120 132 Q135 127 150 133" stroke="#713f12" stroke-width="1.5" fill="none"/><ellipse cx="130" cy="124" rx="4" ry="5" fill="#e0f2fe"/><ellipse cx="139" cy="124" rx="4" ry="5" fill="#e0f2fe"/>')}
      ${deco('owlet', `<g transform="translate(212 113) scale(.36)">${owlArt('brown')}</g>`)}
      ${deco('owlet2', `<g transform="translate(126 111) scale(.28)">${owlArt('snowy')}</g>`)}
      <g transform="translate(${180 - 32 * grow * 0.85} ${136 - 60 * grow * 0.85}) scale(${grow * 0.85})"><g class="owl" id="sceneOwl">${owlArt('brown')}${glasses}${cap}${crown}${badge}</g></g>
      ${deco('mushrooms', '<g><path d="M95 212 v-7" stroke="#fef3c7" stroke-width="3"/><path d="M88 206 Q95 196 102 206Z" fill="#dc2626"/><path d="M110 214 v-5" stroke="#fef3c7" stroke-width="2.4"/><path d="M105 210 Q110 203 115 210Z" fill="#dc2626"/><circle cx="93" cy="202" r="1.2" fill="#fff"/><circle cx="98" cy="203" r="1.2" fill="#fff"/></g>')}
      ${deco('flowers', flowers)}
      ${deco('fireflies', flies)}
    </svg>`;
    const o = $('#sceneOwl');
    o.addEventListener('pointerdown', () => { sfx.hoot(); o.classList.remove('hop'); void o.getBoundingClientRect(); o.classList.add('hop'); });
  }

  // ---- effects: confetti and floating numbers on a canvas over everything -------------
  const fx = $('#fx'), fctx = fx.getContext('2d'), parts = [], floats = [];
  let fxOn = false;
  function fxSize() { const d = window.devicePixelRatio || 1; fx.width = innerWidth * d; fx.height = innerHeight * d; fctx.setTransform(d, 0, 0, d, 0, 0); }
  fxSize(); addEventListener('resize', fxSize);
  const COLORS = ['#f97316', '#14b8a6', '#a855f7', '#3b82f6', '#fbbf24', '#f472b6', '#22c55e'];
  function confetti(n = 120) {
    for (let i = 0; i < n; i++) parts.push({ x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * 0.5, vx: (Math.random() - 0.5) * 60, vy: 120 + Math.random() * 160, r: Math.random() * 6, s: (Math.random() - 0.5) * 8, w: 6 + Math.random() * 6, h: 4 + Math.random() * 4, c: pick(COLORS), life: 4 });
    runFx();
  }
  function sparkle(el, n = 14) {
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, v = 120 + Math.random() * 160; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, r: 0, s: 6, w: 7, h: 7, c: pick(COLORS), life: 0.8, star: true }); }
    runFx();
  }
  function floatText(el, text, color = '#fbbf24') {
    const r = el.getBoundingClientRect();
    floats.push({ x: r.left + r.width / 2, y: r.top + 10, text, color, life: 1.1 });
    runFx();
  }
  let fxLast = 0;
  function runFx() { if (!fxOn) { fxOn = true; fxLast = performance.now(); requestAnimationFrame(fxFrame); } }
  function fxFrame(now) {
    const dt = Math.min(0.05, (now - fxLast) / 1000); fxLast = now;
    fctx.clearRect(0, 0, innerWidth, innerHeight);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.s * dt;
      if (p.star) p.vy += 400 * dt; else p.x += Math.sin(now / 300 + i) * 0.6;
      if (p.life <= 0 || p.y > innerHeight + 30) { parts.splice(i, 1); continue; }
      fctx.save(); fctx.globalAlpha = Math.min(1, p.life * 2); fctx.translate(p.x, p.y); fctx.rotate(p.r); fctx.fillStyle = p.c;
      if (p.star) { fctx.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5, rr = k % 2 ? 2 : 5; fctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } fctx.fill(); }
      else { fctx.scale(1, Math.cos(p.r * 1.5)); fctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); }
      fctx.restore();
    }
    fctx.textAlign = 'center'; fctx.font = '900 28px Nunito, sans-serif';
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i];
      f.life -= dt; f.y -= 50 * dt;
      if (f.life <= 0) { floats.splice(i, 1); continue; }
      fctx.globalAlpha = Math.min(1, f.life * 2); fctx.lineWidth = 5; fctx.strokeStyle = 'rgba(0,0,0,.5)'; fctx.strokeText(f.text, f.x, f.y); fctx.fillStyle = f.color; fctx.fillText(f.text, f.x, f.y);
    }
    fctx.globalAlpha = 1;
    if (parts.length || floats.length) requestAnimationFrame(fxFrame); else { fxOn = false; fctx.clearRect(0, 0, innerWidth, innerHeight); }
  }

  // ---- toast and sheet -------------------------------------------------------------------
  let toastT = null;
  function toast(html, ms = 3000) {
    const t = $('#toast'); t.innerHTML = html; t.classList.remove('hidden');
    t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), ms);
  }
  let sheetClose = null;
  function openSheet(html, color, onClose) {
    $('#sheetBody').innerHTML = html;
    $('#sheet').style.setProperty('--c', color || '#4f46e5');
    $('#sheet').classList.remove('hidden');
    $('#sheet .sheet-card').scrollTop = 0;
    sheetClose = onClose || null;
  }
  function closeSheet() { $('#sheet').classList.add('hidden'); const f = sheetClose; sheetClose = null; if (f) f(); }
  $('#sheetX').onclick = closeSheet;
  $('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });

  // ---- the games ---------------------------------------------------------------------------
  // pace: what's recorded each session, and whether lower is better (it is, for all four)
  // Times in words, not "ms" or "s": seconds, with two decimals under one second.
  const secs = v => v < 1 ? v.toFixed(2) : v < 10 ? v.toFixed(1) : String(Math.round(v));
  const flashWords = ms => `${secs(ms / 1000)}-second flash`;
  // "3 matches in a row", or just "1 match" when there was no streak
  const inARow = (n, [one, many]) => n >= 2 ? `${n} ${many} in a row` : `${n} ${n === 1 ? one : many}`;
  const GAMES = {
    sums: { name: 'Quick Sums', icon: '➕', color: '#f97316', desc: 'Twelve easy sums, as quick as you can.', unit: v => `${secs(v)} seconds a sum`, inARow: ['right answer', 'right answers'], stages: 8 },
    eyes: { name: 'Owl Eyes', icon: '👀', color: '#14b8a6', desc: 'Spot the owl and the mouse in a flash.', unit: flashWords, paceLabel: 'your flash for next time', inARow: ['time both right', 'times both right'], stages: 7 },
    words: { name: 'Word Nest', icon: '🔤', color: '#a855f7', desc: 'Crossword clues, one word at a time.', unit: v => `${secs(v)} seconds a word`, inARow: ['word', 'words'], stages: 6 },
    pairs: { name: 'Owl Pairs', icon: '🃏', color: '#3b82f6', desc: 'Turn the cards and find the pairs.', unit: v => `${secs(v)} seconds`, inARow: ['match', 'matches'], stages: 5 },
  };
  let run = null; // the game being played
  const stage = $('#stage');
  function setProgress() {
    $('#progFill').style.width = `${(run.i / run.n) * 100}%`;
    $('#progText').textContent = `${Math.min(run.i + 1, run.n)} of ${run.n}`;
  }
  function showCombo() {
    const c = $('#combo');
    c.textContent = run.combo >= 3 ? `🔥 ${inARow(run.combo, GAMES[run.id].inARow)}` : '';
    if (run.combo >= 3) { c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }
    $('#playFeathers').textContent = run.earned ? `🪶 +${fmtN(run.earned)}` : '';
  }
  // A right answer: feathers (more for speed and for a run of them), a sound and a sparkle.
  function reward(el, base) {
    run.combo++; run.bestCombo = Math.max(run.bestCombo, run.combo);
    const mult = 1 + Math.min(run.combo - 1, 10) * 0.1, got = Math.round(base * mult);
    run.earned += got; state.feathers += got; state.xp += got;
    sfx.good(run.combo); floatText(el, `+${got}`); sparkle(el, 10);
    updateChips(); showCombo();
  }
  function miss() { run.combo = 0; sfx.bad(); showCombo(); }
  function startGame(id) {
    rollDay();
    const g = GAMES[id];
    run = { id, i: 0, n: 1, combo: 0, bestCombo: 0, earned: 0, right: 0, times: [], t0: clock(), level0: levelOf(state.xp).L, live: true };
    document.documentElement.style.setProperty('--c', g.color);
    $('#home').classList.add('hidden'); $('#play').classList.remove('hidden');
    scrollTo(0, 0);
    stage.innerHTML = '';
    parts.length = 0; floats.length = 0;
    IMPL[id](run);
    setProgress(); showCombo();
  }
  function leaveGame() {
    if (run) run.live = false;
    run = null;
    $('#play').classList.add('hidden'); $('#home').classList.remove('hidden');
    renderHome();
    save();
  }
  $('#btnQuit').onclick = () => {
    if (run && run.i > 0 && !confirm('Stop this game? You keep the feathers you have earned.')) return;
    leaveGame();
  };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').classList.contains('hidden')) closeSheet(); });

  // The end of a game: record the pace, adjust the stage, mark today, level up.
  function finish({ value, right, of, stageUp, stageDown, extra = [], tip = '', chart = '', cheer: cheerSaid = '' }) {
    if (!run || !run.live) return;
    run.live = false;
    const id = run.id, g = GAMES[id], st = state.stage[id];
    const prev = state.hist[id].filter(h => h.s === st).slice(-1)[0];
    state.hist[id].push({ d: today(), v: Math.round(value * 100) / 100, s: st, r: right, n: of });
    if (state.hist[id].length > 400) state.hist[id].splice(0, state.hist[id].length - 400);
    const bestKey = `${id}${st}`, oldBest = state.best[bestKey], isBest = oldBest === undefined || value < oldBest;
    if (isBest) state.best[bestKey] = value;
    let note = '';
    if (stageUp && st < g.stages) { state.stage[id] = st + 1; note = `<div class="result-note up">⬆️ Moving up to stage ${st + 1} next time. A little harder!</div>`; }
    else if (stageDown && st > 1) { state.stage[id] = st - 1; note = '<div class="result-note">Next time will be a little easier.</div>'; }
    else if (prev && value < prev.v) note = `<div class="result-note up">Faster than last time (${g.unit(prev.v)})!</div>`;
    else if (prev) note = `<div class="result-note">Last time: ${g.unit(prev.v)}. Steady practice is what counts.</div>`;
    // the day's checklist, streak and bonus
    rollDay();
    if (!state.done.games.includes(id)) state.done.games.push(id);
    const t = today();
    if (state.lastDay !== t) {
      state.streak = state.lastDay === yesterday() ? state.streak + 1 : 1;
      state.bestStreak = Math.max(state.bestStreak, state.streak);
      state.lastDay = t;
      if (!state.days.includes(t)) state.days.push(t);
      if (state.days.length > 400) state.days.splice(0, state.days.length - 400);
    }
    let bonus = '';
    if (!state.done.bonus && GAME_IDS.every(x => state.done.games.includes(x))) {
      state.done.bonus = true;
      const b = 100 + 10 * Math.min(state.streak, 30);
      state.feathers += b; state.xp += b; run.earned += b;
      bonus = `<div class="result-note up">🌟 All four done today! <b>+${b}</b> bonus feathers. Come back tomorrow for <b>${state.streak + 1} days in a row</b>, or keep playing for more.</div>`;
    }
    state.plays++;
    updateChips();
    const L = levelOf(state.xp).L, leveled = L > run.level0;
    save();
    sfx.done();
    if (leveled) setTimeout(() => { sfx.levelUp(); confetti(160); }, 500); else if (bonus) confetti(80);
    const next = GAME_IDS.find(x => !state.done.games.includes(x));
    const cheer = cheerSaid || (right === of ? 'Perfect!' : right >= of * 0.8 ? 'Well done!' : 'Nice practice!');
    openSheet(`<h2 class="result-title">${g.icon} ${g.name}</h2>
      <div class="result-big">${right} of ${of}<small>${cheer}</small></div>
      <div class="result-grid">
        <div><b>${g.unit(value)}</b><span>${g.paceLabel || 'your pace'}${isBest && oldBest !== undefined ? ' · new best!' : ''}${extra.map(x => ` · ${x}`).join('')}</span></div>
        <div><b>🪶 +${fmtN(run.earned)}</b><span>feathers</span></div>
        <div><b>${inARow(run.bestCombo, g.inARow)}</b></div>
        <div><b>Stage ${st}</b><span>of ${g.stages}</span></div>
      </div>${chart}
      ${leveled ? `<div class="result-note up">🎉 <b>Level up!</b> Your owl is now <b>${titleOf(L)}</b> (level ${L}).</div>` : ''}
      ${bonus}${note}${tip ? `<div class="result-note">${tip}</div>` : ''}
      <div class="row">
        <button id="rAgain">Play again</button>
        ${next ? `<button id="rNext" class="primary">Next: ${GAMES[next].name}</button>` : '<button id="rHome" class="primary">To the tree</button>'}
      </div>`, g.color, leaveGame);
    $('#rAgain').onclick = () => { sheetClose = null; closeSheet(); startGame(id); };
    if (next) $('#rNext').onclick = () => { sheetClose = null; closeSheet(); startGame(next); };
    else $('#rHome').onclick = closeSheet;
  }

  const IMPL = {};

  // ---- Quick Sums ------------------------------------------------------------------------
  // The kinds of sum each stage uses: [operator, () => [first number, second number]].
  function sumOps(s) {
    const r = (a, b) => a + rnd(b - a + 1);
    const div = (a, b) => ['÷', () => { const x = r(a[0], a[1]), y = r(b[0], b[1]); return [x * y, x]; }];
    if (s === 1) return [['+', () => [r(1, 9), r(1, 9)]]];
    if (s === 2) return [['+', () => [r(2, 12), r(2, 8)]], ['−', () => { const a = r(5, 20); return [a, r(1, Math.min(9, a))]; }]];
    if (s === 3) return [['+', () => [r(10, 89), r(2, 9)]], ['−', () => [r(12, 99), r(2, 9)]], ['×', () => [r(2, 5), r(2, 5)]]];
    if (s === 4) return [['+', () => [r(10, 60), r(10, 39)]], ['−', () => { const a = r(20, 99); return [a, r(5, a - 5)]; }], ['×', () => [r(2, 5), r(2, 9)]]];
    if (s === 5) return [['+', () => [r(15, 75), r(15, 75)]], ['−', () => { const a = r(30, 99); return [a, r(11, a - 5)]; }], ['×', () => [r(2, 9), r(2, 9)]], div([2, 5], [2, 9])];
    if (s === 6) return [['+', () => [r(25, 99), r(25, 99)]], ['−', () => { const a = r(40, 150); return [a, r(12, a - 10)]; }], ['×', () => [r(3, 9), r(3, 9)]], div([2, 9], [2, 9])];
    if (s === 7) return [['+', () => [r(100, 400), r(20, 99)]], ['−', () => [r(100, 400), r(20, 99)]], ['×', () => [r(11, 25), r(2, 6)]], div([3, 12], [3, 12])];
    return [['+', () => [r(100, 900), r(100, 400)]], ['−', () => { const a = r(200, 900); return [a, r(50, a - 50)]; }], ['×', () => [r(12, 40), r(3, 9)]], div([6, 12], [6, 15])];
  }
  const SUM_FN = { '+': (a, b) => a + b, '−': (a, b) => a - b, '×': (a, b) => a * b, '÷': (a, b) => a / b };
  const sumOf = (op, a, b) => [`${a} ${op} ${b}`, SUM_FN[op](a, b)];
  function makeSum(s, ops = sumOps(s)) { const [op, gen] = pick(ops); return sumOf(op, ...gen()); }
  // A pattern to keep her awake: 3 or 4 sums whose answers count up (10, 11, 12, or by
  // the times table), then one that looks like the next but isn't.
  function patternSums(ops) {
    const kinds = ops.filter(([op]) => op !== '÷');
    if (!kinds.length) return null;
    const [op, gen] = pick(kinds), len = 3 + rnd(2), out = [];
    let [a, b] = gen();
    if (op === '×') {
      a = Math.max(2, a);
      for (let i = 0; i < len; i++) out.push(sumOf(op, a, b + i));
      out.push(sumOf(op, a + (a > 2 && Math.random() < 0.5 ? -1 : 1), b + len)); // a different first number
    } else {
      if (op === '−') b = Math.min(b, a - 1);
      for (let i = 0; i < len; i++) out.push(sumOf(op, a + i, b));
      const ds = [-2, -1, 1, 2].filter(d => b + d >= 1 && (op === '+' || b + d <= a + len));
      out.push(sumOf(op, a + len, b + pick(ds))); // a different second number
    }
    return out;
  }
  // A round's sums: on stages 1 to 3 all one kind (all adding, say), and most rounds have
  // one pattern somewhere in them.
  function planSums(s, n) {
    let ops = sumOps(s);
    if (s <= 3) ops = [pick(ops)];
    const pat = Math.random() < 0.6 ? patternSums(ops) : null, at = pat ? rnd(n - pat.length + 1) : -1, out = [];
    while (out.length < n) {
      if (out.length === at) { out.push(...pat); continue; }
      let q; do { q = makeSum(s, ops); } while (out.length && q[0] === out[out.length - 1][0]);
      out.push(q);
    }
    return out;
  }
  // The height left on the screen from the top of el down, above the phone's home bar
  function roomFrom(el) {
    const pad = parseFloat(getComputedStyle(document.getElementById('app')).paddingBottom) || 24;
    return innerHeight - (el.getBoundingClientRect().top + scrollY) - pad;
  }
  // Quick Sums fits on the screen without scrolling: the round's widest sum stays on one
  // line (every sum gets the same size), then the keys share the height that's left
  function fitSums(qs) {
    const sum = document.querySelector('.sum'), pad = document.querySelector('.pad');
    if (!sum || !pad) return;
    if (qs) fitSums.qs = qs;
    const probe = sum.cloneNode(true), q = probe.querySelector('#q'), a = probe.querySelector('#a');
    q.removeAttribute('id'); a.removeAttribute('id');
    sum.style.fontSize = '';
    const base = parseFloat(getComputedStyle(sum).fontSize);
    probe.style.cssText = `position:absolute;visibility:hidden;left:0;top:0;font-size:${base}px`;
    sum.after(probe);
    let wide = 0;
    for (const [text, ans] of fitSums.qs) { q.textContent = text; a.textContent = ans; wide = Math.max(wide, probe.offsetWidth); }
    probe.remove();
    if (wide > sum.clientWidth) sum.style.fontSize = `${Math.floor(base * sum.clientWidth / wide)}px`;
    pad.style.removeProperty('--key');
    const key = Math.floor((roomFrom(pad) - 3 * 10 - 5) / 4); // three gaps, and the last row's shadow
    if (key < pad.querySelector('button').offsetHeight) pad.style.setProperty('--key', `${Math.max(44, key)}px`);
  }
  addEventListener('resize', () => fitSums());
  IMPL.sums = run => {
    const s = state.stage.sums;
    run.n = 12;
    stage.innerHTML = `<div class="prompt-card" id="card"><div class="sum"><span id="q"></span> = <span class="ans" id="a">&nbsp;</span></div><div class="hint-line" id="hint"></div></div>
      <div class="pad">${[7, 8, 9, 4, 5, 6, 1, 2, 3].map(n => `<button data-k="${n}">${n}</button>`).join('')}<button class="fn" data-k="back" aria-label="Delete">⌫</button><button data-k="0">0</button><button class="fn" data-k="clear" aria-label="Clear">C</button></div>`;
    let ans = 0, typed = '', tq = 0, busy = false;
    const qs = planSums(s, run.n);
    fitSums(qs);
    const card = $('#card');
    function next() {
      if (!run.live) return;
      if (run.i >= run.n) {
        const avg = run.times.reduce((a, b) => a + b, 0) / run.times.length;
        return finish({ value: avg, right: run.right, of: run.n, stageUp: run.right >= 11 && avg <= 5, stageDown: run.right < 9 });
      }
      const q = qs[run.i];
      ans = q[1]; typed = '';
      $('#q').textContent = q[0]; $('#a').innerHTML = '&nbsp;'; $('#hint').textContent = '';
      card.className = 'prompt-card'; tq = clock(); busy = false; setProgress();
    }
    function press(k) {
      if (busy || !run.live) return;
      sfx.key();
      if (k === 'back') typed = typed.slice(0, -1);
      else if (k === 'clear') typed = '';
      else if (typed.length < 4) typed += k;
      $('#a').textContent = typed || '\u00a0';
      if (typed.length >= String(ans).length) check(); // no answer is negative
    }
    function check() {
      busy = true;
      const ms = clock() - tq;
      run.times.push(ms / 1000);
      if (Number(typed) === ans) {
        run.right++; card.className = 'prompt-card good';
        reward(card, 10 + (ms < 2500 ? 5 : ms < 4500 ? 3 : ms < 7000 ? 1 : 0));
        run.i++; setTimeout(next, 350);
      } else {
        miss(); card.className = 'prompt-card bad shake'; $('#a').textContent = ans; $('#hint').textContent = `Not quite: it's ${ans}.`;
        run.i++; setTimeout(next, 1500);
      }
    }
    stage.querySelector('.pad').addEventListener('pointerdown', e => { const b = e.target.closest('button'); if (b) { e.preventDefault(); press(b.dataset.k); } });
    run.onKey = e => { if (/^[0-9]$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('back'); else if (e.key === 'c' || e.key === 'C') press('clear'); };
    next();
  };
  document.addEventListener('keydown', e => { if (run && run.live && run.onKey && $('#sheet').classList.contains('hidden')) run.onKey(e); });

  // ---- Owl Eyes: what flashed by? ---------------------------------------------------------
  // Like the useful-field-of-view task: an owl in the middle and a mouse out to the side
  // flash for a moment, then a mask. Which owl, and where was the mouse? The flash gets
  // shorter after each right answer and longer after a miss, so it settles where it's hard.
  const MOUSE = '<g><path d="M-9 3 Q-16 6 -18 0" stroke="#e7e5e4" stroke-width="1.6" fill="none"/><ellipse cx="0" cy="2" rx="10" ry="6.5" fill="#a8a29e"/><circle cx="7" cy="-3" r="3.6" fill="#d6d3d1"/><circle cx="7" cy="-3" r="2" fill="#fda4af"/><circle cx="9" cy="1" r="1.2" fill="#1c1917"/><circle cx="12" cy="3" r="1" fill="#fb7185"/></g>';
  const LEAF = '<path d="M0 -7 L6.5 5 L-6.5 5Z" fill="#a8a29e" stroke="#78716c" stroke-width="1"/>';
  // Stages: where the mouse can be (4 spots, then 8, then 16) and how many grey triangles
  // crowd the picture, in small steps so moving up feels like progress.
  const EYES_STAGES = [null, { spots: 4, leaves: 0 }, { spots: 4, leaves: 4 }, { spots: 8, leaves: 0 }, { spots: 8, leaves: 6 },
    { spots: 8, leaves: 12 }, { spots: 16, leaves: 12 }, { spots: 16, leaves: 22 }];
  function eyesSpots(n) {
    const out = [], ring = (count, r, turn) => { for (let k = 0; k < count; k++) { const a = k * 2 * Math.PI / count - Math.PI / 2 + turn; out.push([50 + Math.cos(a) * r, 50 + Math.sin(a) * r]); } };
    ring(Math.min(n, 8), 38, 0);
    if (n > 8) ring(8, 24, Math.PI / 8);
    return out;
  }
  // Which side the mouse was on, and whether she found it: L/R a miss, l/r found, the
  // last 300. Mice straight up or down don't count.
  function noteSide(x, found) {
    if (Math.abs(x - 50) < 5) return;
    const c = x < 50 ? 'l' : 'r';
    state.eyesSides = ((state.eyesSides || '') + (found ? c : c.toUpperCase())).slice(-300);
  }
  // A side she misses clearly more often than the other, over enough rounds to be sure
  // (at least 40 mice on each side, twice as many misses, and a two-proportion z of 2.5+).
  function sideMisses() {
    const t = state.eyesSides || '', n = ch => t.split(ch).length - 1;
    const L = { n: n('l') + n('L'), m: n('L') }, R = { n: n('r') + n('R'), m: n('R') };
    if (L.n < 40 || R.n < 40) return null;
    const pl = L.m / L.n, pr = R.m / R.n, p = (L.m + R.m) / (L.n + R.n);
    const se = Math.sqrt(p * (1 - p) * (1 / L.n + 1 / R.n));
    if (!se) return null;
    const z = (pl - pr) / se, worse = z > 0 ? 'left' : 'right', [hi, lo] = z > 0 ? [pl, pr] : [pr, pl];
    if (Math.abs(z) < 2.5 || hi < lo * 2 || hi - lo < 0.1) return null;
    return { worse, other: worse === 'left' ? 'right' : 'left', hi: Math.round(hi * 100), lo: Math.round(lo * 100) };
  }
  const sideNote = sm => `You miss the mouse on the <b>${sm.worse}</b> side more often than on the ${sm.other} (about ${sm.hi} in 100 times, against ${sm.lo} in 100). That can just be a habit of where you look, but if it keeps showing up, it's worth mentioning to an eye doctor: a check of your side vision is quick and easy.`;
  // The round as bars, one per flash: the taller the bar, the longer the flash. Green
  // bars were both right (the next flash got shorter), orange ones a miss (it got longer).
  // A dashed bar at the end is the flash she starts with next time.
  function eyesChart(tries, nextMs) {
    if (tries.length < 2) return '';
    const W = 320, top = 24, base = 116, n = tries.length, slot = (W - 16) / (n + 1), bw = Math.min(24, slot * 0.72);
    const hi = Math.max(nextMs, ...tries.map(t => t.ms)), h = ms => Math.max(3, ms / hi * (base - top));
    const lo = tries.reduce((a, t, i) => (t.ms < tries[a].ms ? i : a), 0), label = new Set([0, ...(lo < n - 1 ? [lo] : [])]); // the next bar has its own
    const bars = tries.map((t, i) => {
      const x = 8 + i * slot + (slot - bw) / 2, y = base - h(t.ms);
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${(base - y).toFixed(1)}" rx="4" fill="${t.ok ? '#22c55e' : '#ea580c'}"/>` +
        (label.has(i) ? `<text x="${(x + bw / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="13" font-weight="800" fill="#374151">${secs(t.ms / 1000)}</text>` : '');
    }).join('');
    const tx = i => (8 + i * slot + slot / 2).toFixed(1), nx = 8 + n * slot + (slot - bw) / 2, ny = base - h(nextMs);
    const next = `<rect x="${(nx + 1).toFixed(1)}" y="${(ny + 1).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${(base - ny - 1).toFixed(1)}" rx="4" fill="#fff" stroke="#64748b" stroke-width="2" stroke-dasharray="4 3"/>` +
      `<text x="${tx(n)}" y="${(ny - 6).toFixed(1)}" text-anchor="middle" font-size="13" font-weight="800" fill="#374151">${secs(nextMs / 1000)}</text>`;
    return `<div class="eyes-chart"><svg viewBox="0 0 ${W} 138" role="img" aria-label="How long each flash lasted this round">
      <line x1="6" y1="${base}" x2="${W - 6}" y2="${base}" stroke="#cbd5e1" stroke-width="2"/>${bars}${next}
      <text x="${tx(0)}" y="134" text-anchor="middle" font-size="12" fill="#6b7280">1st</text><text x="${tx(n - 1)}" y="134" text-anchor="middle" font-size="12" fill="#6b7280">${n}th</text><text x="${tx(n)}" y="134" text-anchor="middle" font-size="12" font-weight="800" fill="#374151">next</text></svg>
      <p><span class="dot" style="background:#22c55e"></span>both right <span class="dot" style="background:#ea580c"></span>a miss <span class="dot next"></span>next time</p>
      <p>Each bar is one flash, in seconds: the shorter the bar, the quicker the flash. A right answer makes the next flash shorter, and a miss makes it longer.</p></div>`;
  }
  IMPL.eyes = run => {
    const st = clamp(state.stage.eyes, 1, 7), cfg = EYES_STAGES[st];
    run.n = 10;
    let ms = clamp(state.eyesMs || 400, 17, 1000), both = 0, streak = 0;
    const tries = []; // each flash and whether both answers were right, for the chart
    stage.innerHTML = `<div class="eyes-q" id="eq">Ready?</div><div class="eyes-wrap"><div class="eyes-box" id="box"></div><div class="choice-row hidden" id="owlPick">
      <button class="choice" data-o="brown">${owlSvg('brown')}Brown owl</button><button class="choice" data-o="snowy">${owlSvg('snowy')}Snowy owl</button></div>
      <div class="eyes-start" id="eyesStart"><p>An owl and a mouse will flash for a moment. Remember <b>which owl</b> was in the middle and <b>where the mouse</b> was.</p><button class="big-go" id="eyesGo">Start</button></div></div>`;
    const box = $('#box'), spots = eyesSpots(cfg.spots);
    let target, mouseAt, phase = 'idle', gotOwl = false;
    const svg = inner => `<svg viewBox="0 0 100 100">${inner}</svg>`;
    function trial() {
      if (!run.live) return;
      if (run.i >= run.n) {
        const up = ms <= 90 && both >= 7, down = (ms >= 700 || both < 4) && st > 1; // fewer than 4 of 10 means this stage is too hard for now
        state.eyesMs = up ? Math.max(ms * 2.5, 200) : down ? 300 : ms; // a new stage starts with a longer flash
        // a side she keeps missing: said after a round at most once a week (always on Your pace)
        const sm = sideMisses(), weekAgo = Date.now() - 7 * 864e5;
        const sideTip = sm && !(state.eyesSideTold > weekAgo) ? (state.eyesSideTold = Date.now(), `👀 ${sideNote(sm)}`) : '';
        return finish({ value: ms, right: both, of: run.n, stageUp: up, stageDown: down, tip: sideTip, chart: eyesChart(tries, state.eyesMs) });
      }
      setProgress();
      target = Math.random() < 0.5 ? 'brown' : 'snowy';
      mouseAt = rnd(spots.length);
      $('#owlPick').classList.add('hidden');
      $('#eq').textContent = 'Watch the middle…';
      box.innerHTML = svg('<circle cx="50" cy="50" r="3" fill="#fff"><animate attributeName="r" values="2;5;2" dur=".7s" repeatCount="indefinite"/></circle>');
      phase = 'wait';
      setTimeout(show, 900);
    }
    function show() {
      if (!run.live) return;
      let distract = '';
      if (cfg.leaves) {
        for (let i = 0; i < cfg.leaves; i++) {
          const a = Math.random() * Math.PI * 2, d = 18 + Math.random() * 28, x = 50 + Math.cos(a) * d, y = 50 + Math.sin(a) * d;
          if (Math.hypot(x - spots[mouseAt][0], y - spots[mouseAt][1]) < 9 || Math.hypot(x - 50, y - 50) < 15) continue;
          distract += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(.55) rotate(${rnd(360)})">${LEAF}</g>`;
        }
      }
      const [mx, my] = spots[mouseAt];
      box.innerHTML = svg(`${distract}<g transform="translate(38 38) scale(.375)">${owlArt(target)}</g><g transform="translate(${mx} ${my}) scale(.55)">${MOUSE}</g>`);
      sfx.look();
      requestAnimationFrame(() => {
        const start = performance.now();
        const step = now => { if (now - start >= ms - 8) mask(); else requestAnimationFrame(step); };
        requestAnimationFrame(step);
      });
    }
    function mask() {
      let m = '';
      for (let i = 0; i < 70; i++) m += `<rect x="${rnd(100)}" y="${rnd(100)}" width="${4 + rnd(14)}" height="${3 + rnd(8)}" fill="${pick(COLORS)}" opacity=".85" transform="rotate(${rnd(90)} 50 50)"/>`;
      box.innerHTML = svg(m);
      setTimeout(askOwl, 300);
    }
    function askOwl() {
      if (!run.live) return;
      phase = 'owl';
      box.innerHTML = svg(''); // the two owls sit over the empty box
      $('#eq').textContent = 'Which owl was in the middle?';
      $('#owlPick').classList.remove('hidden');
    }
    $('#owlPick').onclick = e => {
      const b = e.target.closest('.choice');
      if (!b || phase !== 'owl') return;
      gotOwl = b.dataset.o === target;
      sfx.key();
      $('#owlPick').classList.add('hidden');
      phase = 'mouse';
      $('#eq').textContent = 'Where was the mouse?';
      box.innerHTML = svg(spots.map(([x, y], i) => `<g class="spot" data-i="${i}"><circle cx="${x}" cy="${y}" r="${cfg.spots > 8 ? 6.5 : cfg.spots > 4 ? 8 : 9.5}"/></g>`).join(''));
    };
    box.addEventListener('click', e => {
      const sp = e.target.closest('.spot');
      if (!sp || phase !== 'mouse') return;
      phase = 'shown';
      const i = Number(sp.dataset.i), gotMouse = i === mouseAt, [mx, my] = spots[mouseAt];
      noteSide(mx, gotMouse);
      tries.push({ ms, ok: gotOwl && gotMouse });
      // show where it was
      box.querySelector('svg').insertAdjacentHTML('beforeend', `<circle cx="${mx}" cy="${my}" r="9" fill="none" stroke="${gotMouse ? '#22c55e' : '#fbbf24'}" stroke-width="2.5"/><g transform="translate(${mx} ${my}) scale(.55)">${MOUSE}</g>`);
      if (gotOwl && gotMouse) {
        both++; run.right++; streak++;
        reward(box, 10 + (ms < 100 ? 6 : ms < 200 ? 4 : ms < 400 ? 2 : 0));
        // From stage 5, three or more right in a row speeds up faster, so quick players get to
        // their limit sooner; the early stages keep the gentle pace (it felt harder there).
        const fast = st >= 5 && streak >= 3;
        ms = Math.max(17, ms * (fast ? 0.75 : 0.85));
        $('#eq').textContent = fast ? 'Yes! Both right. Quicker still!' : 'Yes! Both right. A bit quicker now.';
      } else {
        miss(); streak = 0;
        ms = Math.min(1000, ms * 1.2);
        $('#eq').textContent = gotOwl ? 'Right owl! The mouse was here.' : gotMouse ? `Right spot! It was the ${target} owl.` : `It was the ${target} owl, and the mouse was here.`;
        if (gotOwl || gotMouse) { state.feathers += 4; state.xp += 4; run.earned += 4; updateChips(); showCombo(); }
      }
      run.i++;
      setTimeout(trial, gotOwl && gotMouse ? 900 : 1800);
    });
    // nothing flashes until she's ready
    const go = () => { if (phase !== 'idle' || !run.live) return; $('#eyesStart').classList.add('hidden'); sfx.key(); trial(); };
    $('#eyesGo').onclick = go;
    run.onKey = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
    box.innerHTML = svg('');
  };

  // ---- Word Nest: crossword clues -----------------------------------------------------------
  const WORD_STAGES = [null, [3, 4, 0.5], [3, 5, 0.34], [4, 5, 0.2], [4, 6, 0.15], [5, 7, 0.12], [5, 7, 0]];
  // Word Nest fits on the screen without scrolling: the tiles shrink until their rows fit
  function fitWords() {
    const box = document.querySelector('#tiles'), link = document.querySelector('#btnHint');
    if (!box || !link) return;
    box.style.removeProperty('--tile');
    const n = box.children.length, w = box.parentNode.clientWidth, gap = 10;
    const room = roomFrom(box) - 16 - link.offsetHeight, most = box.firstElementChild.offsetWidth;
    let t = most;
    const tall = t => Math.ceil(n / Math.floor((Math.min(w, 520) + gap) / (t + gap))) * (t + gap) - gap;
    while (t > 44 && tall(t) > room) t--;
    if (t < most) box.style.setProperty('--tile', `${t}px`);
  }
  addEventListener('resize', fitWords);
  IMPL.words = run => {
    const st = state.stage.words, [lo, hi, revealFrac] = WORD_STAGES[st];
    run.n = 8;
    const recent = new Set(state.recentWords);
    let pool = shuffle(window.WISE_WORDS.filter(([w]) => w.length >= lo && w.length <= hi && !recent.has(w)));
    if (pool.length < run.n) pool = shuffle(window.WISE_WORDS.filter(([w]) => w.length >= lo && w.length <= hi));
    const words = pool.slice(0, run.n);
    let clean = 0, word, slots, nextIdx, misses, hints, tw;
    function nextWord() {
      if (!run.live) return;
      if (run.i >= run.n) {
        state.recentWords = [...state.recentWords, ...words.map(w => w[0])].slice(-60);
        const avg = run.times.reduce((a, b) => a + b, 0) / run.times.length;
        return finish({ value: avg, right: clean, of: run.n, stageUp: clean >= 7 && avg <= 14, stageDown: clean <= 4 });
      }
      setProgress();
      const [w, clue] = words[run.i];
      word = w; misses = 0; hints = 0;
      // reveal some letters, never all of them
      const n = Math.min(w.length - 2, Math.round(w.length * revealFrac) || (st <= 5 ? 1 : 0));
      const given = new Set(shuffle([...w].map((_, i) => i)).slice(0, n));
      slots = [...w].map((ch, i) => ({ ch, given: given.has(i), filled: given.has(i) }));
      const missing = slots.filter(s => !s.given).map(s => s.ch);
      const ABC = 'ABCDEFGHIJKLMNOPRSTUWY';
      const decoys = [];
      while (decoys.length < 2 + Math.ceil(st / 2)) { const c = pick([...ABC]); if (!w.includes(c) && !decoys.includes(c)) decoys.push(c); }
      const tiles = shuffle([...missing, ...decoys]);
      stage.innerHTML = `<div class="prompt-card" id="card"><div class="clue">${clue}</div><div class="slots" id="slots" style="--n:${w.length}"></div><div class="hint-line" id="hint">${w.length} letters</div></div>
        <div class="tiles" id="tiles">${tiles.map((c, i) => `<button class="tile" data-i="${i}" data-c="${c}">${c}</button>`).join('')}</div>
        <button class="link-btn" id="btnHint">Show me a letter</button>`;
      drawSlots(); fitWords();
      tw = clock();
      $('#tiles').addEventListener('pointerdown', e => { const b = e.target.closest('.tile'); if (b && !b.classList.contains('used')) { e.preventDefault(); tryLetter(b); } });
      $('#btnHint').onclick = () => { hints++; fillNext(); };
    }
    function drawSlots() {
      nextIdx = slots.findIndex(s => !s.filled);
      $('#slots').innerHTML = slots.map((s, i) => `<span class="slot${s.given ? ' given' : ''}${i === nextIdx ? ' next' : ''}">${s.filled ? s.ch : ''}</span>`).join('');
    }
    function fillNext() {
      const s = slots[nextIdx]; if (!s) return;
      const tile = [...document.querySelectorAll('.tile:not(.used)')].find(t => t.dataset.c === s.ch);
      if (tile) tile.classList.add('used');
      s.filled = true; sfx.key(); drawSlots(); misses = 0;
      if (nextIdx < 0) solved();
    }
    function tryLetter(b) {
      if (!run.live || nextIdx < 0) return;
      const at = slots.findIndex(x => !x.filled && x.ch === b.dataset.c); // any empty box it fits
      if (at >= 0) {
        b.classList.add('used'); slots[at].filled = true; sfx.key(); drawSlots();
        $('#slots').children[at].classList.add('filled');
        if (nextIdx < 0) solved();
      } else {
        misses++; run.wrongTaps = (run.wrongTaps || 0) + 1; sfx.bad();
        b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
        if (misses >= 3) { $('#hint').textContent = 'Here\'s a letter to help.'; hints++; fillNext(); }
      }
    }
    function solved() {
      const secs = (clock() - tw) / 1000;
      run.times.push(secs);
      const card = $('#card');
      card.className = 'prompt-card good';
      $('#hint').textContent = hints ? 'Got it!' : pick(['Lovely!', 'Well done!', 'Nicely solved!', 'Yes!', 'Wonderful!']);
      if (!hints) { clean++; run.right++; sfx.word(); reward(card, 10 + (word.length - 3) * 2 + (secs < 8 ? 4 : secs < 15 ? 2 : 0)); }
      else { run.combo = 0; const got = Math.max(3, 8 - hints * 2); state.feathers += got; state.xp += got; run.earned += got; sfx.good(0); floatText(card, `+${got}`); updateChips(); showCombo(); }
      run.i++;
      setTimeout(nextWord, 1100);
    }
    nextWord();
  };

  // ---- Owl Pairs: memory match --------------------------------------------------------------
  // \u00ad is where a long word may split onto two lines (straw-berry), so it can stay big
  const PAIR_ITEMS = [['🦉', 'owl'], ['🐭', 'mouse'], ['🌙', 'moon'], ['⭐', 'star'], ['🍎', 'apple'], ['🌻', 'sun\u00adflower'], ['🍄', 'mush\u00adroom'], ['🐸', 'frog'],
    ['🌰', 'acorn'], ['🍁', 'leaf'], ['🐝', 'bee'], ['🦊', 'fox'], ['🐌', 'snail'], ['🥕', 'carrot'], ['🌈', 'rain\u00adbow'], ['🐞', 'lady\u00adbug'], ['🍓', 'straw\u00adberry'], ['🐢', 'turtle'], ['🌷', 'tulip'], ['🧀', 'cheese']];
  // Owl Pairs fits on the screen without scrolling: the grid narrows until its rows fit
  // in the height left under it (the cards keep their shape, so narrower is shorter)
  function fitPairs() {
    const g = document.querySelector('#grid.pairs');
    if (!g) return;
    const cols = +getComputedStyle(g).getPropertyValue('--cols') || 4, rows = Math.ceil(g.children.length / cols), gap = 10;
    const avail = roomFrom(g);
    const w = ((avail - (rows - 1) * gap - 6) * 3 / 4 / rows) * cols + (cols - 1) * gap;
    g.style.maxWidth = `${Math.max(240, Math.min(520, Math.floor(w)))}px`;
  }
  addEventListener('resize', fitPairs);
  // How wide a word is next to its letter size (its wider half, if it can split)
  const wordEms = w => {
    fctx.save(); fctx.font = '900 100px Nunito, -apple-system, "Segoe UI", sans-serif';
    const ems = Math.max(...w.split('\u00ad').map((p, i, all) => fctx.measureText(i < all.length - 1 ? p + '-' : p).width)) / 100;
    fctx.restore(); return ems.toFixed(2);
  };
  const PAIR_STAGES = [null, [6, false], [8, false], [6, true], [8, true], [10, true]];
  IMPL.pairs = run => {
    const st = state.stage.pairs, [np, words] = PAIR_STAGES[st];
    run.n = np;
    const cols = np >= 10 ? 5 : 4;
    const items = shuffle(PAIR_ITEMS.slice()).slice(0, np);
    const cards = shuffle(items.flatMap(([e, w], k) => [{ k, html: e, word: false }, { k, html: words ? w : e, word: words }]));
    stage.innerHTML = `<div class="hint-line" id="hint" style="color:var(--muted)">${words ? 'Match each picture with its word.' : 'Find the matching pictures.'}</div>
      <div class="pairs" id="grid" style="--cols:${cols}">${cards.map((c, i) => `<button class="card" data-i="${i}" aria-label="Card"><span class="in"><span class="face back"><img src="../owl.svg" alt=""></span><span class="face front${c.word ? ' word' : ''}"${c.word ? ` style="--em:${wordEms(c.html)}"` : ''}>${c.html}</span></span></button>`).join('')}</div>`;
    fitPairs();
    // A slip: the first card of a turn has a partner she has already seen, and the second
    // card isn't it. Guessing at cards she hasn't seen yet is never a slip.
    let first = null, lock = false, turns = 0, slips = 0;
    const seen = new Set(), partner = i => cards.findIndex((c, j) => j !== i && c.k === cards[i].k);
    const turn = (el, up) => { el.classList.toggle('up', up); el.classList.remove('turn'); void el.offsetWidth; el.classList.add('turn'); };
    $('#grid').addEventListener('click', e => {
      const b = e.target.closest('.card');
      if (!b || lock || !run.live || b.classList.contains('up') || b.classList.contains('matched')) return;
      sfx.flip(); turn(b, true);
      const ci = Number(b.dataset.i), c = cards[ci];
      if (!first) { first = { b, c, i: ci }; return; }
      turns++;
      const p = partner(first.i);
      if (seen.has(p) && ci !== p) slips++;
      seen.add(first.i); seen.add(ci);
      if (first.c.k === c.k) {
        const a = first.b; first = null;
        setTimeout(() => {
          a.classList.add('matched'); b.classList.add('matched');
          run.right++; run.i++; reward(b, 10); setProgress();
          if (run.i >= run.n) {
            const secs = (clock() - run.t0) / 1000;
            const memo = slips ? `🧠 ${slips === 1 ? 'Once' : `${slips} times`} you had already seen the match but picked another card.` : '🧠 Every time you had already seen the match, you found it.';
            setTimeout(() => finish({ value: secs, right: run.n, of: run.n, stageUp: slips <= Math.floor(np / 5) && secs <= np * 7, stageDown: slips > np * 0.6, extra: [`${turns} turns`],
              cheer: !slips ? 'Perfect memory!' : slips <= np / 5 ? 'Well done!' : 'Nice practice!', tip: memo }), 600);
          }
        }, 250);
      } else {
        lock = true; const a = first.b; first = null; run.combo = 0; showCombo();
        setTimeout(() => { turn(a, false); turn(b, false); lock = false; }, 1100);
      }
    });
  };

  // ---- home ---------------------------------------------------------------------------------------
  function updateChips() {
    const f = $('#featherCount'), was = f.textContent, now = fmtN(state.feathers);
    f.textContent = now;
    if (was !== now) { f.parentElement.classList.remove('bump'); void f.offsetWidth; f.parentElement.classList.add('bump'); }
    $('#streakCount').textContent = state.lastDay === today() || state.lastDay === yesterday() ? state.streak : 0;
  }
  function renderHome(newDeco) {
    rollDay();
    updateChips();
    renderScene(newDeco);
    const lv = levelOf(state.xp);
    $('#levelName').textContent = titleOf(lv.L);
    $('#levelNum').textContent = lv.L;
    $('#xpFill').style.width = `${(lv.into / lv.step) * 100}%`;
    $('#xpText').textContent = `${fmtN(lv.step - lv.into)} more feathers to level ${lv.L + 1}: ${titleOf(lv.L + 1)}`;
    const done = state.done.games;
    $('#todayCount').textContent = `${done.length} of 4 done`;
    const all = GAME_IDS.every(x => done.includes(x)), banner = $('#doneBanner');
    banner.classList.toggle('hidden', !all);
    if (all) banner.innerHTML = `<b>🌙 Today's practice is done!</b> Come back tomorrow to make it ${state.streak + 1} days in a row 🔥<span>Want more? Play any game again for extra feathers.</span>`;
    $('#gameCards').innerHTML = GAME_IDS.map(id => {
      const g = GAMES[id], h = state.hist[id].slice(-1)[0];
      return `<button class="game-card" data-g="${id}" style="--c:${g.color}"><span class="gi">${g.icon}</span><span class="gn">${g.name}</span><span class="gd">${g.desc}</span>
        ${h ? `<span class="gp">${done.includes(id) ? 'Done today · play again' : `Last: ${g.unit(h.v)} · stage ${h.s}`}</span>` : ''}${done.includes(id) ? '<span class="done">✓</span>' : ''}</button>`;
    }).join('');
  }
  $('#gameCards').addEventListener('click', e => { const b = e.target.closest('.game-card'); if (b) startGame(b.dataset.g); });

  // ---- the tree shop --------------------------------------------------------------------------
  function openShop() {
    const html = DECOS.map(d => {
      const have = owns(d.id);
      return `<div class="shop-item${have ? ' owned' : ''}"><span class="si">${d.icon}</span><div><div class="sn">${d.name}</div><div class="sd">${d.desc}</div></div>
        ${have ? '<span class="have">✓ In the tree</span>' : `<button data-d="${d.id}" ${state.feathers < d.cost ? 'disabled' : ''}>🪶 ${fmtN(d.cost)}</button>`}</div>`;
    }).join('');
    openSheet(`<h2>🌳 Decorate the tree</h2><p>You have <b>🪶 ${fmtN(state.feathers)}</b> feathers. Earn more with right answers, quick answers, and several right answers in a row.</p><div class="shop-list">${html}</div>`, '#16a34a');
    $('#sheetBody .shop-list').onclick = e => {
      const b = e.target.closest('button[data-d]'); if (!b) return;
      const d = DECOS.find(x => x.id === b.dataset.d);
      if (!d || owns(d.id) || state.feathers < d.cost) return;
      state.feathers -= d.cost; state.owned.push(d.id); save();
      sfx.buy();
      closeSheet(); renderHome(d.id); scrollTo({ top: 0, behavior: 'smooth' });
      sparkle($('#scene'), 30);
      toast(`${d.icon} <b>${d.name}</b> is in the tree!`);
    };
  }
  $('#btnShop').onclick = openShop;

  // ---- your pace ---------------------------------------------------------------------------------
  function chart(hist, color) {
    const pts = hist.slice(-30);
    if (pts.length < 2) return '<p class="pn">Play a couple of times to see a line here.</p>';
    const vs = pts.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
    const W = 300, H = 90, x = i => 8 + i * (W - 16) / (pts.length - 1), y = v => 10 + (v - lo) / span * (H - 20); // lower value = higher on the chart
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ');
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="${line}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="3.5" fill="${color}"/>`).join('')}</svg><p class="pn">Higher on the line is faster. Last ${pts.length} games.</p>`;
  }
  function openPace() {
    const t = today(), set = new Set(state.days), days = [];
    for (let i = 27; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); const s = dayStr(d); days.push(`<span class="${set.has(s) ? 'on' : ''}${s === t ? ' today' : ''}" title="${s}"></span>`); }
    const blocks = GAME_IDS.map(id => {
      const g = GAMES[id], h = state.hist[id], last = h.slice(-1)[0], st = state.stage[id], best = state.best[`${id}${st}`];
      return `<div class="pace-block" style="--c:${g.color}"><div class="pt"><span>${g.icon} ${g.name}</span><span class="pv">${last ? g.unit(last.v) : '–'}</span></div>
        <div class="pn">Stage ${st} of ${g.stages}${best !== undefined ? ` · best at this stage: ${g.unit(best)}` : ''} · played ${h.length} time${h.length === 1 ? '' : 's'}</div>${chart(h, g.color)}${id === 'eyes' && sideMisses() ? `<p class="pn">👀 ${sideNote(sideMisses())}</p>` : ''}</div>`;
    }).join('');
    openSheet(`<h2>📈 Your pace</h2>
      <p><b>🔥 ${state.lastDay === t || state.lastDay === yesterday() ? state.streak : 0} day${state.streak === 1 ? '' : 's'} in a row</b> · best ${state.bestStreak} · ${state.days.length} day${state.days.length === 1 ? '' : 's'} played</p>
      <div class="days">${days.join('')}</div><p class="pn" style="margin-top:4px">The last four weeks. Green days had practice.</p>
      ${blocks}
      <p class="pn">Each game gets harder as you get quicker, so a slower time right after moving up a stage is normal.</p>`, '#4f46e5');
  }
  $('#btnPace').onclick = openPace;

  // ---- why these games ----------------------------------------------------------------------------
  function openAbout() {
    openSheet(`<h2>💡 Why these games?</h2>
      <p>Each game here is modeled on a kind of mental exercise that researchers have studied in older adults. A few minutes a day, most days, is the idea.</p>
      <h3>👀 Owl Eyes: speed of processing</h3>
      <p>In the ACTIVE trial, adults 65 and older did a few weeks of training at spotting things that flash briefly in the middle and at the edges of the screen. Twenty years later, people who did that speed training plus a few booster sessions were diagnosed with dementia about 25% less often than those with no training (<a href="https://www.nih.gov/news-events/news-releases/cognitive-speed-training-over-weeks-may-delay-diagnosis-dementia-over-decades" target="_blank" rel="noopener">NIH, 2026</a>; <a href="https://www.hopkinsmedicine.org/news/newsroom/news-releases/2026/02/cognitive-speed-training-linked-to-lower-dementia-incidence-up-to-20-years-later" target="_blank" rel="noopener">Johns Hopkins</a>). Memory and reasoning training in the same trial didn't show that. Owl Eyes works the same way: the flash gets shorter as you get better. It also notices if you keep missing the mouse on one side, and tells you, since that can be worth a check with your eye doctor.</p>
      <h3>🔤 Word Nest: crossword clues</h3>
      <p>In a trial with 107 people with mild memory problems, crossword puzzles did better than computer brain games over 78 weeks (<a href="https://medschool.duke.edu/news/study-shows-crossword-puzzles-beat-computer-games-slowing-memory-loss" target="_blank" rel="noopener">Duke and Columbia, 2022</a>).</p>
      <h3>➕ Quick Sums: simple arithmetic</h3>
      <p>Japanese researchers found that daily reading aloud and quick, easy sums improved attention, memory and processing speed in older adults (<a href="https://www.frontiersin.org/journals/human-neuroscience/articles/10.3389/fnhum.2016.00217/pdf" target="_blank" rel="noopener">Nouchi et al., 2016</a>). The idea is speed, not hard math.</p>
      <h3>🃏 Owl Pairs: games and cards</h3>
      <p>In a study of over 10,000 Australians aged 70 and up, people who often played games, cards, chess or puzzles were less likely to develop dementia over about 10 years (<a href="https://jamanetwork.com/journals/jamanetworkopen/fullarticle/2807256" target="_blank" rel="noopener">JAMA Network Open, 2023</a>).</p>
      <h3>The honest part</h3>
      <p>These studies are encouraging, but no game is proven to prevent dementia, and some of these results are associations rather than proof. Exercise, sleep, staying social, hearing care and managing blood pressure matter too. Think of this as a friendly daily workout for the mind.</p>
      <div class="row"><button class="primary" id="aboutOk">Let's play</button></div>`, '#4f46e5');
    $('#aboutOk').onclick = closeSheet;
  }
  $('#btnAbout').onclick = openAbout;

  // ---- moving the owl to another device: a save code --------------------------------------
  // On an iPhone, a game saved to the home screen keeps its own save, apart from Safari's,
  // so this is how an owl gets from one to the other (or to a new phone).
  const toCode = st => btoa(unescape(encodeURIComponent(JSON.stringify(st))));
  function fromCode(code) {
    try {
      const st = parse(decodeURIComponent(escape(atob(code.replace(/\s+/g, '')))));
      return st && st.hist && st.stage && typeof st.xp === 'number' ? st : null;
    } catch (e) { return null; }
  }
  const owlLine = st => `level ${levelOf(st.xp).L} (${titleOf(levelOf(st.xp).L)}), 🪶 ${fmtN(st.feathers)} feathers, ${(st.days || []).length} day${(st.days || []).length === 1 ? '' : 's'} played`;
  function openMove() {
    save();
    const code = toCode(state);
    openSheet(`<h2>💾 Move your owl</h2>
      <p>To play on another phone or tablet, or from a home-screen icon, copy this code here and load it there. Your owl comes along with its feathers, level, tree and pace.</p>
      <p class="pn">This owl: ${owlLine(state)}.</p>
      <h3>1. On this device</h3>
      <textarea id="codeOut" class="code-box" readonly rows="3">${code}</textarea>
      <div class="row"><button id="btnCopy" class="primary">📋 Copy the code</button></div>
      <h3>2. On the other device</h3>
      <p>Open Wise Owl there, tap <b>Move your owl</b>, paste the code below and tap Load.</p>
      <textarea id="codeIn" class="code-box" rows="3" placeholder="Paste the code here" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>
      <div class="row"><button id="btnLoad">📥 Load this owl</button></div>`, '#4f46e5');
    $('#btnCopy').onclick = async () => {
      const box = $('#codeOut');
      try { await navigator.clipboard.writeText(code); }
      catch (e) { box.focus(); box.select(); try { document.execCommand('copy'); } catch (e2) { /* select it for a manual copy */ } }
      sfx.key();
      toast('Copied! Now paste it into Wise Owl on the other device.', 4000);
    };
    $('#btnLoad').onclick = () => {
      const st = fromCode($('#codeIn').value);
      if (!st) { sfx.bad(); toast('That code didn\'t work. Check that all of it was copied.', 5000); return; }
      if (!confirm(`Load this owl? ${owlLine(st)}.\n\nIt replaces the owl on this device.`)) return;
      const f = fresh();
      state = Object.assign(f, st, { stage: Object.assign(f.stage, st.stage), hist: Object.assign(f.hist, st.hist), done: Object.assign(f.done, st.done) });
      allowSmaller = true; readFailed = false; // chosen on purpose; a bigger owl here stays in the backup copy
      save();
      closeSheet(); renderHome(); scrollTo({ top: 0, behavior: 'smooth' });
      sfx.buy(); confetti(60);
      toast('🦉 Your owl is here!', 4000);
    };
  }
  $('#btnMove').onclick = openMove;

  // ---- sound button --------------------------------------------------------------------------------
  function showMute() { const b = $('#btnMute'); b.classList.toggle('muted', sfx.muted); b.setAttribute('aria-label', sfx.muted ? 'Turn sound on' : 'Mute sound'); }
  // The title reloads the page, like Owl Clicker's (a home-screen app has no reload button).
  // Mid-game, the shared header (../defense/js/og.js) asks before the title or the owl button leaves.
  window.ogBusy = () => run && run.i > 0 && 'Leave now? This game stops, but you keep the feathers you have earned.';
  $('#titleLink').onclick = () => save();
  $('#btnMute').onclick = () => { sfx.setMuted(!sfx.muted); showMute(); if (!sfx.muted) sfx.key(); };
  showMute();

  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
  addEventListener('pagehide', save);
  renderHome();
  if (readFailed) setTimeout(() => toast('This browser won\'t let the game read its save right now, so nothing will be saved this visit. Try reloading.', 9000), 600);
  else if (fromBackup) setTimeout(() => toast('Your owl was brought back from its backup copy. 🦉', 5000), 600);
  else if (!state.plays) setTimeout(() => toast('Tap a game to start. Tap the owl to say hello! 🦉', 5000), 600);

  // for testing in the console
  window.wiseowl = { get state() { return state; }, set state(s) { state = s; }, get run() { return run; }, GAMES, levelOf, titleOf, renderHome, startGame, save, makeSum, planSums, confetti };
})();
