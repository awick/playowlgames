/* Owl Solitaire engine: seeded deals and a Klondike solver.
   Shared by the game (hints, "finish it for me") and by tools/solvable.js,
   which runs the solver over deal numbers to find the winnable ones.

   Cards are 0..51: suit = floor(c / 13) (0 spades, 1 hearts, 2 clubs, 3 diamonds,
   so odd suits are red), rank = c % 13 + 1 (1 ace .. 13 king).

   A position is { tab, found, stock, waste }:
     tab[i]   = { cards: [...bottom..top], down: number of face-down cards at the bottom }
     found[s] = number of cards of suit s on the foundations (0..13)
     stock    = [...bottom..top], the next card to draw is the last one
     waste    = [...bottom..top], the playable card is the last one */
(function (root) {
  'use strict';

  const suitOf = c => (c / 13) | 0;
  const rankOf = c => c % 13 + 1;
  const isRed = c => (suitOf(c) & 1) === 1;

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

  // Deal number n: shuffle with a seeded generator, deal the seven piles row by row.
  function deal(n) {
    const r = rng(n * 2654435761 + 12345);
    const deck = [];
    for (let i = 0; i < 52; i++) deck.push(i);
    for (let i = 51; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = deck[i]; deck[i] = deck[j]; deck[j] = t;
    }
    const tab = [];
    for (let i = 0; i < 7; i++) tab.push({ cards: [], down: i });
    for (let row = 0; row < 7; row++) {
      for (let i = row; i < 7; i++) tab[i].cards.push(deck.pop());
    }
    return { tab, found: [0, 0, 0, 0], stock: deck, waste: [] };
  }

  // Can card c go on top of card t in the tableau?
  const fitsOn = (c, t) => rankOf(t) === rankOf(c) + 1 && isRed(t) !== isRed(c);

  /* ---------------- solver ----------------
     The talon (stock + waste) is one list in draw order, T = waste bottom..top then
     stock top..bottom, with w = the number of cards already turned. Drawing moves w on
     by `draw` (capped at the end); turning the waste over sets w back to 0. So the card
     at T[p - 1] can be played after some number of draws for each p in reach(), and
     playing it removes it and leaves w = p - 1. Treating "draw until that card, then
     play it" as one move keeps the search small. */

  function toSolver(pos) {
    const T = pos.waste.slice();
    for (let i = pos.stock.length - 1; i >= 0; i--) T.push(pos.stock[i]);
    return {
      tab: pos.tab.map(p => ({ cards: p.cards.slice(), down: p.down })),
      found: pos.found.slice(),
      T, w: pos.waste.length,
    };
  }

  function reach(T, w, draw) {
    const n = T.length, out = [];
    if (n === 0) return out;
    if (draw === 1) { for (let p = 1; p <= n; p++) out.push(p); return out; }
    const seen = new Set();
    if (w > 0) { out.push(w); seen.add(w); }
    let p = w;
    while (p < n) { p = Math.min(p + draw, n); if (!seen.has(p)) { out.push(p); seen.add(p); } }
    p = 0;
    while (p < n) { p = Math.min(p + draw, n); if (!seen.has(p)) { out.push(p); seen.add(p); } }
    return out;
  }

  function keyOf(s, draw) {
    const piles = s.tab.map(p => String.fromCharCode(33 + p.down) + String.fromCharCode.apply(null, p.cards.map(c => c + 48)));
    piles.sort();
    return s.found.join('') + '|' + String.fromCharCode.apply(null, s.T.map(c => c + 48)) + '|' + (draw === 1 ? '' : s.w) + '|' + piles.join('/');
  }

  function clone(s) {
    return { tab: s.tab.map(p => ({ cards: p.cards.slice(), down: p.down })), found: s.found.slice(), T: s.T.slice(), w: s.w };
  }

  function flip(p) { if (p.down > 0 && p.down >= p.cards.length) p.down = p.cards.length - 1; if (p.down < 0) p.down = 0; }

  // Moves, as the solver returns them:
  //   { k: 'talon', p, to }   play T[p-1]; to = 'f' or a pile index
  //   { k: 'tab', from, i, to } move tab[from].cards[i..] ; to = 'f' or a pile index
  //   { k: 'found', s, to }   take the top card of suit s off the foundation onto pile `to`
  function apply(s, m) {
    if (m.k === 'talon') {
      const c = s.T[m.p - 1];
      s.T.splice(m.p - 1, 1);
      s.w = m.p - 1;
      if (m.to === 'f') s.found[suitOf(c)]++;
      else s.tab[m.to].cards.push(c);
    } else if (m.k === 'tab') {
      const src = s.tab[m.from];
      const run = src.cards.splice(m.i);
      if (m.to === 'f') s.found[suitOf(run[0])]++;
      else s.tab[m.to].cards.push(...run);
      flip(src);
    } else {
      const c = m.s * 13 + s.found[m.s] - 1;
      s.found[m.s]--;
      s.tab[m.to].cards.push(c);
    }
    return s;
  }

  // A card can go up for good when nothing could ever need to sit on it.
  function safe(s, c) {
    const r = rankOf(c);
    if (r <= 2) return true;
    const red = isRed(c);
    for (let t = 0; t < 4; t++) if ((t & 1) !== (red ? 1 : 0) && s.found[t] < r - 1) return false;
    return true;
  }

  function autoSafe(s, path, draw) {
    let moved = true;
    while (moved) {
      moved = false;
      for (let i = 0; i < 7; i++) {
        const p = s.tab[i];
        if (!p.cards.length) continue;
        const c = p.cards[p.cards.length - 1];
        if (s.found[suitOf(c)] === rankOf(c) - 1 && safe(s, c)) {
          const m = { k: 'tab', from: i, i: p.cards.length - 1, to: 'f' };
          apply(s, m); path.push(m); moved = true;
        }
      }
      // only the card on top of the waste: auto-playing deeper talon cards would
      // change which cards a later draw reaches
      if (s.w > 0) {
        const c = s.T[s.w - 1];
        if (s.found[suitOf(c)] === rankOf(c) - 1 && safe(s, c)) {
          const m = { k: 'talon', p: s.w, to: 'f' };
          apply(s, m); path.push(m); moved = true;
        }
      }
    }
  }

  // Is the other card of c's rank and colour where it could be played: in reach in the
  // talon, or face up in the tableau but not already sitting on a card it fits?
  function twinFree(s, c, rp) {
    const d = (suitOf(c) + 2) % 4 * 13 + rankOf(c) - 1;
    for (const p of rp) if (s.T[p - 1] === d) return true;
    for (const p of s.tab) {
      const x = p.cards.indexOf(d);
      if (x < 0 || x < p.down) continue;
      return x === p.down || !fitsOn(d, p.cards[x - 1]);
    }
    return false;
  }

  function genMoves(s, draw, full) {
    const first = [], reveal = [], talon = [], other = [], last = [];
    const tab = s.tab;
    let empty = -1;
    for (let j = 0; j < 7; j++) if (!tab[j].cards.length) { empty = j; break; }

    const rp = reach(s.T, s.w, draw);
    // tableau tops to the foundations
    for (let i = 0; i < 7; i++) {
      const p = tab[i];
      if (!p.cards.length) continue;
      const c = p.cards[p.cards.length - 1];
      if (s.found[suitOf(c)] === rankOf(c) - 1) first.push({ k: 'tab', from: i, i: p.cards.length - 1, to: 'f', w: p.down });
    }
    // talon cards to the foundations
    for (const p of rp) {
      const c = s.T[p - 1];
      if (s.found[suitOf(c)] === rankOf(c) - 1) first.push({ k: 'talon', p, to: 'f' });
    }
    // tableau runs to other piles
    for (let i = 0; i < 7; i++) {
      const p = tab[i];
      const n = p.cards.length;
      for (let x = p.down; x < n; x++) {
        const c = p.cards[x];
        const base = x === p.down;
        if (!base) {
          // only worth splitting a run if the card left behind can go up, or (full
          // search only) if it frees that card for c's twin to sit on instead
          const u = p.cards[x - 1];
          if (s.found[suitOf(u)] !== rankOf(u) - 1 && !(full && twinFree(s, c, rp))) continue;
        }
        for (let j = 0; j < 7; j++) {
          if (j === i) continue;
          const q = tab[j];
          if (!q.cards.length) {
            if (j !== empty || rankOf(c) !== 13) continue;
            if (base && p.down === 0) continue; // king already at the bottom of its pile
          } else if (!fitsOn(c, q.cards[q.cards.length - 1])) continue;
          const m = { k: 'tab', from: i, i: x, to: j, w: p.down };
          if (base && p.down > 0) reveal.push(m);
          else if (base && n > 0 && q.cards.length) other.push(m); // empties a pile
          else if (!base) other.push(m);
        }
      }
    }
    // talon cards to the tableau
    for (const pp of rp) {
      const c = s.T[pp - 1];
      for (let j = 0; j < 7; j++) {
        const q = tab[j];
        if (!q.cards.length) { if (j === empty && rankOf(c) === 13) talon.push({ k: 'talon', p: pp, to: j }); }
        else if (fitsOn(c, q.cards[q.cards.length - 1])) talon.push({ k: 'talon', p: pp, to: j });
      }
    }
    // foundation cards back down, only when something available could then go on them
    for (let t = 0; t < 4; t++) {
      const r = s.found[t];
      if (r < 3) continue;
      const c = t * 13 + r - 1;
      let useful = false;
      for (const pp of rp) { const d = s.T[pp - 1]; if (fitsOn(d, c)) { useful = true; break; } }
      if (!useful) {
        for (let i = 0; i < 7 && !useful; i++) {
          const p = tab[i];
          for (let x = p.down; x < p.cards.length; x++) if (fitsOn(p.cards[x], c)) { useful = true; break; }
        }
      }
      if (!useful) continue;
      for (let j = 0; j < 7; j++) {
        const q = tab[j];
        if (q.cards.length ? fitsOn(c, q.cards[q.cards.length - 1]) : j === empty && r === 13) last.push({ k: 'found', s: t, to: j });
      }
    }
    reveal.sort((a, b) => b.w - a.w);
    return first.concat(reveal, talon, other, last);
  }

  const won = s => s.found[0] + s.found[1] + s.found[2] + s.found[3] === 52;

  /* Search for a win from position `pos`. Returns { solved: true, moves } with the
     moves in order, { solved: false } when every line was tried, or
     { solved: null } when it ran out of `maxNodes` first.
     maxMs (optional) also stops the search after that many milliseconds.
     The quick search skips a few moves that almost never matter, so its "false" is a
     strong guess; with `full` it tries every move that could matter, and its "false"
     is a proof (slower: use it to confirm a loss, not for hints).
     `avoid` (optional) lists earlier positions the line may not pass through, so
     hints don't walk you back to where you just were (a "false" then proves nothing).
     `goal` (optional) is a winning line found before, as { keys, moves, steps } from line():
     reaching any table on it counts as a win, and the answer goes on with the rest of
     it. Getting back onto a known line is far quicker than finding a new one. The
     search also tries that line's moves first (goal.steps), which card goes onto which,
     so playing the line's moves in another order, or a detour from it, is no trouble. */
  function solve(pos, draw, maxNodes, maxMs, full, avoid, goal) {
    let goals = null, near = null; // near: a quick test that rules out most tables before the full key is made
    const tag = (f, n) => (((f[0] * 14 + f[1]) * 14 + f[2]) * 14 + f[3]) * 32 + n;
    if (goal && goal.keys) {
      goals = new Map(); near = new Set();
      goal.keys.forEach((k, i) => {
        const [f, T] = k.split('|');
        goals.set(k, i); near.add(tag(f.split(',').map(Number), T ? T.split(',').length : 0));
      });
    }
    let rest = null;
    const steps = goal && goal.steps ? new Map() : null;
    if (steps) goal.steps.forEach((k, i) => { if (!steps.has(k)) steps.set(k, i); });
    const rankIn = (s, m) => { const i = steps.get(stepOf(s, m)); return i === undefined ? 1e6 : i; };
    const seen = new Set();
    if (avoid) {
      for (const a of avoid) { const t = toSolver(a); autoSafe(t, [], draw); seen.add(keyOf(t, draw)); }
      const t = toSolver(pos); autoSafe(t, [], draw); seen.delete(keyOf(t, draw));
    }
    let nodes = 0, out = false;
    const until = maxMs ? Date.now() + maxMs : 0;
    const path = [];
    function dfs(s) {
      const mark = path.length;
      autoSafe(s, path, draw);
      if (won(s)) return true;
      if (goals && near.has(tag(s.found, s.T.length))) {
        const i = goals.get(planKeyOf(s));
        if (i !== undefined && (draw === 1 || fine(s, goal.moves, i, draw))) { rest = goal.moves.slice(i); return true; }
      }
      const key = keyOf(s, draw);
      if (seen.has(key)) { path.length = mark; return false; }
      seen.add(key);
      if (++nodes > maxNodes || (until && !(nodes & 1023) && Date.now() > until)) { out = true; path.length = mark; return false; }
      let moves = genMoves(s, draw, full);
      if (steps && moves.length > 1) moves = moves.map(m => ({ m, r: rankIn(s, m) })).sort((a, b) => a.r - b.r).map(x => x.m);
      for (const m of moves) {
        path.push(m);
        if (dfs(apply(clone(s), m))) return true;
        path.pop();
        if (out) break;
      }
      path.length = mark;
      return false;
    }
    const ok = dfs(toSolver(pos));
    if (ok) return { solved: true, moves: rest ? path.concat(rest) : path.slice(), nodes };
    return { solved: out ? null : false, nodes };
  }

  /* A winning line as a plan to follow: the key of the table before each of its moves.
     The key ignores how far the deck has been drawn (playing a deck card is "draw
     until it, then play it") and keeps the piles in order, since moves name them. */
  // With draw 3, is the rest of a line still playable from here (the deck may be
  // drawn to a different place than when the line was found)?
  function fine(s, moves, i, draw) {
    const t = clone(s);
    for (; i < moves.length; i++) {
      const m = moves[i];
      if (m.k === 'talon' && !reach(t.T, t.w, draw).includes(m.p)) return false;
      apply(t, m);
    }
    return true;
  }
  function planKeyOf(s) {
    return s.found.join(',') + '|' + s.T.join(',') + '|' + s.tab.map(p => p.down + ':' + p.cards.join(',')).join('/');
  }
  // A move as "this card onto that one" (52: its home pile, 53: an empty pile), which
  // means the same thing on any table.
  function stepOf(s, m) {
    const c = m.k === 'talon' ? s.T[m.p - 1] : m.k === 'tab' ? s.tab[m.from].cards[m.i] : m.s * 13 + s.found[m.s] - 1;
    if (m.to === 'f') return c * 64 + 52;
    const q = s.tab[m.to].cards;
    return c * 64 + (q.length ? q[q.length - 1] : 53);
  }
  const planKey = pos => planKeyOf(toSolver(pos));
  function line(pos, moves) {
    const s = toSolver(pos), keys = [], steps = [];
    for (const m of moves) { keys.push(planKeyOf(s)); steps.push(stepOf(s, m)); apply(s, m); }
    return { keys, moves, steps };
  }

  // Can the rest of a line, from move i, still be played from this table? Two tables
  // with the same plan key can have the deck turned to different places, and with draw 3
  // that changes which deck cards the line can reach.
  const lineFits = (pos, moves, i, draw) => draw === 1 || fine(toSolver(pos), moves, i, draw);

  /* What the workers run: search the way a hint needs it. `first` is a win from the start
     of the deal, worked out here from the deal number when it isn't given, so there is
     always a line to follow. First a short search along each known line, then a long one with its own order.
     Returns solve()'s answer, with `first` added. */
  function look(o) {
    const { pos, draw, maxNodes, maxMs, sure, avoid, goal, n } = o;
    let first = o.first || null;
    if (!first && n) { const d = deal(n), w = solve(d, draw, 100000, 2000); if (w.solved) first = line(d, w.moves); }
    const known = [goal, first].filter(Boolean);
    const back = avoid && avoid.length ? avoid : null;
    const goalOnly = known[0] && { keys: known[0].keys, moves: known[0].moves }; // the long searches go their own way
    let r = null;
    for (const g of known) if (!r || !r.solved) r = solve(pos, draw, 30000, 500, false, back, g);
    const t = Date.now(), left = () => maxMs && Math.max(1000, maxMs - (Date.now() - t)); // the quick tries don't use up the long search's time
    if (back && !(r && r.solved)) r = solve(pos, draw, maxNodes, maxMs && maxMs / 2, false, back, goalOnly);
    if (!r || !r.solved) r = solve(pos, draw, maxNodes, left(), false, null, goalOnly);
    if (sure && r.solved === false) r = solve(pos, draw, maxNodes, left(), true, null, goalOnly);
    r.first = first;
    return r;
  }

  const api = { suitOf, rankOf, isRed, fitsOn, deal, solve, toSolver, reach, planKey, line, lineFits, look };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OwlSolitaire = api;
})(this);
