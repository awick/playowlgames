'use strict';
// A small 2D physics engine for stacking boxes: rotated boxes, friction and
// resting contact, solved with sequential impulses and warm starting, the
// method of Erin Catto's Box2D Lite. Units are metres, seconds and kilograms,
// with y up. Static bodies have mass 0; a static body can still be moved by
// hand (Perch freezes owls far down the stack this way).
const Phys = (() => {
  const BIAS = 0.2, SLOP = 0.01;
  let ITER = 20;
  const NO_EDGE = 0, E1 = 1, E2 = 2, E3 = 3, E4 = 4;

  let nextId = 1;
  class Body {
    constructor(w, h, mass, friction = 0.6) {
      this.id = nextId++;
      this.w = w; this.h = h;
      this.x = 0; this.y = 0; this.rot = 0;
      this.vx = 0; this.vy = 0; this.av = 0;
      this.fx = 0; this.fy = 0;
      this.friction = friction;
      this.setMass(mass);
    }
    setMass(mass) {
      this.mass = mass;
      if (mass > 0 && mass < Infinity) {
        this.invMass = 1 / mass;
        this.I = mass * (this.w * this.w + this.h * this.h) / 12;
        this.invI = 1 / this.I;
      } else { this.invMass = 0; this.I = Infinity; this.invI = 0; }
    }
    get static() { return this.invMass === 0; }
  }

  // ---- box against box ----------------------------------------------------------
  // Clip a segment (two points with feature ids) to a line; keeps what's behind it.
  function clip(vin, nx, ny, offset, edge) {
    const out = [];
    const d0 = nx * vin[0].x + ny * vin[0].y - offset, d1 = nx * vin[1].x + ny * vin[1].y - offset;
    if (d0 <= 0) out.push(vin[0]);
    if (d1 <= 0) out.push(vin[1]);
    if (d0 * d1 < 0) {
      const t = d0 / (d0 - d1);
      const p = { x: vin[0].x + t * (vin[1].x - vin[0].x), y: vin[0].y + t * (vin[1].y - vin[0].y) };
      p.fp = d0 > 0 ? { ...vin[0].fp, in1: edge, in2: NO_EDGE } : { ...vin[1].fp, out1: edge, out2: NO_EDGE };
      out.push(p);
    }
    return out;
  }
  // The edge of a box (half size hx, hy at px, py, turned by c, s) most against normal n.
  function incidentEdge(hx, hy, px, py, c, s, nx, ny) {
    // normal into the box's own frame, flipped
    const lx = -(c * nx + s * ny), ly = -(-s * nx + c * ny);
    let a, b;
    if (Math.abs(lx) > Math.abs(ly)) {
      if (lx > 0) { a = { x: hx, y: -hy, fp: f(E3, E4) }; b = { x: hx, y: hy, fp: f(E4, E1) }; }
      else { a = { x: -hx, y: hy, fp: f(E1, E2) }; b = { x: -hx, y: -hy, fp: f(E2, E3) }; }
    } else if (ly > 0) { a = { x: hx, y: hy, fp: f(E4, E1) }; b = { x: -hx, y: hy, fp: f(E1, E2) }; }
    else { a = { x: -hx, y: -hy, fp: f(E2, E3) }; b = { x: hx, y: -hy, fp: f(E3, E4) }; }
    for (const v of [a, b]) { const x = v.x, y = v.y; v.x = px + c * x - s * y; v.y = py + s * x + c * y; }
    return [a, b];
  }
  function f(in2, out2) { return { in1: NO_EDGE, out1: NO_EDGE, in2, out2 }; }

  // Contacts between boxes A and B; each has a point, a normal from A to B,
  // a separation (negative when they overlap) and a feature key for warm starting.
  function collide(A, B) {
    const hAx = A.w / 2, hAy = A.h / 2, hBx = B.w / 2, hBy = B.h / 2;
    const cA = Math.cos(A.rot), sA = Math.sin(A.rot), cB = Math.cos(B.rot), sB = Math.sin(B.rot);
    const dpx = B.x - A.x, dpy = B.y - A.y;
    const dAx = cA * dpx + sA * dpy, dAy = -sA * dpx + cA * dpy; // dp in A's frame
    const dBx = cB * dpx + sB * dpy, dBy = -sB * dpx + cB * dpy; // dp in B's frame
    const d = B.rot - A.rot, ac = Math.abs(Math.cos(d)), as = Math.abs(Math.sin(d));
    const faceAx = Math.abs(dAx) - hAx - (ac * hBx + as * hBy);
    const faceAy = Math.abs(dAy) - hAy - (as * hBx + ac * hBy);
    if (faceAx > 0 || faceAy > 0) return [];
    const faceBx = Math.abs(dBx) - (ac * hAx + as * hAy) - hBx;
    const faceBy = Math.abs(dBy) - (as * hAx + ac * hAy) - hBy;
    if (faceBx > 0 || faceBy > 0) return [];

    const RT = 0.95, AT = 0.01;
    let axis = 0, sep = faceAx;
    let nx = dAx > 0 ? cA : -cA, ny = dAx > 0 ? sA : -sA;
    if (faceAy > RT * sep + AT * hAy) { axis = 1; sep = faceAy; nx = dAy > 0 ? -sA : sA; ny = dAy > 0 ? cA : -cA; }
    if (faceBx > RT * sep + AT * hBx) { axis = 2; sep = faceBx; nx = dBx > 0 ? cB : -cB; ny = dBx > 0 ? sB : -sB; }
    if (faceBy > RT * sep + AT * hBy) { axis = 3; sep = faceBy; nx = dBy > 0 ? -sB : sB; ny = dBy > 0 ? cB : -cB; }

    let fnx, fny, front, snx, sny, negSide, posSide, negEdge, posEdge, inc;
    if (axis === 0) {
      fnx = nx; fny = ny; front = A.x * fnx + A.y * fny + hAx;
      snx = -sA; sny = cA; const side = A.x * snx + A.y * sny;
      negSide = -side + hAy; posSide = side + hAy; negEdge = E3; posEdge = E1;
      inc = incidentEdge(hBx, hBy, B.x, B.y, cB, sB, fnx, fny);
    } else if (axis === 1) {
      fnx = nx; fny = ny; front = A.x * fnx + A.y * fny + hAy;
      snx = cA; sny = sA; const side = A.x * snx + A.y * sny;
      negSide = -side + hAx; posSide = side + hAx; negEdge = E2; posEdge = E4;
      inc = incidentEdge(hBx, hBy, B.x, B.y, cB, sB, fnx, fny);
    } else if (axis === 2) {
      fnx = -nx; fny = -ny; front = B.x * fnx + B.y * fny + hBx;
      snx = -sB; sny = cB; const side = B.x * snx + B.y * sny;
      negSide = -side + hBy; posSide = side + hBy; negEdge = E3; posEdge = E1;
      inc = incidentEdge(hAx, hAy, A.x, A.y, cA, sA, fnx, fny);
    } else {
      fnx = -nx; fny = -ny; front = B.x * fnx + B.y * fny + hBy;
      snx = cB; sny = sB; const side = B.x * snx + B.y * sny;
      negSide = -side + hBx; posSide = side + hBx; negEdge = E2; posEdge = E4;
      inc = incidentEdge(hAx, hAy, A.x, A.y, cA, sA, fnx, fny);
    }
    const c1 = clip(inc, -snx, -sny, negSide, negEdge);
    if (c1.length < 2) return [];
    const c2 = clip(c1, snx, sny, posSide, posEdge);
    if (c2.length < 2) return [];
    const out = [];
    for (const p of c2) {
      const s = fnx * p.x + fny * p.y - front;
      if (s > 0) continue;
      let fp = p.fp;
      if (axis >= 2) fp = { in1: fp.in2, out1: fp.out2, in2: fp.in1, out2: fp.out1 };
      out.push({
        x: p.x - s * fnx, y: p.y - s * fny, nx, ny, sep: s,
        key: fp.in1 | fp.out1 << 4 | fp.in2 << 8 | fp.out2 << 12,
        Pn: 0, Pt: 0, mn: 0, mt: 0, bias: 0,
      });
    }
    return out;
  }

  // ---- the world ---------------------------------------------------------------
  class World {
    constructor(gravity = -10) {
      this.g = gravity;
      this.bodies = [];
      this.arbiters = new Map(); // "id1:id2" -> { a, b, contacts, friction }
    }
    add(b) { this.bodies.push(b); return b; }
    remove(b) {
      this.bodies = this.bodies.filter(x => x !== b);
      for (const [k, arb] of this.arbiters) if (arb.a === b || arb.b === b) this.arbiters.delete(k);
    }
    // The bodies touching b right now.
    touching(b) {
      const out = [];
      for (const arb of this.arbiters.values()) {
        if (arb.a === b) out.push(arb.b); else if (arb.b === b) out.push(arb.a);
      }
      return out;
    }
    step(dt) {
      const inv = dt > 0 ? 1 / dt : 0, B = this.bodies;
      // broad phase: every pair, with a quick bounding-circle check
      const seen = new Set();
      for (let i = 0; i < B.length; i++) {
        for (let j = i + 1; j < B.length; j++) {
          let a = B[i], b = B[j];
          if (a.static && b.static) continue;
          const ra = Math.hypot(a.w, a.h) / 2, rb = Math.hypot(b.w, b.h) / 2;
          const dx = a.x - b.x, dy = a.y - b.y;
          if (dx * dx + dy * dy > (ra + rb) * (ra + rb)) continue;
          if (a.id > b.id) [a, b] = [b, a];
          const key = `${a.id}:${b.id}`, cs = collide(a, b);
          if (!cs.length) { this.arbiters.delete(key); continue; }
          seen.add(key);
          const old = this.arbiters.get(key);
          if (old) { // keep the impulses of contacts that carry on, for warm starting
            for (const c of cs) {
              const o = old.contacts.find(q => q.key === c.key);
              if (o) { c.Pn = o.Pn; c.Pt = o.Pt; }
            }
            old.contacts = cs;
          } else this.arbiters.set(key, { a, b, contacts: cs, friction: Math.sqrt(a.friction * b.friction) });
        }
      }
      for (const k of this.arbiters.keys()) if (!seen.has(k)) this.arbiters.delete(k);
      // forces
      for (const b of B) {
        if (b.static) continue;
        b.vx += dt * b.invMass * b.fx;
        b.vy += dt * (this.g + b.invMass * b.fy);
      }
      // pre-step: effective masses, position bias, warm start
      for (const arb of this.arbiters.values()) {
        const { a, b } = arb;
        for (const c of arb.contacts) {
          const r1x = c.x - a.x, r1y = c.y - a.y, r2x = c.x - b.x, r2y = c.y - b.y;
          const rn1 = r1x * c.nx + r1y * c.ny, rn2 = r2x * c.nx + r2y * c.ny;
          let kn = a.invMass + b.invMass + a.invI * (r1x * r1x + r1y * r1y - rn1 * rn1) + b.invI * (r2x * r2x + r2y * r2y - rn2 * rn2);
          c.mn = 1 / kn;
          const tx = c.ny, ty = -c.nx;
          const rt1 = r1x * tx + r1y * ty, rt2 = r2x * tx + r2y * ty;
          const kt = a.invMass + b.invMass + a.invI * (r1x * r1x + r1y * r1y - rt1 * rt1) + b.invI * (r2x * r2x + r2y * r2y - rt2 * rt2);
          c.mt = 1 / kt;
          c.bias = -BIAS * inv * Math.min(0, c.sep + SLOP);
          const px = c.Pn * c.nx + c.Pt * tx, py = c.Pn * c.ny + c.Pt * ty;
          a.vx -= a.invMass * px; a.vy -= a.invMass * py; a.av -= a.invI * (r1x * py - r1y * px);
          b.vx += b.invMass * px; b.vy += b.invMass * py; b.av += b.invI * (r2x * py - r2y * px);
        }
      }
      // impulses
      for (let it = 0; it < ITER; it++) {
        for (const arb of this.arbiters.values()) {
          const { a, b } = arb;
          for (const c of arb.contacts) {
            const r1x = c.x - a.x, r1y = c.y - a.y, r2x = c.x - b.x, r2y = c.y - b.y;
            let dvx = b.vx - b.av * r2y - a.vx + a.av * r1y, dvy = b.vy + b.av * r2x - a.vy - a.av * r1x;
            const vn = dvx * c.nx + dvy * c.ny;
            let dPn = c.mn * (-vn + c.bias);
            const Pn0 = c.Pn; c.Pn = Math.max(Pn0 + dPn, 0); dPn = c.Pn - Pn0;
            let px = dPn * c.nx, py = dPn * c.ny;
            a.vx -= a.invMass * px; a.vy -= a.invMass * py; a.av -= a.invI * (r1x * py - r1y * px);
            b.vx += b.invMass * px; b.vy += b.invMass * py; b.av += b.invI * (r2x * py - r2y * px);
            // friction
            dvx = b.vx - b.av * r2y - a.vx + a.av * r1y; dvy = b.vy + b.av * r2x - a.vy - a.av * r1x;
            const tx = c.ny, ty = -c.nx;
            const vt = dvx * tx + dvy * ty;
            let dPt = c.mt * -vt;
            const max = arb.friction * c.Pn, Pt0 = c.Pt;
            c.Pt = Math.max(-max, Math.min(max, Pt0 + dPt)); dPt = c.Pt - Pt0;
            px = dPt * tx; py = dPt * ty;
            a.vx -= a.invMass * px; a.vy -= a.invMass * py; a.av -= a.invI * (r1x * py - r1y * px);
            b.vx += b.invMass * px; b.vy += b.invMass * py; b.av += b.invI * (r2x * py - r2y * px);
          }
        }
      }
      // move
      for (const b of B) {
        b.x += dt * b.vx; b.y += dt * b.vy; b.rot += dt * b.av;
        b.fx = 0; b.fy = 0;
      }
    }
  }
  return { Body, World, collide, set iterations(n) { ITER = n; }, get iterations() { return ITER; } };
})();
if (typeof module !== 'undefined') module.exports = Phys;
