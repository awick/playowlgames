// Checks each Hootenanny level can be beaten, and how wide each tap's timing window is.
// Run with node from anywhere: node hoot/check.js
// It searches every way of tapping (preferring taps on the beat) for a way through each
// level, then for each tap on that path, how far it can move earlier or later and the
// owl still lands safely (or reaches the next lantern). Windows under 90 ms are listed.
const dir = __dirname;
const S = require(dir + '/sim.js');
const LEVELS = require(dir + '/levels.js');
const COYOTE = 0.06;
const clone = o => ({ ...o, used: new Set(o.used) });
function decision(o, lv) {
  if (o.ground || (!o.jumped && o.air < COYOTE)) return true;
  for (const l of lv.lanterns) if (!o.used.has(l.id) && Math.abs(l.x - o.x) < 0.85 && Math.abs(l.y - o.y) < 0.85) return true;
  return false;
}
function solve(lv) {
  const seen = new Set();
  const start = S.newOwl(); start.n = 0; start.presses = null;
  const stack = [start];
  let furthest = start.x;
  while (stack.length) {
    const o = stack.pop();
    let dead = false;
    while (!decision(o, lv)) { const e = S.step(o, lv, false, false); o.n++; if (e === 'done') return { ok: true, o }; if (!o.alive) { dead = true; break; } }
    furthest = Math.max(furthest, o.x);
    if (dead) continue;
    const key = `${o.n}|${o.y.toFixed(3)}|${o.vy.toFixed(2)}|${o.ground}|${o.used.size}|${o.buf > 0}|${o.jumped}`;
    if (seen.has(key)) continue; seen.add(key);
    const a = clone(o), b = clone(o);
    S.step(a, lv, false, false); a.n++;
    S.step(b, lv, true, false); b.presses = { n: o.n, prev: o.presses }; b.n++;
    // explore pressing on the beat first, otherwise waiting first
    const onBeat = Math.abs(((o.x - 0.5) % 4 + 4) % 4) < S.SPEED * S.DT * 0.51 || Math.abs(((o.x - 0.5) % 4 + 4) % 4 - 4) < S.SPEED * S.DT * 0.51;
    for (const c of onBeat ? [a, b] : [b, a]) { if (c.done) return { ok: true, o: c }; if (c.alive) stack.push(c); }
  }
  return { ok: false, furthest };
}
function windows(lv, presses) {
  // with the path's other taps as they are, how far can each tap move and she still lands safely?
  const out = [], set = new Set(presses);
  presses.forEach((base, i) => {
    const from = Math.max(i ? presses[i - 1] + 1 : 0, base - 120), to = Math.min(i + 1 < presses.length ? presses[i + 1] - 1 : 1e9, base + 120);
    const pre = S.newOwl(); let n = 0;
    while (n < from) { S.step(pre, lv, set.has(n), false); n++; }
    const ok = [];
    for (let at = from; at <= to; at++) {
      const o = { ...pre, used: new Set(pre.used) }; let m = n;
      while (o.alive && m < at) { S.step(o, lv, false, false); m++; }
      if (!o.alive) { ok.push(false); continue; }
      S.step(o, lv, true, false);
      let left = !o.ground, survived = false;
      for (let k = 0; k < 500; k++) { if (!o.ground) left = true; if ((left && o.ground) || o.done || (k > 30 && lv.lanterns.some(l => !o.used.has(l.id) && Math.abs(l.x - o.x) < S.REACH && Math.abs(l.y - o.y) < S.REACH))) { survived = true; break; } S.step(o, lv, false, false); if (!o.alive) break; }
      ok.push(survived && o.alive);
    }
    const c = base - from; let lo = c, hi = c;
    while (lo > 0 && ok[lo - 1]) lo--; while (hi < ok.length - 1 && ok[hi + 1]) hi++;
    const o = S.newOwl(); for (let m = 0; m < base; m++) S.step(o, lv, set.has(m), false);
    out.push({ x: +o.x.toFixed(1), w: ok[c] ? Math.round((hi - lo + 1) * S.DT * 1000) : 0 });
  });
  return out;
}
LEVELS.forEach((def, i) => {
  const lv = S.build(def);
  const r = solve(lv);
  const secs = (lv.end - S.START_X) / S.SPEED;
  if (!r.ok) { console.log(`${def.name}: STUCK near x=${r.furthest.toFixed(1)} of ${lv.width}`); return; }
  const presses = []; for (let p = r.o.presses; p; p = p.prev) presses.unshift(p.n);
  const w = windows(lv, presses);
  const tight = w.filter(x => x.w < 90).map(x => `x${x.x}:${x.w}ms`);
  const ws = w.map(x => x.w).sort((a, b) => a - b);
  console.log(`${def.name}: ok, ${lv.width} cells, ${secs.toFixed(0)} s, ${presses.length} presses; windows ms min ${ws[0]} p10 ${ws[Math.floor(ws.length * 0.1)]} median ${ws[Math.floor(ws.length / 2)]}`);
  if (tight.length) console.log('  tight:', tight.join(' '));
});
