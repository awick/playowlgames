'use strict';
// Barnstorm: drawing. The world is drawn in pixels (TS per tile) under a camera
// (cam.x, cam.y: the world pixel at the top left of the screen; cam.z: zoom). Owls come
// from Owl Defense's drawEnemyShape; the barn and hay bales from its drawObstacle.

const GRASS = ['#4f7f3a', '#4a7a37', '#54853e', '#4c7c38'];
const LOOK = {
  owlet:   { shape: 'owlet', r: 9, color: '#b8865a' },
  pellet:  { shape: 'owlet', r: 9.5, color: '#9a9184' },
  screech: { shape: 'nightowl', r: 8, color: '#a7abb3' },
  barnowl: { shape: 'nightowl', r: 10, color: '#ecdcc0' },
  horned:  { shape: 'nightowl', r: 13, color: '#8a5a32' },
};

class View {
  constructor(canvas, mini) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.mini = mini; this.mctx = mini.getContext('2d');
    this.cam = { x: 0, y: 0, z: 1 };
    this.chunks = new Map(); this.chunkUse = 0;
    this.fogCv = document.createElement('canvas');
    this.pings = [];
    this.resize();
  }
  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.cv.getBoundingClientRect();
    this.w = r.width; this.h = r.height; this.dpr = dpr;
    this.cv.width = Math.round(r.width * dpr); this.cv.height = Math.round(r.height * dpr);
    const m = this.mini.getBoundingClientRect();
    this.mw = m.width; this.mh = m.height;
    this.mini.width = Math.round(m.width * dpr); this.mini.height = Math.round(m.height * dpr);
  }
  newWorld(g) {
    this.g = g;
    this.chunks.clear();
    this.fogCv.width = g.N; this.fogCv.height = g.N;
    this.fctx = this.fogCv.getContext('2d');
    this.fogImg = this.fctx.createImageData(g.N, g.N);
    this.miniBase = null;
  }
  // a tile changed (a tree knocked down): draw the squares around it again
  retile(x, y) {
    const S = 16;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const tx = x + dx, ty = y + dy;
      if (tx >= 0 && ty >= 0) this.chunks.delete(Math.floor(ty / S) * 64 + Math.floor(tx / S));
    }
    this.miniBase = null;
  }
  toWorld(sx, sy) { return { x: (this.cam.x + sx / this.cam.z) / TS, y: (this.cam.y + sy / this.cam.z) / TS }; }
  toScreen(x, y) { return { x: (x * TS - this.cam.x) * this.cam.z, y: (y * TS - this.cam.y) * this.cam.z }; }
  centerOn(x, y, hud = 0) {
    this.cam.x = x * TS - this.w / 2 / this.cam.z;
    this.cam.y = y * TS - (this.h - hud) / 2 / this.cam.z;
  }
  clamp(hud) {
    const W = this.g.N * TS, z = this.cam.z, m = 64;
    this.cam.x = Math.max(-m, Math.min(W + m - this.w / z, this.cam.x));
    this.cam.y = Math.max(-m - 40, Math.min(W + m - (this.h - hud) / z, this.cam.y));
  }

  // ---- terrain, cached in 16-tile squares ------------------------------------------
  chunk(cx, cy) {
    const key = cy * 64 + cx;
    let c = this.chunks.get(key);
    if (c) { c.used = ++this.chunkUse; return c.cv; }
    if (this.chunks.size > 70) { // forget the least recently drawn
      let old = null;
      for (const [k, v] of this.chunks) if (!old || v.used < old[1].used) old = [k, v];
      this.chunks.delete(old[0]);
    }
    const S = 16, cv = document.createElement('canvas');
    cv.width = cv.height = S * TS;
    const ctx = cv.getContext('2d'), g = this.g, N = g.N;
    ctx.translate(-cx * S * TS, -cy * S * TS);
    const at = (x, y) => x < 0 || y < 0 || x >= N || y >= N ? T_TREE : g.tiles[y * N + x];
    const x0 = cx * S - 1, y0 = cy * S - 1, x1 = cx * S + S, y1 = cy * S + S;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      ctx.fillStyle = GRASS[(tileHash(x, y) * 4) | 0];
      ctx.fillRect(x * TS, y * TS, TS, TS);
    }
    // dirt lanes and ponds as soft blobs, so they don't look like squares
    const blobs = (type, fill, r) => {
      ctx.fillStyle = fill; ctx.beginPath();
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (at(x, y) === type) {
        ctx.moveTo((x + 0.5) * TS + r, (y + 0.5) * TS); ctx.arc((x + 0.5) * TS, (y + 0.5) * TS, r, 0, Math.PI * 2);
      }
      ctx.fill();
    };
    blobs(T_DIRT, '#8a6b44', TS * 0.78);
    blobs(T_DIRT, '#977650', TS * 0.55);
    blobs(T_POND, '#3d6f5e', TS * 0.86);
    blobs(T_POND, '#2f6487', TS * 0.74);
    blobs(T_POND, '#3a77a0', TS * 0.5);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const t = at(x, y), h = tileHash(x, y, 1), px = x * TS, py = y * TS;
      if (t === T_GRASS && h < 0.35) { // tufts and the odd flower
        ctx.strokeStyle = 'rgba(160,210,110,0.35)'; ctx.lineWidth = 1.2;
        const gx = px + 6 + h * 50 % 20, gy = py + 8 + (h * 300) % 18;
        ctx.beginPath(); ctx.moveTo(gx, gy + 4); ctx.lineTo(gx - 2, gy - 1); ctx.moveTo(gx + 2, gy + 4); ctx.lineTo(gx + 3, gy - 2); ctx.stroke();
        if (h < 0.05) { ctx.fillStyle = h < 0.025 ? '#fde68a' : '#f9fafb'; ctx.beginPath(); ctx.arc(gx + 8, gy + 6, 2, 0, 7); ctx.fill(); }
      } else if (t === T_DIRT && h < 0.3) {
        ctx.fillStyle = 'rgba(60,40,20,0.35)'; ctx.fillRect(px + h * 80 % 26, py + h * 500 % 26, 3, 2);
      } else if (t === T_POND && h < 0.15) {
        ctx.strokeStyle = 'rgba(220,240,255,0.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(px + 16, py + 16, 5 + h * 20, Math.PI * 1.1, Math.PI * 1.7); ctx.stroke();
      } else if (t === T_ROCK) {
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(px + 18, py + 21, 12, 6, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#8b8f96'; ctx.beginPath(); ctx.ellipse(px + 16, py + 16, 12, 9, 0.3, 0, 7); ctx.fill();
        ctx.fillStyle = '#a5a9b0'; ctx.beginPath(); ctx.ellipse(px + 13, py + 13, 6, 4, 0.3, 0, 7); ctx.fill();
      }
    }
    // trees last (they spill over their tile)
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (at(x, y) !== T_TREE) continue;
      const h = tileHash(x, y, 2), px = (x + 0.5) * TS + (h - 0.5) * 14, py = (y + 0.5) * TS + (tileHash(x, y, 3) - 0.5) * 14, r = TS * (0.48 + tileHash(x, y, 4) * 0.3);
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.arc(px + 4, py + 5, r, 0, 7); ctx.fill();
      ctx.fillStyle = h < 0.3 ? '#1d5532' : '#22603a'; ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
      ctx.fillStyle = h < 0.3 ? '#2a7344' : '#2f7d4a'; ctx.beginPath(); ctx.arc(px - r * 0.25, py - r * 0.25, r * 0.6, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.beginPath(); ctx.arc(px - r * 0.4, py - r * 0.4, r * 0.25, 0, 7); ctx.fill();
    }
    this.chunks.set(key, { cv, used: ++this.chunkUse });
    return cv;
  }

  // ---- the frame ---------------------------------------------------------------------
  draw(ui, time) {
    const g = this.g, ctx = this.ctx, cam = this.cam, z = cam.z, dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0b0f0a'; ctx.fillRect(0, 0, this.w, this.h);
    ctx.setTransform(dpr * z, 0, 0, dpr * z, -cam.x * z * dpr, -cam.y * z * dpr);
    const vx0 = cam.x / TS, vy0 = cam.y / TS, vx1 = (cam.x + this.w / z) / TS, vy1 = (cam.y + this.h / z) / TS;
    const S = 16, cs = Math.ceil(g.N / S);
    for (let cy = Math.max(0, Math.floor(vy0 / S)); cy <= Math.min(cs - 1, Math.floor(vy1 / S)); cy++)
      for (let cx = Math.max(0, Math.floor(vx0 / S)); cx <= Math.min(cs - 1, Math.floor(vx1 / S)); cx++)
        ctx.drawImage(this.chunk(cx, cy), cx * S * TS, cy * S * TS, S * TS + 1.5 / z, S * TS + 1.5 / z); // a hair over, so no seams
    const inView = (x, y, m = 3) => x > vx0 - m && x < vx1 + m && y > vy0 - m && y < vy1 + m;

    if (ui.placing) this.drawArea(ctx, 0);

    // buildings (enemy ones once you've seen them), then land units, shots, owls in the air
    const sel = ui.selSet;
    const bs = g.ents.filter(e => e.k === 'b' && inView(e.tx + e.w / 2, e.ty + e.h / 2, 5) && (e.owner === 0 || g.fogOff || e.seen))
      .sort((a, b) => (a.ty + a.h) - (b.ty + b.h));
    for (const b of bs) {
      if (sel.has(b.id)) this.selBox(ctx, b, b.owner === 0 ? '#4ade80' : '#f87171');
      this.drawBuilding(ctx, b, time);
    }
    // sacks, mice and cats you can see
    const seesAt = (x, y) => g.fogOff || !!g.vis[Math.floor(y) * g.N + Math.floor(x)];
    for (const s of g.sacks || []) if (inView(s.x, s.y) && seesAt(s.x, s.y)) drawSack(ctx, s, time);
    for (const c of g.critters || []) if (!(c.gone > 0) && inView(c.x, c.y) && seesAt(c.x, c.y)) drawCritter(ctx, c, time);
    const us = g.ents.filter(e => e.k === 'u' && inView(e.x, e.y) && g.shows(e));
    for (const u of us) if (!u.air) this.drawUnit(ctx, u, time, sel.has(u.id));
    for (const s of g.shots) if (inView(s.x, s.y)) this.drawShot(ctx, s);
    for (const u of us) if (u.air) this.drawUnit(ctx, u, time, sel.has(u.id));
    for (const f of g.fx) if (inView(f.x, f.y)) this.drawFx(ctx, f);
    for (const b of bs) this.bars(ctx, b, sel.has(b.id));
    for (const u of us) this.bars(ctx, u, sel.has(u.id));
    // how far along the tractors are with the trees they're knocking down
    for (const u of us) {
      const o = u.order;
      if (o.t === 'clear' && o.w > 0 && inView(o.tx, o.ty)) bar(ctx, o.tx * TS + 4, o.ty * TS - 4, TS - 8, o.w / TREE_TIME, '#a3e635');
    }
    // rally points of selected buildings
    for (const id of sel) {
      const b = g.get(id);
      if (b && b.k === 'b' && b.owner === 0 && b.rally) {
        ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.setLineDash([6, 6]); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo((b.tx + b.w / 2) * TS, (b.ty + b.h / 2) * TS); ctx.lineTo(b.rally.x * TS, b.rally.y * TS); ctx.stroke();
        ctx.setLineDash([]);
        flag(ctx, b.rally.x * TS, b.rally.y * TS, TEAMS[0].color, time);
      }
    }
    if (ui.coachRing && !ui.coachRing.dead) { // the tutorial points at a unit
      const u = ui.coachRing, px = u.x * TS, py = (u.air ? u.y - 0.4 : u.y) * TS, k = (time * 1.5) % 1;
      ctx.strokeStyle = `rgba(253,224,71,${1 - k})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(px, py, 16 + k * 18, 0, 7); ctx.stroke();
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(px, py, 16, 0, 7); ctx.stroke();
    }
    for (const m of ui.marks) { // where you just sent units
      const a = 1 - m.t / 0.6, px = m.x * TS, py = m.y * TS;
      ctx.strokeStyle = m.attack ? `rgba(248,113,113,${a})` : `rgba(134,239,172,${a})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(px, py, 4 + m.t * 22, (4 + m.t * 22) * 0.6, 0, 0, 7); ctx.stroke();
    }

    if (!g.fogOff) this.drawFog(ctx);
    if (ui.placing) this.drawGhost(ctx, ui, time);
    if (ui.box) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { x0, y0, x1, y1 } = ui.box;
      ctx.fillStyle = 'rgba(134,239,172,0.08)'; ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      ctx.strokeStyle = 'rgba(134,239,172,0.85)'; ctx.lineWidth = 1;
      ctx.strokeRect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0));
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  // where you can build: around each of your buildings, and as far as your land owls can see
  drawArea(ctx, owner) {
    const g = this.g, p = g.players[owner];
    ctx.beginPath();
    for (const b of g.ents) {
      if (b.owner !== owner || b.dead) continue;
      if (b.k === 'u') {
        if (b.air) continue;
        const r = uSight(b.type, p) * TS; // same way round as the boxes, so the shapes join
        ctx.moveTo(b.x * TS + r, b.y * TS); ctx.arc(b.x * TS, b.y * TS, r, 0, Math.PI * 2); ctx.closePath();
        continue;
      }
      if (!BUILDS[b.type].area) continue;
      const a = bArea(b);
      roundRectSub(ctx, (b.tx - a) * TS, (b.ty - a) * TS, (b.w + a * 2) * TS, (b.h + a * 2) * TS, a * TS);
    }
    ctx.fillStyle = 'rgba(147,197,253,0.10)'; ctx.fill('nonzero');
  }

  drawFog(ctx) {
    const g = this.g, N = g.N, d = this.fogImg.data, vis = g.vis, exp = g.explored;
    if (this.fogStamp !== g.fogVer) {
      for (let i = 0, j = 3; i < N * N; i++, j += 4) d[j] = vis[i] ? 0 : exp[i] ? 125 : 255;
      this.fctx.putImageData(this.fogImg, 0, 0);
      this.fogStamp = g.fogVer;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fogCv, 0, 0, N, N, 0, 0, N * TS, N * TS);
  }

  selBox(ctx, b, color) {
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash([8, 5]);
    roundRectPath(ctx, b.tx * TS - 3, b.ty * TS - 3, b.w * TS + 6, b.h * TS + 6, 8); ctx.stroke();
    ctx.setLineDash([]);
  }

  bars(ctx, e, selected) {
    const g = this.g, max = g.maxHp(e);
    if (e.k === 'b' && !e.done) { // still going up
      bar(ctx, e.tx * TS + 6, (e.ty + e.h) * TS - 9, e.w * TS - 12, e.prog, '#fbbf24');
      return;
    }
    if (e.k === 'b' && e.up) bar(ctx, e.tx * TS + 6, (e.ty + e.h) * TS - 9, e.w * TS - 12, e.up.t / e.up.total, '#fde68a');
    if (e.hp >= max - 0.5 && !selected) return;
    const f = Math.max(0, e.hp / max), col = e.owner === 0 ? (f > 0.5 ? '#4ade80' : f > 0.25 ? '#facc15' : '#f87171') : TEAMS[e.owner].color;
    if (e.k === 'b') bar(ctx, e.tx * TS + 6, e.ty * TS - 8, e.w * TS - 12, f, col);
    else {
      const r = LOOK[e.type] ? LOOK[e.type].r : 13, y = e.y * TS - r - (e.air ? 24 : 12);
      bar(ctx, e.x * TS - 12, y, 24, f, col);
    }
  }

  drawUnit(ctx, u, time, selected) {
    const team = TEAMS[u.owner], px = u.x * TS;
    let py = u.y * TS;
    const flash = u.hit > 0;
    if (u.air) {
      const r = LOOK[u.type].r;
      ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(px + 6, py + 10, r * 1.3, r * 0.55, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = selected ? '#4ade80' : team.color; ctx.lineWidth = selected ? 2.5 : 2;
      ctx.beginPath(); ctx.ellipse(px + 6, py + 10, r * 1.5, r * 0.7, 0, 0, 7); ctx.stroke();
      py -= 12 + Math.sin(time * 2.2 + u.bob) * 2;
    } else {
      const r = u.type === 'tractor' ? 16 : 10;
      ctx.fillStyle = hexA(team.color, 0.35); ctx.strokeStyle = selected ? '#4ade80' : team.color; ctx.lineWidth = selected ? 2.5 : 2;
      ctx.beginPath(); ctx.ellipse(px, py + (u.type === 'tractor' ? 2 : 7), r, r * 0.55, 0, 0, 7); ctx.fill(); ctx.stroke();
    }
    if (u.type === 'tractor') { drawTractor(ctx, px, py, u.face, team.color, flash, u.moving ? time : 0); return; }
    const L = LOOK[u.type];
    const t = u.moving || u.air ? time : time * 0.15;
    drawEnemyShape(ctx, { r: L.r, shape: L.shape }, px, py, u.face, t, u.bob, flash ? '#ffffff' : L.color);
    if (u.type === 'pellet') { // a scarf in the team's colour and a pouch of pellets
      ctx.strokeStyle = team.color; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(px - 7, py + 2); ctx.quadraticCurveTo(px, py + 6, px + 7, py + 2); ctx.stroke();
      ctx.fillStyle = '#6b4a2b'; ctx.beginPath(); ctx.ellipse(px + 8, py + 8, 3.5, 3, 0, 0, 7); ctx.fill();
    } else if (u.air) { // a band in the team's colour
      ctx.strokeStyle = team.color; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(px, py - L.r * 0.1, L.r * 0.62, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();
    } else {
      ctx.strokeStyle = team.color; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(px, py, L.r * 0.7, Math.PI * 0.25, Math.PI * 0.75); ctx.stroke();
    }
  }

  drawBuilding(ctx, b, time) {
    const g = this.g, x = b.tx * TS, y = b.ty * TS, w = b.w * TS, h = b.h * TS;
    const color = TEAMS[b.owner].color;
    const done = b.owner === 0 || g.fogOff ? b.done : b.seenDone ?? b.done;
    const level = b.owner === 0 || g.fogOff ? b.level : b.seenLevel || b.level;
    ctx.save();
    if (!done) ctx.globalAlpha = 0.45 + 0.4 * b.prog;
    // a schoolhouse busy while its farm learns a tech (rivals' only when you can see it)
    const busy = b.type === 'school' && b.done && !!g.players[b.owner].learning && (b.owner === 0 || g.fogOff || g.seesRect(b));
    drawBuildingArt(ctx, b.type, x, y, w, h, color, level, time, b.hit > 0, b.tgt && b.cd > BUILDS[b.type].attack?.cd - 0.15, busy);
    ctx.restore();
    if (!done) { // scaffolding
      ctx.strokeStyle = 'rgba(120,85,45,0.9)'; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k <= b.w; k++) { ctx.moveTo(x + k * TS, y + 2); ctx.lineTo(x + k * TS, y + h - 2); }
      ctx.moveTo(x, y + h * 0.35); ctx.lineTo(x + w, y + h * 0.35);
      ctx.moveTo(x, y + h * 0.7); ctx.lineTo(x + w, y + h * 0.7);
      ctx.moveTo(x, y + h * 0.35); ctx.lineTo(x + w * 0.5, y + h * 0.7);
      ctx.stroke();
    }
    if (level > 1) {
      for (let k = 0; k < level - 1; k++) star(ctx, x + 10 + k * 13, y + h - 10, 5.5);
    }
  }

  drawGhost(ctx, ui, time) {
    const g = this.g, p = ui.placing, d = BUILDS[p.type];
    for (const s of p.spots) {
      const x = s.x * TS, y = s.y * TS, w = d.w * TS, h = d.h * TS;
      ctx.save(); ctx.globalAlpha = 0.6;
      drawBuildingArt(ctx, p.type, x, y, w, h, TEAMS[0].color, 1, time);
      ctx.restore();
      ctx.fillStyle = s.ok ? 'rgba(74,222,128,0.22)' : 'rgba(248,113,113,0.35)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = s.ok ? '#4ade80' : '#f87171'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    }
    if (d.attack && p.spots.length === 1) {
      const s = p.spots[0];
      ctx.strokeStyle = 'rgba(253,230,138,0.6)'; ctx.setLineDash([6, 6]); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc((s.x + d.w / 2) * TS, (s.y + d.h / 2) * TS, (bRange(p.type, 1, g.players[0]) + d.w / 2) * TS, 0, 7); ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  drawShot(ctx, s) {
    const px = s.x * TS, py = s.y * TS - (s.z ? 12 : 4);
    const a = Math.atan2(s.ty - s.y, s.tx - s.x);
    if (s.k === 'pellet') {
      ctx.fillStyle = '#7c6a58'; ctx.strokeStyle = '#3b2f24'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(px, py, 3.2, 2.5, a, 0, 7); ctx.fill(); ctx.stroke();
    } else if (s.k === 'feather') {
      ctx.save(); ctx.translate(px, py); ctx.rotate(a);
      ctx.fillStyle = '#f8fafc'; ctx.beginPath(); ctx.ellipse(0, 0, 6, 1.8, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(6, 0); ctx.stroke();
      ctx.restore();
    } else if (s.k === 'pinecone') {
      const left = Math.hypot(s.tx - s.x, s.ty - s.y);
      const lift = Math.min(14, left * 6);
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(px, py + 6 + lift * 0.2, 4, 2, 0, 0, 7); ctx.fill();
      ctx.save(); ctx.translate(px, py - lift * 0.3); ctx.rotate(s.x * 3);
      ctx.fillStyle = '#7a4a24'; ctx.beginPath(); ctx.ellipse(0, 0, 4, 6, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = '#4a2c17'; ctx.lineWidth = 1;
      ctx.beginPath(); for (let k = -1; k <= 1; k++) { ctx.moveTo(-4, k * 3); ctx.lineTo(4, k * 3 + 1.5); } ctx.stroke();
      ctx.restore();
    } else { // a lookout's hoot: a yellow dart
      ctx.save(); ctx.translate(px, py); ctx.rotate(a);
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(4, 0); ctx.stroke();
      ctx.fillStyle = '#fef9c3'; ctx.beginPath(); ctx.arc(4, 0, 2.2, 0, 7); ctx.fill();
      ctx.restore();
    }
  }

  drawFx(ctx, f) {
    const px = f.x * TS, py = f.y * TS, k = f.t / f.life;
    if (f.k === 'peck' || f.k === 'hit') {
      ctx.strokeStyle = `rgba(255,255,255,${1 - k})`; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.6; ctx.moveTo(px + Math.cos(a) * 3, py + Math.sin(a) * 3); ctx.lineTo(px + Math.cos(a) * (5 + k * 6), py + Math.sin(a) * (5 + k * 6)); }
      ctx.stroke();
    } else if (f.k === 'bump') {
      ctx.strokeStyle = `rgba(214,190,150,${0.8 - k * 0.8})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(px, py, 4 + k * 14, 0, 7); ctx.stroke();
    } else if (f.k === 'leaves') { // leaves shaken off a tree, drifting down
      for (let i = 0; i < f.n; i++) {
        const a = i * 2.4 + f.seed, d = 6 + (i % 3) * 5 + k * 10;
        ctx.save(); ctx.translate(px + Math.cos(a) * d, py + Math.sin(a) * d * 0.6 - 6 + k * 16); ctx.rotate(a + k * 4);
        ctx.fillStyle = i % 2 ? `rgba(47,125,74,${1 - k})` : `rgba(132,204,22,${1 - k})`;
        ctx.beginPath(); ctx.ellipse(0, 0, 3.5, 1.8, 0, 0, 7); ctx.fill();
        ctx.restore();
      }
    } else if (f.k === 'boom') {
      ctx.fillStyle = `rgba(251,146,60,${0.45 * (1 - k)})`;
      ctx.beginPath(); ctx.arc(px, py, f.r * TS * (0.4 + k * 0.6), 0, 7); ctx.fill();
      ctx.strokeStyle = `rgba(120,72,36,${1 - k})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(px, py, f.r * TS * (0.4 + k * 0.6), 0, 7); ctx.stroke();
    } else if (f.k === 'puff') { // feathers fly off
      for (let i = 0; i < 7; i++) {
        const a = i * 0.9 + f.seed, d = 4 + k * 20;
        ctx.save(); ctx.translate(px + Math.cos(a) * d, py + Math.sin(a) * d - (f.air ? 12 : 0) + k * 8); ctx.rotate(a + k * 3);
        ctx.fillStyle = `rgba(236,220,192,${1 - k})`; ctx.beginPath(); ctx.ellipse(0, 0, 4, 1.6, 0, 0, 7); ctx.fill();
        ctx.restore();
      }
    } else if (f.k === 'gain') { // picked up a sack: how much, floating up
      ctx.font = 'bold 13px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = `rgba(0,0,0,${0.7 * (1 - k)})`;
      ctx.fillStyle = f.res === 'grain' ? `rgba(253,224,71,${1 - k})` : `rgba(252,211,77,${1 - k})`;
      ctx.strokeText('+' + f.n, px, py - k * 18); ctx.fillText('+' + f.n, px, py - k * 18);
    } else if (f.k === 'dust') {
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05, d = f.r * TS * (0.3 + k * 0.9);
        ctx.fillStyle = `rgba(150,130,110,${0.5 * (1 - k)})`;
        ctx.beginPath(); ctx.arc(px + Math.cos(a) * d, py + Math.sin(a) * d * 0.7, 10 + k * 18, 0, 7); ctx.fill();
      }
    }
  }

  // ---- minimap ---------------------------------------------------------------------
  drawMini(ui) {
    const g = this.g, N = g.N, ctx = this.mctx, dpr = this.dpr, s = this.mw / N;
    if (!this.miniBase) {
      const cv = document.createElement('canvas'); cv.width = cv.height = N;
      const c = cv.getContext('2d'), img = c.createImageData(N, N);
      const cols = [[78, 126, 58], [138, 107, 68], [32, 92, 54], [47, 100, 135], [139, 143, 150]];
      for (let i = 0; i < N * N; i++) { const k = cols[g.tiles[i]]; img.data.set([k[0], k[1], k[2], 255], i * 4); }
      c.putImageData(img, 0, 0);
      this.miniBase = cv;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.miniBase, 0, 0, this.mw, this.mh);
    for (const e of g.ents) {
      if (e.dead) continue;
      if (e.k === 'b') {
        if (!(e.owner === 0 || g.fogOff || e.seen)) continue;
        ctx.fillStyle = TEAMS[e.owner].color;
        ctx.fillRect(e.tx * s, e.ty * s, Math.max(2, e.w * s), Math.max(2, e.h * s));
      } else if (g.shows(e)) {
        ctx.fillStyle = e.owner === 0 ? '#bfdbfe' : TEAMS[e.owner].light;
        ctx.fillRect(e.x * s - 1, e.y * s - 1, 2.5, 2.5);
      }
    }
    for (const c of g.critters || []) {
      if (c.gone > 0 || !(g.fogOff || g.vis[Math.floor(c.y) * N + Math.floor(c.x)])) continue;
      ctx.fillStyle = c.kind === 'cat' ? '#fb923c' : '#e5e7eb';
      ctx.fillRect(c.x * s - 1, c.y * s - 1, 2.5, 2.5);
    }
    if (!g.fogOff) { ctx.imageSmoothingEnabled = true; ctx.drawImage(this.fogCv, 0, 0, this.mw, this.mh); }
    for (const p of this.pings) {
      ctx.strokeStyle = `rgba(248,113,113,${1 - p.t / 2})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x * s, p.y * s, 3 + (p.t % 1) * 14, 0, 7); ctx.stroke();
    }
    const c = this.cam, z = c.z;
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 1.2;
    ctx.strokeRect(c.x / TS * s, c.y / TS * s, this.w / z / TS * s, (this.h - ui.hud) / z / TS * s);
  }
}

// ---- pieces ----------------------------------------------------------------------------
// a mouse or a cat, seen from the side, facing the way it's going
function drawCritter(ctx, c, time) {
  const px = c.x * TS, py = c.y * TS, t = time + c.bob, run = c.moving ? 1 : 0;
  ctx.save(); ctx.translate(px, py);
  if (c.kind === 'cat' && c.mode === 'raid') { drawNap(ctx, t, c.carry); ctx.restore(); return; }
  if (Math.cos(c.face) < 0) ctx.scale(-1, 1);
  const hop = run ? Math.abs(Math.sin(t * (c.kind === 'cat' ? 9 : 16))) * -1.5 : 0;
  if (c.kind === 'mouse') {
    const nib = c.mode === 'raid' ? Math.sin(t * 12) * 0.8 : 0;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(0, 6, 8, 2.5, 0, 0, 7); ctx.fill();
    ctx.translate(0, hop);
    ctx.strokeStyle = '#e8a0a8'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-6, 2); ctx.quadraticCurveTo(-11, -3 + Math.sin(t * (run ? 14 : 3)) * 3, -16, 1); ctx.stroke();
    ctx.fillStyle = '#9ca3af'; ctx.beginPath(); ctx.ellipse(0, 1, 7.5, 5, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(6.5, -0.5 + nib, 4.5, 3.6, 0.2, 0, 7); ctx.fill();
    ctx.fillStyle = '#9ca3af'; ctx.beginPath(); ctx.arc(4.5, -4 + nib, 2.8, 0, 7); ctx.fill();
    ctx.fillStyle = '#f9a8d4'; ctx.beginPath(); ctx.arc(4.5, -4 + nib, 1.7, 0, 7); ctx.fill();
    ctx.fillStyle = '#111827'; ctx.beginPath(); ctx.arc(7.8, -1.5 + nib, 1, 0, 7); ctx.fill();
    ctx.fillStyle = '#f472b6'; ctx.beginPath(); ctx.arc(10.8, 0 + nib, 1.1, 0, 7); ctx.fill();
    if (c.carry >= 1) { // a bulging cheek of corn: shoo it and it drops it
      ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(-2, -4, 2.6, 0, 7); ctx.fill();
      ctx.strokeStyle = '#a16207'; ctx.lineWidth = 0.8; ctx.stroke();
    }
  } else {
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(0, 9, 13, 3.5, 0, 0, 7); ctx.fill();
    ctx.translate(0, hop);
    // legs
    ctx.strokeStyle = '#d97706'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    const sw = run ? Math.sin(t * 9) * 3 : 0;
    ctx.beginPath();
    ctx.moveTo(-6, 3); ctx.lineTo(-6 + sw, 8); ctx.moveTo(6, 3); ctx.lineTo(6 - sw, 8);
    ctx.stroke();
    // tail
    ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(-9, 0); ctx.quadraticCurveTo(-16, -2, -15 + Math.sin(t * 2.5) * 2, -12); ctx.stroke();
    // body and stripes
    ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.ellipse(0, 0, 11, 6, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 1.6;
    for (const x of [-5, -1, 3]) { ctx.beginPath(); ctx.moveTo(x, -5.5); ctx.quadraticCurveTo(x + 1.5, -2, x, 0.5); ctx.stroke(); }
    // head and ears
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.arc(10, -5, 5.5, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(6.5, -8.5); ctx.lineTo(7.5, -14); ctx.lineTo(10.5, -10); ctx.fill();
    ctx.beginPath(); ctx.moveTo(10.5, -10); ctx.lineTo(13.5, -14); ctx.lineTo(14.5, -8.5); ctx.fill();
    ctx.fillStyle = '#fcd34d'; ctx.beginPath(); ctx.ellipse(13, -3, 2.8, 2, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#15803d'; ctx.beginPath(); ctx.ellipse(12, -6, 1.2, 1.6, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#f472b6'; ctx.beginPath(); ctx.arc(15.3, -4, 1, 0, 7); ctx.fill();
    if (c.carry >= 1) coin(ctx, -3, -8, 2.8);
  }
  ctx.restore();
}
// a cat curled up asleep on a farm stand
function drawNap(ctx, t, carry) {
  const br = 1 + Math.sin(t * 2) * 0.04;
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(0, 6, 11, 3.5, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.scale(br, br);
  ctx.strokeStyle = '#d97706'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 0, 9, Math.PI * 0.1, Math.PI * 0.9); ctx.stroke(); // tail wrapped round
  ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.ellipse(0, -1, 9.5, 7, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = '#b45309'; ctx.lineWidth = 1.6;
  for (const a of [-0.9, -0.3, 0.3]) { ctx.beginPath(); ctx.arc(0, -1, 6, a - 0.25 - Math.PI / 2, a + 0.25 - Math.PI / 2); ctx.stroke(); }
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath(); ctx.arc(6, 1, 4.5, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.moveTo(3.5, -1.5); ctx.lineTo(4, -6.5); ctx.lineTo(7, -3); ctx.fill();
  ctx.beginPath(); ctx.moveTo(7, -3); ctx.lineTo(10, -5.5); ctx.lineTo(10, -1); ctx.fill();
  ctx.strokeStyle = '#78350f'; ctx.lineWidth = 1; // eyes shut
  ctx.beginPath(); ctx.arc(5.5, 1, 1.2, 0.2, Math.PI - 0.2); ctx.moveTo(9.4, 1); ctx.arc(8.2, 1, 1.2, 0.2, Math.PI - 0.2); ctx.stroke();
  ctx.restore();
  if (carry >= 1) coin(ctx, -9, -7, 3);
}
function coin(ctx, x, y, r) {
  ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = '#b45309'; ctx.lineWidth = 0.9; ctx.stroke();
}
// what a shooed mouse or cat dropped: a sack of grain or a purse of coins, glowing
function drawSack(ctx, s, time) {
  const px = s.x * TS, py = s.y * TS;
  if (s.life < 8 && Math.sin(time * 14) < -0.3) return; // blinks before it goes
  const k = (time * 1.2) % 1;
  ctx.strokeStyle = `rgba(253,224,71,${0.6 * (1 - k)})`; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(px, py + 6, 8 + k * 10, (8 + k * 10) * 0.5, 0, 0, 7); ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(px, py + 7, 9, 3, 0, 0, 7); ctx.fill();
  if (s.res === 'grain') {
    ctx.fillStyle = '#c8a165'; ctx.strokeStyle = '#7c5a33'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(px - 4, py - 6); ctx.quadraticCurveTo(px - 10, py + 7, px, py + 7.5); ctx.quadraticCurveTo(px + 10, py + 7, px + 4, py - 6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#facc15';
    for (const [x, y] of [[-2, -8], [1, -9], [3, -7.5], [-0.5, -6.5]]) { ctx.beginPath(); ctx.ellipse(px + x, py + y, 1.4, 1.9, 0, 0, 7); ctx.fill(); }
    ctx.strokeStyle = '#7c5a33'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(px - 4.5, py - 4); ctx.lineTo(px + 4.5, py - 4); ctx.stroke();
  } else {
    ctx.fillStyle = '#8b5a2b'; ctx.strokeStyle = '#4a2f14'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(px, py + 2, 6.5, 0, 7); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px - 3, py - 3.5); ctx.lineTo(px - 4.5, py - 7); ctx.lineTo(px + 4.5, py - 7); ctx.lineTo(px + 3, py - 3.5); ctx.fill(); ctx.stroke();
    coin(ctx, px + 6, py + 5, 3); coin(ctx, px - 6.5, py + 6, 2.6);
  }
}
function bar(ctx, x, y, w, f, col) {
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - 1, y - 1, w + 2, 5);
  ctx.fillStyle = col; ctx.fillRect(x, y, w * Math.max(0, Math.min(1, f)), 3);
}
function star(ctx, x, y, r, fill = '#fde047', edge = '#78350f') {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.stroke();
}
function roundRectSub(ctx, x, y, w, h, r) {
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function flag(ctx, x, y, color, time) {
  ctx.strokeStyle = '#3f2a14'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 20); ctx.stroke();
  const wave = Math.sin(time * 5 + x) * 2;
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x, y - 20); ctx.quadraticCurveTo(x + 7, y - 19 + wave, x + 13, y - 16); ctx.lineTo(x, y - 12); ctx.closePath(); ctx.fill();
}
function owlHead(ctx, x, y, r, body, eye) {
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.moveTo(x - r * 0.85, y - r * 0.4); ctx.lineTo(x - r * 0.7, y - r * 1.25); ctx.lineTo(x - r * 0.2, y - r * 0.8); ctx.fill();
  ctx.beginPath(); ctx.moveTo(x + r * 0.85, y - r * 0.4); ctx.lineTo(x + r * 0.7, y - r * 1.25); ctx.lineTo(x + r * 0.2, y - r * 0.8); ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.fillStyle = eye || '#fef9c3';
  ctx.beginPath(); ctx.arc(x - r * 0.4, y - r * 0.15, r * 0.34, 0, 7); ctx.arc(x + r * 0.4, y - r * 0.15, r * 0.34, 0, 7); ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath(); ctx.arc(x - r * 0.4, y - r * 0.12, r * 0.16, 0, 7); ctx.arc(x + r * 0.4, y - r * 0.12, r * 0.16, 0, 7); ctx.fill();
  ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.moveTo(x - r * 0.12, y + r * 0.1); ctx.lineTo(x + r * 0.12, y + r * 0.1); ctx.lineTo(x, y + r * 0.38); ctx.fill();
}

function drawTractor(ctx, x, y, face, color, flash, time) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(3, 5, 17, 11, 0, 0, 7); ctx.fill();
  ctx.rotate(face);
  const shake = time ? Math.sin(time * 40) * 0.6 : 0;
  ctx.translate(0, shake);
  ctx.fillStyle = '#1f2937'; // wheels: big at the back, small in front
  for (const s of [-1, 1]) {
    roundRectPath(ctx, -14, s * 10 - 4, 13, 8, 2); ctx.fill();
    roundRectPath(ctx, 6, s * 8 - 2.5, 8, 5, 1.5); ctx.fill();
  }
  ctx.strokeStyle = '#4b5563'; ctx.lineWidth = 1;
  for (const s of [-1, 1]) for (let k = -12; k < 0; k += 3) { ctx.beginPath(); ctx.moveTo(k, s * 10 - 4); ctx.lineTo(k, s * 10 + 4); ctx.stroke(); }
  ctx.fillStyle = flash ? '#ffffff' : color; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1.2;
  roundRectPath(ctx, -12, -7, 28, 14, 4); ctx.fill(); ctx.stroke(); // body and hood
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(10, -5, 5, 10); // grille
  ctx.fillStyle = '#374151'; ctx.beginPath(); ctx.arc(4, -4, 1.8, 0, 7); ctx.fill(); // exhaust
  ctx.fillStyle = '#e5e7eb'; ctx.fillRect(-11, -6, 9, 12); // seat
  ctx.rotate(-face);
  owlHead(ctx, -6 * Math.cos(face), -6 * Math.sin(face) - 3, 5.5, '#b8865a');
  ctx.restore();
}

// Each building, drawn into its rectangle. fired: a tower's owl just hooted.
// busy: a schoolhouse while a tech is being learned (the bell rings, the owl reads).
function drawBuildingArt(ctx, type, x, y, w, h, color, level, time, flash, fired, busy) {
  ctx.lineJoin = 'round';
  const shadow = () => { ctx.fillStyle = 'rgba(0,0,0,0.28)'; roundRectPath(ctx, x + 5, y + 6, w - 4, h - 4, 6); ctx.fill(); };
  switch (type) {
    case 'barn': {
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 6, y + h - 10, w - 6, 10);
      drawObstacle(ctx, { kind: 'barn', x: x / CELL, y: (y + 6) / CELL, w: w / CELL, h: (h - 6) / CELL });
      if (level > 1) { ctx.fillStyle = '#e5e7eb'; ctx.fillRect(x + 8, y + h * 0.55, 10, 14); ctx.fillRect(x + w - 18, y + h * 0.55, 10, 14); }
      owlHead(ctx, x + w / 2, y + h * 0.5, 5, '#c9915e');
      flag(ctx, x + w * 0.22, y + 10, color, time);
      flag(ctx, x + w * 0.78 - 13, y + 10, color, time);
      break;
    }
    case 'field': {
      shadow();
      ctx.fillStyle = '#6b4a2b'; roundRectPath(ctx, x + 2, y + 2, w - 4, h - 4, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(40,25,10,0.5)'; ctx.lineWidth = 2;
      const rows = 5;
      for (let r = 0; r < rows; r++) {
        const ry = y + 10 + r * (h - 20) / (rows - 1);
        ctx.beginPath(); ctx.moveTo(x + 6, ry + 4); ctx.lineTo(x + w - 6, ry + 4); ctx.stroke();
      }
      const tall = 5 + level * 2.5;
      for (let r = 0; r < rows; r++) {
        const ry = y + 10 + r * (h - 20) / (rows - 1);
        for (let k = 0; k < 7; k++) {
          const sx = x + 9 + k * (w - 18) / 6, sway = Math.sin(time * 1.5 + k + r) * 1.2;
          ctx.strokeStyle = '#4d8a2f'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(sx, ry + 4); ctx.lineTo(sx + sway, ry + 4 - tall); ctx.stroke();
          ctx.strokeStyle = '#6aad3e'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(sx, ry); ctx.lineTo(sx + 4, ry - 3); ctx.moveTo(sx, ry + 1); ctx.lineTo(sx - 4, ry - 2); ctx.stroke();
          ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.ellipse(sx + sway + 1.5, ry + 3 - tall * 0.6, 1.6, 2.8, 0.3, 0, 7); ctx.fill();
        }
      }
      flag(ctx, x + 5, y + 18, color, time);
      break;
    }
    case 'stand': {
      shadow();
      ctx.fillStyle = '#8b5e34'; ctx.fillRect(x + 6, y + h * 0.42, w - 12, h * 0.5);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1;
      for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x + 6, y + h * 0.42 + k * h * 0.12); ctx.lineTo(x + w - 6, y + h * 0.42 + k * h * 0.12); ctx.stroke(); }
      // produce on the counter
      drawPumpkin(ctx, x + w * 0.3, y + h * 0.5, 5);
      ctx.fillStyle = '#dc2626'; for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(x + w * 0.55 + k * 5, y + h * 0.52, 3, 0, 7); ctx.fill(); }
      ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.ellipse(x + w * 0.78, y + h * 0.5, 2.5, 5, 0.5, 0, 7); ctx.fill();
      // striped awning
      const ay = y + 4, ah = h * 0.32, n = 6;
      for (let k = 0; k < n; k++) {
        ctx.fillStyle = k % 2 ? '#f8fafc' : color;
        ctx.beginPath(); ctx.moveTo(x + 3 + k * (w - 6) / n, ay); ctx.lineTo(x + 3 + (k + 1) * (w - 6) / n, ay);
        ctx.lineTo(x + 3 + (k + 1) * (w - 6) / n, ay + ah); ctx.arc(x + 3 + (k + 0.5) * (w - 6) / n, ay + ah, (w - 6) / n / 2, 0, Math.PI); ctx.fill();
      }
      ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(x + w - 9, y + h - 9, 5, 0, 7); ctx.fill();
      ctx.fillStyle = '#92400e'; ctx.font = 'bold 8px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('¢', x + w - 9, y + h - 8.5);
      break;
    }
    case 'school': {
      shadow();
      const top = y + h * 0.3;
      ctx.fillStyle = flash ? '#fecaca' : '#b4443a'; ctx.fillRect(x + 6, top, w - 12, h - (top - y) - 4);
      ctx.strokeStyle = 'rgba(0,0,0,0.15)'; ctx.lineWidth = 1;
      for (let yy = top + 6; yy < y + h - 6; yy += 6) { ctx.beginPath(); ctx.moveTo(x + 6, yy); ctx.lineTo(x + w - 6, yy); ctx.stroke(); }
      ctx.fillStyle = '#3f3f46'; ctx.beginPath(); ctx.moveTo(x + 2, top + 2); ctx.lineTo(x + w / 2, y + h * 0.1); ctx.lineTo(x + w - 2, top + 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f1f5f9'; ctx.fillRect(x + w / 2 - 7, y + 2, 14, h * 0.16); // bell tower
      ctx.save(); // the bell, swinging from its top while there's a lesson on
      ctx.translate(x + w / 2, y + 5); ctx.rotate(busy ? Math.sin(time * 7) * 0.45 : 0);
      ctx.fillStyle = '#ca8a04'; ctx.beginPath(); ctx.arc(0, 4, 4, Math.PI, 0); ctx.lineTo(5, 7); ctx.lineTo(-5, 7); ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#f1f5f9'; ctx.beginPath(); ctx.arc(x + w / 2, top + 14, 10, 0, 7); ctx.fill(); // round window with an owl reading
      const nod = busy ? Math.max(0, Math.sin(time * 2.2)) * 1.6 : 0; // looks down at the book and back up
      owlHead(ctx, x + w / 2, top + 15 + nod, 6.5, '#a8794f');
      ctx.fillStyle = '#1e3a8a'; ctx.fillRect(x + w / 2 - 6, top + 19, 12, 4);
      if (busy) { // a page turning
        const f = (time * 0.9) % 1, px = Math.cos(f * Math.PI) * 5.5;
        ctx.fillStyle = '#f8fafc'; ctx.fillRect(x + w / 2 + Math.min(0, px), top + 18.5, Math.abs(px) + 0.5, 3);
      }
      ctx.fillStyle = '#78350f'; ctx.fillRect(x + w / 2 - 6, y + h - 18, 12, 14);
      const glow = busy ? 0.55 + 0.45 * Math.sin(time * 3) : 0;
      for (const sx of [x + 14, x + w - 22]) {
        ctx.fillStyle = '#fde68a'; ctx.fillRect(sx, top + 30, 8, 10);
        if (glow) { ctx.fillStyle = `rgba(255,255,255,${glow * 0.6})`; ctx.fillRect(sx, top + 30, 8, 10); }
      }
      flag(ctx, x + 8, top + 2, color, time);
      if (busy) { // bits of wisdom drifting up from the bell tower
        for (let k = 0; k < 3; k++) {
          const f = (time * 0.45 + k / 3) % 1, sx = x + w / 2 + Math.sin((time + k * 2.1) * 2) * 6 + (k - 1) * 5, sy = y + 4 - f * 26;
          ctx.globalAlpha = 1 - f;
          star(ctx, sx, sy, 3 + f * 1.5, '#c4b5fd', '#5b21b6');
          ctx.globalAlpha = 1;
        }
      }
      break;
    }
    case 'shed': {
      shadow();
      const top = y + h * 0.28;
      ctx.fillStyle = flash ? '#e7c9a9' : '#7c5532'; ctx.fillRect(x + 5, top, w - 10, h - (top - y) - 4);
      ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 1;
      for (let xx = x + 11; xx < x + w - 6; xx += 7) { ctx.beginPath(); ctx.moveTo(xx, top); ctx.lineTo(xx, y + h - 4); ctx.stroke(); }
      ctx.fillStyle = '#57534e'; ctx.beginPath(); ctx.moveTo(x + 1, top + 4); ctx.lineTo(x + 8, y + 6); ctx.lineTo(x + w - 8, y + 6); ctx.lineTo(x + w - 1, top + 4); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x + 4, y + 6 + k * (top - y - 2) / 4); ctx.lineTo(x + w - 4, y + 6 + k * (top - y - 2) / 4); ctx.stroke(); }
      const dw = w * 0.4, dx = x + w / 2 - dw / 2, dy = top + 10, dh = y + h - 4 - dy; // big door
      ctx.fillStyle = '#4a2e17'; ctx.fillRect(dx, dy, dw, dh);
      ctx.strokeStyle = '#d6b88a'; ctx.lineWidth = 2; ctx.strokeRect(dx, dy, dw, dh);
      ctx.beginPath(); ctx.moveTo(dx, dy); ctx.lineTo(dx + dw, dy + dh); ctx.moveTo(dx + dw, dy); ctx.lineTo(dx, dy + dh); ctx.stroke();
      ctx.strokeStyle = '#a8a29e'; ctx.lineWidth = 2; // a pitchfork leaning on it
      ctx.beginPath(); ctx.moveTo(x + w - 12, y + h - 4); ctx.lineTo(x + w - 6, top + 6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + w - 9, top + 6); ctx.lineTo(x + w - 3, top + 7); ctx.moveTo(x + w - 8, top + 7); ctx.lineTo(x + w - 7, top); ctx.moveTo(x + w - 4, top + 7); ctx.lineTo(x + w - 3, top + 1); ctx.stroke();
      flag(ctx, x + 10, y + 10, color, time);
      break;
    }
    case 'roost': {
      shadow();
      ctx.fillStyle = '#d6a843'; roundRectPath(ctx, x + 6, y + h - 22, w - 12, 18, 5); ctx.fill(); // hay at the foot
      ctx.strokeStyle = '#a67c25'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = flash ? '#fde68a' : '#5b3a1f'; ctx.fillRect(x + w / 2 - 4, y + 10, 8, h - 26); // pole
      const perches = [[0.32, 0.65, -1], [0.68, 0.45, 1], [0.35, 0.25, -1]];
      for (const [px, py, s] of perches) {
        ctx.strokeStyle = '#5b3a1f'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(x + w / 2, y + h * py + 6); ctx.lineTo(x + w * px, y + h * py + 6); ctx.stroke();
        ctx.fillStyle = '#7c5532'; ctx.beginPath(); ctx.ellipse(x + w * px, y + h * py + 2, 9, 6, 0, 0, 7); ctx.fill(); // nest box
        ctx.fillStyle = '#2b1a0c'; ctx.beginPath(); ctx.arc(x + w * px + s * 2, y + h * py + 2, 3, 0, 7); ctx.fill();
      }
      owlHead(ctx, x + w / 2, y + 10, 6, '#ecdcc0');
      flag(ctx, x + w - 12, y + h - 18, color, time);
      break;
    }
    case 'tower': {
      shadow();
      ctx.fillStyle = flash ? '#e5e7eb' : '#78716c'; roundRectPath(ctx, x + 6, y + h * 0.35, w - 12, h * 0.62, 4); ctx.fill(); // stone base
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1;
      for (let yy = y + h * 0.45; yy < y + h - 4; yy += 7) { ctx.beginPath(); ctx.moveTo(x + 6, yy); ctx.lineTo(x + w - 6, yy); ctx.stroke(); }
      ctx.fillStyle = '#6b4a2b'; ctx.fillRect(x + 2, y + 6, w - 4, h * 0.34); // lookout platform
      ctx.fillStyle = '#8b5e34';
      for (let k = 0; k < 4; k++) ctx.fillRect(x + 2 + k * (w - 4) / 4 + 1, y + 2, (w - 4) / 4 - 3, 6); // rails
      owlHead(ctx, x + w / 2, y + h * 0.26, 7.5, '#8a5a32', fired ? '#fde047' : '#fef9c3');
      if (fired) { ctx.fillStyle = 'rgba(253,224,71,0.35)'; ctx.beginPath(); ctx.arc(x + w / 2, y + h * 0.24, 13, 0, 7); ctx.fill(); }
      flag(ctx, x + w - 8, y + 6, color, time);
      break;
    }
    case 'wall': {
      drawObstacle(ctx, { kind: 'hay', x: x / CELL, y: y / CELL, w: w / CELL, h: h / CELL });
      ctx.fillStyle = color; ctx.fillRect(x + w / 2 - 3, y + h / 2 - 3, 6, 6);
      if (flash) { ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.fillRect(x + 2, y + 2, w - 4, h - 4); }
      break;
    }
  }
}

// Small pictures of each unit and building for the buttons and the selection panel.
const ICONS = {};
function iconFor(kind, type) {
  const key = kind + type;
  if (ICONS[key]) return ICONS[key];
  const cv = document.createElement('canvas'), S = 96;
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  if (kind === 'b') {
    const d = BUILDS[type], sc = Math.min(S / (d.w * TS), S / (d.h * TS)) * (type === 'wall' ? 0.7 : 0.95);
    ctx.translate(S / 2, S / 2); ctx.scale(sc, sc); ctx.translate(-d.w * TS / 2, -d.h * TS / 2);
    drawBuildingArt(ctx, type, 0, 0, d.w * TS, d.h * TS, TEAMS[0].color, 1, 0);
  } else if (type === 'tractor') {
    ctx.translate(S / 2, S / 2); ctx.scale(2.4, 2.4);
    drawTractor(ctx, 0, 0, -0.5, TEAMS[0].color, false, 0);
  } else {
    const L = LOOK[type], sc = 30 / L.r * (L.shape === 'nightowl' ? 0.65 : 1);
    ctx.translate(S / 2, S / 2 + 4); ctx.scale(sc, sc);
    drawEnemyShape(ctx, { r: L.r, shape: L.shape }, 0, 0, Math.PI / 2, 0.3, 0, L.color);
  }
  return (ICONS[key] = cv.toDataURL());
}
