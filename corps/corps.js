// Drum & Hoot Corps Internatowl: the page. Rules are in model.js (CorpsModel), sound in
// music.js (CorpsMusic). This draws the field and the owls, and runs the screens.
(function () {
  'use strict';
  const M = window.CorpsModel, Music = window.CorpsMusic;
  const $ = s => document.querySelector(s);
  const KEY = 'owlcorps.v1', BACKUP = 'owlcorps.v1.backup', MUTE_KEY = 'owlcorps.muted';
  const COLORS = [
    { name: 'Purple and gold', main: '#6d28d9', accent: '#fbbf24' },
    { name: 'Red and white', main: '#b91c1c', accent: '#f8fafc' },
    { name: 'Green and gold', main: '#15803d', accent: '#facc15' },
    { name: 'Blue and silver', main: '#1d4ed8', accent: '#cbd5e1' },
    { name: 'Black and orange', main: '#27272a', accent: '#f97316' },
  ];
  const PART_NAMES = ['Opener', 'Part 2', 'Part 3', 'Closer'];
  const FEATURES = { all: 'Everyone', brass: 'Horns', drums: 'Drums', guard: 'Color guard' };
  const ENERGY = ['', 'very quiet', 'quiet', 'lively', 'loud', 'very loud'];
  const HARD = ['', 'easy', 'fairly easy', 'medium', 'hard', 'very hard'];
  const TRACK_ICON = { brass: '🎺', drums: '🥁', march: '🚶', guard: '🚩', run: '🎬' };
  const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const pct = v => Math.round(v * 100) + '%';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---- saving ----
  let S = null, loadedOk = true;
  function load() {
    let raw = null;
    try { raw = localStorage.getItem(KEY) || localStorage.getItem(BACKUP); } catch (e) { loadedOk = false; }
    if (raw) { try { const s = JSON.parse(raw); if (s && s.v === 1 && s.show) return s; } catch (e) { /* bad save */ } }
    return null;
  }
  function save() {
    if (!S || !loadedOk) return;
    try {
      const j = JSON.stringify(S);
      localStorage.setItem(KEY, j);
      const b = JSON.parse(localStorage.getItem(BACKUP) || 'null');
      if (!b || (b.earned || 0) <= S.earned) localStorage.setItem(BACKUP, j);
    } catch (e) { /* full or blocked */ }
  }

  // ---- who's in the corps ----
  function roster(s) {
    const out = [];
    const add = k => { for (let i = 0; i < (s.owned[k] || 0); i++) out.push({ id: k + i, kind: k, sec: M.KINDS[k].sec, front: !!M.KINDS[k].front, n: out.length }); };
    M.BRASS.forEach(add); M.BATTERY.forEach(add); M.FRONT.forEach(add); M.GUARD.forEach(add);
    return out;
  }

  // ---- drill shapes, in yards: x across from the 50 (+ right), y from the front sideline ----
  const CY = 24, D = 53.33;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const FORM_FN = {
    block(n) {
      const sp = 2.5, cols = Math.max(1, Math.ceil(Math.sqrt(n * 2))), rows = Math.ceil(n / cols);
      return Array.from({ length: n }, (_, i) => {
        const row = Math.floor(i / cols), col = i % cols, cnt = row === rows - 1 ? n - row * cols : cols;
        return { x: (col - (cnt - 1) / 2) * sp, y: CY + (row - (rows - 1) / 2) * sp };
      });
    },
    line(n) {
      const per = Math.ceil(n / 2), sp = Math.min(2.6, 56 / per);
      return Array.from({ length: n }, (_, i) => {
        const row = i % 2, j = Math.floor(i / 2), cnt = row ? Math.floor(n / 2) : per;
        return { x: (j - (cnt - 1) / 2) * sp + (row ? sp / 2 : 0), y: CY + (row ? 3 : -3) };
      });
    },
    arc(n) {
      const two = n > 26, out = [];
      for (let i = 0; i < n; i++) {
        const ring = two ? i % 2 : 0, k = two ? Math.floor(i / 2) : i, cnt = two ? Math.ceil(n / 2) : n;
        const R = clamp(cnt * 0.9, 7, 24) - ring * 3.2;
        const a = -Math.PI * (0.88 - 0.76 * (cnt === 1 ? 0.5 : k / (cnt - 1)));
        out.push({ x: R * Math.cos(a), y: CY - 7 - R * Math.sin(a) * 0.8 });
      }
      return out;
    },
    wedge(n) {
      const kmax = Math.max(1, Math.ceil((n - 1) / 2)), st = Math.min(1.8, 27 / kmax);
      return Array.from({ length: n }, (_, i) => {
        const k = Math.ceil(i / 2), side = i % 2 ? -1 : 1;
        return { x: side * k * st, y: CY - 9 + k * st * 0.95 };
      });
    },
    circle(n, hp) {
      const two = n > 44;
      return Array.from({ length: n }, (_, i) => {
        const ring = two ? i % 2 : 0, k = two ? Math.floor(i / 2) : i, cnt = two ? Math.ceil(n / 2) : n;
        const R = clamp(cnt * 2.3 / (2 * Math.PI), 3.5, 18) - ring * 3.5;
        const a = (k / cnt) * Math.PI * 2 + hp * Math.PI * 0.6 * (ring ? -1 : 1) + Math.PI / 2;
        return { x: R * Math.cos(a), y: CY + 2 + R * Math.sin(a) * 1.4 };
      });
    },
    diamond(n) {
      const R = clamp(n * 2.2 / (4 * Math.SQRT2), 4, 18);
      const P = [[0, R], [R, 0], [0, -R], [-R, 0]];
      return Array.from({ length: n }, (_, i) => {
        const u = (i / n) * 4, e = Math.floor(u), f = u - e, a = P[e], b = P[(e + 1) % 4];
        return { x: a[0] + (b[0] - a[0]) * f, y: CY + 2 + (a[1] + (b[1] - a[1]) * f) * 1.35 };
      });
    },
    spiral(n, hp) {
      const Rm = clamp(Math.sqrt(n) * 2.8, 6, 20);
      return Array.from({ length: n }, (_, i) => {
        const f = (i + 1) / n, r = 1.5 + f * Rm, a = f * Math.PI * 3.4 + hp * Math.PI * 1.1;
        return { x: r * Math.cos(a), y: CY + 2 + r * Math.sin(a) * 1.3 };
      });
    },
    owl(n) {
      // two ring eyes with a cluster of pupils in each, a beak, and ear tufts
      const e = Math.max(1, Math.floor(n * 0.28)), pu = n >= 24 ? Math.max(2, Math.floor(n * 0.07)) : 0;
      const rest = n - 2 * e - 2 * pu, beak = Math.ceil(rest / 2), tufts = rest - beak;
      const Re = clamp(e * 2.1 / (2 * Math.PI), 2.2, 9), ex = Re + 2.4, ey = CY + 4;
      const out = [];
      for (let s = 0; s < 2; s++) {
        const cx = (s ? 1 : -1) * ex;
        for (let i = 0; i < e; i++) { const a = (i / e) * Math.PI * 2; out.push({ x: cx + Re * Math.cos(a), y: ey + Re * Math.sin(a) * 1.55 }); }
        for (let i = 0; i < pu; i++) { const a = (i / pu) * Math.PI * 2, r = i === 0 ? 0 : 1.8; out.push({ x: cx + (i === 0 ? 0 : r * Math.cos(a)), y: ey - Re * 0.2 + (i === 0 ? 0 : r * Math.sin(a) * 1.5) }); }
      }
      for (let j = 0; j < beak; j++) {
        const f = beak === 1 ? 0 : j / (beak - 1);
        out.push({ x: (j % 2 ? 1 : -1) * 1.8 * (1 - f), y: ey - Re * 1.25 - 1.5 - f * (3 + Re * 0.4) });
      }
      for (let j = 0; j < tufts; j++) {
        const s = j % 2 ? 1 : -1, k = Math.floor(j / 2), cnt = Math.ceil(tufts / 2), f = cnt === 1 ? 0.5 : k / (cnt - 1);
        out.push({ x: s * (ex + Re * 0.55 + f * 3.5), y: ey + Re * 1.3 + 1 + f * 5 });
      }
      return out;
    },
    front(n, hp) {
      const sp = Math.min(2, 64 / Math.max(1, n));
      const e = hp < 0.5 ? 2 * hp * hp : 1 - Math.pow(-2 * hp + 2, 2) / 2;
      return Array.from({ length: n }, (_, i) => ({ x: (i - (n - 1) / 2) * sp, y: CY + 10 - e * 18 }));
    },
  };

  // where everyone stands in part i, hp (0..1) of the way through it
  function layout(s, i, hp) {
    const P = s.show[i], R = roster(s), map = new Map();
    const brass = R.filter(m => m.sec === 'brass'), batt = R.filter(m => m.sec === 'drums' && !m.front);
    const front = R.filter(m => m.front), guard = R.filter(m => m.sec === 'guard');
    const fn = FORM_FN[P.form] || FORM_FN.block;
    let maxY = 0;
    const put = (m, p) => { map.set(m.id, p); if (p.y > maxY) maxY = p.y; };
    if (P.feature === 'drums' && batt.length) {
      const pts = fn(brass.length, hp);
      brass.forEach((m, j) => put(m, { x: pts[j].x, y: clamp(pts[j].y + 6, 14, 50) }));
      const cols = Math.min(6, batt.length), rows = Math.ceil(batt.length / cols);
      batt.forEach((m, j) => {
        const row = Math.floor(j / cols), col = j % cols, cnt = row === rows - 1 ? batt.length - row * cols : cols;
        put(m, { x: (col - (cnt - 1) / 2) * 2.2, y: 8 + row * 2.2 });
      });
    } else {
      const a = brass.filter((_, j) => j % 2 === 0), b = brass.filter((_, j) => j % 2 === 1).reverse();
      const order = a.concat(batt, b);
      const pts = fn(order.length, hp);
      const dy = P.feature === 'brass' ? -4 : P.feature === 'guard' ? 6 : 0;
      order.forEach((m, j) => put(m, { x: pts[j].x, y: clamp(pts[j].y + dy, 4, 50) }));
    }
    const gy = P.feature === 'guard' ? 7 : Math.min(50, maxY + 4.5);
    const gsp = Math.min(3.2, 60 / Math.max(1, guard.length));
    guard.forEach((m, j) => map.set(m.id, { x: (j - (guard.length - 1) / 2) * gsp, y: gy + (j % 2) * (P.feature === 'guard' ? 1.5 : 1) }));
    front.forEach((m, j) => map.set(m.id, { x: (j - (front.length - 1) / 2) * 3.6, y: -4.6 }));
    return map;
  }

  // a member's own small mistake in a part: off their spot by more when the part isn't learned
  function hash(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
  function slip(m, i, s) {
    const L = s.learn[i], r = m.front ? 0 : Math.pow(1 - (m.sec === 'guard' ? L.guard : L.march), 1.3) * 2.6;
    const h = hash(m.id + ':' + i + ':' + s.season), a = (h % 1000) / 1000 * Math.PI * 2, d = ((h >>> 10) % 1000) / 1000;
    return { x: Math.cos(a) * r * d, y: Math.sin(a) * r * d * 0.8, late: ((h >>> 20) % 1000) / 1000 * (1 - L.march) * 0.3 };
  }

  // ---- the field, seen from the press box ----
  const cv = $('#field'), g = cv.getContext('2d');
  let W = 0, H = 0, V = null;
  function resize() {
    const r = cv.getBoundingClientRect(), dpr = Math.min(2.5, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    setCamera(cam.halfW, cam.top);
  }
  // The camera zooms to fit the corps: a small corps fills the view, a big one (or a company
  // front) pulls it back. halfW: yards each side of the 50 at the front sideline; top: the
  // farthest yard line to keep in view.
  const cam = { halfW: 20, top: 34, ready: false };
  function setCamera(halfW, top) {
    const sN = W / (2 * halfW), sF = sN * 0.6;
    const f = y => sN * y + (sF - sN) * y * y / (2 * D);
    const k = clamp((H * 0.84) / (f(top) - f(-7.5)), 0.22, W / H < 1.5 ? 0.95 : 0.62);
    V = { sN, sF, k, baseY: H + k * f(-7.5) };
  }
  function aimCamera(pts, snap) {
    let ax = 6, ay = 18;
    for (const p of pts) { ax = Math.max(ax, Math.abs(p[1])); ay = Math.max(ay, p[2]); }
    const aspect = W / Math.max(1, H);
    const halfW = clamp((ax + 5) * (aspect < 1.5 ? 1.15 : 1), 15, 36), top = clamp(ay + 13, 30, D + 9);
    const a = snap || !cam.ready ? 1 : 0.06;
    cam.halfW += (halfW - cam.halfW) * a; cam.top += (top - cam.top) * a; cam.ready = true;
    setCamera(cam.halfW, cam.top);
  }
  function proj(x, y) {
    const s = V.sN + (V.sF - V.sN) * (y / D);
    const sy = V.baseY - V.k * (V.sN * y + (V.sF - V.sN) * y * y / (2 * D));
    return [W / 2 + x * s, sy, s];
  }
  let crowd = null;
  function drawField(t, show) {
    const [, farY] = proj(0, D);
    // sky
    const sky = g.createLinearGradient(0, 0, 0, farY);
    sky.addColorStop(0, '#070a18'); sky.addColorStop(1, '#1b2147');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    // light towers
    if (farY > 30) for (const sx of [0.12, 0.88]) {
      const lx = W * sx, ly = Math.max(10, farY * 0.22);
      const glow = g.createRadialGradient(lx, ly, 2, lx, ly, W * 0.22);
      glow.addColorStop(0, 'rgba(255,250,220,0.55)'); glow.addColorStop(1, 'rgba(255,250,220,0)');
      g.fillStyle = glow; g.fillRect(lx - W * 0.22, ly - W * 0.22, W * 0.44, W * 0.44);
      g.fillStyle = '#fffbe6';
      for (let i = 0; i < 4; i++) g.fillRect(lx - 9 + i * 5, ly - 2, 3.4, 3.4);
    }
    // far stands and their crowd
    const standTop = Math.max(farY * 0.35, farY - H * 0.14);
    g.fillStyle = '#121735'; g.fillRect(0, standTop, W, farY - standTop);
    if (!crowd || crowd.w !== W) {
      crowd = { w: W, dots: [] };
      const cols = ['#f87171', '#fbbf24', '#60a5fa', '#a78bfa', '#f472b6', '#e5e7eb', '#34d399'];
      let h = 7;
      for (let i = 0; i < W / 3.2; i++) for (let row = 0; row < 4; row++) { h = (h * 1103515245 + 12345) >>> 0; crowd.dots.push([i * 3.2 + (h % 3), row, cols[h % cols.length], (h >>> 8) % 100 / 100]); }
    }
    const rowH = (farY - standTop) / 4.4;
    for (const [x, row, c, ph] of crowd.dots) {
      const jump = show ? Math.max(0, Math.sin(t * 6 + ph * 20)) * rowH * 0.25 * show : 0;
      g.fillStyle = c; g.globalAlpha = 0.55;
      g.fillRect(x, standTop + rowH * (row + 0.4) - jump, 2.2, 2.2);
    }
    g.globalAlpha = 1;
    // the track in front, then the grass in 5-yard stripes
    const quad = (x0, y0, x1, y1, fill) => {
      const a = proj(x0, y0), b = proj(x1, y0), c = proj(x1, y1), d = proj(x0, y1);
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(c[0], c[1]); g.lineTo(d[0], d[1]); g.closePath();
      g.fillStyle = fill; g.fill();
    };
    quad(-90, -9, 90, 0, '#2f5b35');
    quad(-90, -9, 90, -7.5, '#7c3f2c');
    for (let x = -80; x < 80; x += 5) quad(x, 0, x + 5, D, (Math.round(x / 5) & 1) ? '#2e7d3a' : '#34883f');
    // end zones
    quad(-70, 0, -50, D, '#276c33'); quad(50, 0, 70, D, '#276c33');
    // lines
    g.strokeStyle = 'rgba(255,255,255,0.78)';
    for (let x = -50; x <= 50; x += 5) {
      const a = proj(x, 0), b = proj(x, D);
      g.lineWidth = x % 50 === 0 ? 2 : 1;
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    }
    g.lineWidth = 2;
    for (const y of [0, D]) { const a = proj(-70, y), b = proj(70, y); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
    // hash marks
    g.lineWidth = 1;
    for (let x = -49; x <= 49; x++) for (const y of [20, 33.3]) { const a = proj(x, y - 0.4), b = proj(x, y + 0.4); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
    // numbers
    g.fillStyle = 'rgba(255,255,255,0.7)'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let x = -40; x <= 40; x += 10) for (const y of [9, D - 9]) {
      const [px, py, s] = proj(x, y), num = String(50 - Math.abs(x));
      g.font = `800 ${Math.max(7, s * 2.6)}px Nunito, sans-serif`;
      g.save(); g.translate(px, py); g.scale(1, y < D / 2 ? 0.75 : 0.6); g.fillText(num, 0, 0); g.restore();
    }
    // midfield owl
    const [mx, my, ms] = proj(0, D / 2);
    g.save(); g.translate(mx, my); g.scale(1, 0.42);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.beginPath(); g.arc(0, 0, ms * 6, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.2)';
    for (const sx of [-1, 1]) { g.beginPath(); g.arc(sx * ms * 2.2, -ms * 0.6, ms * 1.6, 0, Math.PI * 2); g.fill(); }
    g.restore();
    // drum major's podium
    const [px, py, ps] = proj(0, -1.6);
    g.fillStyle = '#d6d3d1'; g.fillRect(px - ps * 1.1, py - ps * 0.9, ps * 2.2, ps * 0.9);
    g.fillStyle = '#a8a29e'; g.fillRect(px - ps * 1.1, py - ps * 0.2, ps * 2.2, ps * 0.2);
  }

  // one owl. s: pixels per yard here. beat: 0..1 within the beat, or null standing still.
  function drawOwl(m, sx, sy, s, t, beat, hi) {
    const col = COLORS[S.colors] || COLORS[0], uni = S.extras.uniform;
    const r = s * 0.55;
    const bob = beat == null ? Math.sin(t * 2 + m.n) * r * 0.04 : -Math.abs(Math.sin(beat * Math.PI)) * r * 0.22;
    const y = sy + bob;
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.beginPath(); g.ellipse(sx, sy + r * 0.1, r * 0.9, r * 0.3, 0, 0, Math.PI * 2); g.fill();
    if (hi) { g.strokeStyle = 'rgba(253,224,71,0.85)'; g.lineWidth = Math.max(1, r * 0.25); g.beginPath(); g.ellipse(sx, sy, r * 1.3, r * 0.45, 0, 0, Math.PI * 2); g.stroke(); }
    if (uni >= 3) { g.fillStyle = col.accent; g.beginPath(); g.moveTo(sx - r * 0.75, y - r * 1.9); g.lineTo(sx + r * 0.75, y - r * 1.9); g.lineTo(sx + r * 1.05, y - r * 0.15); g.lineTo(sx - r * 1.05, y - r * 0.15); g.fill(); }
    // body
    g.fillStyle = uni >= 1 ? col.main : '#8a6a4b';
    g.beginPath(); g.ellipse(sx, y - r * 1.05, r * 0.78, r * 1.05, 0, 0, Math.PI * 2); g.fill();
    if (uni === 0) { g.fillStyle = col.main; g.fillRect(sx - r * 0.72, y - r * 1.75, r * 1.44, r * 0.9); }
    if (uni >= 1) { g.fillStyle = col.accent; g.fillRect(sx - r * 0.12, y - r * 1.95, r * 0.24, r * 1.7); }
    // head
    const hy = y - r * 2.25;
    g.fillStyle = '#9b7653';
    g.beginPath(); g.arc(sx, hy, r * 0.72, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(sx - r * 0.65, hy - r * 0.3); g.lineTo(sx - r * 0.55, hy - r * 1.05); g.lineTo(sx - r * 0.2, hy - r * 0.6); g.fill();
    g.beginPath(); g.moveTo(sx + r * 0.65, hy - r * 0.3); g.lineTo(sx + r * 0.55, hy - r * 1.05); g.lineTo(sx + r * 0.2, hy - r * 0.6); g.fill();
    if (m.back) { g.fillStyle = '#7d5c3f'; g.beginPath(); g.arc(sx, hy + r * 0.1, r * 0.5, 0, Math.PI * 2); g.fill(); }
    else if (r > 2.2) {
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(sx - r * 0.3, hy, r * 0.25, 0, Math.PI * 2); g.arc(sx + r * 0.3, hy, r * 0.25, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#111';
      g.beginPath(); g.arc(sx - r * 0.3, hy, r * 0.12, 0, Math.PI * 2); g.arc(sx + r * 0.3, hy, r * 0.12, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#f59e0b';
      g.beginPath(); g.moveTo(sx - r * 0.1, hy + r * 0.2); g.lineTo(sx + r * 0.1, hy + r * 0.2); g.lineTo(sx, hy + r * 0.42); g.fill();
    }
    if (uni >= 2) { // a hat with a plume
      g.fillStyle = col.main; g.fillRect(sx - r * 0.45, hy - r * 1.25, r * 0.9, r * 0.6);
      g.fillStyle = '#111'; g.fillRect(sx - r * 0.5, hy - r * 0.7, r, r * 0.12);
      g.fillStyle = col.accent;
      g.beginPath(); g.ellipse(sx + Math.sin(t * 3 + m.n) * r * 0.08, hy - r * 1.6, r * 0.16, r * 0.42, 0, 0, Math.PI * 2); g.fill();
    }
    // the instrument
    const gold = '#facc15', hit = beat == null ? 0 : Math.max(0, 1 - beat * 4);
    const k = m.kind;
    if (k === 'trumpet' || k === 'mello') {
      const up = beat == null ? 0 : r * 0.25;
      g.strokeStyle = gold; g.lineWidth = Math.max(1, r * 0.18);
      g.beginPath(); g.moveTo(sx, hy + r * 0.35); g.lineTo(sx + r * 0.9, hy + r * 0.2 - up); g.stroke();
      g.fillStyle = gold; g.beginPath(); g.arc(sx + r * 0.95, hy + r * 0.2 - up, r * (k === 'mello' ? 0.42 : 0.3), 0, Math.PI * 2); g.fill();
    } else if (k === 'bari') {
      g.fillStyle = gold; g.beginPath(); g.arc(sx + r * 0.75, hy - r * 0.2, r * 0.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#a16207'; g.beginPath(); g.arc(sx + r * 0.75, hy - r * 0.2, r * 0.28, 0, Math.PI * 2); g.fill();
    } else if (k === 'tuba') {
      g.fillStyle = gold; g.beginPath(); g.arc(sx + r * 0.55, hy - r * 0.75, r * 0.85, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#a16207'; g.beginPath(); g.arc(sx + r * 0.55, hy - r * 0.75, r * 0.5, 0, Math.PI * 2); g.fill();
    } else if (k === 'snare') {
      g.fillStyle = '#e5e7eb'; g.fillRect(sx - r * 0.6, y - r * 0.95, r * 1.2, r * 0.45);
      g.fillStyle = '#f8fafc'; g.beginPath(); g.ellipse(sx, y - r * 0.95, r * 0.6, r * 0.18, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#78350f'; g.lineWidth = Math.max(1, r * 0.1);
      g.beginPath(); g.moveTo(sx - r * 0.3, y - r * 1.05 - hit * r * 0.6); g.lineTo(sx - r * 0.7, y - r * 1.5); g.moveTo(sx + r * 0.3, y - r * 1.05 - (1 - hit) * r * 0.3); g.lineTo(sx + r * 0.7, y - r * 1.5); g.stroke();
    } else if (k === 'tenor') {
      g.fillStyle = '#f1f5f9';
      for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(sx + (i - 1.5) * r * 0.42, y - r * 0.9 - (i % 3 === 0 ? 0 : r * 0.12), r * 0.24, r * 0.12, 0, 0, Math.PI * 2); g.fill(); }
    } else if (k === 'bass') {
      g.fillStyle = '#f8fafc'; g.beginPath(); g.arc(sx, y - r * 0.95, r * 0.75, 0, Math.PI * 2); g.fill();
      g.strokeStyle = col.main; g.lineWidth = Math.max(1, r * 0.16); g.stroke();
    } else if (k === 'cymbal') {
      const gap = r * (0.2 + (1 - hit) * 0.5);
      g.fillStyle = gold;
      for (const sd of [-1, 1]) { g.beginPath(); g.ellipse(sx + sd * gap, y - r * 1.1, r * 0.14, r * 0.6, 0, 0, Math.PI * 2); g.fill(); }
    } else if (k === 'marimba') {
      g.fillStyle = '#7c2d12'; g.fillRect(sx - r * 1.5, y - r * 0.8, r * 3, r * 0.5);
      g.fillStyle = '#d97706'; for (let i = 0; i < 6; i++) g.fillRect(sx - r * 1.4 + i * r * 0.48, y - r * 0.85, r * 0.36, r * 0.3);
    } else if (k === 'timpani') {
      g.fillStyle = '#b45309'; g.beginPath(); g.ellipse(sx, y - r * 0.6, r * 1.1, r * 0.75, 0, 0, Math.PI); g.fill();
      g.fillStyle = '#f5f5f4'; g.beginPath(); g.ellipse(sx, y - r * 0.6, r * 1.1, r * 0.3, 0, 0, Math.PI * 2); g.fill();
    } else if (k === 'flag') {
      const wave = Math.sin(t * 5 + m.n * 0.7), top = y - r * 4.2;
      g.strokeStyle = '#e7e5e4'; g.lineWidth = Math.max(1, r * 0.12);
      g.beginPath(); g.moveTo(sx + r * 0.4, y - r * 1.2); g.lineTo(sx + r * 0.4 + wave * r * 0.5, top); g.stroke();
      g.fillStyle = m.n % 2 ? col.accent : col.main;
      g.beginPath(); g.moveTo(sx + r * 0.4 + wave * r * 0.5, top);
      g.quadraticCurveTo(sx + r * 1.6, top + r * 0.4 + wave * r * 0.5, sx + r * 2.4, top + r * 0.5 + wave * r * 0.3);
      g.lineTo(sx + r * 0.4 + wave * r * 0.3, top + r * 1.6); g.closePath(); g.fill();
    } else if (k === 'rifle') {
      const toss = beat == null ? 0 : Math.max(0, Math.sin(((t * 0.5 + m.n * 0.05) % 1) * Math.PI)) * r * 3;
      const a = t * (beat == null ? 1.5 : 7) + m.n;
      g.save(); g.translate(sx + r * 0.6, y - r * 1.6 - toss); g.rotate(a);
      g.fillStyle = '#f5f5f4'; g.fillRect(-r * 1.1, -r * 0.1, r * 2.2, r * 0.2);
      g.fillStyle = '#78350f'; g.fillRect(-r * 1.1, -r * 0.12, r * 0.6, r * 0.24);
      g.restore();
    }
  }
  function drawMajor(t, beat) {
    const [sx, sy, s] = proj(0, -1.6);
    const r = s * 0.6, y = sy - s * 0.9;
    drawOwl({ kind: 'major', n: 0, back: true }, sx, y, s * 1.1, t, null, false);
    const up = beat == null ? 0.2 : Math.abs(Math.sin(beat * Math.PI));
    g.strokeStyle = '#f8fafc'; g.lineWidth = Math.max(1.5, r * 0.22); g.lineCap = 'round';
    g.beginPath();
    g.moveTo(sx - r * 0.6, y - r * 1.8); g.lineTo(sx - r * 1.4, y - r * (2.2 + up * 1.4));
    g.moveTo(sx + r * 0.6, y - r * 1.8); g.lineTo(sx + r * 1.4, y - r * (2.2 + up * 1.4));
    g.stroke(); g.lineCap = 'butt';
  }

  // ---- what's moving: a preview of one part, a whole show, or a practice ----
  let anim = null;     // { parts: [{ i, t0, dur, beat }], end, show }
  let fx = null;       // { track, until }
  const ease = u => u * u * (3 - 2 * u);
  function frame() {
    if (!V || !W) { requestAnimationFrame(frame); return; }
    const now = Music.now(), t = performance.now() / 1000;
    let part = selPart, hp = 0, tp = 1, from = null, beat = null, cheer = 0;
    document.body.classList.toggle('watching', !!anim && !anim.show);
    if (anim) {
      const lt = now - anim.start;
      let k = anim.parts.findIndex(p => lt < p.t0 + p.dur);
      if (k < 0) {
        k = anim.parts.length - 1;
        if (anim.show) cheer = Math.min(1, (lt - anim.parts[k].t0 - anim.parts[k].dur) / 0.6);
        if (lt > anim.end) { const done = anim.done; anim = null; if (done) done(); requestAnimationFrame(frame); return; }
      }
      const P = anim.parts[k], local = Math.max(0, lt - P.t0);
      part = P.i;
      const trans = Math.min(P.beat * 8, P.dur * 0.32);
      tp = k === 0 && !anim.fromPart ? 1 : clamp(local / trans, 0, 1);
      hp = clamp((local - trans) / Math.max(0.1, P.dur - trans), 0, 1);
      from = k > 0 ? anim.parts[k - 1].i : anim.fromPart != null ? anim.fromPart : null;
      if (lt >= 0 && local < P.dur) beat = (local / P.beat) % 1;
      updateHud(k, lt);
    }
    const R = roster(S), to = layout(S, part, hp), fromMap = from != null ? layout(S, from, 1) : null;
    const pts = [];
    for (const m of R) {
      const a = to.get(m.id), e = slip(m, part, S);
      let x = a.x + e.x, y = a.y + e.y;
      if (fromMap && tp < 1 && fromMap.get(m.id)) {
        const b = fromMap.get(m.id), eb = slip(m, from, S);
        const u = ease(clamp((tp - e.late) / 0.72, 0, 1));
        x = b.x + eb.x + (x - b.x - eb.x) * u; y = b.y + eb.y + (y - b.y - eb.y) * u;
      }
      pts.push([m, x, y]);
    }
    aimCamera(pts);
    drawField(t, cheer || (anim && anim.show ? 0.25 : 0));
    pts.sort((p, q) => q[2] - p[2]);
    const hiSec = fx && t < fx.until ? fx.track : null;
    const lit = m => hiSec && (hiSec === 'run' || (hiSec === 'march' ? !m.front && m.sec !== 'guard' : m.sec === hiSec));
    let majorDrawn = false;
    for (const [m, x, y] of pts) {
      if (!majorDrawn && y < -1.6) { drawMajor(t, beat); majorDrawn = true; }
      const [sx, sy, s] = proj(x, y);
      const b = beat != null ? beat : lit(m) ? (t * 2.2) % 1 : null;
      drawOwl(m, sx, sy, s, t, b, lit(m));
    }
    if (!majorDrawn) drawMajor(t, beat);
    requestAnimationFrame(frame);
  }

  // ---- the screens ----
  let tab = 'show', selPart = 0;
  const views = { show: renderShow, practice: renderPractice, shop: renderShop, season: renderSeason };
  function render() {
    $('#points').textContent = S.points;
    $('#shopPts').textContent = `⭐ ${S.points}`; // on the Shop tab button too, so it stays in view while you shop
    showTotal();
    $('#seasonLine').innerHTML = statusLine();
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    $('#panel').innerHTML = views[tab]();
    const go = $('#go');
    if (S.showNo >= M.SHOWS) go.innerHTML = '🏆 See how the season ended';
    else go.innerHTML = `🎺 Perform at ${esc(M.venue(S, S.showNo))} <small>${S.showNo === M.SHOWS - 1 ? 'points count double' : `show ${S.showNo + 1} of ${M.SHOWS}`}</small>`;
    save();
  }
  // the total earned, in the header: the one number to compare corps by. A new show's points float up from it.
  let lastTotal = null, lastTotalS = null;
  function showTotal() {
    const v = S.earned;
    $('#total').textContent = v.toLocaleString('en-US');
    const d = lastTotalS === S && lastTotal != null ? v - lastTotal : 0;
    lastTotal = v; lastTotalS = S;
    if (d <= 0) return;
    const el = document.createElement('span');
    el.className = 'delta';
    el.textContent = `+${d}`;
    $('#totalChip').appendChild(el);
    setTimeout(() => el.remove(), 1600);
  }
  function statusLine() {
    const C = M.CLASSES[S.cls].name;
    if (S.showNo >= M.SHOWS) return `Season ${S.season} · ${C} · <b>the season is over</b>`;
    const dots = Array.from({ length: Math.max(S.practices, 0) }, () => '●').join('');
    return `Season ${S.season} · ${C} · next: <b>${S.showNo === M.SHOWS - 1 ? 'Championships' : `show ${S.showNo + 1} of ${M.SHOWS}`}</b> · practices left: <b class="dots">${dots || 'none'}</b>`;
  }

  function bar(v, cls) { return `<span class="bar ${cls || ''}"><i style="width:${Math.round(v * 100)}%"></i></span>`; }
  function renderShow() {
    const c = M.counts(S);
    const feats = Object.keys(FEATURES).filter(f => f !== 'guard' || c.guard);
    const opt = (v, label, sel) => `<option value="${v}"${v === sel ? ' selected' : ''}>${esc(label)}</option>`;
    const parts = S.show.map((P, i) => {
      const L = S.learn[i];
      const tracks = ['brass', 'drums', 'march'].concat(c.guard ? ['guard'] : []);
      return `<div class="part${i === selPart ? ' sel' : ''}" data-i="${i}">
        <div class="part-head"><b>${PART_NAMES[i]}</b><button class="listen" data-i="${i}">▶ Watch and listen</button></div>
        <label>Music <select data-i="${i}" data-f="piece">${S.pieces.map(id => opt(id, `${M.PIECES[id].name}: ${ENERGY[M.PIECES[id].energy]}, ${HARD[M.PIECES[id].diff]}`, P.piece)).join('')}</select></label>
        <label>Drill <select data-i="${i}" data-f="form">${S.forms.map(id => opt(id, `${M.FORMS[id].name}: ${HARD[M.FORMS[id].diff]}`, P.form)).join('')}</select></label>
        <label>Show off <select data-i="${i}" data-f="feature">${feats.map(f => opt(f, FEATURES[f], P.feature)).join('')}</select></label>
        <div class="learned">${tracks.map(tk => `<span class="lr"><em>${M.TRACK_NAMES[tk]}</em>${bar(L[tk])}</span>`).join('')}</div>
      </div>`;
    }).join('');
    const checks = M.designChecks(S).map(k => `<li class="${k.ok ? 'ok' : k.half ? 'half' : 'no'}">${k.ok ? '✓' : k.half ? '◐' : '✗'} ${esc(k.ok ? k.yes : k.no || k.yes)}</li>`).join('');
    return `<p class="hint">Your show has four parts. Pick the music, the drill shape the corps makes on the field, and which section gets to show off. ${S.showNo > 0 && S.showNo < M.SHOWS ? 'Changing the music or drill mid-season means learning that part over again.' : 'Change anything you like before the first show: nothing is learned yet.'}</p>
      <div class="parts">${parts}</div>
      <div class="checks"><h3>What the Effect judge looks for</h3><ul>${checks}</ul></div>`;
  }

  function renderPractice() {
    const c = M.counts(S), L = M.avgLearn(S);
    const tracks = ['brass', 'drums', 'march'].concat(c.guard ? ['guard'] : [], ['run']);
    const what = {
      brass: 'The horns go over the music.', drums: 'The drums go over their parts.', march: 'Everyone walks the drill, spot to spot.',
      guard: 'The flags and rifles go over their spins and tosses.', run: 'The whole show from the top. The only way to make it flow, which the Effect judge watches for, and everyone gets a little better.',
    };
    const none = S.practices <= 0 || S.showNo >= M.SHOWS;
    return `<p class="hint">${S.showNo >= M.SHOWS ? 'The season is over.' : S.practices > 0 ? `You have <b>${S.practices}</b> practice${S.practices === 1 ? '' : 's'} before the next show. Each one helps the whole show, every part.` : 'No practices left: time to perform!'} Unused practices don't carry over.</p>
      <div class="practice">${tracks.map(tk => { const done = !M.practiceHelps(S, tk); return `<button class="prac${done ? ' done' : ''}" data-t="${tk}"${none || done ? ' disabled' : ''}>
        <span class="pi">${TRACK_ICON[tk]}</span><span class="pt"><b>${M.TRACK_NAMES[tk]}</b><small>${what[tk]}</small>
        <span class="lr"><em>How well learned</em>${bar(L[tk])}<em class="pv">${pct(L[tk])}</em></span>
        ${done ? '<small class="teach">As good as it gets: no need to practice this</small>' : tk !== 'run' && S.staff[tk] ? `<small class="teach">${M.STAFF[tk].name}${S.staff[tk] > 1 ? ' (expert)' : ''} helping</small>` : ''}</span></button>`; }).join('')}</div>`;
  }

  function buyBtn(state, cost, attrs) {
    const label = state === 'full' ? 'All bought' : state === 'have' ? 'Owned' : `⭐ ${cost}`;
    return `<button class="buy" ${attrs}${state === 'ok' ? '' : ' disabled'}>${label}</button>`;
  }
  function renderShop() {
    const row = (name, blurb, have, btn, extra) => `<div class="item"><div class="it"><b>${esc(name)}</b>${have ? `<span class="have">${have}</span>` : ''}<small>${esc(blurb)}</small>${extra || ''}</div>${btn}</div>`;
    const members = Object.keys(M.KINDS).map(k => {
      const K = M.KINDS[k], st = M.canBuyKind(S, k), n = S.owned[k] || 0;
      const note = st === 'needs' ? `<small class="warn">Needs ${K.needs[1]} flags first.</small>` : '';
      return row(K.name, K.blurb, n ? `you have ${n}` : '', buyBtn(st === 'needs' ? 'poor' : st, M.price(S, k), `data-buy="kind" data-id="${k}"`), note);
    }).join('');
    const music = Object.keys(M.PIECES).map(id => {
      const P = M.PIECES[id], have = S.pieces.includes(id);
      return row(P.name, `${P.blurb} ${cap1(ENERGY[P.energy])}, ${HARD[P.diff]}.`, have ? 'yours' : '', buyBtn(have ? 'have' : S.points >= P.price ? 'ok' : 'poor', P.price, `data-buy="piece" data-id="${id}"`), `<button class="mini listen-piece" data-id="${id}">▶ Listen</button>`);
    }).join('');
    const forms = Object.keys(M.FORMS).map(id => {
      const F = M.FORMS[id], have = S.forms.includes(id);
      return row(F.name, `${F.blurb} ${cap1(HARD[F.diff])} to march.`, have ? 'yours' : '', buyBtn(have ? 'have' : S.points >= F.price ? 'ok' : 'poor', F.price, `data-buy="form" data-id="${id}"`));
    }).join('');
    const staff = Object.keys(M.STAFF).map(id => {
      const T = M.STAFF[id], lv = S.staff[id], pr = T.prices[lv];
      return row(lv === 0 ? T.name : `Expert ${T.name.toLowerCase()}`, lv === 0 ? T.blurb : 'Practice counts for even more.', lv ? (lv === 2 ? 'expert hired' : 'hired') : '', buyBtn(pr == null ? 'full' : S.points >= pr ? 'ok' : 'poor', pr, `data-buy="staff" data-id="${id}"`));
    }).join('');
    const extras = Object.keys(M.EXTRAS).map(id => {
      const X = M.EXTRAS[id], lv = S.extras[id], pr = X.prices[lv];
      return row(pr == null ? X.levels[lv] : `${X.name}: ${X.levels[lv + 1]}`, X.blurb, `now: ${X.levels[lv].toLowerCase()}`, buyBtn(pr == null ? 'full' : S.points >= pr ? 'ok' : 'poor', pr, `data-buy="extra" data-id="${id}"`));
    }).join('');
    return `<p class="hint">The judges' scores are your points: spend them here. New members join knowing none of the show, so the corps needs a little more practice after they arrive.</p>
      <h3 class="shop-h">Members</h3><div class="items">${members}</div>
      <h3 class="shop-h">Music</h3><div class="items">${music}</div>
      <h3 class="shop-h">Drill shapes</h3><div class="items">${forms}</div>
      <h3 class="shop-h">Teachers</h3><div class="items">${staff}</div>
      <h3 class="shop-h">Uniforms and travel</h3><div class="items">${extras}</div>`;
  }
  const cap1 = s => s.charAt(0).toUpperCase() + s.slice(1);

  function renderSeason() {
    const rows = [];
    for (let k = 0; k < M.SHOWS; k++) {
      const r = S.results[k];
      rows.push(`<tr class="${k === S.showNo ? 'next' : ''}"><td>${k + 1}</td><td>${esc(r ? r.venue : M.venue(S, k))}${k === M.SHOWS - 1 ? ' 🏆' : ''}</td><td>${r ? r.total.toFixed(1) : k === S.showNo ? 'next' : ''}</td><td>${r ? `${ordinal(r.place)} of ${r.of}` : ''}</td></tr>`);
    }
    const last = S.results[S.results.length - 1];
    const field = last ? last.field : S.rivals.map(rv => ({ name: rv.name, color: rv.color })).concat([{ name: S.name, you: true }]);
    const standings = field.map((f, j) => `<li class="${f.you ? 'you' : ''}"><span class="dot" style="background:${f.you ? COLORS[S.colors].main : f.color}"></span><span class="nm">${last ? `${ordinal(j + 1)} · ` : ''}${esc(f.name)}</span>${f.total != null ? `<b>${f.total.toFixed(1)}</b>` : ''}</li>`).join('');
    const hist = S.history.slice().reverse().map(h => `<li>Season ${h.season}, ${M.CLASSES[h.cls].name}: ${ordinal(h.place)} of ${h.of} at Championships (${h.total.toFixed(1)})${h.champ ? ' 🏆' : ''}${h.up ? ', moved up' : ''}</li>`).join('');
    const c = M.counts(S);
    return `<div class="season-grid">
      <div><h3>Season ${S.season} shows</h3><table class="sched"><tr><th>#</th><th>Where</th><th>Score</th><th>Place</th></tr>${rows.join('')}</table>
        <p class="hint small">The top ${M.PROMOTE} at Championships move up a class: Fledgling, then Flight, then World Class.</p></div>
      <div><h3>${last ? `Standings after ${esc(last.venue)}` : `Who you're up against`}</h3><ul class="standings">${standings}</ul></div>
    </div>
    ${hist ? `<h3>Past seasons</h3><ul class="hist">${hist}</ul>` : ''}
    <h3>Your corps</h3>
    <p class="hint">${esc(S.name)}: ${c.total} members (${c.brass} horns, ${c.drums} drums${c.guard ? `, ${c.guard} in the color guard` : ''}). ${S.earned} points earned in all.${S.titles ? ` World champions ${S.titles} time${S.titles > 1 ? 's' : ''}!` : ''}</p>
    <div class="corps-btns"><button class="soft" id="btnRename">✏️ Rename or recolor</button><button class="soft" id="btnRestart">↺ Start a new corps</button></div>
    <p class="more"><a href="../">More owl games →</a></p>`;
  }

  // ---- sheets ----
  const sheet = $('#sheet');
  function openSheet(html, onClose) {
    $('#sheetBody').innerHTML = html;
    sheet.classList.remove('hidden');
    sheet.onclose = onClose || null;
    $('#sheetBody').scrollTop = 0;
  }
  function closeSheet() {
    sheet.classList.add('hidden');
    const f = sheet.onclose; sheet.onclose = null;
    if (f) f();
  }
  function ask(text, yes, no) {
    return new Promise(res => {
      openSheet(`<p class="ask">${text}</p><div class="sheet-btns"><button class="big" id="askYes">${yes}</button><button class="soft" id="askNo">${no}</button></div>`, () => res(false));
      $('#askYes').onclick = () => { sheet.onclose = null; closeSheet(); res(true); };
      $('#askNo').onclick = () => closeSheet();
    });
  }
  let toastT = 0;
  function toast(msg, ms) {
    const el = $('#toast');
    el.innerHTML = msg; el.classList.remove('hidden');
    clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), ms || 2400);
  }

  function welcome(again) {
    const sw = COLORS.map((c, i) => `<button class="swatch${i === (S ? S.colors : 0) ? ' on' : ''}" data-c="${i}" title="${c.name}" aria-label="${c.name}" style="--m:${c.main};--a:${c.accent}"></button>`).join('');
    openSheet(`${again ? '<h2>Your corps</h2>' : `<h2>Welcome to Drum &amp; Hoot Corps Internatowl</h2>
      <p>You run a young drum corps: a marching band of owls with horns, drums and flags, putting on a show on a football field. You start small, with three trumpets, two snare drums and a bass drum.</p>
      <ul class="intro"><li>Each season has <b>${M.SHOWS} shows</b>. The last is <b>Championships</b>.</li>
      <li>Before each show, <b>practice</b>, and fix up your <b>show</b>: its music, its drill shapes and who shows off.</li>
      <li>The judges score every show out of 100, and <b>their score is your points</b>. Spend them on new members, music, drill shapes, teachers and uniforms.</li>
      <li>Finish in the <b>top ${M.PROMOTE} at Championships</b> to move up a class. Can you become World Champions?</li></ul>`}
      <label class="namebox">Your corps' name <input id="corpsName" maxlength="32" value="${esc(S ? S.name : 'The Night Owls')}"></label>
      <div class="swatches"><span>Colors</span>${sw}</div>
      <div class="sheet-btns"><button class="big" id="btnStart">${again ? 'Save' : 'Start the season'}</button></div>`);
    let pick = S ? S.colors : 0;
    document.querySelectorAll('.swatch').forEach(b => b.onclick = () => { pick = +b.dataset.c; document.querySelectorAll('.swatch').forEach(x => x.classList.toggle('on', x === b)); });
    $('#btnStart').onclick = () => {
      const name = ($('#corpsName').value || '').trim() || 'The Night Owls';
      if (!S || !again) S = M.fresh(name, pick);
      else { S.name = name; S.colors = pick; }
      Music.ensure();
      closeSheet(); render();
    };
  }

  // ---- playing ----
  function partOpts(i, soft) {
    const L = S.learn[i];
    return { owned: S.owned, learn: { brass: L.brass, drums: L.drums }, feature: S.show[i].feature, soft };
  }
  function watchPart(i) {
    coachStep(0);
    Music.stop(); Music.ensure();
    const from = selPart;
    selPart = i;
    const P = M.PIECES[S.show[i].piece];
    const t0 = Music.now() + 0.15;
    const dur = Music.play(S.show[i].piece, P, partOpts(i), t0);
    anim = { start: t0, parts: [{ i, t0: 0, dur, beat: 60 / P.tempo }], end: dur + 0.3, fromPart: from !== i ? from : null };
    $('#hudTitle').textContent = `${PART_NAMES[i]}: ${P.name}`;
    $('#skip').textContent = 'Skip ⏭';
    document.body.classList.add('watching');
    document.querySelectorAll('.part').forEach(el => el.classList.toggle('sel', +el.dataset.i === selPart));
  }
  function listenPiece(id) {
    Music.stop(); Music.ensure(); anim = null;
    Music.play(id, M.PIECES[id], { owned: S.owned, learn: { brass: 0.9, drums: 0.9 }, feature: 'all', soft: true }, Music.now() + 0.1);
  }

  let hudParts = null;
  function updateHud(k, lt) {
    if (!anim || !anim.show) return;
    const P = anim.parts[k], part = S.show[P.i];
    const label = `${PART_NAMES[P.i]} · ${M.PIECES[part.piece].name} · ${M.FORMS[part.form].name}`;
    if (hudParts !== label) {
      hudParts = label; $('#hudPart').textContent = label;
      document.querySelectorAll('#hudSongs button').forEach(b => b.classList.toggle('on', +b.dataset.k === k));
    }
    if (!scrubbing) $('#scrub').value = Math.round(clamp(lt / showLength(), 0, 1) * 1000);
  }
  const showLength = () => { const p = anim.parts[anim.parts.length - 1]; return p.t0 + p.dur; };

  let cheerT = 0, scrubbing = false;
  async function goShow() {
    if (S.showNo >= M.SHOWS) { seasonOver(); return; }
    if (S.practices > 0 && !(await ask(`You still have ${S.practices} practice${S.practices === 1 ? '' : 's'} left, and they don't carry over. Go to the show anyway?`, 'Go to the show', 'Practice first'))) { if (tab !== 'practice') { tab = 'practice'; render(); } return; }
    Music.stop(); Music.ensure();
    const venue = M.venue(S, S.showNo);
    // judge now (it's saved), reveal after the show
    const res = M.perform(S);
    S.unseen = true;
    save();
    document.body.classList.add('performing');
    $('#hudTitle').textContent = `${S.name} at ${venue}`;
    $('#skip').textContent = 'Skip to the scores ⏭';
    hudParts = null;
    let t = 0;
    const parts = S.show.map((p, i) => {
      const P = M.PIECES[p.piece], dur = Music.duration(p.piece, P);
      const o = { i, t0: t, dur, beat: 60 / P.tempo };
      t += dur + 0.5;
      return o;
    });
    $('#hudSongs').innerHTML = parts.map((p, k) => `<button data-k="${k}" title="${esc(M.PIECES[S.show[p.i].piece].name)}">${PART_NAMES[p.i]}</button>`).join('');
    selPart = 0;
    $('#field').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    anim = { start: 0, parts, end: t + 3.2, show: true, res, done: () => finishShow(res) };
    seekShow(-1.1);
  }
  // Jump to tRel seconds into the show: the music stops and is scheduled again from there.
  // quiet: just move the picture (while the scrub bar is being dragged).
  function seekShow(tRel, quiet) {
    if (!anim || !anim.show) return;
    const total = showLength();
    tRel = Math.min(tRel, total);
    Music.stop();
    clearTimeout(cheerT);
    const now = Music.now() + 0.12;
    anim.start = now - tRel;
    if (quiet) return;
    for (const p of anim.parts) {
      if (p.t0 + p.dur <= tRel) continue;
      const P = M.PIECES[S.show[p.i].piece];
      Music.play(S.show[p.i].piece, P, partOpts(p.i), anim.start + p.t0, p.t0 < tRel ? now - 0.005 : 0);
    }
    const res = anim.res;
    if (tRel < total - 0.3) cheerT = setTimeout(() => { if (anim && anim.show) Music.cheer(clamp((res.total - 30) / 65, 0, 1)); }, (total - 0.3 - tRel + 0.12) * 1000);
    else Music.cheer(clamp((res.total - 30) / 65, 0, 1));
  }
  function nowInShow() { return anim ? Music.now() - anim.start : 0; }
  function jumpSong(dir) {
    if (!anim || !anim.show) return;
    const lt = nowInShow(), P = anim.parts;
    let k = P.findIndex(p => lt < p.t0 + p.dur);
    if (k < 0) k = P.length - 1;
    if (dir > 0) { if (k + 1 < P.length) seekShow(P[k + 1].t0); }
    else seekShow(lt - P[k].t0 > 2 || k === 0 ? P[k].t0 : P[k - 1].t0);
  }
  function skipShow() {
    if (anim && !anim.show) { Music.stop(); anim = null; document.body.classList.remove('watching'); return; }
    if (!anim || !anim.show) return;
    const done = anim.done;
    Music.stop(); clearTimeout(cheerT); anim = null;
    done();
  }
  function finishShow(res) {
    document.body.classList.remove('performing');
    showSheet(res);
  }
  function showSheet(res) {
    S.unseen = false; save(); render();
    const rows = res.captions.map(c => `<tr><td><b>${c.name}</b><small>${c.what}</small></td><td class="sc">${c.score.toFixed(1)}<small> / ${c.max}</small></td></tr><tr class="cm"><td colspan="2">“${esc(c.comment)}”</td></tr>`).join('');
    const field = res.field.map((f, j) => `<li class="${f.you ? 'you' : ''}"><span class="dot" style="background:${f.you ? COLORS[S.colors].main : f.color}"></span><span class="nm">${ordinal(j + 1)} · ${esc(f.name)}</span><b>${f.total.toFixed(1)}</b></li>`).join('');
    const headline = res.place === 1 ? `You won ${res.champs ? 'Championships' : 'the show'}! 🏆` : `You placed ${ordinal(res.place)} of ${res.of}.`;
    openSheet(`<h2>${res.champs ? 'Championships' : esc(res.venue)}</h2>
      <p class="headline">${headline}</p>
      <h3>The judges' sheet</h3>
      <table class="judges">${rows}<tr class="tot"><td>Total</td><td class="sc">${res.total.toFixed(1)}<small> / 100</small></td></tr></table>
      <p class="earn">The judges' score earns you <b>⭐ ${res.points}</b> points${res.champs ? ' (Championships count double)' : ''}.</p>
      <h3>Results</h3><ul class="standings">${field}</ul>
      <div class="sheet-btns"><button class="big" id="sheetOk">${S.showNo >= M.SHOWS ? 'See how the season ended' : 'Back to practice'}</button></div>`, () => { if (S.showNo >= M.SHOWS) seasonOver(); });
    $('#sheetOk').onclick = () => closeSheet();
    Music.chime(res.place <= 3);
    tab = S.showNo >= M.SHOWS ? 'season' : 'practice';
    render();
  }
  function seasonOver() {
    const last = S.results[S.results.length - 1];
    const top = last.place <= M.PROMOTE, world = S.cls === M.CLASSES.length - 1;
    const msg = last.place === 1 && world ? `<p class="headline">🏆 World Champions! 🏆</p><p>${esc(S.name)} won World Class Championships. The other corps will be gunning for you next season.</p>`
      : top && !world ? `<p class="headline">${last.place === 1 ? 'You won Championships' : `${ordinal(last.place)} at Championships`}: you move up!</p><p>Next season ${esc(S.name)} marches in <b>${M.CLASSES[S.cls + 1].name}</b>, against tougher corps.</p>`
      : `<p class="headline">${ordinal(last.place)} of ${last.of} at Championships.</p><p>${world ? 'World Class is the top. ' : `The top ${M.PROMOTE} move up a class. `}Grow the corps, get new music, and try again next season.</p>`;
    openSheet(`<h2>Season ${S.season} is over</h2>${msg}
      <p>Everything you bought stays. Your show stays too, but it's a new season: the corps learns it again from the start, with ${M.SPRING + S.extras.bus} practices before the first show.</p>
      <div class="sheet-btns"><button class="big" id="btnNext">Start season ${S.season + 1}</button><button class="soft" id="btnLater">Not yet</button></div>`);
    $('#btnNext').onclick = () => { M.endSeason(S); sheet.onclose = null; closeSheet(); tab = 'show'; selPart = 0; render(); toast(`Season ${S.season} · ${M.CLASSES[S.cls].name}`); };
    $('#btnLater').onclick = () => closeSheet();
  }

  // ---- first steps: a spotlight and a bubble for a new corps ----
  // Watch the opener, practice, perform, buy a trumpet, change the show. Each step lights up
  // what to press (everything else still works) and goes away once it's done; if the
  // step's button is on another tab, it points at that tab first. S.coach counts the steps
  // done; saves from before this, with a show already performed, skip it.
  const COACH = [
    { tab: 'show', sel: '.listen[data-i="0"]', tabText: () => 'Your show is on the <b>Show</b> tab.',
      text: () => 'This is your show: four parts, each with its own music and drill shape. <b>Watch and listen</b> to the opener.' },
    { tab: 'practice', sel: '.practice', tabText: () => 'Now open <b>Practice</b>.',
      text: () => { const n = M.SPRING + S.extras.bus; return `<b>Practice!</b> Tap any of these: each one helps every part of the show. Use them all before the show, they don't carry over. (${n - S.practices} of ${n} done)`; },
      done: () => S.practices <= 0 || S.showNo > 0 },
    { sel: '#go', text: () => 'Ready? <b>Perform</b> your first show. The judges\' score becomes your points.', done: () => S.showNo > 0 },
    { tab: 'shop', sel: '[data-buy="kind"][data-id="trumpet"]', tabText: () => `You have <b>⭐ ${S.points}</b> to spend. Open the <b>Shop</b>.`,
      text: () => '<b>Buy another trumpet</b>: a bigger corps makes a bigger sound. New members need some practice to learn the show.',
      done: () => M.counts(S).total > 6 },
    { tab: 'show', sel: '.part[data-i="0"]', tabText: () => 'Back to the <b>Show</b> tab.',
      text: () => 'Make the show yours: change the <b>music</b>, the <b>drill</b> or <b>who shows off</b> in any part. Music and drill shapes you buy in the Shop show up here.' },
  ];
  const COACH_DONE = COACH.length;
  let coachKey = '';
  function coachStep(n) { // a step done by doing something (watching, changing the show)
    if (S && S.coach === n) { S.coach++; coachCheck(n); }
  }
  function coachCheck(was) {
    if (S.coach == null) S.coach = S.showNo > 0 || S.season > 1 || S.earned > 0 ? COACH_DONE : 0;
    if (was == null) was = S.coach;
    while (S.coach < COACH_DONE && COACH[S.coach].done && COACH[S.coach].done()) S.coach++;
    if (S.coach >= COACH_DONE && was < COACH_DONE) { toast("<b>That's the idea!</b> Practice, perform, spend the judges' points, and keep making the show better.", 6000); save(); }
  }
  function updateCoach() {
    const box = $('#coach');
    if (!S || !loadedOk) { box.classList.add('hidden'); return; }
    coachCheck();
    const step = COACH[S.coach];
    const busy = !step || !sheet.classList.contains('hidden') || document.body.classList.contains('performing') || anim;
    const onTab = step && (!step.tab || step.tab === tab);
    const el = busy ? null : $(onTab ? step.sel : `.tabs button[data-tab="${step.tab}"]`);
    if (!el || el.offsetParent === null) { box.classList.add('hidden'); coachKey = ''; return; }
    const key = S.coach + (onTab ? 'in' : 'tab');
    if (key !== coachKey) {
      coachKey = key;
      if (onTab && step.sel !== '#go') el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const b = $('.coach-bubble'); b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
    }
    const r0 = el.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
    if (r0.bottom < 0 || r0.top > vh) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    const r = { x: r0.left - 4, y: r0.top - 4, w: r0.width + 8, h: r0.height + 8 };
    Object.assign($('.coach-spot').style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    const html = onTab ? step.text() : step.tabText();
    const t = $('#coachText'); if (t.innerHTML !== html) t.innerHTML = html;
    // the bubble goes below the spot if there's room, else above, and stays on screen
    const bub = $('.coach-bubble'), bw = bub.offsetWidth, bh = bub.offsetHeight;
    const below = r.y + r.h + 14 + bh < vh - 8 || r.y - bh - 14 < 8;
    const bx = Math.max(8, Math.min(vw - bw - 8, r.x + r.w / 2 - bw / 2));
    const by = below ? Math.min(vh - bh - 8, r.y + r.h + 14) : r.y - bh - 14;
    bub.style.left = `${bx}px`; bub.style.top = `${by}px`;
    bub.classList.toggle('above', !below);
    bub.style.setProperty('--ax', `${Math.max(16, Math.min(bw - 16, r.x + r.w / 2 - bx))}px`);
  }
  $('#coachSkip').onclick = () => { S.coach = COACH_DONE; $('#coach').classList.add('hidden'); save(); };
  setInterval(updateCoach, 150);

  // ---- events ----
  document.addEventListener('click', async e => {
    const el = e.target.closest('button, a');
    if (!el) return;
    Music.ensure();
    if (el.dataset.tab) { tab = el.dataset.tab; render(); return; }
    if (el.id === 'totalChip') { if (!document.body.classList.contains('performing')) { tab = 'season'; render(); } return; }
    if (el.id === 'go') { goShow(); return; }
    if (el.id === 'skip') { skipShow(); return; }
    if (el.dataset.k != null && el.closest('#hudSongs')) { seekShow(anim ? anim.parts[+el.dataset.k].t0 : 0); return; }
    if (el.id === 'sheetX') { closeSheet(); return; }
    if (el.id === 'btnMute') { const m = !el.classList.contains('muted'); el.classList.toggle('muted', m); Music.setMuted(m); try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (x) { /* ok */ } return; }
    if (el.id === 'btnRename') { welcome(true); return; }
    if (el.id === 'btnRestart') { if (await ask('Start over with a brand-new corps? Everything you have now is lost.', 'Start over', 'Keep my corps')) { S = M.fresh(); render(); welcome(false); } return; }
    if (el.classList.contains('listen')) { watchPart(+el.dataset.i); return; }
    if (el.classList.contains('listen-piece')) { listenPiece(el.dataset.id); return; }
    if (el.classList.contains('prac')) {
      const tk = el.dataset.t, d = M.practice(S, tk);
      if (!d) return;
      Music.practice(tk, { owned: S.owned });
      fx = { track: tk, until: performance.now() / 1000 + 1.6 };
      const gains = Object.keys(d).filter(k => d[k] > 0.004 && (k !== 'guard' || M.counts(S).guard)).sort((a, b) => d[b] - d[a]);
      toast(gains.slice(0, 3).map(k => `${M.TRACK_NAMES[k]} +${Math.max(1, Math.round(d[k] * 100))}%`).join(' · '));
      render();
      return;
    }
    if (el.dataset.buy) {
      const kind = el.dataset.buy, id = el.dataset.id;
      const ok = kind === 'kind' ? M.buyKind(S, id) : M.buyThing(S, kind, id);
      if (ok) {
        Music.chime(true);
        const nm = kind === 'kind' ? M.KINDS[id].name : kind === 'piece' ? M.PIECES[id].name : kind === 'form' ? M.FORMS[id].name : kind === 'staff' ? M.STAFF[id].name : M.EXTRAS[id].name;
        toast(kind === 'kind' ? `A new ${nm.toLowerCase()} player joins the corps!` : kind === 'piece' ? `${nm} is yours. Put it in your show on the Show tab.` : kind === 'form' ? `${nm} is yours. Use it on the Show tab.` : `${nm}: done!`);
        render();
      }
      return;
    }
  });
  document.addEventListener('change', async e => {
    const el = e.target;
    if (!el.dataset || !el.dataset.f) return;
    const i = +el.dataset.i, f = el.dataset.f, v = el.value;
    if (M.changeCost(S, i, f) && !(await ask(`The corps has been practicing ${PART_NAMES[i].toLowerCase()}. Changing its ${f === 'piece' ? 'music' : 'drill'} means learning that part over again. Change it?`, 'Change it', 'Keep it'))) { el.value = S.show[i][f]; return; }
    M.setPart(S, i, f, v);
    selPart = i;
    coachStep(4);
    render();
  });
  sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !sheet.classList.contains('hidden')) closeSheet();
    if (anim && anim.show && e.target.id !== 'scrub' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); jumpSong(e.key === 'ArrowRight' ? 1 : -1); }
  });
  // the scrub bar: dragging moves the picture; letting go starts the music from there
  const scrub = $('#scrub');
  const scrubTo = quiet => { if (anim && anim.show) seekShow(scrub.value / 1000 * showLength(), quiet); };
  scrub.addEventListener('input', () => { scrubbing = true; scrubTo(true); });
  scrub.addEventListener('change', () => { scrubbing = false; scrubTo(false); });
  scrub.addEventListener('pointerup', () => { if (scrubbing) { scrubbing = false; scrubTo(false); } });
  $('#titleLink').addEventListener('click', e => { e.preventDefault(); save(); location.reload(); });
  window.addEventListener('pagehide', save);
  if (window.ResizeObserver) new ResizeObserver(resize).observe(cv); else window.addEventListener('resize', resize);

  // ---- start ----
  let muted = false;
  try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* ok */ }
  $('#btnMute').classList.toggle('muted', muted);
  Music.setMuted(muted);
  // ?social: the link preview (social.png), a full corps in the owl face; never saved
  const SOCIAL = /[?&]social\b/.test(location.search);
  S = SOCIAL ? null : load();
  if (SOCIAL) {
    loadedOk = false;
    S = M.fresh('The Night Owls', 0);
    for (const k in M.KINDS) S.owned[k] = M.KINDS[k].max;
    S.extras.uniform = 3;
    S.show[0] = { piece: 'dawn', form: 'owl', feature: 'all' };
    for (const L of S.learn) for (const k in L) L[k] = 0.97;
    document.body.classList.add('social');
    document.querySelector('.stage').insertAdjacentHTML('beforeend', '<div class="social-title"><img src="icon.svg" alt=""><div><b>Drum &amp; Hoot Corps Internatowl</b><span>Run a drum corps of owls, from three trumpets to World Champions</span></div></div>');
  }
  resize();
  if (SOCIAL) render();
  else if (!S) { S = M.fresh(); render(); welcome(false); }
  else {
    render();
    if (S.unseen && S.results.length) showSheet(S.results[S.results.length - 1]);
    else if (S.showNo >= M.SHOWS) seasonOver();
  }
  requestAnimationFrame(frame);

  window.owlcorps = { get S() { return S; }, set S(v) { S = v; render(); }, M, render, layout, roster, save };
})();
