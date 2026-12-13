'use strict';
// Canvas drawing. All coordinates are world units (W x H); the renderer
// scales to the canvas's real pixel size.

const PAL = {
  bg: '#14301f',
  gridMinor: 'rgba(187,247,208,0.025)',
  gridMajor: 'rgba(187,247,208,0.05)',
  entry: 'rgba(45,212,191,0.17)',
  entryMark: 'rgba(45,212,191,0.75)',
  exit: 'rgba(251,113,133,0.17)',
  exitMark: 'rgba(251,113,133,0.75)',
  plate: '#1b2420',
  dark: '#0e1526',
};

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function polyPath(ctx, x, y, r, n, rot) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rot + i * 2 * Math.PI / n;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath();
}

function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); }

// ---- board background ------------------------------------------------------
function drawChevron(ctx, x, y, dx, dy, size) {
  const a = Math.atan2(dy, dx);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.beginPath();
  ctx.moveTo(-size * 0.4, -size * 0.5);
  ctx.lineTo(size * 0.25, 0);
  ctx.lineTo(-size * 0.4, size * 0.5);
  ctx.stroke();
  ctx.restore();
}

// A mown field at night: stripes two cells wide, tufts of grass and a few
// flowers (fixed, so the field is the same every time).
function drawField(ctx) {
  for (let x = 0; x < COLS; x += 2) {
    ctx.fillStyle = (x / 2) % 2 ? '#14301f' : '#17351f';
    ctx.fillRect(x * CELL, 0, CELL * 2, H);
  }
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  ctx.lineCap = 'round';
  for (let i = 0; i < 420; i++) { // tufts
    const x = rnd() * W, y = rnd() * H, l = 2 + rnd() * 2.5;
    ctx.strokeStyle = rnd() < 0.5 ? 'rgba(74,222,128,0.13)' : 'rgba(6,20,12,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x - 1.2, y); ctx.lineTo(x - 2, y - l); ctx.moveTo(x, y); ctx.lineTo(x, y - l - 1); ctx.moveTo(x + 1.2, y); ctx.lineTo(x + 2.2, y - l); ctx.stroke();
  }
  for (let i = 0; i < 40; i++) { // little flowers
    ctx.fillStyle = ['rgba(253,230,138,0.5)', 'rgba(244,244,245,0.45)', 'rgba(196,181,253,0.45)'][i % 3];
    ctx.beginPath(); ctx.arc(rnd() * W, rnd() * H, 1.1, 0, Math.PI * 2); ctx.fill();
  }
}
// A wooden fence around the edge of the field, open at the gates.
function drawFence(ctx, map) {
  const gate = new Set();
  for (const r of map.routes) for (const seg of [r.entry, r.exit]) for (const [x, y] of segmentCells(seg)) gate.add(`${x},${y}`);
  const rail = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
  ctx.lineCap = 'butt';
  for (const [w, col] of [[4, 'rgba(0,0,0,0.35)'], [2.4, '#7a5a34']]) {
    ctx.strokeStyle = col; ctx.lineWidth = w;
    for (let x = 0; x < COLS; x++) {
      if (!gate.has(`${x},0`)) rail(x * CELL, 2, (x + 1) * CELL, 2);
      if (!gate.has(`${x},${ROWS - 1}`)) rail(x * CELL, H - 2, (x + 1) * CELL, H - 2);
    }
    for (let y = 0; y < ROWS; y++) {
      if (!gate.has(`0,${y}`)) rail(2, y * CELL, 2, (y + 1) * CELL);
      if (!gate.has(`${COLS - 1},${y}`)) rail(W - 2, y * CELL, W - 2, (y + 1) * CELL);
    }
  }
  ctx.fillStyle = '#5c4326'; // posts every other cell
  for (let x = 0; x <= COLS; x += 2) for (const y of [0, ROWS - 1]) if (!gate.has(`${Math.min(x, COLS - 1)},${y}`)) ctx.fillRect(x * CELL - 2, (y ? H - 5 : 0), 4, 5);
  for (let y = 0; y <= ROWS; y += 2) for (const x of [0, COLS - 1]) if (!gate.has(`${x},${Math.min(y, ROWS - 1)}`)) ctx.fillRect((x ? W - 5 : 0), y * CELL - 2, 5, 4);
}

// Path maps: the same field with a dirt path with dark edges.
function drawTerrain(ctx, map) {
  drawField(ctx);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // the path: a thick stroke along the centre line, so corners come out round
  const trace = () => {
    ctx.beginPath();
    map.line.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  };
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  trace();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = CELL * 2 + 3; ctx.stroke();
  ctx.strokeStyle = '#2b2419'; ctx.lineWidth = CELL * 2 - 1; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,236,210,0.035)'; ctx.lineWidth = CELL * 0.9; ctx.stroke(); // worn middle
  ctx.fillStyle = 'rgba(255,236,210,0.07)';
  for (let i = 0; i < 500; i++) {
    const px = rnd() * W, py = rnd() * H;
    if (pointDistToLine(map.line, px, py) < CELL - 3) ctx.fillRect(px, py, 1.5, 1.5);
  }
}

