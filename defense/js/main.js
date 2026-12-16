'use strict';
// UI wiring: menu, side panel, input, main loop.
(() => {
  const $ = s => document.querySelector(s);
  const DPR = () => window.devicePixelRatio || 1;
  const fmt = n => Math.round(n).toLocaleString();

  const canvas = $('#board');
  const renderer = new Renderer(canvas);
  const ui = { placing: null, selected: null, mouse: null, showPath: true, paused: false, speed: 1, ghost: null, menuOpen: true,
    touch: false, ring: null, guideOpen: false };
  let game = null;

  const store = {
    get(k, d) { try { const v = localStorage.getItem('owldefense.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('owldefense.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  };
  const choice = Object.assign({ map: 'field', diff: 'normal', restricted: false }, store.get('choice', {}));

  // ---- sound ----------------------------------------------------------------
  // Every sound is synthesized with Web Audio (no audio files), like the other
  // owl games. The game calls onSound(name, arg); busy sounds are rate-limited
  // so a big maze at 3x speed doesn't turn into noise.
  const sfx = (() => {
    const VOLUME = 2.2;
    let ac = null, master = null, muted = !!store.get('muted', false);
    const last = {};
    const audio = () => {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ac = new AC(); master = ac.createGain(); master.gain.value = VOLUME;
        const lim = ac.createDynamicsCompressor();
        lim.threshold.value = -12; lim.knee.value = 8; lim.ratio.value = 8; lim.attack.value = 0.003; lim.release.value = 0.2;
        master.connect(lim); lim.connect(ac.destination);
      }
      if (ac.state === 'suspended') ac.resume();
      return ac;
    };
    const ok = (name, gap) => {
      const t = performance.now();
      if (muted || !ac || t - (last[name] || 0) < gap * 1000) return false;
      last[name] = t;
      return !!audio();
    };
    function tone(f, { f2 = f, type = 'sine', at = 0, dur = 0.15, vol = 0.2, attack = 0.005 } = {}) {
      const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
    }
    function noise({ at = 0, dur = 0.2, vol = 0.2, f = 1200, f2 = f, q = 1 } = {}) {
      const t = ac.currentTime + at, n = Math.ceil(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource(), bp = ac.createBiquadFilter(), g = ac.createGain();
      src.buffer = buf; bp.type = 'bandpass'; bp.Q.value = q;
      bp.frequency.setValueAtTime(f, t); bp.frequency.exponentialRampToValueAtTime(Math.max(40, f2), t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp); bp.connect(g); g.connect(master); src.start(t);
    }
    const r = (a, b) => a + Math.random() * (b - a);
    const FIRE = { // one voice per tower kind
      bolt: () => ok('bolt', 0.07) && tone(r(620, 720), { f2: 300, type: 'triangle', dur: 0.07, vol: 0.035 }),
      frost: () => ok('frost', 0.1) && noise({ dur: 0.1, vol: 0.04, f: 4200, f2: 2600, q: 2 }),
      shell: () => ok('shell', 0.1) && (tone(150, { f2: 80, type: 'triangle', dur: 0.12, vol: 0.07 }), noise({ dur: 0.06, vol: 0.03, f: 700 })),
      missile: () => ok('missile', 0.12) && noise({ dur: 0.3, vol: 0.045, f: 700, f2: 3200, q: 1.5 }),
      chain: () => ok('chain', 0.09) && (tone(1300, { f2: 2600, type: 'square', dur: 0.05, vol: 0.018 }), tone(1950, { f2: 1400, type: 'square', at: 0.04, dur: 0.05, vol: 0.014 })),
      beam: () => ok('beam', 0.1) && tone(1900, { f2: 1250, dur: 0.16, vol: 0.035 }),
    };
    const play = {
      fire: kind => FIRE[kind] && FIRE[kind](),
      boom: () => ok('boom', 0.09) && noise({ dur: 0.25, vol: 0.06, f: 420, f2: 110 }),
      splash: () => ok('splash', 0.12) && noise({ dur: 0.2, vol: 0.04, f: 2400, f2: 900, q: 1.2 }),
      kill: () => ok('kill', 0.045) && tone(r(520, 760), { f2: r(1100, 1500), dur: 0.05, vol: 0.03 }),
      bossDown: () => ok('bossDown', 0.5) && [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, { at: i * 0.08, dur: 0.35, vol: 0.08, type: 'triangle' })),
      leak: () => ok('leak', 0.25) && (tone(240, { f2: 110, type: 'square', dur: 0.28, vol: 0.06 }), tone(180, { f2: 90, type: 'triangle', at: 0.05, dur: 0.3, vol: 0.06 })),
      wave: type => ok('wave', 0.4) && (type === 'boss'
        ? (tone(260, { f2: 230, dur: 0.4, vol: 0.12, attack: 0.05 }), tone(220, { f2: 190, at: 0.45, dur: 0.55, vol: 0.12, attack: 0.06 }), noise({ dur: 0.8, vol: 0.04, f: 120, f2: 80 }))
        : (tone(440, { f2: 400, dur: 0.22, vol: 0.07, attack: 0.04 }), tone(400, { f2: 360, at: 0.28, dur: 0.3, vol: 0.06, attack: 0.05 }))),
      build: () => ok('build', 0.05) && (tone(330, { f2: 210, type: 'triangle', dur: 0.08, vol: 0.08 }), noise({ dur: 0.05, vol: 0.05, f: 1500, f2: 600 })),
      buy: () => ok('buy', 0.05) && tone(1200, { f2: 1500, dur: 0.08, vol: 0.05 }),
      levelUp: lvl => ok('levelUp', 0.1) && [1, 1.26, 1.5].forEach((m2, i) => tone(660 * Math.pow(1.06, lvl) * m2, { at: i * 0.06, dur: 0.2, vol: 0.06, type: 'triangle' })),
      sell: () => ok('sell', 0.08) && (tone(1400, { dur: 0.06, vol: 0.05 }), tone(1050, { at: 0.07, dur: 0.08, vol: 0.05 })),
      coins: () => ok('coins', 0.2) && [1320, 1570, 1760].forEach((f, i) => tone(f, { at: i * 0.05, dur: 0.08, vol: 0.05 })),
      refuse: () => ok('refuse', 0.2) && tone(180, { f2: 150, type: 'square', dur: 0.12, vol: 0.04 }),
      win: () => ok('win', 2) && [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.12, dur: 0.4, vol: 0.09, type: 'triangle' })),
      lose: () => ok('lose', 2) && [392, 330, 262, 196].forEach((f, i) => tone(f, { at: i * 0.22, dur: 0.45, vol: 0.1, type: 'triangle' })),
      card: () => ok('card', 0.5) && (tone(880, { f2: 1100, dur: 0.15, vol: 0.06 }), tone(1320, { at: 0.12, dur: 0.2, vol: 0.05 })),
    };
    return {
      get muted() { return muted; },
      setMuted(m2) { muted = m2; store.set('muted', m2); if (!m2) audio(); },
      unlock() { if (!muted) audio(); },
      play(name, arg) { if (play[name]) play[name](arg); },
    };
  })();
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => sfx.unlock(), { capture: true });
  function toggleSound() { sfx.setMuted(!sfx.muted); }
  const bestKey = (m, d, r) => `best.${m}.${d}${r ? '.r' : ''}`;

  // Avoid buttons keeping focus (Space would re-click them).
  document.addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.blur(); });

  // ---- menu ---------------------------------------------------------------
  function buildMenu() {
    const list = $('#mapList');
    list.innerHTML = '';
    for (const m of MAPS) {
      const b = document.createElement('button');
      b.className = 'map-card' + (choice.map === m.id ? ' active' : '');
      const best = store.get(bestKey(m.id, choice.diff, choice.restricted), 0);
      b.innerHTML = `<canvas></canvas><div class="mname">${m.name}</div><div class="mdesc">${m.desc}</div>` +
        `<div class="mbest">${best ? 'Best: ' + fmt(best) : '&nbsp;'}</div>`;
      b.onclick = () => { choice.map = m.id; buildMenu(); };
      list.appendChild(b);
      requestAnimationFrame(() => drawMapPreview(b.querySelector('canvas'), m));
    }
    const dl = $('#diffList');
    dl.innerHTML = '';
    for (const [id, d] of Object.entries(DIFFICULTY)) {
      const b = document.createElement('button');
      b.className = choice.diff === id ? 'active' : '';
      b.innerHTML = `${d.name}<small>${d.lives} lives · ${d.gold} gold · enemy HP ×${d.hp}</small>`;
      b.onclick = () => { choice.diff = id; buildMenu(); };
      dl.appendChild(b);
    }
    $('#optRestricted').checked = choice.restricted;
    $('#btnResume').classList.toggle('hidden', !(game && (game.state === 'ready' || game.state === 'playing')));
  }
  $('#optRestricted').addEventListener('change', e => { choice.restricted = e.target.checked; buildMenu(); });

  function openMenu() { ui.menuOpen = true; buildMenu(); $('#menu').classList.remove('hidden'); }
  function closeMenu() { ui.menuOpen = false; $('#menu').classList.add('hidden'); }
  $('#btnStart').onclick = () => { store.set('choice', choice); newGame(); closeMenu(); };
  $('#btnResume').onclick = closeMenu;
  $('#btnMenu').onclick = openMenu;
  // owldefensegame.com/ is this game, so the other owl games are on playowlgames.com.
  if (location.hostname.endsWith('owldefensegame.com')) $('#gamesLink').href = 'https://playowlgames.com/';
  // the shared header (js/og.js) asks before leaving a game that has started
  window.ogBusy = () => !!game && game.wave > 0 && game.state !== 'won' && game.state !== 'lost';

  // ---- game lifecycle -----------------------------------------------------
  function newGame() {
    game = new Game(choice.map, choice.diff, choice.restricted);
    game.onEnd = showEnd;
    game.onSound = (name, arg) => {
      sfx.play(name, arg);
      if (name === 'wave') firstMeet(arg);
    };
    Object.assign(ui, { placing: null, selected: null, paused: false, speed: 1 });
    renderer.setMap(game.map);
    $('#mapLabel').textContent = `${game.map.name} · ${game.diff.name}${game.restricted ? ' · Restricted' : ''}`;
    buildPalette();
    buildRing();
    wavesSig = towerSig = '';
    ui.ring = null;
    upcomingSig = infoSig = selSig = '';
    hideOverlay();
  }

  function showEnd() {
    ui.ring = null;
    ui.selected = null;
    const key = bestKey(game.map.id, game.diffId, game.restricted);
    const prev = store.get(key, 0);
    const isBest = game.score > prev;
    if (isBest) store.set(key, game.score);
    const won = game.state === 'won';
    sfx.play(won ? 'win' : 'lose');
    showOverlay(`
      <h2 class="${won ? 'win' : 'lose'}">${won ? 'Field held!' : 'Overrun'}</h2>
      <div class="muted">${won ? `All ${TOTAL_WAVES} waves cleared with ${game.lives} lives left.` : `You fell on wave ${game.wave}.`}</div>
      <dl>
        <dt>Score</dt><dd>${fmt(game.score)}${isBest ? ' · new best' : ''}</dd>
        <dt>Best</dt><dd>${fmt(Math.max(prev, game.score))}</dd>
        <dt>Enemies destroyed</dt><dd>${fmt(game.kills)}</dd>
        <dt>Towers standing</dt><dd>${game.towers.length}</dd>
      </dl>
      <div class="row"><button class="primary" data-act="again">Play again</button><button data-act="menu">Change field</button></div>`);
  }

  const overlay = $('#overlay');
  function showOverlay(html) { overlay.innerHTML = `<div class="card">${html}</div>`; overlay.classList.remove('hidden'); }
  function hideOverlay() { overlay.classList.add('hidden'); overlay.innerHTML = ''; }
  overlay.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'again') newGame();
    else if (act === 'menu') openMenu();
    else if (act === 'resume') togglePause();
  });

  // ---- actions ------------------------------------------------------------
  const active = () => game && (game.state === 'ready' || game.state === 'playing');
  function togglePlacing(type) {
    if (!active() || !game.towerAllowed(type)) return;
    ui.placing = ui.placing === type ? null : type;
    if (ui.touch) ui.mouse = null; // on touch the ghost shows only while a finger is down
    if (ui.placing) ui.selected = null;
  }
  function cancel() { ui.placing = null; ui.selected = null; ui.ring = null; if (ui.touch) ui.mouse = null; }
  function sendWave() { if (active() && !ui.paused) game.sendWave(); }
  function togglePause() {
    if (!active()) return;
    ui.paused = !ui.paused;
    ui.ring = null;
    if (ui.paused) showOverlay(`<h2>Paused</h2><div class="muted">Press <kbd>P</kbd> to resume.</div><div class="row"><button class="primary" data-act="resume">Resume</button></div>`);
    else hideOverlay();
  }
  function cycleSpeed() { ui.speed = ui.speed >= 3 ? 1 : ui.speed + 1; }
  const upgradeLeft = t => Math.max(1, Math.ceil(t.upg.dur - t.upg.t));
  function upgradeSel() { if (ui.selected && active()) game.upgrade(ui.selected); }
  function sellSel() { if (ui.selected && active() && game.sell(ui.selected)) ui.selected = null; }
  const MODES = [['first', 'First'], ['last', 'Last'], ['strong', 'Strong'], ['close', 'Close']];
  function cycleMode() {
    if (!ui.selected) return;
    const i = MODES.findIndex(m => m[0] === ui.selected.mode);
    ui.selected.mode = MODES[(i + 1) % MODES.length][0];
  }

  // ---- how to play, and meeting new enemies ------------------------------------
  // Tips that go with each enemy's description, for the guide and for the card
  // that pauses the game the first time one turns up (remembered per device).
  const MEET_TIPS = {
    grunt: 'The first waves are all owlets: a good time to build your maze.',
    runner: 'A long, winding maze gives your towers time to catch them.',
    swarm: 'Pumpkin Catapults and Firefly Jars hit lots at once.',
    wisp: "That's every tower except the Pumpkin Catapult, and the Firework Rack is built for them.",
    splitter: 'Leave some maze after the first hits for the halves.',
    brute: "Sprinklers won't slow them, so bring damage: Searchlights and upgraded Fence Slingers.",
    boss: 'One comes every 10 waves. Upgrade the towers that cover the end of your maze.',
  };
  // Turned off and on with the checkbox in the menu or on the card itself.
  $('#optTips').checked = store.get('tips', true);
  document.addEventListener('change', e => {
    if (e.target.id === 'optTips' || e.target.id === 'meetTips') {
      store.set('tips', e.target.checked);
      $('#optTips').checked = e.target.checked;
    }
  });
  function firstMeet(type) {
    if (!store.get('tips', true) || type === 'grunt' || !MEET_TIPS[type] || store.get('seen.' + type, false)) return;
    store.set('seen.' + type, true);
    const def = ENEMIES[type];
    ui.paused = true; ui.ring = null; ui.selected = null;
    showOverlay(`<canvas class="meet-icon"></canvas><h2>New: ${def.name}</h2><div class="muted meet">${def.desc} ${MEET_TIPS[type]}</div><div class="row"><button class="primary" data-act="resume">Got it</button></div><label class="meet-opt"><input type="checkbox" id="meetTips" checked> Explain new enemies</label>`);
    enemyIcon(overlay.querySelector('.meet-icon'), def, 64);
    sfx.play('card');
  }
  let guideBuilt = false;
  function buildGuide() {
    if (guideBuilt) return;
    guideBuilt = true;
    const reach = { both: 'hits ground and air', ground: 'ground only', air: 'air only' };
    $('#guideTowers').innerHTML = TOWER_ORDER.map(type => {
      const d = TOWERS[type];
      return `<div class="guide-item"><canvas data-t="${type}"></canvas><div><b>${d.name}</b><small>${d.levels[0].cost}g · ${reach[d.targets]}</small><p>${d.desc}</p></div></div>`;
    }).join('');
    $('#guideTowers').querySelectorAll('canvas').forEach(cv => iconCanvas(cv, cv.dataset.t, 0, 44));
    const kinds = Object.keys(ENEMIES).filter(k => k !== 'shard');
    $('#guideEnemies').innerHTML = kinds.map(k => {
      const d = ENEMIES[k];
      return `<div class="guide-item"><canvas data-e="${k}"></canvas><div><b>${d.name}</b><small>${d.flying ? 'flies' : 'walks'}${d.lives ? ` · costs ${d.lives} lives` : ''}</small><p>${d.desc} ${MEET_TIPS[k] || ''}</p></div></div>`;
    }).join('');
    $('#guideEnemies').querySelectorAll('canvas').forEach(cv => enemyIcon(cv, ENEMIES[cv.dataset.e], 44));
  }
  function openGuide() { buildGuide(); ui.guideOpen = true; ui.ring = null; $('#guide').classList.remove('hidden'); $('#guide').scrollTop = 0; }
  function closeGuide() { ui.guideOpen = false; $('#guide').classList.add('hidden'); }
  $('#guideX').onclick = $('#guideOk').onclick = closeGuide;
  $('#guide').addEventListener('click', e => { if (e.target.id === 'guide') closeGuide(); });
  $('#btnHowto').onclick = openGuide;
  $('#btnHelp').onclick = openGuide;
  window.ogHelp = openGuide; // the ? in the shared header (og.js)
  $('#btnSound').onclick = toggleSound;

  $('#btnWave').onclick = sendWave;
  $('#btnPause').onclick = togglePause;
  $('#btnSpeed').onclick = cycleSpeed;
  $('#btnPath').onclick = () => { ui.showPath = !ui.showPath; };

  // ---- full screen ----------------------------------------------------------
  // Android and iPad browsers let a page go full screen from a button press.
  // iPhone Safari does not, so iPhone players get a tip to add the game to
  // the Home Screen, which opens it without any browser bars (see manifest.json).
  const fsEnabled = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
  const standalone = navigator.standalone === true ||
    (window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches));
  const isIPhone = /iPhone|iPod/.test(navigator.userAgent);
  function toggleFullscreen() {
    if (fsElement()) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      return;
    }
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) return;
    Promise.resolve(req.call(el, { navigationUI: 'hide' }))
      .then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'))
      .catch(() => { /* not allowed here; keep playing in the browser */ });
  }
  function refreshFullscreenButtons() {
    const label = fsElement() ? 'Exit full screen' : 'Full screen';
    const icon = '<svg class="fs-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
    for (const id of ['#btnFull', '#btnFullMenu']) {
      const b = $(id);
      b.classList.toggle('hidden', !fsEnabled || standalone);
      b.setAttribute('aria-label', label);
      b.innerHTML = `${icon}<span class="lbl">${label}</span>`;
    }
  }
  $('#btnFull').onclick = toggleFullscreen;
  $('#btnFullMenu').onclick = toggleFullscreen;
  document.addEventListener('fullscreenchange', refreshFullscreenButtons);
  document.addEventListener('webkitfullscreenchange', refreshFullscreenButtons);

  // ---- palette ------------------------------------------------------------
  const paletteBtns = {};
  function iconCanvas(cv, type, level, css) {
    const dpr = DPR();
    cv.width = css * dpr; cv.height = css * dpr;
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawTower(ctx, type, level, css / 2, css / 2, css - 2, -Math.PI / 4, 0.6, 0);
  }
  function buildPalette() {
    const pal = $('#palette');
    pal.innerHTML = '';
    TOWER_ORDER.forEach((type, i) => {
      const def = TOWERS[type];
      const b = document.createElement('button');
      b.className = 'tower-btn';
      b.title = def.desc;
      b.innerHTML = `<kbd>${i + 1}</kbd><canvas></canvas><span class="tname">${def.name}</span><span class="tcost">${def.levels[0].cost}g</span>` +
        `<span class="hits hits-${def.targets}">${targetLabel[def.targets]}</span>`;
      iconCanvas(b.querySelector('canvas'), type, 0, 36);
      b.onclick = () => togglePlacing(type);
      pal.appendChild(b);
      paletteBtns[type] = b;
    });
  }

  // ---- info panel ---------------------------------------------------------
  const infoEl = $('#info');
  let infoSig = '', infoRefs = {};
  const targetLabel = { both: 'Ground + Air', ground: 'Ground only', air: 'Air only' };

  function statRows(def, L, N) {
    const rows = [
      ['Damage', fmt(L.dmg), N && fmt(N.dmg)],
      ['Range', L.range, N && N.range],
      ['Fire rate', L.rate.toFixed(2) + '/s', N && N.rate.toFixed(2) + '/s'],
    ];
    if (L.splash || (N && N.splash)) rows.push(['Splash', L.splash || '—', N && N.splash]);
    if (L.slow) rows.push(['Slow', `${Math.round(L.slow * 100)}% · ${L.dur}s`, N && `${Math.round(N.slow * 100)}% · ${N.dur}s`]);
    if (L.shots) rows.push(['Missiles', L.shots, N && N.shots]);
    if (L.chains) rows.push(['Jumps', L.chains, N && N.chains]);
    rows.push(['Hits', targetLabel[def.targets], null]);
    return '<table>' + rows.map(([k, a, b]) =>
      `<tr><td>${k}</td><td>${a}</td><td class="next">${b !== null && b !== undefined && String(b) !== String(a) ? '→ ' + b : ''}</td></tr>`).join('') + '</table>';
  }

  function buildInfo() {
    infoRefs = {};
    const t = ui.selected;
    if (t) {
      const def = t.def, L = def.levels[t.level], N = def.levels[t.level + 1];
      infoEl.innerHTML = `
        <div class="info-head"><canvas></canvas><div>
          <div class="info-name">${def.name}<span class="lvl">Level ${t.level + 1}/${def.levels.length}</span></div>
          <div class="info-desc">${def.desc}</div></div></div>
        ${statRows(def, L, N)}
        <div class="meta" data-r="meta"></div>
        <div class="modes">${MODES.map(([id, label]) => `<button data-mode="${id}" class="${t.mode === id ? 'active' : ''}">${label}</button>`).join('')}</div>
        <div class="actions">
          <button data-r="up">${N ? `Upgrade ${N.cost}g` : 'Max level'} <kbd>U</kbd></button>
          <button data-r="sell" class="sell">Sell +${game.sellValue(t)}g${game.wave === 0 ? ' · full refund' : ''} <kbd>S</kbd></button>
        </div>`;
      iconCanvas(infoEl.querySelector('canvas'), t.type, t.level, 40);
      infoRefs.meta = infoEl.querySelector('[data-r=meta]');
      infoRefs.up = infoEl.querySelector('[data-r=up]');
      infoRefs.up.onclick = upgradeSel;
      infoEl.querySelector('[data-r=sell]').onclick = sellSel;
      infoEl.querySelectorAll('[data-mode]').forEach(b => { b.onclick = () => { t.mode = b.dataset.mode; }; });
      return;
    }
    if (ui.placing) {
      const def = TOWERS[ui.placing];
      infoEl.innerHTML = `
        <div class="info-head"><canvas></canvas><div>
          <div class="info-name">${def.name}<span class="lvl">${def.levels[0].cost}g</span></div>
          <div class="info-desc">${def.desc}</div></div></div>
        ${statRows(def, def.levels[0], null)}
        <div class="meta mouse-only">Click the field to build. Right-click or <kbd>Esc</kbd> to stop.</div>
        <div class="meta touch-only">Tap the field to build. Keep your finger down and slide to fine-tune before lifting. Tap Done to stop.</div>`;
      iconCanvas(infoEl.querySelector('canvas'), ui.placing, 0, 40);
      return;
    }
    infoEl.innerHTML = `
      <div class="help">
        <p>Wall the field with towers to build a long maze. Enemies always take the shortest open route, and you can never seal it completely.</p>
        <ul>
          <li class="mouse-only"><kbd>1</kbd>–<kbd>6</kbd> choose a tower, then click the field</li>
          <li class="mouse-only">Click a tower to upgrade, sell or change its targeting</li>
          <li class="mouse-only"><kbd>Space</kbd> call the next wave early for bonus gold</li>
          <li class="touch-only">Pick a tower, then tap the field to build it</li>
          <li class="touch-only">Tap a tower to upgrade, sell or change its targeting</li>
          <li class="touch-only">Call the next wave early for bonus gold</li>
        </ul>
      </div>`;
  }

  function refreshInfo() {
    if (ui.selected && !game.towers.includes(ui.selected)) ui.selected = null;
    const t = ui.selected;
    const sig = t ? `t${t.id}:${t.level}:${!!t.upg}:${t.mode}:${game.wave === 0}` : ui.placing ? `p${ui.placing}` : 'none';
    if (sig !== infoSig) { infoSig = sig; buildInfo(); }
    if (t && infoRefs.meta) {
      infoRefs.meta.textContent = `Kills ${fmt(t.kills)} · Damage dealt ${fmt(t.dmg)} · Invested ${t.spent}g`;
      const cost = game.upgradeCost(t);
      infoRefs.up.disabled = !!t.upg || cost === null || game.gold < cost || !active();
      if (t.upg) setText(infoRefs.up, `Upgrading to level ${t.level + 2} · ${upgradeLeft(t)}s`);
    }
  }

  // ---- side panel refresh ------------------------------------------------
  const txtCache = new Map();
  function setText(el, v) { if (txtCache.get(el) !== v) { txtCache.set(el, v); el.textContent = v; } }
  function setHTML(el, v) { if (txtCache.get(el) !== v) { txtCache.set(el, v); el.innerHTML = v; } }
  let upcomingSig = '';

  function refreshUpcoming() {
    const sig = `${game.map.id}:${game.wave}`;
    if (sig === upcomingSig) return;
    upcomingSig = sig;
    const chips = [];
    for (let w = game.wave + 1; w <= Math.min(TOTAL_WAVES, game.wave + 6); w++) {
      const type = WAVES[w - 1], d = ENEMIES[type];
      const tags = (d.flying ? ' · air' : '') + (d.slowImmune ? ' · no slow' : '');
      chips.push(`<span class="chip${w === game.wave + 1 ? ' now' : ''}${type === 'boss' ? ' boss' : ''}" title="${d.desc}">` +
        `<i style="background:${d.color}"></i>${w} ${d.name}${tags}</span>`);
    }
    $('#upcoming').innerHTML = chips.join('');
  }

  function refreshUI() {
    if (!game) return;
    setText($('#sWave'), `${game.wave}/${TOTAL_WAVES}`);
    setText($('#sLives'), String(game.lives));
    $('#sLives').parentElement.classList.toggle('low', game.lives <= Math.ceil(game.diff.lives / 4));
    setText($('#sGold'), fmt(game.gold));
    setText($('#sScore'), fmt(game.score));

    const btn = $('#btnWave');
    const next = game.wave + 1;
    if (game.wave >= TOTAL_WAVES) {
      setHTML($('#waveInfo'), game.state === 'won' ? 'Every wave cleared.' : `Final wave in play. <b>${game.enemies.length}</b> enemies left.`);
      setText(btn, 'All waves sent');
      btn.disabled = true;
    } else {
      const type = WAVES[next - 1], d = ENEMIES[type];
      const when = game.timer === null ? 'when you are ready' : `in ${Math.ceil(game.timer)}s`;
      setHTML($('#waveInfo'), `Next: <b>Wave ${next}</b> · ${d.name} ×${waveCount(type, next)} · ${when}`);
      const bonus = game.earlyBonus();
      const key = ui.touch ? '' : ' (Space)';
      setText(btn, game.state === 'ready' ? `Start wave 1${key}` : `Call wave ${next} now${bonus ? ` +${bonus}g` : ''}${key}`);
      btn.disabled = !active() || ui.paused;
    }
    refreshUpcoming();

    for (const type of TOWER_ORDER) {
      const b = paletteBtns[type];
      if (!b) continue;
      const allowed = game.towerAllowed(type);
      b.disabled = !allowed || !active();
      b.classList.toggle('active', ui.placing === type);
      b.classList.toggle('poor', game.gold < TOWERS[type].levels[0].cost);
      b.title = allowed ? TOWERS[type].desc : 'Not available with a restricted arsenal';
    }
    setHTML($('#btnPause'), `${ui.paused ? 'Resume' : 'Pause'} <kbd>P</kbd>`);
    setHTML($('#btnSpeed'), `<span class="lbl">Speed </span>${ui.speed}× <kbd>F</kbd>`);
    setHTML($('#btnPath'), `Path<span class="lbl">: ${ui.showPath ? 'on' : 'off'}</span>`);
    setHTML($('#btnSound'), `Sound<span class="lbl">: ${sfx.muted ? 'off' : 'on'}</span> <kbd>M</kbd>`);
    $('#btnSound').classList.toggle('on', !sfx.muted);
    $('#btnPath').classList.toggle('on', ui.showPath);
    refreshInfo();

    const hint = $('#hint');
    let msg = '', bad = false;
    if (ui.placing && ui.ghost && !ui.ghost.ok) { msg = ui.ghost.reason; bad = true; }
    else if (ui.placing && ui.touch) msg = `Tap the field to build a ${TOWERS[ui.placing].name}. Slide before lifting to fine-tune.`;
    else if (ui.placing) msg = `Click to build a ${TOWERS[ui.placing].name} (${TOWERS[ui.placing].levels[0].cost}g). Right-click or Esc to stop.`;
    else if (ui.selected && ui.touch) msg = 'Upgrade or sell above. Tap empty ground to deselect.';
    else if (ui.selected) msg = 'U upgrade · S sell · T change targeting · Esc deselect';
    else if (game.state === 'ready') msg = 'Build your maze, then start wave 1. Selling gives a full refund until wave 1 starts.';
    else msg = 'Tip: the dashed line shows the route ground enemies will take.';
    setText(hint, msg);
    hint.classList.toggle('bad', bad);
    refreshStatus();
    refreshMobile();
  }

  // ---- status bar (under the board) --------------------------------------
  const sb = { wave: $('#bWave'), next: $('#bNext'), lives: $('#bLives'), gold: $('#bGold'), score: $('#bScore'), mode: $('#bMode'), sel: $('#bSel') };
  let selSig = '';

  function hoveredTower() {
    if (ui.placing || !ui.mouse) return null;
    const t = game.towerAt(Math.floor(ui.mouse.x / CELL), Math.floor(ui.mouse.y / CELL));
    return t && !t.selling ? t : null;
  }

  function refreshStatus() {
    setText(sb.wave, `${game.wave}/${TOTAL_WAVES}`);
    let next;
    if (game.wave >= TOTAL_WAVES) {
      next = game.state === 'won' ? 'All waves cleared' : `Final wave · ${game.enemies.length} enemies left`;
    } else {
      const n = game.wave + 1, type = WAVES[n - 1], d = ENEMIES[type];
      const when = game.timer === null ? '' : ` · ${Math.ceil(game.timer)}s`;
      next = `${n}: ${d.name} ×${waveCount(type, n)}${d.flying ? ' (air)' : ''}${d.slowImmune ? ' (no slow)' : ''}${when}`;
    }
    setText(sb.next, next);
    setText(sb.lives, String(game.lives));
    sb.lives.parentElement.classList.toggle('low', game.lives <= Math.ceil(game.diff.lives / 4));
    setText(sb.gold, fmt(game.gold));
    setText(sb.score, fmt(game.score));
    setText(sb.mode, ui.paused ? 'Paused' : `${ui.speed}×`);
    sb.mode.parentElement.classList.toggle('warn', ui.paused);

    // What is selected, hovered or about to be built.
    const t = (ui.selected && game.towers.includes(ui.selected)) ? ui.selected : hoveredTower();
    let sig, html, icon = null;
    if (t) {
      const isSel = t === ui.selected;
      const cost = game.upgradeCost(t), sell = game.sellValue(t);
      const short = cost === null ? 0 : Math.max(0, cost - Math.floor(game.gold));
      const L = t.def.levels[t.level], N = t.def.levels[t.level + 1];
      sig = `t${t.id}:${t.level}:${isSel}:${short}:${sell}:${active()}:${t.upg ? upgradeLeft(t) : ''}`;
      icon = [t.type, t.level];
      const name = `<span><b>${t.def.name}</b><span class="lvl">${t.level + 1}/${t.def.levels.length}</span></span>` +
        `<span class="hits hits-${t.def.targets}">${targetLabel[t.def.targets]}</span>`;
      const gain = N ? `<span class="gain">dmg ${fmt(L.dmg)} → ${fmt(N.dmg)}</span>` : '';
      const shortTxt = short ? `<span class="short">need ${short}g</span>` : '';
      if (isSel) {
        const up = t.upg
          ? `<button disabled>Upgrading <b>${upgradeLeft(t)}s</b></button>`
          : cost === null
          ? `<button disabled>Max level</button>`
          : `<button data-sb="up" class="${short ? '' : 'primary'}" ${short || !active() ? 'disabled' : ''}>Upgrade <b>${cost}g</b></button>`;
        html = `<canvas></canvas>${name}${gain}${shortTxt}${up}` +
          `<button data-sb="sell" class="sell" ${active() ? '' : 'disabled'}>Sell <b>+${sell}g</b>${game.wave === 0 ? '<span class="refund-inline"> (full refund)</span>' : ''}</button>` +
          (game.wave === 0 ? `<span class="refund-line muted">Full refund until wave 1</span>` : '');
      } else {
        html = `<canvas></canvas>${name}` +
          (t.upg ? `<span>Upgrading to ${t.level + 2} · ${upgradeLeft(t)}s</span>` : cost === null ? '<span class="muted">Max level</span>' : `<span>Upgrade <span class="cost">${cost}g</span></span>${shortTxt}`) +
          `<span class="muted">Sell +${sell}g${game.wave === 0 ? ' (full refund)' : ''}</span>`;
      }
    } else if (ui.placing) {
      const def = TOWERS[ui.placing], cost = def.levels[0].cost;
      const can = Math.floor(game.gold / cost);
      sig = `p${ui.placing}:${Math.min(can, 99)}:${ui.touch}`;
      icon = [ui.placing, 0];
      html = `<canvas></canvas><b>${def.name}</b><span class="cost">${cost}g</span>` +
        `<span class="hits hits-${def.targets}">${targetLabel[def.targets]}</span>` +
        (can ? `<span class="muted">can buy ${can >= 99 ? '99+' : can}</span>` : `<span class="short">need ${cost - Math.floor(game.gold)}g</span>`) +
        (ui.touch ? `<button data-sb="done">Done</button>` : '');
    } else {
      sig = `none:${ui.touch}`;
      html = ui.touch
        ? `<span class="muted sb-idle">Pick a tower to build · tap a tower to upgrade</span>`
        : `<span class="muted sb-idle"><kbd>1</kbd>–<kbd>6</kbd> build · click a tower to upgrade</span>`;
    }
    if (sig !== selSig) {
      selSig = sig;
      sb.sel.innerHTML = html;
      if (icon) iconCanvas(sb.sel.querySelector('canvas'), icon[0], icon[1], 26);
      const on = (k, fn) => { const b = sb.sel.querySelector(`[data-sb=${k}]`); if (b) b.onclick = fn; };
      on('up', upgradeSel);
      on('sell', sellSel);
      on('done', cancel);
    }
  }

  // ---- phone layouts ------------------------------------------------------
  // ?phone (or ?phone=landscape) previews the phone version in a desktop
  // browser: a phone-sized frame, touch controls and the landscape layout.
  // ?phone=portrait shows the rotate prompt; ?phone=740x360 sets a size.
  function phoneParam() {
    const q = new URLSearchParams(location.search);
    if (!q.has('phone')) return null;
    const v = (q.get('phone') || '').toLowerCase();
    const m = v.match(/^(\d{3,4})x(\d{3,4})$/);
    if (m) return { w: +m[1], h: +m[2] };
    return v === 'portrait' ? { w: 390, h: 844 } : { w: 852, h: 393 };
  }
  // Standard Apple screen sizes in CSS pixels, held sideways.
  const DEVICES = [
    ['iPhone SE', 667, 375],
    ['iPhone 13 mini', 812, 375],
    ['iPhone 12 / 13 / 14', 844, 390],
    ['iPhone 15 / 16', 852, 393],
    ['iPhone 16 Pro', 874, 402],
    ['iPhone 15 Plus / 16 Plus', 932, 430],
    ['iPhone 16 Pro Max', 956, 440],
    ['iPad mini', 1133, 744],
    ['iPad / iPad Air 11"', 1180, 820],
    ['iPad Pro 11"', 1210, 834],
    ['iPad Pro 13"', 1376, 1032],
  ];
  let PHONE = phoneParam();
  let phoneFrame = null, phoneStage = null, phoneNote = null;
  function sizePhoneFrame() {
    const k = Math.min(1, (innerWidth - 40) / PHONE.w, (innerHeight - 80) / PHONE.h);
    phoneStage.style.width = Math.round(PHONE.w * k) + 'px';
    phoneStage.style.height = Math.round(PHONE.h * k) + 'px';
    phoneFrame.style.setProperty('--frame-w', PHONE.w + 'px');
    phoneFrame.style.setProperty('--frame-h', PHONE.h + 'px');
    phoneFrame.style.transform = k < 1 ? `scale(${k})` : '';
    phoneNote.textContent = `${PHONE.w} × ${PHONE.h}${k < 1 ? ` · shown at ${Math.round(k * 100)}%` : ''} · clicks act as taps`;
  }
  function setupPhonePreview() {
    document.documentElement.classList.add('phone-preview');
    const bar = document.createElement('div');
    bar.className = 'phone-bar';
    const known = DEVICES.some(([, w, h]) => w === PHONE.w && h === PHONE.h);
    bar.innerHTML = `<label>Device <select>${
      (known ? '' : `<option value="${PHONE.w}x${PHONE.h}">Custom ${PHONE.w} × ${PHONE.h}</option>`) +
      DEVICES.map(([n, w, h]) => `<option value="${w}x${h}"${w === PHONE.w && h === PHONE.h ? ' selected' : ''}>${n}</option>`).join('')
    }</select></label><span class="phone-note"></span>`;
    phoneNote = bar.querySelector('.phone-note');
    phoneStage = document.createElement('div');
    phoneStage.className = 'phone-stage';
    phoneFrame = document.createElement('div');
    phoneFrame.id = 'phone-frame';
    for (const el of [...document.body.children]) if (el.tagName !== 'SCRIPT') phoneFrame.appendChild(el);
    phoneStage.appendChild(phoneFrame);
    document.body.prepend(bar, phoneStage);
    bar.querySelector('select').addEventListener('change', ev => {
      const [w, h] = ev.target.value.split('x').map(Number);
      PHONE = { w, h };
      history.replaceState(null, '', `${location.pathname}?phone=${w}x${h}`);
      sizePhoneFrame();
      applyLayout();
      if (ui.menuOpen) buildMenu(); // redraw the field previews at the new size
    });
    sizePhoneFrame();
    window.addEventListener('resize', sizePhoneFrame);
  }
  if (PHONE) setupPhonePreview();
  const mq = q => !!(window.matchMedia && matchMedia(q).matches);
  // Phones and tablets held sideways, and any short landscape window, get the
  // compact layout: the board fills the height and one column holds the rest,
  // all without scrolling. Desktop browsers keep the regular layout.
  function applyLayout() {
    const landscape = PHONE ? PHONE.w > PHONE.h
      : mq('(orientation: landscape) and (max-height: 560px)') || mq('(orientation: landscape) and (pointer: coarse)');
    const rotate = PHONE ? PHONE.w <= PHONE.h && PHONE.w <= 700 : mq('(orientation: portrait) and (max-width: 700px) and (pointer: coarse)');
    document.body.classList.toggle('landscape-ui', landscape);
    document.body.classList.toggle('rotate-ui', rotate);
  }

  // ---- phone and tablet layout -----------------------------------------------
  // body.landscape-ui: a top bar, the board and a bottom bar. Tap empty ground
  // for a ring of all six towers; tap a tower for sell and upgrade buttons.
  const mobileUI = () => document.body.classList.contains('landscape-ui');
  const m = {
    gold: $('#mGold'), wave: $('#mWave'), now: $('#mNow'), lives: $('#mLives'), score: $('#mScore'),
    speed: $('#mSpeed'), pause: $('#mPause'), full: $('#mFull'), waves: $('#mWaves'), next: $('#mNext'),
    ring: $('#ringPop'), tower: $('#towerPop'),
  };
  const ICON = {
    pause: '<svg class="solid" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    play: '<svg class="solid" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>',
    full: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    cycle: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5"/></svg>',
    soundOn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/></svg>',
    soundOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
  };
  $('#mSound').onclick = toggleSound;
  $('#mHelp').onclick = () => { closePopups(); openGuide(); };
  m.full.innerHTML = ICON.full;
  m.speed.onclick = cycleSpeed;
  m.pause.onclick = togglePause;
  m.full.onclick = () => toggleFullscreen();
  $('#mMenu').onclick = () => { closePopups(); openMenu(); };
  m.next.onclick = () => { closePopups(); sendWave(); };

  function closePopups() { ui.ring = null; ui.selected = null; }
  // The tap that opens a popup can land on one of its buttons (near an edge the ring
  // shifts under the finger) and the browser then 'clicks' it. Ignore button presses
  // until the popup has been on screen briefly.
  let popOpenedAt = 0;
  const popJustOpened = () => performance.now() - popOpenedAt < 400;

  let ringBtns = {}, ringTags = {};
  function buildRing() {
    m.ring.innerHTML = '';
    ringBtns = {};
    ringTags = {};
    for (const type of TOWER_ORDER) {
      const def = TOWERS[type], cost = def.levels[0].cost;
      const b = document.createElement('button');
      b.className = 'pop-btn';
      b.style.borderColor = def.color;
      b.setAttribute('aria-label', `${def.name}, ${cost} gold, hits ${targetLabel[def.targets].toLowerCase()}`);
      b.innerHTML = `<canvas></canvas><span>${cost}g</span>`;
      iconCanvas(b.querySelector('canvas'), type, 0, 28);
      b.onclick = () => buildFromRing(type);
      m.ring.appendChild(b);
      ringBtns[type] = b;
      if (def.targets !== 'both') { // ground-only / air-only label, placed outside the ring
        const tag = document.createElement('em');
        tag.className = `pop-tag hits-${def.targets}`;
        tag.textContent = targetLabel[def.targets];
        m.ring.appendChild(tag);
        ringTags[type] = tag;
      }
    }
  }
  // A short message just above an open popup (or below it, near the top of
  // the board), where the popup's own buttons can't cover it.
  const noteEl = document.createElement('div');
  noteEl.className = 'pop-note';
  $('#board-wrap').appendChild(noteEl);
  function popNote(popEl, text, color) {
    const wrap = $('#board-wrap').getBoundingClientRect();
    const boxes = [...popEl.children].map(c => c.getBoundingClientRect()).filter(r => r.width);
    if (!boxes.length) return;
    const top = Math.min(...boxes.map(r => r.top)) - wrap.top;
    const bottom = Math.max(...boxes.map(r => r.bottom)) - wrap.top;
    const mid = (Math.min(...boxes.map(r => r.left)) + Math.max(...boxes.map(r => r.right))) / 2 - wrap.left;
    noteEl.textContent = text;
    noteEl.style.color = color;
    const nw = noteEl.offsetWidth || 120, nh = 22;
    const above = top - nh - 4 >= 2;
    noteEl.style.left = `${clamp(mid, nw / 2 + 4, wrap.width - nw / 2 - 4)}px`;
    noteEl.style.top = `${above ? top - nh - 4 : bottom + 4}px`;
    noteEl.classList.remove('show');
    void noteEl.offsetWidth; // restart the animation
    noteEl.classList.add('show');
  }

  function buildFromRing(type) {
    const r = ui.ring;
    if (!r || !active() || popJustOpened()) return;
    const cost = TOWERS[type].levels[0].cost;
    const x = (r.gx + 1) * CELL, y = (r.gy + 1) * CELL;
    if (!game.towerAllowed(type)) { popNote(m.ring, 'Not available in restricted mode', '#fca5a5'); return; }
    if (game.gold < cost) { popNote(m.ring, `Need ${cost - Math.floor(game.gold)}g more`, '#fde047'); return; }
    const res = game.place(type, r.gx, r.gy);
    if (!res.ok) game.floatText(x, y - 14, res.reason, '#fca5a5', 1.1);
    ui.ring = null;
  }

  // A tap on the board in the phone layout.
  function mobileTap(p) {
    if (ui.ring) { ui.ring = null; return; }
    const t = game.towerAt(Math.floor(p.x / CELL), Math.floor(p.y / CELL));
    if (t && t.selling) { ui.selected = null; return; } // on its way out
    if (ui.selected) {
      const was = ui.selected;
      ui.selected = null;
      if (t && t !== was) { ui.selected = t; popOpenedAt = performance.now(); }
      return;
    }
    if (t) { ui.selected = t; popOpenedAt = performance.now(); return; }
    if (!active()) return;
    const { gx, gy } = ghostCell(p);
    const chk = game.checkPlacement('dart', gx, gy); // any tower: only the spot matters here
    if (!chk.ok && !chk.gold) { game.floatText(p.x, p.y - 10, chk.reason, '#fca5a5', 1.1); return; }
    ui.ring = { gx, gy };
    popOpenedAt = performance.now();
  }

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const toScreen = (wx, wy) => [wx / W * canvas.clientWidth, wy / H * canvas.clientHeight];

  function layoutRing() {
    const r = ui.ring;
    m.ring.classList.toggle('hidden', !r);
    if (!r) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const [sx, sy] = toScreen((r.gx + 1) * CELL, (r.gy + 1) * CELL);
    const R = clamp(Math.min(w, h) * 0.2, 54, 70);
    // keep the whole ring on the board, including the Ground only tag (upper right)
    // and the Air only tag (bottom), which sit outside the circles
    const cx = clamp(sx, R + 28, w - Math.max(R + 28, 0.87 * (R + 40) + 46));
    const cy = clamp(sy, R + 28, h - (R + 50));
    TOWER_ORDER.forEach((type, i) => {
      const a = -Math.PI / 2 + i * Math.PI / 3;
      const b = ringBtns[type];
      b.style.left = `${cx + Math.cos(a) * R}px`;
      b.style.top = `${cy + Math.sin(a) * R}px`;
      const tag = ringTags[type];
      if (tag) {
        tag.style.left = `${cx + Math.cos(a) * (R + 40)}px`;
        tag.style.top = `${cy + Math.sin(a) * (R + 36)}px`;
      }
      b.classList.toggle('off', !game.towerAllowed(type) || game.gold < TOWERS[type].levels[0].cost || !active());
    });
  }

  let towerSig = '';
  function layoutTowerPop() {
    let t = ui.selected;
    if (t && !game.towers.includes(t)) t = ui.selected = null;
    m.tower.classList.toggle('hidden', !t);
    ui.popBadge = t && t.upg ? t : null;
    if (!t) { towerSig = ''; return; }
    const cost = game.upgradeCost(t), sell = game.sellValue(t);
    const canUp = !t.upg && cost !== null && game.gold >= cost && active();
    const upLabel = t.upg ? `${upgradeLeft(t)}s` : cost === null ? 'Max' : cost + 'g';
    const modeLabel = (MODES.find(md => md[0] === t.mode) || MODES[0])[1];
    const sig = `${t.id}:${t.level}:${cost}:${canUp}:${sell}:${t.mode}:${upLabel}`;
    if (sig !== towerSig) {
      towerSig = sig;
      m.tower.innerHTML =
        `<button class="pop-btn sell" aria-label="Sell for ${sell} gold">${ICON.x}<span>+${sell}g</span></button>` +
        `<button class="pop-btn up${canUp ? '' : ' off'}${t.upg ? ' busy' : ''}" aria-label="${t.upg ? `Upgrading, ${upLabel} left` : cost === null ? 'Fully upgraded' : `Upgrade for ${cost} gold`}">` +
        `<canvas></canvas><span>${upLabel}</span></button>` +
        `<button class="pop-mode" aria-label="Targeting: ${modeLabel}. Tap to change">${ICON.cycle}<span>Target: <b>${modeLabel}</b></span></button>` +
        (t.upg ? `<i class="pop-badge" aria-hidden="true">\u25B2${t.level + 2}</i>` : '');
      iconCanvas(m.tower.querySelector('canvas'), t.type, Math.min(t.level + 1, t.def.levels.length - 1), 28);
      const [sellBtn, upBtn, modeBtn] = m.tower.querySelectorAll('button');
      sellBtn.onclick = () => { if (!popJustOpened() && active() && game.sell(t)) ui.selected = null; };
      upBtn.onclick = () => {
        if (t.upg || cost === null || !active() || popJustOpened()) return;
        if (!game.upgrade(t)) popNote(m.tower, `Need ${cost - Math.floor(game.gold)}g more`, '#fde047');
      };
      modeBtn.onclick = () => { // First -> Last -> Strong -> Close -> First
        if (popJustOpened()) return;
        const i = MODES.findIndex(md => md[0] === t.mode);
        t.mode = MODES[(i + 1) % MODES.length][0];
      };
    }
    // sell on the left, upgrade on the right; near an edge a button moves above or below
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const [sx, sy] = toScreen(t.x, t.y);
    const d = CELL / W * w + 34;
    const place = (x, y) => {
      if (x < 28 || x > w - 28) { x = sx; y = sy - d - 6 < 28 ? sy + d + 6 : sy - d - 6; }
      return [x, clamp(y, 28, h - 28)];
    };
    const [lx, ly] = place(sx - d, sy), [rx, ry] = place(sx + d, sy);
    const [sellBtn, upBtn, modeBtn] = m.tower.querySelectorAll('button');
    sellBtn.style.left = `${lx}px`; sellBtn.style.top = `${ly}px`;
    upBtn.style.left = `${rx}px`; upBtn.style.top = `${ry}px`;
    // Targeting pill: above the tower if it fits, else below, else beyond whichever
    // button moved off to the side. It never touches the two round buttons.
    const half = CELL / H * h, mw = modeBtn.offsetWidth || 120, mh = 28;
    const circles = [[lx, ly], [rx, ry]];
    const px = clamp(sx, mw / 2 + 4, w - mw / 2 - 4);
    const fits = y => y - mh / 2 >= 2 && y + mh / 2 <= h - 2 && circles.every(([cx, cy]) =>
      Math.hypot(clamp(cx, px - mw / 2, px + mw / 2) - cx, clamp(cy, y - mh / 2, y + mh / 2) - cy) >= 30);
    const gap = Math.max(half, 26) + 20;
    const moved = circles.filter(([, cy]) => Math.abs(cy - sy) > 1).map(([, cy]) => cy);
    const candidates = [sy - gap, sy + gap, ...moved.flatMap(y => [y - 46, y + 46])];
    const py = candidates.find(fits) ?? clamp(sy - gap, mh / 2 + 2, h - mh / 2 - 2);
    modeBtn.style.left = `${px}px`;
    modeBtn.style.top = `${py}px`;
    // upgrade badge: on top of the Target pill, straddling its top edge
    // (its bottom edge if the pill is against the top of the board)
    const badge = m.tower.querySelector('.pop-badge');
    if (badge) {
      badge.style.left = `${px}px`;
      badge.style.top = `${py - mh / 2 - 6 >= 2 ? py - mh / 2 : py + mh / 2}px`;
    }
  }

  function enemyIcon(cv, def, css) {
    const dpr = DPR();
    cv.width = css * dpr; cv.height = css * dpr;
    const ctx = cv.getContext('2d');
    const k = (css * 0.42) / (def.r * (def.flying ? 2.1 : 1.6));
    ctx.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
    const lift = /owl/.test(def.shape) ? def.r * 0.2 : 0; // owls' ear tufts stick up
    drawEnemyShape(ctx, def, css / 2 / k, css / 2 / k + lift, 0, 0.3, 0, def.color);
  }

  let wavesSig = '';
  const WAVE_CHIP_W = 54; // matches .m-wave width in style.css
  function refreshMobile() {
    if (!mobileUI()) { m.ring.classList.add('hidden'); m.tower.classList.add('hidden'); ui.popBadge = null; return; }
    setText(m.gold, fmt(game.gold));
    setText(m.wave, `${game.wave}/${TOTAL_WAVES}`);
    setText(m.lives, String(game.lives));
    m.lives.parentElement.classList.toggle('low', game.lives <= Math.ceil(game.diff.lives / 4));
    setText(m.score, fmt(game.score));
    let now;
    if (game.state === 'won') now = 'All waves cleared';
    else if (game.wave === 0) now = 'Tap the field to build';
    else {
      const left = game.enemies.length + game.spawners.reduce((n, sp) => n + sp.left, 0);
      const d = ENEMIES[WAVES[game.wave - 1]];
      now = left ? `${d.name}${d.flying ? ' (air)' : ''} · ${left} left` : 'Wave cleared';
    }
    setText(m.now, now);
    setText(m.speed, `${ui.speed}×`);
    setHTML($('#mSound'), sfx.muted ? ICON.soundOff : ICON.soundOn);
    $('#mSound').setAttribute('aria-label', sfx.muted ? 'Unmute sound' : 'Mute sound');
    setHTML(m.pause, ui.paused ? ICON.play : ICON.pause);
    m.pause.setAttribute('aria-label', ui.paused ? 'Resume' : 'Pause');
    m.full.classList.toggle('hidden', !fsEnabled || standalone);
    if (game.wave >= TOTAL_WAVES) {
      setHTML(m.next, 'Last wave');
      m.next.disabled = true;
    } else {
      const bonus = game.earlyBonus();
      // fixed slots (see .m-next in style.css) so the button never changes size
      setHTML(m.next, game.state === 'ready' ? 'Start'
        : `Next<span class="nb">${bonus ? `+${bonus}g` : ''}</span><small>${Math.ceil(game.timer || 0)}s</small>`);
      m.next.disabled = !active() || ui.paused;
    }
    const fitN = Math.max(1, Math.floor((m.waves.clientWidth + 4) / (WAVE_CHIP_W + 4)));
    const sig = `${game.map.id}:${game.wave}:${fitN}`;
    if (sig !== wavesSig) {
      wavesSig = sig;
      m.waves.innerHTML = '';
      for (let w = game.wave + 1; w <= Math.min(TOTAL_WAVES, game.wave + fitN); w++) {
        const type = WAVES[w - 1], d = ENEMIES[type], n = waveCount(type, w);
        const el = document.createElement('div');
        el.className = 'm-wave' + (w === game.wave + 1 ? ' now' : '') + (type === 'boss' ? ' boss' : '');
        el.title = `Wave ${w}: ${d.name} ×${n}${d.flying ? ' (air)' : ''}`;
        el.innerHTML = `<canvas></canvas><span><b>${w}</b>×${n}</span>`;
        enemyIcon(el.querySelector('canvas'), d, 30);
        m.waves.appendChild(el);
      }
    }
    layoutRing();
    layoutTowerPop();
  }

  // ---- input --------------------------------------------------------------
  function toWorld(ev) {
    const r = canvas.getBoundingClientRect();
    return { x: (ev.clientX - r.left) / r.width * W, y: (ev.clientY - r.top) / r.height * H };
  }
  function setTouch(on) {
    if (ui.touch === on) return;
    ui.touch = on;
    document.body.classList.toggle('touch', on);
    infoSig = selSig = ''; // rebuild panels with the right wording
  }
  const isTouch = ev => !!PHONE || ev.pointerType === 'touch' || ev.pointerType === 'pen';
  const ghostCell = p => game.snapCell(p.x, p.y);

  // Touch: a tap builds where you tap. While the finger is down the tower
  // shows under it, so you can slide to fine-tune before lifting.
  // Mouse: click builds right away; hovering shows where it will go.
  let touchDown = null;
  canvas.addEventListener('pointermove', ev => {
    if (isTouch(ev)) {
      if (!touchDown) return;
      const p = toWorld(ev);
      if (Math.hypot(p.x - touchDown.x, p.y - touchDown.y) > 6) touchDown.moved = true;
      if (ui.placing) ui.mouse = p;
      return;
    }
    ui.mouse = toWorld(ev);
  });
  canvas.addEventListener('pointerleave', ev => { if (!isTouch(ev)) ui.mouse = null; });
  canvas.addEventListener('pointercancel', () => { touchDown = null; if (ui.touch) ui.mouse = null; });
  canvas.addEventListener('contextmenu', ev => ev.preventDefault());
  canvas.addEventListener('pointerup', ev => {
    if (!touchDown || !game || ui.paused) return;
    const p = toWorld(ev), down = touchDown;
    touchDown = null;
    if (mobileUI()) { if (!down.moved) mobileTap(p); return; }
    ui.mouse = null;
    const t = game.towerAt(Math.floor(p.x / CELL), Math.floor(p.y / CELL));
    if (t && !down.moved) { if (!t.selling) { ui.selected = t; ui.placing = null; } return; }
    if (ui.placing && active()) {
      const { gx, gy } = ghostCell(p);
      const res = game.place(ui.placing, gx, gy);
      if (!res.ok) game.floatText(p.x, p.y - 10, res.reason, res.gold ? '#fde047' : '#fca5a5', 1.1);
      return;
    }
    if (!down.moved) ui.selected = null;
  });
  canvas.addEventListener('pointerdown', ev => {
    if (!game || ui.paused) return;
    setTouch(isTouch(ev));
    const p = toWorld(ev);
    if (ui.touch || mobileUI()) {
      if (!ui.touch && ev.button !== 0) return;
      touchDown = { x: p.x, y: p.y, moved: false };
      if (ui.placing && !mobileUI()) ui.mouse = p;
      return;
    }
    ui.mouse = p;
    if (ev.button === 2) { cancel(); return; }
    if (ev.button !== 0) return;
    const t = game.towerAt(Math.floor(p.x / CELL), Math.floor(p.y / CELL));
    if (t) { if (!t.selling) { ui.selected = t; ui.placing = null; } return; }
    if (ui.placing && active()) {
      const { gx, gy } = ghostCell(p);
      const res = game.place(ui.placing, gx, gy);
      if (!res.ok) game.floatText(p.x, p.y - 10, res.reason, res.gold ? '#fde047' : '#fca5a5', 1.1);
      return;
    }
    ui.selected = null;
  });

  window.addEventListener('keydown', ev => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ui.guideOpen) {
      if (ev.key === 'Escape' || ev.key === 'Enter' || ev.key.toLowerCase() === 'h') { ev.preventDefault(); closeGuide(); }
      return;
    }
    if (ev.key.toLowerCase() === 'm') { toggleSound(); return; }
    if (ev.key.toLowerCase() === 'h' || ev.key === '?') { openGuide(); return; }
    if (ui.menuOpen) {
      if (ev.key === 'Enter') $('#btnStart').click();
      else if (ev.key === 'Escape' && game && active()) closeMenu();
      return;
    }
    if (!game) return;
    const k = ev.key.toLowerCase();
    if (k >= '1' && k <= '6') togglePlacing(TOWER_ORDER[+k - 1]);
    else if (k === ' ') { ev.preventDefault(); sendWave(); }
    else if (k === 'p') togglePause();
    else if (k === 'f') cycleSpeed();
    else if (k === 'u') upgradeSel();
    else if (k === 's' || k === 'delete' || k === 'backspace') { ev.preventDefault(); sellSel(); }
    else if (k === 't') cycleMode();
    else if (k === 'escape') cancel();
  });

  // ---- loop ---------------------------------------------------------------
  const STEP = 1 / 60;
  let last = performance.now(), acc = 0, anim = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const running = game && !ui.paused && !ui.menuOpen && !ui.guideOpen;
    if (running) {
      anim += dt;
      acc += dt * ui.speed;
      let n = 0;
      while (acc >= STEP && n < 12) { game.update(STEP); acc -= STEP; n++; }
      if (n >= 12) acc = 0;
    }
    ui.ghost = renderer.draw(game, ui, anim);
    refreshUI();
    requestAnimationFrame(frame);
  }

  // expose for debugging in the console
  window.owldefense = {
    get game() { return game; },
    ui,
    redraw() { ui.ghost = renderer.draw(game, ui, anim); refreshUI(); }, // draw one frame now (testing)
  };

  setTouch(!!PHONE || !!(window.matchMedia && matchMedia('(hover: none) and (pointer: coarse)').matches));
  applyLayout();
  window.addEventListener('resize', applyLayout);
  refreshFullscreenButtons();
  // iPhone (or an iPhone-sized ?phone preview) outside a Home Screen app: show the tip
  $('#homeTip').classList.toggle('hidden', standalone || !(isIPhone || (PHONE && PHONE.h <= 560)));
  openMenu();
  requestAnimationFrame(frame);
})();
