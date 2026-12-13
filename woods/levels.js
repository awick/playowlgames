/* Whisker Woods levels. Each one is built on a grid of 32 px tiles with a few helpers:
     '#' ground, '=' a branch (stand on it from above), 'H' a ladder, '~' water, '^' brambles.
   Rows count down from the top; ground is usually rows 11-13 (row 17-19 in the tall level),
   so a thing standing on the ground sits in row 10. Trees, vines, creatures and hints are
   kept in lists beside the grid. */
(function () {
  'use strict';

  function make(name, w, h, opts) {
    const grid = Array.from({ length: h }, () => new Array(w).fill(' '));
    const L = Object.assign({ name, w, h, grid, trees: [], vines: [], ents: [], hints: [], checks: [], start: null, goal: null, boss: null }, opts);
    const set = (x, y, c) => { if (x >= 0 && x < w && y >= 0 && y < h) grid[y][x] = c; };
    L.ground = (x0, x1, top) => { for (let x = x0; x <= x1; x++) for (let y = top; y < h; y++) set(x, y, '#'); return L; };
    L.block = (x0, x1, y0, y1) => { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) set(x, y, '#'); return L; };
    L.water = (x0, x1, top) => { for (let x = x0; x <= x1; x++) for (let y = top; y < h; y++) set(x, y, '~'); return L; };
    L.thorns = (x0, x1, row) => { for (let x = x0; x <= x1; x++) set(x, row, '^'); return L; };
    // a branch never covers a ladder's top rung, whichever is drawn first
    L.branch = (x0, x1, row) => { for (let x = x0; x <= x1; x++) if (grid[row][x] !== 'H') set(x, row, '='); return L; };
    L.ladder = (x, r0, r1) => { for (let y = r0; y <= r1; y++) set(x, y, 'H'); return L; };
    L.tree = (x, base, top) => { L.trees.push({ x, base, top }); return L; };
    // a vine hangs from the top of tile (x, row), `len` tiles long, and swings by itself
    L.vine = (x, row, len, o) => { L.vines.push(Object.assign({ x: x + 0.5, row, len, amp: 0.62, period: 2.6, phase: 0 }, o)); return L; };
    L.e = (type, x, row, o) => { L.ents.push(Object.assign({ type, x, row }, o)); return L; };
    L.hint = (x, row, text) => { L.hints.push({ x, row, text }); return L; };
    L.check = (x, row) => { L.checks.push({ x, row }); return L; };
    L.startAt = (x, row) => { L.start = { x, row }; return L; };
    L.goalAt = (x, row) => { L.goal = { x, row }; return L; };
    // the cat waits at (x, row); the fight happens between columns a0 and a1, and a gate
    // drops in column a0 behind the owl
    L.bossAt = (type, x, row, a0, a1) => { L.boss = { type, x, row, a0, a1 }; return L; };
    return L;
  }

  const PI = Math.PI;

  function forestEdge() {
    const L = make('The Forest Edge', 130, 14, { par: 110, blurb: 'Learn the woods: run, jump, climb, duck and swing.' });
    L.startAt(2, 10).ground(0, 14, 11).ground(9, 14, 10).water(15, 16, 12).ground(17, 52, 11);
    L.hint(4, 7.6, '← → to run').hint(8, 6.6, '↑ to jump');
    L.e('mouse', 6, 10).e('mouse', 12, 9).e('firefly', 16, 8);
    // a tree with a ladder up to its branch
    L.tree(22, 11, 2).branch(18, 26, 7).ladder(22, 7, 10);
    L.hint(17, 9, '↑ ↓ to climb');
    L.e('firefly', 19, 6).e('firefly', 21, 6).e('mouse', 25, 6).e('firefly', 24, 5);
    L.e('bat', 31, 10, { range: 2.5 }).hint(30, 7, '↓ to duck under bats');
    L.check(36, 10).e('mouse', 39, 10);
    L.e('pinecones', 50, 10, { every: 2.8 }).hint(42, 7.6, 'Jump the pinecones');
    // the creek: too wide to jump, so swing over it
    L.water(53, 58, 12).vine(55, 5, 3.6).hint(55.5, 3.4, 'Jump into the vine, ↑ to let go');
    L.e('firefly', 54, 8).e('firefly', 57, 8);
    L.ground(59, 129, 11);
    L.e('hedgehog', 67, 10, { range: [62, 72] }).hint(64, 7.6, 'Hedgehogs prickle. Jump over them.');
    L.e('mouse', 63, 10).e('mouse', 71, 10);
    L.check(75, 10);
    // brambles: take the high road through the trees
    L.tree(80, 11, 2).ladder(80, 6, 10).branch(78, 85, 6).thorns(82, 94, 10);
    L.tree(96, 11, 2).branch(89, 97, 6).ladder(97, 6, 10);
    L.hint(87.5, 8.8, 'Brambles hurt. Take the branches.');
    L.e('mouse', 83, 5).e('feather', 87, 4).e('mouse', 92, 5).e('firefly', 94, 5).e('firefly', 81, 5);
    L.hint(87.5, 2.6, '↑ held while falling: flutter');
    L.e('mouse', 102, 10).e('bat', 106, 10, { range: 2 }).e('mouse', 110, 10).e('firefly', 113, 8);
    L.goalAt(118, 10);
    return L;
  }

  function brambleCreek() {
    const L = make('Bramble Creek', 176, 14, { par: 170, blurb: 'Creeks, squirrels, weasels, and Ginger the barn cat.' });
    L.startAt(2, 10).ground(0, 22, 11);
    L.e('weasel', 15, 10, { range: [8, 21] }).hint(7, 7.6, 'Land on weasels to chase them off');
    L.e('mouse', 5, 10).e('mouse', 19, 10);
    L.water(23, 28, 12).vine(25, 5, 3.6).e('firefly', 24, 8).e('firefly', 27, 8);
    L.ground(29, 46, 11);
    L.hint(32, 7.6, 'Squirrels throw acorns. ↓ to duck.');
    L.tree(41, 11, 2).e('squirrel', 41, 10).e('mouse', 35, 10).e('mouse', 44, 10);
    L.check(45, 10);
    // the wide creek: two vines swinging opposite ways
    L.water(47, 60, 12).vine(50, 5, 3.6).vine(56, 5, 3.6, { phase: PI });
    L.hint(53.5, 3.2, 'Let go toward the next vine');
    L.e('firefly', 53, 6).e('firefly', 54, 6).e('feather', 53.5, 4.5);
    L.ground(61, 120, 11);
    L.branch(66, 72, 7).e('spider', 69, 8, { len: 2.4 }).hint(69, 5.6, 'Wait for the spider to climb');
    L.e('hedgehog', 76, 10, { range: [73, 80] }).e('mouse', 64, 10).e('mouse', 79, 10);
    L.check(82, 10);
    L.thorns(85, 87, 10).thorns(91, 94, 10).branch(90, 95, 9);
    L.e('firefly', 86, 8).e('firefly', 92, 7).e('firefly', 93, 7);
    L.check(100, 10);
    L.e('weasel', 108, 10, { range: [102, 117] }).tree(115, 11, 2).e('squirrel', 115, 10).e('mouse', 105, 10).e('mouse', 118, 10);
    L.water(121, 126, 12).vine(123, 5, 3.6).e('firefly', 122, 8).e('firefly', 125, 8);
    L.ground(127, 175, 11);
    L.e('bat', 134, 10, { range: 2.5 }).e('pinecones', 143, 10, { every: 2.4 }).e('mouse', 130, 10).e('mouse', 139, 10);
    L.check(146, 10);
    L.block(173, 175, 0, 13).bossAt('ginger', 166, 10, 150, 172).goalAt(170, 10);
    return L;
  }

  function oldOak() {
    const L = make('The Old Oak', 176, 20, { par: 200, blurb: 'Up into the branches, and Mittens with her yarn.' });
    L.startAt(2, 16).ground(0, 60, 17);
    L.e('mouse', 6, 16);
    // tree A: two ladders up to the high branch
    L.tree(12, 17, 5).branch(9, 16, 13).ladder(12, 13, 16).branch(13, 20, 9).ladder(15, 9, 12);
    L.e('firefly', 10, 12).e('firefly', 14, 12).e('mouse', 18, 8);
    L.thorns(18, 27, 16).hint(9, 15, 'Up the old oak');
    // swing across to tree B
    L.vine(24, 3, 3.6).e('firefly', 22, 6).e('firefly', 26, 6);
    L.tree(33, 17, 2).branch(28, 39, 9).e('bat', 31, 8, { range: 2 });
    L.ladder(36, 5, 8).branch(31, 41, 5).e('spider', 34, 6, { len: 2 });
    L.e('feather', 40, 4).e('mouse', 32, 4).e('firefly', 38, 4);
    L.ladder(39, 9, 16).check(42, 16);
    L.e('weasel', 49, 16, { range: [43, 58] }).e('pinecones', 58, 16, { every: 2.6 }).e('mouse', 45, 16).e('mouse', 54, 16);
    L.water(61, 66, 18).vine(63, 11, 3.6).e('firefly', 62, 14).e('firefly', 65, 14);
    L.ground(67, 124, 17);
    // the big oak: three floors of branches
    L.tree(82, 17, 1).ladder(76, 13, 16).branch(72, 80, 13).ladder(79, 9, 12).branch(78, 88, 9);
    L.e('spider', 85, 6, { len: 2 }).ladder(87, 5, 8).branch(80, 92, 5).e('squirrel', 91, 4);
    L.e('mouse', 74, 12).e('firefly', 83, 8).e('mouse', 81, 4).e('firefly', 84, 4);
    L.check(70, 16);
    // high vines over a bramble field
    L.thorns(93, 110, 16).vine(96, 0, 3.6).vine(102, 0, 3.6, { phase: PI });
    L.e('firefly', 99, 3).e('firefly', 100, 3).e('feather', 99.5, 1.5);
    L.tree(110, 17, 2).branch(106, 113, 5).ladder(112, 5, 16).e('mouse', 108, 4);
    L.check(115, 16);
    L.e('hedgehog', 120, 16, { range: [116, 124] }).water(125, 127, 18).ground(128, 175, 17);
    L.e('bat', 132, 16, { range: 2.5 }).tree(138, 17, 9).e('squirrel', 138, 16).e('weasel', 143, 16, { range: [140, 146] });
    L.e('mouse', 130, 16).e('mouse', 136, 16).e('firefly', 141, 14);
    L.check(147, 16);
    L.branch(157, 162, 15).block(172, 175, 0, 19).bossAt('mittens', 167, 16, 150, 171).goalAt(170, 16);
    return L;
  }

  function whiskerHollow() {
    const L = make('Whisker Hollow', 188, 14, { par: 220, blurb: 'Everything at once, and Old Tuft the bobcat.' });
    L.startAt(2, 10).ground(0, 20, 11);
    L.e('weasel', 12, 10, { range: [6, 19] }).e('mouse', 9, 10).e('mouse', 17, 10);
    L.water(21, 27, 12).vine(24, 5, 3.6).e('firefly', 22, 8).e('firefly', 26, 8);
    L.ground(28, 62, 11);
    L.e('bat', 32, 10, { range: 2 }).tree(38, 11, 2).e('squirrel', 38, 10).e('mouse', 30, 10).e('mouse', 36, 10);
    // through the treetops over brambles
    L.ladder(42, 7, 10).branch(42, 47, 7).thorns(44, 58, 10);
    L.tree(53, 11, 2).branch(51, 55, 7).e('spider', 53, 4, { len: 2.4 });
    L.branch(59, 62, 7).ladder(62, 7, 10);
    L.e('firefly', 49, 5).e('mouse', 52, 6).e('firefly', 57, 5).e('feather', 49, 3);
    L.check(64, 10).ground(63, 66, 11);
    L.water(67, 80, 12).vine(70, 5, 3.6).vine(76, 5, 3.6, { phase: PI }).e('firefly', 73, 6).e('firefly', 74, 6);
    L.ground(81, 120, 11).check(83, 10);
    L.e('hedgehog', 95, 10, { range: [89, 100] }).thorns(103, 105, 10);
    L.tree(110, 11, 2).e('squirrel', 110, 10).e('bat', 114, 10, { range: 2 }).e('pinecones', 118, 10, { every: 2.2 });
    L.e('mouse', 87, 10).e('mouse', 98, 10).e('mouse', 107, 10).e('firefly', 104, 8);
    L.water(121, 126, 12).vine(123, 5, 3.6).e('firefly', 122, 8).e('firefly', 125, 8);
    L.ground(127, 187, 11);
    L.branch(132, 138, 7).e('spider', 135, 8, { len: 2.4 }).e('weasel', 143, 10, { range: [139, 150] }).e('feather', 135, 5);
    L.e('mouse', 130, 10).e('mouse', 141, 10).e('mouse', 148, 10);
    L.check(151, 10);
    L.tree(160, 11, 2).tree(181, 11, 2);
    L.block(185, 187, 0, 13).bossAt('tuft', 178, 10, 155, 184).goalAt(182, 10);
    return L;
  }

  window.WOODS_LEVELS = [forestEdge, brambleCreek, oldOak, whiskerHollow];
})();
