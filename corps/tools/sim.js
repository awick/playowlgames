// Plays seasons with a simple greedy player to check the pacing: node corps/tools/sim.js [seasons] [runs]
'use strict';
const M = require('../model.js');
const SEASONS = +process.argv[2] || 12, RUNS = +process.argv[3] || 20;
const clone = s => JSON.parse(JSON.stringify(s));
const expected = (s, learnAt) => {        // score with no luck, optionally as if learned to learnAt
  const t = clone(s);
  if (learnAt != null) for (const L of t.learn) for (const k in L) L[k] = Math.max(L[k], learnAt);
  return M.judge(t, () => 0.5).total;
};
function bestShow(s) {                    // try every owned piece/form in each slot, a few passes
  const feats = ['all', 'brass', 'drums'].concat(M.counts(s).guard ? ['guard'] : []);
  for (let pass = 0; pass < 3; pass++) for (let i = 0; i < 4; i++) for (const [f, opts] of [['piece', s.pieces], ['form', s.forms], ['feature', feats]]) {
    let best = s.show[i][f], bv = expected(s, 0.8);
    for (const o of opts) { const t = clone(s); t.show[i][f] = o; const v = expected(t, 0.8); if (v > bv + 1e-9) { bv = v; best = o; } }
    s.show[i][f] = best;
  }
}
function options(s) {
  const out = [];
  for (const k in M.KINDS) if (M.canBuyKind(s, k) === 'ok') out.push(['kind', k, M.price(s, k)]);
  for (const id in M.PIECES) if (!s.pieces.includes(id) && M.PIECES[id].price <= s.points) out.push(['piece', id, M.PIECES[id].price]);
  for (const id in M.FORMS) if (!s.forms.includes(id) && M.FORMS[id].price <= s.points) out.push(['form', id, M.FORMS[id].price]);
  for (const id in M.STAFF) { const p = M.STAFF[id].prices[s.staff[id]]; if (p != null && p <= s.points) out.push(['staff', id, p]); }
  for (const id in M.EXTRAS) { const p = M.EXTRAS[id].prices[s.extras[id]]; if (p != null && p <= s.points) out.push(['extra', id, p]); }
  return out;
}
function shop(s, seasonStart) {
  for (;;) {
    const base = expected(s, 0.85);
    let best = null, bv = 0;
    for (const [kind, id, pr] of options(s)) {
      const t = clone(s);
      if (kind === 'kind') M.buyKind(t, id); else M.buyThing(t, kind, id);
      if (kind === 'piece' || kind === 'form') { if (!seasonStart && s.showNo > 2) continue; bestShow(t); }
      let v = expected(t, 0.85) - base;
      if (kind === 'staff') v = 1.2;                    // worth it: practice goes further
      if (kind === 'extra' && id === 'bus') v = 1.0;
      if (v / pr > bv) { bv = v / pr; best = [kind, id]; }
    }
    if (!best) return;
    if (best[0] === 'kind') M.buyKind(s, best[1]); else M.buyThing(s, best[0], best[1]);
    if ((best[0] === 'piece' || best[0] === 'form')) bestShow(s);
  }
}
function practiceAll(s) {
  const tracks = M.counts(s).guard ? ['brass', 'drums', 'march', 'guard', 'run'] : ['brass', 'drums', 'march', 'run'];
  while (s.practices > 0) {
    let best = 'run', bv = -1;
    for (const tr of tracks) { const t = clone(s); M.practice(t, tr); const v = expected(t); if (v > bv) { bv = v; best = tr; } }
    M.practice(s, best);
  }
}
const rows = [];
for (let run = 0; run < RUNS; run++) {
  const s = M.fresh(); s.seed = run * 977 + 13; s.rivals = M.makeRivals(s);
  for (let season = 1; season <= SEASONS; season++) {
    bestShow(s);
    let first = null, champs = null;
    for (let k = 0; k < M.SHOWS; k++) {
      shop(s, k === 0);
      practiceAll(s);
      const r = M.perform(s);
      if (k === 0) first = r;
      if (k === M.SHOWS - 1) champs = r;
    }
    const rec = M.endSeason(s);
    (rows[season - 1] = rows[season - 1] || []).push({ cls: rec.cls, place: rec.place, first: first.total, champ: champs.total, top: champs.field[0].total, members: M.counts(s).total, earned: s.earned });
  }
}
const avg = (a, f) => a.reduce((x, r) => x + f(r), 0) / a.length;
console.log('season | class mix (F/Fl/W) | avg place | 1st show | champs | winner | members | points earned');
rows.forEach((a, i) => {
  const mix = [0, 1, 2].map(c => a.filter(r => r.cls === c).length).join('/');
  console.log(String(i + 1).padStart(6), '|', mix.padStart(17), '|', avg(a, r => r.place).toFixed(1).padStart(9), '|', avg(a, r => r.first).toFixed(1).padStart(8), '|', avg(a, r => r.champ).toFixed(1).padStart(6), '|', avg(a, r => r.top).toFixed(1).padStart(6), '|', avg(a, r => r.members).toFixed(0).padStart(7), '|', avg(a, r => r.earned).toFixed(0));
});
const titles = rows.map(a => a.filter(r => r.cls === 2 && r.place === 1).length);
console.log('world titles per season:', titles.join(' '));
