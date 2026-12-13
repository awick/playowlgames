'use strict';
// Hootenanny's rules: the owl's hop, the farm's pieces, and how a level is
// built from ASCII art. Shared by the game (hoot.js) and the level checker
// (run with node), so both see exactly the same physics.
//
// Units are grid cells with y up; the ground's top is y = 0. The owl runs
// right at a fixed speed: 4 cells to a beat at 130 beats a minute, so a hop
// lasts exactly one beat and a level is laid out in time with its music.
// A beat falls as her middle passes x = 4k + 0.5.
(function (root) {
  const BPM = 130, BEAT = 60 / BPM, UPB = 4;
  const SPEED = UPB / BEAT;               // cells per second
  const DT = 1 / 240;                     // fixed physics step
  const HOP_H = 2.4;                      // a hop's height, in cells
  const HOP_V = 4 * HOP_H / BEAT;         // ...lasting one beat
  const G = 2 * HOP_V / BEAT;
  const SPRING_V = HOP_V * 1.5;           // a springy bale: one and a half beats in the air
  const LANTERN_V = HOP_V;                // a tap at a lantern: a fresh hop in mid-air
  const MAX_FALL = 28;
  const HALF = 0.38;                      // the owl is a box this far from her middle
  const HURT = HALF - 0.08;               // ...a little smaller for thistles
  const SNAP = 0.22;                      // she lands on a ledge she's this close to clearing
  const REACH = 1.0;                      // how close to a lantern a tap counts
  const COYOTE = 0.06, BUFFER = 0.1;      // forgiving timing either side of a landing
  const START_X = 0.5 - 4 * UPB;          // four beats of count-in before beat 0
  const PIECES = { '#': 'hay', '^': 'thistle', 'v': 'bramble', '-': 'branch', '*': 'spring', 'o': 'lantern', '~': 'pond' };

  // A level is a list of sections, each ASCII art with the ground row last.
  // Each section is padded to whole beats so the music lines up.
  function build(def) {
    const cells = [];
    let x0 = 0;
    for (const sec of def.sections) {
      const rows = sec.replace(/^\n+|\n+$/g, '').split('\n');
      let w = Math.max(...rows.map(r => r.length));
      w = Math.ceil(w / UPB) * UPB;
      rows.forEach((row, i) => {
        const y = rows.length - 1 - i;
        for (let c = 0; c < row.length; c++) {
          const kind = PIECES[row[c]];
          if (kind) cells.push({ kind, x: x0 + c, y });
        }
      });
      x0 += w;
    }
    const lv = { name: def.name, width: x0, cells, ponds: new Set(), solids: [], branches: [], thistles: [], springs: [], lanterns: [] };
    for (const c of cells) {
      if (c.kind === 'pond') lv.ponds.add(c.x);
      else if (c.kind === 'hay') lv.solids.push({ x0: c.x, x1: c.x + 1, y0: c.y, y1: c.y + 1 });
      else if (c.kind === 'branch') lv.branches.push({ x0: c.x, x1: c.x + 1, y: c.y + 1 });
      else if (c.kind === 'thistle') lv.thistles.push({ x0: c.x + 0.22, x1: c.x + 0.78, y0: c.y, y1: c.y + 0.5 });
      else if (c.kind === 'bramble') lv.thistles.push({ x0: c.x + 0.22, x1: c.x + 0.78, y0: c.y + 0.5, y1: c.y + 1 });
      else if (c.kind === 'spring') lv.springs.push({ x0: c.x + 0.1, x1: c.x + 0.9, y0: c.y, y1: c.y + 0.45 });
      else if (c.kind === 'lantern') lv.lanterns.push({ x: c.x + 0.5, y: c.y + 0.5, id: lv.lanterns.length });
    }
    // the ground is a row of solid cells, missing over ponds
    for (let x = Math.floor(START_X) - 2; x < x0 + 40; x++) if (!lv.ponds.has(x)) lv.solids.push({ x0: x, x1: x + 1, y0: -3, y1: 0 });
    lv.solids.sort((a, b) => a.x0 - b.x0);
    lv.end = x0 + 2;
    return lv;
  }

  function newOwl() {
    return { x: START_X, y: HALF, vy: 0, ground: true, air: 0, jumped: false, buf: 0, used: new Set(), alive: true, done: false, why: '', t: 0, hop: 0, sprung: 0, flapT: -9 };
  }
  // Things near x, from a list sorted by x0 (solids), found by a scan from a guess.
  function near(list, x, pad) { return list.filter(s => s.x1 > x - pad && s.x0 < x + pad); }

  // One physics step. press: a new press this step. held: the button is down.
  // Returns an event name when something happens (hop, land, spring, lantern, crash, done).
  function step(o, lv, press, held) {
    if (!o.alive || o.done) return null;
    let ev = null;
    o.t += DT;
    if (press) o.buf = BUFFER; else o.buf = Math.max(0, o.buf - DT);
    // lanterns: a press while passing one is a hop in mid-air
    if (!o.ground && o.buf > 0) {
      for (const l of lv.lanterns) {
        if (!o.used.has(l.id) && Math.abs(l.x - o.x) < REACH && Math.abs(l.y - o.y) < REACH) {
          o.used.add(l.id); o.vy = LANTERN_V; o.buf = 0; o.jumped = true; o.flapT = o.t; ev = 'lantern'; break;
        }
      }
    }
    // a hop from the ground, or just after running off an edge
    const canHop = o.ground || (!o.jumped && o.air < COYOTE);
    if (canHop && (o.buf > 0 || held)) {
      o.vy = HOP_V; o.ground = false; o.jumped = true; o.buf = 0; o.air = COYOTE; o.hop++; ev = 'hop';
    }
    const prevBottom = o.y - HALF, prevTop = o.y + HALF;
    o.x += SPEED * DT;
    if (!o.ground) {
      o.vy = Math.max(-MAX_FALL, o.vy - G * DT);
      o.y += o.vy * DT;
      o.air += DT;
    }
    const sol = near(lv.solids, o.x, 1.5);
    // solids: land on top, bonk underneath, crash into a side
    for (const s of sol) {
      if (o.x + HALF <= s.x0 || o.x - HALF >= s.x1) continue;
      const bottom = o.y - HALF, top = o.y + HALF;
      if (bottom >= s.y1 || top <= s.y0) continue;
      if (o.vy <= 0 && prevBottom >= s.y1 - SNAP) { o.y = s.y1 + HALF; o.vy = 0; if (!o.ground) { o.ground = true; ev = ev || 'land'; } o.jumped = false; o.air = 0; continue; }
      if (o.vy > 0 && prevTop <= s.y0 + 0.05) { o.y = s.y0 - HALF; o.vy = 0; continue; }
      o.alive = false; o.why = 'hay'; return 'crash';
    }
    // branches: only from above
    for (const b of lv.branches) {
      if (o.x + HALF <= b.x0 || o.x - HALF >= b.x1) continue;
      const bottom = o.y - HALF;
      if (o.vy <= 0 && bottom <= b.y && prevBottom >= b.y - SNAP) { o.y = b.y + HALF; o.vy = 0; if (!o.ground) { o.ground = true; ev = ev || 'land'; } o.jumped = false; o.air = 0; }
    }
    // standing on nothing any more: she walked off an edge
    if (o.ground) {
      const feet = o.y - HALF;
      let held2 = false;
      for (const s of sol) if (o.x + HALF > s.x0 && o.x - HALF < s.x1 && Math.abs(s.y1 - feet) < 0.01) { held2 = true; break; }
      if (!held2) for (const b of lv.branches) if (o.x + HALF > b.x0 && o.x - HALF < b.x1 && Math.abs(b.y - feet) < 0.01) { held2 = true; break; }
      if (!held2) { o.ground = false; o.air = 0; }
      else if (o.buf > 0 || held) { o.vy = HOP_V; o.ground = false; o.jumped = true; o.buf = 0; o.air = COYOTE; o.hop++; ev = 'hop'; }
    }
    // springy bales
    for (const s of lv.springs) {
      if (o.vy <= 0 && o.x + HALF > s.x0 && o.x - HALF < s.x1 && o.y - HALF < s.y1 && o.y - HALF >= s.y0 - 0.3) {
        o.vy = SPRING_V; o.ground = false; o.jumped = true; o.air = COYOTE; o.sprung = o.t; ev = 'spring';
      }
    }
    // thistles and brambles
    for (const h of lv.thistles) {
      if (h.x1 < o.x - 1 || h.x0 > o.x + 1) continue;
      if (o.x + HURT > h.x0 && o.x - HURT < h.x1 && o.y + HURT > h.y0 && o.y - HURT < h.y1) { o.alive = false; o.why = 'thistle'; return 'crash'; }
    }
    if (o.y < -2) { o.alive = false; o.why = 'pond'; return 'crash'; }
    if (o.x >= lv.end) { o.done = true; return 'done'; }
    return ev;
  }
  // Fraction of the level done, 0 to 1.
  const progress = (o, lv) => Math.max(0, Math.min(1, o.x / lv.end));
  // Music time (seconds after beat 0) when she is at x.
  const timeAt = x => (x - 0.5) / SPEED;

  const api = { REACH, BPM, BEAT, UPB, SPEED, DT, HOP_V, G, HALF, START_X, build, newOwl, step, progress, timeAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HootSim = api;
})(this);
