#!/usr/bin/env node
// The Hoot for Hoot server: keeps the games two people are playing and passes their turns
// along. No packages to install. Only this machine can reach it, and Caddy sends it
// everything under /hootforhoot/api/.
//
//   node server.js          the real thing (see docker-compose.yml)
//   node server.js --dev    also serves the whole site, for trying it out locally
//
// Environment: HOST (127.0.0.1), PORT (3230), DATA_DIR (../data).
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const R = require('../rules.js');

const DEV = process.argv.includes('--dev');
const HOST = process.env.HOST || '127.0.0.1', PORT = Number(process.env.PORT || 3230);
const DATA = process.env.DATA_DIR || path.join(__dirname, '../data');
const API = '/hootforhoot/api/';
const HOUR = 3600e3, DAY = 24 * HOUR;
const MAX_ROOMS = Number(process.env.MAX_ROOMS || 5000), MAX_BODY = 8192, MAX_POLLS = 2000, POLL_MS = Number(process.env.POLL_MS || 25000);
const KEEP = { waiting: 3 * DAY, playing: 30 * DAY, over: 7 * DAY }; // since anyone last did anything

// ---- the games, in memory and one file each -------------------------------------------
// room: { code, made, touched, ver, no, seats: [{ name, hash }], game, wins, last, pokes, dress }
// ver goes up with every change; no counts the games these two have played. pokes are the
// last few things they did to each other for fun, and dress is what each owl is wearing.
const rooms = new Map(), waiters = new Map(); // code -> Set of { seat, res, timer }
let polls = 0;

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O, which look like something else
const CODE = /^[A-HJKMNP-Z]{5}$/;
const newCode = () => { for (;;) { let c = ''; for (let i = 0; i < 5; i++) c += LETTERS[crypto.randomInt(LETTERS.length)]; if (!rooms.has(c)) return c; } };
const hash = t => crypto.createHash('sha256').update(t).digest('hex');
const fileOf = code => path.join(DATA, `${code}.json`);

function load() {
  fs.mkdirSync(DATA, { recursive: true });
  for (const f of fs.readdirSync(DATA)) {
    if (f.endsWith('.tmp')) { fs.rmSync(path.join(DATA, f), { force: true }); continue; }
    if (!f.endsWith('.json')) continue;
    try {
      const r = JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
      if (CODE.test(r.code) && f === `${r.code}.json` && Array.isArray(r.seats)) { if (r.game) R.upgrade(r.game); rooms.set(r.code, r); }
    } catch (e) { console.error(`skipping ${f}: ${e.message}`); }
  }
}
// Written straight away, to a new file that then replaces the old one, so a turn that was
// answered is never lost and a file is never half written.
function save(room) {
  const f = fileOf(room.code);
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(room), { mode: 0o600 }); // nobody else's business
  fs.renameSync(`${f}.tmp`, f);
}
function changed(room) {
  room.ver++; room.touched = Date.now();
  save(room);
  for (const w of [...(waiters.get(room.code) || [])]) answer(w, 200, viewOf(room, w.seat));
}
function sweep(now = Date.now()) {
  for (const r of rooms.values()) {
    const kind = !r.game ? 'waiting' : r.game.over ? 'over' : 'playing';
    if (now - r.touched < KEEP[kind]) continue;
    rooms.delete(r.code);
    fs.rmSync(fileOf(r.code), { force: true });
    for (const w of [...(waiters.get(r.code) || [])]) answer(w, 404, { error: 'That game is gone' });
  }
}

const viewOf = (r, seat) => ({ code: r.code, ver: r.ver, no: r.no, seat, names: r.seats.map(s => s.name), wins: r.wins, last: r.last, pokes: r.pokes || [], dress: r.dress || [{}, {}], game: r.game ? R.view(r.game, seat) : null });

// ---- keeping it civil: how much one address may ask for ------------------------------------
// Buckets that refill: { n: left, t: when last looked at }.
const LIMITS = { any: [300, 15], make: [15, 15 / 3600], guess: [20, 20 / 600], poke: [20, 1] }; // [most at once, back per second]
const buckets = new Map();
function allow(kind, ip) {
  const [max, per] = LIMITS[kind], k = `${kind} ${ip}`, now = Date.now() / 1000;
  const b = buckets.get(k) || { n: max, t: now };
  b.n = Math.min(max, b.n + (now - b.t) * per); b.t = now;
  buckets.set(k, b);
  if (b.n < 1) return false;
  b.n--; return true;
}
const sweepBuckets = () => { const old = Date.now() / 1000 - 3600; for (const [k, b] of buckets) if (b.t < old) buckets.delete(k); };
// Caddy puts the visitor's address last; only this machine can reach us directly.
function ipOf(req) {
  const f = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress || '';
  return f.includes(':') ? f.split(':').slice(0, 4).join(':') : f; // one home has a whole IPv6 /64
}

