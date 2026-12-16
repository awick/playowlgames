/* Talkie: a game that is all cutscene. An owl tells you a story; you score by listening,
   nodding when asked, not interrupting, waiting out its naps and remembering the details. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  // the ? in the shared header shows the list screen's How to play in a popup (og.js reads this template)
  { const how = $('.how'), t = document.createElement('template'); t.id = 'ogHelp';
    if (how) { t.innerHTML = how.innerHTML.replace('<h2>How to play</h2>', '<h2>How to play Talkie</h2>'); document.body.appendChild(t); } }
  const TELLERS = window.TALKIE_TELLERS, STORIES = window.TALKIE_STORIES;
  const SAVE_KEY = 'talkie.v1', MUTE_KEY = 'talkie.muted';

  const CPS = 32;          // letters a second
  const PTS = 10;          // points a second of listening, before the multiplier
  const MAX_MULT = 5;
  const NOD_PTS = 25, DOZE_PTS = 100, QUIZ_PTS = 100, FAKE_PTS = 150;   // each times the multiplier
  const PUNCT_PAUSE = { ',': 0.16, ';': 0.2, ':': 0.2, '.': 0.32, '!': 0.32, '?': 0.32 };

  const INTERRUPTED = [
    'Ahem. I\'m TALKING.', 'Young one. Manners.', 'Do you mind? Now I have to start that again.',
    'Was I finished? I was not finished.', 'Excuse me. As I was saying...', 'Interrupting! In my day we waited.',
  ];
  const MISSED = ['Hello? Are you listening?', 'I asked you a question.', 'Still with me? Hm.', 'Nod if you can hear me. Honestly.'];
  const WOKEN = [
    'WHA— who\'s there?! Oh. You. Now I\'ve lost my place. From the top of that bit.',
    'Hrmph! I was resting my eyes. Where was I? I\'ll start that part again.',
  ];
  const WAKE = ['Hm? Oh! I\'m awake. Where was I...', '...snrk. I was resting my eyes. They\'re old eyes. Anyway.', 'Mm? Yes. Yes. Where was I.'];
  const AWAY = ['Were you just... on your phone?', 'Where did you go? I was in the middle of something.'];
  const NOT_OVER = ['Did you think that was the end? It was NOT the end.', 'I wasn\'t FINISHED. Honestly. Again.', 'Sit DOWN. I\'m not done.'];
  const RIGHT = ['Correct!', 'Very good.', 'You WERE listening.', 'Splendid.'];

  /* ---------------- save ---------------- */
  let S = { best: {}, stars: {} };
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (d && d.best) S = { best: d.best || {}, stars: d.stars || {}, finale: !!d.finale };
  } catch (e) { /* storage blocked */ }
  function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* blocked */ } }

  /* ---------------- sound ---------------- */
  const sfx = (() => {
    let ac = null, master = null, muted = false, noise = null;
    try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* blocked */ }
    function audio() {
      if (ac) { if (ac.state === 'suspended') ac.resume(); return ac; }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        ac = new AC();
        master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);
        noise = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      } catch (e) { ac = null; }
      return ac;
    }
    function tone(freq, vol, len, when = 0, to, type = 'sine') {
      if (muted || !audio()) return;
      const t = ac.currentTime + when;
      const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + len + 0.05);
    }
    // a short burst of filtered noise, its filter swept from f0 to f1
    function hiss(f0, f1, vol, len, when = 0) {
      if (muted || !audio()) return;
      const t = ac.currentTime + when;
      const src = ac.createBufferSource(); src.buffer = noise;
      const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3;
      f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + len);
      const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
      src.connect(f); f.connect(g); g.connect(master); src.start(t); src.stop(t + len + 0.02);
    }

    /* Background music: soft pads, a bass note and a harp-like pluck on every beat, going
       round I-vi-IV-V in C. swell(sec) builds to a big finish sec seconds from now (IV then V,
       climbing eighth notes, opening filter, a timpani roll, then a full C chord and a cymbal),
       which is how an ending sounds, real or not. resume() goes back to the quiet loop. */
    const music = (() => {
      const BEAT = 60 / 66, BASE = 0.4, PEAK = 1.1;
      const PROG = [[36, [60, 64, 67]], [33, [57, 60, 64]], [41, [57, 60, 65]], [43, [55, 59, 62]]];
      const hz = m => 440 * Math.pow(2, (m - 69) / 12);
      let bus = null, lp = null, mode = 'off', next = 0, beat = 0, live = [], paused = false;
      function ready() {
        if (muted || !audio()) return false;
        if (!bus) {
          bus = ac.createGain(); bus.gain.value = 0;
          lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
          bus.connect(lp); lp.connect(master);
        }
        return true;
      }
      function keep(node, end) { live.push({ node, end }); }
      function note(freq, t, len, vol, type = 'triangle', attack = 0.5) {
        const o = ac.createOscillator(); o.type = type; o.frequency.value = freq;
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack);
        g.gain.setValueAtTime(vol, t + Math.max(attack, len - 0.6));
        g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.8);
        o.connect(g); g.connect(bus); o.start(t); o.stop(t + len + 0.9);
        keep(o, t + len + 0.9);
      }
      function pluck(freq, t, vol) {
        const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
        const o2 = ac.createOscillator(); o2.type = 'triangle'; o2.frequency.value = freq * 2;
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
        const g2 = ac.createGain(); g2.gain.value = 0.25;
        o.connect(g); o2.connect(g2); g2.connect(g); g.connect(bus);
        o.start(t); o2.start(t); o.stop(t + 1.4); o2.stop(t + 1.4);
        keep(o, t + 1.4); keep(o2, t + 1.4);
      }
      function noiseHit(type, freq, vol, t, len) {
        const src = ac.createBufferSource(); src.buffer = noise; src.loop = true;
        const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq;
        const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        src.connect(f); f.connect(g); g.connect(bus); src.start(t); src.stop(t + len + 0.05);
        keep(src, t + len + 0.05);
      }
      // the quiet loop, scheduled a little ahead
      function tick() {
        if (mode !== 'calm' || paused || !ready()) return;
        const now = ac.currentTime;
        live = live.filter(l => l.end > now);
        if (next < now) next = now + 0.05;
        while (next < now + 0.5) {
          const [bass, chord] = PROG[Math.floor(beat / 4) % 4];
          if (beat % 4 === 0) {
            chord.forEach(n => note(hz(n), next, BEAT * 4, 0.03));
            note(hz(bass), next, BEAT * 4, 0.05, 'sine', 0.3);
          }
          pluck(hz(chord[[0, 1, 2, 1][beat % 4]] + 12), next, 0.03);
          next += BEAT; beat++;
        }
      }
      setInterval(tick, 120);
      function level(v, sec) {
        if (!bus) return;
        const t = ac.currentTime;
        bus.gain.cancelScheduledValues(t); bus.gain.setValueAtTime(bus.gain.value, t);
        bus.gain.linearRampToValueAtTime(v, t + sec);
      }
      function brightness(f, sec) {
        if (!lp) return;
        const t = ac.currentTime;
        lp.frequency.cancelScheduledValues(t); lp.frequency.setValueAtTime(lp.frequency.value, t);
        lp.frequency.exponentialRampToValueAtTime(f, t + sec);
      }
      function silence() {   // cut everything already scheduled
        if (!ac) return;
        const t = ac.currentTime;
        for (const l of live) { try { l.node.stop(t + 0.05); } catch (e) { /* already stopped */ } }
        live = [];
      }
      return {
        get mode() { return mode; },
        start() {
          mode = 'calm'; beat = 0; paused = false;
          if (!ready()) return;
          silence(); next = ac.currentTime + 0.2;
          brightness(1100, 0.3); level(BASE, 2.5); tick();
        },
        swell(sec) {
          if (mode === 'off') return;
          mode = 'swell';
          if (!ready()) return;
          sec = Math.max(1.5, sec);
          const t0 = ac.currentTime, top = t0 + sec;
          silence();
          level(PEAK, sec); brightness(3400, sec);
          // IV for the first half, V for the second, with eighth notes climbing
          const half = t0 + sec / 2;
          PROG[2][1].forEach(n => note(hz(n), t0, sec / 2, 0.035, 'triangle', 0.4));
          note(hz(PROG[2][0]), t0, sec / 2, 0.06, 'sine', 0.3);
          PROG[3][1].forEach(n => note(hz(n), half, sec / 2, 0.04, 'sawtooth', 0.3));
          note(hz(PROG[3][0]), half, sec / 2, 0.07, 'sine', 0.3);
          const steps = Math.floor(sec / (BEAT / 2));
          for (let i = 0; i < steps; i++) {
            const t = top - (steps - i) * BEAT / 2, chord = t < half ? PROG[2][1] : PROG[3][1];
            pluck(hz(chord[i % 3] + 12 + 12 * Math.floor(i / 3 % 2)), t, 0.03 + 0.04 * i / steps);
          }
          // timpani roll into the top
          for (let t = Math.max(t0, top - 1.6); t < top - 0.03; t += 0.06) noiseHit('lowpass', 170, 0.06 + 0.22 * (1 - (top - t) / 1.6), t, 0.12);
          // the big finish: a full C chord, a low drum and a cymbal
          [48, 55, 60, 64, 67, 72, 76].forEach(n => { note(hz(n), top, 3.2, 0.024, 'sawtooth', 0.04); note(hz(n), top, 3.2, 0.03, 'triangle', 0.04); });
          note(hz(36), top, 3.2, 0.09, 'sine', 0.03);
          noiseHit('lowpass', 120, 0.45, top, 1.2);
          noiseHit('highpass', 5500, 0.22, top, 2.8);
          mode = 'hold';
        },
        resume() {
          if (mode === 'off') return;
          mode = 'calm'; beat = 0;
          if (!ready()) return;
          level(BASE, 1.2); brightness(1100, 1.2);
          next = ac.currentTime + 1.0;
        },
        cancel() {            // an interrupted swell: stop it dead, then back to the loop
          if (mode === 'off') return;
          silence();
          if (bus) { level(BASE * 0.6, 0.05); }
          this.resume();
        },
        stop() {
          mode = 'off';
          if (!bus) return;
          level(0, 1.2);
          const t = ac.currentTime;
          setTimeout(() => { if (mode === 'off') silence(); }, 1300);
          return t;
        },
        pause(p) {             // page hidden: hush; shown again: carry on
          paused = p;
          if (!bus) return;
          if (p) { silence(); level(0, 0.2); }
          else if (mode !== 'off') { level(BASE, 0.8); next = ac.currentTime + 0.3; }
        },
        mute(m) { if (bus) { if (m) { silence(); bus.gain.cancelScheduledValues(ac.currentTime); bus.gain.value = 0; } else if (mode !== 'off') { level(BASE, 0.8); next = ac.currentTime + 0.2; } } },
      };
    })();

    return {
      music,
      // one syllable of owl babble: a soft buzzy blip near the teller's pitch
      babble(base) {
        if (muted || !audio()) return;
        const t = ac.currentTime, f0 = base * (0.85 + Math.random() * 0.45);
        const o = ac.createOscillator(); o.type = 'square';
        o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * (0.9 + Math.random() * 0.2), t + 0.07);
        const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = base * 5;
        const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
        o.connect(lp); lp.connect(g); g.connect(master); o.start(t); o.stop(t + 0.1);
      },
      nod(m) { tone(440 * Math.pow(2, (m - 1) / 6), 0.14, 0.14); tone(660 * Math.pow(2, (m - 1) / 6), 0.12, 0.2, 0.08); },
      scratch() { hiss(3200, 500, 0.5, 0.22); hiss(900, 2600, 0.35, 0.16, 0.2); tone(180, 0.12, 0.3, 0.05, 120, 'sawtooth'); },
      huh() { tone(300, 0.12, 0.25, 0, 420); },
      snore() { tone(95, 0.09, 1.1, 0, 75, 'sawtooth'); hiss(400, 250, 0.08, 1.0); },
      startle() { tone(500, 0.15, 0.12, 0, 900); hiss(2500, 1500, 0.2, 0.1); },
      yawn() { tone(330, 0.1, 0.7, 0, 200); },
      patient() { [0, 4, 7, 12].forEach((s, i) => tone(523 * Math.pow(2, s / 12), 0.1, 0.25, i * 0.07)); },
      pick() { tone(600, 0.1, 0.1); },
      slide() { hiss(1800, 900, 0.18, 0.08); tone(420, 0.05, 0.06); },
      twang() { tone(220, 0.16, 0.25, 0, 150, 'triangle'); hiss(3000, 1200, 0.12, 0.12); },
      thud(pts) {
        if (!pts) { hiss(900, 300, 0.15, 0.25, 0.02); return; }
        tone(140, 0.25, 0.12, 0, 90); hiss(1200, 400, 0.25, 0.08);
        if (pts >= BULL) [0, 4, 7, 12].forEach((k, i) => tone(660 * Math.pow(2, k / 12), 0.1, 0.25, 0.08 + i * 0.06));
        else if (pts >= 90) tone(880, 0.08, 0.2, 0.06);
      },
      right() { tone(523, 0.12, 0.15); tone(784, 0.12, 0.3, 0.1); },
      wrong() { tone(220, 0.12, 0.2, 0, 180); tone(180, 0.12, 0.3, 0.15, 150); },
      star(i) { tone(660 * Math.pow(2, i * 4 / 12), 0.13, 0.35); },
      hoot() { tone(420, 0.18, 0.35, 0, 360); tone(400, 0.2, 0.6, 0.45, 320); },
      get muted() { return muted; },
      setMuted(m) { muted = m; music.mute(m); try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) { /* blocked */ } },
      unlock() { if (!muted) audio(); },
    };
  })();
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => sfx.unlock(), { capture: true, once: true });
  function updateMute() { document.body.classList.toggle('muted', sfx.muted); }
  document.querySelectorAll('.mute').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation(); sfx.setMuted(!sfx.muted); updateMute(); if (!sfx.muted) sfx.unlock();
  }));
  updateMute();

  /* ---------------- drawing ---------------- */
  let uid = 0;
  // an owl facing us, in a 200 x 222 box, sitting with its feet at the bottom
  function owlSVG(T, cls = '') {
    const id = 'o' + (++uid);
    const eye = (cx, side) => `
      <clipPath id="${id}${side}"><circle cx="${cx}" cy="92" r="22"/></clipPath>
      <circle cx="${cx}" cy="92" r="22" fill="#fffdf6"/>
      <g clip-path="url(#${id}${side})">
        <g class="pupil"><circle cx="${cx}" cy="94" r="11.5" fill="#1d1a22"/><circle cx="${cx + 4}" cy="89" r="4" fill="#fff"/></g>
        <g class="blinker"><rect class="lid" x="${cx - 26}" y="22" width="52" height="48" fill="${T.face}"/></g>
        <rect class="lidLow" x="${cx - 26}" y="114" width="52" height="40" fill="${T.face}"/>
      </g>
      <circle cx="${cx}" cy="92" r="22" fill="none" stroke="${T.mark}" stroke-width="2.5"/>`;
    const face = T.heart
      ? `<path d="M100 150 C60 128 34 104 36 76 C38 52 64 44 84 52 C92 55 97 60 100 66 C103 60 108 55 116 52 C136 44 162 52 164 76 C166 104 140 128 100 150 Z" fill="${T.face}" stroke="${T.mark}" stroke-width="3"/>`
      : `<circle cx="68" cy="92" r="34" fill="${T.face}"/><circle cx="132" cy="92" r="34" fill="${T.face}"/>`;
    const brows = T.bushy
      ? `<path class="browL" d="M44 62 Q58 50 86 60" fill="none" stroke="${T.brow}" stroke-width="10" stroke-linecap="round"/>
         <path class="browR" d="M156 62 Q142 50 114 60" fill="none" stroke="${T.brow}" stroke-width="10" stroke-linecap="round"/>`
      : `<path class="browL" d="M50 62 Q64 55 84 60" fill="none" stroke="${T.brow}" stroke-width="5" stroke-linecap="round"/>
         <path class="browR" d="M150 62 Q136 55 116 60" fill="none" stroke="${T.brow}" stroke-width="5" stroke-linecap="round"/>`;
    let marks = '';
    for (const [x, y] of [[84, 140], [100, 134], [116, 140], [76, 160], [92, 156], [108, 156], [124, 160], [86, 178], [100, 174], [114, 178]]) {
      marks += `<path d="M${x - 5} ${y - 3} L${x} ${y + 3} L${x + 5} ${y - 3}" fill="none" stroke="${T.mark}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    const extras = [];
    if (T.shawl) extras.push(`<path d="M22 118 Q100 186 178 118 L184 160 Q100 232 16 160 Z" fill="${T.shawl}"/><path d="M40 150 Q100 200 160 150" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="3" stroke-dasharray="2 7" stroke-linecap="round"/>`);
    if (T.bowtie) extras.push(`<path d="M100 134 L80 124 L80 146 Z M100 134 L120 124 L120 146 Z" fill="${T.bowtie}"/><circle cx="100" cy="134" r="5" fill="${T.bowtie}" stroke="rgba(0,0,0,.25)"/>`);
    const top = [];
    if (T.glasses) top.push(`<g fill="rgba(255,255,255,.12)" stroke="#2b2420" stroke-width="4"><circle cx="68" cy="92" r="27"/><circle cx="132" cy="92" r="27"/></g><path d="M95 90 Q100 84 105 90" fill="none" stroke="#2b2420" stroke-width="4"/>`);
    if (T.monocle) top.push(`<circle cx="132" cy="92" r="27" fill="rgba(255,255,255,.12)" stroke="#d4a017" stroke-width="4"/><path d="M156 104 Q170 140 150 176" fill="none" stroke="#d4a017" stroke-width="2"/>`);
    if (T.cap) top.push(`<path d="M100 6 L176 28 L100 50 L24 28 Z" fill="#23232b"/><path d="M62 38 L62 54 Q100 66 138 54 L138 38 L100 50 Z" fill="#2f2f39"/><path d="M100 28 L160 34 L160 66" fill="none" stroke="#e0b43a" stroke-width="3"/><circle cx="160" cy="70" r="6" fill="#e0b43a"/>`);
    if (T.flower) top.push(`<g transform="translate(44 40)">${[0, 72, 144, 216, 288].map(a => `<circle cx="${Math.cos(a * Math.PI / 180) * 9}" cy="${Math.sin(a * Math.PI / 180) * 9}" r="8" fill="${T.flower}"/>`).join('')}<circle r="6" fill="#fde047"/></g>`);
    return `<g class="owl ${cls}">
      <g class="bob">
        <path d="M60 210 l-6 10 M70 212 l0 10 M80 210 l6 10 M120 210 l-6 10 M130 212 l0 10 M140 210 l6 10" stroke="#d98c2b" stroke-width="5" stroke-linecap="round"/>
        <ellipse cx="34" cy="146" rx="24" ry="58" fill="${T.wing}"/>
        <ellipse cx="166" cy="146" rx="24" ry="58" fill="${T.wing}"/>
        <ellipse cx="100" cy="132" rx="76" ry="84" fill="${T.body}"/>
        <ellipse cx="100" cy="160" rx="48" ry="50" fill="${T.belly}"/>
        ${marks}
        ${extras.join('')}
        <g class="head">
          <path d="M40 58 L30 10 L78 40 Z M160 58 L170 10 L122 40 Z" fill="${T.wing}"/>
          ${face}
          ${eye(68, 'l')}${eye(132, 'r')}
          ${brows}
          <path class="mouthIn" d="" fill="#4a161a"/>
          <path class="beakLow" d="M90 114 L110 114 L100 134 Z" fill="#c9741f"/>
          <path d="M87 104 Q100 100 113 104 L100 128 Z" fill="#f2a33a"/>
          ${top.join('')}
        </g>
      </g>
    </g>`;
  }
  // the listener: a small owl seen from behind, in the near corner
  function owletSVG() {
    return `<g class="owlet">
      <ellipse cx="60" cy="96" rx="52" ry="58" fill="#5b3f2a"/>
      <path d="M20 80 Q14 120 30 150 M100 80 Q106 120 90 150" fill="none" stroke="#45301f" stroke-width="5" stroke-linecap="round"/>
      <g class="ohead">
        <circle cx="60" cy="40" r="38" fill="#6b4a32"/>
        <path d="M28 28 L22 -4 L48 14 Z M92 28 L98 -4 L72 14 Z" fill="#6b4a32"/>
        <path d="M40 30 q20 -10 40 0 M36 46 q24 -10 48 0 M42 62 q18 -8 36 0" fill="none" stroke="#7d5a3f" stroke-width="3" stroke-linecap="round"/>
      </g>
    </g>`;
  }

  function buildScene(T, cast) {
    jaw = 0; jawHold = 0; jawDrawn = -1;
    let stars = '';
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 140; i++) {
      const x = -700 + rnd() * 1800, y = -520 + rnd() * 880, r = 0.6 + rnd() * 1.6;
      stars += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#fff" opacity="${(0.3 + rnd() * 0.6).toFixed(2)}"/>`;
    }
    $('#sky').innerHTML = `
      <defs><radialGradient id="moonGlow"><stop offset="0" stop-color="#fff6c8" stop-opacity=".55"/><stop offset="1" stop-color="#fff6c8" stop-opacity="0"/></radialGradient></defs>
      ${stars}
      <circle cx="305" cy="78" r="80" fill="url(#moonGlow)"/>
      <circle cx="305" cy="78" r="28" fill="#fdf4cf"/>
      <circle cx="296" cy="70" r="5" fill="#ece0ae"/><circle cx="313" cy="88" r="6" fill="#ece0ae"/>
      <g id="moonClock" class="clock" transform="translate(305 78)">${clockSVG(false)}</g>
      <path d="M-2000 404 Q200 388 2400 410 L2400 424 Q200 404 -2000 420 Z" fill="#4a3220"/>
      <path d="M-2000 404 Q200 388 2400 410" fill="none" stroke="#5e4129" stroke-width="3"/>
      <path d="M262 398 q30 -30 70 -36 q-30 18 -40 38 Z" fill="#3f6b3a"/>
      ${cast ? castSVG() : `<g id="theOwl">${owlSVG(T)}</g>`}
      <g class="zzz" id="zzz" transform="translate(270 190)"><text>z</text><text>z</text><text>Z</text></g>
      <g transform="${cast ? 'translate(158 414) scale(.7)' : 'translate(30 356)'}">${owletSVG()}</g>`;
  }
  // the finale: all three owls on the branch, with glowworms drifting up
  function castSVG() {
    const at = { petunia: [44, 290, 0.5], hoot: [144, 276, 0.56], prof: [252, 290, 0.5] };
    let flies = '';
    for (let i = 0; i < 16; i++) {
      flies += `<circle class="fly" cx="${(50 + (i * 83) % 300)}" cy="${380 - (i * 37) % 60}" r="${2 + (i % 3)}" style="animation-delay:${(i * 0.7) % 6}s;animation-duration:${5 + (i % 4)}s"/>`;
    }
    return `<g class="flies">${flies}</g>` + Object.entries(at).map(([who, [x, y, k]]) =>
      `<g transform="translate(${x} ${y}) scale(${k})"><g data-who="${who}">${owlSVG(TELLERS[who])}</g></g>`).join('');
  }
  const owl = () => $('#theOwl .owl');
  const owlet = () => $('#sky .owlet');
  function owlState(cls, on) { const o = owl(); if (o) o.classList.toggle(cls, on); }
  function flash(el, cls, ms) {
    if (!el) return;
    el.classList.remove(cls); void el.getBoundingClientRect(); el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), ms);
  }

  function floatText(text, sub, where, bad) {
    const el = document.createElement('div');
    el.className = 'float' + (bad ? ' bad' : '');
    el.innerHTML = text + (sub ? `<small>${sub}</small>` : '');
    const scene = $('#scene').getBoundingClientRect();
    el.style.left = (where === 'owlet' ? Math.min(scene.width * 0.28, 140) : scene.width / 2) + 'px';
    el.style.top = (where === 'owlet' ? scene.height * 0.62 : scene.height * 0.18) + 'px';
    $('#floats').appendChild(el);
    setTimeout(() => el.remove(), 1400);
  }

  /* ---------------- scoring helpers ---------------- */
  const lineTime = t => t.length / CPS + [...t.slice(0, -1)].reduce((a, c) => a + (PUNCT_PAUSE[c] || 0), 0);
  const holdFor = t => 0.75 + t.length * 0.012;
  // the score of a perfect run, for the star thresholds: nod at once, wait out every nap,
  // take the longer branch at every tangent and answer every question right
  function perfect(st) {
    function walk(steps, mult, flags) {
      let pts = 0;
      for (let i = 0; i < steps.length; i++) {
        let s = steps[i];
        if (typeof s === 'string') s = { t: s };
        if (s.para) continue;
        if (s.doze) { pts += PTS * mult * (s.doze + lineTime(WAKE[0]) + 0.8) + DOZE_PTS * mult; continue; }
        if (s.fakeEnd) { pts += PTS * mult * (lineTime(s.t) + s.fakeEnd) + FAKE_PTS * mult; continue; }
        if (s.play) {   // the talk, plus a good game: arrows in the red ring, the puzzle solved
          pts += PTS * mult * (s.lines.reduce((a, l) => a + lineTime(l) + holdFor(l), 0) + 0.8);
          pts += (s.play === 'archery' ? s.arrows * RINGS[1][1] : PUZZLE_PTS) * mult;
          pts += PTS * mult * (lineTime(s.play === 'archery' ? 'Fine shooting, owlet. Fine shooting. Where was I?' : 'There! Good as new. Now, where was I?') + 0.7);
          continue;
        }
        if (s.choice) {
          let best = null;
          s.then.forEach((br, k) => {
            const f = new Set(flags); if (s.flag && s.flag[k]) f.add(s.flag[k]);
            const r = walk(br.concat(steps.slice(i + 1)), mult, f);
            if (!best || r.pts > best.pts) best = r;
          });
          return { pts: pts + best.pts, mult: best.mult, flags: best.flags };
        }
        if (s.nod) {
          pts += PTS * mult * (lineTime(s.t) + 0.35);
          mult = Math.min(MAX_MULT, mult + 1);
          pts += NOD_PTS * mult + PTS * mult * 0.6;
        } else pts += PTS * mult * (lineTime(s.t) + (s.pause || holdFor(s.t)));
      }
      return { pts, mult, flags };
    }
    const r = walk(st.steps, 1, new Set());
    const qs = st.quiz.filter(q => !q.if || r.flags.has(q.if)).length;
    const enc = st.encore ? st.encore.arrows * RINGS[1][1] * r.mult : 0;   // the encore: every arrow in the red
    return Math.round(r.pts + qs * QUIZ_PTS * r.mult + enc);
  }
  function starsFor(st, score, skipped) {
    if (skipped) return 0;
    const p = perfect(st);
    return score >= p * 0.85 ? 3 : score >= p * 0.6 ? 2 : 1;
  }
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const cap = t => t[0].toUpperCase() + t.slice(1);
  // put this telling's picks into a line: {cat} as picked, {Cat} capitalized
  function fill(text) {
    if (typeof text !== 'string' || !R || !R.picks || text.indexOf('{') < 0) return text;
    return text.replace(/\{(\w+)\}/g, (m, k) => {
      const v = R.picks[k.toLowerCase()];
      return v === undefined ? m : k[0] === k[0].toUpperCase() ? cap(v) : v;
    });
  }
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  /* ---------------- the list ---------------- */
  function starHTML(n) { return [0, 1, 2].map(i => `<i class="${i < n ? 'on' : ''}">★</i>`).join(''); }
  function showList() {
    R = null;
    clearPlay();
    sfx.music.stop();
    ending(false);
    $('#story').classList.add('hidden');
    $('#list').classList.remove('hidden');
    $('#heroOwl').innerHTML = owlSVG(TELLERS.hoot);
    let total = 0;
    $('#chapters').innerHTML = STORIES.map((st, i) => {
      const stars = S.stars[st.id] || 0; total += stars;
      const open = i === 0 || (S.stars[STORIES[i - 1].id] || 0) > 0;
      const T = TELLERS[st.teller];
      return `<button class="chapter" data-i="${i}" ${open ? '' : 'disabled'}>
        <svg viewBox="0 0 200 222" aria-hidden="true">${owlSVG(T)}</svg>
        <div>
          <div class="num">Story ${i + 1} · ${T.name}</div>
          <h3>${st.title}</h3>
          <p>${open ? st.blurb : 'Finish the story before this one to hear it.'}</p>
          ${open ? `<div class="meta"><span class="stars">${starHTML(stars)}</span>${S.best[st.id] ? `<span>best ${S.best[st.id].toLocaleString()}</span>` : ''}</div>` : ''}
        </div>
      </button>`;
    }).join('');
    const done = allDone();
    $('#chapters').insertAdjacentHTML('beforeend', `<button class="chapter finaleCard" id="finaleCard" ${done ? '' : 'disabled'}>
        <svg viewBox="0 0 300 222" aria-hidden="true"><g transform="translate(0 40) scale(.6)">${owlSVG(TELLERS.petunia)}</g><g transform="translate(180 40) scale(.6)">${owlSVG(TELLERS.prof)}</g><g transform="translate(75 0) scale(.75)">${owlSVG(TELLERS.hoot)}</g></svg>
        <div>
          <div class="num">The finale · Everyone</div>
          <h3>${done ? 'All Together Now' : '???'}</h3>
          <p>${done ? (S.finale ? 'All three owls at once, and your certificate.' : 'All three owls at once. You\'ve earned it.') : 'Finish all five stories.'}</p>
        </div>
      </button>`);
    $('#starTotal').textContent = total;
    document.querySelectorAll('.chapter[data-i]').forEach(b => b.addEventListener('click', () => startStory(+b.dataset.i)));
    $('#finaleCard').addEventListener('click', startFinale);
  }

  /* ---------------- a story ---------------- */
  let R = null;
  const lineEl = $('#line'), box = $('#box'), opts = $('#opts'), nodEl = $('#nod');

  function startStory(i) {
    const st = STORIES[i], T = TELLERS[st.teller];
    R = {
      i, st, T, queue: st.steps.slice(), cur: -1, maxCur: -1, fresh: false, taken: new Set(),
      mult: 1, score: 0, pts: { listen: 0, nod: 0, doze: 0, fake: 0, archery: 0, puzzle: 0, quiz: 0 }, fakes: 0, play: null,
      nods: 0, nodAsked: 0, interrupts: 0, dozes: 0, wakes: 0, right: 0,
      flags: new Set(), mode: 'idle', t: 0, then: null, quizzing: false, skipped: false,
      text: '', at: 0, wait: 0, letters: 0, hiddenAt: 0,
      picks: Object.fromEntries(Object.entries(st.picks || {}).map(([k, list]) => [k, pick(list)])),
    };
    clearPlay(); ending(false);
    $('#story').classList.remove('finale');
    $('#list').classList.add('hidden');
    $('#story').classList.remove('hidden');
    $('#results').classList.add('hidden');
    $('#btnSkip').classList.remove('hidden');
    buildScene(T);
    $('#who').textContent = T.name;
    box.style.setProperty('--teller', T.body);
    box.className = 'box';
    lineEl.textContent = '';
    opts.classList.add('hidden');
    nodEl.classList.add('hidden');
    updateHud();
    last = performance.now();
    sfx.music.start();
    wait(0.8, 'beat', next);
  }

  function updateHud() {
    if (!R) return;
    $('#score').textContent = Math.floor(R.score).toLocaleString();
    const m = $('#mult');
    m.textContent = '×' + R.mult;
    m.className = 'mult m' + R.mult;
  }
  function setMult(m) {
    const was = R.mult;
    R.mult = Math.max(1, Math.min(MAX_MULT, m));
    updateHud();
    if (R.mult !== was) flash($('#mult'), R.mult > was ? 'pop' : 'drop', 220);
  }
  function addPts(kind, n) { R.pts[kind] += n; R.score += n; updateHud(); }

  function next() {
    R.cur++;
    if (R.cur >= R.queue.length) return startQuiz();
    enter(R.queue[R.cur]);
  }
  // a step heard for the first time pays; one repeated after an interruption or a nap doesn't
  function enter(step) {
    R.fresh = R.cur > R.maxCur;
    R.maxCur = Math.max(R.maxCur, R.cur);
    if (typeof step === 'string') step = { t: step };
    if (step.para) return next();
    if (step.doze) return doze(step.doze);
    if (step.play) return startPlay(step);
    if (step.choice) {
      if (R.taken.has(step)) return next();   // already took this tangent; its branch follows
      return choice(step);
    }
    // a fake ending: the music swells to a finish under the line, the bars close in, THE END...
    if (step.fakeEnd) {
      sfx.music.swell(lineTime(step.t) + 0.25);
      return type(step.t, () => { R.mode = 'fakeEnd'; R.t = step.fakeEnd; ending(true); });
    }
    // the real ending swells just the same
    if (R.cur === R.queue.length - 1) sfx.music.swell(lineTime(step.t) + 0.25);
    type(step.t, () => {
      if (step.nod) nodPrompt();
      else if (step.pause) wait(step.pause, 'pause', next);
      else wait(holdFor(step.t), 'hold', next);
    });
  }

  // type a line into the box; kind: '' (the owl), 'react' (cross), 'you', 'quiz'
  function type(text, done, kind = '') {
    R.mode = 'type'; R.text = fill(text); R.at = 0; R.wait = 0; R.letters = 0; R.then = done; R.kind = kind;
    box.className = 'box' + (kind ? ' ' + kind : '');
    lineEl.textContent = '';
    opts.classList.add('hidden');
    owlState('talking', kind !== 'you');
  }
  function wait(sec, mode, then) { R.mode = mode; R.t = sec; R.then = then; owlState('talking', false); }

  function nodPrompt() {
    R.mode = 'nod'; R.t = R.st.window; R.nodAsked++;
    owlState('talking', false); owlState('look', true);
    nodEl.style.setProperty('--win', R.st.window + 's');
    nodEl.classList.remove('hidden');
    const ring = nodEl.querySelector('.ring');
    ring.style.animation = 'none'; void ring.getBoundingClientRect(); ring.style.animation = '';
  }
  function nodded() {
    nodEl.classList.add('hidden');
    owlState('look', false);
    R.nods++;
    setMult(R.mult + 1);
    if (R.fresh) {
      const got = NOD_PTS * R.mult;
      addPts('nod', got);
      floatText('+' + got, 'nod', 'owlet');
    } else floatText('×' + R.mult, 'nod', 'owlet');
    flash(owlet(), 'nodding', 620);
    sfx.nod(R.mult);
    owlState('happy', true);
    setTimeout(() => owlState('happy', false), 700);
    wait(0.6, 'beat', next);
  }
  function missedNod() {
    nodEl.classList.add('hidden');
    owlState('look', false);
    setMult(R.mult - 1);
    sfx.huh();
    react(pick(MISSED), next);
  }
  // the owl, cross, says something, then carries on with `then`
  function react(text, then) {
    owlState('cross', true);
    type(text, () => wait(0.9, 'beat', () => { owlState('cross', false); then(); }), 'react');
  }
  function interrupt() {
    const step = R.queue[R.cur], wasEnding = R.mode === 'fakeEnd';
    if (sfx.music.mode === 'swell' || sfx.music.mode === 'hold') sfx.music.cancel();
    ending(false);
    R.interrupts++;
    nodEl.classList.add('hidden');
    owlState('look', false);
    setMult(1);
    floatText('×1', 'interrupted', 'owl', true);
    sfx.scratch();
    flash(owlet(), 'jump', 420);
    react(pick(wasEnding || (step && step.fakeEnd) ? NOT_OVER : INTERRUPTED), () => enter(R.queue[R.cur]));
  }
  // the end that wasn't: the bars open again, the music settles, and the owl carries on
  function notOver() {
    ending(false);
    sfx.music.resume();
    if (R.fresh) {
      const got = FAKE_PTS * R.mult;
      addPts('fake', got);
      floatText('+' + got, 'still here!', 'owl');
      sfx.patient();
    }
    R.fakes++;
    wait(0.9, 'beat', next);
  }
  function ending(on) { $('#scene').classList.toggle('ending', on); }

  function doze(sec) {
    R.mode = 'doze'; R.t = sec; R.snore = 0.4; R.kind = '';
    owlState('talking', false);
    owlState('asleep', true);
    $('#zzz').classList.add('on');
    box.className = 'box';
    lineEl.textContent = '...';
  }
  function wakeUp() { owlState('asleep', false); $('#zzz').classList.remove('on'); }
  function dozedOff() {   // waited it out
    wakeUp();
    R.dozes++;
    if (R.fresh) {
      const got = DOZE_PTS * R.mult;
      addPts('doze', got);
      floatText('+' + got, 'patient!', 'owl');
    }
    sfx.patient();
    type(pick(WAKE), () => wait(0.8, 'beat', next), 'aside');
  }
  function woken() {      // tapped while it slept
    wakeUp();
    R.wakes++;
    setMult(1);
    floatText('×1', 'woke it up', 'owl', true);
    sfx.startle();
    flash(owl(), 'startle', 400);
    let p = R.cur;
    while (p >= 0 && !(R.queue[p] && R.queue[p].para)) p--;
    react(pick(WOKEN), () => { R.cur = p; next(); });
  }

  function choice(step) {
    R.mode = 'choice';
    owlState('talking', false); owlState('look', true);
    showOpts('What do you say?', step.choice, k => {
      owlState('look', false);
      sfx.pick();
      if (step.flag && step.flag[k]) R.flags.add(step.flag[k]);
      R.taken.add(step);
      R.queue.splice(R.cur + 1, 0, ...step.then[k]);
      type(step.choice[k], () => wait(0.6, 'beat', next), 'you');
    });
  }
  // a question (or prompt) on top, the answers side by side under it; count is the "2 of 7" tag
  function showOpts(q, labels, onPick, count) {
    opts.className = 'opts';
    opts.innerHTML = `<div class="q">${count ? `<span class="qn">${count}</span>` : ''}${fill(q)}</div>`
      + `<div class="row">${labels.map((l, k) => `<button data-k="${k}">${fill(l)}</button>`).join('')}</div>`;
    opts.querySelectorAll('button').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      if (!opts.dataset.live) return;
      delete opts.dataset.live;
      onPick(+b.dataset.k, b);
    }));
    opts.dataset.live = '1';
    opts.classList.remove('hidden');
  }

  /* ---------------- something to do while it talks: archery and puzzles ----------------
     { play: 'archery', arrows, sway, wind, swing, lines } or { play: 'slide', shuffle, lines }
     or { play: 'phases', lines }. The owl moves to the corner and keeps talking through
     `lines` (the quiz asks about them); taps go to the game, not to interrupting. When the
     owl runs out of things to say, the game is over, finished or not. */
  const ARCHER = { x: 136, y: 404 };   // where arrows leave the bow, in scene units
  const RINGS = [[7, 300, '#f5c518'], [15, 150, '#d94141'], [23, 90, '#3b82c4'], [31, 60, '#2a2236'], [39, 30, '#f4f1ea']];
  const BULL = RINGS[0][1], PUZZLE_PTS = 600;

  function startPlay(step) {
    R.mode = 'play';
    const P = R.play = {
      step, kind: step.play, li: -1, talk: null, hold: 0, t: 0, after: 0,
      arrows: step.arrows || 0, shot: 0, flying: null, bulls: 0, solved: false, mi: 0, overtime: false,
    };
    $('#scene').classList.add('playing');
    if (P.kind === 'archery') buildRange(P);
    else buildPuzzle(P);
    nextTalk();
    P.total = timeLeft(P);
    drawClock(P);
  }
  function nextTalk() {
    const P = R.play;
    P.li++;
    let text = fill(P.step.lines[P.li]);
    // a puzzle still not done when the story runs out: the owl waits, chatting (unpaid)
    if (text === undefined && P.kind !== 'archery' && !P.solved && P.mi < (P.step.more || []).length) {
      text = fill(P.step.more[P.mi++]); P.overtime = true;
    }
    if (text === undefined) { P.talk = null; P.talkDone = true; return; }
    P.talk = { text, at: 0, wait: 0, letters: 0, kind: '' };
    if (P.overtime && !P.clockOver) { P.clockOver = true; P.total = timeLeft(P); }
    box.className = 'box';
    lineEl.textContent = '';
    owlState('talking', true);
  }
  function playTick(dt) {
    const P = R.play;
    P.t += dt;
    if (P.talk) { if (typeTick(P.talk, dt)) { P.hold = holdFor(P.talk.text); P.talk = null; } }
    else if (!P.talkDone) {
      if (P.overtime && P.solved) P.hold = Math.min(P.hold, 0.4);   // solved while she waited: carry on
      P.hold -= dt; if (P.hold <= 0) nextTalk();
    }
    if (P.kind === 'archery') rangeTick(P, dt);
    drawClock(P);
    if (P.talkDone && !P.flying) { P.after += dt; if (P.after > 0.8) endPlay(); }
  }
  function playTap() {
    const P = R.play;
    if (P.kind === 'archery') shoot(P);
  }
  function clearPlay() {
    $('#scene').classList.remove('playing');
    $('#playpanel').className = 'playpanel hidden';
    $('#playpanel').innerHTML = '';
    const r = $('#range'); if (r) r.remove();
  }
  function endPlay() {
    const P = R.play;
    R.play = null;
    clearPlay();
    R.bulls = (R.bulls || 0) + P.bulls;
    if (P.solved) R.solved = true;
    let line;
    if (P.step.encore) {
      const left = P.arrows - P.shot;
      line = left > 0 ? 'Not even all your arrows? Well. Off to bed with you.'
        : P.bulls ? 'Fine shooting, owlet. Now, off to bed.' : 'We\'ll practise tomorrow. Off to bed.';
      return type(line, () => wait(0.9, 'beat', finish), 'quiz');
    }
    if (P.kind === 'archery') {
      const left = P.arrows - P.shot;
      line = left > 0 ? `And you didn't even shoot ${left === 1 ? 'the last arrow' : 'all your arrows'}. Anyway.`
        : P.bulls ? 'Fine shooting, owlet. Fine shooting. Where was I?' : 'Well. The bow is very old. Where was I?';
    } else line = P.solved ? 'There! Good as new. Now, where was I?' : 'Oh, give it here. I\'ll finish it later. Where was I?';
    type(line, () => wait(0.7, 'beat', next), 'aside');
  }

  /* The moon becomes a clock while you play: tick marks, a hand, and a gold ring that runs
     down as the owl runs out of things to say (orange for a puzzle's extra time). Puzzles
     carry a small copy in their title, since on a phone the card covers the moon. */
  const CLOCK_R = 35, CLOCK_C = 2 * Math.PI * CLOCK_R;
  function clockSVG(withMoon) {
    let ticks = '';
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6, r0 = i % 3 ? 21 : 18;
      ticks += `<path d="M${(Math.sin(a) * r0).toFixed(1)} ${(-Math.cos(a) * r0).toFixed(1)} L${(Math.sin(a) * 25).toFixed(1)} ${(-Math.cos(a) * 25).toFixed(1)}"/>`;
    }
    return `${withMoon ? '<circle r="28" fill="#fdf4cf"/>' : ''}
      <g class="ck-face" stroke="#b8a46a" stroke-width="${withMoon ? 3 : 2}" stroke-linecap="round">${ticks}</g>
      <circle class="ck-track" r="${CLOCK_R}" fill="none" stroke="rgba(255,246,200,.18)" stroke-width="5"/>
      <circle class="ck-ring" r="${CLOCK_R}" fill="none" stroke="#f5c518" stroke-width="5" stroke-linecap="round"
        stroke-dasharray="${CLOCK_C.toFixed(1)} ${CLOCK_C.toFixed(1)}" transform="rotate(-90)"/>
      <path class="ck-hand" d="M0 3 L0 -20" stroke="#6b5a2e" stroke-width="${withMoon ? 4 : 2.5}" stroke-linecap="round"/>
      <circle r="${withMoon ? 3.5 : 2.5}" fill="#6b5a2e"/>`;
  }
  // seconds until the owl stops talking and the game ends
  function timeLeft(P) {
    const future = (P.overtime ? P.step.more.slice(P.mi) : P.step.lines.slice(P.li + 1)).map(fill);
    let t = future.reduce((a, l) => a + lineTime(l) + holdFor(l), 0);
    if (P.talk) t += lineTime(P.talk.text.slice(Math.floor(P.talk.at))) + Math.max(0, P.talk.wait) + holdFor(P.talk.text);
    else if (!P.talkDone) t += Math.max(0, P.hold);
    return t + Math.max(0, 0.8 - P.after);
  }
  function drawClock(P) {
    const left = Math.max(0, Math.min(1, timeLeft(P) / (P.total || 1)));
    const gone = 1 - left;
    document.querySelectorAll('.clock').forEach(c => {
      const ring = c.querySelector('.ck-ring');
      // the ring runs from the hand round to twelve o'clock, shrinking as the hand sweeps on
      ring.setAttribute('stroke-dasharray', `${(left * CLOCK_C).toFixed(1)} ${CLOCK_C.toFixed(1)}`);
      ring.setAttribute('transform', `rotate(${(gone * 360 - 90).toFixed(1)})`);
      ring.setAttribute('stroke', P.clockOver ? '#fb923c' : left < 0.2 ? '#fde68a' : '#f5c518');
      c.querySelector('.ck-hand').setAttribute('transform', `rotate(${(gone * 360).toFixed(1)})`);
    });
  }

  /* archery: an aim dot wobbles (and the wind shoves it) over a target; tap to loose an arrow */
  function buildRange(P) {
    const s = P.step;
    const rings = RINGS.slice().reverse().map(([r, , c]) => `<circle r="${r}" fill="${c}" stroke="rgba(0,0,0,.25)" stroke-width="1"/>`).join('');
    const holder = s.swing
      ? '<path d="M0 -300 L0 -40" stroke="#c9b48a" stroke-width="2"/>'
      : '<path d="M-14 40 L-18 130 L18 130 L14 40 Z" fill="#6b4a2c"/><ellipse cx="0" cy="40" rx="14" ry="4" fill="#8a643f"/>';
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.id = 'range';
    g.innerHTML = `
      <g id="tgt">${holder}${rings}<g id="stuck"></g></g>
      <g id="aim"><circle r="6" fill="none" stroke="#fff" stroke-width="2.5"/><circle r="1.8" fill="#fff"/>
        <path d="M-12 0 h5 M7 0 h5 M0 -12 v5 M0 7 v5" stroke="#fff" stroke-width="2"/></g>
      <line id="flight" x1="0" y1="0" x2="0" y2="0" stroke="#e8d5b0" stroke-width="2.5" stroke-linecap="round" opacity="0"/>
      <path d="M128 358 Q170 404 128 450" fill="none" stroke="#9a6a35" stroke-width="5" stroke-linecap="round"/>
      <path d="M128 358 L128 450" stroke="#eee" stroke-width="1.2"/>
      <g id="quiver" transform="translate(62 100)"></g>
      ${s.wind ? '<g transform="translate(200 98)"><text text-anchor="middle" font-family="Nunito,sans-serif" font-weight="900" font-size="14" fill="#cfe3ff">WIND</text><path id="windArrow" d="" stroke="#cfe3ff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>' : ''}`;
    $('#sky').appendChild(g);
    P.tx = 200; P.ty = 214; P.gust = 0;
    drawQuiver(P);
    rangeTick(P, 0);
  }
  function drawQuiver(P) {
    let h = '';
    for (let i = 0; i < P.arrows; i++) h += `<path d="M${i * 14} 0 v26 M${i * 14 - 4} 0 l4 -6 l4 6" stroke="${i < P.shot ? 'rgba(255,255,255,.22)' : '#f6e7c8'}" stroke-width="2.5" fill="none" stroke-linecap="round"/>`;
    $('#quiver').innerHTML = h;
  }
  function rangeTick(P, dt) {
    const s = P.step, t = P.t;
    P.tx = 200 + (s.swing ? s.swing * Math.sin(t * 0.95) : 0);
    const a = s.sway || 10;
    let ax = a * (Math.sin(t * 1.3) + 0.5 * Math.sin(t * 2.9 + 1));
    const ay = a * 0.8 * (Math.sin(t * 1.7 + 0.5) + 0.35 * Math.sin(t * 3.3));
    if (s.wind) {   // gusts push the aim sideways, now one way, now the other
      P.gust = s.wind * Math.sin(t * 0.42) * (0.6 + 0.4 * Math.sin(t * 1.1));
      ax += P.gust;
      const n = Math.min(4, Math.round(Math.abs(P.gust) / 6)), d = Math.sign(P.gust);
      let path = '';
      if (n) path = `M${-n * 7} 12 h${n * 14} M${d * n * 7 - d * 7} 6 l${d * 7} 6 l${-d * 7} 6`;
      $('#windArrow').setAttribute('d', path);
    }
    P.ax = P.tx + ax; P.ay = P.ty + ay;
    $('#tgt').setAttribute('transform', `translate(${P.tx.toFixed(1)} ${P.ty})`);
    $('#aim').setAttribute('transform', P.shot < P.arrows ? `translate(${P.ax.toFixed(1)} ${P.ay.toFixed(1)})` : 'translate(-999 -999)');
    if (P.flying) {
      const f = P.flying;
      f.t += dt;
      const k = Math.min(1, f.t / 0.22), fx = P.tx + f.dx, fy = P.ty + f.dy;
      const x = ARCHER.x + (fx - ARCHER.x) * k, y = ARCHER.y + (fy - ARCHER.y) * k - Math.sin(k * Math.PI) * 18;
      const fl = $('#flight');
      fl.setAttribute('x1', (x - (fx - ARCHER.x) * 0.12).toFixed(1)); fl.setAttribute('y1', (y - (fy - ARCHER.y) * 0.12).toFixed(1));
      fl.setAttribute('x2', x.toFixed(1)); fl.setAttribute('y2', y.toFixed(1)); fl.setAttribute('opacity', '1');
      if (k >= 1) { fl.setAttribute('opacity', '0'); P.flying = null; land(P, f); }
    }
  }
  function shoot(P) {
    if (P.flying || P.shot >= P.arrows) return;
    P.shot++;
    drawQuiver(P);
    sfx.twang();
    // scored where the aim is on the target right now; the arrow follows a swinging target in
    P.flying = { dx: P.ax - P.tx, dy: P.ay - P.ty, t: 0 };
  }
  function land(P, f) {
    const dx = f.dx, dy = f.dy, d = Math.hypot(dx, dy);
    const ring = RINGS.find(([r]) => d <= r);
    if (!ring) { floatText('miss', '', 'owl', true); sfx.thud(0); return; }
    const pts = ring[1] * R.mult;
    if (R.fresh) addPts('archery', pts);
    if (ring[1] === BULL) P.bulls++;
    // the arrow sticks where it hit, and swings with the target
    $('#stuck').insertAdjacentHTML('beforeend',
      `<g transform="translate(${dx.toFixed(1)} ${dy.toFixed(1)})"><path d="M0 0 l-9 12" stroke="#e8d5b0" stroke-width="2.5" stroke-linecap="round"/><path d="M-9 12 l-5 1 M-9 12 l-1 5" stroke="#f472b6" stroke-width="2.5" stroke-linecap="round"/><circle r="1.8" fill="#333"/></g>`);
    floatText(R.fresh ? '+' + pts : '×' + R.mult, ring[1] === BULL ? 'bullseye!' : '', 'owl');
    sfx.thud(ring[1]);
  }

  /* puzzles, in a card over the scene */
  const miniClock = () => `<svg class="clock mini" viewBox="-40 -40 80 80" aria-hidden="true">${clockSVG(true)}</svg>`;
  function buildPuzzle(P) {
    const panel = $('#playpanel');
    if (P.kind === 'slide') buildSlide(P, panel); else buildPhases(P, panel);
  }
  function solvedPuzzle(P) {
    P.solved = true;
    if (R.fresh) {
      const got = PUZZLE_PTS * R.mult;
      addPts('puzzle', got);
      floatText('+' + got, 'solved!', 'owl');
    }
    sfx.patient();
    $('#playpanel').classList.add('solved');
  }
  // the recipe card, cut into nine squares; slide a square next to the gap into it
  const RECIPE = (() => {
    const beetles = [];
    for (let i = 0; i < 12; i++) {
      const a = i * 0.95, r = 10 + i * 4.3;
      const x = 150 + Math.cos(a) * r, y = 168 + Math.sin(a) * r;
      beetles.push(`<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="5.5" ry="4" fill="#3fae5a" stroke="#1f5e30" stroke-width="1.4" transform="rotate(${(a * 57).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`);
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">
      <rect width="300" height="300" fill="#fbf1dc"/>
      <rect x="9" y="9" width="282" height="282" fill="none" stroke="#c9a36b" stroke-width="4" stroke-dasharray="10 6"/>
      <text x="150" y="58" text-anchor="middle" font-family="Georgia,serif" font-style="italic" font-size="34" fill="#7a3e1d">Beetle Pie</text>
      <circle cx="150" cy="168" r="74" fill="#d39a4a" stroke="#a8692b" stroke-width="5"/>
      <circle cx="150" cy="168" r="60" fill="#7c4420"/>
      ${beetles.join('')}
      <g fill="#f472b6"><circle cx="40" cy="40" r="9"/><circle cx="54" cy="34" r="9"/><circle cx="50" cy="50" r="9"/><circle cx="34" cy="54" r="9"/></g><circle cx="45" cy="45" r="6" fill="#fde047"/>
      <path d="M248 30 q24 6 20 34 q-26 -4 -20 -34 Z" fill="#4d9a4a"/><path d="M252 36 l12 22" stroke="#2f6b2e" stroke-width="2"/>
      <ellipse cx="38" cy="168" rx="9" ry="13" fill="#b9b9c4"/><rect x="35" y="180" width="6" height="34" rx="3" fill="#b9b9c4"/>
      <g transform="translate(262 168)"><ellipse cy="6" rx="11" ry="13" fill="#9b6b3c"/><path d="M-13 -4 q13 -12 26 0 z" fill="#6b4524"/><path d="M0 -8 v-6" stroke="#6b4524" stroke-width="3"/></g>
      <text x="44" y="268" text-anchor="middle" font-family="Georgia,serif" font-size="26" font-weight="700" fill="#a8692b">×12</text>
      <text x="150" y="276" text-anchor="middle" font-family="Georgia,serif" font-style="italic" font-size="17" fill="#7a5a3a">bake by the full moon</text>
      <g transform="translate(258 256)"><circle r="20" fill="#c99a4b"/><circle cx="-7" cy="-3" r="6" fill="#fff"/><circle cx="7" cy="-3" r="6" fill="#fff"/><circle cx="-7" cy="-3" r="3" fill="#222"/><circle cx="7" cy="-3" r="3" fill="#222"/><path d="M-3 4 l3 6 l3 -6 z" fill="#f2a33a"/></g>
    </svg>`;
    return "url('data:image/svg+xml," + encodeURIComponent(svg).replace(/'/g, '%27') + "')";
  })();
  function buildSlide(P, panel) {
    // pos[h] = the cell where the square that belongs in cell h is now; square 8 is the gap
    const pos = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    const nb = c => [c - 3, c + 3, c % 3 ? c - 1 : -1, c % 3 < 2 ? c + 1 : -1].filter(x => x >= 0 && x < 9);
    let prev = -1;
    for (let i = 0; i < (P.step.shuffle || 12) || pos.every((c, h) => c === h); i++) {
      const gap = pos[8], opts = nb(gap).filter(c => c !== prev);
      const c = opts[Math.floor(Math.random() * opts.length)];
      const h = pos.indexOf(c);
      pos[h] = gap; pos[8] = c; prev = gap;
    }
    P.pos = pos;
    panel.className = 'playpanel slide';
    panel.innerHTML = `<div class="ptitle">${miniClock()}Put the recipe card back together</div><div class="grid">${pos.map((c, h) =>
      `<button class="tile${h === 8 ? ' gap' : ''}" data-h="${h}" style="background-image:${RECIPE};background-position:${(h % 3) * 50}% ${Math.floor(h / 3) * 50}%"></button>`).join('')}</div>`;
    const place = () => panel.querySelectorAll('.tile').forEach(b => {
      const c = P.pos[+b.dataset.h];
      b.style.left = (c % 3) * 33.333 + '%'; b.style.top = Math.floor(c / 3) * 33.333 + '%';
    });
    place();
    panel.querySelectorAll('.tile').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      const h = +b.dataset.h;
      if (P.solved || h === 8 || R.play !== P) return;
      const c = P.pos[h], gap = P.pos[8];
      if (!nb(gap).includes(c)) { sfx.huh(); return; }
      P.pos[h] = gap; P.pos[8] = c;
      sfx.slide();
      place();
      if (P.pos.every((x, i) => x === i)) solvedPuzzle(P);
    }));
  }
  // the moon's phases, shuffled; tap one, then another, to swap them
  const PHASE = [
    '', 'M0 -20 A20 20 0 0 1 0 20 A11 20 0 0 0 0 -20 Z', 'M0 -20 A20 20 0 0 1 0 20 Z',
    'M0 -20 A20 20 0 0 1 0 20 A11 20 0 0 1 0 -20 Z', '',
  ];
  function phaseSVG(k) {
    return `<svg viewBox="-24 -24 48 48" aria-hidden="true"><circle r="20" fill="${k === 4 ? '#fdf4cf' : '#2b2f45'}" stroke="#8d92b0" stroke-width="1.5"/>${PHASE[k] ? `<path d="${PHASE[k]}" fill="#fdf4cf"/>` : ''}</svg>`;
  }
  function buildPhases(P, panel) {
    let order;
    do { order = shuffle([0, 1, 2, 3, 4]); } while (order.filter((k, i) => k === i).length > 1);
    P.order = order; P.sel = -1;
    panel.className = 'playpanel phases';
    const draw = () => {
      panel.innerHTML = `<div class="ptitle">${miniClock()}Put them in order</div><div class="row">${P.order.map((k, i) =>
        `<button class="ph${i === P.sel ? ' sel' : ''}" data-i="${i}">${phaseSVG(k)}</button>`).join('')}</div><div class="hint"><span>new moon</span><span>full moon</span></div>`;
      panel.querySelectorAll('.ph').forEach(b => b.addEventListener('click', e => {
        e.stopPropagation();
        if (P.solved || R.play !== P) return;
        const i = +b.dataset.i;
        if (P.sel < 0) { P.sel = i; sfx.pick(); }
        else if (P.sel === i) P.sel = -1;
        else { [P.order[P.sel], P.order[i]] = [P.order[i], P.order[P.sel]]; P.sel = -1; sfx.slide(); }
        draw();
        if (P.order.every((k, j) => k === j)) solvedPuzzle(P);
      }));
    };
    draw();
  }

  /* ---------------- the pop quiz ---------------- */
  function startQuiz() {
    R.quizzing = true;
    R.quiz = R.st.quiz.filter(q => !q.if || R.flags.has(q.if));
    R.qi = -1;
    ending(true);
    wait(2.6, 'beat', () => {
      ending(false);
      sfx.music.resume();
      type('Now then. Were you listening? A few questions.', () => wait(0.7, 'beat', nextQ), 'quiz');
    });
  }
  function nextQ() {
    R.qi++;
    if (R.qi >= R.quiz.length) return R.st.encore && !R.encored ? encore() : finish();
    const q = R.quiz[R.qi];
    type(q.q, () => {
      R.mode = 'answer';
      owlState('talking', false); owlState('look', true);
      // a picked detail: this telling's pick is right, two others from its list are wrong
      const right = q.pick ? cap(R.picks[q.pick]) : q.a[0];
      const answers = shuffle(q.pick
        ? [right, ...shuffle(R.st.picks[q.pick].filter(x => x !== R.picks[q.pick])).slice(0, 2).map(cap)]
        : q.a);
      const run = R;
      showOpts(q.q, answers, (k, btn) => {
        owlState('look', false);
        const ok = answers[k] === right;
        btn.classList.add(ok ? 'right' : 'wrong');
        if (!ok) opts.querySelectorAll('button').forEach(b => { if (b.textContent === right) b.classList.add('right'); });
        setTimeout(() => {
          if (R !== run) return;
          if (ok) {
            R.right++;
            const got = QUIZ_PTS * R.mult;
            addPts('quiz', got);
            floatText('+' + got, 'correct', 'owl');
            sfx.right();
            owlState('happy', true); setTimeout(() => owlState('happy', false), 700);
            type(pick(RIGHT), () => wait(0.5, 'beat', nextQ), 'quiz');
          } else {
            sfx.wrong();
            react(`Hmph. No. The answer was: ${right}.`, nextQ);
          }
        }, 650);
      }, `${R.qi + 1} of ${R.quiz.length}`);
    }, 'quiz');
  }

  /* Secret keys, for trying things out: Shift+G jumps to the next archery or puzzle, Shift+Q
     straight to the quiz. Whatever the owl would have said in between is simply never heard, so
     its listening points are never earned: the score stays where it was. */
  function jumpAhead(where) {
    if (!R || R.quizzing || R.skipped || R.mode === 'end') return;
    let to = R.queue.length;
    if (where === 'game') {
      to = R.queue.findIndex((s, i) => i > R.cur && s && s.play);
      if (to < 0) { floatText('no game ahead', '', 'owl', true); sfx.huh(); return; }
    }
    // tidy up whatever was going on: a nod ring, a nap, a fake ending, a game, a choice
    nodEl.classList.add('hidden');
    opts.classList.add('hidden'); delete opts.dataset.live;
    wakeUp();
    for (const c of ['look', 'cross', 'happy', 'talking']) owlState(c, false);
    ending(false);
    if (sfx.music.mode === 'swell' || sfx.music.mode === 'hold') sfx.music.cancel();
    if (R.play) { R.bulls = (R.bulls || 0) + R.play.bulls; if (R.play.solved) R.solved = true; }
    R.play = null; clearPlay();
    R.then = null; R.kind = '';
    sfx.scratch();
    floatText(where === 'game' ? 'to the game' : 'to the quiz', 'skipped ahead', 'owl');
    R.cur = to - 1;
    next();
  }

  // after the quiz, a few arrows before bed while the owl says goodnight (arrows pay, talk doesn't)
  function encore() {
    R.encored = true;
    R.fresh = true;
    const e = R.st.encore;
    type(e.intro, () => wait(0.5, 'beat', () => startPlay(Object.assign({ encore: true }, e))), 'quiz');
  }

  /* ---------------- all five stories: the finale ----------------
     All three owls on the branch at once, a real ending (nearly), and a certificate. */
  const allDone = () => STORIES.every(st => (S.stars[st.id] || 0) > 0);
  function speaker(who) {
    const was = $('#theOwl');
    if (was) { was.removeAttribute('id'); was.querySelector('.owl').classList.remove('talking', 'look'); }
    document.querySelectorAll('#sky .beakLow').forEach(b => b.removeAttribute('transform'));
    document.querySelectorAll('#sky .mouthIn').forEach(m => m.setAttribute('d', ''));
    jaw = 0; jawHold = 0; jawDrawn = -1;
    $(`#sky [data-who="${who}"]`).id = 'theOwl';
    R.T = TELLERS[who];
    $('#who').textContent = R.T.name;
    box.style.setProperty('--teller', R.T.body);
  }
  function startFinale() {
    R = {
      finale: true, i: -1, st: { id: 'finale', steps: [], quiz: [] }, T: TELLERS.hoot, queue: [], cur: -1, maxCur: 1e9,
      fresh: false, taken: new Set(), mult: 1, score: 0, pts: { listen: 0, nod: 0, doze: 0, fake: 0, archery: 0, puzzle: 0, quiz: 0 },
      fakes: 0, play: null, nods: 0, nodAsked: 0, interrupts: 0, dozes: 0, wakes: 0, right: 0, flags: new Set(),
      mode: 'idle', t: 0, then: null, quizzing: true, skipped: false, text: '', at: 0, wait: 0, letters: 0, hiddenAt: 0, picks: {},
    };
    clearPlay(); ending(false);
    $('#list').classList.add('hidden');
    $('#story').classList.remove('hidden');
    $('#story').classList.add('finale');
    $('#results').classList.add('hidden');
    $('#btnSkip').classList.add('hidden');
    buildScene(TELLERS.hoot, true);
    box.className = 'box';
    lineEl.textContent = '';
    opts.classList.add('hidden');
    nodEl.classList.add('hidden');
    speaker('hoot');
    sfx.music.start();
    const say = (who, text) => go => { speaker(who); type(text, () => wait(holdFor(text), 'hold', go)); };
    const script = [
      say('hoot', 'Well, well, well. All five stories. Start to finish.'),
      say('petunia', 'Nobody has ever listened to all five, dear. Not even your grandfather, and he was in most of them.'),
      say('prof', 'Statistically remarkable. I have prepared a certificate.'),
      say('hoot', 'And so, at long last...'),
      go => {   // a real ending, this time. Nearly.
        speaker('hoot');
        sfx.music.swell(lineTime('The end.') + 0.25);
        type('The end.', () => { ending(true); wait(4.5, 'beat', go); });
      },
      say('hoot', '...Have I ever told you about the time I met a bear?'),
      say('petunia', 'HOOT.'),
      say('hoot', 'Tomorrow, then.'),
      go => { ending(false); sfx.music.resume(); wait(0.8, 'beat', go); },
      () => certificate(),
    ];
    let k = -1;
    const go = () => { if (!R || !R.finale) return; k++; script[k](go); };
    wait(1.2, 'beat', go);
  }
  function certificate() {
    R.mode = 'end';
    const first = !S.finale;
    S.finale = true; save();
    const stars = STORIES.reduce((a, st) => a + (S.stars[st.id] || 0), 0);
    const best = STORIES.reduce((a, st) => a + (S.best[st.id] || 0), 0);
    $('#results').innerHTML = `<div class="card cert">
      <div class="seal">★</div>
      <div class="certOf">Certificate of</div>
      <h2>Excellent Listening</h2>
      <p>awarded to <b>the owlet</b>, who sat through five whole stories, nodded in all the right places, and never once fell asleep. Unlike some of us.</p>
      <div class="certStats"><span>${stars} of ${STORIES.length * 3} stars</span><span>${best.toLocaleString()} points</span></div>
      <div class="sigs"><span>Grandpa Hoot</span><span>Aunt Petunia</span><span>Prof. Hootsworth</span></div>
      <div class="btns">
        <button class="go" id="cList">All stories</button>
        <button class="go alt" id="cAgain">Watch it again</button>
      </div>
    </div>`;
    $('#results').classList.remove('hidden');
    [0, 1, 2, 3].forEach(i => setTimeout(() => sfx.star(i % 3), 150 + i * 220));
    if (first) setTimeout(() => sfx.patient(), 1100);
    $('#cList').addEventListener('click', showList);
    $('#cAgain').addEventListener('click', startFinale);
  }

  /* ---------------- the end ---------------- */
  function skip() {
    if (!R || R.mode === 'end' || R.skipped) return;
    R.skipped = true;
    nodEl.classList.add('hidden');
    opts.classList.add('hidden');
    wakeUp(); owlState('look', false);
    $('#btnSkip').classList.add('hidden');
    sfx.music.cancel(); sfx.music.stop(); ending(false);
    R.play = null; clearPlay();
    sfx.scratch();
    owlState('cross', true);
    type('Well! FINE. Off you go, then.', () => wait(1.1, 'beat', finish), 'react');
  }
  function finish() {
    R.mode = 'end';
    sfx.music.stop();
    ending(false);
    owlState('talking', false);
    nodEl.classList.add('hidden');
    $('#btnSkip').classList.add('hidden');
    const st = R.st, score = Math.round(R.score);
    R.score = score; updateHud();
    const stars = starsFor(st, score, R.skipped);
    const prevBest = S.best[st.id] || 0;
    const newBest = !R.skipped && score > prevBest;
    if (newBest) S.best[st.id] = score;
    S.stars[st.id] = Math.max(S.stars[st.id] || 0, stars);
    save();
    const nextOpen = R.i + 1 < STORIES.length && (S.stars[st.id] || 0) > 0;
    const row = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
    const fmt = n => Math.round(n).toLocaleString();
    $('#results').innerHTML = `<div class="card">
      <h2>${R.skipped ? 'Skipped' : st.title}</h2>
      <div class="bigstars">${[0, 1, 2].map(i => `<i class="${i < stars ? 'on' : ''}" style="animation-delay:${0.15 + i * 0.25}s">★</i>`).join('')}</div>
      <table>
        ${row('Listening', fmt(R.pts.listen))}
        ${row(`Nods (${R.nods} of ${R.nodAsked})`, fmt(R.pts.nod))}
        ${R.dozes || R.wakes ? row(`Naps waited out (${R.dozes} of ${R.dozes + R.wakes})`, fmt(R.pts.doze)) : ''}
        ${R.pts.fake ? row(`Not the end (${R.fakes})`, fmt(R.pts.fake)) : ''}
        ${R.pts.archery || R.st.encore || R.st.steps.some(x => x.play === 'archery') ? row(`Archery${R.bulls ? ` (${R.bulls} bullseye${R.bulls > 1 ? 's' : ''})` : ''}`, fmt(R.pts.archery)) : ''}
        ${R.st.steps.some(x => x.play && x.play !== 'archery') ? row(`Puzzle${R.solved ? ' (solved)' : ''}`, fmt(R.pts.puzzle)) : ''}
        ${R.skipped ? '' : row(`Quiz (${R.right} of ${R.quiz.length})`, fmt(R.pts.quiz))}
        <tr class="total"><td>Total</td><td>${fmt(score)}</td></tr>
      </table>
      <p class="note">${R.skipped ? 'No stars for skipping. The owl will remember this.'
        : newBest && prevBest ? `New best! (was ${fmt(prevBest)})`
        : prevBest ? `Best: ${fmt(Math.max(prevBest, score))}`
        : R.interrupts ? `You interrupted ${R.interrupts} time${R.interrupts > 1 ? 's' : ''}.`
        : 'Not one interruption. Lovely manners.'}</p>
      <div class="btns">
        ${nextOpen ? '<button class="go" id="rNext">Next story</button>' : ''}
        ${!nextOpen && allDone() ? `<button class="go finaleGo" id="rFinale">${S.finale ? 'All together now' : 'Wait. Something\'s happening...'}</button>` : ''}
        <button class="go ${nextOpen || allDone() ? 'alt' : ''}" id="rAgain">Hear it again</button>
        <button class="go alt" id="rList">All stories</button>
      </div>
    </div>`;
    $('#results').classList.remove('hidden');
    if (stars) for (let i = 0; i < stars; i++) setTimeout(() => sfx.star(i), 150 + i * 250);
    else sfx.huh();
    if (nextOpen) $('#rNext').addEventListener('click', () => startStory(R.i + 1));
    if ($('#rFinale')) $('#rFinale').addEventListener('click', startFinale);
    $('#rAgain').addEventListener('click', () => startStory(R.i));
    $('#rList').addEventListener('click', showList);
  }

  /* ---------------- the clock ---------------- */
  /* The beak: a jaw that drops open for each syllable and eases shut, drawn every frame.
     Pulses closer together than JAW_GAP are skipped, so fast talk reads as flapping, not
     flicker; the dark of the mouth stretches down behind it. */
  const JAW_GAP = 0.13, JAW_HOLD = 0.07, JAW_DROP = 10;
  let jaw = 0, jawHold = 0, jawWait = 0, jawDrawn = -1;
  function jawPulse() { if (jawWait <= 0) { jawHold = JAW_HOLD; jawWait = JAW_GAP; } }
  function jawTick(dt) {
    jawWait -= dt; jawHold -= dt;
    const open = jawHold > 0;
    jaw += ((open ? 1 : 0) - jaw) * Math.min(1, dt * (open ? 32 : 22));
    if (jaw < 0.02) jaw = 0;
    if (Math.abs(jaw - jawDrawn) < 0.01) return;
    jawDrawn = jaw;
    const lo = $('#theOwl .beakLow'), inside = $('#theOwl .mouthIn');
    if (!lo) return;
    const d = jaw * JAW_DROP;
    lo.setAttribute('transform', d ? `translate(0 ${d.toFixed(2)})` : '');
    // the dark of the mouth, as wide as the beak and as deep as the jaw has dropped
    const w = (10.5 * jaw).toFixed(2), b = (9.5 * jaw).toFixed(2), y = (115 + d).toFixed(2);
    inside.setAttribute('d', d ? `M${100 - w} 107 L${100 + +w} 107 L${100 + +b} ${y} L${100 - b} ${y} Z` : '');
  }

  // type a little more of c.text into the box; true once it's all shown
  function typeTick(c, dt) {
    if (c.wait > 0) { c.wait -= dt; return false; }
    c.at += CPS * dt;
    const n = Math.min(c.text.length, Math.floor(c.at));
    const shown = lineEl.textContent.length;
    if (n > shown) {
      const add = c.text.slice(shown, n);
      lineEl.textContent = c.text.slice(0, n);
      for (const ch of add) {
        if (/[a-z0-9]/i.test(ch) && c.letters++ % 2 === 0 && c.kind !== 'you') sfx.babble(R.T.voice);
        // the jaw opens once per syllable: on the first vowel after a consonant or a space
        const v = /[aeiouy0-9]/i.test(ch);
        if (v && !c.vowel && c.kind !== 'you') jawPulse();
        c.vowel = v;
      }
      const lastC = add[add.length - 1];
      if (n < c.text.length && PUNCT_PAUSE[lastC] && c.text[n] === ' ') c.wait = PUNCT_PAUSE[lastC];
    }
    if (n >= c.text.length) { owlState('talking', false); return true; }
    return false;
  }
  const LISTENING = new Set(['type', 'hold', 'pause', 'nod', 'doze', 'beat', 'fakeEnd', 'play']);
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (R && !document.hidden) step(dt);
    requestAnimationFrame(frame);
  }
  function step(dt) {
    jawTick(dt);
    if (LISTENING.has(R.mode) && R.fresh && R.kind !== 'react' && !R.quizzing && !R.skipped && !(R.play && R.play.overtime)) {
      const got = PTS * R.mult * dt;
      R.pts.listen += got; R.score += got;
      $('#score').textContent = Math.floor(R.score).toLocaleString();
    }
    if (R.mode === 'type') {
      if (typeTick(R, dt)) { const f = R.then; R.then = null; R.mode = 'typed'; f(); }
      return;
    }
    if (R.mode === 'play') return playTick(dt);
    if (R.mode === 'doze') {
      R.snore -= dt;
      if (R.snore <= 0) { sfx.snore(); R.snore = 2.4; }
    }
    if (R.mode === 'hold' || R.mode === 'pause' || R.mode === 'beat' || R.mode === 'nod' || R.mode === 'doze' || R.mode === 'fakeEnd') {
      R.t -= dt;
      if (R.t <= 0) {
        if (R.mode === 'nod') return missedNod();
        if (R.mode === 'fakeEnd') return notOver();
        if (R.mode === 'doze') return dozedOff();
        const f = R.then; R.then = null; R.mode = 'idle'; f();
      }
    }
  }
  requestAnimationFrame(frame);

  // a tap anywhere on the scene or the box: a nod if asked, otherwise an interruption
  function tap() {
    if (!R || R.skipped) return;
    if (R.mode === 'play') return playTap();
    if (R.quizzing) return;
    if (R.mode === 'nod') return nodded();
    if (R.mode === 'doze') return woken();
    if ((R.mode === 'type' && !R.kind) || R.mode === 'hold' || R.mode === 'pause' || R.mode === 'fakeEnd') return interrupt();
  }
  for (const el of [$('#scene'), $('.barBottom')]) {
    el.addEventListener('pointerdown', e => {
      if (e.button > 0 || e.target.closest('button:not(#nod)') || e.target.closest('#results')) return;
      e.preventDefault();
      tap();
    });
  }
  document.addEventListener('keydown', e => {
    if (!R || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === ' ' || e.key === 'Enter') {
      if (document.activeElement && document.activeElement.tagName === 'BUTTON' && R.mode === 'end') return;
      e.preventDefault(); tap();
    } else if (e.shiftKey && (e.key === 'G' || e.key === 'Q')) {
      e.preventDefault(); jumpAhead(e.key === 'G' ? 'game' : 'quiz');
    } else if (/^[1-3]$/.test(e.key) && !opts.classList.contains('hidden')) {
      const b = opts.querySelectorAll('button')[+e.key - 1];
      if (b) b.click();
    }
  });
  $('#btnSkip').addEventListener('click', e => { e.stopPropagation(); skip(); });
  $('#btnBack').addEventListener('click', e => { e.stopPropagation(); showList(); });

  // leaving the page mid-story: the owl notices
  document.addEventListener('visibilitychange', () => {
    if (!R) return;
    sfx.music.pause(document.hidden);
    if (document.hidden) { R.hiddenAt = performance.now(); return; }
    last = performance.now();
    const away = (performance.now() - R.hiddenAt) / 1000;
    if (away > 1.5 && !R.quizzing && !R.skipped && ['type', 'hold', 'pause', 'nod', 'fakeEnd'].includes(R.mode) && !R.kind) {
      nodEl.classList.add('hidden'); owlState('look', false);
      if (sfx.music.mode === 'swell' || sfx.music.mode === 'hold') sfx.music.cancel();
      ending(false);
      setMult(1);
      sfx.huh();
      react(pick(AWAY), () => enter(R.queue[R.cur]));
    }
  });

  showList();

  // for testing
  // run(sec) fast-forwards the story clock, for tests in a throttled tab
  window.talkie = {
    get R() { return R; }, get S() { return S; }, sfx, showOpts, jumpAhead, startStory, perfect, tap, skip, showList, save,
    run(sec) { for (let t = 0; t < sec && R; t += 0.05) step(0.05); },
  };
})();
