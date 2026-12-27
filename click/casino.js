'use strict';
// The Velvet Owl: Owl Clicker's casino. Three tables that unlock one after the
// other, and a story: one of the staff is a mole (a real one, in an owl suit)
// rigging the tables so the police will shut the place. The rules at the top
// have no drawing in them, so Node can run them; create(api) is the card on screen.
(root => {
  // ---- the rules ---------------------------------------------------------------
  // Night Reels: three reels of 20 stops. Three alike pays best, two alike a little.
  const SYM = [
    { icon: '🦉', n: 1, three: 100, two: 8 },
    { icon: '🌕', n: 2, three: 40, two: 3 },
    { icon: '⭐', n: 3, three: 20, two: 2 },
    { icon: '🐭', n: 4, three: 10, two: 1 },
    { icon: '🍄', n: 5, three: 7, two: 1 },
    { icon: '🌰', n: 5, three: 5, two: 1 },
  ];
  const STOPS = SYM.flatMap((s, i) => Array(s.n).fill(i));
  const spin = (rnd = Math.random) => [0, 1, 2].map(() => STOPS[Math.floor(rnd() * STOPS.length)]);
  function payOf([a, b, c]) { // what the bet is multiplied by
    if (a === b && b === c) return SYM[a].three;
    if (a === b || a === c) return SYM[a].two;
    return b === c ? SYM[b].two : 0;
  }
  // Cards are 0 to 51: thirteen of each suit, 2 up to ace.
  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'], SUITS = ['♠', '♥', '♣', '♦'];
  const rank = c => c % 13;
  const cardName = c => RANKS[rank(c)] + SUITS[Math.floor(c / 13)];
  function deck(rnd = Math.random) {
    const d = Array.from({ length: 52 }, (_, i) => i);
    for (let i = 51; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
    return d;
  }
  // High-Low: each call pays what the cards left in the deck say it should, and 2% more.
  const HL_KEEP = 1.02;
  function hlOdds(d, cur) {
    const hi = d.filter(c => rank(c) > rank(cur)).length, lo = d.filter(c => rank(c) < rank(cur)).length;
    const x = n => n ? Math.max(1.02, Math.round(HL_KEEP * (hi + lo) / n * 100) / 100) : 0;
    return { hi: x(hi), lo: x(lo) };
  }
  // Blackjack: one deck, the dealer stands on 17, a blackjack pays 3 to 2.
  function total(hand) {
    let n = 0, aces = 0;
    for (const c of hand) { const r = rank(c); if (r === 12) { aces++; n += 11; } else n += r >= 8 ? 10 : r + 2; }
    while (n > 21 && aces) { n -= 10; aces--; }
    return n;
  }
  const natural = h => h.length === 2 && total(h) === 21;
  function dealerPlays(d, hand) { while (total(hand) < 17) hand.push(d.pop()); }
  // Chips back for each chip bet: 0 lost, 1 a push, 2 a win, 2.5 a blackjack.
  function settleBJ(you, them) {
    const a = total(you), b = total(them);
    if (a > 21) return 0;
    if (natural(you)) return natural(them) ? 1 : 2.5;
    if (natural(them)) return 0;
    return b > 21 || a > b ? 2 : a === b ? 1 : 0;
  }

  // ---- the story ----------------------------------------------------------------
  // Each of the staff wears one or two of three things. Each table gives up one clue
  // about what the mole wears, so the three together always leave one name.
  const TRAITS = {
    hat: { name: 'Hat', yes: 'A scrap of felt. The mole wears a hat.', no: 'Mud on the hat stand, but no hat missing. The mole doesn’t wear a hat.' },
    specs: { name: 'Glasses', yes: 'A tiny cracked lens. The mole wears glasses.', no: 'A note, held right up to the nose to read it. The mole doesn’t wear glasses.' },
    tie: { name: 'Bow tie', yes: 'A bow tie clip, covered in dirt. The mole wears a bow tie.', no: 'A spare bow tie, still in its box. The mole doesn’t wear a bow tie.' },
  };
  const STAFF = [
    { id: 'bruno', name: 'Bruno', job: 'Doorman', color: '#a86b3c', hat: 1, specs: 0, tie: 0 },
    { id: 'olive', name: 'Olive', job: 'Cashier', color: '#8fae6b', hat: 0, specs: 1, tie: 0 },
    { id: 'coco', name: 'Coco', job: 'Singer', color: '#e58fb1', hat: 0, specs: 0, tie: 1 },
    { id: 'pip', name: 'Pip', job: 'Dealer', color: '#c9915e', hat: 0, specs: 1, tie: 1 },
    { id: 'rocco', name: 'Rocco', job: 'Barkeeper', color: '#9db4d6', hat: 1, specs: 0, tie: 1 },
    { id: 'dot', name: 'Dot', job: 'Pianist', color: '#e2c26a', hat: 1, specs: 1, tie: 0 },
  ];
  const TABLES = [
    { id: 'reels', name: 'Night Reels', goal: 400, stake: 100, watch: 'When a muddy paw grabs a reel, tap it.' },
    { id: 'hl', name: 'High-Low', goal: 800, stake: 250, watch: 'Tap the face-down card when its back has mud on it.' },
    { id: 'bj', name: 'Blackjack', goal: 2000, stake: 600, watch: 'One deck. Tap a card that turns up twice.' },
  ];
  const CATCHES = 3, BETS = [10, 25, 100, 250, 0], MATCH_TO = 5, OWL_PRICE = 500, HOUSE_X = 3, POLICE_FRENZY = 20;
  const pickFrom = (a, rnd = Math.random) => a[Math.floor(rnd() * a.length)];
  // act: 0 to 2 the three tables, 3 choosing a side, 4 naming the mole, 5 the big
  // game, 6 done. gave: who got each clue. ends: how often each ending was reached.
  const blank = () => ({ seen: false, chips: 200, bet: 10, act: 0, mole: pickFrom(STAFF).id, order: ['hat', 'specs', 'tie'].sort(() => Math.random() - 0.5),
    caught: [0, 0, 0], reached: [false, false, false], since: 0, clues: 0, gave: [], crossed: [], side: null, wrong: 0, score: [0, 0],
    ends: { house: 0, police: 0 }, tab: 0, scene: 'hello', round: null, owls: 0, naturals: 0 });
  // The same casino again with a new mole. Chips, endings and tables stay.
  function again(c) {
    const n = blank();
    for (const k of ['seen', 'chips', 'bet', 'ends', 'owls', 'naturals']) n[k] = c[k];
    n.reached = [true, true, true];
    n.scene = 'helloAgain';
    return n;
  }
  const head = (c, side) => c.gave.filter(g => g === side).length;
  const ended = c => c.ends.house + c.ends.police > 0;
  const tableOpen = (c, i) => ended(c) || i <= c.act;
  const rules = { SYM, spin, payOf, deck, hlOdds, rank, total, natural, dealerPlays, settleBJ, STAFF, TRAITS, TABLES, blank, again, HL_KEEP, MATCH_TO, HOUSE_X, POLICE_FRENZY };

  // ---- faces ----------------------------------------------------------------------
  function face(ctx, who, x, y, size) {
    ctx.save(); ctx.translate(x, y); ctx.scale(size / 34, size / 34);
    if (who === 'mole') drawMole(ctx);
    else {
      const s = STAFF.find(q => q.id === who) || { plume: { color: '#a78bda', plume: 1 }, tuft: { color: '#7f93b8', cap: 1 } }[who];
      if (s.plume) { ctx.translate(0, 2.4); ctx.scale(0.88, 0.88); } // room for the feather
      drawEnemyShape(ctx, { r: 12, shape: 'owlet', color: s.color }, 0, 0, Math.PI / 2, 0, 0, s.color);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (s.specs) {
        ctx.strokeStyle = '#111827'; ctx.lineWidth = 1.5;
        for (const d of [-1, 1]) { ctx.beginPath(); ctx.arc(d * 4.8, -2.4, 4.9, 0, 7); ctx.stroke(); }
      }
      if (s.hat) {
        ctx.fillStyle = '#1f2937'; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 0.6;
        ctx.beginPath(); ctx.rect(-6.5, -17.5, 13, 8.5); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#e11d48'; ctx.fillRect(-6.2, -11.6, 12.4, 2.2);
        ctx.fillStyle = '#1f2937'; ctx.beginPath(); ctx.ellipse(0, -9, 10.5, 1.7, 0, 0, 7); ctx.fill(); ctx.stroke();
      }
      if (s.tie) {
        ctx.fillStyle = '#ef4444'; ctx.strokeStyle = '#450a0a'; ctx.lineWidth = 0.7;
        for (const d of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, 7.5); ctx.lineTo(d * 6, 4.2); ctx.lineTo(d * 6, 10.8); ctx.closePath(); ctx.fill(); ctx.stroke(); }
        ctx.beginPath(); ctx.arc(0, 7.5, 1.7, 0, 7); ctx.fill(); ctx.stroke();
      }
      if (s.plume) { // a headband with a tall pink feather
        ctx.save(); ctx.translate(3, -10.5); ctx.rotate(0.35);
        ctx.fillStyle = '#f472b6'; ctx.strokeStyle = '#831843'; ctx.lineWidth = 0.6;
        ctx.beginPath(); ctx.moveTo(0, 1); ctx.bezierCurveTo(-5, -3, -4, -9, 1.5, -11); ctx.bezierCurveTo(5.5, -8, 5, -3, 0, 1); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, 1); ctx.quadraticCurveTo(-0.6, -5, 1, -9); ctx.stroke();
        ctx.restore();
        ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.7; ctx.beginPath(); ctx.arc(0, 3, 14, -2.2, -0.94); ctx.stroke();
      }
      if (s.cap) {
        ctx.fillStyle = '#1e3a8a'; ctx.strokeStyle = '#0b1530'; ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.moveTo(-9, -9); ctx.quadraticCurveTo(-12, -17, 0, -17); ctx.quadraticCurveTo(12, -17, 9, -9); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#0b1530'; ctx.beginPath(); ctx.ellipse(0, -8.8, 9.5, 1.9, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(0, -13, 1.9, 0, 7); ctx.fill();
      }
    }
    ctx.restore();
  }
  // The mole's paw, reaching up over a reel: a dark furry arm, a pink palm and big claws.
  const PAW = '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M30 104 34 62h34l4 42z" fill="#3f3a45" stroke="#0f0d12" stroke-width="3"/>' +
    [[22, 44, -34], [35, 30, -14], [51, 25, 0], [67, 30, 14], [80, 44, 34]].map(([x, y, a]) => `<g transform="translate(${x} ${y}) rotate(${a})"><rect x="-7" y="-4" width="14" height="28" rx="7" fill="#f29aac" stroke="#7c2d3e" stroke-width="2.5"/><path d="M-5 1Q-4-20 0-24 4-20 5 1z" fill="#fff7ed" stroke="#78716c" stroke-width="1.5"/></g>`).join('') +
    '<ellipse cx="51" cy="58" rx="28" ry="21" fill="#f29aac" stroke="#7c2d3e" stroke-width="2.5"/><g fill="#6b4423"><circle cx="40" cy="62" r="8"/><circle cx="63" cy="53" r="6"/><circle cx="57" cy="70" r="4.5"/><circle cx="33" cy="49" r="3.5"/></g></svg>';
  // The mole, halfway out of the owl suit.
  function drawMole(ctx) {
    const oval = (x, y, a, b, f) => { ctx.fillStyle = f; ctx.beginPath(); ctx.ellipse(x, y, a, b, 0, 0, 7); ctx.fill(); };
    ctx.lineCap = 'round';
    oval(0, 0, 12, 13, '#3f3a45');
    oval(0, 6, 8.5, 6.5, '#57505f');
    oval(-5, -5, 1.2, 1.4, '#05060a'); oval(5, -5, 1.2, 1.4, '#05060a');
    oval(-4.6, -5.5, 0.4, 0.4, '#fff'); oval(5.4, -5.5, 0.4, 0.4, '#fff');
    oval(0, 0.5, 5.6, 4.2, '#6b6374'); oval(0, -1.6, 2.7, 2.1, '#f9a8b8');
    ctx.strokeStyle = '#1c1a20'; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.arc(0, 1.2, 2.6, 0.3, 2.84); ctx.stroke();
    ctx.lineWidth = 0.4;
    for (const d of [-1, 1]) for (const k of [-1, 0, 1]) { ctx.beginPath(); ctx.moveTo(d * 4, 0.5 + k); ctx.lineTo(d * 11, 0.5 + k * 3); ctx.stroke(); }
    oval(0, 13.5, 13, 4.5, '#b98552'); // the suit, round the middle
    ctx.fillStyle = '#d9a873'; for (let i = -4; i <= 4; i++) { ctx.beginPath(); ctx.arc(i * 2.8, 11.5, 1.8, 0, Math.PI); ctx.fill(); }
    for (const d of [-1, 1]) { // big pink digging paws
      oval(d * 10, 7.5, 3.6, 3, '#f9a8b8');
      ctx.strokeStyle = '#fff1f2'; ctx.lineWidth = 1;
      for (const k of [-1, 0, 1]) { ctx.beginPath(); ctx.moveTo(d * 10 + k * 1.8, 5.4); ctx.lineTo(d * 10 + k * 2.3, 3); ctx.stroke(); }
    }
  }

  // ---- the card on screen -----------------------------------------------------------
  // api: get() the casino's state, save(), fmt, toast, journal, sfx, won(side), sendOwl()
  function create(api) {
    const $ = s => document.querySelector(s), el = $('#casino'), body = $('#casBody');
    const C = () => api.get(), sfx = api.sfx;
    const isOpen = () => !el.classList.contains('hidden');
    let view = 'table';            // or 'staff'
    let msg = '', tone = '';       // the line under the table
    let busy = false, held = 0;    // something is moving; chips won that haven't landed yet
    let reels = [0, 1, 2], rolling = [false, false, false], paw = -1, paws = 0, seen = 0; // seen: dealer cards shown so far
    let token = 0;                 // stops timers from a card that's been closed
    const later = (ms, fn) => { const t = token; setTimeout(() => { if (t === token) fn(); }, ms); };
    const n = v => Math.floor(v).toLocaleString();
    const say = (m, t = '') => { msg = m; tone = t; };
    const live = r => !!r && !r.done;
    const staff = id => STAFF.find(s => s.id === id);
    const bet = () => { const c = C(); return c.bet ? Math.min(c.bet, c.chips) : c.chips; };
    const minBet = BETS[0];
    // chips over the table's goal count once the hand is over
    function gain(v) { C().chips += v; }
    function settle() {
      const c = C();
      if (c.act < 3 && !live(c.round) && c.chips >= TABLES[c.act].goal) c.reached[c.act] = true;
      api.save();
    }
    const clueReady = c => c.act < 3 && c.caught[c.act] >= CATCHES && c.reached[c.act];
    // Is the table being tampered with this time? Never too long without.
    function rigged(table, p, most) {
      const c = C();
      if (c.act !== table || c.caught[table] >= CATCHES) return false;
      if (++c.since < most && Math.random() >= p) return false;
      c.since = 0;
      return true;
    }
    function caughtIt(prize) {
      const c = C();
      c.caught[c.act]++;
      gain(prize);
      sfx.golden();
      say(`Caught it! <b>+${n(prize)}</b> chips`, 'win');
      settle(); draw();
    }

    // ---- Night Reels
    function doSpin() {
      const c = C(), b = bet();
      if (busy || b < 1 || c.chips < b) return;
      const got = spin(), x = payOf(got), win = Math.round(b * x);
      c.chips += win - b; held = win; // decided and saved now; the reels only show it
      busy = true; paw = -1; rolling = [true, true, true]; say('');
      api.save(); draw(); sfx.flipStart();
      const t = token, roll = setInterval(() => {
        if (t !== token || !rolling.some(Boolean)) { clearInterval(roll); return; }
        rolling.forEach((r, i) => { if (r) { reels[i] = pickFrom(STOPS); const e = body.querySelector(`[data-reel="${i}"] span`); if (e) e.textContent = SYM[reels[i]].icon; } });
      }, 70);
      [500, 850, 1200].forEach((ms, i) => later(ms, () => {
        rolling[i] = false; reels[i] = got[i]; sfx.flipTick();
        const e = body.querySelector(`[data-reel="${i}"]`);
        if (e) { e.classList.remove('rolling'); e.firstChild.textContent = SYM[got[i]].icon; }
        if (i < 2) return;
        busy = false; held = 0; settle();
        if (win > b) { say(`<b>+${n(win - b)}</b> chips`, 'win'); if (x >= 5) sfx.win(); else sfx.buy(); }
        else if (win) say('Your bet back'); else say('Nothing this time');
        if (rigged(0, 0.28, 6)) {
          paw = Math.floor(Math.random() * 3); sfx.squeak();
          const mine = ++paws;
          later(3000, () => { if (paw >= 0 && mine === paws) { paw = -1; draw(); } });
        }
        draw();
      }));
    }

    // ---- High-Low
    function hlDeal() {
      const c = C(), b = bet();
      if (busy || b < 1) return;
      c.chips -= b;
      const d = deck();
      c.round = { g: 'hl', deck: d, cur: d.pop(), pot: b, bet: b, calls: 0, mud: rigged(1, 0.2, 7) };
      say(''); sfx.buy(); api.save(); draw('cur');
    }
    function hlCall(up) {
      const c = C(), r = c.round;
      if (busy || !live(r) || r.g !== 'hl') return;
      const odds = hlOdds(r.deck, r.cur), x = up ? odds.hi : odds.lo;
      if (!x) return;
      const was = r.cur; r.cur = r.deck.pop();
      const d = rank(r.cur) - rank(was);
      sfx.flipTick();
      if (d === 0) say('The same. Call again');
      else if (d > 0 === up) { r.calls++; r.pot = Math.floor(r.pot * x); say(`Right! <b>${n(r.pot)}</b> in the pot`, 'win'); sfx.coachStep(); }
      else { r.done = true; r.pot = 0; say(`${up ? 'Lower' : 'Higher'}. The house takes the pot`, 'lose'); sfx.lose(); }
      r.mud = !r.done && rigged(1, 0.2, 7);
      settle(); draw('cur');
    }
    function hlTake() {
      const c = C(), r = c.round;
      if (!live(r) || r.g !== 'hl' || !r.calls) return;
      gain(r.pot); r.done = true; r.mud = false;
      say(`<b>+${n(r.pot - r.bet)}</b> chips`, 'win'); sfx.win();
      settle(); draw();
    }
    function hlBack() {
      const c = C(), r = c.round;
      if (!live(r) || r.g !== 'hl' || c.act !== 1 || c.caught[1] >= CATCHES) return;
      if (r.mud) { r.mud = false; caughtIt(r.bet * 2); } else wrongCall('That card is clean');
    }
    function wrongCall(what) { // so tapping everything doesn't pay
      const c = C(), fine = Math.min(minBet, c.chips);
      c.chips -= fine; sfx.lose();
      say(fine ? `${what}. The house fines you <b>${fine}</b>` : what, 'lose');
      api.save(); draw();
    }

    // ---- Blackjack (and the big game, which is the same table with points for chips)
    function bjDeal(match) {
      const c = C(), b = match ? 0 : bet();
      if (busy || (!match && b < 1)) return;
      c.chips -= b;
      const d = deck(), you = [d.pop()], them = [d.pop()];
      you.push(d.pop()); them.push(d.pop());
      if (!match && rigged(2, 0.24, 7)) { // a second copy of a card, slipped in from up a sleeve
        if (Math.random() < 0.5) them[0] = you[Math.random() < 0.5 ? 0 : 1]; else you[1] = you[0];
      }
      c.round = { g: 'bj', deck: d, you, them, bet: b, match, x2: false };
      seen = 1; say(''); sfx.buy();
      if (natural(you) || natural(them)) bjEnd(); else { api.save(); draw('deal'); }
    }
    function bjHit() {
      const r = C().round;
      if (busy || !live(r) || r.g !== 'bj') return;
      r.you.push(r.deck.pop()); sfx.flipTick();
      if (total(r.you) >= 21) bjEnd('hit'); else { api.save(); draw('hit'); }
    }
    function bjDouble() {
      const c = C(), r = c.round;
      if (busy || !live(r) || r.g !== 'bj' || r.you.length !== 2 || c.chips < r.bet) return;
      c.chips -= r.bet; r.bet *= 2; r.x2 = true;
      r.you.push(r.deck.pop()); sfx.flipTick(); bjEnd('hit');
    }
    // The hand is decided and paid at once; then the dealer's cards turn over one by one.
    function bjEnd(fresh) {
      const c = C(), r = c.round;
      if (total(r.you) <= 21 && !natural(r.you)) dealerPlays(r.deck, r.them);
      const x = settleBJ(r.you, r.them), pay = Math.floor(r.bet * x);
      r.done = true; r.x = x;
      if (r.match) {
        const pts = r.x2 || x === 2.5 ? 2 : 1;
        if (x > 1) c.score[0] += pts; else if (x < 1) c.score[1] += pts;
        r.pts = x === 1 ? 0 : pts;
      } else gain(pay);
      if (x === 2.5) c.naturals++;
      held = pay; busy = true; api.save(); draw(fresh || 'deal');
      const bust = total(r.you) > 21;
      const step = () => {
        if (seen < r.them.length && !bust) { seen++; sfx.flipTick(); draw('them'); later(550, step); return; }
        seen = r.them.length; busy = false; held = 0; settle();
        const t = total(r.them), pts = r.pts === 2 ? '2 points' : '1 point';
        if (x === 1) say('A push: same total');
        else if (x > 1) { say(`${x === 2.5 ? 'Blackjack!' : t > 21 ? `${other(r)} busts.` : `${total(r.you)} beats ${t}.`} <b>${r.match ? `${pts} to you` : `+${n(pay - r.bet)} chips`}</b>`, 'win'); sfx.win(); }
        else { say(`${bust ? 'Bust.' : natural(r.them) ? `${other(r)} has blackjack.` : `${t} beats ${total(r.you)}.`} ${r.match ? `<b>${pts} to ${other(r)}</b>` : ''}`, 'lose'); sfx.lose(); }
        draw();
      };
      later(fresh ? 550 : 700, step);
    }
    const other = r => !r.match ? 'Dealer' : C().side === 'house' ? 'The mole' : 'Plume';
    function bjTap(card) {
      const c = C(), r = c.round;
      if (busy || !r || r.g !== 'bj' || r.match || r.called || c.act !== 2 || c.caught[2] >= CATCHES) return;
      const out = r.you.concat(r.them.slice(0, seen));
      if (out.filter(q => q === card).length > 1) {
        const back = r.done ? 0 : r.bet; // a live hand is called off and the bet comes back
        r.called = r.done = true;
        c.chips += back; seen = r.them.length;
        caughtIt(Math.max(minBet, r.bet) * 2);
      } else if (!r.done) wrongCall(`There’s only one ${cardName(card)}`);
    }

    // ---- the story
    const plume = (text, buttons) => ({ who: 'plume', name: 'Madame Plume', text, buttons });
    const tuft = (text, buttons) => ({ who: 'tuft', name: 'Inspector Tuft', text, buttons });
    const mole = () => staff(C().mole);
    const goTable = i => () => { C().tab = i; view = 'table'; C().scene = null; };
    const go = id => () => { C().scene = id; };
    function clueText(i) { const c = C(), t = c.order[i]; return TRAITS[t][mole()[t] ? 'yes' : 'no']; }
    const give = side => () => {
      const c = C();
      c.gave.push(side);
      gain(TABLES[c.act].stake);
      c.act++;
      c.round = null; c.since = 0;
      c.scene = c.act < 3 ? (side === 'house' ? 'openHouse' : 'openPolice') : 'choose';
    };
    const pick = side => () => { const c = C(); c.side = side; c.act = 4; c.wrong = 0; c.scene = null; view = 'staff'; chosen = null; verdict = ''; };
    const startMatch = () => { const c = C(); c.act = 5; c.score = [head(c, c.side), Math.min(3, c.wrong)]; c.round = null; c.tab = 2; view = 'table'; c.scene = null; say(''); };
    const OPENING = ['', 'High-Low is open. The deck gets marked: look for mud on the backs of the cards.', 'Blackjack is open. It’s one deck, so no card should ever turn up twice.'];
    const ahead = side => { const h = head(C(), side); return h ? `${h} ${h === 1 ? 'point' : 'points'} ahead` : 'no head start'; };
    const SCENES = {
      hello: () => plume('Welcome to the Velvet Owl! I have a problem, dear. One of my staff is a <b>mole</b>, rigging my tables so the police will shut me down. Play a while. If you see a muddy paw grab a reel, tap it.', [[`Take ${C().chips} chips`, goTable(0)]]),
      helloAgain: () => plume(`${C().ends.police ? 'They let me out, dear. The handcuffs kept falling off.' : 'You won’t believe it, dear.'} And now there’s <b>another mole</b>. Would you keep an eye on my tables again?`, [['Let’s play', goTable(0)]]),
      clue: () => ({ who: null, name: 'You found a clue', text: clueText(C().act), buttons: [['Next', C().act || ended(C()) ? go('tell') : go('meet')]] }),
      meet: () => tuft('Psst. Inspector Tuft, Owl Police. The mole works for <b>me</b>. This casino has been crooked for years and I mean to close it. Bring what you find to me instead.', [['Next', go('tell')]]),
      tell: () => ({ who: null, name: 'Who gets the clue?', text: `Either one pays ${TABLES[C().act].stake} chips. Each clue gives that side a head start in the big game at the end, and you can still change sides then.`, buttons: [['Madame Plume', give('house')], ['Inspector Tuft', give('police')]] }),
      openHouse: () => plume(`Good work, dear. ${OPENING[C().act]}`, [[`Play ${TABLES[C().act].name}`, goTable(C().act)]]),
      openPolice: () => tuft(`Not a word to Plume. ${OPENING[C().act]}`, [[`Play ${TABLES[C().act].name}`, goTable(C().act)]]),
      choose: () => ({ who: null, name: 'Whose side are you on?', text: `Tonight is the big game, and you know enough to find the mole.<br><br><b>Protect the casino</b>: unmask the mole, then beat it at blackjack (${ahead('house')}).<br><br><b>Double-cross the casino</b>: team up with the mole, then keep Madame Plume at the table while it opens her safe (${ahead('police')}).`, buttons: [['Protect the casino', pick('house')], ['Double-cross it', pick('police')]] }),
      unmasked: () => C().side === 'house'
        ? { who: 'mole', name: `${mole().name} is a mole`, text: `The feathers come off, and there it is: an actual mole in an owl suit. “One game of blackjack,” it says. “Beat me and I’ll go back underground.”`, buttons: [['Deal the cards', startMatch]] }
        : { who: 'mole', name: `${mole().name} is a mole`, text: `${mole().name} lifts the mask an inch. An actual mole winks at you. “Keep Plume playing,” it whispers. “I’ll dig up to the safe.”`, buttons: [['Sit down with Plume', startMatch]] },
      winHouse: () => plume(`The mole is back underground and the Inspector went home with nothing. The Velvet Owl is safe, and you’re a partner now, dear.${C().ends.house > 1 ? '' : `<br><br><b>Your share of the house: ×${HOUSE_X} hoots on every farm, for good.</b>`}`, [['Back to the tables', goTable(0)]]),
      winPolice: () => tuft(`The safe was full of loaded dice! Plume is in the world’s smallest handcuffs. The casino opens again tomorrow with an honest owl in charge: you.${C().ends.police > 1 ? '' : `<br><br><b>The police band plays for your farm: hoot frenzies are now ×${POLICE_FRENZY} instead of ×7, for good.</b>`}`, [['Back to the tables', goTable(0)]]),
      lost: () => ({ who: C().side === 'house' ? 'mole' : 'plume', name: C().side === 'house' ? 'The mole wins this one' : 'Madame Plume wins this one', text: C().side === 'house' ? '“Ha! Feathers and all. Want another go?”' : '“Leaving so soon, dear? Sit. One more game.” The mole is still digging.', buttons: [['Play again', startMatch]] }),
    };
    function matchOver() {
      const c = C(), won = c.score[0] >= MATCH_TO;
      if (!won) { c.round = null; c.scene = 'lost'; return; }
      c.ends[c.side]++;
      c.act = 6; c.round = null; c.scene = c.side === 'house' ? 'winHouse' : 'winPolice';
      if (c.side === 'police') { el.classList.add('raid'); setTimeout(() => el.classList.remove('raid'), 6000); }
      api.won(c.side, mole().name);
    }

    // ---- naming the mole
    let chosen = null, verdict = '';
    function tapStaff(id) {
      const c = C();
      if (c.act === 4) { chosen = chosen === id ? null : id; verdict = ''; }
      else { const i = c.crossed.indexOf(id); if (i >= 0) c.crossed.splice(i, 1); else c.crossed.push(id); }
      sfx.flipTick(); api.save(); draw();
    }
    function nameMole() {
      const c = C(), s = staff(chosen);
      if (c.act !== 4 || !s) return;
      if (s.id === c.mole) { c.scene = 'unmasked'; sfx.fanfare(); }
      else {
        c.wrong++; if (!c.crossed.includes(s.id)) c.crossed.push(s.id);
        verdict = c.side === 'house' ? `${s.name} is all owl, and very hurt. The mole gets a point.` : `${s.name} is all owl, and tells Plume. She gets a point.`;
        chosen = null; sfx.lose();
      }
      api.save(); draw();
    }

    // ---- drawing it
    const esc = s => String(s);
    const btn = (a, label, cls = '', off = false) => `<button data-a="${a}" class="${cls}" ${off ? 'disabled' : ''}>${label}</button>`;
    const cardHtml = (c, i, { back = false, mud = false, tap = '', anim = false } = {}) => {
      const red = Math.floor(c / 13) % 2 === 1;
      return `<button class="pc${back ? ' back' : red ? ' red' : ''}${anim ? ' new' : ''}" ${tap ? `data-a="${tap}"` : 'tabindex="-1"'} aria-label="${back ? (mud ? 'Face-down card with mud on it' : 'Face-down card') : cardName(c)}">${back ? `<i></i>${mud ? '<em>🐾</em>' : ''}` : `<b>${RANKS[rank(c)]}</b><span>${SUITS[Math.floor(c / 13)]}</span>`}</button>`;
    };
    function betRow() {
      const c = C();
      return `<div class="seg cas-bets" role="group" aria-label="Your bet">${BETS.map(b => `<button data-a="bet:${b}" class="${c.bet === b ? 'active' : ''}" ${b > c.chips ? 'disabled' : ''}>${b || 'All'}</button>`).join('')}</div>`;
    }
    const broke = c => c.chips < minBet && !live(c.round) && !busy;
    const askRow = () => `<div class="cas-row">${btn('ask', `Ask for ${TABLES[Math.min(2, C().act)].stake} more chips`, 'primary')}</div>`;
    function objective(c) {
      if (c.act < 3) {
        if (clueReady(c) && !live(c.round) && !busy) return btn('clue', 'You found a clue. Take a look ›', 'cas-go');
        const T = TABLES[c.act], k = c.caught[c.act];
        return `<p>${k < CATCHES ? T.watch : 'Caught enough. Now win some chips.'}</p><p class="cas-goal"><span class="${k >= CATCHES ? 'ok' : ''}"><i>🐾</i> ${k} of ${CATCHES}</span><span class="${c.reached[c.act] ? 'ok' : ''}">${c.reached[c.act] ? '✓ ' : ''}Reach ${n(T.goal)} chips</span></p>`;
      }
      if (c.act === 3) return btn('choose', 'Whose side are you on? ›', 'cas-go');
      if (c.act === 4 && view === 'staff') return `<p>${verdict || (c.side === 'house' ? 'Which one is the mole?' : 'Which one is the mole? Even the Inspector can’t tell. It’s a very good suit.')}</p>`;
      if (c.act === 4) return btn('staff', c.side === 'house' ? 'Point out the mole ›' : 'Find the mole and team up ›', 'cas-go');
      if (c.act === 5) return '';
      return `<div class="cas-row">${btn('owl', `Golden owl: ${OWL_PRICE} chips`, '', c.chips < OWL_PRICE)}${btn('again', 'New mole, new story')}</div>`;
    }
    function tableHtml(c, fresh) {
      const r = c.round, id = c.act === 5 ? 'bj' : TABLES[c.tab].id;
      const line = `<p class="cas-msg ${tone}" role="status">${msg || '&nbsp;'}</p>`;
      const wrap = (felt, ctl) => `<div class="cas-table"><div class="cas-felt">${felt}${line}</div><div class="cas-ctl">${ctl}</div></div>`;
      if (id === 'reels') {
        const felt = `<div class="reels">${reels.map((s, i) => `<div class="reel${rolling[i] ? ' rolling' : ''}" data-reel="${i}"><span>${SYM[s].icon}</span>${paw === i ? `<button class="paw" data-a="paw" aria-label="A muddy paw">${PAW}</button>` : ''}</div>`).join('')}</div>
          <table class="pays"><tr>${SYM.map(s => `<td>${s.icon}</td>`).join('')}</tr><tr>${SYM.map(s => `<td>×${s.three}</td>`).join('')}</tr></table>`;
        return wrap(felt, broke(c) ? askRow() : betRow() + `<div class="cas-row">${btn('spin', 'Spin', 'primary', busy || c.chips < 1)}</div>`);
      }
      if (id === 'hl') {
        const mine = r && r.g === 'hl' ? r : null, on = live(mine), o = on ? hlOdds(mine.deck, mine.cur) : null;
        const felt = `<div class="hl"><div class="hand">${mine ? cardHtml(mine.cur, 0, { anim: fresh === 'cur' }) : '<span class="pc gap"></span>'}${cardHtml(0, 1, { back: true, mud: on && mine.mud, tap: 'back' })}</div>
          <p class="cas-pot">${on ? `Pot <b>${n(mine.pot)}</b>` : 'Is the next card higher or lower?'}</p></div>`;
        if (on) return wrap(felt, `<div class="cas-row">${btn('hi', `Higher <small>${o.hi ? `×${o.hi.toFixed(2)}` : '–'}</small>`, '', !o.hi)}${btn('lo', `Lower <small>${o.lo ? `×${o.lo.toFixed(2)}` : '–'}</small>`, '', !o.lo)}</div><div class="cas-row">${btn('take', `Take ${n(mine.pot)}`, 'primary', !mine.calls)}</div>`);
        return wrap(felt, otherHand(c, 'hl') || (broke(c) ? askRow() : betRow() + `<div class="cas-row">${btn('hldeal', 'Deal', 'primary', c.chips < 1)}</div>`));
      }
      const mine = r && r.g === 'bj' ? r : null, on = live(mine), match = c.act === 5;
      const hand = (cards, from) => cards.map((q, i) => cardHtml(q, i, { back: from === 'them' && i >= seen, tap: match || from === 'them' && i >= seen ? '' : `card:${q}`,
        anim: fresh === 'deal' || (fresh === 'hit' && from === 'you' && i === cards.length - 1) || (fresh === 'them' && from === 'them' && i === seen - 1) })).join('');
      const themShown = mine ? mine.them.slice(0, Math.max(2, seen)) : [];
      const felt = `<div class="bj">${match ? `<p class="cas-score"><span>You <b>${shownScore(c, 0)}</b></span><span>First to ${MATCH_TO}</span><span>${other({ match: true })} <b>${shownScore(c, 1)}</b></span></p>` : ''}
        <p class="cas-who">${match ? other({ match: true }) : 'Dealer'} <b>${mine ? total(mine.them.slice(0, seen)) : ''}</b></p><div class="hand${themShown.length > 4 ? ' many' : ''}">${mine ? hand(themShown, 'them') : '<span class="pc gap"></span><span class="pc gap"></span>'}</div>
        <p class="cas-who">You <b>${mine ? total(mine.you) : ''}</b></p><div class="hand${mine && mine.you.length > 4 ? ' many' : ''}">${mine ? hand(mine.you, 'you') : '<span class="pc gap"></span><span class="pc gap"></span>'}</div></div>`;
      if (on || (busy && mine)) return wrap(felt, `<div class="cas-row">${btn('hit', 'Hit', '', !on)}${btn('stand', 'Stand', '', !on)}</div><div class="cas-row">${btn('double', match ? 'Double <small>2 points</small>' : `Double <small>+${n(on ? mine.bet : 0)}</small>`, '', !on || mine.you.length !== 2 || c.chips < mine.bet)}</div>`);
      if (match) {
        const over = Math.max(...c.score) >= MATCH_TO;
        return wrap(felt, `<div class="cas-row">${over ? btn('matchover', 'Next', 'primary') : btn('matchdeal', 'Deal', 'primary')}</div>`);
      }
      return wrap(felt, otherHand(c, 'bj') || (broke(c) ? askRow() : betRow() + `<div class="cas-row">${btn('bjdeal', 'Deal', 'primary', c.chips < 1)}</div>`));
    }
    // points for the hand still being turned over don't show yet
    const shownScore = (c, i) => c.score[i] - (busy && c.round && c.round.match && c.round.done && (c.round.x > 1 ? i === 0 : c.round.x < 1 && i === 1) ? c.round.pts : 0);
    // A hand left half played at another table has to be finished first.
    function otherHand(c, id) {
      const r = c.round;
      return live(r) && r.g !== id ? `<div class="cas-row">${btn(`tab:${r.g === 'hl' ? 1 : 2}`, `Finish your ${r.g === 'hl' ? 'High-Low' : 'Blackjack'} hand`, 'primary')}</div>` : '';
    }
    function staffHtml(c) {
      const naming = c.act === 4, known = c.order.slice(0, Math.min(3, c.act));
      const clues = ['hat', 'specs', 'tie'].map(t => { const k = known.includes(t), y = mole()[t]; return `<span class="${k ? 'known' : ''}">${TRAITS[t].name} <b>${k ? (y ? 'yes' : 'no') : '?'}</b></span>`; }).join('');
      const note = c.act === 6 ? `The mole was ${mole().name}.` : 'Tap to cross someone off.';
      return `<div class="cas-staff"><p class="cas-clues">${clues}</p><div class="cas-faces">${STAFF.map(s => `<button data-a="who:${s.id}" class="${c.crossed.includes(s.id) ? 'crossed' : ''}${chosen === s.id ? ' chosen' : ''}" aria-pressed="${naming ? chosen === s.id : c.crossed.includes(s.id)}" ${c.act === 6 ? 'disabled' : ''}><canvas data-face="${c.act === 6 && s.id === c.mole ? 'mole' : s.id}"></canvas><b>${s.name}</b><small>${s.job}</small></button>`).join('')}</div>
        ${naming ? '' : `<p class="cas-note">${note}</p>`}${naming ? `<div class="cas-row">${btn('name', chosen ? `It’s ${staff(chosen).name}` : 'Pick someone', 'primary', !chosen)}</div>` : ''}</div>`;
    }
    function draw(fresh) {
      if (!isOpen()) return;
      const c = C(), at = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.a : null;
      const scene = c.scene && SCENES[c.scene] ? SCENES[c.scene]() : null;
      $('#casChips').textContent = `${n(Math.max(0, c.chips - held))} ${c.chips - held === 1 ? 'chip' : 'chips'}`;
      const tab = (a, label, on, off) => `<button data-a="${a}" class="${on ? 'active' : ''}" ${off ? 'disabled' : ''}>${off ? '🔒 ' : ''}${label}</button>`;
      const match = c.act === 5;
      const tabs = `<div class="seg cas-tabs">${TABLES.map((t, i) => tab(`tab:${i}`, t.name, !scene && view === 'table' && (match ? i === 2 : c.tab === i), !tableOpen(c, i) || match && i < 2)).join('')}${tab('staff', 'Staff', !scene && view === 'staff', false)}</div>`;
      body.innerHTML = (scene
        ? `<div class="cas-scene">${scene.who ? `<canvas data-face="${scene.who}"></canvas>` : '<div class="cas-mark">🐾</div>'}<h3>${esc(scene.name)}</h3><p>${scene.text}</p><div class="cas-row">${scene.buttons.map(([l], i) => btn(`scene:${i}`, l, scene.buttons.length === 1 ? 'primary' : '')).join('')}</div></div>`
        : tabs + (match ? '' : `<div class="cas-obj">${objective(c)}</div>`) + (view === 'staff' ? staffHtml(c) : tableHtml(c, fresh)));
      for (const cv of body.querySelectorAll('canvas[data-face]')) {
        const d = Math.min(3, window.devicePixelRatio || 1), s = cv.clientWidth || 60;
        cv.width = cv.height = Math.round(s * d);
        const x = cv.getContext('2d'); x.scale(d, d);
        face(x, cv.dataset.face, s / 2, s * 0.54, s);
      }
      if (at) { const b = body.querySelector(`[data-a="${at}"]:not([disabled])`); if (b) b.focus({ preventScroll: true }); }
    }
    const ACTS = {
      spin: doSpin, hldeal: hlDeal, hi: () => hlCall(true), lo: () => hlCall(false), take: hlTake, back: hlBack,
      bjdeal: () => bjDeal(false), matchdeal: () => bjDeal(true), hit: bjHit, stand: () => { const r = C().round; if (!busy && live(r)) bjEnd('stand'); }, double: bjDouble,
      paw: () => { if (paw < 0) return; paw = -1; caughtIt(Math.max(minBet, bet()) * 2); },
      clue: () => { C().scene = 'clue'; sfx.upgrade(1); }, choose: () => { C().scene = 'choose'; }, staff: () => { view = 'staff'; },
      name: nameMole, matchover: matchOver,
      ask: () => { const c = C(); if (broke(c)) { c.chips += TABLES[Math.min(2, c.act)].stake; say('On the house', 'win'); sfx.buy(); } },
      owl: () => { const c = C(); if (c.act < 6 || c.chips < OWL_PRICE) return; c.chips -= OWL_PRICE; c.owls++; say('A golden owl is waiting at your farm', 'win'); sfx.goldenAppear(); },
      again: () => { const c = C(); if (c.act < 6 || live(c.round) || busy) return; Object.assign(c, again(c)); paw = -1; say(''); view = 'table'; },
    };
    el.addEventListener('click', ev => {
      if (ev.target === el) { close(); return; }
      const b = ev.target.closest('[data-a]');
      if (!b || b.disabled) return;
      const c = C(), [a, v] = b.dataset.a.split(':');
      if (a === 'scene') { const s = SCENES[c.scene](); if (c.scene) { sfx.buy(); s.buttons[Number(v)][1](); api.save(); draw(); } return; }
      if (a === 'who') { tapStaff(v); return; }
      if (a === 'card') { bjTap(Number(v)); return; }
      if (busy) return; // let the reels and cards finish
      if (a === 'tab') { if (tableOpen(c, Number(v))) { if (c.tab !== Number(v)) { say(''); paw = -1; } c.tab = Number(v); view = 'table'; } draw(); return; }
      if (a === 'bet') { c.bet = Number(v); api.save(); draw(); return; }
      const did = ACTS[a];
      if (!did) return;
      did();
      if (['clue', 'choose', 'staff', 'ask', 'owl', 'again', 'matchover'].includes(a)) { api.save(); draw(); }
    });
    function open() {
      const c = C(), r = c.round;
      token++; busy = false; held = 0; paw = -1; rolling = [false, false, false]; say('');
      view = c.act === 4 && !c.scene ? 'staff' : 'table';
      seen = r && r.g === 'bj' ? (r.done ? r.them.length : 1) : 0;
      if (live(r) && c.act !== 5) c.tab = r.g === 'hl' ? 1 : 2;
      el.classList.remove('hidden');
      settle(); draw();
    }
    function close() { token++; busy = false; held = 0; paw = -1; rolling = [false, false, false]; el.classList.add('hidden'); el.classList.remove('raid'); api.closed(); }
    $('#casX').onclick = close;
    document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && isOpen()) close(); });
    return { open, close, isOpen, draw, get busy() { return busy; }, get seen() { return seen; }, get paw() { return paw; } };
  }
  root.OwlCasino = Object.assign({ create, face }, rules);
  if (typeof module !== 'undefined' && module.exports) module.exports = root.OwlCasino;
})(typeof window !== 'undefined' ? window : globalThis);