// ---- the requests -------------------------------------------------------------------------
class Oops extends Error { constructor(status, msg) { super(msg); this.status = status; } }

function send(res, status, body) {
  if (res.writableEnded || res.destroyed) return;
  const b = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Length': Buffer.byteLength(b) });
  res.end(b);
}
function drop(w) {
  const s = waiters.get(w.code);
  if (!s || !s.delete(w)) return false;
  if (!s.size) waiters.delete(w.code);
  clearTimeout(w.timer); polls--;
  return true;
}
function answer(w, status, body) { if (drop(w)) send(w.res, status, body); }

function readBody(req) {
  return new Promise((ok, no) => {
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return no(new Oops(415, 'Send JSON'));
    let n = 0; const parts = [];
    req.on('data', d => { n += d.length; if (n > MAX_BODY) { no(new Oops(413, 'Too much')); req.pause(); } else parts.push(d); });
    req.on('end', () => { try { const b = JSON.parse(Buffer.concat(parts).toString('utf8')); if (!b || typeof b !== 'object') throw 0; ok(b); } catch (e) { no(new Oops(400, 'Bad JSON')); } });
    req.on('error', no);
  });
}
// Names: no control or invisible characters, at most 14 letters.
function cleanName(s) {
  const n = [...String(s == null ? '' : s).normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, 14).join('').trim();
  return n || 'An owl';
}
function seatOf(room, req) {
  const m = /^Bearer ([\w-]{20,60})$/.exec(req.headers.authorization || '');
  if (m) { const h = Buffer.from(hash(m[1])); for (let i = 0; i < room.seats.length; i++) if (crypto.timingSafeEqual(h, Buffer.from(room.seats[i].hash))) return i; }
  throw new Oops(403, 'You are not in this game');
}
const sit = (room, name) => { const token = crypto.randomBytes(24).toString('base64url'); room.seats.push({ name: cleanName(name), hash: hash(token) }); return token; };
function start(room, first) { room.no++; room.game = R.newGame(room.seats.map(s => s.name), first); }
// What's left behind when a game ends, so both still see the result once a new one starts.
function finish(room) {
  const g = room.game;
  if (!g.over) return;
  if (g.over.winner !== null) room.wins[g.over.winner]++;
  room.last = { no: room.no, winner: g.over.winner, why: g.over.why, light: g.players.map(p => p.light), round: g.round };
}

