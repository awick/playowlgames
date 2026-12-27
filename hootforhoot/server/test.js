// node --test hootforhoot/server/test.js
'use strict';
const test = require('node:test'), assert = require('node:assert');
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const R = require('../rules.js');

const dirs = [];
async function boot(port, dir, env = {}) {
  const p = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT: port, DATA_DIR: dir, POLL_MS: 600, ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(ok => p.stdout.once('data', ok));
  let ip = 1;
  const call = async (method, where, { body, token, from, raw, type } = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}/hootforhoot/api/${where}`, { method, body: raw !== undefined ? raw : body && JSON.stringify(body), headers: { ...(body || raw !== undefined ? { 'Content-Type': type || 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), 'X-Forwarded-For': from || `10.0.${ip >> 8}.${ip++ & 255}` } });
    return { status: r.status, ...(await r.json()) };
  };
  return { call, stop: () => new Promise(ok => { p.once('exit', ok); p.kill('SIGTERM'); }) };
}
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hfh-')); dirs.push(d); return d; };
test.after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
async function pair(call) {
  const a = await call('POST', 'games', { body: { name: 'Ann' } }), code = a.view.code;
  const b = await call('POST', `games/${code}/join`, { body: { name: 'Bo' } });
  return { code, tokens: [a.token, b.token], view: b.view };
}

// a game with nothing left to chance: both hold these cards, and the sky stays clear
function plain(hand = ['raccoon', 'cat', 'scare']) {
  const g = R.newGame(['a', 'b'], 0); g.next = 'clear';
  for (const p of g.players) { p.hand = [...hand]; p.hoots = 0; }
  return g;
}
const play = (g, buys = [], taps = 0) => { const e = R.playTurn(g, { taps, buys }); g.sky = g.next = 'clear'; return e; };

test('rules: tapping, tricks and scarecrows', () => {
  const g = plain(), [a, b] = g.players;
  b.hoots = 100; b.guard = 'scare';
  assert.equal(R.playTurn(g, { taps: 999, stars: 99, buys: ['card:raccoon'] }), null);
  assert.equal(a.taps, R.BREATH);                     // no more breath than that
  assert.equal(a.hoots, R.BREATH + 2 * R.STAR);       // or stars
  assert.equal(b.hoots, 100); assert.equal(b.guard, null); // the scarecrow stopped it
  assert.ok(g.log.some(l => l.what === 'foiled'));
  assert.equal(a.hand.length, 3);                     // and a new card
  b.owlet = 10; b.hoots = 60; a.hand = ['cat', 'raccoon', 'cow'];
  assert.equal(play(g, ['light:10']), null);
  const before = a.hoots;
  assert.equal(play(g, ['card:cat']), null);
  assert.equal(b.hoots, 50 + 20);                     // half of ten owlets
  assert.equal(play(g), null);
  a.hand = ['raccoon', 'cat', 'cow'];
  assert.equal(play(g, ['card:raccoon']), null);
  assert.equal(a.hoots, before + 35);
  assert.equal(b.hoots, 35 + 40);
});

test('rules: a mirror sends every trick back', () => {
  for (const c of R.CARDS.filter(c => c.kind === 'trick')) {
    const g = plain([c.id, 'scare', 'nest']), [a, b] = g.players;
    Object.assign(a, { hoots: 100, light: 300, gifts: 1, owlet: 5, night: 2 }); Object.assign(b, { hoots: 80, light: 200, owlet: 4, night: 1, guard: 'mirror' });
    assert.equal(play(g, [`card:${c.id}`]), null);
    const t = g.log.find(l => l.what === 'trick'); assert.equal(t.back, true); assert.equal(t.by, 1);
    assert.equal(b.guard, null);
    if (c.id === 'raccoon') { assert.equal(a.hoots, 50); assert.equal(b.hoots, 80 + 50 + R.flockHoots(b)); }
    if (c.id === 'cow') { assert.equal(a.light, 300 - 45); assert.equal(b.light, 200); }
    if (c.id === 'song') { assert.equal(a.night, 1); assert.equal(b.night, 2); }
    const flag = { cat: 'cat', fog: 'fog', banana: 'slip', cloud: 'cloud' }[c.id];
    if (flag) { assert.equal(a[flag], true); assert.equal(b[flag], false); play(g); play(g); assert.equal(a[flag], false); }
  }
});

test('rules: carrying hoots to the moon', () => {
  const g = plain(['wind', 'cloud', 'scare']), [a, b] = g.players;
  Object.assign(a, { hoots: 900, owlet: 10 });
  assert.equal(R.carry(g, 0), R.CARRY + 40);
  assert.ok(play(JSON.parse(JSON.stringify(g)), [`light:${R.CARRY + 41}`]));     // more than they can carry
  assert.ok(play(JSON.parse(JSON.stringify(g)), [`light:${R.CARRY + 40}`, 'light:1']));
  const big = JSON.parse(JSON.stringify(g)); big.sky = 'harvest';
  assert.equal(R.playTurn(big, { taps: 0, buys: ['card:wind', `light:${(R.CARRY + 40) * 4}`] }), null);
  a.light = 240;
  assert.equal(play(g, ['light:20', 'card:cloud']), null);
  assert.equal(a.hoots, 880 + R.GIFTS[0]); assert.equal(a.gifts, 1);             // a present, the first time
  assert.equal(R.carry(g, 1), R.CARRY / 2);
  play(g); a.light = 200;
  assert.equal(play(g, ['light:50']), null); assert.equal(a.hoots, 880 + R.GIFTS[0] + 40 - 50);
  play(g);
  Object.assign(a, { light: R.GOAL - 5 });
  assert.equal(play(g, ['light:5']), null); assert.equal(g.over, null);          // b still gets an answer
  assert.equal(play(g), null); assert.deepEqual(g.over, { winner: 0, why: 'moon' });
});

test('rules: skies and hands', () => {
  const g = plain(['nest', 'choir', 'cat']);
  assert.ok(R.playTurn(JSON.parse(JSON.stringify(g)), { taps: 5, buys: ['card:nest', 'card:choir'] })); // one a turn
  g.sky = 'mischief'; assert.equal(R.playTurn(g, { taps: 5, buys: ['card:nest', 'card:choir'] }), null);
  assert.equal(g.players[0].owlet, 2); assert.equal(g.players[0].hoots, 5 + 4);
  const h = plain(['cat', 'song', 'cow']); play(h, [], 5); // nothing to play: three new ones
  assert.equal(new Set(h.players[0].hand).size, 3);
  const e = plain(); e.sky = 'valley'; R.playTurn(e, { taps: 10, buys: [] }); assert.equal(e.players[0].hoots, 20);
  for (let i = 0; i < 300; i++) { const k = R.newGame(['a', 'b'], i % 2); while (!k.over) { const s = k.seat; assert.equal(R.playTurn(k, R.botTurn(R.view(k, s), s)), null); assert.ok(k.players.every(p => p.hand.length === 3 && new Set(p.hand).size === 3 && p.hoots >= 0 && p.light >= 0 && p.owlet >= 0)); } }
});

test('rules: skipping the farm does not win', () => {
  let won = 0;
  for (let i = 0; i < 300; i++) {
    const g = R.newGame(['a', 'b'], i % 2);
    while (!g.over) {
      const s = g.seat; if (s) { R.playTurn(g, R.botTurn(g, 1)); continue; }
      const p = g.players[0], n = Math.min(R.carry(g, 0), p.hoots + R.breath(p));
      assert.equal(R.playTurn(g, { taps: R.BREATH, buys: [`light:${n}`] }), null);
    }
    if (g.over.winner === 0) won++;
  }
  assert.ok(won < 5, `won ${won}`);
});

test('rules: turns that do not add up', () => {
  for (const buys of [['horned'], ['card:cat'], ['card:raccoon'], ['card:pie'], ['card:__proto__'], ['card:'], ['card:scare', 'card:scare'], ['cat'], ['light:9999'], ['light:-5'], ['light:1.5'], ['light:x'], ['__proto__'], ['constructor'], [null], [{}], 'owlet', undefined]) {
    const g = plain();
    assert.ok(R.playTurn(g, { taps: 40, buys }), JSON.stringify(buys));
  }
  for (const n of [NaN, -5, Infinity, 'x', null, undefined]) { const g = plain(); R.playTurn(g, { taps: n, stars: n, buys: [] }); assert.ok(g.players[0].hoots >= 0 && g.players[0].hoots <= 48); }
});

test('rules: secrets, and games from before', () => {
  const g = plain(['mirror', 'cat', 'fog']); g.players[1].hand = ['nest', 'cat', 'fog']; play(g, ['card:mirror']);
  const v = R.view(g, 1);
  assert.deepEqual(v.players[0].hand, [null, null, null]); assert.equal(v.players[0].guard, null); assert.equal(R.view(g, 0).players[0].guard, 'mirror');
  assert.ok(!JSON.stringify(v).includes('mirror')); assert.ok(v.log.some(l => l.what === 'sneaky'));
  const old = { v: 1, first: 0, seat: 1, turn: 4, round: 2, trick: null, log: [{ turn: 3, seat: 0, what: 'trick', id: 'cat' }], over: null, players: ['a', 'b'].map(name => ({ name, hoots: 50, light: 300, owlet: 3, night: 1, horned: 0, horn: 1, scare: true, cat: false, fog: true, taps: 120 })) };
  R.upgrade(old);
  assert.equal(old.players[0].guard, 'scare'); assert.equal(old.players[1].light, 300);
  while (!old.over) assert.equal(R.playTurn(old, R.botTurn(old, old.seat)), null);
});

test('server', { concurrency: true }, async t => {
  const dir = tmp();
  let s = await boot(3291, dir);
  const call = (...a) => s.call(...a);

  await Promise.all([
    t.test('a whole game, then another', async () => {
      const { code, tokens, view } = await pair(call);
      assert.deepEqual(view.names, ['Ann', 'Bo']);
      let v = view, n = 0;
      while (!v.game.over) {
        const seat = v.game.seat, mine = await call('GET', `games/${code}`, { token: tokens[seat] });
        assert.deepEqual(mine.game.players[1 - seat].hand, [null, null, null]); // a secret
        const turn = R.botTurn(mine.game, seat);
        v = await call('POST', `games/${code}/turn`, { token: tokens[seat], body: { no: v.no, turn: v.game.turn, ...turn } });
        assert.equal(v.status, 200, v.error);
        assert.ok(++n < 60);
      }
      assert.equal(v.last.no, 1);
      assert.equal(v.wins[0] + v.wins[1], v.last.winner === null ? 0 : 1);
      const first = v.game.first;
      v = await call('POST', `games/${code}/again`, { token: tokens[0], body: {} });
      assert.equal(v.no, 2); assert.equal(v.game.first, 1 - first); assert.equal(v.last.no, 1);
      const w = await call('POST', `games/${code}/again`, { token: tokens[1], body: {} });
      assert.equal(w.no, 2); // both asking is still one game
    }),
    t.test('waiting for the other owl', async () => {
      const a = await call('POST', 'games', { body: { name: 'Ann' } }), code = a.view.code;
      const wait = call('GET', `games/${code}?since=${a.view.ver}`, { token: a.token });
      await new Promise(r => setTimeout(r, 100));
      const b = await call('POST', `games/${code}/join`, { body: { name: 'Bo' } });
      const got = await wait;
      assert.equal(got.ver, b.view.ver); assert.equal(got.seat, 0); assert.ok(got.game);
      const t0 = Date.now(), quiet = await call('GET', `games/${code}?since=${got.ver}`, { token: a.token });
      assert.equal(quiet.ver, got.ver); assert.ok(Date.now() - t0 > 400);
    }),
    t.test('who may do what', async () => {
      const { code, tokens, view } = await pair(call), seat = view.game.seat, turn = { no: 1, turn: 1, taps: 10, buys: [] };
      assert.equal((await call('GET', `games/${code}`)).status, 403);
      assert.equal((await call('GET', `games/${code}`, { token: 'x'.repeat(32) })).status, 403);
      assert.equal((await call('POST', `games/${code}/join`, { body: { name: 'Cy' } })).status, 409);
      assert.equal((await call('POST', `games/${code}/turn`, { token: tokens[1 - seat], body: turn })).status, 409);
      assert.equal((await call('POST', `games/${code}/turn`, { token: tokens[seat], body: { ...turn, buys: ['horned'] } })).status, 400);
      assert.equal((await call('POST', `games/${code}/turn`, { token: tokens[seat], body: { no: 1, turn: 1, taps: 5 } })).status, 400);
      const ok = await call('POST', `games/${code}/turn`, { token: tokens[seat], body: turn });
      assert.equal(ok.game.turn, 2);
      const twice = await call('POST', `games/${code}/turn`, { token: tokens[seat], body: turn });
      assert.equal(twice.status, 200); assert.equal(twice.ver, ok.ver); // counted once
      const q = await call('POST', `games/${code}/quit`, { token: tokens[seat], body: {} });
      assert.deepEqual(q.game.over, { winner: 1 - seat, why: 'gaveup' });
    }),
    t.test('pokes', async () => {
      const { code, tokens, view } = await pair(call), poke = (s, what) => call('POST', `games/${code}/poke`, { token: tokens[s], body: { what } });
      const wait = call('GET', `games/${code}?since=${view.ver}`, { token: tokens[1] });
      const hat = await poke(0, 'hat');
      assert.equal((await wait).pokes[0].id, 'hat'); assert.ok(hat.dress[1].hat >= 0); assert.deepEqual(hat.game, (await call('GET', `games/${code}`, { token: tokens[0] })).game);
      await poke(0, 'stache');
      const off = await poke(1, 'shake'); assert.deepEqual(off.dress, [{}, {}]); assert.deepEqual(off.pokes.map(p => [p.n, p.from]), [[1, 0], [2, 0], [3, 1]]);
      for (const bad of ['slap', '__proto__', null, 7, undefined]) assert.equal((await poke(0, bad)).status, 400);
      const many = []; for (let i = 0; i < 24; i++) many.push((await poke(0, 'poke')).status);
      assert.equal(many[0], 200); assert.ok(many.includes(429)); assert.equal((await poke(1, 'kiss')).pokes.length, 12);
      assert.equal((await call('POST', `games/${code}/poke`, { token: 'x'.repeat(32), body: { what: 'poke' } })).status, 403);
    }),
    t.test('odd requests', async () => {
      assert.equal((await call('GET', 'games/ZZZZZ')).status, 404);
      assert.equal((await call('GET', 'games/..%2f..%2fetc')).status, 404);
      assert.equal((await call('POST', 'games', { raw: '{bad' })).status, 400);
      assert.equal((await call('POST', 'games', { raw: 'null' })).status, 400);
      assert.equal((await call('POST', 'games', { raw: '{}', type: 'text/plain' })).status, 415);
      assert.equal((await call('POST', 'games', { raw: JSON.stringify({ name: 'x'.repeat(20000) }) })).status, 413);
      assert.equal((await call('DELETE', 'games')).status, 405);
      const n = await call('POST', 'games', { body: { name: '  \u202e\u0007 <b>Bob</b>   the very long owl ' } });
      assert.equal(n.view.names[0], '<b>Bob</b> the');
      assert.equal((await call('POST', 'games', { body: {} })).view.names[0], 'An owl');
    }),
    t.test('not too much from one place', async () => {
      const from = '203.0.113.9', got = [];
      for (let i = 0; i < 17; i++) got.push((await call('POST', 'games', { body: {}, from })).status);
      assert.deepEqual([got[0], got[14], got[16]], [201, 201, 429]);
      const guess = [];
      for (let i = 0; i < 23; i++) guess.push((await call('GET', 'games/ZZZZZ', { from: '203.0.113.10' })).status);
      assert.deepEqual([guess[0], guess[22]], [404, 429]);
    }),
  ]);

  await t.test('games survive a restart', async () => {
    const { code, tokens, view } = await pair(call);
    const wait = call('GET', `games/${code}?since=${view.ver}`, { token: tokens[0] });
    await new Promise(r => setTimeout(r, 100));
    await s.stop();
    assert.equal((await wait).status, 503);
    fs.writeFileSync(path.join(dir, 'BADDD.json'), '{half');
    s = await boot(3291, dir);
    const again = await s.call('GET', `games/${code}`, { token: tokens[1] });
    assert.equal(again.ver, view.ver); assert.deepEqual(again.game, view.game);
    await s.stop();
  });
});

test('old games are cleared away', () => {
  process.env.DATA_DIR = tmp();
  const { sweep, rooms, KEEP } = require('./server.js'), now = Date.now();
  const room = (code, age, game) => rooms.set(code, { code, touched: now - age, game, seats: [] });
  room('AAAAA', KEEP.waiting + 1, null); room('BBBBB', KEEP.waiting + 1, { over: null }); room('CCCCC', KEEP.over + 1, { over: {} }); room('DDDDD', 0, null);
  sweep(now);
  assert.deepEqual([...rooms.keys()], ['BBBBB', 'DDDDD']);
});
