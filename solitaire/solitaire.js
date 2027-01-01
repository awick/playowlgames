/* Owl Solitaire: Klondike, draw 1 or draw 3, standard scoring, only winnable deals. */
(() => {
  'use strict';
  const E = window.OwlSolitaire;
  const { suitOf, rankOf, isRed, fitsOn } = E;
  const $ = s => document.querySelector(s);
  const SAVE_KEY = 'owlsolitaire.v1', MUTE_KEY = 'owlsolitaire.muted';
  const table = $('#table');
  const LABEL = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const SUIT_NAME = ['spades', 'hearts', 'clubs', 'diamonds'];

  /* ---------------- sound ---------------- */
  const sfx = (() => {
    let ac = null, master = null, muted = false, noise = null;
    try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* blocked */ }
    function audio() {
      if (ac) { if (ac.state === 'suspended') ac.resume(); return ac; }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        ac = new AC();
        master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);
        noise = ac.createBuffer(1, ac.sampleRate * 0.2, ac.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
      } catch (e) { ac = null; }
      return ac;
    }
    function snap(freq, vol, len, when = 0) {
      if (muted || !audio()) return;
      const t = ac.currentTime + when;
      const src = ac.createBufferSource(); src.buffer = noise;
      const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.9;
      const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
      src.connect(f); f.connect(g); g.connect(master); src.start(t); src.stop(t + len + 0.02);
    }
    function tone(freq, vol, len, when = 0, to) {
      if (muted || !audio()) return;
      const t = ac.currentTime + when;
      const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(freq, t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + len + 0.05);
    }
    return {
      place() { snap(1800, 0.5, 0.06); },
      draw() { snap(2600, 0.35, 0.05); },
      flip() { snap(3200, 0.3, 0.04); },
      found(r) { snap(1800, 0.4, 0.05); tone(392 * Math.pow(2, (r - 1) / 12), 0.12, 0.35, 0.02); },
      shuffle() { for (let i = 0; i < 14; i++) snap(2000 + Math.random() * 1500, 0.25, 0.04, i * 0.035); },
      bad() { tone(160, 0.15, 0.15); },
      hoot() { tone(420, 0.2, 0.35, 0, 360); tone(400, 0.22, 0.6, 0.45, 320); },
      bonk() { snap(900, 0.5, 0.05); tone(560, 0.14, 0.16, 0.03, 380); },
      bump() { snap(700, 0.3, 0.05); tone(620, 0.12, 0.12, 0.02, 470); tone(740, 0.1, 0.14, 0.12, 540); }, // two small hoots of surprise
      whoosh() { snap(1400, 0.18, 0.12); },
      get muted() { return muted; },
      setMuted(m) { muted = m; try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) { /* blocked */ } },
      unlock() { if (!muted) audio(); },
    };
  })();

  /* ---------------- saved data ---------------- */
  const blankStats = () => ({ played: 0, won: 0, best: 0, fastest: 0, streak: 0, bestStreak: 0 });
  let S = { draw: 1, glow: true, sad: true, undo: true, stats: { 1: blankStats(), 3: blankStats() }, played: { 1: [], 3: [] } };
  let G = null;     // the game on the table
  let hist = [];    // undo snapshots
  let canSave = true;

  function save() {
    if (!canSave || !G) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, S, G, hist: hist.slice(-200) })); } catch (e) { /* full or blocked */ }
  }
  function load() {
    let raw = null;
    try { raw = localStorage.getItem(SAVE_KEY); } catch (e) { canSave = false; return false; }
    if (!raw) return false;
    try {
      const d = JSON.parse(raw);
      if (d.S) {
        S.draw = d.S.draw === 3 ? 3 : 1;
        S.glow = d.S.glow !== false;
        S.sad = d.S.sad !== false;
        S.undo = d.S.undo !== false;
        for (const k of [1, 3]) {
          S.stats[k] = Object.assign(blankStats(), d.S.stats && d.S.stats[k]);
          S.played[k] = (d.S.played && d.S.played[k]) || [];
        }
      }
      if (d.G && d.G.tab && !d.G.done) { G = d.G; hist = d.hist || []; return true; }
    } catch (e) { /* bad save: start fresh but keep going */ }
    return false;
  }

  /* ---------------- deals ---------------- */
  function winnable(draw) {
    const d = E.deals && E.deals[draw];
    if (!d) return null;
    const skip = new Set(d.skip), out = [];
    for (let n = 1; n <= d.count; n++) if (!skip.has(n)) out.push(n);
    return out;
  }
  function pickDeal(draw) {
    const list = winnable(draw);
    if (!list) return 1 + Math.floor(Math.random() * 1e6);
    const played = new Set(S.played[draw]);
    let avail = list.filter(n => !played.has(n));
    if (!avail.length) { S.played[draw] = []; avail = list; }
    return avail[Math.floor(Math.random() * avail.length)];
  }

  function newGame(n, draw, keepCount) {
    const pos = E.deal(n);
    const counted = keepCount && G && G.n === n && G.draw === draw && G.counted;
    G = {
      n, draw, tab: pos.tab, found: [[], [], [], []], stock: pos.stock, waste: [], fan: 0,
      score: 0, moves: 0, ms: 0, passes: 0, done: false, counted: !!counted,
      undo: S.undo, // like the draw mode, set when the deal starts
    };
    hist = [];
    resetPlans();
    cancelHint();
    if (!S.played[draw].includes(n)) S.played[draw].push(n);
    clearSel();
    finishLine = null;
    dealAnim();
    sfx.shuffle();
    save();
    checkLost(true);
  }

  // leaving a game that was started and not won breaks the streak
  function abandon() {
    if (G && G.counted && !G.done) S.stats[G.draw].streak = 0;
  }

  /* ---------------- cards ---------------- */
  const els = [];
  function faceSVG(c) {
    const r = rankOf(c), s = suitOf(c);
    const col = isRed(c) ? '#c8262c' : '#1d2330';
    const lab = LABEL[r - 1];
    let mid;
    if (r >= 11) {
      const court = isRed(c) ? '#c8262c' : '#2c3a66';
      mid = `<use href="#${['jack', 'queen', 'king'][r - 11]}" x="6" y="38" width="88" height="98" style="color:${court}"/>` +
        `<use href="#s${s}" x="43" y="118" width="14" height="14" fill="#fff"/>`;
    } else if (r === 1) {
      mid = `<use href="#s${s}" x="20" y="50" width="60" height="60" fill="${col}"/>` +
        `<use href="#aceOwl" x="38" y="${s === 1 ? 64 : s === 3 ? 66 : 62}" width="24" height="24"/>`;
    } else {
      mid = `<use href="#s${s}" x="24" y="58" width="52" height="52" fill="${col}"/>`;
    }
    const ls = r === 10 ? ' letter-spacing="-3"' : '';
    return `<svg viewBox="0 0 100 140" aria-hidden="true"><text x="${r === 10 ? 4 : 8}" y="32" font-family="Nunito, sans-serif" font-weight="900" font-size="33"${ls} fill="${col}">${lab}</text>` +
      `<use href="#s${s}" x="66" y="8" width="27" height="27" fill="${col}"/>${mid}</svg>`;
  }
  for (let c = 0; c < 52; c++) {
    const el = document.createElement('div');
    el.className = 'card down';
    el.dataset.c = c;
    el.setAttribute('aria-label', `${LABEL[rankOf(c) - 1]} of ${SUIT_NAME[suitOf(c)]}`);
    el.innerHTML = `<div class="face">${faceSVG(c)}</div><div class="back"></div>`;
    els.push(el);
  }

  // empty spots on the felt
  const RECYCLE = '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
  const slots = { stock: mkSlot('stock', RECYCLE), found: [], tab: [] };
  for (let i = 0; i < 4; i++) slots.found.push(mkSlot('found', 'A', i));
  for (let i = 0; i < 7; i++) slots.tab.push(mkSlot('tab', 'K', i));
  function mkSlot(kind, inner, i) {
    const d = document.createElement('div');
    d.className = 'slot ' + kind;
    d.dataset.kind = kind;
    if (i !== undefined) d.dataset.i = i;
    d.innerHTML = inner;
    table.appendChild(d);
    return d;
  }
  els.forEach(el => table.appendChild(el));

  /* ---------------- layout ---------------- */
  const L = { cw: 60, ch: 84, gap: 8, x: [], topY: 8, tabY: 100, H: 600 };
  function layout() {
    const W = table.clientWidth, H = table.clientHeight;
    const gap = Math.round(Math.max(4, Math.min(14, W * 0.014)));
    let cw = (W - gap * 8) / 7;
    cw = Math.floor(Math.min(cw, 124, (H - gap * 3) / (1.4 * 3.2)));
    cw = Math.max(cw, 30);
    const ch = Math.round(cw * 1.4);
    const x0 = Math.round((W - (cw * 7 + gap * 6)) / 2);
    L.cw = cw; L.ch = ch; L.gap = gap; L.H = H;
    L.x = []; for (let i = 0; i < 7; i++) L.x.push(x0 + i * (cw + gap));
    L.topY = gap + 2;
    L.tabY = L.topY + ch + Math.round(gap * 1.8);
    document.documentElement.style.setProperty('--cw', cw + 'px');
    document.documentElement.style.setProperty('--ch', ch + 'px');
    const at = (el, x, y) => { el.style.transform = `translate(${x}px, ${y}px)`; };
    at(slots.stock, L.x[0], L.topY);
    slots.found.forEach((s, i) => at(s, L.x[3 + i], L.topY));
    slots.tab.forEach((s, i) => at(s, L.x[i], L.tabY));
  }

  // how far apart cards sit in a tableau pile, squeezed when the pile is long
  function fanOf(p) {
    const n = p.cards.length, down = Math.min(p.down, n), up = n - down;
    let dd = L.ch * 0.11, du = L.ch * 0.27;
    const room = L.H - L.tabY - L.gap - L.ch;
    const need = () => down * dd + Math.max(0, up - 1) * du;
    if (need() > room && up > 1) du = Math.max(L.ch * 0.16, (room - down * dd) / (up - 1));
    if (need() > room && down > 0) dd = Math.max(L.ch * 0.05, (room - Math.max(0, up - 1) * du) / down);
    if (need() > room && up > 1) du = Math.max(L.ch * 0.1, (room - down * dd) / (up - 1));
    return { dd, du };
  }

  // where every card sits right now
  function positions() {
    const out = new Array(52);
    G.stock.forEach((c, k) => { out[c] = { x: L.x[0], y: L.topY, up: false, z: 10 + k }; });
    const wn = G.waste.length;
    const fanned = G.draw === 3 ? Math.max(1, Math.min(G.fan, 3, wn)) : 1;
    G.waste.forEach((c, k) => {
      const f = Math.max(0, k - (wn - fanned));
      out[c] = { x: L.x[1] + f * Math.round(L.cw * 0.3), y: L.topY, up: true, z: 100 + k };
    });
    G.found.forEach((pile, i) => pile.forEach((c, k) => { out[c] = { x: L.x[3 + i], y: L.topY, up: true, z: 200 + k }; }));
    G.tab.forEach((p, i) => {
      const { dd, du } = fanOf(p);
      let y = L.tabY;
      p.cards.forEach((c, k) => {
        const up = k >= p.down;
        out[c] = { x: L.x[i], y: Math.round(y), up, z: 300 + k };
        y += up ? du : dd;
      });
    });
    return out;
  }

  const lastPos = new Array(52);
  let zTimers = [];
  function render(instant) {
    const pos = positions();
    for (let c = 0; c < 52; c++) {
      const p = pos[c], el = els[c];
      if (!p) continue;
      const old = lastPos[c];
      const moved = old && (old.x !== p.x || old.y !== p.y);
      el.classList.toggle('down', !p.up);
      el.classList.toggle('nomove', !!instant);
      el.style.transform = `translate(${p.x}px, ${p.y}px)`;
      // a card on the move flies above everything until it lands
      el.style.zIndex = moved && !instant ? 900 + p.z : p.z;
      lastPos[c] = p;
    }
    clearTimeout(zTimers);
    zTimers = setTimeout(() => { for (let c = 0; c < 52; c++) if (lastPos[c]) els[c].style.zIndex = lastPos[c].z; }, 240);
    slots.stock.classList.toggle('spent', !G.stock.length && !G.waste.length);
    markPlayable();
    updateHud();
  }

  // a soft glow on every card that can go up to the foundations right now
  function markPlayable() {
    const can = new Set();
    if (S.glow && !G.done) {
      const tops = [];
      if (G.waste.length) tops.push(top(G.waste));
      for (const p of G.tab) if (p.cards.length && p.down < p.cards.length) tops.push(top(p.cards));
      for (const c of tops) { const f = foundSlotFor(c); if (f >= 0 && legal([c], { t: 'found', i: f })) can.add(c); }
    }
    for (let c = 0; c < 52; c++) els[c].classList.toggle('can', can.has(c));
    $('#btnAuto').disabled = busy || G.done || !nextUp();
  }

  // the next face-up card (waste top or a pile's top) that can go up to the foundations
  function nextUp() {
    const locs = [];
    if (G.waste.length) locs.push({ t: 'waste', k: G.waste.length - 1 });
    for (let i = 0; i < 7; i++) {
      const p = G.tab[i];
      if (p.cards.length && p.down < p.cards.length) locs.push({ t: 'tab', i, k: p.cards.length - 1 });
    }
    // lowest rank first, so the foundations fill evenly
    let best = null;
    for (const loc of locs) {
      const c = runAt(loc)[0], f = foundSlotFor(c);
      if (f < 0 || !legal([c], { t: 'found', i: f })) continue;
      if (!best || rankOf(c) < rankOf(best.c)) best = { c, loc, to: { t: 'found', i: f } };
    }
    return best;
  }

  /* ---------------- auto play: send up everything that can go, then stop ---------------- */
  async function autoPlay() {
    if (busy || G.done || !nextUp()) return;
    busy = true;
    clearSel(); clearHints();
    $('#btnAuto').disabled = true;
    const mark = hist.length;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    try {
      let m;
      while (!G.done && (m = nextUp())) {
        if (!move(m.loc, m.to)) break;
        if (!G.done) await wait(110);
      }
    } finally {
      // the whole run is one step for Undo
      if (hist.length > mark + 1) hist.splice(mark + 1);
      if (!G.done) busy = false;
    }
    if (!G.done) { render(false); updateFinish(); save(); }
  }

  function dealAnim() {
    // gather everything on the deck, then deal the piles out one card at a time
    for (let c = 0; c < 52; c++) {
      els[c].classList.add('nomove', 'down');
      els[c].style.transform = `translate(${L.x[0]}px, ${L.topY}px)`;
      els[c].style.zIndex = 10;
      els[c].style.transitionDelay = '';
      els[c].style.rotate = '';
      els[c].style.opacity = '';
    }
    void table.offsetWidth;
    let k = 0;
    for (let row = 0; row < 7; row++) {
      for (let i = row; i < 7; i++) {
        const c = G.tab[i].cards[row];
        if (c !== undefined) els[c].style.transitionDelay = (k++ * 28) + 'ms';
      }
    }
    for (let c = 0; c < 52; c++) lastPos[c] = null;
    render(false);
    for (let c = 0; c < 52; c++) els[c].classList.remove('nomove');
    setTimeout(() => { for (let c = 0; c < 52; c++) els[c].style.transitionDelay = ''; }, k * 28 + 250);
  }

  /* ---------------- HUD ---------------- */
  const fmtTime = ms => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function updateHud() {
    $('#score').textContent = G.score;
    $('#moves').textContent = G.moves;
    $('#time').textContent = fmtTime(G.ms);
    $('#btnUndo').disabled = !hist.length || G.done;
    $('#btnUndo').classList.toggle('hidden', !canUndo()); // turned off in the menu for this deal
  }
  let lastTick = performance.now();
  setInterval(() => {
    const now = performance.now();
    if (G && G.moves > 0 && !G.done && !document.hidden && !busy && !document.querySelector('.og-dlg[open]')) { // the clock stops while the ? help is open
      G.ms += now - lastTick;
      $('#time').textContent = fmtTime(G.ms);
    }
    lastTick = now;
  }, 250);

  /* ---------------- rules and moves ---------------- */
  const top = a => a[a.length - 1];

  // where card c is: { t: 'stock'|'waste'|'found'|'tab', i, k }
  function locate(c) {
    let k = G.stock.indexOf(c); if (k >= 0) return { t: 'stock', k };
    k = G.waste.indexOf(c); if (k >= 0) return { t: 'waste', k };
    for (let i = 0; i < 4; i++) { k = G.found[i].indexOf(c); if (k >= 0) return { t: 'found', i, k }; }
    for (let i = 0; i < 7; i++) { k = G.tab[i].cards.indexOf(c); if (k >= 0) return { t: 'tab', i, k }; }
    return null;
  }
  // the cards that move together if you pick up the card at loc (none if it can't move)
  function runAt(loc) {
    if (loc.t === 'waste') return loc.k === G.waste.length - 1 ? [G.waste[loc.k]] : [];
    if (loc.t === 'found') return loc.k === G.found[loc.i].length - 1 ? [G.found[loc.i][loc.k]] : [];
    if (loc.t === 'tab') { const p = G.tab[loc.i]; return loc.k >= p.down ? p.cards.slice(loc.k) : []; }
    return [];
  }
  function legal(run, to) {
    const c = run[0];
    if (to.t === 'found') {
      if (run.length !== 1) return false;
      const f = G.found[to.i];
      if (!f.length) return rankOf(c) === 1;
      return suitOf(top(f)) === suitOf(c) && rankOf(top(f)) === rankOf(c) - 1;
    }
    const p = G.tab[to.i];
    if (!p.cards.length) return rankOf(c) === 13;
    return fitsOn(c, top(p.cards));
  }
  // A lone king dropped on a pile that starts with a queen it takes (the queen is the
  // pile's bottom card, face up) slides in under the queen: the same as moving the king
  // to an empty pile and the queen's run onto it, in one move. So it's only allowed when
  // that could really be done: some pile is empty, or the king is alone in its own pile.
  function kingUnder(run, to, from) {
    if (to.t !== 'tab' || run.length !== 1 || rankOf(run[0]) !== 13) return false;
    const p = G.tab[to.i];
    if (!(p.cards.length > 0 && p.down === 0 && rankOf(p.cards[0]) === 12 && fitsOn(p.cards[0], run[0]))) return false;
    const alone = from && from.t === 'tab' && from.k === 0;
    return alone || G.tab.some(q => !q.cards.length);
  }
  function foundSlotFor(c) {
    for (let i = 0; i < 4; i++) if (G.found[i].length && suitOf(G.found[i][0]) === suitOf(c)) return i;
    if (rankOf(c) !== 1) return -1;
    for (let i = 0; i < 4; i++) if (!G.found[i].length) return i;
    return -1;
  }

  function snapshot() {
    const { ms, counted, ...rest } = G;
    hist.push(JSON.stringify(rest));
    if (hist.length > 400) hist.shift();
  }
  function addScore(d) { G.score = Math.max(0, G.score + d); }
  function startedMove() {
    G.moves++;
    if (!G.counted) { G.counted = true; S.stats[G.draw].played++; }
    finishLine = null;
  }

  // move the run starting at loc onto `to`; returns false if it can't go there
  function move(loc, to, quiet) {
    const run = runAt(loc);
    if (!run.length) return false;
    if (loc.t === to.t && loc.i === to.i) return false;
    const under = !legal(run, to) && kingUnder(run, to, loc);
    if (!under && !legal(run, to)) return false;
    snapshot();
    if (loc.t === 'waste') { G.waste.pop(); G.fan = Math.max(0, G.fan - 1); }
    else if (loc.t === 'found') G.found[loc.i].pop();
    else G.tab[loc.i].cards.splice(loc.k);
    if (to.t === 'found') G.found[to.i].push(run[0]);
    else if (under) G.tab[to.i].cards.unshift(run[0]);
    else G.tab[to.i].cards.push(...run);
    // standard scoring
    if (loc.t === 'waste') addScore(to.t === 'found' ? 10 : 5);
    else if (loc.t === 'tab' && to.t === 'found') addScore(10);
    else if (loc.t === 'found') addScore(-15);
    let flipped = false;
    if (loc.t === 'tab') {
      const p = G.tab[loc.i];
      if (p.cards.length && p.down >= p.cards.length) { p.down = p.cards.length - 1; addScore(5); flipped = true; }
      if (!p.cards.length) p.down = 0;
    }
    startedMove();
    if (!quiet) {
      if (to.t === 'found') sfx.found(rankOf(run[0])); else sfx.place();
      if (flipped) setTimeout(() => sfx.flip(), 90);
    }
    afterMove();
    return true;
  }

  function drawCards() {
    if (G.done) return;
    if (!G.stock.length && !G.waste.length) return;
    snapshot();
    if (G.stock.length) {
      const k = Math.min(G.draw, G.stock.length);
      for (let i = 0; i < k; i++) G.waste.push(G.stock.pop());
      G.fan = k;
      sfx.draw();
    } else {
      G.stock = G.waste.reverse(); G.waste = []; G.fan = 0;
      G.passes++;
      if (G.draw === 1) addScore(-100);
      else if (G.passes >= 3) addScore(-20);
      sfx.shuffle();
    }
    startedMove();
    clearSel();
    afterMove();
  }

  function afterMove() {
    cancelHint(); clearHints();
    render(false);
    if (G.found.every(f => f.length === 13)) { win(); return; }
    updateFinish();
    save();
    checkLost(false);
  }

  // Undo can be turned off in the menu; it takes effect from the next deal
  const canUndo = () => G.undo !== false;
  function undo() {
    if (busy || !canUndo() || !hist.length || G.done) return;
    cancelHint(); clearHints();
    const prev = JSON.parse(hist.pop());
    G = Object.assign(prev, { ms: G.ms, counted: G.counted });
    clearSel();
    finishLine = null;
    sfx.place();
    render(false);
    updateFinish();
    save();
    checkLost(true); // undo can make it winnable again
  }

  /* ---------------- double-click: send a card where it fits best ---------------- */
  function autoMove(loc) {
    const run = runAt(loc);
    if (!run.length) return false;
    if (run.length === 1 && loc.t !== 'found') {
      const f = foundSlotFor(run[0]);
      if (f >= 0 && move(loc, { t: 'found', i: f })) return true;
    }
    // onto another pile: a card first, an empty spot only for a king that gains something
    const order = [];
    for (let j = 0; j < 7; j++) if (!(loc.t === 'tab' && loc.i === j) && G.tab[j].cards.length) order.push(j);
    const kingFromBottom = loc.t === 'tab' && loc.k === 0;
    if (!kingFromBottom) for (let j = 0; j < 7; j++) if (!(loc.t === 'tab' && loc.i === j) && !G.tab[j].cards.length) order.push(j);
    for (const j of order) if (move(loc, { t: 'tab', i: j })) return true;
    shake(run);
    return false;
  }
  function shake(run) {
    sfx.bad();
    for (const c of run) { els[c].classList.remove('shake'); void els[c].offsetWidth; els[c].classList.add('shake'); }
  }

  /* ---------------- pointer: drag, tap, double-tap ---------------- */
  let drag = null, sel = null, busy = false;
  function clearSel() {
    if (sel) for (const c of sel.run) els[c].classList.remove('sel');
    sel = null;
  }
  function select(loc, run, c) {
    clearSel();
    sel = { loc, run, c, time: performance.now() };
    for (const x of run) els[x].classList.add('sel');
  }
  // the glow and the hint's message both go as soon as anything happens on the table
  function clearHints() {
    const lit = document.querySelectorAll('.hint');
    lit.forEach(e => e.classList.remove('hint'));
    if (lit.length) void table.offsetWidth; // so the same hint asked for again flashes again
    const t = $('#toast');
    if (t.dataset.hint) { t.classList.add('hidden'); t.dataset.hint = ''; clearTimeout(toastT); }
  }

  const DECK_TAP_GAP = 300; // ms: a double-click or double-tap is quicker than this
  let lastDeckTap = -1e9;
  table.addEventListener('pointerdown', e => {
    if (busy || !G || G.done || e.button > 0) return;
    sfx.unlock();
    clearHints();
    const cardEl = e.target.closest('.card');
    const slotEl = e.target.closest('.slot');
    if ((cardEl && locate(+cardEl.dataset.c).t === 'stock') || (slotEl && slotEl.dataset.kind === 'stock' && !cardEl)) {
      // a second tap on the deck right after the first is a double-click by mistake:
      // it would draw again (or turn the deck over), so it's ignored
      const now = performance.now();
      if (now - lastDeckTap < DECK_TAP_GAP) return;
      lastDeckTap = now;
      drawCards();
      return;
    }
    if (cardEl) {
      const c = +cardEl.dataset.c;
      const loc = locate(c);
      const run = runAt(loc);
      drag = { c, loc, run, sx: e.clientX, sy: e.clientY, moved: false, id: e.pointerId, from: run.map(x => lastPos[x]) };
      try { table.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    } else {
      drag = { slot: slotEl, sx: e.clientX, sy: e.clientY, moved: false, id: e.pointerId, run: [] };
    }
  });

  table.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id || !drag.run.length) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      clearSel();
      drag.run.forEach((c, k) => { els[c].classList.add('nomove', 'lift'); els[c].style.zIndex = 2000 + k; });
    }
    drag.dx = dx; drag.dy = dy;
    drag.run.forEach((c, k) => {
      const p = drag.from[k];
      els[c].style.transform = `translate(${p.x + dx}px, ${p.y + dy}px)`;
    });
  });

  function endDrag(e, cancel) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (d.moved) {
      d.run.forEach(c => els[c].classList.remove('nomove', 'lift'));
      if (!cancel) {
        const t = dropTarget(d);
        if (t && move(d.loc, t)) return;
      }
      render(false);
      d.run.forEach((c, k) => { els[c].style.zIndex = 1900 + k; });
      return;
    }
    if (cancel) return;
    if (d.c !== undefined) tapCard(d.c, d.loc, d.run);
    else if (d.slot) tapSlot(d.slot);
    else clearSel();
  }
  table.addEventListener('pointerup', e => endDrag(e, false));
  table.addEventListener('pointercancel', e => endDrag(e, true));

  // the legal spot the dragged cards overlap most
  function dropTarget(d) {
    const p0 = d.from[0];
    const r = { x: p0.x + d.dx, y: p0.y + d.dy, w: L.cw, h: L.ch };
    const area = (a) => Math.max(0, Math.min(r.x + r.w, a.x + a.w) - Math.max(r.x, a.x)) * Math.max(0, Math.min(r.y + r.h, a.y + a.h) - Math.max(r.y, a.y));
    const cands = [];
    for (let i = 0; i < 4; i++) cands.push({ to: { t: 'found', i }, a: area({ x: L.x[3 + i], y: L.topY, w: L.cw, h: L.ch }) });
    for (let i = 0; i < 7; i++) {
      const p = G.tab[i];
      const last = p.cards.length ? lastPos[top(p.cards)] : null;
      const bottom = last ? last.y + L.ch : L.tabY + L.ch;
      cands.push({ to: { t: 'tab', i }, a: area({ x: L.x[i], y: L.tabY, w: L.cw, h: bottom - L.tabY }) });
    }
    cands.sort((a, b) => b.a - a.a);
    for (const cd of cands) {
      if (cd.a <= 0) break;
      if (d.loc.t === cd.to.t && d.loc.i === cd.to.i) continue;
      if (legal(d.run, cd.to) || kingUnder(d.run, cd.to, d.loc)) return cd.to;
    }
    return null;
  }

  function pileOf(loc) {
    if (loc.t === 'tab') return { t: 'tab', i: loc.i };
    if (loc.t === 'found') return { t: 'found', i: loc.i };
    return null;
  }

  function tapCard(c, loc, run) {
    const now = performance.now();
    if (sel && sel.c === c && now - sel.time < 450) {
      // double tap / double click
      clearSel();
      autoMove(loc);
      return;
    }
    if (sel && sel.c !== c) {
      const to = pileOf(loc);
      const from = sel.loc;
      if (to && !(from.t === to.t && from.i === to.i)) {
        clearSel();
        if (move(from, to)) return;
        sfx.bad();
      }
    }
    if (run.length) select(loc, run, c);
    else clearSel();
  }
  function tapSlot(slot) {
    if (!sel) return;
    const kind = slot.dataset.kind;
    const to = kind === 'found' ? { t: 'found', i: +slot.dataset.i } : kind === 'tab' ? { t: 'tab', i: +slot.dataset.i } : null;
    const from = sel.loc;
    clearSel();
    if (to && !move(from, to)) sfx.bad();
  }
  // keep a dblclick from zooming or selecting text on desktop
  table.addEventListener('dblclick', e => e.preventDefault());

  /* ---------------- hints and finishing ---------------- */
  // the position as the solver sees it
  function solverPos(g = G) {
    const found = [0, 0, 0, 0];
    g.found.forEach(f => { if (f.length) found[suitOf(f[0])] = f.length; });
    return { tab: g.tab, found, stock: g.stock, waste: g.waste };
  }
  // the last few positions you were in, so a hint doesn't send you back to one
  const recent = () => hist.slice(-12).map(h => solverPos(JSON.parse(h)));
  // turn a solver move into { from: loc | 'stock', to }
  function gameMove(m) {
    if (m.k === 'talon') {
      if (m.p !== G.waste.length) return { draw: true };
      const c = top(G.waste);
      return { loc: { t: 'waste', k: G.waste.length - 1 }, to: m.to === 'f' ? { t: 'found', i: foundSlotFor(c) } : { t: 'tab', i: m.to } };
    }
    if (m.k === 'tab') {
      const c = G.tab[m.from].cards[m.i];
      return { loc: { t: 'tab', i: m.from, k: m.i }, to: m.to === 'f' ? { t: 'found', i: foundSlotFor(c) } : { t: 'tab', i: m.to } };
    }
    const i = G.found.findIndex(f => f.length && suitOf(f[0]) === m.s);
    return { loc: { t: 'found', i, k: G.found[i].length - 1 }, to: { t: 'tab', i: m.to } };
  }

  /* Sad owls. After each move, a second worker runs the solver (up to a million
     positions or 5 seconds, which settles almost every position in well under a
     second) to see whether a win is still possible. If it proves there's none, every
     owl on the cards looks sad (body.sad-owls, which shows the sad faces in the card
     symbols). The checks keep running while they're sad, so a move that turns out to
     keep the game alive (or an Undo) cheers them up again; a search that runs out of
     room says nothing. */
  let lost = false, checker = null, checking = false, checkJob = 0, checkT = 0;
  function setSad() { document.body.classList.toggle('sad-owls', S.sad && lost && !G.done); }
  function checkLost(fresh) {
    if (fresh) lost = false;
    clearTimeout(checkT);
    if (checking && checker) { checker.terminate(); checker = null; } // the table changed under it
    checking = false;
    setSad();
    if (!S.sad || G.done || typeof Worker === 'undefined') return;
    checkT = setTimeout(() => {
      if (!checker) {
        try { checker = new Worker('hint-worker.js?v=7'); } catch (e) { return; }
        checker.onmessage = e => {
          checking = false;
          if (e.data.id !== checkJob || G.done) return;
          setFirst(e.data.r.first);
          if (e.data.r.solved === false) { lost = true; setSad(); }
          else if (e.data.r.solved) { lost = false; setSad(); if (e.data.r.moves.length && !planMove()) setPlan(e.data.r.moves); }
          else stuck.add(E.planKey(solverPos()));
        };
        checker.onerror = () => { checking = false; checker = null; };
      }
      checking = true;
      checker.postMessage({ id: ++checkJob, pos: solverPos(), draw: G.draw, maxNodes: 1000000, maxMs: 5000, sure: true, goal: plan, first, n: G.n });
    }, 400);
  }

  // Hints search in a worker (up to 2 million positions, about 200 MB, or 10 seconds, 4 when
  // Undo can fall back to a winnable table) so the game never
  // freezes; the button pulses meanwhile. Any move cancels a search that's under way.
  let worker = null, pending = null, jobId = 0;
  /* Once a hint finds a win, later hints keep to that same line while the table is on
     it, so following the hints always finishes the game (planning afresh each time
     could pick lines that undo each other). Going your own way drops back to a search. */
  // plan: the latest winning line; lines: every table on any line found this deal,
  // with where that line goes next; start: the deal's first table, always winnable
  // stuck: tables a search gave up on; undoTo: the way back to a winnable table
  let plan = null, first = null, lines = new Map(), start = '', undoTo = null, stuck = new Set();
  function setPlan(moves) {
    plan = E.line(solverPos(), moves);
    plan.keys.forEach((k, i) => lines.set(k, { moves, i }));
    stuck.clear(); // with a new line to follow, those tables are worth another look
  }
  // a win from the start of the deal, which the workers find and searches then follow
  function setFirst(l) {
    if (!l || first) return;
    first = l;
    l.keys.forEach((k, i) => { if (!lines.has(k)) lines.set(k, { moves: l.moves, i }); });
  }
  function resetPlans() { plan = null; first = null; undoTo = null; stuck = new Set(); lines = new Map(); start = E.planKey(E.deal(G.n)); }
  // on a known winning line, with the deck where the rest of that line can still reach it
  function lineAt(pos) {
    const at = lines.get(E.planKey(pos));
    return at && E.lineFits(pos, at.moves, at.i, G.draw) ? at : null;
  }
  const winnableAt = pos => E.planKey(pos) === start || !!lineAt(pos);
  function planMove() {
    const at = lineAt(solverPos());
    return at ? at.moves[at.i] : null;
  }
  function hint() {
    if (busy || G.done || pending) return;
    clearHints(); clearSel();
    const pm = planMove();
    if (pm) { showHint(gameMove(pm)); return; }
    if (undoHint(stuck.has(E.planKey(solverPos())))) return;
    const id = ++jobId;
    pending = { id };
    $('#btnHint').classList.add('thinking');
    if (!worker && typeof Worker !== 'undefined') {
      try {
        worker = new Worker('hint-worker.js?v=7');
        worker.onmessage = e => finishHint(e.data.id, e.data.r);
        worker.onerror = () => { worker = null; if (pending) finishHint(pending.id, E.look({ pos: solverPos(), draw: G.draw, maxNodes: 100000, goal: plan, first, n: G.n })); };
      } catch (err) { worker = null; }
    }
    if (worker) worker.postMessage({ id, pos: solverPos(), draw: G.draw, maxNodes: 2000000, maxMs: canUndo() && hist.length ? 4000 : 10000, sure: true, avoid: recent(), goal: plan, first, n: G.n });
    else requestAnimationFrame(() => setTimeout(() => finishHint(id, E.look({ pos: solverPos(), draw: G.draw, maxNodes: 100000, goal: plan, first, n: G.n })), 0));
  }
  function cancelHint() {
    if (!pending) return;
    pending = null;
    $('#btnHint').classList.remove('thinking');
    if (worker) { worker.terminate(); worker = null; }
  }
  function finishHint(id, r) {
    if (!pending || pending.id !== id) return;
    pending = null;
    $('#btnHint').classList.remove('thinking');
    setFirst(r.first);
    if (!G.done) showHintFor(r);
  }
  function showHintFor(r) {
    let gm = null;
    if (r.solved && r.moves.length) { setPlan(r.moves); gm = gameMove(r.moves[0]); }
    else if (r.solved === false) { lost = true; setSad(); if (undoHint(true, true)) return; toast(canUndo() ? 'There’s no way to win from here. Undo a few moves and try another way.' : 'There’s no way to win from here. Time for a new deal.', true); return; }
    else {
      // the search ran out of room: go back to a table that's known to be winnable,
      // or (with Undo turned off) make the most useful move there is
      stuck.add(E.planKey(solverPos()));
      if (undoHint(true)) return;
      gm = simpleHint();
    }
    if (!gm) {
      if (G.stock.length || G.waste.length) showHint({ draw: true });
      else toast(canUndo() ? 'No moves left. Undo a few moves, or try a new deal.' : 'No moves left. Time for a new deal.', true);
      return;
    }
    showHint(gm);
  }
  /* Point at Undo, back to the last table known to be winnable. `look` searches the
     history for one; without it, only the way back an earlier hint found is used, while
     you're still on it, so each Undo along the way gets an instant hint. */
  function undoHint(look, lost) {
    if (!canUndo() || !hist.length) return false;
    const here = E.planKey(solverPos());
    if (undoTo && !(undoTo.i < hist.length && hist[undoTo.i] === undoTo.snap && undoTo.path.has(here))) undoTo = null;
    if (look) {
      undoTo = null;
      for (let i = hist.length - 1; i >= 0; i--) {
        if (winnableAt(solverPos(JSON.parse(hist[i])))) {
          const path = new Set([here]);
          for (let j = i + 1; j < hist.length; j++) path.add(E.planKey(solverPos(JSON.parse(hist[j]))));
          undoTo = { i, snap: hist[i], path };
          break;
        }
      }
    }
    if (!undoTo) return false;
    const n = hist.length - undoTo.i;
    const go = n === 1 ? 'your last move' : `${n} moves`;
    toast(lost ? `There’s no way to win from here. Undo ${go}. You can win from there.` : `I can’t tell if you can win from here, but you can if you undo ${go}.`, true);
    $('#btnUndo').classList.add('hint');
    return true;
  }
  // what a hint's message says about the flashing cards
  function moveWords(gm) {
    const n = runAt(gm.loc).length, to = gm.to;
    const what = n > 1 ? `the ${n} flashing cards` : 'the flashing card';
    if (to.t === 'found') return `Send ${what} up to its home pile.`;
    return G.tab[to.i].cards.length ? `Move ${what} onto the other flashing card.` : `Move ${what} to the flashing empty spot.`;
  }
  function showHint(gm, quiet) {
    if (gm.draw) {
      toast(G.stock.length ? 'Tap the deck for the next card.' : 'Tap the empty deck spot to turn the cards over.', true);
      const el = G.stock.length ? els[top(G.stock)] : slots.stock;
      el.classList.add('hint');
      return;
    }
    if (!quiet) toast(moveWords(gm), true);
    for (const c of runAt(gm.loc)) els[c].classList.add('hint');
    const to = gm.to;
    const pile = to.t === 'found' ? G.found[to.i] : G.tab[to.i].cards;
    if (pile.length) els[top(pile)].classList.add('hint');
    else (to.t === 'found' ? slots.found[to.i] : slots.tab[to.i]).classList.add('hint');
  }
  // when the solver gives up: any move that helps
  function simpleHint() {
    const locs = [];
    if (G.waste.length) locs.push({ t: 'waste', k: G.waste.length - 1 });
    G.tab.forEach((p, i) => { if (p.cards.length) locs.push({ t: 'tab', i, k: p.down }); });
    G.tab.forEach((p, i) => { if (p.cards.length) locs.push({ t: 'tab', i, k: p.cards.length - 1 }); });
    for (const loc of locs) {
      const run = runAt(loc);
      if (run.length === 1) { const to = { t: 'found', i: foundSlotFor(run[0]) }; if (to.i >= 0 && legal(run, to)) return { loc, to }; }
    }
    for (const loc of locs) {
      const run = runAt(loc);
      if (!run.length) continue;
      const pointless = loc.t === 'tab' && loc.k === 0;
      for (let j = 0; j < 7; j++) {
        if (loc.t === 'tab' && loc.i === j) continue;
        if (!G.tab[j].cards.length && pointless) continue;
        if (loc.t === 'tab' && loc.k > G.tab[loc.i].down) continue;
        if (legal(run, { t: 'tab', i: j })) return { loc, to: { t: 'tab', i: j } };
      }
    }
    return null;
  }

  // once every card in the piles is face up, offer to finish
  let finishLine = null;
  function updateFinish() {
    const btn = $('#btnFinish');
    if (busy) { btn.classList.add('hidden'); return; }
    const open = G.tab.every(p => p.down === 0 || p.cards.length === 0);
    if (!open || G.done) { btn.classList.add('hidden'); finishLine = null; return; }
    if (!finishLine) {
      const r = E.solve(solverPos(), G.draw, 20000);
      finishLine = r.solved ? r.moves : null;
    }
    btn.classList.toggle('hidden', !finishLine);
  }
  async function finish() {
    if (busy || !finishLine) return;
    busy = true;
    clearSel(); clearHints();
    $('#btnFinish').classList.add('hidden');
    const line = finishLine;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    try {
      for (const m of line) {
        if (m.k === 'talon') {
          let guard = 0;
          while (G.waste.length !== m.p && guard++ < 200) { drawCards(); await wait(90); }
        }
        const gm = gameMove(m);
        if (gm.draw || !gm.loc) break;
        const ok = move(gm.loc, gm.to);
        if (!ok || G.done) break;
        await wait(95);
      }
    } finally { if (!G.done) busy = false; }
    if (!G.done) { finishLine = null; updateFinish(); }
  }

  /* ---------------- winning ---------------- */
  function win() {
    G.done = true;
    const secs = Math.max(1, Math.floor(G.ms / 1000));
    const bonus = secs >= 30 ? Math.round(700000 / secs) : 0;
    const base = G.score;
    G.score += bonus;
    const st = S.stats[G.draw];
    st.won++; st.streak++;
    st.bestStreak = Math.max(st.bestStreak, st.streak);
    const newBest = G.score > st.best;
    st.best = Math.max(st.best, G.score);
    if (!st.fastest || G.ms < st.fastest) st.fastest = Math.round(G.ms);
    $('#btnFinish').classList.add('hidden');
    updateHud();
    save();
    sfx.hoot();
    celebrate(() => winSheet(base, bonus, secs, newBest));
  }

  /* The cards burst off the foundations and a handful of owls (a different number
     each time) fly across the felt from all four sides, looking a moment ahead
     and swerving, rolling and flapping hard to keep out of the cards' way. Some
     are quicker than others: a card that clips one sends it tumbling, a feather
     or two come loose, and the card glances off. Owls watch the cards, not each
     other, so they bump and bounce apart too. */
  const OWLS_MIN = 4, OWLS_MAX = 9, SHOW_MAX = 5500;
  function celebrate(done) {
    busy = true;
    const W = table.clientWidth, H = table.clientHeight, cw = L.cw, ch = L.ch;
    const ease = t => 1 - Math.pow(1 - t, 2.6); // fast off the pile, slowing as it goes
    const cards = [];
    let k = 0;
    for (let r = 12; r >= 0; r--) for (let i = 0; i < 4; i++) {
      const c = G.found[i][r];
      if (c === undefined) continue;
      const el = els[c], ang = Math.random() * Math.PI * 2, dist = Math.max(W, H) * (0.75 + Math.random() * 0.4);
      el.style.transition = 'none';
      el.style.transitionDelay = '';
      el.style.zIndex = 1000 + k;
      cards.push({
        el, x0: L.x[3 + i], y0: L.topY,
        x1: W / 2 - cw / 2 + Math.cos(ang) * dist, y1: H / 2 + Math.sin(ang) * dist,
        spin: (Math.random() * 2 - 1) * 540, at: k * 0.035, dur: 1.3,
        kx: 0, ky: 0, kvx: 0, kvy: 0, ks: 0, // a glancing blow off an owl
        x: L.x[3 + i], y: L.topY, on: false, k,
      });
      k++;
    }
    const where = (c, s) => { // a card's top-left at time s
      const t = Math.min(1, Math.max(0, (s - c.at) / c.dur)), e = ease(t);
      return [c.x0 + (c.x1 - c.x0) * e + c.kx, c.y0 + (c.y1 - c.y0) * e + c.ky, t];
    };

    const size = Math.round(Math.min(92, Math.max(44, cw * 0.72)));
    // Each owl flies along one axis (`a`, from its own side to the far one) and steers
    // across it (`l`); ux, uy is the way it's heading, vx, vy its speed on the screen.
    const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const nOwls = OWLS_MIN + Math.floor(Math.random() * (OWLS_MAX - OWLS_MIN + 1));
    const sides = SIDES.map(q => [Math.random(), q]).sort((a, b) => a[0] - b[0]).map(q => q[1]); // one from every side first, then any
    while (sides.length < nOwls) sides.push(SIDES[Math.floor(Math.random() * 4)]);
    const tally = { owls: nOwls, hits: 0, bumps: 0 }; // for testing
    const owls = sides.map(([ux, uy], n) => {
      const el = document.createElement('img');
      el.src = '../owl.svg'; el.className = 'flyer'; el.alt = '';
      el.style.width = el.style.height = size + 'px';
      const long = ux ? W : H, wide = (ux ? H : W) - size, start = -size - 20;
      const lane = () => wide * (0.08 + Math.random() * 0.84);
      const o = {
        el, ux, uy, long, wide, from: lane(), to: lane(), push: 0,
        cruise: (long + 2 * size + 40) / (2.1 + Math.random() * 0.8),
        at: 0.15 + n * 0.16 + Math.random() * 0.2, wits: 0.4 + Math.random() * 0.6,
        clips: [0, 0, 0, 0, 1, 1, 1, 1, 2, 2][Math.floor(Math.random() * 10)], // how many cards can catch it out
        roll: 0, rollDir: 1, bonk: 0, dizzy: 0, flap: n, wob: Math.random() * 6, gone: false,
      };
      if (!o.clips) o.wits = 1.1;
      const go = ux + uy > 0 ? start : long + 20; // just off its own edge
      o.x = ux ? go : o.from; o.y = ux ? o.from : go;
      o.vx = ux * o.cruise; o.vy = uy * o.cruise;
      el.style.transform = `translate(${o.x}px, ${o.y}px)`;
      table.appendChild(el);
      return o;
    });
    const feathers = [];
    function feather(x, y, vx, vy) {
      const el = document.createElement('span');
      el.className = 'feather';
      table.appendChild(el);
      feathers.push({ el, x, y, vx: vx * 0.3 + (Math.random() * 2 - 1) * 120, vy: vy * 0.3 - 60 - Math.random() * 120, r: Math.random() * 360, vr: (Math.random() * 2 - 1) * 400, life: 1.6 + Math.random() * 0.6 });
    }

    const t0 = performance.now();
    let last = t0, cardsDone = false, swish = 0, thud = 0, flownAway = false;
    function frame(now) {
      const s = (now - t0) / 1000, dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!cardsDone) for (const c of cards) {
        if (s < c.at) continue;
        if (!c.on) { c.on = true; if (c.k % 4 === 0) sfx.draw(); }
        c.kvx *= Math.pow(0.15, dt); c.kvy *= Math.pow(0.15, dt);
        c.kx += c.kvx * dt; c.ky += c.kvy * dt; c.ks += c.kvx * dt * 0.8;
        const [x, y, t] = where(c, s);
        c.x = x; c.y = y;
        c.el.style.transform = `translate(${x}px, ${y}px) rotate(${c.spin * ease(t) + c.ks}deg)`;
      }
      swish -= dt; thud -= dt;
      const up = owls.filter(o => !o.gone && s >= o.at); // in the air
      for (const o of up) {
        const ox = o.x + size / 2, oy = o.y + size / 2, { ux, uy, cruise } = o;
        const along = o.vx * ux + o.vy * uy, l = ux ? o.y : o.x, vl = ux ? o.vy : o.vx;
        const far = Math.max(0, Math.min(1, ((ux ? o.x * ux : o.y * uy) + (ux + uy < 0 ? o.long : 0)) / o.long));
        // cruise along the lane with a gentle bob, and keep clear of any card that
        // is, or is about to be, close by
        const lane = Math.max(0, Math.min(o.wide, o.from + (o.to - o.from) * far + o.push));
        let al = (lane + Math.sin(s * 2.4 + o.wob) * 14 - l) * 7 - vl * 3, aa = (cruise - along) * 2, fear = 0;
        if (o.dizzy <= 0) for (const c of cards) {
          if (!c.on) continue;
          const [px, py, t] = where(c, s + 0.28);
          if (t >= 1) continue;
          const dx = ox - (px + cw / 2), dy = oy - (py + ch / 2), d = Math.hypot(dx, dy), R = ch * 0.65 + size * 0.85;
          if (d > R) continue;
          const p = 1 - d / R, side = (ux ? dy : dx) >= 0 ? 1 : -1;
          fear = Math.max(fear, p);
          al += side * p * p * 9000 * o.wits;
          aa += (dx * ux + dy * uy >= 0 ? 1 : -1) * p * 1400 * o.wits;
          // a hard roll out of the way when one comes really close
          if (p > 0.55 && o.roll <= 0 && o.bonk <= 0) { o.roll = 0.55; o.rollDir = side; if (swish <= 0) { sfx.whoosh(); swish = 0.25; } }
        }
        o.fear = o.bonk > 0 ? 0.7 : fear;
        o.vx += (ux ? aa * ux : al) * dt; o.vy += (ux ? al : aa * uy) * dt;
        // too slow: a card that is actually touching it now
        if (o.clips > 0 && o.dizzy <= 0) for (const c of cards) {
          if (!c.on || s - c.at > c.dur) continue;
          const dx = ox - (c.x + cw / 2), dy = oy - (c.y + ch / 2);
          if (Math.abs(dx) < cw * 0.4 + size * 0.25 && Math.abs(dy) < ch * 0.4 + size * 0.25) {
            tally.hits++; o.clips--;
            o.bonk = 0.8; o.dizzy = 0.9; o.roll = 0;
            o.vx *= 0.45; o.vy *= 0.45;
            if (ux) o.vy += (dy >= 0 ? 1 : -1) * 420; else o.vx += (dx >= 0 ? 1 : -1) * 420;
            c.kvx = (dx >= 0 ? -1 : 1) * 500; c.kvy = (dy >= 0 ? -1 : 1) * 380;
            for (let f = 0; f < 3; f++) feather(ox, oy, o.vx, o.vy);
            if (thud <= 0) { sfx.bonk(); thud = 0.08; }
            break;
          }
        }
      }
      // owls that fly into each other bounce apart, both a bit dazed
      for (let i = 0; i < up.length; i++) for (let j = i + 1; j < up.length; j++) {
        const a = up[i], b = up[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, near = size * 0.72;
        if (d >= near) continue;
        const nx = dx / d, ny = dy / d, gap = (near - d) / 2;
        a.x -= nx * gap; a.y -= ny * gap; b.x += nx * gap; b.y += ny * gap;
        const hit = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny; // how fast they're closing
        if (hit <= 0) continue;
        const k = Math.max(hit, 160);
        a.vx -= nx * k; a.vy -= ny * k; b.vx += nx * k; b.vy += ny * k;
        // and off on lanes further apart, or two head on would just meet again
        const turn = Math.random() < 0.5 ? 1 : -1;
        for (const [o, q, w] of [[a, b, turn], [b, a, -turn]]) {
          const off = o.ux ? o.y - q.y : o.x - q.x, way = Math.abs(off) > size * 0.15 ? Math.sign(off) : w;
          o.push += way * size * 0.6;
          if (o.ux) o.vy += way * 120; else o.vx += way * 120;
          if (hit > 60) { o.bonk = Math.max(o.bonk, 0.6); o.roll = 0; }
        }
        if (hit > 60) {
          tally.bumps++;
          for (const o of [a, b]) feather(o.x + size / 2, o.y + size / 2, o.vx, o.vy);
          if (thud <= 0) { sfx.bump(); thud = 0.12; }
        }
      }
      for (const o of up) {
        const { ux, uy, cruise } = o;
        // it never turns back for long, though a bump can knock it backwards
        const along = Math.max(cruise * (o.bonk > 0 ? -0.8 : 0.35), Math.min(cruise * 1.9, o.vx * ux + o.vy * uy));
        const vl = Math.max(-900, Math.min(900, ux ? o.vy : o.vx));
        o.vx = ux ? along * ux : vl; o.vy = ux ? vl : along * uy;
        o.x += o.vx * dt; o.y += o.vy * dt;
        if (ux) o.y = Math.max(0, Math.min(o.wide, o.y)); else o.x = Math.max(0, Math.min(o.wide, o.x));
        o.roll -= dt; o.bonk -= dt; o.dizzy -= dt;
        o.flap += dt * (9 + o.fear * 22);
        // it stays upright and leans the way it's swerving from its heading
        let rot = Math.atan2(ux ? vl * ux : -vl * uy, Math.max(along, cruise * 0.35)) * 180 / Math.PI * 0.55;
        if (o.roll > 0) rot += o.rollDir * 360 * (1 - o.roll / 0.55);
        if (o.bonk > 0) rot += Math.sin(o.bonk * 30) * 35 * o.bonk;
        const sq = 1 - 0.14 * (0.5 + 0.5 * Math.sin(o.flap));
        o.el.style.transform = `translate(${o.x}px, ${o.y}px) rotate(${rot}deg) scale(${1 + (1 - sq) * 0.4}, ${sq})`;
        if (ux > 0 ? o.x > W + 20 : ux < 0 ? o.x < -size - 20 : uy > 0 ? o.y > H + 20 : o.y < -size - 20) { o.gone = true; o.el.remove(); }
      }
      const flying = owls.some(o => !o.gone);
      for (let f = feathers.length - 1; f >= 0; f--) {
        const p = feathers[f];
        p.life -= dt;
        p.vx *= Math.pow(0.3, dt); p.vy = p.vy * Math.pow(0.4, dt) + 160 * dt;
        p.x += (p.vx + Math.sin(p.life * 7) * 40) * dt; p.y += p.vy * dt; p.r += p.vr * dt;
        p.el.style.transform = `translate(${p.x}px, ${p.y}px) rotate(${p.r}deg)`;
        p.el.style.opacity = Math.min(1, p.life * 1.5);
        if (p.life <= 0) { p.el.remove(); feathers.splice(f, 1); }
      }
      if (!flying && !flownAway) { flownAway = true; showSheet(); }
      if (flying || feathers.length || !cardsDone) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    // the win sheet waits for the cards and then the owls, but not for long
    let told = false;
    function showSheet(late) {
      if (told || !cardsDone || !(flownAway || late)) return;
      told = true;
      busy = false;
      done();
    }
    setTimeout(() => {
      cardsDone = true;
      for (const el of els) { el.style.transition = ''; }
      showSheet();
    }, cards.length * 35 + 1400);
    setTimeout(() => showSheet(true), SHOW_MAX);
    // in case the page was hidden and frames never ran
    setTimeout(() => {
      for (const o of owls) { o.gone = true; o.el.remove(); }
      for (const p of feathers) p.el.remove();
      feathers.length = 0;
    }, SHOW_MAX + 3000);
    return tally;
  }

  /* ---------------- sheets ---------------- */
  function openSheet(html) {
    $('#sheetBody').innerHTML = html;
    $('#sheet').classList.remove('hidden');
  }
  function closeSheet() { $('#sheet').classList.add('hidden'); }
  $('#sheetX').addEventListener('click', () => { closeSheet(); if (G.done) nextDeal(); });
  $('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') { closeSheet(); if (G.done) nextDeal(); } });

  function statsHTML(draw) {
    const st = S.stats[draw];
    const rate = st.played ? Math.round(100 * st.won / st.played) + '%' : '–';
    return `<div class="stats-grid">
      <div><b>${st.played}</b>played</div><div><b>${st.won}</b>won</div><div><b>${rate}</b>win rate</div>
      <div><b>${st.best}</b>best score</div><div><b>${st.fastest ? fmtTime(st.fastest) : '–'}</b>fastest</div><div><b>${st.bestStreak}</b>best streak</div>
    </div>`;
  }

  function winSheet(base, bonus, secs, newBest) {
    openSheet(`
      <svg class="win-owl" viewBox="0 0 64 64"><use href="#aceOwl"/></svg>
      <h2 style="text-align:center">You won!</h2>
      <div class="win-lines">
        <div><span>Points from moves</span><b>${base}</b></div>
        <div><span>Time bonus (${fmtTime(secs * 1000)})</span><b>${bonus ? '+' + bonus : '0'}</b></div>
        <div class="total"><span>Score${newBest ? ' · new best!' : ''}</span><b>${G.score}</b></div>
        <div><span>Moves</span><b>${G.moves}</b></div>
      </div>
      <h3>Draw ${G.draw} stats</h3>
      ${statsHTML(G.draw)}
      <button class="go" id="winNext">Next deal</button>
      <button class="go alt" id="winAgain">Play this deal again</button>
      ${dealHTML()}`);
    hookDeal();
    $('#winNext').addEventListener('click', () => { closeSheet(); nextDeal(); });
    $('#winAgain').addEventListener('click', () => { closeSheet(); newGame(G.n, G.draw); });
  }

  /* The deal number: copy it, or type one in to play it (in the draw mode the next deal uses). */
  function dealHTML() {
    return `<h3>Deal</h3>
      <div class="deal-row"><span>This is deal <b>#${G.n}</b></span><button type="button" class="mini" id="copyDeal">Copy</button></div>
      <form class="deal-row" id="goDeal"><input id="dealNum" type="text" inputmode="numeric" autocomplete="off" placeholder="Deal number" aria-label="Deal number to play"><button class="mini">Play</button></form>
      <p class="small" id="dealMsg">${G.counted && !G.done ? 'Playing another deal counts this game as a loss.' : ''}</p>`;
  }
  function hookDeal() {
    $('#copyDeal').addEventListener('click', () => copyText(String(G.n)).then(ok => toast(ok ? `Copied deal #${G.n}` : `This is deal #${G.n}`)));
    $('#goDeal').addEventListener('submit', e => {
      e.preventDefault();
      const n = +$('#dealNum').value.replace(/[^0-9]/g, ''), d = S.draw, list = winnable(d);
      const msg = t => { $('#dealMsg').textContent = t; };
      if (list && !list.includes(n)) {
        const max = list[list.length - 1];
        if (!(n >= 1 && n <= max)) return msg(`Pick a number from 1 to ${max}.`);
        const near = list.reduce((a, b) => Math.abs(b - n) < Math.abs(a - n) ? b : a);
        return msg(`Deal ${n} can't be won in draw ${d}. Deal ${near} can.`);
      }
      if (!(n >= 1)) return msg('Type a deal number.');
      closeSheet();
      if (G && !G.done) abandon();
      newGame(n, d);
      toast(`Deal #${n}`);
    });
  }
  function copyText(t) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(() => true, () => copyOld(t));
    return Promise.resolve(copyOld(t));
  }
  function copyOld(t) {
    const a = document.createElement('textarea');
    a.value = t; a.setAttribute('readonly', ''); a.style.position = 'fixed'; a.style.opacity = '0';
    document.body.appendChild(a); a.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { /* no clipboard */ }
    a.remove();
    return ok;
  }

  function nextDeal() {
    if (G && !G.done) abandon();
    newGame(pickDeal(S.draw), S.draw);
  }

  function askNewDeal() {
    if (busy) return;
    if (!G.counted || G.done) { nextDeal(); return; }
    openSheet(`<h2>New deal?</h2>
      <p>This game is still going. Starting a new one counts it as a loss in your stats.</p>
      <button class="go" id="yesNew">Deal again</button>
      <button class="go alt" id="noNew">Keep playing</button>
      ${dealHTML()}`);
    hookDeal();
    $('#yesNew').addEventListener('click', () => { closeSheet(); nextDeal(); });
    $('#noNew').addEventListener('click', closeSheet);
  }

  function menu() {
    if (busy) return;
    const d = S.draw;
    const pending = d !== G.draw;
    openSheet(`<h2>Owl Solitaire</h2>
      <h3>Draw</h3>
      <div class="seg"><button data-d="1" class="${d === 1 ? 'on' : ''}">Draw 1</button><button data-d="3" class="${d === 3 ? 'on' : ''}">Draw 3</button></div>
      <p class="small" id="drawNote">${pending ? `Your next deal will be draw ${d}.` : d === 1 ? 'Turn over one card at a time. Easier.' : 'Turn over three at a time; only the top one can be played. Harder.'}</p>
      ${dealHTML()}
      <h3>Highlight cards that can go up</h3>
      <div class="seg glow"><button data-g="1" class="${S.glow ? 'on' : ''}">On</button><button data-g="0" class="${S.glow ? '' : 'on'}">Off</button></div>
      <p class="small">A card that can go to the foundations right now glows green. Double-tap it to send it up, or tap <b>Auto</b> to send up everything that can go.</p>
      <h3>Sad owls when it can't be won</h3>
      <div class="seg sad"><button data-s="1" class="${S.sad ? 'on' : ''}">On</button><button data-s="0" class="${S.sad ? '' : 'on'}">Off</button></div>
      <p class="small">After every move the game checks whether a win is still possible. If it isn't, the owls on the cards look sad.${canUndo() ? ' Undo a few moves to cheer them up.' : ''}</p>
      <h3>Undo</h3>
      <div class="seg undo"><button data-u="1" class="${S.undo ? 'on' : ''}">On</button><button data-u="0" class="${S.undo ? '' : 'on'}">Off</button></div>
      <p class="small">${S.undo !== canUndo() ? `Your next deal will have Undo ${S.undo ? 'on' : 'off'}.` : 'Off hides the Undo button (and the Z and U keys), for playing without take-backs. A change starts with the next deal.'}</p>
      ${pending && G.counted && !G.done ? '<button class="go alt" id="dealNow">Start a draw ' + d + ' deal now</button><p class="small">The game on the table would count as a loss.</p>' : ''}
      <h3>Draw ${d} stats</h3>
      ${statsHTML(d)}
      <h3>Scoring</h3>
      <table class="points">
        <tr><td>Card from the deck to a pile</td><td>+5</td></tr>
        <tr><td>Card to the foundations (top right)</td><td>+10</td></tr>
        <tr><td>Turning over a face-down card</td><td>+5</td></tr>
        <tr><td>Card back down from the foundations</td><td>−15</td></tr>
        <tr><td>Turning the deck over${d === 3 ? ' (from the third time on)' : ''}</td><td>${d === 3 ? '−20' : '−100'}</td></tr>
        <tr><td>Winning: time bonus, 700,000 ÷ seconds (games over 30 s)</td><td>+</td></tr>
      </table>
      <p class="small">The score never goes below 0. Undo takes back the points too.</p>
      <h3>How to play</h3>
      <p>Get all the cards onto the four foundations in the top right, ace up to king, one suit each. In the seven piles, build down in alternating colors (a red 6 on a black 7). Only a king goes in an empty pile.</p>
      <p>Drag cards, or tap a card and then tap where it should go. <b>Double-tap (or double-click) a card</b> to send it where it fits best. Tap the deck for more cards; when it runs out, tap the empty spot to turn the deck over.</p>
      <p><b>Auto</b> (or the A key) sends every face-up card that can go to the foundations, one after another, and stops when none can. It doesn't draw from the deck, and one Undo takes the whole run back.</p>
      <p class="small">Every deal can be won: a computer played each one through before it was added.</p>
      <button class="go alt" id="restart">Restart this deal</button>`);
    hookDeal();
    document.querySelectorAll('.seg.glow button').forEach(b => b.addEventListener('click', () => {
      S.glow = b.dataset.g === '1';
      document.querySelectorAll('.seg.glow button').forEach(x => x.classList.toggle('on', x === b));
      markPlayable();
      save();
    }));
    document.querySelectorAll('.seg.sad button').forEach(b => b.addEventListener('click', () => {
      S.sad = b.dataset.s === '1';
      document.querySelectorAll('.seg.sad button').forEach(x => x.classList.toggle('on', x === b));
      save();
      checkLost(true);
    }));
    document.querySelectorAll('.seg.undo button').forEach(b => b.addEventListener('click', () => {
      S.undo = b.dataset.u === '1';
      if (!G.counted && !G.done) { G.undo = S.undo; updateHud(); } // no move made yet: this deal can still change
      save();
      menu(); // otherwise the note says it starts with the next deal
    }));
    document.querySelectorAll('.seg:not(.glow):not(.sad):not(.undo) button').forEach(b => b.addEventListener('click', () => {
      const nd = +b.dataset.d;
      if (nd === S.draw && nd === G.draw) return;
      S.draw = nd;
      save();
      if (!G.counted || G.done) { closeSheet(); newGame(pickDeal(S.draw), S.draw); toast(`Draw ${nd}`); return; }
      menu();
    }));
    const dn = $('#dealNow');
    if (dn) dn.addEventListener('click', () => { closeSheet(); abandon(); newGame(pickDeal(S.draw), S.draw); });
    $('#restart').addEventListener('click', () => { closeSheet(); newGame(G.n, G.draw, true); });
  }

  let toastT = 0;
  function toast(msg, isHint) {
    const t = $('#toast');
    t.textContent = msg;
    t.dataset.hint = isHint ? '1' : '';
    t.classList.remove('hidden');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.add('hidden'), 3200);
  }

  /* ---------------- buttons and keys ---------------- */
  function updateMuteBtn() {
    const b = $('#btnMute');
    b.classList.toggle('muted', sfx.muted);
    b.setAttribute('aria-label', sfx.muted ? 'Unmute sound' : 'Mute sound');
  }
  $('#btnMute').addEventListener('click', () => { sfx.setMuted(!sfx.muted); updateMuteBtn(); if (!sfx.muted) sfx.unlock(); });
  $('#btnMenu').addEventListener('click', menu);
  $('#btnNew').addEventListener('click', askNewDeal);
  $('#btnUndo').addEventListener('click', () => { if (!busy) undo(); });
  $('#btnHint').addEventListener('click', hint);
  $('#btnFinish').addEventListener('click', finish);
  $('#btnAuto').addEventListener('click', autoPlay);
  document.addEventListener('keydown', e => {
    if (busy) return;
    if (!$('#sheet').classList.contains('hidden')) { if (e.key === 'Escape') { closeSheet(); if (G.done) nextDeal(); } return; }
    if (e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey && k === 'z') || (!e.ctrlKey && (k === 'z' || k === 'u'))) { e.preventDefault(); undo(); }
    else if (e.ctrlKey) return;
    else if (k === ' ' || k === 'd') { e.preventDefault(); drawCards(); }
    else if (k === 'h') hint();
    else if (k === 'n') askNewDeal();
    else if (k === 'f') finish();
    else if (k === 'a') autoPlay();
    else if (k === 'm') { sfx.setMuted(!sfx.muted); updateMuteBtn(); }
    else if (k === 'escape') { clearSel(); clearHints(); }
  });

  // Lay out again whenever the table changes size. Turning a phone sideways fires
  // 'resize' while the page still has its old height, and the browser's bars settle a
  // moment later, so watch the table itself and look once more after the turn settles.
  let sizeWas = '', settleT = 0;
  function relayout() {
    const now = `${table.clientWidth}x${table.clientHeight}`;
    if (now === sizeWas) return;
    sizeWas = now; layout(); render(true);
  }
  const settle = () => { relayout(); clearTimeout(settleT); settleT = setTimeout(relayout, 400); };
  window.addEventListener('resize', settle);
  window.addEventListener('orientationchange', settle);
  if (window.visualViewport) visualViewport.addEventListener('resize', settle);
  if (window.ResizeObserver) new ResizeObserver(relayout).observe(table);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); lastTick = performance.now(); });
  window.addEventListener('pagehide', save);

  /* ---------------- start ---------------- */
  updateMuteBtn();
  layout();
  if (load()) { resetPlans(); render(true); updateFinish(); checkLost(true); }
  else newGame(pickDeal(S.draw), S.draw);

  // for testing
  window.owlsol = {
    get G() { return G; }, get S() { return S; }, newGame, move, drawCards, undo, hint, simpleHint, autoMove, autoPlay, locate, finish,
    winnable, render, save, celebrate, checkLost, get lost() { return lost; },
    planned: () => { const m = planMove(); return m && gameMove(m); }, showHintFor,
  };
})();
