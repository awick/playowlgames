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

test('rules: a trick, a scarecrow, a raccoon and the last answer', () => {
  const g = R.newGame(['a', 'b'], 0);
  g.players[0].hoots = 500; g.players[1].hoots = 100; g.players[1].scare = true;
  assert.equal(R.playTurn(g, { taps: 999, buys: ['raccoon'] }), null);
  assert.equal(g.players[0].taps, R.BREATH);          // no more breath than that
  assert.equal(g.players[1].hoots, 100);              // the scarecrow stopped it
  assert.equal(g.players[1].scare, false);
  assert.ok(g.log.some(l => l.what === 'foiled'));
  assert.equal(R.playTurn(g, { taps: 0, buys: ['light:40'] }), null);
  g.players[1].hoots = 60; g.players[1].owlet = 10;
  const before = g.players[0].hoots, catCost = R.price(g, 0, 'cat');
  assert.equal(R.playTurn(g, { taps: 0, buys: ['cat'] }), null);
  assert.equal(g.players[1].hoots, 60 + 20);          // half of ten owlets
  assert.equal(R.playTurn(g, { taps: 0, buys: [] }), null);
  const cost = R.price(g, 0, 'raccoon');
  assert.equal(R.playTurn(g, { taps: 0, buys: ['raccoon'] }), null);
  assert.equal(g.players[0].hoots, before - catCost - cost + 40);
  assert.equal(R.playTurn(g, { taps: 0, buys: [] }), null);
  g.players[0].hoots = R.GOAL;
  assert.equal(R.playTurn(g, { taps: 0, buys: [`light:${R.GOAL}`] }), null);
  assert.equal(g.over, null);                         // b still gets an answer
  assert.equal(R.playTurn(g, { taps: 0, buys: [] }), null);
  assert.deepEqual(g.over, { winner: 0, why: 'moon' });
});

test('rules: turns that do not add up', () => {
  for (const buys of [['horned'], ['cat'], ['raccoon', 'fog'], ['light:9999'], ['light:-5'], ['light:1.5'], ['light:x'], ['__proto__'], ['constructor'], [null], [{}], 'owlet', undefined]) {
    const g = R.newGame(['a', 'b'], 0);
    assert.ok(R.playTurn(g, { taps: 60, buys }), JSON.stringify(buys));
  }
  for (const taps of [NaN, -5, Infinity, 'x', null]) { const g = R.newGame(['a', 'b'], 0); R.playTurn(g, { taps, buys: [] }); assert.ok(g.players[0].hoots >= 0 && g.players[0].hoots <= 60); }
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
        assert.equal(mine.game.players[1 - seat].scare, null); // a secret
        // the bot can't see the other scarecrow either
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
