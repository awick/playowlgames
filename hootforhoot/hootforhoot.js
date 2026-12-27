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
      get seen() { return s.seen || 0; }, set seen(n) { s.seen = n; remember(s); },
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
    let g = R.newGame([name, 'Barn Owl'], Math.random() < 0.5 ? 0 : 1), no = 1, ver = 0, last = null, dead = false;
    const wins = [0, 0];
    const link = { practice: true, seen: 0, onview: null, start: () => step(), nudge() {}, stop() { dead = true; },
      async post(what, b) {
        if (what === 'turn') { const err = R.playTurn(g, b); if (err) throw { status: 400, message: err }; }
        else if (what === 'again' && g.over) { g = R.newGame([name, 'Barn Owl'], R.other(g.first)); no++; }
        step();
      } };
    function step() {
      if (dead) return;
      if (g.over && (!last || last.no !== no)) { if (g.over.winner !== null) wins[g.over.winner]++; last = { no, winner: g.over.winner, why: g.over.why, light: g.players.map(p => p.light), round: g.round }; }
      link.onview({ code: null, ver: ++ver, no, seat: 0, names: [name, 'Barn Owl'], wins, last, game: R.view(g, 0) });
      if (!g.over && g.seat === 1) setTimeout(() => {
        if (dead) return;
        const t = R.botTurn(g, 1, Math.random, { taps: 0.85, tricks: 0.45, scare: 0.3 });
        if (Math.random() < 0.2) t.say = Math.floor(Math.random() * R.SAYS.length);
        R.playTurn(g, t); step();
      }, 1800);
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
  const keyOf = v => `${v.code || 'practice'} ${v.no} ${v.game.turn}`;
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
    says.forEach(s => s.classList.add('hidden')); fx.length = 0;
    document.title = 'Hoot for Hoot';
  }
  function onView(v) {
    const old = view, first = !old;
    if (old && old.ver === v.ver) return;
    view = v; lost = false;
    if (!v.game) { showWait(v.code); return; }
    if (link.s && link.s.vs !== v.names[them()]) { link.s.vs = v.names[them()]; remember(link.s); }
    $('#home').classList.add('hidden');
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
      turn = t && t.key === keyOf(view) ? t : { key: keyOf(view), taps: 0, done: false, buys: [], say: null };
      if (turn.done) { redo(); setPhase('shop'); }
      else setPhase('watch');
      if (!quiet) sfx.yourTurn();
    } else { turn = null; setPhase('watch'); }
    render();
    if (played !== keyOf(view)) { played = keyOf(view); playBack(); }
  }

  // ---- what happened, in words ----------------------------------------------------------
  const count = (n, i) => n === 1 ? (i.id === 'horned' || i.id === 'night' ? `a ${i.name.toLowerCase()}` : i.id === 'owlet' ? 'an owlet' : `a ${i.name.toLowerCase()}`) : `${n} ${i.plural || `${i.name.toLowerCase()}s`}`;
  const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
  // [icon, words, good or bad for you]
  function story(log, seat) {
    const out = [], mine = seat === me(), who = view.names[them()];
    const bought = {};
    for (const l of log) if (l.what === 'buy') bought[l.id] = (bought[l.id] || 0) + 1;
    const taps = log.find(l => l.what === 'taps'), light = log.filter(l => l.what === 'light').reduce((a, l) => a + l.n, 0);
    if (taps) out.push(['🦉', mine ? `You tapped up ${fmt(taps.got)} hoots.` : `${who} tapped up ${fmt(taps.got)} hoots.`]);
    if (Object.keys(bought).length) out.push(['🧺', `${mine ? 'You' : who} got ${list(R.ITEMS.filter(i => bought[i.id]).map(i => count(bought[i.id], i)))}.`]);
    if (light) out.push(['🌕', `${mine ? 'You' : who} sent ${fmt(light)} hoots to ${mine ? 'your' : 'their'} moon.`]);
    for (const l of log) {
      const it = R.ITEM[l.id], n = it && it.name.toLowerCase();
      if (l.what === 'foiled') out.push(['🎃', mine ? `Their scarecrow stopped your ${n}!` : `Your scarecrow stopped their ${n}!`, mine ? 'bad' : 'good']);
      if (l.what === 'trick') {
        const t = { cat: mine ? 'Your barn cat got in. Half their flock is hiding.' : 'A barn cat got in! Half your flock hid.',
          fog: mine ? 'Thick fog rolled over their farm.' : 'Thick fog! Your owl only has half its breath.',
          raccoon: mine ? `Your raccoon made off with ${fmt(l.n)} hoots.` : `A raccoon made off with ${fmt(l.n)} of your hoots!` }[l.id];
        out.push([{ cat: '🐈‍⬛', fog: '🌫️', raccoon: '🦝' }[l.id], t, mine ? 'good' : 'bad']);
      }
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
      if (mine) {
        const f = g.log.find(l => l.turn === g.turn && l.what === 'flock');
        if (f) rows.push(['🌾', `Your flock hooted ${fmt(f.got)}${f.cat ? ', with half of it hiding' : ''}.`]);
        else if (g.turn === 1) rows.push(['🌙', 'You go first.']);
      } else if (g.turn === 1) rows.push(['🌙', `${q.name} goes first.`]);
      if (mine && R.GOAL <= q.light && g.seat !== g.first) rows.push(['🌕', `Their moon is full. This is your last go: get past ${fmt(q.light)}!`, 'bad']);
      setText($('#watchTitle'), mine ? 'Your turn' : `${q.name}'s turn`);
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
    const t = lost ? 'Looking for the game server…' : myTurn() ? '' : link && link.practice ? 'The Barn Owl is thinking…' : 'Waiting for them. You can close this and come back later.';
    setText($('#watchNote'), t);
  }

  // ---- your turn: tapping ------------------------------------------------------------------
  let tapEnd = 0, tapHold = 0;
  function startTaps() {
    if (!myTurn() || turn.done) return;
    setPhase('tap'); tapEnd = 0;
    const p = view.game.players[me()];
    setText($('#tapTitle'), 'Tap the owl!');
    setText($('#tapNote'), p.fog ? 'The fog has taken half its breath.' : `${R.TAP_SECS} seconds, from your first tap.`);
    showTaps();
  }
  function showTaps() {
    const p = view.game.players[me()], max = R.breath(p);
    setText($('#tapGot'), fmt(Math.floor(turn.taps * R.tapPower(p))));
    $('#breath').style.transform = `scaleX(${Math.max(0, 1 - turn.taps / R.BREATH - (R.BREATH - max) / R.BREATH)})`;
  }
  function tapOnce(x, y) {
    if (phase !== 'tap' || turn.done || sending) return;
    const p = view.game.players[me()], max = R.breath(p), now = performance.now();
    if (!tapEnd) tapEnd = now + R.TAP_SECS * 1000;
    if (turn.taps >= max || now > tapEnd) return;
    turn.taps++;
    scene.pulse = 1; sfx.hoot(turn.taps / max);
    floatText(x, y, `+${R.tapPower(p) % 1 ? R.tapPower(p).toFixed(1) : R.tapPower(p)}`, '#fde047');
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
    const v = view;
    setTimeout(() => { if (view !== v || phase !== 'tap') return; redo(); setPhase('shop'); render(); }, 900);
  }
  function updateTaps() {
    if (phase !== 'tap' || !tapEnd || turn.done) return;
    const left = Math.max(0, tapEnd - performance.now());
    setText($('#tapNote'), `${Math.ceil(left / 1000)} second${Math.ceil(left / 1000) === 1 ? '' : 's'} left`);
    if (!left) doneTaps();
  }
  const tapAt = ev => { const r = canvas.getBoundingClientRect(); return ev.target.closest('#scene') ? [ev.clientX - r.left, ev.clientY - r.top] : [scene.ox + (Math.random() - 0.5) * 50, scene.oy - 20]; };
  for (const id of ['#scene', '#pTap']) $(id).addEventListener('pointerdown', ev => { if (phase !== 'tap' || ev.button) return; ev.preventDefault(); tapOnce(...tapAt(ev)); });
  addEventListener('keydown', ev => {
    if (ev.repeat || ev.metaKey || ev.ctrlKey || ev.altKey || !$('#home').classList.contains('hidden')) return;
    if (ev.key === 'm' || ev.key === 'M') { $('#btnMute').click(); return; }
    if ((ev.key === ' ' || ev.key === 'Enter') && phase === 'tap') { ev.preventDefault(); tapOnce(scene.ox + (Math.random() - 0.5) * 50, scene.oy - 20); }
  });
  // two-finger taps mustn't zoom the page
  document.addEventListener('gesturestart', ev => ev.preventDefault());

  // ---- your turn: the shop --------------------------------------------------------------------
  // Everything is only tried out on `cur`, and Undo starts over without the last one.
  function redo() {
    cur = clone(view.game);
    R.tap(cur, turn.taps);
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
    const f = farm(true);
    if (id.startsWith('light:')) { sfx.light(); beam(true); }
    else { sfx.buy(); burst(f.x + (Math.random() - 0.5) * f.w * 0.5, f.ground, R.ITEM[id].kind === 'trick' ? '#fda4af' : '#fde68a'); }
    render();
  }
  $('#btnUndo').onclick = () => { if (sending || !turn || !turn.buys.length) return; turn.buys.pop(); sfx.undo(); redo(); render(); };
  for (const b of document.querySelectorAll('.moonrow button')) b.onclick = () => { const n = Math.floor(cur.players[me()].hoots * b.dataset.part); if (n > 0) buy(`light:${n}`); };
  // What it does, with the real number where there is one.
  function effect(it) {
    const q = cur.players[them()];
    if (it.id === 'cat') return `scares off ${fmt(R.flockHoots(q) / 2)}`;
    if (it.id === 'raccoon') return `steals ${fmt(Math.ceil(q.hoots / 2))}`;
    return it.short;
  }
  function renderShop() {
    const p = cur.players[me()];
    setText($('#hoots'), fmt(p.hoots));
    for (const it of R.ITEMS) {
      const b = cells[it.id], why = R.blocked(cur, me(), it.id), picked = cur.trick === it.id, off = !R.canBuy(cur, me(), it.id) || sending;
      b.classList.toggle('no', off); b.classList.toggle('picked', picked);
      b.setAttribute('aria-disabled', off);
      setText(b.querySelector('span'), picked ? 'ready to go' : why || effect(it));
      setText(b.querySelector('em'), why ? '' : fmt(R.price(cur, me(), it.id)));
      const n = it.kind === 'flock' || it.kind === 'horn' ? p[it.id] : it.id === 'scare' && p.scare ? 1 : 0;
      const i = b.querySelector('i'); setText(i, n ? `${n}` : ''); i.style.display = n ? '' : 'none';
    }
    for (const b of document.querySelectorAll('.moonrow button')) b.disabled = sending || Math.floor(p.hoots * b.dataset.part) < 1;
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
    const l = link, body = { no: view.no, turn: view.game.turn, taps: turn.taps, buys: turn.buys, say: turn.say === null ? undefined : turn.say };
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
    if (won) { sfx.win(); for (let i = 0; i < 6; i++) setTimeout(() => burst(scene.w * (0.1 + Math.random() * 0.8), scene.h * (0.1 + Math.random() * 0.4), ['#fde047', '#5eead4', '#f9a8d4'][i % 3], 26), i * 260); }
    else sfx.lose();
  }
  $('#btnAgain').onclick = async () => {
    const l = link, no = view.last.no;
    $('#btnAgain').disabled = true;
    try { if (view.game.over) await l.post('again'); if (l === link) { l.seen = no; if (!view.game.over) begin(true); } }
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
  const scene = { w: 0, h: 0, t: 0, pulse: 0, zoom: 0, ox: 0, oy: 0, light: [0, 0] };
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
    const { w, h } = scene, r = Math.max(20, Math.min(w * 0.085, h * 0.13)), x = w * (mine ? 0.25 : 0.75), ground = h * 0.78;
    const owlY = ground - r * 1.55, top = owlY - r * 1.45, moonR = Math.max(9, Math.min(r * 0.8, (top - 28) / 2 - 4)); // between the names and the owl's ears
    return { x, w: w * 0.44, r, ground, owlY, moonX: x, moonY: (28 + top) / 2, moonR };
  }
  function floatText(x, y, t, color, size = 20) { fx.push({ k: 'text', x, y, t, color, size, life: 0.9, max: 0.9 }); }
  function burst(x, y, color, n = 14) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = 40 + Math.random() * 90; fx.push({ k: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, color, life: 0.6, max: 0.6 }); } }
  function beam(mine) { const f = farm(mine); for (let i = 0; i < 16; i++) fx.push({ k: 'glow', x0: f.x + (Math.random() - 0.5) * f.r, y0: f.owlY, x1: f.moonX, y1: f.moonY, life: 0.9 + i * 0.03, max: 0.9, wait: i * 0.03 }); }
  // Someone sneaks across the valley. from: true when it's your trick.
  function sneak(id, from, foiled) { fx.push({ k: 'sneak', id, from, foiled, life: 2.6, max: 2.6 }); if (foiled) setTimeout(() => sfx.foiled(), 1100); else sfx[id](); }
  function shout(mine, i) {
    const el = says[mine ? 0 : 1]; el.textContent = R.SAYS[i]; el.classList.add('hidden'); void el.offsetWidth; el.classList.remove('hidden');
    clearTimeout(el.t); el.t = setTimeout(() => el.classList.add('hidden'), 5000);
  }
  // Act out the turn that just ended.
  function playBack() {
    const g = view.game, last = g.log.filter(l => l.turn === g.turn - 1);
    if (!last.length) return;
    const mine = last[0].seat === me(), f = farm(mine), v = view, soon = (ms, fn) => setTimeout(() => { if (view === v) fn(); }, ms);
    for (const l of last) {
      if (l.what === 'say') shout(mine, l.say);
      if (l.what === 'trick' || l.what === 'foiled') soon(200, () => sneak(l.id, mine, l.what === 'foiled'));
      if (!mine && l.what === 'taps' && l.got) floatText(f.x, f.owlY - f.r, `+${fmt(l.got)}`, '#5eead4', 22);
      if (!mine && l.what === 'light') soon(300, () => { beam(false); sfx.light(); });
    }
    const fl = g.log.find(l => l.turn === g.turn && l.what === 'flock' && l.seat === me());
    if (fl) soon(900, () => { const m = farm(true); floatText(m.x, m.ground - 10, `+${fmt(fl.got)}`, '#fde047', 22); });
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
  // The moon fills from the bottom, and opens its eyes when it's full.
  function drawMoon(c, x, y, r, f, color) {
    c.save();
    const g = c.createRadialGradient(x, y, r * 0.6, x, y, r * 2.4); g.addColorStop(0, `rgba(254,240,170,${0.08 + 0.3 * f})`); g.addColorStop(1, 'rgba(254,240,170,0)'); c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 2.4, 0, 6.29); c.fill();
    c.fillStyle = '#232c4a'; c.beginPath(); c.arc(x, y, r, 0, 6.29); c.fill();
    c.save(); c.beginPath(); c.arc(x, y, r, 0, 6.29); c.clip(); c.fillStyle = '#fef3b0'; const top = y + r - 2 * r * f; c.beginPath(); c.moveTo(x - r, y + r); for (let i = 0; i <= 12; i++) c.lineTo(x - r + i / 12 * 2 * r, f >= 1 ? y - r : top + (f > 0 ? Math.sin(scene.t * 2 + i) * r * 0.03 : 9)); c.lineTo(x + r, y + r); c.fill(); c.restore();
    c.strokeStyle = color; c.lineWidth = 2; c.beginPath(); c.arc(x, y, r + 2.5, 0, 6.29); c.stroke();
    if (f >= 1) { c.fillStyle = '#4a3b12'; for (const e of [-0.32, 0.32]) { c.beginPath(); c.arc(x + e * r, y - r * 0.1, r * 0.12, 0, 6.29); c.fill(); } c.strokeStyle = '#4a3b12'; c.lineWidth = r * 0.08; c.beginPath(); c.arc(x, y + r * 0.1, r * 0.3, 0.3, 2.84); c.stroke(); }
    c.restore();
  }

  function drawFarm(mine, p, dt) {
    const f = farm(mine), t = scene.t, seat = mine ? 0 : 1, dir = mine ? 1 : -1;
    scene.light[seat] += (Math.min(1, p.light / R.GOAL) - scene.light[seat]) * Math.min(1, dt * 3);
    if (p.light >= R.GOAL && scene.light[seat] > 0.99) scene.light[seat] = 1;
    drawMoon(ctx, f.moonX, f.moonY, f.moonR, scene.light[seat], mine ? '#fbbf24' : '#5eead4');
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
    if (mine && p.scare) drawScarecrow(ctx, f.x - f.w * 0.36, f.ground + f.r * 0.7, f.r / 17);
    const nO = crowd(p.owlet, 10, 34), deep = scene.h - f.ground, all = [];
    for (let i = 0; i < nO; i++) all.push([i, f.x + Math.sin(t * (0.15 + 0.1 * rnd(i, 4)) + rnd(i, 5) * 6.28) * f.w * 0.46, f.ground + deep * (0.12 + 0.62 * rnd(i, 6))]);
    all.sort((a, b) => a[2] - b[2]);
    for (const [i, x, y] of all) owl(ENEMIES.grunt, x, y, k * 0.62, mine ? 0 : Math.PI, i, hid(i) ? 0.25 : 1);
    if (p.fog) drawFog(ctx, f.x, f.ground, f.w, t);
    if (p.cat) drawBeast(ctx, 'cat', f.x - dir * f.w * 0.4, f.ground + deep * 0.3, f.r / 22, dir, t);
  }
  function drawBig(mine, x, y, r, p) {
    const u = mine ? scene.pulse : 0, k = r / 12;
    const a = phase === 'tap' && mine ? Math.PI / 2 : (mine ? 0 : Math.PI) + Math.sin(scene.t * 0.6 + (mine ? 0 : 2)) * 0.5;
    ctx.save(); ctx.translate(x, y + r * 0.07 * u); ctx.scale(k * (1 + 0.1 * u), k * (1 - 0.09 * u)); drawEnemyShape(ctx, OWL[mine ? 0 : 1], 0, 0, a, scene.t * 0.15, 0, OWL[mine ? 0 : 1].color); ctx.restore();
    if (p.horn) drawHorn(ctx, x + (mine ? 1 : -1) * r * 0.55, y + r * 0.35, r / 18, mine ? 1 : -1, p.horn);
  }
  let lastT = performance.now();
  function draw() {
    const now = performance.now(), dt = Math.min(0.1, (now - lastT) / 1000); lastT = now; scene.t += dt;
    updateTaps();
    const { w, h, t } = scene;
    if (!w || !h) return;
    scene.pulse = Math.max(0, scene.pulse - dt * 6);
    const zoomTo = phase === 'tap' && view ? 1 : 0; scene.zoom += (zoomTo - scene.zoom) * Math.min(1, dt * 7);
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0b1022'); g.addColorStop(1, '#28335c'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e2e8f0'; for (const [x, y, r, p] of stars) { ctx.globalAlpha = 0.3 + 0.4 * Math.abs(Math.sin(t * 0.7 + p)); ctx.fillRect(x, y, r, r); } ctx.globalAlpha = 1;
    const gy = farm(true).ground, dip = h * 0.09;
    ctx.fillStyle = '#17392b'; ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(0, gy); for (let x = 0; x <= w + 8; x += 8) ctx.lineTo(x, gy + (x > w * 0.25 && x < w * 0.75 ? dip * (0.5 - 0.5 * Math.cos((x / w - 0.25) * Math.PI * 4)) : 0)); ctx.lineTo(w, h); ctx.fill();
    ctx.strokeStyle = 'rgba(134,239,172,.22)'; ctx.lineWidth = 1.2; for (let x = 7; x < w; x += 19) { const y = gy + dip + 6 + (x * 7 % Math.max(8, h - gy - dip - 10)); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 2, y - 5); ctx.moveTo(x, y); ctx.lineTo(x + 2, y - 6); ctx.stroke(); }
    // a fence down the middle of the valley
    ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 3; for (let i = 0; i < 4; i++) { const y = gy + dip * 0.9 + i * (h - gy - dip) / 3; ctx.beginPath(); ctx.moveTo(w / 2, y); ctx.lineTo(w / 2, y - h * 0.06); ctx.stroke(); } ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(w / 2, gy + dip * 0.9 - h * 0.04); ctx.lineTo(w / 2, h); ctx.stroke();
    const G = cur || demo, a = view && cur ? me() : 0;
    drawFarm(false, G.players[1 - a], dt); drawFarm(true, G.players[a], dt);
    const f = farm(true); scene.ox = f.x; scene.oy = f.owlY;
    if (scene.zoom > 0.02) { // tapping: the big owl comes up close
      const z = scene.zoom, r = f.r + (Math.min(w * 0.2, h * 0.3) - f.r) * z, x = f.x + (w / 2 - f.x) * z, y = f.owlY + (h * 0.58 - f.owlY) * z;
      ctx.fillStyle = `rgba(9,12,24,${0.6 * z})`; ctx.fillRect(0, 0, w, h);
      const gl = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 2); gl.addColorStop(0, `rgba(253,224,71,${(0.22 + 0.2 * scene.pulse) * z})`); gl.addColorStop(1, 'rgba(253,224,71,0)'); ctx.fillStyle = gl; ctx.fillRect(0, 0, w, h);
      drawBig(true, x, y, r, G.players[a]); if (G.players[a].fog) drawFog(ctx, x, y + r, r * 4, t, 0.7);
      scene.ox = x; scene.oy = y - r * 0.6;
    }
    drawFx(dt);
  }
  function drawFx(dt) {
    for (const e of fx) {
      e.life -= dt;
      const u = Math.max(0, e.life / e.max);
      if (e.k === 'text') { e.y -= 45 * dt; ctx.globalAlpha = Math.min(1, u * 1.6); ctx.font = `800 ${e.size}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.strokeText(e.t, e.x, e.y); ctx.fillStyle = e.color; ctx.fillText(e.t, e.x, e.y); }
      else if (e.k === 'spark') { e.x += e.vx * dt; e.y += e.vy * dt; e.vy += 90 * dt; ctx.globalAlpha = u; ctx.fillStyle = e.color; ctx.beginPath(); ctx.arc(e.x, e.y, 2.4, 0, 6.29); ctx.fill(); }
      else if (e.k === 'glow') { if (e.wait > 0) { e.wait -= dt; continue; } const q = 1 - Math.min(1, u), s = q * q * (3 - 2 * q); ctx.globalAlpha = Math.sin(Math.min(1, q) * 3.14); ctx.fillStyle = '#fef08a'; ctx.beginPath(); ctx.arc(e.x0 + (e.x1 - e.x0) * s + Math.sin(q * 9 + e.x0) * 5, e.y0 + (e.y1 - e.y0) * s, 3, 0, 6.29); ctx.fill(); }
      else if (e.k === 'sneak') {
        const A = farm(e.from), B = farm(!e.from), q = 1 - u, dir = e.from ? 1 : -1, y = B.ground + (scene.h - B.ground) * 0.35, stop = B.x - dir * B.w * 0.36;
        const go = Math.min(1, q / 0.42), back = Math.max(0, (q - 0.55) / 0.45), run = back > 0;
        let x = A.x + (stop - A.x) * go, face = dir;
        if (run && (e.foiled || e.id === 'raccoon')) { x = stop + (A.x - stop) * back; face = -dir; }
        ctx.globalAlpha = Math.min(1, u * 6);
        if (e.id === 'fog') drawFog(ctx, x + (B.x - stop) * go, B.ground, B.w * (0.5 + 0.5 * go), scene.t, e.foiled ? 1 - Math.min(1, back * 2) : 1);
        else { drawBeast(ctx, e.id, x, y, A.r / 20, face, scene.t, true); if (run && e.id === 'raccoon' && !e.foiled) { ctx.fillStyle = '#d9a441'; ctx.beginPath(); ctx.arc(x + face * 2, y - A.r * 0.65, A.r * 0.3, 0, 6.29); ctx.fill(); } }
        if (e.foiled && q > 0.36) drawScarecrow(ctx, B.x - dir * B.w * 0.26, B.ground + B.r * 0.7, B.r / 15 * Math.min(1, (q - 0.36) * 12));
      }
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
    ({ owlet: () => o(ENEMIES.grunt, 1.5, 18), night: () => o(ENEMIES.wisp, 1.05), horned: () => o(ENEMIES.boss, 1.05, 20), horn: () => drawHorn(c, 8, 17, 1.6, 1, 0), scare: () => drawScarecrow(c, 17, 33, 0.88),
      cat: () => drawBeast(c, 'cat', 18, 20, 0.82, 1, 0.5), raccoon: () => drawBeast(c, 'raccoon', 18, 20, 0.82, 1, 0.5), fog: () => { c.fillStyle = '#cbd5e1'; for (const [x, y, w, o] of [[15, 11, 18, .55], [20, 17, 24, .9], [14, 23, 20, .7]]) { c.globalAlpha = o; roundRectPath(c, x - w / 2, y - 2.2, w, 4.4, 2.2); c.fill(); } } })[it.id]();
  }

  const frame = () => { draw(); requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  fromHash();
  // for testing in the console
  window.hootforhoot = { R, get view() { return view; }, get cur() { return cur; }, get phase() { return phase; }, get turn() { return turn; }, get link() { return link; }, demo, draw, tapOnce, buy, scene, fx };
})();
