// Hoot for Hoot: the page. The rules are in rules.js (shared with the server); the games
// with a friend live on the server (server/server.js), and practice games only here.
(() => {
  const R = window.HFH, $ = s => document.querySelector(s);
  const API = 'api/games', KEY = { games: 'hootforhoot.games', name: 'hootforhoot.name', muted: 'hootforhoot.muted', turn: 'hootforhoot.turn' };
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } },
  };
  const clone = o => JSON.parse(JSON.stringify(o));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  const fmt = n => Math.round(n).toLocaleString('en-US');

  // ---- sound -----------------------------------------------------------------------
  const sfx = (() => {
    let ac = null, out = null, muted = store.get(KEY.muted, false), armed = false;
    const audio = () => {
      if (muted || !armed) return null;
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
        ac = new AC(); const c = ac.createDynamicsCompressor(); out = ac.createGain(); out.gain.value = 1.6; out.connect(c); c.connect(ac.destination);
      }
      if (ac.state === 'suspended') ac.resume();
      return ac;
    };
    function tone(f, { f2 = f, type = 'sine', at = 0, dur = 0.15, vol = 0.15 } = {}) {
      const a = audio(); if (!a) return;
      const t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t); if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
    }
    const run = (ns, gap, o = {}) => ns.forEach((n, i) => tone(440 * Math.pow(2, (n - 69) / 12), { at: i * gap, dur: 0.25, vol: 0.12, type: 'triangle', ...o }));
    for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { armed = true; }, { capture: true });
    return {
      get muted() { return muted; }, set muted(v) { muted = v; store.set(KEY.muted, v); },
      hoot(k = 0) { const p = 1 + k * 0.35 + Math.random() * 0.06; tone(330 * p, { f2: 270 * p, dur: 0.16, vol: 0.2 }); tone(495 * p, { f2: 405 * p, dur: 0.12, vol: 0.05 }); },
      buy() { run([72, 79], 0.06); }, light() { run([76, 81, 84, 88], 0.06); }, undo() { tone(300, { f2: 200, dur: 0.12, type: 'triangle' }); },
      yourTurn() { run([67, 72, 76], 0.1, { dur: 0.35 }); },
      cat() { tone(520, { f2: 760, dur: 0.18, type: 'sawtooth', vol: 0.05 }); tone(760, { f2: 380, at: 0.18, dur: 0.4, type: 'sawtooth', vol: 0.05 }); },
      fog() { tone(120, { f2: 70, dur: 0.9, vol: 0.2 }); }, raccoon() { run([60, 63, 60, 63, 66], 0.07, { type: 'square', vol: 0.04 }); },
      foiled() { tone(220, { f2: 90, dur: 0.3, type: 'square', vol: 0.07 }); run([72, 76], 0.08, { at: 0.2 }); },
      note(i) { tone(523 * Math.pow(2, [0, 2, 4, 7, 9, 12, 14, 16, 19, 21][Math.min(9, i)] / 12), { dur: 0.22, vol: 0.13, type: 'triangle' }); }, star() { run([88, 93, 100], 0.045, { vol: 0.09 }); },
      moo() { tone(165, { f2: 220, dur: 0.35, type: 'sawtooth', vol: 0.06 }); tone(220, { f2: 130, at: 0.35, dur: 0.6, type: 'sawtooth', vol: 0.06 }); }, clang() { tone(1400, { f2: 900, dur: 0.35, type: 'square', vol: 0.03 }); tone(2100, { dur: 0.5, vol: 0.05 }); },
      banana() { tone(900, { f2: 200, dur: 0.5, vol: 0.14 }); }, song() { run([76, 79, 84, 83, 79, 76], 0.13, { type: 'sine' }); }, cloud() { tone(90, { f2: 45, dur: 1, type: 'sawtooth', vol: 0.07 }); }, cow() { this.moo(); },
      poke() { tone(420, { f2: 780, dur: 0.12, vol: 0.18 }); }, tickle() { run([84, 88, 86, 91, 88, 93], 0.06, { dur: 0.09, vol: 0.09 }); }, snow() { tone(800, { f2: 160, dur: 0.14, type: 'triangle', vol: 0.16 }); }, pie() { tone(260, { f2: 60, dur: 0.28, type: 'square', vol: 0.09 }); tone(180, { f2: 50, at: 0.05, dur: 0.4, vol: 0.18 }); },
      hat() { run([67, 71, 74], 0.05); }, stache() { run([60, 64], 0.09, { type: 'sine' }); }, kiss() { tone(700, { f2: 1500, dur: 0.12, vol: 0.12 }); run([84, 88], 0.09, { at: 0.12 }); }, toot() { tone(130, { f2: 75, dur: 0.45, type: 'sawtooth', vol: 0.12 }); tone(95, { f2: 60, at: 0.05, dur: 0.4, type: 'square', vol: 0.05 }); }, shake() { run([79, 76, 72], 0.05); },
      stage(i) { run([[72, 76, 79], [74, 78, 81, 86], [76, 79, 84, 88], [72, 76, 79, 84, 88, 91]][i], 0.08, { dur: 0.35 }); },
      win() { run([67, 72, 76, 79, 84], 0.12, { dur: 0.5 }); }, lose() { run([67, 63, 60, 55], 0.16, { dur: 0.4 }); },
    };
  })();
  const showMute = () => { $('#btnMute').classList.toggle('muted', sfx.muted); $('#btnMute').setAttribute('aria-label', sfx.muted ? 'Unmute sound' : 'Mute sound'); };
  $('#btnMute').onclick = () => { sfx.muted = !sfx.muted; showMute(); }; showMute();

  let toastT = 0;
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), 3500); }

  // ---- talking to the server -----------------------------------------------------------
  // Throws { status, message }; status 0 means it couldn't be reached.
  async function call(method, where, { token, body, signal } = {}) {
    let r, j;
    try {
      r = await fetch(API + where, { method, signal, cache: 'no-store', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
      j = await r.json();
    } catch (e) { throw { status: signal && signal.aborted ? -1 : r && r.status < 500 ? r.status : 0, message: "Can't reach the game server. Try again in a moment." }; }
    if (!r.ok) throw { status: r.status === 502 || r.status === 503 && method === 'GET' ? 0 : r.status, message: j.error || 'Something went wrong' };
    return j;
  }
  // Your games: { code, token, seen (the last result you've looked at), vs, t }
  let saved = store.get(KEY.games, []);
  if (!Array.isArray(saved)) saved = [];
  function remember(g) { saved = [g, ...saved.filter(s => s.code !== g.code)].slice(0, 20); store.set(KEY.games, saved); }
  function forget(code) { saved = saved.filter(s => s.code !== code); store.set(KEY.games, saved); }

  // A game with a friend. Keeps asking the server what's new; onview gets each answer.
  function netGame(s) {
    let ctl = null, over = false, ver = null;
    const got = v => { if (over || ver !== null && v.ver < ver) return; ver = v.ver; if (link.onview) link.onview(v); };
    const link = {
      s, onview: null, onlost: null, ongone: null,
      get seen() { return s.seen || 0; }, set seen(n) { s.seen = n; remember(s); }, get poked() { return s.poked || 0; }, set poked(n) { s.poked = n; remember(s); },
      async start() {
        let slow = 500;
        while (!over) {
          ctl = new AbortController();
          try { const v = await call('GET', `/${s.code}${ver === null ? '' : `?since=${ver}`}`, { token: s.token, signal: ctl.signal }); if (link.onlost) link.onlost(false); slow = 500; got(v); }
          catch (e) {
            if (over) return;
            if (e.status === 404 || e.status === 403) { over = true; if (link.ongone) link.ongone(); return; }
            if (e.status === -1) continue; // told to look again at once
            if (link.onlost) link.onlost(true);
            await wait(slow); slow = Math.min(8000, slow * 1.7);
          }
        }
      },
      nudge() { if (ctl) ctl.abort(); },
      async post(what, body = {}) { got(await call('POST', `/${s.code}/${what}`, { token: s.token, body })); },
      stop() { over = true; if (ctl) ctl.abort(); },
    };
    return link;
  }
  // Practice: the same thing, played here against the computer.
  function practiceGame(name) {
    let g = R.newGame([name, 'Barn Owl'], Math.random() < 0.5 ? 0 : 1), no = 1, ver = 0, last = null, dead = false, thinking = 0, cross = 0;
    const wins = [0, 0], room = { pokes: [], dress: [{}, {}] };
    const show = () => link.onview({ code: null, ver: ++ver, no, seat: 0, names: [name, 'Barn Owl'], wins, last, pokes: room.pokes, dress: JSON.parse(JSON.stringify(room.dress)), game: R.view(g, 0) });
    const pokeBack = id => { if (!dead) { R.poke(room, 1, id); show(); } };
    const link = { practice: true, id: `practice ${Date.now()}`, seen: 0, poked: 0, onview: null, start: () => step(), nudge() {}, stop() { dead = true; clearTimeout(thinking); },
      async post(what, b) {
        if (what === 'poke') {
          R.poke(room, 0, b.what); show();
          if (b.what === 'shake') return;
          cross++; // it puts up with a few, then gives as good as it gets
          if (Math.random() < 0.3 + cross * 0.12) { const id = cross > 3 ? ['pie', 'snow', 'hat', 'stache', 'toot'][Math.floor(Math.random() * 5)] : ['poke', 'tickle', b.what][Math.floor(Math.random() * 3)]; cross = cross > 3 ? 0 : cross; setTimeout(pokeBack, 1100, id); }
          return;
        }
        if (what === 'turn') { const err = R.playTurn(g, b); if (err) throw { status: 400, message: err }; }
        else if (what === 'again' && g.over) { g = R.newGame([name, 'Barn Owl'], R.other(g.first)); no++; }
        step();
      } };
    function step() {
      if (dead) return;
      if (g.over && (!last || last.no !== no)) { if (g.over.winner !== null) wins[g.over.winner]++; last = { no, winner: g.over.winner, why: g.over.why, light: g.players.map(p => p.light), round: g.round }; }
      show();
      if (!g.over && g.seat === 1) thinking = setTimeout(() => {
        if (dead) return;
        const t = R.botTurn(g, 1, Math.random, { taps: 0.85, stars: 0.5 });
        if (Math.random() < 0.2) t.say = Math.floor(Math.random() * R.SAYS.length);
        R.playTurn(g, t); step();
      }, 2600);
    }
    return link;
  }

  // ---- the game on screen ------------------------------------------------------------------
  let link = null, view = null, cur = null; // cur: view.game with this turn's taps and buys tried out on it
  let phase = 'watch', turn = null;         // turn: { key, taps, done, buys, say } so a reload picks up where it was
  let sending = false, lost = false, played = '';
  const me = () => view.seat, them = () => 1 - view.seat;
  const myTurn = () => view && view.game && !view.game.over && view.game.seat === me();

  function setPhase(p) {
    phase = p;
    for (const [k, id] of [['watch', '#pWatch'], ['tap', '#pTap'], ['shop', '#pShop'], ['over', '#pOver']]) $(id).classList.toggle('on', k === p);
    if (p !== 'shop') closeSays();
  }
  const keyOf = v => `${v.code || link.id} ${v.no} ${v.game.turn}`;
  function open(l) {
    close();
    link = l;
    l.onview = onView;
    l.onlost = x => { lost = x; if (view) note(); setText($('#waitNote'), x ? 'Looking for the game server…' : 'Waiting for them to join…'); };
    l.ongone = () => { forget(l.s.code); showHome(); err('That game is gone.'); };
    if (l.s) history.replaceState(null, '', `#${l.s.code}`);
    l.start();
  }
  function close() {
    if (link) link.stop();
    link = view = cur = turn = null; sending = lost = false; played = '';
    says.forEach(s => s.classList.add('hidden')); fx.length = 0; owed = {}; pokeQ.length = 0; freshScene();
    document.title = 'Hoot for Hoot';
  }
  function onView(v) {
    const old = view, first = !old;
    if (old && old.ver === v.ver) return;
    if (v.game && v.game.v > R.VERSION) { // the rules have changed since this page was loaded
      if (!sessionStorage.getItem('hootforhoot.new')) { sessionStorage.setItem('hootforhoot.new', '1'); location.reload(); }
      return;
    }
    view = v; lost = false;
    if (!v.game) { showWait(v.code); return; }
    if (link.s && link.s.vs !== v.names[them()]) { link.s.vs = v.names[them()]; remember(link.s); }
    $('#home').classList.add('hidden');
    newPokes(v, first);
    // the result stays up until you've seen it, even if they've already started another
    if (v.last && v.last.no > link.seen) { showOver(); return; }
    if (old && old.game && keyOf(old) === keyOf(v) && old.game.over === v.game.over) return;
    begin(first);
  }
  function begin(quiet) {
    const g = view.game;
    cur = clone(g);
    if (myTurn()) {
      const t = store.get(KEY.turn, null);
      turn = t && t.key === keyOf(view) ? t : { key: keyOf(view), taps: 0, stars: 0, done: false, buys: [], say: null };
      if (turn.done) { redo(); setPhase('shop'); }
      else setPhase('watch');
      if (!quiet) sfx.yourTurn();
    } else { turn = null; setPhase('watch'); }
    render();
    if (played !== keyOf(view)) { played = keyOf(view); playBack(quiet); }
  }

  const ICON = { cat: '🐈‍⬛', fog: '☁️', raccoon: '🦝', cow: '🐄', banana: '🍌', song: '💘', cloud: '🌧️', scare: '🎃', mirror: '🪞', nest: '🪺', choir: '🎶', wind: '🌬️', again: '📣', sale: '🏷️' };
  // ---- what happened, in words ----------------------------------------------------------
  const count = (n, i) => n === 1 ? (i.id === 'horned' || i.id === 'night' ? `a ${i.name.toLowerCase()}` : i.id === 'owlet' ? 'an owlet' : `a ${i.name.toLowerCase()}`) : `${n} ${i.plural || `${i.name.toLowerCase()}s`}`;
  const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
  const cap = t => t[0].toUpperCase() + t.slice(1);
  // What a trick did, told to you: mine is whether it worked out for you.
  const TOLD = {
    cat: (mine) => mine ? 'Half their flock is hiding from your barn cat.' : 'A barn cat got in! Half your flock hid.',
    fog: (mine) => mine ? 'Thick fog rolled over their farm.' : 'Thick fog! Your owl has half its breath.',
    raccoon: (mine, l) => mine ? `Your raccoon made off with ${fmt(l.n)} hoots.` : `A raccoon made off with ${fmt(l.n)} of your hoots!`,
    cow: (mine, l) => mine ? `Your cow kicked ${fmt(l.n)} hoots out of their moon.` : `A cow kicked ${fmt(l.n)} hoots out of your moon!`,
    banana: (mine) => mine ? 'Their owl slipped on your banana peel.' : 'Banana peel! Your owl is sliding about.',
    song: (mine, l) => !l.n ? 'The love song fell on deaf ears.' : mine ? `Your love song won over ${count(l.n, R.ITEM[l.owl])}.` : `A love song lured away ${count(l.n, R.ITEM[l.owl])}!`,
    cloud: (mine) => mine ? 'Your rain cloud is over their moon.' : 'A rain cloud is over your moon. Only half as many hoots will get there.',
  };
  const HELPED = { nest: n => `hatched ${fmt(n)} owlets`, choir: n => `had the choir sing up ${fmt(n)} hoots`, wind: () => 'caught a tail wind', again: n => `got ${fmt(n)} hoots back from the echo`, sale: () => 'went to a barn sale' };
  // [icon, words, good or bad for you]
  function story(log, seat) {
    const out = [], mine = seat === me(), who = mine ? 'You' : view.names[them()];
    const bought = {}, did = [];
    for (const l of log) if (l.what === 'buy') bought[l.id] = (bought[l.id] || 0) + 1;
    const taps = log.find(l => l.what === 'taps'), light = log.filter(l => l.what === 'light').reduce((a, l) => a + l.n, 0);
    if (taps) did.push(`tapped up ${fmt(taps.got)} hoots`);
    if (Object.keys(bought).length) did.push(`got ${list(R.ITEMS.filter(i => bought[i.id]).map(i => count(bought[i.id], i)))}`);
    if (light) did.push(`sent ${fmt(light)} to ${mine ? 'your' : 'their'} moon`);
    if (did.length) out.push(['🦉', `${who} ${list(did)}.`]);
    const gift = log.filter(l => l.what === 'gift').reduce((a, l) => a + l.n, 0);
    if (gift) out.push(['🎁', `${mine ? 'Your' : 'Their'} moon said thank you with ${fmt(gift)} hoots.`]);
    for (const l of log) {
      const c = R.CARD[l.id], n = c && c.name.toLowerCase();
      if (l.what === 'sneaky') out.push(['🤫', `${who} did something sneaky.`]);
      if (l.what === 'card') out.push([ICON[l.id], c.kind === 'guard' ? `Your ${n} is waiting for them.` : `${who} ${HELPED[l.id](l.n)}.`]);
      if (l.what === 'foiled') out.push(['🎃', mine ? `Their scarecrow stopped your ${n}!` : `Your scarecrow stopped their ${n}!`, mine ? 'bad' : 'good']);
      if (l.what === 'trick') { const good = l.by === me(); out.push([l.back ? '🪞' : ICON[l.id], `${l.back ? `${good ? 'Your' : 'Their'} mirror sent it back! ` : ''}${TOLD[l.id](good, l)}`, good ? 'good' : 'bad']); }
    }
    return out;
  }
  function render() {
    if (!view || !view.game) return;
    const g = cur, p = g.players[me()], q = g.players[them()];
    setText($('#round'), `Round ${g.round}`);
    setText($('#nameMe'), p.name); setText($('#nameThem'), q.name);
    setText($('#lightMe'), `${fmt(p.light)} / ${fmt(R.GOAL)}`); setText($('#lightThem'), `${fmt(q.light)} / ${fmt(R.GOAL)}`);
    document.title = myTurn() && phase !== 'over' ? '● Your turn · Hoot for Hoot' : 'Hoot for Hoot';
    if (phase === 'watch') {
      const mine = myTurn(), last = g.log.filter(l => l.turn === g.turn - 1 && l.what !== 'say' && l.what !== 'flock');
      const rows = story(last, last.length ? last[0].seat : them());
      if (g.turn === 1) rows.push(['🦉', mine ? 'You go first.' : `${q.name} goes first.`]);
      if (mine && R.GOAL <= q.light && g.seat !== g.first) rows.push(['🌕', `Their moon is full. This is your last go: get past ${fmt(q.light)}!`, 'bad']);
      setText($('#watchTitle'), mine ? 'Your turn' : `${q.name}'s turn`);
      const sky = R.SKY[g.sky], next = R.SKY[g.next];
      setText($('#skyNow'), `${sky.icon}\u00a0 ${sky.name}${sky.id === 'clear' ? '.' : `: ${sky.short}.`}`);
      setText($('#skyNext'), g.round < R.MAX_ROUNDS ? `Next round: ${next.name.toLowerCase()}.` : 'This is the last round.');
      $('#watchList').replaceChildren(...rows.map(([i, t, c]) => { const li = document.createElement('li'); li.dataset.i = i; li.textContent = t; if (c) li.className = c; return li; }));
      setText($('#cmpYou'), p.name); setText($('#cmpThem'), q.name);
      setText($('#flockYou'), fmt(R.flockHoots(p))); setText($('#flockThem'), fmt(R.flockHoots(q)));
      setText($('#saveYou'), fmt(p.hoots)); setText($('#saveThem'), fmt(q.hoots));
      $('#btnGo').style.visibility = mine ? '' : 'hidden';
      note();
    }
    if (phase === 'shop') renderShop();
  }
  function note() {
    const t = lost ? 'Looking for the game server…' : myTurn() ? '' : link && link.practice ? 'The Barn Owl is thinking…' : 'You can close this and come back later.';
    setText($('#watchNote'), t);
  }

  // ---- your turn: tapping ------------------------------------------------------------------
  let tapEnd = 0, tapHold = 0;
  function startTaps() {
    if (!myTurn() || turn.done) return;
    setPhase('tap'); tapEnd = 0; stars2 = [];
    const p = view.game.players[me()];
    setText($('#tapTitle'), p.slip ? 'Catch your owl!' : 'Tap the owl!');
    setText($('#tapNote'), p.fog ? 'The fog has taken half its breath.' : `${R.TAP_SECS} seconds, from your first tap.`);
    showTaps();
  }
  const power = () => R.tapPower(view.game, me());
  function showTaps() {
    const p = view.game.players[me()], max = R.breath(p);
    setText($('#tapGot'), fmt(Math.floor((turn.taps + (turn.stars || 0) * R.STAR) * power())));
    $('#breath').style.transform = `scaleX(${Math.max(0, 1 - turn.taps / R.BREATH - (R.BREATH - max) / R.BREATH)})`;
  }
  let stars2 = []; // the shooting stars of this turn: { at, secs, x0, y0, x1, y1, r, got }
  function startClock(now) {
    tapEnd = now + R.TAP_SECS * 1000;
    const n = R.starsOf(view.game), many = n > 2;
    for (let i = turn.stars || 0; i < n; i++) {
      const left = Math.random() < 0.5, y = scene.h * (0.12 + Math.random() * 0.2);
      stars2.push({ at: now + (many ? 300 + i * 620 : 900 + i * 2100 + Math.random() * 500), secs: many ? 1.7 : 1.5, x0: left ? -20 : scene.w + 20, x1: left ? scene.w + 20 : -20, y0: y, y1: y + scene.h * (0.1 + Math.random() * 0.18), got: false });
    }
  }
  const starAt = (s, now) => { const u = (now - s.at) / 1000 / s.secs; return s.got || u < 0 || u > 1 ? null : [s.x0 + (s.x1 - s.x0) * u, s.y0 + (s.y1 - s.y0) * u * u]; };
  // where: 'scene' for a tap on the picture, otherwise the panel or a key
  function tapOnce(x, y, where = '') {
    if (phase !== 'tap' || turn.done || sending) return;
    const p = view.game.players[me()], max = R.breath(p), now = performance.now();
    if (tapEnd && now > tapEnd) return;
    if (where === 'scene') for (const s of stars2) {
      const at = starAt(s, now);
      if (!at || Math.hypot(at[0] - x, at[1] - y) > 40) continue;
      s.got = true; turn.stars = (turn.stars || 0) + 1; store.set(KEY.turn, turn);
      sfx.star(); burst(at[0], at[1], '#fef08a', 22); floatText(at[0], at[1], `+${fmt(R.STAR * power())}`, '#fef08a', 26); showTaps();
      return;
    }
    if (p.slip) { // it only counts if you hit the owl; with a key, when it slides past the middle
      const b = scene.big[0], hit = where === 'scene' ? Math.hypot(b.x - x, b.y - y) < b.r * 1.5 : where === 'key' && Math.abs(b.x - scene.w / 2) < scene.w * 0.13;
      if (!hit) return;
    }
    if (!tapEnd) startClock(now);
    if (turn.taps >= max) return;
    turn.taps++;
    scene.pulse = 1; sfx.hoot(turn.taps / max);
    floatText(x, y, `+${power() % 1 ? power().toFixed(1) : power()}`, '#fde047');
    store.set(KEY.turn, turn);
    showTaps();
    if (turn.taps >= max) doneTaps();
  }
  function doneTaps() {
    if (turn.done) return;
    turn.done = true; store.set(KEY.turn, turn);
    const p = view.game.players[me()];
    setText($('#tapTitle'), turn.taps >= R.breath(p) ? 'Out of breath!' : "Time's up!");
    setText($('#tapNote'), '');
    const t = turn; // (not view, which changes with every poke)
    setTimeout(() => { if (turn !== t || phase !== 'tap') return; redo(); setPhase('shop'); render(); }, 900);
  }
  function updateTaps() {
    if (phase !== 'tap' || !tapEnd || turn.done) return;
    const left = Math.max(0, tapEnd - performance.now());
    setText($('#tapNote'), `${Math.ceil(left / 1000)} second${Math.ceil(left / 1000) === 1 ? '' : 's'} left`);
    if (!left) doneTaps();
  }
  const tapAt = ev => { const r = canvas.getBoundingClientRect(); return ev.target.closest('#scene') ? [ev.clientX - r.left, ev.clientY - r.top] : [scene.ox + (Math.random() - 0.5) * 50, scene.oy - 20]; };
  for (const id of ['#scene', '#pTap']) $(id).addEventListener('pointerdown', ev => { if (phase !== 'tap' || ev.button) return; ev.preventDefault(); tapOnce(...tapAt(ev), id === '#scene' ? 'scene' : 'panel'); });
  addEventListener('keydown', ev => {
    if (ev.repeat || ev.metaKey || ev.ctrlKey || ev.altKey || !$('#home').classList.contains('hidden')) return;
    if (ev.key === 'm' || ev.key === 'M') { $('#btnMute').click(); return; }
    if ((ev.key === ' ' || ev.key === 'Enter') && phase === 'tap') { ev.preventDefault(); tapOnce(scene.ox + (Math.random() - 0.5) * 50, scene.oy - 20, 'key'); }
  });
  // two-finger taps mustn't zoom the page
  document.addEventListener('gesturestart', ev => ev.preventDefault());

  // ---- your turn: the shop --------------------------------------------------------------------
  // Everything is only tried out on `cur`, and Undo starts over without the last one.
  function redo() {
    cur = clone(view.game);
    R.tap(cur, turn.taps, turn.stars);
    const ok = [];
    for (const id of turn.buys) if (R.buy(cur, id)) ok.push(id);
    turn.buys = ok; store.set(KEY.turn, turn);
  }
  const cells = {};
  for (const it of R.ITEMS) {
    const b = document.createElement('button');
    b.className = `item ${it.kind}`;
    b.innerHTML = '<canvas></canvas><b></b><span></span><em></em><i></i>';
    b.querySelector('b').textContent = it.name;
    b.onclick = () => buy(it.id);
    $('#shop').appendChild(b); cells[it.id] = b;
  }
  function buy(id) {
    if (phase !== 'shop' || sending || !R.buy(cur, id)) return;
    turn.buys.push(id); store.set(KEY.turn, turn);
    const f = farm(true), card = id.startsWith('card:') && R.CARD[id.slice(5)];
    if (id.startsWith('light:')) { haul(true, Number(id.slice(6))); const l = cur.log[cur.log.length - 1]; if (l.what === 'gift') setTimeout(present, 1500, true, l.n); }
    else if (card && card.kind === 'help') { sfx.buy(); helped(card.id, true, cur.log[cur.log.length - 1].n); }
    else { sfx.buy(); burst(f.x + (Math.random() - 0.5) * f.w * 0.5, f.ground, card ? '#fda4af' : '#fde68a'); }
    render();
  }
  $('#btnUndo').onclick = () => { if (sending || !turn || !turn.buys.length) return; turn.buys.pop(); sfx.undo(); redo(); render(); };
  const sendable = part => Math.floor(Math.min(cur.players[me()].hoots, R.carry(cur, me())) * part);
  for (const b of document.querySelectorAll('.moonrow button')) b.onclick = () => { const n = sendable(b.dataset.part); if (n > 0) buy(`light:${n}`); };
  // The hand: three places, so nothing moves when you play one. Tap it again to take it back.
  const slots = [0, 1, 2].map(i => {
    const b = document.createElement('button');
    b.className = 'card3'; b.innerHTML = '<i aria-hidden="true"></i><b></b><span></span>';
    b.onclick = () => {
      if (phase !== 'shop' || sending) return;
      const id = `card:${b.dataset.id}`, at = turn.buys.indexOf(id);
      if (at < 0) { buy(id); return; }
      turn.buys.splice(at, 1); sfx.undo(); redo(); render();
    };
    $('#hand').appendChild(b); return b;
  });
  // What a card does, with the real number where there is one.
  function effect(id) {
    const p = cur.players[me()], q = cur.players[them()];
    if (id === 'cat') return `scares off ${fmt(R.flockHoots(q) / 2)} hoots`;
    if (id === 'raccoon') return `steals ${fmt(Math.ceil(q.hoots / 2))} hoots`;
    if (id === 'cow') return `kicks ${fmt(R.cowKick(q))} out of their moon`;
    if (id === 'song') { const [o, n] = R.lured(q); return `wins over ${count(n, R.ITEM[o])}`; }
    if (id === 'nest') return `${R.nestSize(cur)} free owlets`;
    if (id === 'choir') return `${fmt(Math.ceil(R.flockHoots(p) / 2))} more hoots`;
    if (id === 'again') return `${fmt(Math.ceil(p.tapped / 2))} more hoots`;
    return R.CARD[id].short;
  }
  function renderShop() {
    const p = cur.players[me()];
    setText($('#hoots'), fmt(p.hoots));
    for (const it of R.ITEMS) {
      const b = cells[it.id], why = R.blocked(cur, me(), it.id), off = !R.canBuy(cur, me(), it.id) || sending;
      b.classList.toggle('no', off);
      b.setAttribute('aria-disabled', off);
      setText(b.querySelector('span'), why || it.short);
      setText(b.querySelector('em'), why ? '' : fmt(R.price(cur, me(), it.id)));
      const n = p[it.id];
      const i = b.querySelector('i'); setText(i, n ? `${n}` : ''); i.style.display = n ? '' : 'none';
    }
    const left = R.cardsLeft(cur), hand = view.game.players[me()].hand;
    setText($('#handNote'), left > 1 ? 'Play two cards tonight' : left && !turn.buys.some(b => b.startsWith('card:')) ? 'Play a card, or none and get three new ones' : left ? 'One more card' : 'Your cards');
    slots.forEach((b, i) => {
      const id = hand[i], on = turn.buys.includes(`card:${id}`), why = on ? null : R.noPlay(cur, me(), id), kind = R.CARD[id].kind;
      b.dataset.id = id; b.className = `card3 ${kind}${on ? ' picked' : why || sending ? ' no' : ''}`;
      b.setAttribute('aria-disabled', !on && !!why || sending); b.setAttribute('aria-pressed', on);
      setText(b.querySelector('i'), ICON[id]); setText(b.querySelector('b'), R.CARD[id].name);
      setText(b.querySelector('span'), on ? (kind === 'trick' ? 'goes when you end your turn' : kind === 'guard' ? 'on guard' : 'played') : why && left ? why : why ? R.CARD[id].short : effect(id));
    });
    setText($('#carry'), `Owls can carry ${fmt(R.carry(cur, me()))} to your moon`);
    for (const b of document.querySelectorAll('.moonrow button')) b.disabled = sending || sendable(b.dataset.part) < 1;
    $('#btnUndo').disabled = sending || !turn.buys.length;
    $('#btnEnd').disabled = sending;
    setText($('#btnEnd'), sending ? (lost ? 'Looking for the server…' : 'Sending…') : p.hoots ? `End turn, save ${fmt(p.hoots)}` : 'End turn');
    setText($('#btnSay'), turn.say === null ? '💬' : [...R.SAYS[turn.say]][0]);
  }
  const closeSays = () => { $('#says').classList.add('hidden'); $('#btnSay').setAttribute('aria-expanded', 'false'); };
  R.SAYS.forEach((t, i) => {
    const b = document.createElement('button'); b.textContent = t;
    b.onclick = () => { turn.say = turn.say === i ? null : i; store.set(KEY.turn, turn); closeSays(); render(); };
    $('#says').appendChild(b);
  });
  $('#btnSay').onclick = () => {
    const on = $('#says').classList.toggle('hidden');
    $('#btnSay').setAttribute('aria-expanded', String(!on));
    [...$('#says').children].forEach((b, i) => b.classList.toggle('on', turn && turn.say === i));
  };
  document.addEventListener('pointerdown', ev => { if (!ev.target.closest('#says, #btnSay')) closeSays(); });
  $('#btnGo').onclick = startTaps;
  $('#btnEnd').onclick = async () => {
    if (sending || phase !== 'shop') return;
    const l = link, body = { no: view.no, turn: view.game.turn, taps: turn.taps, stars: turn.stars || 0, buys: turn.buys, say: turn.say === null ? undefined : turn.say };
    sending = true; render();
    let slow = 600;
    for (;;) {
      try { await l.post('turn', body); if (l === link) { sending = false; if (!myTurn()) store.set(KEY.turn, null); } return; }
      catch (e) {
        if (l !== link) return;
        if (e.status === 0 || e.status === 429) { lost = e.status === 0; render(); await wait(slow); slow = Math.min(8000, slow * 1.7); if (l !== link) return; continue; }
        sending = false; toast(e.message); // shouldn't happen: put the turn back as it was
        turn.buys = []; redo(); render(); l.nudge(); return;
      }
    }
  };

  // ---- the end ----------------------------------------------------------------------------------
  function showOver() {
    const r = view.last, won = r.winner === me(), who = view.names[them()];
    cur = clone(view.game); turn = null; sending = false;
    setPhase('over'); render();
    setText($('#overTitle'), r.winner === null ? "It's a tie!" : won ? 'You win!' : `${who} wins!`);
    const score = `${fmt(r.light[me()])} to ${fmt(r.light[them()])}`;
    setText($('#overText'), r.why === 'gaveup' ? (won ? `${who} gave up.` : 'You gave up.') : r.why === 'moon' ? `${r.winner === null ? 'Both moons are full' : won ? 'Your moon is full' : 'Their moon is full'}: ${score} after ${r.round} rounds.` : `${r.round} rounds are up: ${score}.`);
    setText($('#overWins'), `Games won: you ${view.wins[me()]}, ${who} ${view.wins[them()]}`);
    document.title = 'Hoot for Hoot';
    scene.won = r.winner === null ? null : won ? 0 : 1;
    const l = link;
    if (r.winner !== null) for (let i = 0; i < 14; i++) setTimeout(() => { if (link === l && phase === 'over') firework(scene.w * ((won ? 0.02 : 0.52) + Math.random() * 0.46), scene.h * (0.12 + Math.random() * 0.4)); }, i * 420);
    if (won) sfx.win(); else sfx.lose();
  }
  $('#btnAgain').onclick = async () => {
    const l = link, no = view.last.no;
    $('#btnAgain').disabled = true;
    try { if (view.game.over) await l.post('again'); if (l === link) { l.seen = no; if (!view.game.over) { freshScene(); begin(true); } } }
    catch (e) { if (l === link) toast(e.message); }
    $('#btnAgain').disabled = false;
  };
  $('#btnLeave').onclick = () => { if (view && view.last && link) link.seen = view.last.no; showHome(); };

  // ---- the front page ------------------------------------------------------------------------------
  let invite = null; // a code from a link
  const err = t => setText($('#homeErr'), t || '');
  function card(id) { $('#home').classList.remove('hidden'); $('#cHome').classList.toggle('hidden', id !== 'cHome'); $('#cWait').classList.toggle('hidden', id !== 'cWait'); }
  function showHome() {
    close(); invite = null; err('');
    history.replaceState(null, '', location.pathname);
    setText($('#round'), '');
    card('cHome'); homeText();
    listGames();
  }
  function homeText() {
    setText($('#homeText'), invite ? "A friend wants to play! Tell them who you are and you're in." : 'Two owls, two farms, one valley. Take turns with a friend. First to fill their moon wins.');
    setText($('#btnNew'), invite ? 'Play' : 'Start a game with a friend');
    $('#joinForm').classList.toggle('hidden', !!invite); $('#btnPractice').classList.toggle('hidden', !!invite);
    if (invite) $('#mine').classList.add('hidden');
  }
  const LISTED = 4;
  async function listGames() {
    const ul = $('#mineList');
    ul.replaceChildren(); $('#mine').classList.add('hidden');
    const rows = await Promise.all(saved.slice(0, 12).map(async s => {
      try { return { s, v: await call('GET', `/${s.code}`, { token: s.token }) }; }
      catch (e) { if (e.status === 404 || e.status === 403) { forget(s.code); return null; } return { s, v: null }; }
    }));
    if (link || invite) return;
    const state = ({ s, v }) => !v ? [3, 'offline'] : !v.game ? [2, `waiting · ${s.code}`] : v.last && v.last.no > (s.seen || 0) ? [0, 'finished'] : v.game.over ? [4, 'finished'] : v.game.seat === v.seat ? [0, 'your turn'] : [1, 'their turn'];
    const all = rows.filter(Boolean).map(r => ({ ...r, st: state(r) })).sort((a, b) => a.st[0] - b.st[0]).slice(0, LISTED);
    ul.replaceChildren(...all.map(({ s, v, st }) => {
      const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('b'), t = document.createElement('span');
      n.textContent = v && v.game ? v.names[1 - v.seat] : s.vs || 'A new game'; t.textContent = st[1];
      if (st[0] === 0) li.className = 'go';
      b.append(n, t); b.onclick = () => open(netGame(s));
      const x = document.createElement('button'), on = v && v.game && !v.game.over;
      x.className = 'x'; x.textContent = '×'; x.setAttribute('aria-label', `${on ? 'Give up' : 'Remove'} the game with ${n.textContent}`);
      x.onclick = async () => {
        if (on && !confirm(`Give up your game with ${n.textContent}? They'll win it.`)) return;
        try { if (v && !(v.game && v.game.over)) await call('POST', `/${s.code}/quit`, { token: s.token, body: {} }); }
        catch (e) { if (e.status !== 404) { err(e.message); return; } }
        forget(s.code); listGames();
      };
      li.append(b, x); return li;
    }));
    $('#mine').classList.toggle('hidden', !all.length);
  }
  const OWLS = ['Hazel', 'Pip', 'Juniper', 'Biscuit', 'Maple', 'Fern', 'Waffles', 'Tawny'];
  $('#name').value = store.get(KEY.name, '') || OWLS[Math.floor(Math.random() * OWLS.length)];
  const myName = () => { const n = $('#name').value.trim(); if (n) store.set(KEY.name, n); return n; };
  let busy = false;
  async function sit(where) { // start (where is '') or join ('/CODE/join')
    if (busy) return;
    busy = true; err('');
    try { const r = await call('POST', where, { body: { name: myName() } }), s = { code: r.view.code, token: r.token, seen: 0, vs: null, t: Date.now() }; remember(s); invite = null; open(netGame(s)); }
    catch (e) { err(e.status === 409 && where ? 'That game already has two owls. If one of them is you, open it in the browser you joined with.' : e.status === 404 ? 'No game has that code.' : e.message); }
    busy = false;
  }
  $('#btnNew').onclick = () => sit(invite ? `/${invite}/join` : '');
  $('#joinForm').onsubmit = ev => {
    ev.preventDefault(); const c = $('#code').value.trim().toUpperCase(); $('#code').blur();
    if (!/^[A-Z]{5}$/.test(c)) { err('Codes are five letters.'); return; }
    const mine = saved.find(s => s.code === c);
    $('#code').value = '';
    if (mine) open(netGame(mine)); else sit(`/${c}/join`);
  };
  $('#name').onkeydown = ev => { if (ev.key === 'Enter') ev.target.blur(); };
  $('#btnPractice').onclick = () => open(practiceGame(myName() || 'You'));
  function showWait(code) { card('cWait'); setText($('#bigCode'), code); }
  $('#btnShare').onclick = async () => {
    const url = `${location.origin}${location.pathname}#${view.code}`, text = `Play Hoot for Hoot with me! Code ${view.code}`;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'Hoot for Hoot', text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); toast('Link copied. Paste it to your friend.'); } catch (e) { prompt('Send your friend this link:', url); }
  };
  $('#btnBack').onclick = showHome;
  $('#btnCancel').onclick = async () => { const s = link.s; try { await call('POST', `/${s.code}/quit`, { token: s.token, body: {} }); forget(s.code); showHome(); } catch (e) { if (e.status === 404) { forget(s.code); showHome(); } else toast(e.message); } };
  $('#btnGames').onclick = () => {
    if (link && link.practice && view.game && !view.game.over && !confirm('Leave this practice game? It will end.')) return;
    showHome();
  };
  window.ogBusy = () => link && link.practice && view && view.game && !view.game.over ? 'Leave this practice game? It will end.' : false;
  document.addEventListener('visibilitychange', () => { if (!document.hidden && link) link.nudge(); });
  addEventListener('online', () => { if (link) link.nudge(); });
  function fromHash() {
    const c = location.hash.slice(1).toUpperCase();
    if (!/^[A-Z]{5}$/.test(c)) { showHome(); return; }
    if (link && link.s && link.s.code === c) return;
    const mine = saved.find(s => s.code === c);
    if (mine) { open(netGame(mine)); return; }
    close(); invite = c; card('cHome'); homeText(); err('');
  }
  addEventListener('hashchange', fromHash);

  // ---- the scene ---------------------------------------------------------------------------------------
  const canvas = $('#view'), ctx = canvas.getContext('2d');
  const scene = { w: 0, h: 0, t: 0, pulse: 0, zoom: 0, ox: 0, oy: 0, light: [0, 0], big: [{ x: 0, y: 0, r: 20 }, { x: 0, y: 0, r: 20 }], look: null };
  // [yours, theirs]: what each moon and big owl is in the middle of doing
  function freshScene() { scene.fresh = true; scene.won = null; scene.sky = null; scene.hold = [0, 0]; scene.moon = [0, 1].map(() => ({ swell: 0, gulp: 0, dizzy: 0, giggle: 0, hop: 0, win: 0 })); scene.react = [null, null]; scene.worn = {}; }
  freshScene();
  const fx = [], says = [$('#sayMe'), $('#sayThem')];
  let stars = [];
  function resize() {
    const r = canvas.getBoundingClientRect(), d = Math.min(3, window.devicePixelRatio || 1);
    scene.w = r.width; scene.h = r.height; canvas.width = Math.round(r.width * d); canvas.height = Math.round(r.height * d); ctx.setTransform(d, 0, 0, d, 0, 0);
    let s = 9; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
    stars = Array.from({ length: Math.round(scene.w * scene.h / 3500) }, () => [rnd() * scene.w, rnd() * scene.h * 0.65, 0.4 + rnd(), rnd() * 6]);
  }
  new ResizeObserver(resize).observe(canvas); resize();
  const rnd = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  const crowd = (n, first, max) => n <= first ? n : Math.min(max, Math.round(first + Math.pow(n - first, 0.6)));
  // Where each farm is. mine: yours, on the left.
  function farm(mine) {
    const { w, h } = scene, r = Math.max(20, Math.min(w * 0.085, h * 0.12)), x = w * (mine ? 0.25 : 0.75), ground = h * 0.78;
    const owlY = ground - r * 1.55, top = owlY - r * 1.45, moonR = Math.max(9, Math.min(r * 1.15, (top - 28) / 2 - 4)); // between the names and the owl's ears
    return { x, w: w * 0.44, r, ground, owlY, moonX: x, moonY: (28 + top) / 2, moonR };
  }
  function floatText(x, y, t, color, size = 20) { fx.push({ k: 'text', x, y, t, color, size, life: 0.9, max: 0.9 }); }
  function burst(x, y, color, n = 14) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = 40 + Math.random() * 90; fx.push({ k: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, color, life: 0.6, max: 0.6 }); } }
  function firework(x, y) { const c = ['#fde047', '#5eead4', '#f9a8d4', '#a5b4fc', '#fdba74'][Math.floor(Math.random() * 5)]; burst(x, y, c, 30); fx.push({ k: 'ring', x, y, r: 46, color: c, life: 0.5, max: 0.5 }); }
  const emo = (ch, x, y, o = {}) => fx.push({ k: 'emo', ch, x, y, vx: 0, vy: 0, g: 0, size: 24, spin: 0, wait: 0, life: 1.4, ...o, max: o.life || 1.4 });
  const spread = n => (Math.random() - 0.5) * n;
  // Owls fly the hoots up, the moon swallows them one by one, and then it shines brighter.
  function haul(mine, n) {
    const f = farm(mine), k = Math.max(3, Math.min(9, 2 + Math.round(n / 25))), i = mine ? 0 : 1, p = (cur || demo).players[mine ? me() : them()];
    scene.hold[i] = scene.t + 0.8;
    for (let j = 0; j < k; j++) fx.push({ k: 'haul', side: i, j, owl: p.night + p.horned > j, x0: f.x + spread(f.w * 0.8), y0: f.ground + 4, wait: j * 0.13, life: 1.7, max: 1.7 });
    setTimeout(() => { if (scene.moon[i].swell > 0) floatText(f.moonX, f.moonY + 6, `+${fmt(n)}`, '#fff7cc', 24); }, 700 + k * 130);
  }
  function present(mine, n) { const f = farm(mine); emo('🎁', f.moonX, f.moonY + f.moonR, { vy: 40, g: 260, size: 34, spin: 1, life: 0.75 }); setTimeout(() => { burst(f.moonX, f.ground, '#fde047', 24); floatText(f.moonX, f.ground - 8, `+${fmt(n)}`, mine ? '#fde047' : '#5eead4', 26); sfx.star(); }, 750); }
  // Someone's trick crosses the valley. from: true when it's yours. how: 'foiled', 'back' or ''.
  const WALKS = ['cat', 'raccoon'], sideOf = mine => mine ? 0 : 1;
  function sneak(id, from, how, l = {}) {
    const e = { k: 'trick', id, from, how, l, life: 3, max: 3, hit: false }; fx.push(e);
    sfx[id]();
    if (how) setTimeout(() => how === 'back' ? sfx.clang() : sfx.foiled(), 1250);
  }
  function landed(e) { // it got there: act it out on whoever it hit
    const on = e.how === 'back' ? e.from : !e.from, f = farm(on), i = sideOf(on), l = e.l, B = scene.big[i];
    if (e.id === 'cow') { scene.moon[i].dizzy = 3; scene.moon[i].hop = 1; burst(f.moonX, f.moonY, '#fef08a', 26); if (l.n) floatText(f.moonX, f.moonY - 4, `−${fmt(l.n)}`, '#fda4af', 24); }
    if (e.id === 'banana') { react(i, 'spin', 1.4); sfx.banana(); }
    if (e.id === 'cat') for (let j = 0; j < 8; j++) emo('🪶', f.x + spread(f.w * 0.8), f.ground, { vx: spread(80), vy: -60 - Math.random() * 60, g: 90, size: 16, spin: spread(6) });
    if (e.id === 'raccoon' && l.n) floatText(f.x, f.ground - 6, `−${fmt(l.n)}`, '#fda4af', 24);
    if (e.id === 'song') { for (let j = 0; j < 7; j++) emo('❤️', B.x + spread(B.r * 2), B.y + spread(B.r), { vy: -40, vx: spread(40), size: 18, wait: j * 0.08 }); if (l.n) for (let j = 0; j < l.n; j++) fx.push({ k: 'elope', side: i, id: l.owl, life: 1.6, max: 1.6, wait: 0.2 + j * 0.25 }); }
    if (e.id === 'cloud') scene.moon[i].giggle = 0.6;
  }
  // A card that helps whoever played it.
  function helped(id, mine, n) {
    const f = farm(mine), i = sideOf(mine), B = scene.big[i];
    if (id === 'nest') for (let j = 0; j < Math.min(8, n); j++) emo('🐣', f.x + (j - (Math.min(8, n) - 1) / 2) * 26, f.ground + 14, { vy: -110, g: 240, wait: j * 0.12, size: 26, life: 1 });
    if (id === 'choir') { for (let j = 0; j < 12; j++) { emo(j % 2 ? '🎵' : '🎶', f.x + spread(f.w * 0.9), f.ground, { vy: -70 - Math.random() * 40, vx: spread(20), wait: j * 0.09, size: 22 }); } sfx.song(); }
    if (id === 'wind') for (let j = 0; j < 12; j++) fx.push({ k: 'gust', x: f.x - f.w * 0.5, y: f.moonY + (f.ground - f.moonY) * (j / 12), wait: Math.random() * 0.6, life: 0.8, max: 0.8, w: f.w });
    if (id === 'again') for (let j = 0; j < 4; j++) fx.push({ k: 'ring', x: B.x, y: B.y, r: B.r * 3.4, color: '#fde047', wait: j * 0.18, life: 0.9, max: 0.9 });
    if (id === 'sale') for (let j = 0; j < 7; j++) emo('🏷️', f.x + spread(f.w * 0.8), f.moonY, { vy: 60, vx: spread(40), spin: spread(3), wait: j * 0.07, size: 24 });
    if (n && id !== 'nest') floatText(f.x, f.ground - 10, `+${fmt(n)}`, mine ? '#fde047' : '#5eead4', 24);
  }

  // ---- pokes: just for fun, any time ----
  let owed = {}; // ones you've already seen because you did them
  const pokeQ = [], react = (i, k, secs) => { scene.react[i] = { k, life: secs, max: secs }; };
  const WORDS = { poke: ['Boop!', 'Hey!', 'Oi!'], tickle: ['Hee hee!', 'Stop it!', 'Ha ha ha!'], snow: ['Brrr!', 'Splat!'], pie: ['Yum!', 'Splat!'], hat: ['Ta-da!'], stache: ['Très chic!'], kiss: ['Aww!', 'Mwah!'], toot: ['Pfffft!', 'Pee-yew!'], shake: [] };
  let lastPoke = 0;
  function doPoke(id) {
    const now = performance.now(), l = link;
    if (!l || !view || !view.game || now - lastPoke < 220) return;
    lastPoke = now;
    if (id !== 'hat') { owed[id] = (owed[id] || 0) + 1; actPoke({ id, from: me() }); } // which hat it is comes back from the server
    l.post('poke', { what: id }).catch(e => { if (l !== link) return; if (id !== 'hat') owed[id]--; if (e.status === 429) toast('Give them a rest for a moment.'); });
  }
  function newPokes(v, first) {
    const all = (v.pokes || []).filter(p => p.n > link.poked);
    if (!all.length) return;
    link.poked = all[all.length - 1].n;
    for (const p of all) {
      if (p.from === v.seat) { if (first) continue; if (owed[p.id] > 0) { owed[p.id]--; continue; } }
      pokeQ.push(p);
    }
    if (first) pokeQ.splice(0, Math.max(0, pokeQ.length - 5)); // you've been away: just the last few
  }
  let nextPoke = 0;
  function runPokes(now) { if (pokeQ.length && now > nextPoke && view && $('#home').classList.contains('hidden')) { nextPoke = now + 550; actPoke(pokeQ.shift()); } }
  function actPoke(p) {
    const mine = p.from === me(), i = p.id === 'shake' ? sideOf(mine) : sideOf(!mine), B = scene.big[i], A = scene.big[1 - i], dir = i ? 1 : -1, words = WORDS[p.id];
    const after = (ms, fn) => { const v = view; setTimeout(() => { if (view && v && view.code === v.code) fn(); }, ms); };
    const say = () => { if (words.length) floatText(B.x + spread(B.r), B.y - B.r * 1.3, words[Math.floor(Math.random() * words.length)], '#ffffff', 22); };
    if (p.id === 'poke') { fx.push({ k: 'jab', side: i, life: 0.45, max: 0.45 }); after(130, () => { sfx.poke(); react(i, 'poke', 0.6); say(); }); }
    else if (p.id === 'tickle') { sfx.tickle(); react(i, 'tickle', 1.1); fx.push({ k: 'feather', side: i, life: 1.1, max: 1.1 }); say(); }
    else if (p.id === 'snow' || p.id === 'pie') { fx.push({ k: 'lob', id: p.id, side: i, life: 0.65, max: 0.65 }); after(640, () => { sfx[p.id](); react(i, p.id, 3.5); burst(B.x, B.y, p.id === 'pie' ? '#fff3d6' : '#ffffff', 26); if (!i && p.id === 'pie') fx.push({ k: 'splat', life: 2.6, max: 2.6, seed: Math.random() * 99 }); say(); }); }
    else if (p.id === 'kiss') { fx.push({ k: 'lob', id: 'kiss', side: i, life: 0.8, max: 0.8 }); after(780, () => { sfx.kiss(); react(i, 'kiss', 2.5); for (let j = 0; j < 9; j++) emo('❤️', B.x + spread(B.r * 1.6), B.y + spread(B.r), { vy: -45 - Math.random() * 30, vx: spread(50), size: 14 + Math.random() * 12, wait: j * 0.05 }); say(); }); }
    else if (p.id === 'toot') { sfx.toot(); react(1 - i, 'poke', 0.4); for (let j = 0; j < 14; j++) fx.push({ k: 'puff', x0: A.x, y0: A.y + A.r * 0.8, side: i, dy: spread(B.r * 1.4), r: B.r * (0.3 + Math.random() * 0.4), wait: j * 0.05, life: 1.9, max: 1.9 }); after(900, () => { react(i, 'toot', 1.3); say(); }); }
    else if (p.id === 'hat' || p.id === 'stache') { sfx[p.id](); react(i, 'don', 0.5); say(); if (!i) after(700, () => floatText(B.x, B.y + B.r * 1.5, 'Tap your owl to shake it off', '#fde68a', 16)); }
    else if (p.id === 'shake') { sfx.shake(); react(i, 'tickle', 0.6); emo('💫', B.x, B.y - B.r * 1.4, { vy: -60, g: 120, spin: 5 }); }
  }
  for (const box of document.querySelectorAll('.pokes')) for (const k of R.POKES) {
    const b = document.createElement('button'); b.textContent = k.icon; b.title = k.name; b.setAttribute('aria-label', k.name); b.onclick = () => doPoke(k.id); box.appendChild(b);
  }
  // Tap their owl to poke it, your own to shake off a hat, or a moon to make it giggle.
  $('#scene').addEventListener('pointerdown', ev => {
    if (phase === 'tap' || ev.button || !view || !view.game) return;
    const r = canvas.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    for (const i of [0, 1]) {
      const f = farm(!i), B = scene.big[i];
      if (Math.hypot(x - f.moonX, y - f.moonY) < f.moonR * 1.2) { scene.moon[i].giggle = 0.9; sfx.tickle(); return; }
      if (Math.hypot(x - B.x, y - B.y) < B.r * 1.5) {
        const d = view.dress && view.dress[me()];
        if (i) doPoke('poke'); else if (d && (d.hat !== undefined || d.stache)) doPoke('shake'); else { react(0, 'poke', 0.4); sfx.hoot(Math.random()); }
        return;
      }
    }
  });
  addEventListener('pointermove', ev => { const r = canvas.getBoundingClientRect(); scene.look = [ev.clientX - r.left, ev.clientY - r.top, scene.t]; }, { passive: true });

  function shout(mine, i) {
    const el = says[mine ? 0 : 1]; el.textContent = R.SAYS[i]; el.classList.add('hidden'); void el.offsetWidth; el.classList.remove('hidden');
    clearTimeout(el.t); el.t = setTimeout(() => el.classList.add('hidden'), 5000);
  }
  // Act out the turn that just ended. quiet: the page has only just opened.
  function playBack(quiet) {
    const g = view.game, last = g.log.filter(l => l.turn === g.turn - 1);
    const v = view, soon = (ms, fn) => setTimeout(() => { if (view && view.code === v.code && view.no === v.no) fn(); }, ms);
    const newSky = scene.sky !== g.sky && scene.sky !== null; scene.sky = g.sky;
    let at = 200;
    if (last.length) {
      const mine = last[0].seat === me(), f = farm(mine);
      for (const l of last) {
        if (l.what === 'say') shout(mine, l.say);
        if (!mine && l.what === 'taps' && l.got) floatText(f.x, f.owlY - f.r, `+${fmt(l.got)}`, '#5eead4', 22);
        if (!mine && l.what === 'sneaky') soon(at, () => emo('🤫', f.x, f.owlY - f.r, { vy: -30, size: 28 }));
        if (!mine && l.what === 'card') { soon(at, () => helped(l.id, false, l.n)); at += 700; }
        if (l.what === 'trick' || l.what === 'foiled') { soon(at, () => sneak(l.id, mine, l.what === 'foiled' ? 'foiled' : l.back ? 'back' : '', l)); at += 1500; }
      }
      const sent = last.filter(l => l.what === 'light').reduce((a, l) => a + l.n, 0);
      if (!mine && sent && !quiet) soon(at === 200 ? 300 : at, () => haul(false, sent));
      const gift = last.find(l => l.what === 'gift'); if (!mine && gift && !quiet) soon(at + 1500, () => present(false, gift.n));
      const fl = g.log.find(l => l.turn === g.turn && l.what === 'flock' && l.seat === me());
      if (fl) soon(900, () => { const m = farm(true); floatText(m.x, m.ground - 10, `+${fmt(fl.got)}`, '#fde047', 22); });
    }
    if (newSky && g.sky !== 'clear') soon(500, () => fx.push({ k: 'banner', sky: R.SKY[g.sky], life: 2.6, max: 2.6 }));
  }

  const OWL = [{ r: 12, shape: 'owlet', color: '#b98552' }, { r: 12, shape: 'owlet', color: '#8fa3b8' }];
  const owl = (def, x, y, k, a, i, alpha = 1) => { ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.scale(k, k); drawEnemyShape(ctx, def, 0, 0, a, scene.t, i, def.color); ctx.restore(); };
  // The barn cat and the raccoon are the same slinking shape in different coats.
  function drawBeast(c, id, x, y, s, dir, t, run) {
    const coon = id === 'raccoon', fur = coon ? '#7d8696' : '#524d61', step = Math.sin(t * (run ? 20 : 9));
    c.save(); c.translate(x, y); c.scale(dir * s, s); c.lineCap = 'round';
    c.strokeStyle = fur; c.lineWidth = coon ? 5.5 : 3.2;
    const tail = () => { c.beginPath(); c.moveTo(-12, -2); c.quadraticCurveTo(-22, -5 + Math.sin(t * 3) * 2, -22, -14 + Math.sin(t * 3) * 3); c.stroke(); };
    tail(); if (coon) { c.strokeStyle = '#2b2f3a'; c.setLineDash([2.5, 4]); c.lineCap = 'butt'; tail(); c.setLineDash([]); c.lineCap = 'round'; c.strokeStyle = fur; }
    c.lineWidth = 2.8; for (const [lx, g] of [[-9, 1], [-5, -1], [6, -1], [10, 1]]) { c.beginPath(); c.moveTo(lx, 2); c.lineTo(lx + step * 2.5 * g, 9); c.stroke(); }
    c.fillStyle = fur; c.strokeStyle = 'rgba(226,232,240,.55)'; c.lineWidth = 0.8;
    c.beginPath(); c.ellipse(0, -1, 13, coon ? 7 : 6, 0, 0, 6.29); c.fill(); c.stroke();
    for (const [a, b] of [[10.6, -9.5], [16.4, -9]]) { c.beginPath(); if (coon) c.arc(a, b + 1, 2.2, 0, 6.29); else { c.moveTo(a - 1.6, b + 5); c.lineTo(a - 0.4, b - 1.5); c.lineTo(a + 2.6, b + 4); c.closePath(); } c.fill(); c.stroke(); }
    c.beginPath(); c.arc(13, -5, 5.6, 0, 6.29); c.fill(); c.stroke();
    if (coon) { c.fillStyle = '#e5e7eb'; c.beginPath(); c.ellipse(16, -3, 3, 2.2, 0, 0, 6.29); c.fill(); c.fillStyle = '#1f2430'; c.beginPath(); c.ellipse(14.5, -5.8, 4, 1.9, 0.1, 0, 6.29); c.fill(); }
    c.fillStyle = coon ? '#fff' : '#facc15'; for (const ex of [13.6, 16.6]) { c.beginPath(); c.arc(ex, -5.8, 1.05, 0, 6.29); c.fill(); }
    c.restore();
  }
  function drawScarecrow(c, x, y, s) { // y: its feet
    c.save(); c.translate(x, y); c.scale(s, s); c.lineCap = 'round'; c.lineJoin = 'round';
    c.strokeStyle = '#8b5e34'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -24); c.moveTo(-12, -17); c.lineTo(12, -17); c.stroke();
    c.fillStyle = '#b4532a'; c.beginPath(); c.moveTo(-10, -20); c.lineTo(10, -20); c.lineTo(11, -14); c.lineTo(5, -14); c.lineTo(6, -5); c.lineTo(-6, -5); c.lineTo(-5, -14); c.lineTo(-11, -14); c.closePath(); c.fill();
    c.fillStyle = '#e8c98a'; c.beginPath(); c.arc(0, -25, 5, 0, 6.29); c.fill();
    c.fillStyle = '#3b2a1a'; for (const e of [-1.8, 1.8]) { c.beginPath(); c.arc(e, -25.5, 0.8, 0, 6.29); c.fill(); }
    c.strokeStyle = '#3b2a1a'; c.lineWidth = 0.8; c.beginPath(); c.arc(0, -24, 2, 0.3, 2.8); c.stroke();
    c.fillStyle = '#d9a441'; c.beginPath(); c.ellipse(0, -28.5, 8, 1.8, 0, 0, 6.29); c.fill(); c.beginPath(); c.moveTo(-4.5, -29); c.lineTo(-1, -36); c.lineTo(4.5, -29); c.closePath(); c.fill();
    c.restore();
  }
  function drawMirror(c, x, y, s) { // y: its foot
    c.save(); c.translate(x, y); c.scale(s, s); c.fillStyle = '#b7791f'; c.fillRect(-1.5, -8, 3, 8); c.beginPath(); c.ellipse(0, -20, 9.5, 14, 0, 0, 6.29); c.fill();
    const g = c.createLinearGradient(-8, -32, 8, -8); g.addColorStop(0, '#e0f2fe'); g.addColorStop(0.5, '#93c5fd'); g.addColorStop(1, '#dbeafe'); c.fillStyle = g; c.beginPath(); c.ellipse(0, -20, 7.5, 12, 0, 0, 6.29); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(-3.5, -18); c.lineTo(2, -27); c.moveTo(-1, -14); c.lineTo(4, -22); c.stroke(); c.restore();
  }
  function drawHorn(c, x, y, s, dir, n) {
    c.save(); c.translate(x, y); c.scale(dir * s, s);
    c.fillStyle = '#ef4444'; c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 0.8;
    c.beginPath(); c.moveTo(0, -2); c.lineTo(11, -7); c.lineTo(11, 7); c.lineTo(0, 2); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#fecaca'; c.beginPath(); c.ellipse(11, 0, 2.2, 7, 0, 0, 6.29); c.fill(); c.stroke();
    c.fillStyle = '#fde047'; for (let i = 0; i < n; i++) { c.beginPath(); c.arc(2.6 + i * 2.2, 0, 0.8, 0, 6.29); c.fill(); }
    c.restore();
  }
  function drawFog(c, x, y, w, t, a = 1) {
    for (let i = 0; i < 9; i++) { const px = x + (rnd(i, 1) - 0.5) * w + Math.sin(t * 0.5 + i) * w * 0.05, py = y - rnd(i, 2) * w * 0.32, r = w * (0.12 + 0.09 * rnd(i, 3)), g = c.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, `rgba(203,213,225,${0.5 * a})`); g.addColorStop(1, 'rgba(203,213,225,0)'); c.fillStyle = g; c.beginPath(); c.arc(px, py, r, 0, 6.29); c.fill(); }
  }
  function drawHat(c, x, y, s, v, t) { // y: where it sits on the head
    c.save(); c.translate(x, y); c.scale(s, s); c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 0.8; c.lineJoin = 'round';
    const shape = (color, pts) => { c.fillStyle = color; c.beginPath(); pts.forEach(([a, b], i) => i ? c.lineTo(a, b) : c.moveTo(a, b)); c.closePath(); c.fill(); c.stroke(); };
    const dot = (color, a, b, r) => { c.fillStyle = color; c.beginPath(); c.arc(a, b, r, 0, 6.29); c.fill(); };
    if (v === 0) { shape('#ec4899', [[-7, 1], [0, -17], [7, 1]]); dot('#fde047', -2, -4, 1.3); dot('#5eead4', 2, -7, 1.3); dot('#fff', 1.5, -1.5, 1.3); dot('#fde047', 0, -17, 2.6); }
    else if (v === 1) { shape('#1f2433', [[-6.5, 0], [-7.5, -14], [7.5, -14], [6.5, 0]]); c.fillStyle = '#ef4444'; c.fillRect(-6.8, -4.5, 13.6, 3.2); c.fillStyle = '#1f2433'; c.beginPath(); c.ellipse(0, 0, 12, 2.4, 0, 0, 6.29); c.fill(); c.stroke(); }
    else if (v === 2) { c.strokeStyle = '#22c55e'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(0, -8); c.quadraticCurveTo(3 + Math.sin(t * 2) * 2, -14, Math.sin(t * 2) * 3, -18); c.stroke(); const fx0 = Math.sin(t * 2) * 3; for (let i = 0; i < 6; i++) dot('#fb7185', fx0 + Math.cos(i * 1.05) * 3, -18 + Math.sin(i * 1.05) * 3, 2); dot('#fde047', fx0, -18, 1.8); c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 0.8; shape('#c2643a', [[-6, 1], [-7.5, -8], [7.5, -8], [6, 1]]); }
    else if (v === 3) { c.fillStyle = '#3b82f6'; c.beginPath(); c.arc(0, 0, 9, Math.PI, 0); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#facc15'; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 9, -2.1, -1.04); c.closePath(); c.fill(); c.strokeStyle = '#e2e8f0'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(0, -9); c.lineTo(0, -12); c.stroke(); const k = Math.cos(t * 14) * 9; c.fillStyle = '#ef4444'; c.beginPath(); c.ellipse(-k / 2, -12.5, Math.abs(k) / 2 + 0.6, 1.5, 0, 0, 6.29); c.ellipse(k / 2, -12.5, Math.abs(k) / 2 + 0.6, 1.5, 0, 0, 6.29); c.fill(); }
    else { shape('#f5c542', [[-9, 1], [-10, -10], [-5, -4.5], [0, -12], [5, -4.5], [10, -10], [9, 1]]); dot('#ef4444', 0, -2.4, 1.6); dot('#3b82f6', -5, -1.8, 1.2); dot('#22c55e', 5, -1.8, 1.2); }
    c.restore();
  }
  function drawStache(c, x, y, s) {
    c.save(); c.translate(x, y); c.scale(s, s); c.fillStyle = '#2a1a10'; c.strokeStyle = 'rgba(255,255,255,.25)'; c.lineWidth = 0.4;
    for (const d of [-1, 1]) { c.beginPath(); c.moveTo(0, -1.2); c.bezierCurveTo(d * 3, -4, d * 7, -1, d * 10.5, -4.5); c.bezierCurveTo(d * 10, 2.5, d * 4, 3.4, 0, 1.2); c.closePath(); c.fill(); c.stroke(); }
    c.restore();
  }
  // What's landed on an owl's face, or is about to.
  function drawMess(c, x, y, r, R1) {
    if (!R1) return;
    const u = R1.life / R1.max, a = Math.min(1, u * 3);
    if (R1.k === 'snow' || R1.k === 'pie') {
      const pie = R1.k === 'pie', slide = (1 - u) * r * 0.5; c.save(); c.globalAlpha *= a; c.fillStyle = pie ? '#fff3d6' : '#f8fbff'; c.strokeStyle = pie ? 'rgba(160,110,50,.5)' : 'rgba(120,150,190,.4)'; c.lineWidth = 1;
      c.beginPath(); for (let i = 0; i <= 22; i++) { const an = i / 22 * 6.283, q = r * (pie ? 0.72 : 0.5) * (0.82 + 0.26 * rnd(i % 22, 3)); c.lineTo(x + Math.cos(an) * q, y + slide + Math.sin(an) * q * (Math.sin(an) > 0 ? 1.15 : 0.8)); } c.closePath(); c.fill(); c.stroke();
      if (pie) { c.fillStyle = '#d64545'; c.beginPath(); c.arc(x - r * 0.12, y + slide - r * 0.42, r * 0.13, 0, 6.29); c.fill(); }
      c.fillStyle = '#0f172a'; for (const d of [-1, 1]) { c.beginPath(); c.arc(x + d * r * 0.33, y - r * 0.12, r * 0.1, 0, 6.29); c.fill(); }
      c.restore();
    }
    if (R1.k === 'kiss') { c.save(); c.globalAlpha *= a * 0.7; c.fillStyle = '#fb7185'; for (const d of [-1, 1]) { c.beginPath(); c.ellipse(x + d * r * 0.62, y + r * 0.3, r * 0.2, r * 0.13, 0, 0, 6.29); c.fill(); } c.restore(); }
    if (R1.k === 'toot') { c.save(); c.globalAlpha *= a * 0.35; c.fillStyle = '#84cc16'; c.beginPath(); c.ellipse(x, y, r, r * 1.05, 0, 0, 6.29); c.fill(); c.restore(); }
  }

  // The moon fills from the bottom. It's asleep to begin with, wakes up as the hoots come
  // in, and puts its sunglasses on when it's full. m: what it's in the middle of doing.
  const STAGES = ['A quarter full!', 'Half a moon!', 'Nearly there!', 'FULL MOON!'];
  function drawMoon(c, x, y, r, f, color, m, o = {}) {
    const t = scene.t, full = f >= 1, lit = o.harvest ? '#fdba74' : '#fef3b0', sad = o.lost || o.cloud;
    const wob = Math.sin(m.giggle * 22) * m.giggle * 0.18 + Math.sin(t * 5) * 0.16 * m.win + Math.sin(m.dizzy * 9) * Math.min(1, m.dizzy) * 0.2;
    r *= 1 + m.swell * 0.45 + 0.12 * m.win; y -= Math.abs(Math.sin(m.hop * 9)) * m.hop * r * 0.4 + Math.abs(Math.sin(t * 5)) * r * 0.18 * m.win;
    c.save(); c.translate(x, y); c.rotate(wob); const sq = 1 + Math.sin(m.gulp * 18) * m.gulp * 0.12; c.scale(sq, 2 - sq);
    if (full || m.win) { c.save(); c.rotate(t * 0.35); c.fillStyle = 'rgba(254,240,138,.2)'; for (let i = 0; i < 12; i++) { c.rotate(6.283 / 12); c.beginPath(); c.moveTo(-r * 0.13, -r * 1.1); c.lineTo(0, -r * (1.75 + 0.18 * Math.sin(t * 3 + i * 2))); c.lineTo(r * 0.13, -r * 1.1); c.fill(); } c.restore(); }
    const g = c.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 2.4), warm = o.harvest ? '251,146,60' : '254,240,170'; g.addColorStop(0, `rgba(${warm},${0.1 + 0.3 * f + 0.35 * m.swell})`); g.addColorStop(1, `rgba(${warm},0)`); c.fillStyle = g; c.beginPath(); c.arc(0, 0, r * 2.4, 0, 6.29); c.fill();
    c.fillStyle = '#232c4a'; c.beginPath(); c.arc(0, 0, r, 0, 6.29); c.fill();
    // the light, sloshing about when more pours in
    const top = r - 2 * r * f, wave = r * (0.03 + 0.1 * Math.min(1, m.swell + m.gulp + m.giggle + m.hop)), pool = () => { c.beginPath(); c.moveTo(-r * 1.1, r * 1.1); for (let i = 0; i <= 14; i++) c.lineTo(-r * 1.1 + i / 14 * 2.2 * r, full ? -r * 1.1 : f <= 0 ? r * 1.1 : top + Math.sin(t * (2 + 5 * m.swell) + i * 0.9) * wave); c.lineTo(r * 1.1, r * 1.1); c.closePath(); };
    const inside = fn => { c.save(); c.beginPath(); c.arc(0, 0, r, 0, 6.29); c.clip(); fn(); c.restore(); };
    inside(() => {
      c.fillStyle = 'rgba(148,163,210,.13)'; for (const [a, b, q] of [[-0.5, -0.45, 0.2], [0.55, 0.2, 0.24], [0.1, 0.68, 0.16], [-0.62, 0.3, 0.12]]) { c.beginPath(); c.arc(a * r, b * r, q * r, 0, 6.29); c.fill(); }
      pool(); c.fillStyle = lit; c.fill(); c.clip();
      c.fillStyle = o.harvest ? 'rgba(180,83,9,.2)' : 'rgba(202,165,60,.22)'; for (const [a, b, q] of [[-0.5, -0.45, 0.2], [0.55, 0.2, 0.24], [0.1, 0.68, 0.16], [-0.62, 0.3, 0.12]]) { c.beginPath(); c.arc(a * r, b * r, q * r, 0, 6.29); c.fill(); }
      c.fillStyle = 'rgba(255,255,255,.55)'; for (let i = 0; i < 5; i++) { const up = (t * 0.25 + rnd(i, 8)) % 1; c.beginPath(); c.arc((rnd(i, 9) - 0.5) * r * 1.4, r - up * 2 * r * f, r * 0.045, 0, 6.29); c.fill(); }
    });
    // the face, dark on the lit part and pale on the rest
    const near = scene.look && t - scene.look[2] < 3 ? scene.look : null, d = near ? Math.max(1, Math.hypot(near[0] - x, near[1] - y)) : 1;
    const lx = near ? (near[0] - x) / d * r * 0.06 : Math.sin(t * 0.7 + x) * r * 0.05, ly = near ? (near[1] - y) / d * r * 0.06 : 0, blink = (t + x) % 4.3 < 0.13;
    const face = col => {
      c.fillStyle = c.strokeStyle = col; c.lineCap = 'round'; c.lineWidth = Math.max(1.2, r * 0.085);
      const eye = (e, fn) => { c.save(); c.translate(e * r * 0.34, -r * 0.12); fn(e); c.restore(); }, arc = (yy, q, a, b) => { c.beginPath(); c.arc(0, yy * r, q * r, a, b); c.stroke(); };
      const happy = m.giggle > 0 || m.win > 0.3;
      for (const e of [-1, 1]) eye(e, () => {
        if (m.dizzy > 0) { c.beginPath(); c.moveTo(-r * 0.1, -r * 0.1); c.lineTo(r * 0.1, r * 0.1); c.moveTo(r * 0.1, -r * 0.1); c.lineTo(-r * 0.1, r * 0.1); c.stroke(); }
        else if (happy) { c.beginPath(); c.arc(0, r * 0.05, r * 0.12, 3.4, 6.02); c.stroke(); }
        else if (f < 0.2 && !m.swell || blink) { c.beginPath(); c.arc(0, -r * 0.03, r * 0.11, 0.3, 2.84); c.stroke(); }
        else { c.beginPath(); c.arc(lx, ly, r * (f > 0.7 ? 0.135 : 0.11), 0, 6.29); c.fill(); if (f < 0.45) { c.beginPath(); c.moveTo(-r * 0.17, -r * 0.09); c.lineTo(r * 0.17, -r * 0.09); c.stroke(); } }
      });
      if (m.dizzy > 0) { c.beginPath(); for (let i = 0; i <= 8; i++) c.lineTo(-r * 0.24 + i * r * 0.06, r * 0.34 + (i % 2 ? 1 : -1) * r * 0.045); c.stroke(); }
      else if (m.swell > 0.15 || m.gulp > 0.3) { c.beginPath(); c.ellipse(0, r * 0.34, r * 0.15, r * (0.1 + 0.12 * Math.min(1, m.swell)), 0, 0, 6.29); c.fill(); }
      else if (sad) arc(0.55, 0.2, 3.6, 5.82);
      else if (happy || f >= 0.75) { c.beginPath(); c.arc(0, r * 0.17, r * 0.29, 0.1, 3.04); c.closePath(); c.fill(); }
      else if (f < 0.2) arc(0.36, 0.06, 0, 6.29);
      else arc(0.1, f < 0.45 ? 0.2 : 0.29, 0.55, 2.6);
    };
    inside(() => face('#8390c0'));
    inside(() => { pool(); c.fillStyle = lit; c.fill(); c.clip(); face('#5a4413'); });
    if (o.lost) { c.fillStyle = '#7dd3fc'; const k = (t * 0.5) % 1; c.globalAlpha = 1 - k; c.beginPath(); c.arc(-r * 0.4, r * (0.05 + k * 0.7), r * 0.08, 0, 6.29); c.fill(); c.globalAlpha = 1; }
    if (full && !o.lost && !(m.dizzy > 0)) { c.fillStyle = '#111827'; for (const e of [-1, 1]) { roundRectPath(c, e * r * 0.36 - r * 0.27, -r * 0.3, r * 0.54, r * 0.34, r * 0.12); c.fill(); } c.fillRect(-r * 0.15, -r * 0.27, r * 0.3, r * 0.07); c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = r * 0.05; for (const e of [-1, 1]) { c.beginPath(); c.moveTo(e * r * 0.36 - r * 0.12, -r * 0.08); c.lineTo(e * r * 0.36, -r * 0.24); c.stroke(); } }
    c.strokeStyle = color; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, r + 2.5, 0, 6.29); c.stroke();
    if (m.dizzy > 0) for (let i = 0; i < 4; i++) { const a = t * 4 + i * 1.57; c.fillStyle = '#fde047'; c.beginPath(); c.arc(Math.cos(a) * r * 1.05, -r * 0.95 + Math.sin(a) * r * 0.25, r * 0.08, 0, 6.29); c.fill(); }
    c.restore();
    if (f < 0.2 && !m.swell && !sad && !m.giggle && !m.dizzy) { c.fillStyle = '#c7d0ef'; for (let i = 0; i < 3; i++) { const k = (t * 0.35 + i / 3) % 1; c.globalAlpha = Math.sin(k * 3.14) * 0.9; c.font = `700 ${r * (0.32 + 0.3 * k)}px system-ui, sans-serif`; c.fillText('z', x + r * (0.85 + k * 0.7), y - r * (0.6 + k * 0.8)); } c.globalAlpha = 1; }
    if (o.cloud) { const cy = y - r * 0.55, dr = i => (t * 1.4 + i * 0.37) % 1; c.strokeStyle = '#93c5fd'; c.lineWidth = 1.6; for (let i = 0; i < 7; i++) { const xx = x + (i - 3) * r * 0.27, yy = cy + r * (0.25 + dr(i) * 1.5); c.globalAlpha = 1 - dr(i); c.beginPath(); c.moveTo(xx, yy); c.lineTo(xx - 1.5, yy + r * 0.18); c.stroke(); } c.globalAlpha = 1; c.fillStyle = '#7f8aa8'; for (const [a, b, q] of [[-0.62, 0.08, 0.36], [0.62, 0.08, 0.36], [0, -0.1, 0.52], [-0.3, 0.16, 0.34], [0.3, 0.16, 0.34]]) { c.beginPath(); c.arc(x + (a + Math.sin(t) * 0.05) * r, cy + b * r, q * r, 0, 6.29); c.fill(); } }
  }

  function stage(i, n) { // a moon got to a quarter, half, three quarters or full
    const f = farm(!i), m = scene.moon[i]; m.hop = 1; sfx.stage(n);
    for (let j = 0; j < 2 + n; j++) fx.push({ k: 'ring', x: f.moonX, y: f.moonY, r: f.moonR * (2 + n * 0.5), color: i ? '#5eead4' : '#fde047', wait: j * 0.16, life: 0.9, max: 0.9 });
    burst(f.moonX, f.moonY, '#fef08a', 16 + n * 12);
    floatText(f.moonX, f.moonY + f.moonR + 20, STAGES[n], '#ffffff', 20);
    if (n === 3) for (let j = 0; j < 6; j++) setTimeout(() => firework(f.moonX + spread(f.w * 0.9), f.moonY + spread(f.moonR * 2)), 200 + j * 230);
  }
  function drawFarm(mine, p, dt) {
    const f = farm(mine), t = scene.t, seat = mine ? 0 : 1, dir = mine ? 1 : -1;
    const m = scene.moon[seat], want = Math.min(1, p.light / R.GOAL), was = scene.light[seat], real = view && view.game;
    for (const [n, v] of [['swell', 1.6], ['gulp', 1.8], ['dizzy', 1], ['giggle', 1], ['hop', 0.8]]) m[n] = Math.max(0, m[n] - dt * v);
    m.win += ((scene.won === seat && phase === 'over' ? 1 : 0) - m.win) * Math.min(1, dt * 3);
    if (scene.fresh) scene.light[seat] = want;
    else if (t > scene.hold[seat]) { scene.light[seat] += (want - was) * Math.min(1, dt * 2.2); if (Math.abs(want - scene.light[seat]) < 0.002) scene.light[seat] = want; }
    for (let i = 0; i < 4; i++) if (real && was < (i + 1) / 4 && scene.light[seat] >= (i + 1) / 4 && !scene.fresh) stage(seat, i);
    drawMoon(ctx, f.moonX, f.moonY, f.moonR, scene.light[seat], mine ? '#fbbf24' : '#5eead4', m, { harvest: scene.now === 'harvest', cloud: p.cloud, lost: phase === 'over' && scene.won === 1 - seat });
    const k = f.r / 12, hid = i => p.cat && i % 2 === 0;
    // night owls circle, great horned owls sit along the hill, owlets waddle in the grass;
    // the ones hiding from a cat are only shadows
    const nN = crowd(p.night, 8, 20);
    for (let i = 0; i < nN; i++) { if (hid(i)) continue; const a = t * (0.35 + 0.1 * (i % 3)) + i * 6.28 / nN; owl(ENEMIES.wisp, f.x + Math.cos(a) * f.w * (0.3 + 0.12 * (i % 3) / 2), f.owlY - f.r * 0.5 + Math.sin(a) * f.r * (0.9 + 0.25 * (i % 3)), k * 0.62, a + 1.57, i); }
    const nH = crowd(p.horned, 5, 10);
    for (let i = nH - 1; i >= 0; i--) { const side = i % 2 ? 1 : -1, x = f.x + side * f.r * (1.45 + 0.75 * (i >> 1)); if (Math.abs(x - f.x) > f.w * 0.6) continue; owl(ENEMIES.boss, x, f.ground - f.r * 0.55, k * 0.6, mine ? 0 : Math.PI, i, hid(i) ? 0.25 : 1); }
    // the big owl on its stump
    ctx.fillStyle = '#5b3a22'; ctx.fillRect(f.x - f.r * 0.4, f.ground - f.r * 0.7, f.r * 0.8, f.r * 0.8);
    ctx.fillStyle = '#7c4f2c'; ctx.beginPath(); ctx.ellipse(f.x, f.ground - f.r * 0.7, f.r * 0.4, f.r * 0.1, 0, 0, 6.29); ctx.fill();
    if (!(mine && scene.zoom > 0.02)) drawBig(mine, f.x, f.owlY, f.r, p);
    if (p.guard === 'scare') drawScarecrow(ctx, f.x - dir * f.w * 0.36, f.ground + f.r * 0.7, f.r / 17);
    if (p.guard === 'mirror') drawMirror(ctx, f.x - dir * f.w * 0.36, f.ground + f.r * 0.7, f.r / 17);
    const nO = crowd(p.owlet, 10, 34), deep = scene.h - f.ground, all = [];
    for (let i = 0; i < nO; i++) all.push([i, f.x + Math.sin(t * (0.15 + 0.1 * rnd(i, 4)) + rnd(i, 5) * 6.28) * f.w * 0.46, f.ground + deep * (0.12 + 0.62 * rnd(i, 6))]);
    all.sort((a, b) => a[2] - b[2]);
    for (const [i, x, y] of all) owl(ENEMIES.grunt, x, y, k * 0.62, mine ? 0 : Math.PI, i, hid(i) ? 0.25 : 1);
    if (p.fog) drawFog(ctx, f.x, f.ground, f.w, t);
    if (p.cat) drawBeast(ctx, 'cat', f.x - dir * f.w * 0.4, f.ground + deep * 0.3, f.r / 22, dir, t);
  }
  function drawBig(mine, x, y, r, p) {
    const i = mine ? 0 : 1, u = mine ? scene.pulse : 0, k = r / 12, t = scene.t, e = scene.react[i];
    const a = phase === 'tap' && mine ? Math.PI / 2 : (mine ? 0 : Math.PI) + Math.sin(t * 0.6 + (mine ? 0 : 2)) * 0.5;
    scene.big[i] = { x, y, r };
    let dx = 0, dy = r * 0.07 * u, rot = p.slip && !(mine && scene.zoom > 0.02) ? Math.sin(t * 6) * 0.12 : 0, sx = 1 + 0.1 * u, sy = 1 - 0.09 * u;
    if (e) {
      const q = 1 - e.life / e.max, w = Math.sin(q * 3.14);
      if (e.k === 'poke') { dx = (mine ? -1 : 1) * w * r * 0.28; rot += (mine ? -1 : 1) * w * 0.25; sx -= w * 0.14; sy += w * 0.08; }
      if (e.k === 'tickle') { rot += Math.sin(t * 45) * 0.13 * w; dy += Math.sin(t * 38) * r * 0.05; }
      if (e.k === 'spin') { rot += q * 12.57; dy -= w * r * 0.7; }
      if (e.k === 'don') { sy -= w * 0.12; sx += w * 0.08; }
      if (e.k === 'toot') rot += Math.sin(q * 14) * 0.22;
      if (e.k === 'snow' || e.k === 'pie') { if (q < 0.12) { sx += 0.16 * (1 - q / 0.12); dx = (mine ? -1 : 1) * r * 0.2 * (1 - q / 0.12); } }
    }
    ctx.save(); ctx.translate(x + dx, y + dy); ctx.rotate(rot); ctx.scale(sx, sy);
    ctx.save(); ctx.scale(k, k); drawEnemyShape(ctx, OWL[i], 0, 0, a, t * 0.15, 0, OWL[i].color); ctx.restore();
    drawMess(ctx, 0, 0, r, e);
    const d = view && view.dress ? view.dress[mine ? me() : them()] : null;
    if (d && d.stache) drawStache(ctx, 0, r * 0.32, r / 15);
    if (d && d.hat !== undefined) drawHat(ctx, 0, -r * 0.86, r / 13, d.hat, t);
    if (p.horn) drawHorn(ctx, (mine ? 1 : -1) * r * 0.55, r * 0.35, r / 18, mine ? 1 : -1, p.horn);
    ctx.restore();
  }
  // The sky of this round.
  const SKYCOLORS = { clear: ['#0b1022', '#28335c'], shower: ['#0a0d24', '#2b2a63'], valley: ['#0b1626', '#1f4a5c'], harvest: ['#1b0f1f', '#6b3420'], eggs: ['#141233', '#5a3a6e'], mischief: ['#120822', '#43216b'] };
  function drawSky(id, w, h, t) {
    if (id === 'shower') for (let i = 0; i < 7; i++) { const T = t * 0.55 + rnd(i, 1) * 9, n = Math.floor(T), u = (T - n) * 2.6; if (u > 1) continue; const x = rnd(i, n + 2) * w * 1.2, y = rnd(i, n + 5) * h * 0.4, d = h * 0.45, g = ctx.createLinearGradient(x - d * u, y + d * u * 0.6, x - d * u + 40, y + d * u * 0.6 - 24); g.addColorStop(0, `rgba(254,249,195,${0.9 * (1 - u)})`); g.addColorStop(1, 'rgba(254,249,195,0)'); ctx.strokeStyle = g; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - d * u, y + d * u * 0.6); ctx.lineTo(x - d * u + 40, y + d * u * 0.6 - 24); ctx.stroke(); }
    if (id === 'valley') for (const mine of [true, false]) { const f = farm(mine); for (let i = 0; i < 4; i++) { const u = (t * 0.3 + i / 4) % 1; ctx.strokeStyle = `rgba(165,243,252,${0.28 * (1 - u)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(f.x, f.owlY, f.r * (1.2 + u * 5), 0, 6.29); ctx.stroke(); } }
    if (id === 'eggs') for (let i = 0; i < 9; i++) { const u = (t * 0.06 + rnd(i, 1)) % 1; ctx.save(); ctx.globalAlpha = Math.sin(u * 3.14) * 0.75; ctx.translate(rnd(i, 2) * w + Math.sin(t + i) * 8, h * 0.8 * (1 - u)); ctx.rotate(Math.sin(t * 1.3 + i) * 0.4); ctx.fillStyle = ['#fbcfe8', '#bae6fd', '#fef08a', '#bbf7d0'][i % 4]; ctx.beginPath(); ctx.ellipse(0, 0, 5, 6.8, 0, 0, 6.29); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-4.4, 0); ctx.lineTo(-1.5, -1.6); ctx.lineTo(1.5, 1); ctx.lineTo(4.4, -0.8); ctx.stroke(); ctx.restore(); }
    if (id === 'mischief') for (let i = 0; i < 8; i++) { const x = ((t * (18 + 14 * rnd(i, 1)) + rnd(i, 2) * w * 1.3) % (w * 1.2)) - w * 0.1, y = h * (0.08 + 0.4 * rnd(i, 3)) + Math.sin(t * 2 + i * 2) * 14, q = Math.sin(t * 16 + i) * 4, s = 0.8 + rnd(i, 4) * 0.7; ctx.fillStyle = 'rgba(12,6,24,.85)'; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x - 5 * s, y - 6 * s - q, x - 12 * s, y - q); ctx.quadraticCurveTo(x - 6 * s, y + s, x, y + 4 * s); ctx.quadraticCurveTo(x + 6 * s, y + s, x + 12 * s, y - q); ctx.quadraticCurveTo(x + 5 * s, y - 6 * s - q, x, y); ctx.fill(); }
  }
  let lastT = performance.now();
  function draw() {
    const now = performance.now(), dt = Math.min(0.1, (now - lastT) / 1000); lastT = now; scene.t += dt;
    updateTaps(); runPokes(now);
    for (const i of [0, 1]) if (scene.react[i] && (scene.react[i].life -= dt) <= 0) scene.react[i] = null;
    const { w, h, t } = scene;
    if (!w || !h) return;
    scene.pulse = Math.max(0, scene.pulse - dt * 6);
    const zoomTo = phase === 'tap' && view ? 1 : 0; scene.zoom += (zoomTo - scene.zoom) * Math.min(1, dt * 7);
    const g = ctx.createLinearGradient(0, 0, 0, h); scene.now = (cur || demo).sky; const sc = SKYCOLORS[scene.now] || SKYCOLORS.clear; g.addColorStop(0, sc[0]); g.addColorStop(1, sc[1]); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e2e8f0'; for (const [x, y, r, p] of stars) { ctx.globalAlpha = 0.3 + 0.4 * Math.abs(Math.sin(t * 0.7 + p)); ctx.fillRect(x, y, r, r); } ctx.globalAlpha = 1;
    drawSky(scene.now, w, h, t);
    const gy = farm(true).ground, dip = h * 0.09;
    ctx.fillStyle = '#17392b'; ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(0, gy); for (let x = 0; x <= w + 8; x += 8) ctx.lineTo(x, gy + (x > w * 0.25 && x < w * 0.75 ? dip * (0.5 - 0.5 * Math.cos((x / w - 0.25) * Math.PI * 4)) : 0)); ctx.lineTo(w, h); ctx.fill();
    ctx.strokeStyle = 'rgba(134,239,172,.22)'; ctx.lineWidth = 1.2; for (let x = 7; x < w; x += 19) { const y = gy + dip + 6 + (x * 7 % Math.max(8, h - gy - dip - 10)); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 2, y - 5); ctx.moveTo(x, y); ctx.lineTo(x + 2, y - 6); ctx.stroke(); }
    // a fence down the middle of the valley
    ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 3; for (let i = 0; i < 4; i++) { const y = gy + dip * 0.9 + i * (h - gy - dip) / 3; ctx.beginPath(); ctx.moveTo(w / 2, y); ctx.lineTo(w / 2, y - h * 0.06); ctx.stroke(); } ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(w / 2, gy + dip * 0.9 - h * 0.04); ctx.lineTo(w / 2, h); ctx.stroke();
    const G = cur || demo, a = view && cur ? me() : 0;
    drawFarm(false, G.players[1 - a], dt); drawFarm(true, G.players[a], dt); if (cur) scene.fresh = false;
    const f = farm(true); scene.ox = f.x; scene.oy = f.owlY;
    if (scene.zoom > 0.02) { // tapping: the big owl comes up close
      const z = scene.zoom, r = f.r + (Math.min(w * 0.2, h * 0.3) - f.r) * z, slip = G.players[a].slip && phase === 'tap', x = f.x + (w / 2 - f.x) * z + (slip ? (Math.sin(t * 2.3) * 0.26 + Math.sin(t * 4.1) * 0.08) * w * z : 0), y = f.owlY + (h * 0.58 - f.owlY) * z + (slip ? Math.sin(t * 3.3) * h * 0.06 * z : 0);
      ctx.fillStyle = `rgba(9,12,24,${0.6 * z})`; ctx.fillRect(0, 0, w, h);
      const gl = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 2); gl.addColorStop(0, `rgba(253,224,71,${(0.22 + 0.2 * scene.pulse) * z})`); gl.addColorStop(1, 'rgba(253,224,71,0)'); ctx.fillStyle = gl; ctx.fillRect(0, 0, w, h);
      drawBig(true, x, y, r, G.players[a]); if (G.players[a].fog) drawFog(ctx, x, y + r, r * 4, t, 0.7);
      if (slip) { ctx.font = `${r * 0.6}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.fillText('🍌', x, y + r * 1.45); }
      scene.ox = x; scene.oy = y - r * 0.6;
      if (phase === 'tap') for (const s of stars2) { const at = starAt(s, now); if (!at) continue; const d = s.x1 > s.x0 ? -1 : 1, g2 = ctx.createLinearGradient(at[0], at[1], at[0] + d * 70, at[1] - 18); g2.addColorStop(0, 'rgba(254,240,138,.9)'); g2.addColorStop(1, 'rgba(254,240,138,0)'); ctx.strokeStyle = g2; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(at[0], at[1]); ctx.lineTo(at[0] + d * 70, at[1] - 18); ctx.stroke(); star(at[0], at[1], 15, t * 5); }
    }
    drawFx(dt);
  }
  function star(x, y, r, a) { ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillStyle = '#fde047'; ctx.strokeStyle = '#b45309'; ctx.lineWidth = 1.5; ctx.beginPath(); for (let i = 0; i < 10; i++) { const q = i % 2 ? r * 0.45 : r, b = i * 0.6283; ctx.lineTo(Math.sin(b) * q, -Math.cos(b) * q); } ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
  const glyph = (ch, x, y, size, a = 0) => { ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.font = `${size}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText(ch, 0, 0); ctx.restore(); };
  const ease = q => q * q * (3 - 2 * q);
  function drawTrick(e, q) {
    const A = farm(e.from), B = farm(!e.from), dir = e.from ? 1 : -1, go = Math.min(1, q / 0.42), rest = Math.max(0, (q - 0.5) / 0.5), size = Math.max(26, A.r * 1.1);
    const moony = e.id === 'cow' || e.id === 'cloud', a0 = [A.x, moony ? A.ground : A.owlY], b0 = moony ? [B.moonX, B.moonY - B.moonR * 0.7] : [B.x, B.owlY];
    ctx.globalAlpha = Math.min(1, e.life * 2.5);
    if (WALKS.includes(e.id)) {
      const y = B.ground + (scene.h - B.ground) * 0.35, stop = B.x - dir * B.w * 0.36, run = rest > 0;
      let x = A.x + (stop - A.x) * go, face = dir;
      if (run && (e.how || e.id === 'raccoon')) { x = stop + (A.x - stop) * rest; face = -dir; } else if (run) x = stop + dir * B.w * 0.6 * rest;
      drawBeast(ctx, e.id, x, y, A.r / 20, face, scene.t, true);
      if (run && e.id === 'raccoon' && !e.how) { ctx.fillStyle = '#d9a441'; ctx.beginPath(); ctx.arc(x + face * 2, y - A.r * 0.65, A.r * 0.3, 0, 6.29); ctx.fill(); }
    } else {
      const s = ease(go); let x = a0[0] + (b0[0] - a0[0]) * s, y = a0[1] + (b0[1] - a0[1]) * s - Math.sin(s * 3.14) * scene.h * (e.id === 'cow' ? 0.12 : 0.18), a = e.id === 'banana' ? q * 22 : e.id === 'cow' ? -dir * 0.5 * Math.cos(go * 3.14) : 0;
      if (rest > 0) {
        if (e.how === 'back') { const b = ease(rest); x = b0[0] + (a0[0] - b0[0]) * b; y = b0[1] + ((moony ? A.moonY : a0[1]) - b0[1]) * b - Math.sin(b * 3.14) * scene.h * 0.15; }
        else if (e.how) { y += rest * rest * scene.h; a += rest * 4 * dir; } // knocked out of the air
        else if (e.id === 'cow') { x += dir * rest * B.w * 0.7; y += rest * rest * scene.h * 0.7; a = dir * rest * 1.6; } // on over the moon and down
        else ctx.globalAlpha *= Math.max(0, 1 - rest * 4);
      }
      if (e.id === 'fog') drawFog(ctx, x, y + A.r, B.w * (0.5 + 0.5 * go), scene.t, ctx.globalAlpha); else { ctx.save(); if (e.id === 'cow' && dir > 0) { ctx.translate(2 * x, 0); ctx.scale(-1, 1); a = -a; } glyph(ICON[e.id], x, y, size * (e.id === 'cow' ? 1.4 : 1), a); ctx.restore(); }
      if (e.id === 'song' && !rest) for (let i = 1; i < 4; i++) glyph('🎵', x - dir * i * 22, y + Math.sin(scene.t * 8 + i) * 8, size * 0.6);
    }
    if (e.how && q > 0.36) { const k = B.r / 15 * Math.min(1, (q - 0.36) * 12), gx = B.x - dir * B.w * 0.26, gy = B.ground + B.r * 0.7; if (e.how === 'back') { drawMirror(ctx, gx, gy, k * 1.2); if (q < 0.6) glyph('✨', gx, gy - B.r * 1.8, 30); } else drawScarecrow(ctx, gx, gy, k); }
    if (!e.hit && q > (e.how === 'back' ? 0.93 : 0.45)) { e.hit = true; if (e.how !== 'foiled') landed(e); }
  }
  function drawFx(dt) {
    for (const e of [...fx]) {
      if (e.wait > 0) { e.wait -= dt; continue; }
      e.life -= dt;
      const u = Math.max(0, e.life / e.max);
      if (e.k === 'text') { e.y -= 45 * dt; ctx.globalAlpha = Math.min(1, u * 1.6); ctx.font = `800 ${e.size}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.6)'; const half = ctx.measureText(e.t).width / 2 + 6; e.x = Math.max(half, Math.min(scene.w - half, e.x)); ctx.strokeText(e.t, e.x, e.y); ctx.fillStyle = e.color; ctx.fillText(e.t, e.x, e.y); }
      else if (e.k === 'spark') { e.x += e.vx * dt; e.y += e.vy * dt; e.vy += 90 * dt; ctx.globalAlpha = u; ctx.fillStyle = e.color; ctx.beginPath(); ctx.arc(e.x, e.y, 2.4, 0, 6.29); ctx.fill(); }
      else if (e.k === 'ring') { ctx.globalAlpha = u; ctx.strokeStyle = e.color; ctx.lineWidth = 1 + 4 * u; ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (1 - u * u) + 2, 0, 6.29); ctx.stroke(); }
      else if (e.k === 'emo') { e.x += e.vx * dt; e.y += e.vy * dt; e.vy += e.g * dt; ctx.globalAlpha = Math.min(1, u * 2.5); glyph(e.ch, e.x, e.y, e.size, e.spin * (1 - u) * e.max); }
      else if (e.k === 'gust') { const q = 1 - u; ctx.globalAlpha = Math.sin(q * 3.14) * 0.7; ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; const x = e.x + q * e.w, y = e.y - q * 30; ctx.beginPath(); ctx.moveTo(x - 34, y + 8); ctx.quadraticCurveTo(x - 10, y + 3, x + 4, y); ctx.stroke(); }
      else if (e.k === 'haul') { // an owl with a glowing hoot: up to the moon, then off home
        const f = farm(!e.side), q = 1 - u, up = ease(Math.min(1, q / 0.6)), off = Math.max(0, (q - 0.6) / 0.4), sway = Math.sin(q * 11 + e.j) * 12;
        const x = off ? f.moonX + (e.j % 2 ? 1 : -1) * off * f.w * 0.5 : e.x0 + (f.moonX - e.x0) * up + sway * (1 - up), y = off ? f.moonY + off * off * (f.ground - f.moonY) * 0.7 - off * 14 : e.y0 + (f.moonY - e.y0) * up;
        if (off && !e.ate) { e.ate = true; const m = scene.moon[e.side]; m.swell = Math.min(1, m.swell + 0.45); m.gulp = 1; sfx.note(e.j); burst(f.moonX, f.moonY, '#fef08a', 7); fx.push({ k: 'ring', x: f.moonX, y: f.moonY, r: f.moonR * 1.9, color: '#fef3b0', life: 0.5, max: 0.5 }); }
        ctx.globalAlpha = off ? 1 - off : Math.min(1, q * 8);
        if (!off) { const gy = y + f.r * 0.62, gl = ctx.createRadialGradient(x, gy, 0, x, gy, f.r * 0.7); gl.addColorStop(0, 'rgba(254,249,195,.95)'); gl.addColorStop(0.35, 'rgba(253,224,71,.6)'); gl.addColorStop(1, 'rgba(253,224,71,0)'); ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, gy, f.r * 0.7, 0, 6.29); ctx.fill(); }
        if (e.owl) owl(ENEMIES.wisp, x, y, f.r / 12 * 0.6, -1.57, e.j, ctx.globalAlpha);
      }
      else if (e.k === 'elope') { const A = farm(!e.side), B = farm(!!e.side), q = ease(1 - u), x = A.x + (B.x - A.x) * q, y = A.ground - Math.sin(q * 3.14) * scene.h * 0.35; ctx.globalAlpha = Math.min(1, u * 6); owl(ENEMIES[{ owlet: 'grunt', night: 'wisp', horned: 'boss' }[e.id]], x, y, A.r / 12 * 0.75, 0, 1, ctx.globalAlpha); glyph('💕', x, y - A.r * 0.9, 18); }
      else if (e.k === 'jab') { const B = scene.big[e.side], d = e.side ? 1 : -1, q = Math.sin((1 - u) * 3.14); glyph(e.side ? '👉' : '👈', B.x - d * B.r * (2.3 - 1.25 * q), B.y, B.r * 1.1); }
      else if (e.k === 'feather') { const B = scene.big[e.side]; glyph('🪶', B.x + Math.sin(scene.t * 26) * B.r * 0.4, B.y + B.r * 0.55, B.r * 0.95, Math.sin(scene.t * 26) * 0.5); }
      else if (e.k === 'lob') { const A = scene.big[1 - e.side], B = scene.big[e.side], q = 1 - u, x = A.x + (B.x - A.x) * q, y = A.y + (B.y - A.y) * q - Math.sin(q * 3.14) * scene.h * 0.28; if (e.id === 'snow') { ctx.fillStyle = '#f8fbff'; ctx.strokeStyle = 'rgba(100,130,170,.6)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, Math.max(9, A.r * 0.36), 0, 6.29); ctx.fill(); ctx.stroke(); } else glyph(e.id === 'pie' ? '🥧' : '💋', x, y, Math.max(24, A.r), q * (e.id === 'pie' ? 7 : 1)); }
      else if (e.k === 'puff') { const B = scene.big[e.side], q = ease(1 - u), x = e.x0 + (B.x - e.x0) * q, y = e.y0 + (B.y + e.dy - e.y0) * q + Math.sin(q * 8) * 6; ctx.globalAlpha = Math.sin(q * 3.14) * 0.42; ctx.fillStyle = '#a3e635'; ctx.beginPath(); ctx.arc(x, y, e.r * (0.5 + q), 0, 6.29); ctx.fill(); }
      else if (e.k === 'splat') { // a pie in the face, from the inside
        const w = scene.w, h = scene.h, q = 1 - u; ctx.globalAlpha = Math.min(1, u * 2.5);
        for (let i = 0; i < 7; i++) {
          const x = rnd(i, e.seed) * w, y = rnd(i, e.seed + 3) * h * 0.7, r = Math.min(w, h) * (0.07 + 0.09 * rnd(i, e.seed + 5)) * Math.min(1, q * 14);
          ctx.fillStyle = i % 3 ? '#fff3d6' : '#fbe3b0'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29);
          for (let j = 0; j < 9; j++) { const an = j * 0.7 + rnd(j, i), k = r * (0.75 + 0.55 * rnd(j, e.seed + i)); ctx.moveTo(x, y); ctx.arc(x + Math.cos(an) * k, y + Math.sin(an) * k, r * (0.22 + 0.25 * rnd(j, i + 7)), 0, 6.29); }
          ctx.fill();
          for (const d of [0.1]) { const drip = r * (0.4 + 3 * q * rnd(i, e.seed + d * 9)); roundRectPath(ctx, x + d * r - r * 0.13, y, r * 0.26, r * 0.7 + drip, r * 0.13); ctx.fill(); }
        }
      }
      else if (e.k === 'banner') { const q = 1 - u, k = Math.min(1, q * 9), y = scene.h * 0.3; ctx.globalAlpha = Math.min(1, u * 4); glyph(e.sky.icon, scene.w / 2, y - 22, 34 * k, Math.sin(scene.t * 3) * 0.15); ctx.font = `800 ${Math.min(20, scene.w * 0.043) * k}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(e.sky.name, scene.w / 2, y + 14); ctx.fillStyle = '#fff'; ctx.fillText(e.sky.name, scene.w / 2, y + 14); }
      else if (e.k === 'trick') drawTrick(e, 1 - u);
      ctx.globalAlpha = 1;
    }
    for (let i = fx.length - 1; i >= 0; i--) if (fx[i].life <= 0) fx.splice(i, 1);
  }
  // behind the front page: two farms that have been at it a while
  const demo = R.newGame(['', ''], 0);
  Object.assign(demo.players[0], { owlet: 9, night: 4, horned: 2, light: 620, horn: 1 }); Object.assign(demo.players[1], { owlet: 6, night: 6, horned: 1, light: 480 });

  // shop pictures
  for (const it of R.ITEMS) {
    const cv = cells[it.id].querySelector('canvas'), c = cv.getContext('2d'), d = 3, n = 34; cv.width = cv.height = n * d; c.scale(d, d);
    const o = (def, k, y = 17) => { c.save(); c.translate(17, y); c.scale(k, k); drawEnemyShape(c, def, 0, 0, Math.PI / 2, 0.6, 0, def.color); c.restore(); };
    ({ owlet: () => o(ENEMIES.grunt, 1.5, 18), night: () => o(ENEMIES.wisp, 1.05), horned: () => o(ENEMIES.boss, 1.05, 20), horn: () => drawHorn(c, 8, 17, 1.6, 1, 0) })[it.id]();
  }

  const frame = () => { draw(); requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  fromHash();
  // for testing in the console
  window.hootforhoot = { R, get view() { return view; }, get cur() { return cur; }, get phase() { return phase; }, get turn() { return turn; }, get link() { return link; }, demo, draw, tapOnce, buy, scene, fx, doPoke, sneak, helped, haul, actPoke, startTaps, get stars() { return stars2; } };
})();