// Farm obstacles on open maps (x, y, w, h in cells).
function drawObstacle(ctx, o) {
  const x = o.x * CELL, y = o.y * CELL, w = o.w * CELL, h = o.h * CELL;
  ctx.save();
  ctx.lineJoin = 'round';
  // a soft shadow shaped like the object (a box-shaped one shows as a dark square)
  const shadow = (cx, cy, rx, ry) => {
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fill();
  };
  switch (o.kind) {
    case 'barn': {
      shadow(x + w / 2 + 3, y + h - 1, w / 2 - 1, 5);
      const roofH = h * 0.4, wallTop = y + roofH;
      ctx.fillStyle = '#a3322b';
      ctx.fillRect(x + 3, wallTop, w - 6, h - roofH - 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let px = x + 9; px < x + w - 4; px += 7) { ctx.moveTo(px, wallTop); ctx.lineTo(px, y + h - 2); }
      ctx.stroke();
      ctx.beginPath(); // gabled roof
      ctx.moveTo(x, wallTop + 2); ctx.lineTo(x + w * 0.2, y + 2); ctx.lineTo(x + w * 0.8, y + 2); ctx.lineTo(x + w, wallTop + 2);
      ctx.closePath();
      ctx.fillStyle = '#4a1d1a'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 1; k < 4; k++) { const yy = y + 2 + k * (roofH / 4); ctx.moveTo(x + w * 0.2 * (1 - k / 4), yy); ctx.lineTo(x + w - w * 0.2 * (1 - k / 4), yy); }
      ctx.stroke();
      ctx.strokeStyle = '#f1f5f9'; ctx.lineWidth = 2; // white trim
      ctx.beginPath(); ctx.moveTo(x + 2, wallTop + 2); ctx.lineTo(x + w - 2, wallTop + 2); ctx.stroke();
      const lw = w * 0.16; // loft window
      ctx.fillStyle = '#2a0f0d'; ctx.fillRect(x + w / 2 - lw / 2, wallTop + 6, lw, lw * 0.8);
      ctx.strokeStyle = '#f1f5f9'; ctx.lineWidth = 1.5; ctx.strokeRect(x + w / 2 - lw / 2, wallTop + 6, lw, lw * 0.8);
      const dw = w * 0.38, dh = (h - roofH) * 0.5, dx = x + w / 2 - dw / 2, dy = y + h - 2 - dh; // big door
      ctx.fillStyle = '#7f1d1d'; ctx.fillRect(dx, dy, dw, dh);
      ctx.lineWidth = 2; ctx.strokeRect(dx, dy, dw, dh);
      ctx.beginPath(); ctx.moveTo(dx, dy); ctx.lineTo(dx + dw, dy + dh); ctx.moveTo(dx + dw, dy); ctx.lineTo(dx, dy + dh); ctx.stroke();
      break;
    }
    case 'silo': {
      shadow(x + w / 2 + 2, y + h - 2, w / 2 - 2, 4);
      roundRectPath(ctx, x + 4, y + 8, w - 8, h - 10, 4);
      ctx.fillStyle = '#8b97a8'; ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let yy = y + 16; yy < y + h - 4; yy += 9) { ctx.moveTo(x + 4, yy); ctx.lineTo(x + w - 4, yy); }
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x + 8, y + 10, 4, h - 16);
      ctx.beginPath(); ctx.ellipse(x + w / 2, y + 9, w / 2 - 4, 8, 0, Math.PI, 0); ctx.closePath();
      ctx.fillStyle = '#64748b'; ctx.fill();
      break;
    }
    case 'scarecrow': {
      const cx = x + w / 2;
      shadow(cx + 2, y + h - 2, 6, 2.5);
      ctx.strokeStyle = '#7c5a2a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx, y + h * 0.3); ctx.lineTo(cx, y + h - 3); ctx.stroke(); // pole
      ctx.beginPath(); ctx.moveTo(x + 4, y + h * 0.5); ctx.lineTo(x + w - 4, y + h * 0.5); ctx.stroke(); // crossbar
      ctx.fillStyle = '#3b6ea5'; // shirt and sleeves
      ctx.fillRect(cx - 7, y + h * 0.42, 14, h * 0.32);
      ctx.fillRect(x + 7, y + h * 0.44, w - 14, 7);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - 7, y + h * 0.58); ctx.lineTo(cx + 7, y + h * 0.58); ctx.moveTo(cx, y + h * 0.42); ctx.lineTo(cx, y + h * 0.74); ctx.stroke();
      ctx.fillStyle = '#e2b84f'; // straw at the cuffs
      for (const sx of [x + 4, x + w - 4]) { circle(ctx, sx, y + h * 0.5, 3.5); ctx.fill(); }
      circle(ctx, cx, y + h * 0.3, 6.5); ctx.fillStyle = '#e9c98b'; ctx.fill(); // head
      ctx.fillStyle = '#1f130a'; circle(ctx, cx - 2.2, y + h * 0.29, 1); ctx.fill(); circle(ctx, cx + 2.2, y + h * 0.29, 1); ctx.fill();
      ctx.fillStyle = '#8a6a2f'; // straw hat
      ctx.beginPath(); ctx.ellipse(cx, y + h * 0.22, 10, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(cx - 5, y + h * 0.1, 10, h * 0.12);
      break;
    }
    case 'hay': {
      roundRectPath(ctx, x + 4, y + 4, w - 5, h - 5, 4);
      ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fill();
      roundRectPath(ctx, x + 2, y + 2, w - 4, h - 4, 4);
      ctx.fillStyle = '#d6a843'; ctx.fill();
      ctx.strokeStyle = '#a67c25'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,240,200,0.35)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) { const px = x + 5 + (k * 7) % (w - 8), py = y + 5 + (k * 5) % (h - 8); ctx.moveTo(px, py); ctx.lineTo(px + 3, py + 1); }
      ctx.stroke();
      ctx.strokeStyle = '#6b4a17'; ctx.lineWidth = 1.5; // twine
      ctx.beginPath();
      if (w >= h) { for (const fx of [0.33, 0.67]) { ctx.moveTo(x + w * fx, y + 2); ctx.lineTo(x + w * fx, y + h - 2); } }
      else { for (const fy of [0.33, 0.67]) { ctx.moveTo(x + 2, y + h * fy); ctx.lineTo(x + w - 2, y + h * fy); } }
      ctx.stroke();
      break;
    }
    case 'tree': {
      const cx = x + w / 2, cy = y + h / 2, r = Math.min(w, h) / 2 - 1;
      shadow(cx + 3, cy + 4, r * 0.95, r * 0.85);
      ctx.fillStyle = '#1f5e3a';
      for (const [ox, oy] of [[-0.35, 0.1], [0.35, 0.15], [0, -0.3], [0, 0.3]]) { circle(ctx, cx + ox * r, cy + oy * r, r * 0.62); ctx.fill(); }
      ctx.fillStyle = '#2b7a4b'; circle(ctx, cx - r * 0.15, cy - r * 0.15, r * 0.5); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.1)'; circle(ctx, cx - r * 0.3, cy - r * 0.35, r * 0.22); ctx.fill();
      break;
    }
  }
  ctx.restore();
}

