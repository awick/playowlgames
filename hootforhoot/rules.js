// Hoot for Hoot: the rules. The page and the server both run this file, so the server
// can check every turn with the same code the phones used (window.HFH / require).
//
// A game is plain data (it goes over the wire and into a file as JSON). A turn is
// { taps, buys: [id, …], say }: the taps come first, then the buys in order.
(root => {
  const BREATH = 60;        // taps that count in one turn
  const TAP_SECS = 15;      // how long the page gives you to use them
  const GOAL = 1000;        // hoots to fill your moon
  const MAX_ROUNDS = 20;    // then the fuller moon wins
  const START_SECOND = 7;   // whoever goes second starts with these

  // Balanced by having the computer play itself thousands of times: a game runs 10 to 16
  // rounds, going first wins about half, and tricks and scarecrows are both worth it.
  //
  // The flock hoots at the start of each of your turns; the horn makes taps louder.
  const ITEMS = [
    { id: 'owlet', kind: 'flock', name: 'Owlet', plural: 'owlets', cost: 12, grow: 1.12, hoots: 4, short: '+4 a turn' },
    { id: 'night', kind: 'flock', name: 'Night owl', plural: 'night owls', cost: 60, grow: 1.15, hoots: 22, short: '+22 a turn' },
    { id: 'horned', kind: 'flock', name: 'Horned owl', plural: 'horned owls', cost: 220, grow: 1.18, hoots: 85, short: '+85 a turn' },
    { id: 'horn', kind: 'horn', name: 'Megaphone', cost: 90, grow: 2.1, max: 4, short: 'louder taps' },
    { id: 'scare', kind: 'guard', name: 'Scarecrow', short: 'stops a trick' },
    { id: 'cat', kind: 'trick', name: 'Barn cat', short: 'half their flock hides' },
    { id: 'fog', kind: 'trick', name: 'Thick fog', short: 'half their taps' },
    { id: 'raccoon', kind: 'trick', name: 'Raccoon', short: 'steals half their hoots' },
  ];
  const ITEM = Object.fromEntries(ITEMS.map(i => [i.id, i]));
  const FLOCK = ITEMS.filter(i => i.kind === 'flock');
  // What an owl can shout across the valley at the end of a turn.
  const SAYS = ['🦉 Hoot!', '😄 Nice one!', '😈 Heh heh', '😱 Oh no!', '😴 Your go…', '🌕 Almost there'];

  const player = name => ({ name, hoots: 0, light: 0, owlet: 0, night: 0, horned: 0, horn: 0, scare: false, cat: false, fog: false, taps: 0 });
  const other = seat => 1 - seat;

  // first: the seat that goes first
  function newGame(names, first = 0) {
    const g = { v: 1, first, seat: first, turn: 1, round: 1, players: names.map(player), trick: null, log: [], over: null };
    g.players[other(first)].hoots = START_SECOND;
    return g;
  }

  const flockHoots = p => FLOCK.reduce((a, i) => a + p[i.id] * i.hoots, 0);
  const tapPower = p => 1 + 0.5 * p.horn;
  const breath = p => p.fog ? BREATH / 2 : BREATH;

  // What one costs right now. Tricks and scarecrows are priced by the size of the farm
  // they matter to, so they are never a bargain or a waste as the game grows.
  function price(g, seat, id) {
    const me = g.players[seat], them = g.players[other(seat)], it = ITEM[id];
    if (it.kind === 'flock' || it.kind === 'horn') return Math.round(it.cost * Math.pow(it.grow, me[id]));
    if (id === 'cat') return Math.round(10 + 0.36 * flockHoots(them));
    if (id === 'fog') return Math.round(5 + 0.33 * BREATH * tapPower(them));
    if (id === 'raccoon') return Math.round(10 + 0.3 * them.hoots);
    return Math.round(12 + 0.15 * (flockHoots(me) + BREATH * tapPower(me))); // scare
  }
  // Why you can't buy it, or null if you can. (The price is separate: see canBuy.)
  function blocked(g, seat, id) {
    const me = g.players[seat], them = g.players[other(seat)], it = ITEM[id];
    if (!it) return 'No such thing';
    if (it.max && me[id] >= it.max) return 'As loud as it gets';
    if (id === 'scare' && me.scare) return 'Already standing guard';
    if (it.kind === 'trick') {
      if (g.trick) return 'One trick a turn';
      if (id === 'cat' && !flockHoots(them)) return 'No flock to scare';
      if (id === 'raccoon' && !them.hoots) return 'Nothing saved up';
    }
    return null;
  }
  const canBuy = (g, seat, id) => !blocked(g, seat, id) && g.players[seat].hoots >= price(g, seat, id);

  const note = (g, seat, what, more) => { g.log.push(Object.assign({ turn: g.turn, seat, what }, more)); };

  // The taps of a turn: hoots for the big owl.
  function tap(g, taps) {
    const p = g.players[g.seat], n = Math.max(0, Math.min(breath(p), Math.floor(taps) || 0));
    const got = Math.floor(n * tapPower(p));
    p.hoots += got; p.taps += n;
    note(g, g.seat, 'taps', { n, got });
    return got;
  }
  // id is an item, or 'light:N' to send N hoots up to your moon.
  function buy(g, id) {
    const seat = g.seat, me = g.players[seat];
    if (typeof id === 'string' && id.startsWith('light:')) {
      const n = Number(id.slice(6));
      if (!Number.isInteger(n) || n < 1 || n > me.hoots) return false;
      me.hoots -= n; me.light += n;
      note(g, seat, 'light', { n });
      return true;
    }
    if (!Object.hasOwn(ITEM, id) || !canBuy(g, seat, id)) return false;
    me.hoots -= price(g, seat, id);
    const it = ITEM[id];
    if (it.kind === 'flock' || it.kind === 'horn') { me[id]++; note(g, seat, 'buy', { id }); }
    else if (id === 'scare') { me.scare = true; note(g, seat, 'buy', { id, secret: true }); }
    else g.trick = id; // it sets off at the end of the turn
    return true;
  }
  // A trick gets there as the turn ends, so nobody finds out about a scarecrow until
  // it's too late to change the turn. A raccoon's haul is for your next turn.
  function doTrick(g) {
    const id = g.trick, me = g.players[g.seat], them = g.players[other(g.seat)];
    g.trick = null;
    if (!id) return;
    if (them.scare) { them.scare = false; note(g, g.seat, 'foiled', { id }); return; }
    if (id === 'raccoon') {
      const n = Math.ceil(them.hoots / 2);
      them.hoots -= n; me.hoots += n;
      note(g, g.seat, 'trick', { id, n });
    } else { them[id] = true; note(g, g.seat, 'trick', { id }); }
  }
  // Over to the other owl. The game can only end when both have had the same number of
  // turns, so whoever goes second always gets a last answer.
  function endTurn(g, say) {
    g.players[g.seat].fog = false;
    doTrick(g);
    if (Number.isInteger(say) && SAYS[say]) note(g, g.seat, 'say', { say });
    const last = g.seat !== g.first;
    if (last) {
      const [a, b] = g.players;
      if (a.light >= GOAL || b.light >= GOAL || g.round >= MAX_ROUNDS) {
        g.over = { winner: a.light === b.light ? null : a.light > b.light ? 0 : 1, why: Math.max(a.light, b.light) >= GOAL ? 'moon' : 'rounds' };
        return;
      }
      g.round++;
    }
    g.seat = other(g.seat); g.turn++;
    // the next owl's flock hoots as their turn starts
    const n = g.players[g.seat], all = flockHoots(n), got = n.cat ? Math.floor(all / 2) : all;
    if (all) note(g, g.seat, 'flock', { got, cat: n.cat });
    n.cat = false; n.hoots += got;
    // only the last few turns are ever shown
    g.log = g.log.filter(l => l.turn >= g.turn - 2);
  }
  // A whole turn at once, as the server gets it. Returns an error, or null.
  function playTurn(g, t) {
    if (g.over) return 'The game is over';
    if (!t || !Array.isArray(t.buys) || t.buys.length > 200) return 'Bad turn';
    tap(g, t.taps);
    for (const id of t.buys) if (!buy(g, id)) return 'That turn does not add up';
    endTurn(g, t.say);
    return null;
  }
  function giveUp(g, seat) { if (!g.over) g.over = { winner: other(seat), why: 'gaveup' }; }

  // What one owl is allowed to see: the other's scarecrow is a secret until it works.
  function view(g, seat) {
    const v = JSON.parse(JSON.stringify(g));
    if (!g.over) {
      v.players[other(seat)].scare = null; // null: you don't know
      v.log = v.log.filter(l => !(l.secret && l.seat !== seat));
    }
    return v;
  }

  // The computer's turn, for practice. It works like a decent player: grow while there's
  // time for it to pay back, then pour everything into the moon.
  function botTurn(g, seat, rnd = Math.random, opt = {}) {
    const c = JSON.parse(JSON.stringify(g)), buys = [];
    const o = Object.assign({ turnAt: 8, tricks: 0.5, scare: 0.4, taps: 0.9 }, opt);
    const taps = Math.round(breath(c.players[seat]) * Math.min(1, o.taps + (rnd() - 0.5) * 0.1));
    tap(c, taps);
    const me = c.players[seat], them = c.players[other(seat)];
    const get = id => { if (canBuy(c, seat, id) && buy(c, id)) { buys.push(id); return true; } return false; };
    if (c.round > 2 && rnd() < o.scare) get('scare');
    if (c.round > 2 && rnd() < o.tricks) {
      const worth = { cat: flockHoots(them) / 2 - price(c, seat, 'cat'), fog: BREATH * 0.25 * tapPower(them) - price(c, seat, 'fog'), raccoon: them.hoots - price(c, seat, 'raccoon') };
      const best = Object.keys(worth).sort((a, b) => worth[b] - worth[a])[0];
      if (worth[best] > 0) get(best);
    }
    const income = p => flockHoots(p) + breath(p) * tapPower(p);
    const pour = c.round >= o.turnAt || me.light + me.hoots >= GOAL || them.light + them.hoots + income(them) * 1.5 >= GOAL;
    if (!pour) {
      const left = Math.max(1, o.turnAt - c.round + 2);
      for (;;) { // the best return on the hoots in hand, as long as it pays back in time
        const gain = id => id === 'horn' ? BREATH * 0.5 * o.taps : ITEM[id].hoots;
        const ids = ['owlet', 'night', 'horned', 'horn'].filter(id => !blocked(c, seat, id) && gain(id) * left > price(c, seat, id));
        const best = ids.filter(id => canBuy(c, seat, id)).sort((a, b) => gain(b) / price(c, seat, b) - gain(a) / price(c, seat, a))[0];
        if (!best || !get(best)) break;
      }
    }
    if (pour && me.hoots > 0) { const l = `light:${me.hoots}`; buy(c, l); buys.push(l); }
    return { taps, buys };
  }

  const api = { BREATH, TAP_SECS, GOAL, MAX_ROUNDS, START_SECOND, ITEMS, ITEM, FLOCK, SAYS, newGame, other, flockHoots, tapPower, breath, price, blocked, canBuy, tap, buy, endTurn, playTurn, giveUp, view, botTurn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HFH = api;
})(typeof window !== 'undefined' ? window : globalThis);