async function api(req, res, url) {
  const ip = ipOf(req), parts = url.pathname.slice(API.length).split('/');
  if (!allow('any', ip)) throw new Oops(429, 'Slow down a little');
  if (parts[0] === 'health' && req.method === 'GET') return send(res, 200, { ok: true });
  if (parts[0] !== 'games' || parts.length > 3) throw new Oops(404, 'No such thing');

  if (parts.length === 1) { // a new game
    if (req.method !== 'POST') throw new Oops(405, 'POST only');
    const b = await readBody(req);
    if (rooms.size >= MAX_ROOMS) throw new Oops(503, 'Every hill is taken right now. Try again later');
    if (!allow('make', ip)) throw new Oops(429, 'That is a lot of games. Try again later');
    const now = Date.now(), room = { code: newCode(), made: now, touched: now, ver: 0, no: 0, seats: [], game: null, wins: [0, 0], last: null };
    const token = sit(room, b.name);
    rooms.set(room.code, room);
    changed(room);
    return send(res, 201, { token, view: viewOf(room, 0) });
  }

  const code = parts[1].toUpperCase(), room = CODE.test(code) ? rooms.get(code) : null, what = parts[2];
  if (!room) { if (!allow('guess', ip)) throw new Oops(429, 'Too many wrong codes. Try again later'); throw new Oops(404, 'No game has that code'); }

  if (!what) {
    if (req.method !== 'GET') throw new Oops(405, 'GET only');
    const seat = seatOf(room, req), since = Number(url.searchParams.get('since'));
    if (!url.searchParams.has('since') || since !== room.ver) return send(res, 200, viewOf(room, seat));
    // nothing new yet: hold on to the request until there is
    if (polls >= MAX_POLLS) throw new Oops(503, 'Busy');
    const set = waiters.get(code) || waiters.set(code, new Set()).get(code);
    const mine = [...set].filter(w => w.seat === seat);
    if (mine.length >= 3) answer(mine[0], 200, viewOf(room, seat));
    const w = { code, seat, res, timer: null };
    w.timer = setTimeout(() => answer(w, 200, viewOf(room, seat)), POLL_MS);
    if (!waiters.has(code)) waiters.set(code, set); // answering the oldest may have dropped it
    set.add(w); polls++;
    res.on('close', () => drop(w));
    return;
  }

  if (req.method !== 'POST') throw new Oops(405, 'POST only');
  const b = await readBody(req);
  if (rooms.get(code) !== room) throw new Oops(404, 'That game is gone');
  if (what === 'join') {
    if (room.seats.length > 1) throw new Oops(409, 'That game already has two owls');
    const token = sit(room, b.name);
    start(room, crypto.randomInt(2));
    changed(room);
    return send(res, 201, { token, view: viewOf(room, 1) });
  }
  const seat = seatOf(room, req), g = room.game;
  if (what === 'turn') {
    if (!g) throw new Oops(409, 'Nobody has joined yet');
    // sent again because the answer got lost: it already counted
    if (b.no === room.no && b.turn < g.turn || b.no < room.no) return send(res, 200, viewOf(room, seat));
    if (g.over || b.no !== room.no || b.turn !== g.turn || g.seat !== seat) throw new Oops(409, 'It is not your turn');
    const next = JSON.parse(JSON.stringify(g)); // a bad turn changes nothing
    const err = R.playTurn(next, { taps: Number(b.taps), stars: Number(b.stars), buys: b.buys, say: b.say });
    if (err) throw new Oops(400, err);
    room.game = next;
    finish(room);
    changed(room);
  } else if (what === 'again') {
    // either one can start the next game; whoever went second goes first
    if (g && g.over) { start(room, R.other(g.first)); changed(room); }
  } else if (what === 'poke') {
    if (!g) throw new Oops(409, 'Nobody has joined yet');
    if (!R.isPoke(b.what)) throw new Oops(400, 'No such thing');
    if (!allow('poke', `${code} ${seat}`)) throw new Oops(429, 'Give them a rest');
    R.poke(room, seat, b.what);
    changed(room);
  } else if (what === 'quit') {
    if (g && !g.over) { R.giveUp(g, seat); finish(room); changed(room); }
    else if (!g) { rooms.delete(code); fs.rmSync(fileOf(code), { force: true }); for (const w of [...(waiters.get(code) || [])]) answer(w, 404, { error: 'That game is gone' }); return send(res, 200, { gone: true }); }
  } else throw new Oops(404, 'No such thing');
  send(res, 200, viewOf(room, seat));
}

// ---- the rest of the site, for --dev only --------------------------------------------------
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', json: 'application/json', mp3: 'audio/mpeg' };
function site(req, res, url) {
  const root = path.join(__dirname, '../..');
  let p; try { p = path.normalize(path.join(root, decodeURIComponent(url.pathname))); } catch (e) { p = ''; }
  if (p !== root && !p.startsWith(root + path.sep) || /[/\\]\./.test(p.slice(root.length)) || p.startsWith(DATA)) { res.writeHead(404); return res.end(); }
  fs.stat(p, (e, st) => {
    if (!e && st.isDirectory()) { if (!url.pathname.endsWith('/')) { res.writeHead(302, { Location: `${url.pathname}/` }); return res.end(); } p = path.join(p, 'index.html'); }
    fs.readFile(p, (err, d) => {
      if (err) { res.writeHead(404); return res.end('Not here'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(p).slice(1)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(d);
    });
  });
}

const server = http.createServer((req, res) => {
  let url; try { url = new URL(req.url, 'http://x'); } catch (e) { return send(res, 400, { error: 'Bad address' }); }
  if (!url.pathname.startsWith(API)) return DEV ? site(req, res, url) : send(res, 404, { error: 'No such thing' });
  api(req, res, url).catch(e => {
    if (!(e instanceof Oops)) console.error(e);
    if (e.status === 413) res.setHeader('Connection', 'close');
    send(res, e.status || 500, { error: e instanceof Oops ? e.message : 'Something went wrong' });
  });
});
server.requestTimeout = 15000; server.headersTimeout = 10000;

if (require.main === module) {
  load(); sweep();
  setInterval(() => { sweep(); sweepBuckets(); }, HOUR).unref();
  server.listen(PORT, HOST, () => console.log(`Hoot for Hoot on ${HOST}:${PORT}, ${rooms.size} games in ${DATA}${DEV ? ', serving the site too' : ''}`));
  const stop = () => { // everything is saved already; let go of whoever is waiting
    for (const s of [...waiters.values()]) for (const w of [...s]) answer(w, 503, { error: 'Back in a moment' });
    server.close(() => process.exit(0)); server.closeIdleConnections(); setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
module.exports = { cleanName, sweep, rooms, KEEP };