function drawBackground(ctx, map, opts = {}) {
  if (map.tiles) drawTerrain(ctx, map);
  else drawField(ctx);

  if (!opts.noGrid && !map.tiles) {
    ctx.lineWidth = 1;
    for (let x = 1; x < COLS; x++) {
      ctx.strokeStyle = x % 2 ? PAL.gridMinor : PAL.gridMajor;
      ctx.beginPath(); ctx.moveTo(x * CELL + 0.5, 0); ctx.lineTo(x * CELL + 0.5, H); ctx.stroke();
    }
    for (let y = 1; y < ROWS; y++) {
      ctx.strokeStyle = y % 2 ? PAL.gridMinor : PAL.gridMajor;
      ctx.beginPath(); ctx.moveTo(0, y * CELL + 0.5); ctx.lineTo(W, y * CELL + 0.5); ctx.stroke();
    }
  }

  if (!opts.noFence) drawFence(ctx, map);
  for (const o of map.obstacles || []) drawObstacle(ctx, o);

  const drawn = new Set();
  const zone = (seg, fill, mark, inward) => {
    const key = JSON.stringify(seg);
    if (drawn.has(key)) return;
    drawn.add(key);
    const side = SIDES[seg.side];
    const dx = inward ? -side.dx : side.dx, dy = inward ? -side.dy : side.dy;
    ctx.fillStyle = fill;
    ctx.strokeStyle = mark;
    ctx.lineWidth = opts.thick ? 3 : 1.6;
    for (const [x, y] of segmentCells(seg)) {
      ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
      drawChevron(ctx, (x + 0.5) * CELL, (y + 0.5) * CELL, dx, dy, CELL * 0.45);
    }
  };
  for (const r of map.routes) {
    zone(r.entry, PAL.entry, PAL.entryMark, true);
    zone(r.exit, PAL.exit, PAL.exitMark, false);
  }

  if (opts.flowLines && !map.tiles) {
    ctx.setLineDash([10, 10]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(226,232,240,0.35)';
    for (const r of map.routes) {
      const a = segmentCells(r.entry), b = segmentCells(r.exit);
      const pa = a[(a.length / 2) | 0], pb = b[(b.length / 2) | 0];
      ctx.beginPath();
      ctx.moveTo((pa[0] + 0.5) * CELL, (pa[1] + 0.5) * CELL);
      ctx.lineTo((pb[0] + 0.5) * CELL, (pb[1] + 0.5) * CELL);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
}

function drawMapPreview(canvas, map) {
  const dpr = window.devicePixelRatio || 1;
  const cw = canvas.clientWidth || 180;
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(cw * H / W * dpr);
  const ctx = canvas.getContext('2d');
  const s = canvas.width / W;
  ctx.setTransform(s, 0, 0, s, 0, 0);
  drawBackground(ctx, map, { noGrid: false, flowLines: true, thick: true });
}

// ---- towers ----------------------------------------------------------------
// A tower being upgraded or sold: a border that runs clockwise from the top
// (filling as an upgrade builds, draining as a sale goes through) and a
// bobbing badge above it with the new level or the refund.
function drawWorkBorder(ctx, t, p, time, color, label) { // label null: no badge
  p = Math.max(0, Math.min(1, p));
  const h = CELL - 1.5, r = 6, x0 = t.x - h, y0 = t.y - h, x1 = t.x + h, y1 = t.y + h;
  const border = () => {
    ctx.beginPath();
    ctx.moveTo(t.x, y0);
    ctx.arcTo(x1, y0, x1, y1, r); ctx.arcTo(x1, y1, x0, y1, r);
    ctx.arcTo(x0, y1, x0, y0, r); ctx.arcTo(x0, y0, x1, y0, r);
    ctx.closePath();
  };
  const len = 8 * h - 8 * r + 2 * Math.PI * r;
  ctx.save();
  ctx.lineCap = 'round';
  border(); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(15,23,42,0.75)'; ctx.stroke();
  border(); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(253,230,138,0.25)'; ctx.stroke();
  if (p > 0) {
    ctx.setLineDash([len * p, len]);
    border(); ctx.lineWidth = 2.5; ctx.strokeStyle = color;
    ctx.shadowColor = color; ctx.shadowBlur = 6; ctx.stroke();
  }
  ctx.restore();
  if (label === null) return;

  const by = (y0 - 14 >= 0 ? y0 - 7 : y1 + 7) + Math.sin(time * 5) * 1.5; // below on the top row
  ctx.save();
  ctx.font = '700 9px -apple-system, "Helvetica Neue", Arial, sans-serif';
  const w = Math.max(22, ctx.measureText(label).width + 10);
  roundRectPath(ctx, t.x - w / 2, by - 6, w, 12, 6);
  ctx.fillStyle = color; ctx.fill();
  ctx.fillStyle = '#1c1917';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, t.x, by + 0.5);
  ctx.restore();
}

// links: for fence slingers, which sides join a neighbouring fence {l, r, t, b}
function drawTower(ctx, type, level, x, y, size, angle, time, flash, links) {
  const def = TOWERS[type], c = def.color, h = size / 2 - 1.5;
  const maxed = level >= def.levels.length - 1;
  const s = h;
  links = links || {};
  ctx.save();

  roundRectPath(ctx, x - h, y - h, 2 * h, 2 * h, size * 0.16);
  ctx.fillStyle = PAL.plate;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = maxed ? '#fde68a' : hexA(c, 0.55);
  ctx.stroke();

  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (type) {
    case 'dart': { // Fence Slinger: rails, a post, and a slingshot that turns to aim
      // Rails run toward every touching fence (see fenceLinks), so lines,
      // corners, T-junctions, crossings and one-cell jogs all join up.
      //  - Side neighbour level or one row lower: rails run straight to that edge.
      //  - Side neighbour one row higher: a raised stub meets its rails, and a
      //    short drop brings it down to ours.
      //  - Top/bottom neighbour one column over: rails run in the strip the two
      //    tiles share, half a cell off centre.
      const cell = size / 2;
      const side = k => (links[k] || []);
      const lMain = side('l').some(o => o >= 0), rMain = side('r').some(o => o >= 0);
      const lHigh = side('l').includes(-1), rHigh = side('r').includes(-1);
      const tAl = side('t').includes(0), bAl = side('b').includes(0);
      const tJog = side('t').filter(o => o !== 0), bJog = side('b').filter(o => o !== 0);
      const jogs = tJog.length + bJog.length;
      const anyV = tAl || bAl || jogs || lHigh || rHigh;
      const drawH = lMain || rMain || !anyV || jogs || lHigh || rHigh;
      const plankH = (x0, x1, dy) => {
        ctx.fillRect(x0, s * 0.05 + dy, x1 - x0, s * 0.17);
        ctx.fillRect(x0, s * 0.4 + dy, x1 - x0, s * 0.17);
      };
      const plankV = (xc, y0, y1, half) => {
        ctx.fillRect(xc - half, y0, s * 0.17, y1 - y0);
        ctx.fillRect(xc + half - s * 0.17, y0, s * 0.17, y1 - y0);
      };
      let need0 = -s * 0.42, need1 = s * 0.42; // how far level rails must reach to meet the uprights
      for (const o of tJog.concat(bJog)) {
        need0 = Math.min(need0, o * cell / 2 - s * 0.25);
        need1 = Math.max(need1, o * cell / 2 + s * 0.25);
      }
      ctx.fillStyle = '#a0703c';
      if (drawH) {
        const x0 = lMain ? -s - 2 : (rMain && anyV ? need0 : -s + 2);
        const x1 = rMain ? s + 2 : (lMain && anyV ? need1 : s - 2);
        plankH(x0, x1, 0);
      }
      if (tAl || bAl) {
        const y0 = tAl ? -s - 2 : (drawH ? s * 0.05 : -s + 2);
        const y1 = bAl ? s + 2 : (drawH ? s * 0.57 : s - 2);
        plankV(0, y0, y1, s * 0.42);
      }
      for (const o of tJog) plankV(o * cell / 2, -s - 2, s * 0.57, s * 0.25);
      for (const o of bJog) plankV(o * cell / 2, s * 0.05, s + 2, s * 0.25);
      if (lHigh) plankH(-s - 2, s * 0.42, -cell);
      if (rHigh) plankH(-s * 0.42, s + 2, -cell);
      if (lHigh || rHigh) plankV(0, s * 0.05 - cell, s * 0.57, s * 0.42);
      ctx.fillStyle = '#8b5a2b';
      ctx.strokeStyle = '#5c3a1a'; ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-s * 0.18, s * 0.72); ctx.lineTo(-s * 0.18, -s * 0.1);
      ctx.lineTo(0, -s * 0.28); ctx.lineTo(s * 0.18, -s * 0.1); ctx.lineTo(s * 0.18, s * 0.72);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.translate(0, -s * 0.15);
      ctx.rotate(angle + Math.PI / 2);
      ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(-s * 0.3, -s * 0.55);
      ctx.moveTo(0, 0); ctx.lineTo(s * 0.3, -s * 0.55);
      ctx.stroke();
      ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-s * 0.3, -s * 0.52);
      ctx.quadraticCurveTo(0, flash > 0 ? -s * 0.5 : -s * 0.12, s * 0.3, -s * 0.52);
      ctx.stroke();
      if (flash <= 0) { circle(ctx, 0, -s * 0.3, s * 0.13); ctx.fillStyle = '#9ca3af'; ctx.fill(); }
      break;
    }
    case 'scatter': { // Pumpkin Catapult: wheeled base, arm swings toward the target
      ctx.fillStyle = '#8b5a2b';
      ctx.fillRect(-s * 0.65, s * 0.2, s * 1.3, s * 0.18);
      ctx.fillStyle = '#6b4423';
      circle(ctx, -s * 0.45, s * 0.45, s * 0.17); ctx.fill();
      circle(ctx, s * 0.45, s * 0.45, s * 0.17); ctx.fill();
      ctx.strokeStyle = '#a0703c'; ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-s * 0.35, s * 0.22); ctx.lineTo(0, -s * 0.12); ctx.lineTo(s * 0.35, s * 0.22);
      ctx.stroke();
      ctx.translate(0, -s * 0.12);
      ctx.rotate(angle);
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(s * 0.35, 0); ctx.lineTo(-s * 0.6, 0); ctx.stroke();
      if (flash <= 0) drawPumpkin(ctx, -s * 0.62, 0, s * 0.27);
      else { circle(ctx, -s * 0.62, 0, s * 0.16); ctx.fillStyle = '#6b4423'; ctx.fill(); }
      break;
    }
    case 'frost': { // Sprinkler: a spinning head flinging droplets
      ctx.fillStyle = 'rgba(54,83,20,0.6)';
      ctx.beginPath(); ctx.ellipse(0, s * 0.35, s * 0.6, s * 0.22, 0, 0, Math.PI * 2); ctx.fill();
      circle(ctx, 0, 0, s * 0.36);
      ctx.fillStyle = '#64748b'; ctx.fill();
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.rotate(time * 3);
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-s * 0.62, 0); ctx.lineTo(s * 0.62, 0); ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      circle(ctx, -s * 0.62, 0, s * 0.1); ctx.fill();
      circle(ctx, s * 0.62, 0, s * 0.1); ctx.fill();
      ctx.fillStyle = c;
      for (const sgn of [-1, 1]) {
        for (let i = 1; i <= 3; i++) {
          const a = -i * 0.35, rr = s * (0.7 + i * 0.07);
          circle(ctx, sgn * Math.cos(a) * rr, sgn * Math.sin(a) * rr, s * (0.09 - i * 0.015)); ctx.fill();
        }
      }
      circle(ctx, 0, 0, s * 0.13); ctx.fillStyle = flash > 0 ? '#ffffff' : c; ctx.fill();
      break;
    }
    case 'flak': { // Firework Rack: a crate of rockets that tilts toward the target
      ctx.save();
      ctx.translate(0, s * 0.15);
      ctx.rotate(Math.max(-0.6, Math.min(0.6, Math.atan2(Math.cos(angle), -Math.sin(angle)) * 0.4)));
      const colors = ['#f472b6', '#67e8f9', '#facc15'];
      [-1, 0, 1].forEach((k, i) => {
        if (flash > 0 && k === 0) return;
        ctx.save();
        ctx.translate(k * s * 0.3, 0);
        ctx.rotate(k * 0.22);
        ctx.fillStyle = colors[i];
        ctx.fillRect(-s * 0.09, -s * 0.75, s * 0.18, s * 0.5);
        ctx.fillStyle = '#fde68a';
        ctx.beginPath(); ctx.moveTo(-s * 0.09, -s * 0.75); ctx.lineTo(0, -s * 0.92); ctx.lineTo(s * 0.09, -s * 0.75); ctx.fill();
        ctx.restore();
      });
      ctx.restore();
      roundRectPath(ctx, -s * 0.52, s * 0.05, s * 1.04, s * 0.58, 2);
      ctx.fillStyle = '#8b5a2b'; ctx.fill();
      ctx.strokeStyle = '#5c3a1a'; ctx.lineWidth = 1; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s * 0.52, s * 0.25); ctx.lineTo(s * 0.52, s * 0.25);
      ctx.moveTo(-s * 0.52, s * 0.44); ctx.lineTo(s * 0.52, s * 0.44);
      ctx.stroke();
      break;
    }
    case 'arc': { // Firefly Jar: glass jar, lid, glowing bugs drifting inside
      roundRectPath(ctx, -s * 0.42, -s * 0.42, s * 0.84, s * 1.05, s * 0.18);
      ctx.fillStyle = '#1e293b'; ctx.fill();
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#a16207';
      ctx.fillRect(-s * 0.48, -s * 0.62, s * 0.96, s * 0.22);
      for (let i = 0; i < 4; i++) {
        const fx = Math.sin(time * 1.7 + i * 2.1) * s * 0.24;
        const fy = s * 0.1 + Math.cos(time * 1.3 + i * 1.7) * s * 0.28;
        const pulse = 0.5 + 0.5 * Math.sin(time * 5 + i * 1.3);
        circle(ctx, fx, fy, s * 0.17);
        ctx.fillStyle = hexA(c, flash > 0 ? 0.6 : 0.15 + pulse * 0.2); ctx.fill();
        circle(ctx, fx, fy, s * 0.07);
        ctx.fillStyle = c; ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(-s * 0.3, -s * 0.32, s * 0.08, s * 0.7);
      break;
    }
    case 'lance': { // Searchlight: tripod and a lamp that swings to aim
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, s * 0.05); ctx.lineTo(-s * 0.55, s * 0.65);
      ctx.moveTo(0, s * 0.05); ctx.lineTo(s * 0.55, s * 0.65);
      ctx.moveTo(0, s * 0.05); ctx.lineTo(0, s * 0.7);
      ctx.stroke();
      ctx.translate(0, -s * 0.05);
      ctx.rotate(angle);
      ctx.fillStyle = 'rgba(254,249,195,0.16)';
      ctx.beginPath();
      ctx.moveTo(s * 0.5, -s * 0.28); ctx.lineTo(s * 1.3, -s * 0.55); ctx.lineTo(s * 1.3, s * 0.55); ctx.lineTo(s * 0.5, s * 0.28);
      ctx.closePath(); ctx.fill();
      roundRectPath(ctx, -s * 0.45, -s * 0.3, s * 0.8, s * 0.6, s * 0.12);
      ctx.fillStyle = '#334155'; ctx.fill();
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-s * 0.25, -s * 0.3); ctx.lineTo(-s * 0.25, s * 0.3);
      ctx.moveTo(-s * 0.05, -s * 0.3); ctx.lineTo(-s * 0.05, s * 0.3);
      ctx.stroke();
      ctx.fillStyle = '#475569';
      ctx.fillRect(s * 0.33, -s * 0.36, s * 0.15, s * 0.72);
      ctx.fillStyle = flash > 0 ? '#ffffff' : '#fef9c3';
      ctx.beginPath(); ctx.ellipse(s * 0.5, 0, s * 0.08, s * 0.3, 0, 0, Math.PI * 2); ctx.fill();
      break;
    }
  }
  ctx.restore();

  const n = level + 1, gap = 4.5, start = x - (n - 1) * gap / 2;
  ctx.fillStyle = maxed ? '#fde68a' : c;
  for (let i = 0; i < n; i++) { circle(ctx, start + i * gap, y + h - 3, 1.25); ctx.fill(); }
  ctx.restore();
}

