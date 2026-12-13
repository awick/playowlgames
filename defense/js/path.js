'use strict';
// Flow-field pathfinding: Dijkstra outward from the exit cells gives every
// cell its distance to the exit. Enemies walk downhill. 8 directions, no
// cutting corners past blocked cells.

const DIRS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];
const NCELLS = COLS * ROWS;
const cellIdx = (x, y) => y * COLS + x;

class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v;
    const topK = k[0], topV = v[0];
    const lk = k.pop(), lv = v.pop();
    const n = k.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const m = (r < n && k[r] < k[l]) ? r : l;
        if (k[m] >= lk) break;
        k[i] = k[m]; v[i] = v[m]; i = m;
      }
      k[i] = lk; v[i] = lv;
    }
    this.lastKey = topK;
    return topV;
  }
}

function canStep(blocked, x, y, dx, dy) {
  const nx = x + dx, ny = y + dy;
  if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) return false;
  if (blocked[cellIdx(nx, ny)]) return false;
  if (dx && dy && (blocked[cellIdx(x + dx, y)] || blocked[cellIdx(x, y + dy)])) return false;
  return true;
}

function computeField(blocked, exitCells) {
  // Float64 matters: heap keys are doubles, so a Float32 store would make
  // `d > dist[i]` true after rounding and silently skip cells.
  const dist = new Float64Array(NCELLS).fill(Infinity);
  const heap = new MinHeap();
  for (const [x, y] of exitCells) {
    const i = cellIdx(x, y);
    if (!blocked[i]) { dist[i] = 0; heap.push(0, i); }
  }
  while (heap.size) {
    const i = heap.pop();
    const d = heap.lastKey;
    if (d > dist[i]) continue;
    const x = i % COLS, y = (i / COLS) | 0;
    for (const [dx, dy, c] of DIRS) {
      // moving x,y -> n is symmetric to n -> x,y for the corner rule
      if (!canStep(blocked, x, y, dx, dy)) continue;
      const ni = cellIdx(x + dx, y + dy);
      const nd = d + c;
      if (nd < dist[ni]) { dist[ni] = nd; heap.push(nd, ni); }
    }
  }
  return dist;
}

// Best neighbouring cell to move to from (x, y), or null if stuck.
function stepFrom(dist, blocked, x, y) {
  let best = Infinity, bx = -1, by = -1;
  for (const [dx, dy, c] of DIRS) {
    if (!canStep(blocked, x, y, dx, dy)) continue;
    const d = dist[cellIdx(x + dx, y + dy)] + c;
    if (d < best - 1e-6) { best = d; bx = x + dx; by = y + dy; }
  }
  return (bx < 0 || best === Infinity) ? null : [bx, by];
}

function tracePath(dist, blocked, x, y) {
  const pts = [[x, y]];
  if (!isFinite(dist[cellIdx(x, y)])) return pts;
  let guard = 0;
  while (dist[cellIdx(x, y)] > 0 && guard++ < NCELLS) {
    const n = stepFrom(dist, blocked, x, y);
    if (!n) break;
    [x, y] = n;
    pts.push([x, y]);
  }
  return pts;
}
