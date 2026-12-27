// Hoot for Hoot: the rules. The page and the server both run this file, so the server
// can check every turn with the same code the phones used (window.HFH / require).
//
// A game is plain data (it goes over the wire and into a file as JSON). A turn is
// { taps, stars, buys: [id, …], say }: the taps come first, then the buys in order.
(root => {
  const VERSION = 2;
  const BREATH = 40;        // taps that count in one turn
  const TAP_SECS = 10;      // how long the page gives you to use them
  const STAR = 4;           // a shooting star is worth this many taps
  const GOAL = 1000;        // hoots to fill your moon
  const MAX_ROUNDS = 16;    // then the fuller moon wins
  const START_SECOND = 6;   // whoever goes second starts with these
  const HAND = 3;           // cards you hold
  const CARRY = 10;         // hoots that find their own way to the moon each turn; owls carry the rest

  const GIFTS = [80, 110, 140]; // what your moon gives you the first time it's a quarter, half and three quarters full

  // Things to buy. The flock hoots at the start of each of your turns, and carries as many
  // hoots to the moon as it makes. The horn makes taps louder.
  const ITEMS = [
    { id: 'owlet', kind: 'flock', name: 'Owlet', plural: 'owlets', cost: 10, grow: 1.12, hoots: 4, short: '+4 a turn' },
    { id: 'night', kind: 'flock', name: 'Night owl', plural: 'night owls', cost: 48, grow: 1.15, hoots: 21, short: '+21 a turn' },
    { id: 'horned', kind: 'flock', name: 'Horned owl', plural: 'horned owls', cost: 170, grow: 1.18, hoots: 78, short: '+78 a turn' },
    { id: 'horn', kind: 'horn', name: 'Megaphone', cost: 60, grow: 2.1, max: 4, short: 'louder taps' },
  ];
  const ITEM = Object.fromEntries(ITEMS.map(i => [i.id, i]));
  const FLOCK = ITEMS.filter(i => i.kind === 'flock');

  // Cards are free, and you play one a turn. Tricks set off as the turn ends. A guard waits
  // (they only see that you did something sneaky) and meets the next trick. Help is at once.
  const CARDS = [
    { id: 'cat', kind: 'trick', name: 'Barn cat', short: 'half their flock hides' },
    { id: 'fog', kind: 'trick', name: 'Thick fog', short: 'half their taps' },
    { id: 'raccoon', kind: 'trick', name: 'Raccoon', short: 'steals half their saved hoots' },
    { id: 'cow', kind: 'trick', name: 'Moon cow', short: 'kicks hoots out of their moon' },
    { id: 'banana', kind: 'trick', name: 'Banana peel', short: 'their owl slides about' },
    { id: 'song', kind: 'trick', name: 'Love song', short: 'one of their owls joins you' },
    { id: 'cloud', kind: 'trick', name: 'Rain cloud', short: 'half as many to their moon' },
    { id: 'scare', kind: 'guard', name: 'Scarecrow', short: 'stops the next trick' },
    { id: 'mirror', kind: 'guard', name: 'Mirror', short: 'sends a trick back' },
    { id: 'nest', kind: 'help', name: 'Full nest', short: 'free owlets' },
    { id: 'choir', kind: 'help', name: 'Choir', short: 'half your flock hoots again' },
    { id: 'wind', kind: 'help', name: 'Tail wind', short: 'twice as many to your moon' },
    { id: 'again', kind: 'help', name: 'Echo', short: 'half your taps again' },
    { id: 'sale', kind: 'help', name: 'Barn sale', short: 'next owl is a third off' },
  ];
  const CARD = Object.fromEntries(CARDS.map(c => [c.id, c]));
  const EARLY = ['nest', 'again', 'sale', 'scare', 'mirror', 'fog', 'banana']; // all some use on turn one

  // The sky changes with the round, for both owls alike, and you can see the next one coming.
  const SKIES = [
    { id: 'clear', icon: '🌙', name: 'Clear night', short: 'nothing unusual' },
    { id: 'shower', icon: '☄️', name: 'Meteor shower', short: 'catch shooting stars while you tap', stars: 8 },
    { id: 'valley', icon: '📣', name: 'Echo valley', short: 'taps are worth double' },
    { id: 'harvest', icon: '🟠', name: 'Harvest moon', short: 'owls carry twice as many to the moon' },
    { id: 'eggs', icon: '🥚', name: 'Egg season', short: 'owls are a third off' },
    { id: 'mischief', icon: '🦇', name: 'Mischief night', short: 'play two cards' },
  ];
  const SKY = Object.fromEntries(SKIES.map(s => [s.id, s]));

  // What an owl can shout across the valley at the end of a turn.
  const SAYS = ['🦉 Hoot!', '😄 Nice one!', '😈 Heh heh', '😱 Oh no!', '😴 Your go…', '🌕 Almost there'];
  // And what they can do to each other whenever they like. None of it changes the score.
  const POKES = [
    { id: 'poke', icon: '👉', name: 'Poke' }, { id: 'tickle', icon: '🪶', name: 'Tickle' }, { id: 'snow', icon: '❄️', name: 'Snowball' }, { id: 'pie', icon: '🥧', name: 'Pie' },
    { id: 'hat', icon: '🎩', name: 'Silly hat' }, { id: 'stache', icon: '🥸', name: 'Moustache' }, { id: 'kiss', icon: '😘', name: 'Kiss' }, { id: 'toot', icon: '💨', name: 'Toot' },
  ];
  const HATS = 5;

  const player = name => ({ name, hoots: 0, light: 0, owlet: 0, night: 0, horned: 0, horn: 0, guard: null, hand: [], cat: false, fog: false, slip: false, cloud: false, wind: false, sale: false, sent: 0, gifts: 0, taps: 0, tapped: 0 });
  const other = seat => 1 - seat;
  const pick = (a, rnd) => a[Math.min(a.length - 1, Math.floor(rnd() * a.length))];

  const nextSky = (now, rnd) => rnd() < 0.3 && now !== 'clear' ? 'clear' : pick(SKIES.filter(s => s.id !== now && s.id !== 'clear'), rnd).id;
  function deal(p, rnd, from = CARDS.map(c => c.id)) { while (p.hand.length < HAND) p.hand.push(pick(from.filter(id => !p.hand.includes(id)), rnd)); }

  // first: the seat that goes first
  function newGame(names, first = 0, rnd = Math.random) {
    const g = { v: VERSION, first, seat: first, turn: 1, round: 1, sky: 'clear', next: nextSky('clear', rnd), players: names.map(player), tricks: [], played: 0, log: [], over: null };
    g.players[other(first)].hoots = START_SECOND;
    for (const p of g.players) deal(p, rnd, EARLY);
    return g;
  }
  // A game that was started under older rules carries on under these.
  function upgrade(g, rnd = Math.random) {
    if (!g || g.v === VERSION) return g;
    g.players = g.players.map(p => { const q = { ...player(p.name), ...p, guard: p.scare ? 'scare' : null, gifts: Math.min(3, Math.floor(p.light / GOAL * 4)) }; delete q.scare; deal(q, rnd); return q; });
    delete g.trick;
    return Object.assign(g, { v: VERSION, sky: 'clear', next: nextSky('clear', rnd), tricks: [], played: 0, log: [] });
  }

  const flockHoots = p => FLOCK.reduce((a, i) => a + p[i.id] * i.hoots, 0);
  const tapPower = (g, seat) => (1 + 0.5 * g.players[seat].horn) * (g.sky === 'valley' ? 2 : 1);
  const breath = p => p.fog ? BREATH / 2 : BREATH;
  const starsOf = g => SKY[g.sky].stars || 2;
  const cardsLeft = g => (g.sky === 'mischief' ? 2 : 1) - g.played;
  // How many more hoots can go up to the moon this turn.
  function carry(g, seat) {
    const p = g.players[seat];
    const all = (CARRY + flockHoots(p)) * (g.sky === 'harvest' ? 2 : 1) * (p.wind ? 2 : 1) * (p.cloud ? 0.5 : 1);
    return Math.max(0, Math.floor(all) - p.sent);
  }
  function price(g, seat, id) {
    const p = g.players[seat], it = ITEM[id], owl = it.kind === 'flock';
    return Math.round(it.cost * Math.pow(it.grow, p[id]) * (owl && g.sky === 'eggs' ? 2 / 3 : 1) * (owl && p.sale ? 2 / 3 : 1));
  }
  const nestSize = g => 2 + Math.floor(g.round / 3);
  const cowKick = p => Math.min(p.light, Math.round(15 + p.light * 0.1));
  // Which of p's owls a love song would win over: [id, how many], or null.
  const lured = p => p.night ? ['night', 1] : p.owlet ? ['owlet', Math.min(2, p.owlet)] : p.horned ? ['horned', 1] : null;

  // Why you can't have it, or null if you can. (The price is separate: see canBuy.)
  function blocked(g, seat, id) {
    const p = g.players[seat], it = ITEM[id];
    if (!it) return 'No such thing';
    if (it.max && p[id] >= it.max) return 'as loud as it gets';
    return null;
  }
  const canBuy = (g, seat, id) => !blocked(g, seat, id) && g.players[seat].hoots >= price(g, seat, id);
  // Why you can't play a card, or null if you can.
  function noPlay(g, seat, id) {
    const p = g.players[seat], q = g.players[other(seat)];
    if (!p.hand.includes(id)) return 'not in your hand';
    if (cardsLeft(g) < 1) return 'no more cards this turn';
    if (id === 'cat' && !flockHoots(q)) return 'they have no flock yet';
    if (id === 'song' && !lured(q)) return 'they have no owls yet';
    if (id === 'raccoon' && !q.hoots) return 'they saved nothing';
    if (id === 'cow' && !q.light) return 'their moon is empty';
    if (id === 'choir' && !flockHoots(p)) return 'you have no flock yet';
    if (id === 'again' && !p.tapped) return "you didn't tap";
    if (CARD[id].kind === 'guard' && p.guard) return 'something is on guard';
    return null;
  }

  const note = (g, seat, what, more) => { g.log.push(Object.assign({ turn: g.turn, seat, what }, more)); };

  // The taps of a turn, and any shooting stars caught on the way.
  function tap(g, taps, stars) {
    const p = g.players[g.seat], n = Math.max(0, Math.min(breath(p), Math.floor(taps) || 0)), s = Math.max(0, Math.min(starsOf(g), Math.floor(stars) || 0));
    const got = Math.floor((n + s * STAR) * tapPower(g, g.seat));
    p.hoots += got; p.taps += n; p.tapped = got;
    note(g, g.seat, 'taps', { n, got, stars: s });
    return got;
  }
  function playCard(g, id) {
    const seat = g.seat, p = g.players[seat];
    if (!Object.hasOwn(CARD, id) || noPlay(g, seat, id)) return false;
    p.hand.splice(p.hand.indexOf(id), 1); g.played++;
    const kind = CARD[id].kind, more = {};
    if (kind === 'trick') { g.tricks.push(id); return true; }
    if (kind === 'guard') { p.guard = id; note(g, seat, 'card', { id, secret: true }); return true; }
    if (id === 'nest') { more.n = nestSize(g); p.owlet += more.n; }
    else if (id === 'choir') { more.n = Math.ceil(flockHoots(p) / 2); p.hoots += more.n; }
    else if (id === 'again') { more.n = Math.ceil(p.tapped / 2); p.hoots += more.n; }
    else p[id] = true; // wind, sale
    note(g, seat, 'card', { id, ...more });
    return true;
  }
  // id is an item, 'card:ID' to play a card, or 'light:N' to send N hoots up to your moon.
  function buy(g, id) {
    const seat = g.seat, p = g.players[seat];
    if (typeof id !== 'string') return false;
    if (id.startsWith('card:')) return playCard(g, id.slice(5));
    if (id.startsWith('light:')) {
      const n = Number(id.slice(6));
      if (!Number.isInteger(n) || n < 1 || n > p.hoots || n > carry(g, seat)) return false;
      p.hoots -= n; p.light += n; p.sent += n;
      note(g, seat, 'light', { n });
      while (p.gifts < GIFTS.length && p.light >= GOAL * (p.gifts + 1) / 4) { const got = GIFTS[p.gifts++]; p.hoots += got; note(g, seat, 'gift', { n: got }); }
      return true;
    }
    if (!Object.hasOwn(ITEM, id) || !canBuy(g, seat, id)) return false;
    p.hoots -= price(g, seat, id);
    p[id]++;
    if (ITEM[id].kind === 'flock') p.sale = false;
    note(g, seat, 'buy', { id });
    return true;
  }
  // A trick gets there as the turn ends, so nobody finds out about a guard until it's too
  // late to change the turn. by and on: whose trick it ended up being, and who it hit.
  function doTrick(g, id) {
    let by = g.seat, on = other(g.seat);
    const guard = g.players[on].guard;
    g.players[on].guard = null;
    if (guard === 'scare') { note(g, g.seat, 'foiled', { id }); return; }
    if (guard === 'mirror') [by, on] = [on, by];
    const me = g.players[by], them = g.players[on], more = { id, by };
    if (guard === 'mirror') more.back = true;
    if (id === 'raccoon') { more.n = Math.ceil(them.hoots / 2); them.hoots -= more.n; me.hoots += more.n; }
    else if (id === 'cow') { more.n = cowKick(them); them.light -= more.n; }
    else if (id === 'song') { const l = lured(them); if (l) { [more.owl, more.n] = l; them[l[0]] -= l[1]; me[l[0]] += l[1]; } else more.n = 0; }
    else them[id === 'banana' ? 'slip' : id] = true; // cat, fog, cloud
    note(g, g.seat, 'trick', more);
  }
  // Over to the other owl. The game can only end when both have had the same number of
  // turns, so whoever goes second always gets a last answer.
  function endTurn(g, say, rnd = Math.random) {
    const p = g.players[g.seat];
    p.cat = p.fog = p.slip = p.cloud = p.wind = p.sale = false; p.sent = p.tapped = 0;
    const tricks = g.tricks; g.tricks = [];
    for (const id of tricks) doTrick(g, id);
    if (!g.played) p.hand = []; // none of them any good? three new ones
    g.played = 0; deal(p, rnd);
    if (Number.isInteger(say) && SAYS[say]) note(g, g.seat, 'say', { say });
    if (g.seat !== g.first) {
      const [a, b] = g.players;
      if (a.light >= GOAL || b.light >= GOAL || g.round >= MAX_ROUNDS) {
        g.over = { winner: a.light === b.light ? null : a.light > b.light ? 0 : 1, why: Math.max(a.light, b.light) >= GOAL ? 'moon' : 'rounds' };
        return;
      }
      g.round++;
      g.sky = g.next; g.next = nextSky(g.sky, rnd);
    }
    g.seat = other(g.seat); g.turn++;
    // the next owl's flock hoots as their turn starts
    const n = g.players[g.seat], all = flockHoots(n), got = n.cat ? Math.floor(all / 2) : all;
    if (all) note(g, g.seat, 'flock', { got, cat: n.cat });
    n.hoots += got;
    // only the last few turns are ever shown
    g.log = g.log.filter(l => l.turn >= g.turn - 2);
  }
  // A whole turn at once, as the server gets it. Returns an error, or null.
  function playTurn(g, t, rnd = Math.random) {
    if (g.over) return 'The game is over';
    if (!t || !Array.isArray(t.buys) || t.buys.length > 200) return 'Bad turn';
    tap(g, t.taps, t.stars);
    for (const id of t.buys) if (!buy(g, id)) return "That turn doesn't add up. Try reloading the page.";
    endTurn(g, t.say, rnd);
    return null;
  }
  function giveUp(g, seat) { if (!g.over) g.over = { winner: other(seat), why: 'gaveup' }; }

  // What one owl is allowed to see. The other's cards and guard are secret: all you know is
  // that they did something sneaky.
  function view(g, seat) {
    const v = JSON.parse(JSON.stringify(g)), q = v.players[other(seat)];
    q.hand = q.hand.map(() => null);
    if (!g.over) q.guard = null;
    v.log = v.log.map(l => l.secret && l.seat !== seat ? { turn: l.turn, seat: l.seat, what: 'sneaky' } : l);
    return v;
  }

  // Pokes belong to the pair of them, not to a game: room is whatever holds { pokes, dress }.
  // Hats and moustaches stay on until their owl shakes them off.
  const isPoke = id => id === 'shake' || POKES.some(k => k.id === id);
  function poke(room, seat, id, rnd = Math.random) {
    room.pokes = room.pokes || []; room.dress = room.dress || [{}, {}];
    const last = room.pokes[room.pokes.length - 1], on = room.dress[other(seat)], p = { n: last ? last.n + 1 : 1, from: seat, id };
    if (id === 'hat') { p.v = pick([...Array(HATS).keys()].filter(i => i !== on.hat), rnd); on.hat = p.v; }
    if (id === 'stache') on.stache = true;
    if (id === 'shake') room.dress[seat] = {};
    room.pokes = [...room.pokes, p].slice(-12);
    return p;
  }

  // The computer's turn, for practice. It works like a decent player: grow while there's
  // time for it to pay back, then have the flock carry everything to the moon.
  function botTurn(g, seat, rnd = Math.random, opt = {}) {
    const c = JSON.parse(JSON.stringify(g)), buys = [];
    const o = Object.assign({ turnAt: 7, cards: 1, taps: 0.9, stars: 0.6 }, opt);
    const p = c.players[seat], q = c.players[other(seat)];
    const taps = Math.round(breath(p) * Math.min(1, o.taps + (rnd() - 0.5) * 0.1) * (p.slip ? 0.7 : 1)), stars = Math.round(starsOf(c) * o.stars * (0.6 + 0.8 * rnd()));
    tap(c, taps, stars);
    const get = id => { if (buy(c, id)) { buys.push(id); return true; } return false; };
    const f = flockHoots(p), qf = flockHoots(q), tapsWorth = s => BREATH * tapPower(c, s);
    const pour = c.round >= o.turnAt || p.light + f * 3 >= GOAL || q.light + (CARRY + qf) * 2 >= GOAL;
    const worth = {
      cat: () => qf / 2, fog: () => tapsWorth(other(seat)) / 2, banana: () => tapsWorth(other(seat)) * 0.3, raccoon: () => q.hoots, cow: () => cowKick(q),
      song: () => { const l = lured(q); return l ? ITEM[l[0]].hoots * l[1] * (pour ? 4 : 8) : 0; }, cloud: () => pour ? (CARRY + qf) * 0.4 : 0,
      scare: () => p.guard ? 0 : 12 + f * 0.2, mirror: () => p.guard ? 0 : 14 + f * 0.25,
      nest: () => nestSize(c) * 4 * (pour ? 3 : 7), choir: () => f / 2, wind: () => pour ? Math.min(p.hoots, (CARRY + f) * 2) - Math.min(p.hoots, CARRY + f) : 0,
      again: () => p.tapped / 2, sale: () => { const it = [...FLOCK].reverse().find(i => p.hoots >= price(c, seat, i.id) * 2 / 3); return it && !pour ? price(c, seat, it.id) / 3 : 0; },
    };
    while (cardsLeft(c) > 0 && rnd() < o.cards) {
      const best = p.hand.filter(id => !noPlay(c, seat, id)).map(id => [worth[id](), id]).sort((a, b) => b[0] - a[0])[0];
      if (!best || best[0] < 4 || !get(`card:${best[1]}`)) break;
    }
    const send = () => { const n = Math.min(p.hoots, carry(c, seat)); if (n > 0) get(`light:${n}`); };
    if (pour) send();
    const left = Math.max(1, pour ? 2.5 : o.turnAt - c.round + 4); // about how many more turns it would hoot for
    for (;;) { // the best return on the hoots in hand, as long as it pays back in time
      const gain = id => id === 'horn' ? BREATH * 0.5 * o.taps : ITEM[id].hoots;
      const best = ['owlet', 'night', 'horned', 'horn'].filter(id => canBuy(c, seat, id) && gain(id) * left > price(c, seat, id))
        .sort((a, b) => gain(b) / price(c, seat, b) - gain(a) / price(c, seat, a))[0];
      if (!best || !get(best)) break;
    }
    if (pour) send();
    return { taps, stars, buys };
  }

  const api = { VERSION, BREATH, TAP_SECS, STAR, GOAL, GIFTS, MAX_ROUNDS, START_SECOND, HAND, CARRY, ITEMS, ITEM, FLOCK, CARDS, CARD, SKIES, SKY, SAYS, POKES, HATS, newGame, upgrade, other, flockHoots, tapPower, breath, starsOf, cardsLeft, carry, price, nestSize, cowKick, lured, blocked, canBuy, noPlay, tap, buy, endTurn, playTurn, giveUp, view, isPoke, poke, botTurn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HFH = api;
})(typeof window !== 'undefined' ? window : globalThis);