function drawPumpkin(ctx, x, y, r) {
  ctx.fillStyle = '#f97316';
  ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 0.9;
  ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.82, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#c2410c';
  ctx.beginPath(); ctx.ellipse(x, y, r * 0.42, r * 0.82, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#65a30d';
  ctx.fillRect(x - r * 0.12, y - r * 1.1, r * 0.24, r * 0.35);
}

// ---- enemies ---------------------------------------------------------------
// Owl parts are drawn around (0,0) after the caller translates to the owl.
function owlTufts(ctx, r, size) {
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(sgn * r * 0.85, -r * 0.45);
    ctx.lineTo(sgn * r * 0.72, -r * (0.55 + size * 0.85));
    ctx.lineTo(sgn * r * 0.22, -r * 0.8);
    ctx.closePath();
    ctx.fill();
  }
}

// Big eyes (pupils glance toward the heading) and a small beak.
function owlFace(ctx, r, angle, eyeColor, eyeSize, angry) {
  const er = r * eyeSize, ex = r * 0.4, ey = -r * 0.2;
  const lx = Math.cos(angle) * er * 0.35, ly = Math.sin(angle) * er * 0.35;
  if (angry) { ctx.shadowColor = eyeColor; ctx.shadowBlur = 6; }
  for (const sgn of [-1, 1]) {
    circle(ctx, sgn * ex, ey, er);
    ctx.fillStyle = eyeColor; ctx.fill();
  }
  ctx.shadowBlur = 0;
  for (const sgn of [-1, 1]) {
    circle(ctx, sgn * ex + lx, ey + ly, er * 0.5);
    ctx.fillStyle = '#0f172a'; ctx.fill();
  }
  if (angry) { // slanted brows
    ctx.strokeStyle = '#2a1408'; ctx.lineWidth = 2;
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(sgn * r * 0.78, ey - er * 1.35);
      ctx.lineTo(sgn * r * 0.12, ey - er * 0.55);
      ctx.stroke();
    }
  }
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.moveTo(-r * 0.14, r * 0.05);
  ctx.lineTo(r * 0.14, r * 0.05);
  ctx.lineTo(0, r * 0.32);
  ctx.closePath(); ctx.fill();
}
function drawEnemyShape(ctx, def, x, y, angle, time, bob, color) {
  const r = def.r;
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1.2;
  switch (def.shape) {
    case 'mouse': { // side view, faces the way it runs
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(Math.cos(angle) < -0.1 ? -1 : 1, 1);
      const gait = Math.sin(time * 22 + bob);
      ctx.translate(0, -Math.abs(gait) * 1.2);
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#e8b4c4'; ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-r * 0.9, r * 0.1);
      ctx.quadraticCurveTo(-r * 1.7, -r * 0.1 + gait * r * 0.4, -r * 2.3, -r * 0.5);
      ctx.stroke();
      ctx.fillStyle = '#e8b4c4';
      circle(ctx, -r * 0.4 + gait * r * 0.25, r * 0.62, r * 0.18); ctx.fill();
      circle(ctx, r * 0.4 - gait * r * 0.25, r * 0.62, r * 0.18); ctx.fill();
      ctx.fillStyle = color; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.ellipse(-r * 0.1, r * 0.1, r * 1.0, r * 0.62, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); // head with pointed snout
      ctx.moveTo(r * 0.35, -r * 0.45);
      ctx.quadraticCurveTo(r * 1.0, -r * 0.5, r * 1.45, r * 0.05);
      ctx.quadraticCurveTo(r * 0.9, r * 0.4, r * 0.35, r * 0.3);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      circle(ctx, r * 0.45, -r * 0.6, r * 0.42); ctx.fill(); ctx.stroke();
      circle(ctx, r * 0.45, -r * 0.6, r * 0.24); ctx.fillStyle = '#f9a8d4'; ctx.fill();
      circle(ctx, r * 0.88, -r * 0.12, r * 0.12); ctx.fillStyle = '#0f172a'; ctx.fill();
      circle(ctx, r * 1.45, r * 0.05, r * 0.12); ctx.fillStyle = '#f472b6'; ctx.fill();
      ctx.restore();
      break;
    }
    case 'beetle': { // seen from above, pointing where it walks
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      const step = Math.sin(time * 20 + bob);
      ctx.strokeStyle = '#1e1b2e'; ctx.lineWidth = 0.9;
      for (const sgn of [-1, 1]) {
        for (let i = -1; i <= 1; i++) {
          const sw = (i === 0 ? -step : step) * r * 0.25;
          ctx.beginPath();
          ctx.moveTo(i * r * 0.55, sgn * r * 0.5);
          ctx.lineTo(i * r * 0.7 + sw, sgn * r * 1.2);
          ctx.stroke();
        }
      }
      ctx.beginPath();
      ctx.moveTo(r * 1.05, -r * 0.15); ctx.lineTo(r * 1.6, -r * 0.6);
      ctx.moveTo(r * 1.05, r * 0.15); ctx.lineTo(r * 1.6, r * 0.6);
      ctx.stroke();
      circle(ctx, r * 0.95, 0, r * 0.4); ctx.fillStyle = '#1e1b2e'; ctx.fill();
      ctx.fillStyle = color; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(-r * 0.05, 0, r * 1.0, r * 0.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(r * 0.85, 0); ctx.lineTo(-r * 1.0, 0); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.beginPath(); ctx.ellipse(r * 0.25, -r * 0.4, r * 0.32, r * 0.14, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      break;
    }
    case 'acorn': { // walking acorn with a cap and little feet
      ctx.save();
      ctx.translate(x, y);
      const step = Math.sin(time * 9 + bob);
      ctx.rotate(step * 0.1);
      ctx.fillStyle = '#4a2c17';
      for (const sgn of [-1, 1]) {
        const lift = Math.max(0, sgn * step) * r * 0.2;
        ctx.beginPath(); ctx.ellipse(sgn * r * 0.35, r * 1.05 - lift, r * 0.24, r * 0.14, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = color; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-r * 0.85, -r * 0.2);
      ctx.bezierCurveTo(-r * 0.9, r * 0.6, -r * 0.3, r * 0.95, 0, r * 1.05);
      ctx.bezierCurveTo(r * 0.3, r * 0.95, r * 0.9, r * 0.6, r * 0.85, -r * 0.2);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.beginPath(); ctx.ellipse(-r * 0.45, r * 0.25, r * 0.14, r * 0.38, 0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7a4a24';
      ctx.beginPath(); ctx.ellipse(0, -r * 0.2, r * 1.0, r * 0.62, 0, Math.PI, Math.PI * 2); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      for (const [px, py] of [[-0.5, -0.42], [0, -0.6], [0.5, -0.42], [-0.25, -0.3], [0.25, -0.3]]) {
        circle(ctx, px * r, py * r, r * 0.08); ctx.fill();
      }
      ctx.strokeStyle = '#4a2c17'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(0, -r * 0.8); ctx.lineTo(r * 0.15, -r * 1.15); ctx.stroke();
      ctx.fillStyle = '#1f130a';
      circle(ctx, -r * 0.3, r * 0.15, r * 0.11); ctx.fill();
      circle(ctx, r * 0.3, r * 0.15, r * 0.11); ctx.fill();
      ctx.restore();
      break;
    }
    case 'acornhalf': { // tumbling half acorn showing its pale cut face
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(time * 5 + bob);
      ctx.scale(Math.floor(bob * 10) % 2 ? 1 : -1, 1);
      ctx.fillStyle = color; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(r * 1.0, -r * 0.95, r * 0.95, -r * 0.15);
      ctx.bezierCurveTo(r * 0.95, r * 0.6, r * 0.3, r * 0.95, 0, r * 1.05);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#7a4a24';
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(r * 1.0, -r * 0.95, r * 0.95, -r * 0.15);
      ctx.lineTo(0, -r * 0.15);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f3dfbd';
      ctx.fillRect(-r * 0.12, -r * 0.15, r * 0.24, r * 1.15);
      circle(ctx, r * 0.45, r * 0.25, r * 0.13); ctx.fillStyle = '#1f130a'; ctx.fill();
      ctx.restore();
      break;
    }
    case 'badger': { // stocky body, white face with dark stripes
      ctx.save();
      ctx.translate(x, y);
      const step = Math.sin(time * 8 + bob);
      ctx.rotate(step * 0.06);
      ctx.fillStyle = '#1f2937';
      for (const sgn of [-1, 1]) {
        const lift = Math.max(0, sgn * step) * r * 0.15;
        ctx.beginPath(); ctx.ellipse(sgn * r * 0.55, r * 0.98 - lift, r * 0.26, r * 0.16, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = color; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(0, r * 0.25, r * 1.05, r * 0.85, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#374151';
      circle(ctx, -r * 0.6, -r * 0.78, r * 0.22); ctx.fill();
      circle(ctx, r * 0.6, -r * 0.78, r * 0.22); ctx.fill();
      ctx.fillStyle = '#f1f5f9';
      ctx.beginPath(); ctx.ellipse(0, -r * 0.3, r * 0.72, r * 0.62, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#111827';
      for (const sgn of [-1, 1]) {
        ctx.beginPath(); ctx.ellipse(sgn * r * 0.32, -r * 0.45, r * 0.17, r * 0.48, sgn * 0.15, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#f8fafc';
      circle(ctx, -r * 0.3, -r * 0.34, r * 0.07); ctx.fill();
      circle(ctx, r * 0.3, -r * 0.34, r * 0.07); ctx.fill();
      ctx.fillStyle = '#111827';
      ctx.beginPath(); ctx.ellipse(0, r * 0.12, r * 0.17, r * 0.11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      break;
    }
    case 'owlet': {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(time * 10 + bob) * 0.12); // waddle
      ctx.fillStyle = color;
      owlTufts(ctx, r, 0.75);
      ctx.beginPath(); ctx.ellipse(0, r * 0.1, r * 0.95, r * 1.05, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,240,220,0.35)';
      ctx.beginPath(); ctx.ellipse(0, r * 0.5, r * 0.55, r * 0.45, 0, 0, Math.PI * 2); ctx.fill();
      owlFace(ctx, r, angle, '#ffffff', 0.36, false);
      ctx.restore();
      break;
    }
    case 'nightowl': {
      ctx.save();
      ctx.translate(x, y);
      const flap = Math.sin(time * 12 + bob);
      ctx.fillStyle = color;
      for (const sgn of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(sgn * r * 0.55, -r * 0.15);
        ctx.quadraticCurveTo(sgn * r * 1.4, -r * (0.6 + flap * 0.5), sgn * r * 2.05, -r * (0.25 + flap * 0.75));
        ctx.quadraticCurveTo(sgn * r * 1.5, r * 0.2, sgn * r * 0.6, r * 0.5);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      for (const sgn of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(sgn * r * 1.1, -r * (0.1 + flap * 0.3));
        ctx.lineTo(sgn * r * 1.7, -r * (0.15 + flap * 0.6));
        ctx.lineTo(sgn * r * 1.2, r * 0.2);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = color;
      owlTufts(ctx, r * 0.85, 0.6);
      ctx.beginPath(); ctx.ellipse(0, 0, r * 0.8, r * 0.95, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      owlFace(ctx, r * 0.9, angle, '#fef9c3', 0.36, false);
      ctx.restore();
      break;
    }
    case 'hornedowl': {
      ctx.save();
      ctx.translate(x, y);
      const flap = Math.sin(time * 3 + bob) * 0.15;
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (const sgn of [-1, 1]) { // folded wings
        ctx.beginPath();
        ctx.ellipse(sgn * r * 0.85, r * 0.25, r * 0.38, r * 0.85, sgn * (0.35 + flap), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = color;
      for (const sgn of [-1, 1]) { // tall horns
        ctx.beginPath();
        ctx.moveTo(sgn * r * 0.75, -r * 0.45);
        ctx.lineTo(sgn * r * 1.0, -r * 1.55);
        ctx.lineTo(sgn * r * 0.25, -r * 0.85);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.beginPath(); ctx.ellipse(0, r * 0.1, r * 0.98, r * 1.12, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(60,30,10,0.55)'; ctx.lineWidth = 1.2;
      for (const [cx, cy] of [[-r * 0.3, r * 0.55], [r * 0.3, r * 0.55], [0, r * 0.8]]) { // chest feathers
        ctx.beginPath(); ctx.moveTo(cx - 2, cy - 1.5); ctx.lineTo(cx, cy); ctx.lineTo(cx + 2, cy - 1.5); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,235,210,0.28)';
      ctx.beginPath(); ctx.ellipse(0, -r * 0.2, r * 0.8, r * 0.48, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      owlFace(ctx, r, angle, '#fde047', 0.3, true);
      ctx.restore();
      break;
    }
  }
}

function drawEnemy(ctx, e, time) {
  const d = e.def;
  let x = e.x, y = e.y;
  if (e.flying) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(x + 3, y + 7, d.r * 0.9, d.r * 0.4, 0, 0, Math.PI * 2); ctx.fill();
    y -= 3 + Math.sin(time * 4 + e.bob) * 1.5;
  }
  drawEnemyShape(ctx, d, x, y, e.angle, time, e.bob, e.hitT > 0 ? '#ffffff' : d.color);
  if (e.slowT > 0) {
    circle(ctx, x, y, d.r + 2.5);
    ctx.strokeStyle = 'rgba(165,243,252,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
  }
  if (e.hp < e.maxHp) {
    const w = Math.max(12, d.r * 2.4), f = Math.max(0, e.hp / e.maxHp);
    const bx = x - w / 2, by = y - d.r - 6;
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(bx - 0.5, by - 0.5, w + 1, 3.5);
    ctx.fillStyle = f > 0.5 ? '#4ade80' : f > 0.25 ? '#facc15' : '#f87171';
    ctx.fillRect(bx, by, w * f, 2.5);
  }
}

// Fence Slingers touching this one on each side. Each side lists the
// neighbours' offsets in cells along that edge: 0 when lined up, -1 or +1
// when shifted by one cell (left/right: row offset, top/bottom: column offset).
function fenceLinks(game, t) {
  const fence = (x, y) => { const o = game.towerAt(x, y); return o && o.type === 'dart' && !o.selling ? o : null; };
  const L = new Set(), R = new Set(), T = new Set(), B = new Set();
  for (const d of [0, 1]) {
    let o = fence(t.cx - 1, t.cy + d); if (o && o.cx === t.cx - 2) L.add(o.cy - t.cy);
    o = fence(t.cx + 2, t.cy + d); if (o && o.cx === t.cx + 2) R.add(o.cy - t.cy);
    o = fence(t.cx + d, t.cy - 1); if (o && o.cy === t.cy - 2) T.add(o.cx - t.cx);
    o = fence(t.cx + d, t.cy + 2); if (o && o.cy === t.cy + 2) B.add(o.cx - t.cx);
  }
  return { l: [...L], r: [...R], t: [...T], b: [...B] };
}

// ---- renderer --------------------------------------------------------------
class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.scale = 1;
    this.bg = null;
    this.map = null;
    this.resize();
    if (window.ResizeObserver) new ResizeObserver(() => this.resize()).observe(canvas);
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.scale = w / W;
    this.bg = null;
  }

  setMap(map) { this.map = map; this.bg = null; }

  background() {
    if (this.bg) return this.bg;
    const c = document.createElement('canvas');
    c.width = this.canvas.width; c.height = this.canvas.height;
    const ctx = c.getContext('2d');
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    drawBackground(ctx, this.map || MAPS[0]);
    this.bg = c;
    return c;
  }

  // Returns the placement check for the ghost tower (or null).
  draw(game, ui, time) {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.background(), 0, 0);
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    if (!game) return null;

    // path preview
    if (ui.showPath) {
      ctx.save();
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 6]);
      ctx.lineDashOffset = -time * 24;
      game.routes.forEach((r, k) => {
        if (!r.line && r.path.length < 2) return;
        ctx.strokeStyle = k === 0 ? 'rgba(94,234,212,0.38)' : 'rgba(253,224,71,0.34)';
        ctx.beginPath();
        if (r.line) r.line.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        else {
          r.path.forEach(([x, y], i) => {
            const px = (x + 0.5) * CELL, py = (y + 0.5) * CELL;
            if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
          });
        }
        ctx.stroke();
      });
      ctx.restore();
    }

    // hovered or selected tower range
    let hoverTower = null;
    if (!ui.placing && ui.mouse) hoverTower = game.towerAt(Math.floor(ui.mouse.x / CELL), Math.floor(ui.mouse.y / CELL));
    for (const t of [ui.selected, hoverTower]) {
      if (!t || !game.towers.includes(t)) continue;
      const s = game.stats(t);
      circle(ctx, t.x, t.y, s.range);
      ctx.fillStyle = hexA(t.def.color, t === ui.selected ? 0.07 : 0.045);
      ctx.fill();
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = hexA(t.def.color, 0.55);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // ground marks (pumpkin splats, puddles) sit under towers and enemies
    for (const f of game.effects) {
      if (f.kind !== 'splat' && f.kind !== 'puddle') continue;
      const a = Math.max(0, f.life / f.max);
      if (f.kind === 'splat') {
        ctx.fillStyle = `rgba(249,115,22,${0.55 * a})`;
        for (const [dx, dy, r] of f.blobs) { circle(ctx, f.x + dx, f.y + dy, r); ctx.fill(); }
      } else {
        ctx.fillStyle = `rgba(125,211,252,${0.3 * a})`;
        ctx.beginPath(); ctx.ellipse(f.x, f.y + 2, f.r, f.r * 0.45, 0, 0, Math.PI * 2); ctx.fill();
      }
    }

    for (const t of game.towers) {
      const links = t.type === 'dart' ? fenceLinks(game, t) : null;
      let size = CELL * 2;
      if (t.upg) ctx.globalAlpha = 0.55 + 0.15 * Math.sin(time * 6);
      if (t.selling) { // shrinks and fades away as the sale goes through
        const p = Math.min(1, t.selling.t / t.selling.dur);
        ctx.globalAlpha = 1 - 0.7 * p;
        size *= 1 - 0.4 * p;
      }
      drawTower(ctx, t.type, t.level, t.x, t.y, size, t.angle, time, t.flash, t.selling ? null : links);
      ctx.globalAlpha = 1;
    }
    if (ui.selected && game.towers.includes(ui.selected)) {
      const t = ui.selected;
      roundRectPath(ctx, t.x - CELL + 0.5, t.y - CELL + 0.5, CELL * 2 - 1, CELL * 2 - 1, 7);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    for (const t of game.towers) {
      // the phone tower popup shows this badge itself, on top of its Target pill
      if (t.upg) drawWorkBorder(ctx, t, t.upg.t / t.upg.dur, time, '#facc15', ui.popBadge === t ? null : `\u25B2${t.level + 2}`);
      else if (t.selling) drawWorkBorder(ctx, t, 1 - t.selling.t / t.selling.dur, time, '#fde047', `+${t.selling.value}g`);
    }

    // shell shadows under everything airborne
    for (const p of game.projectiles) {
      if (p.kind !== 'shell') continue;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 3, 1.5, 0, 0, Math.PI * 2); ctx.fill();
    }

    for (const e of game.enemies) if (!e.flying) drawEnemy(ctx, e, time);
    for (const e of game.enemies) if (e.flying) drawEnemy(ctx, e, time);

    for (const p of game.projectiles) {
      if (p.kind === 'bolt' && p.slow) { // water droplet
        ctx.strokeStyle = 'rgba(125,211,252,0.45)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke();
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.y - p.py, p.x - p.px));
        ctx.fillStyle = '#7dd3fc';
        ctx.beginPath(); ctx.moveTo(3, 0); ctx.quadraticCurveTo(-1, -2.6, -2.4, 0); ctx.quadraticCurveTo(-1, 2.6, 3, 0); ctx.fill();
        ctx.restore();
      } else if (p.kind === 'bolt') { // pebble
        ctx.strokeStyle = 'rgba(203,213,225,0.35)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke();
        circle(ctx, p.x, p.y, 2.2); ctx.fillStyle = '#9ca3af'; ctx.fill();
        ctx.strokeStyle = '#4b5563'; ctx.lineWidth = 0.7; ctx.stroke();
      } else if (p.kind === 'shell') { // pumpkin
        drawPumpkin(ctx, p.x, p.y - p.h, 3.8);
      } else if (p.kind === 'missile') { // bottle rocket
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle);
        ctx.fillStyle = p.rocket || '#f472b6'; ctx.fillRect(-4, -1.4, 7, 2.8);
        ctx.fillStyle = '#fde68a';
        ctx.beginPath(); ctx.moveTo(3, -1.4); ctx.lineTo(5.5, 0); ctx.lineTo(3, 1.4); ctx.fill();
        ctx.fillStyle = '#fb923c'; ctx.fillRect(-6.5, -1, 2.5, 2);
        ctx.restore();
      }
    }

    for (const f of game.effects) {
      const a = Math.max(0, f.life / f.max);
      switch (f.kind) {
        case 'beam': { // searchlight cone with a bright core
          const ang = Math.atan2(f.y1 - f.y0, f.x1 - f.x0), len = Math.hypot(f.x1 - f.x0, f.y1 - f.y0);
          ctx.save(); ctx.translate(f.x0, f.y0); ctx.rotate(ang);
          ctx.globalAlpha = a;
          ctx.fillStyle = 'rgba(254,249,195,0.35)';
          ctx.beginPath(); ctx.moveTo(0, -2.5); ctx.lineTo(len, -9); ctx.lineTo(len, 9); ctx.lineTo(0, 2.5); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();
          circle(ctx, len, 0, 6); ctx.fillStyle = 'rgba(254,249,195,0.5)'; ctx.fill();
          ctx.restore();
          break;
        }
        case 'splat':
        case 'puddle':
          break;
        case 'p':
          ctx.globalAlpha = a;
          ctx.fillStyle = f.color;
          ctx.fillRect(f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
          break;
        case 'ring':
          ctx.globalAlpha = a;
          circle(ctx, f.x, f.y, f.r0 + (f.r1 - f.r0) * (1 - a));
          ctx.strokeStyle = f.color; ctx.lineWidth = 2; ctx.stroke();
          break;
        case 'line':
          ctx.globalAlpha = a;
          ctx.strokeStyle = f.color; ctx.lineWidth = f.width * a + 0.5;
          ctx.beginPath(); ctx.moveTo(f.pts[0][0], f.pts[0][1]); ctx.lineTo(f.pts[1][0], f.pts[1][1]); ctx.stroke();
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
          ctx.stroke();
          break;
        case 'zap': {
          ctx.globalAlpha = a;
          const jag = [];
          for (let i = 0; i < f.pts.length - 1; i++) {
            const [x0, y0] = f.pts[i], [x1, y1] = f.pts[i + 1];
            const nx = -(y1 - y0), ny = x1 - x0, len = Math.hypot(nx, ny) || 1;
            jag.push([x0, y0]);
            for (let k = 1; k < 4; k++) {
              const j = (Math.random() - 0.5) * 9;
              jag.push([x0 + (x1 - x0) * k / 4 + nx / len * j, y0 + (y1 - y0) * k / 4 + ny / len * j]);
            }
          }
          jag.push(f.pts[f.pts.length - 1]);
          for (const [col, wdt] of [[hexA(f.color, 0.4), 4], ['#ffffff', 1.2]]) {
            ctx.strokeStyle = col; ctx.lineWidth = wdt;
            ctx.beginPath();
            jag.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            ctx.stroke();
          }
          break;
        }
        case 'text':
          ctx.globalAlpha = Math.min(1, a * 1.6);
          ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(0,0,0,0.7)';
          ctx.strokeText(f.text, f.x, f.y);
          ctx.fillStyle = f.color;
          ctx.fillText(f.text, f.x, f.y);
          break;
      }
    }
    ctx.globalAlpha = 1;

    // phone layout: the spot the tower ring will build on
    if (ui.ring) {
      const { gx, gy } = ui.ring;
      roundRectPath(ctx, gx * CELL + 1, gy * CELL + 1, CELL * 2 - 2, CELL * 2 - 2, 6);
      ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fill();
      ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.stroke();
      ctx.setLineDash([]);
    }

    // ghost tower
    if (ui.placing && ui.mouse && (game.state === 'ready' || game.state === 'playing')) {
      const { gx, gy } = game.snapCell(ui.mouse.x, ui.mouse.y);
      const res = game.checkPlacement(ui.placing, gx, gy);
      const def = TOWERS[ui.placing];
      const x = (gx + 1) * CELL, y = (gy + 1) * CELL;
      const col = res.ok || res.gold ? def.color : '#fb7185';
      circle(ctx, x, y, def.levels[0].range);
      ctx.fillStyle = hexA(col, 0.07); ctx.fill();
      ctx.strokeStyle = hexA(col, 0.45); ctx.lineWidth = 1; ctx.stroke();
      ctx.globalAlpha = 0.65;
      drawTower(ctx, ui.placing, 0, x, y, CELL * 2, -Math.PI / 2, time, 0);
      ctx.globalAlpha = 1;
      if (!res.ok) {
        ctx.fillStyle = res.gold ? 'rgba(253,224,71,0.22)' : 'rgba(251,113,133,0.38)';
        ctx.fillRect(gx * CELL, gy * CELL, CELL * 2, CELL * 2);
      }
      return res;
    }
    return null;
  }
}
