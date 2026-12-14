// Drum & Hoot Corps: the band, synthesized with Web Audio. Every piece's tune is made from its
// chords and a seed (the same every time), then played by whoever is in the corps: a lone
// trumpet line with a couple of snares at first, a full horn line with tubas, tenors, cymbals
// and a marimba later. How well a part is learned decides how clean it sounds: unlearned
// parts get wrong notes and ragged, smeared drum hits.
(function () {
  'use strict';
  const MODES = {
    major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10],
    dorian: [0, 2, 3, 5, 7, 9, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10],
  };
  // drum grooves, 16 steps a bar in 4/4 (12 in 3/4): x loud, o soft, . rest
  const GROOVES = {
    march:    { snare: 'x..o..o.x.o.o.oo', bass: 'x.......x.......', cym: '....x.......x...', tenor: '' },
    drive:    { snare: '....x..o....x..o', bass: 'x..x..x...x..x..', cym: '....x.......x...', tenor: '' },
    drumline: { snare: 'x.oxo.oxx.oxo.ox', bass: 'x..x...x..x..x..', cym: 'x.......x.......', tenor: 'o..o..o...o.o...' },
    swing:    { snare: '....x.....o.x...', bass: 'x.......x.......', cym: '....x.......x...', tenor: '' },
    ballad:   { snare: '', bass: 'x...............', cym: '', tenor: '' },
    waltz:    { snare: '....o...o...', bass: 'x...........', cym: '', tenor: '' },
  };

  let ctx = null, master = null, verb = null, noise = null, bus = null, muted = false;
  let cut = 0; // while scheduling from partway into a song: skip anything that starts before this

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.8;
      master.connect(comp); comp.connect(ctx.destination);
      // a stadium-ish reverb: decaying noise
      verb = ctx.createConvolver();
      const len = ctx.sampleRate * 2.2, ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
      verb.buffer = ir;
      const wet = ctx.createGain(); wet.gain.value = 0.28;
      verb.connect(wet); wet.connect(master);
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const nd = noise.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      newBus();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function newBus() {
    bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(master); bus.connect(verb);
  }
  // stop whatever is playing: fade the bus out and start a new one
  function stop() {
    if (!ctx || !bus) return;
    const old = bus, t = ctx.currentTime;
    old.gain.cancelScheduledValues(t);
    old.gain.setValueAtTime(old.gain.value, t);
    old.gain.linearRampToValueAtTime(0, t + 0.15);
    setTimeout(() => { try { old.disconnect(); } catch (e) { /* gone */ } }, 400);
    newBus();
  }
  function setMuted(m) {
    muted = m;
    if (master) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
  }

  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

  // ---- composing: a tune over the piece's chords, the same every time ----
  const cache = {};
  function compose(id, P) {
    if (cache[id]) return cache[id];
    const r = rng(hash(id));
    const bpb = P.meter || 4;
    const slow = P.tempo < 100 && bpb === 4;
    const bars = slow ? 4 : 8;
    const pick = a => a[(r() * a.length) | 0];
    const R = bpb === 3 ? [[1, 1, 1], [2, 1], [1, 0.5, 0.5, 1], [1.5, 0.5, 1]]
      : P.energy <= 2 ? [[2, 2], [3, 1], [1, 1, 2], [2, 1, 1], [1.5, 0.5, 2]]
      : P.energy >= 5 ? [[0.5, 0.5, 1, 1, 1], [1, 0.5, 0.5, 1, 1], [0.75, 0.25, 1, 1, 1], [1, 1, 0.5, 0.5, 1]]
      : [[1, 1, 1, 1], [2, 1, 1], [1, 0.5, 0.5, 2], [1.5, 0.5, 1, 1]];
    const end = bpb === 3 ? [2, 1] : [1, 1, 2];
    const rA = pick(R), rB = pick(R);
    const steps = n => Array.from({ length: n }, () => pick([-1, -1, 1, 1, 2, -2, 0, 1]));
    const cA = steps(8), cB = steps(8);
    const roles = bars === 8 ? ['A', 'A', 'B', 'B', 'A', 'A', 'B', 'E'] : ['A', 'B', 'A', 'E'];
    const chordOf = bar => P.prog[bar % P.prog.length];
    const tones = ch => [ch, ch + 2, ch + 4];
    const near = (ch, prev) => {
      let best = 4, bd = 99;
      for (let o = -7; o <= 14; o += 7) for (const t of tones(ch)) { const d = t + o; if (d < 1 || d > 11) continue; const dd = Math.abs(d - prev); if (dd < bd) { bd = dd; best = d; } }
      return best;
    };
    const mel = [];
    let prev = 4;
    for (let bar = 0; bar < bars; bar++) {
      const role = roles[bar], ch = chordOf(bar);
      const rhythm = role === 'E' ? end : role === 'A' ? rA : rB;
      const shape = role === 'B' ? cB : cA;
      let t = 0, d = near(ch, prev);
      rhythm.forEach((len, j) => {
        if (j > 0) {
          const strong = t % 2 === 0;
          d = strong ? near(ch, d + shape[j % shape.length]) : Math.max(1, Math.min(11, d + shape[j % shape.length]));
        }
        if (role === 'E' && j === rhythm.length - 1) d = d > 3 ? 7 : 0;
        mel.push({ bar, beat: t, len, deg: d });
        t += len;
      });
      prev = d;
    }
    cache[id] = { bars, bpb, mel, chordOf, beat: 60 / P.tempo, swing: P.groove === 'swing' };
    return cache[id];
  }

  // ---- instruments ----
  function hornNote(t, dur, midi, vel, players, bright, wave) {
    if (t < cut) return;
    const f = mtof(midi);
    const g = ctx.createGain();
    const end = t + Math.max(0.08, dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + 0.035);
    g.gain.setTargetAtTime(vel * 0.75, t + 0.06, 0.15);
    g.gain.setTargetAtTime(0.0001, end - 0.04, 0.04);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 0.8;
    lp.frequency.setValueAtTime(Math.min(16000, f * 1.2), t);
    lp.frequency.exponentialRampToValueAtTime(Math.min(16000, f * bright), t + 0.05);
    lp.frequency.setTargetAtTime(Math.min(16000, f * bright * 0.55), t + 0.08, dur * 0.5 + 0.05);
    const voices = Math.min(3, Math.max(1, Math.ceil(players / 3)));
    for (let v = 0; v < voices; v++) {
      const o = ctx.createOscillator();
      o.type = wave || 'sawtooth';
      o.frequency.value = f;
      o.detune.value = (v - (voices - 1) / 2) * 9;
      if (dur > 0.6) { // a little vibrato on long notes
        const lfo = ctx.createOscillator(), lg = ctx.createGain();
        lfo.frequency.value = 5.2; lg.gain.value = 6;
        lfo.connect(lg); lg.connect(o.detune);
        lfo.start(t + 0.25); lfo.stop(end + 0.15);
      }
      o.connect(lp);
      o.start(t); o.stop(end + 0.15);
    }
    lp.connect(g); g.connect(bus);
  }
  function noiseHit(t, vel, type, freq, q, decay) {
    if (t < cut) return;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.playbackRate.value = 0.9 + Math.random() * 0.2;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    s.connect(f); f.connect(g); g.connect(bus);
    s.start(t, Math.random() * 1.5); s.stop(t + decay + 0.05);
  }
  function tone(t, vel, f0, f1, decay, type) {
    if (t < cut) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + Math.min(0.12, decay));
    g.gain.setValueAtTime(vel, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g); g.connect(bus);
    o.start(t); o.stop(t + decay + 0.05);
  }
  const snare = (t, v) => { noiseHit(t, v * 0.55, 'bandpass', 2200, 0.7, 0.13); tone(t, v * 0.35, 230, 170, 0.07, 'triangle'); };
  const bassDrum = (t, v, p) => tone(t, v * 0.9, 110 * (p || 1), 48 * (p || 1), 0.4);
  const tenorDrum = (t, v, n) => { const f = [392, 330, 262, 208][n & 3]; tone(t, v * 0.45, f * 1.1, f, 0.22); noiseHit(t, v * 0.12, 'bandpass', 3000, 1, 0.03); };
  const crash = (t, v, long) => { noiseHit(t, v * 0.32, 'highpass', 6500, 0.5, long ? 1.4 : 0.3); noiseHit(t, v * 0.18, 'bandpass', 4200, 2, long ? 0.8 : 0.2); };
  const marimba = (t, midi, v) => { const f = mtof(midi); tone(t, v * 0.3, f, f, 0.45); tone(t, v * 0.06, f * 4, f * 4, 0.12); };
  const timp = (t, midi, v) => { const f = mtof(midi); tone(t, v * 0.6, f * 1.04, f, 1.1); };

  // ---- one part of the show ----
  // P: the piece (from CorpsModel.PIECES); o: { id, owned: counts by kind, learn: {brass, drums},
  // feature: 'all'|'brass'|'drums'|'guard', soft: quieter (a preview) }. Returns seconds.
  function length(id, P) { const c = compose(id, P); return c.bars * c.bpb * c.beat; }

  // from: an audio time partway into the song to start at (for scrubbing); notes before it are skipped
  function play(id, P, o, when, from) {
    if (!ensure()) return duration(id, P);
    cut = from || 0;
    const C = compose(id, P);
    const t0 = when || ctx.currentTime + 0.1;
    const n = o.owned, f = o.feature;
    const r = rng(hash(id + f) ^ ((o.learn.brass * 1000) | 0));
    const scale = MODES[P.mode] || MODES.major;
    const root = 60 + P.key;
    const midiOf = (deg, oct) => { const k = Math.floor(deg / 7), m = ((deg % 7) + 7) % 7; return root + scale[m] + 12 * (k + oct); };
    const bpb = C.bpb, beat = C.beat;
    const at = b => t0 + b * beat;
    const loud = (0.55 + P.energy * 0.09) * (o.soft ? 0.6 : 1) * (f === 'guard' ? 0.8 : 1);
    // sloppiness from how well it's learned
    const hornJit = (1 - o.learn.brass) * 0.045, drumJit = (1 - o.learn.drums) * 0.04;
    const wrongP = Math.pow(1 - o.learn.brass, 2) * 0.35;
    const jit = j => (r() - 0.5) * 2 * j;
    const sw = b => C.swing && Math.abs((b % 1) - 0.5) < 0.01 ? b + 0.16 : b;
    const bright = 2.5 + P.energy * 0.9;
    const brassBoost = f === 'brass' ? 1.3 : f === 'drums' ? 0.6 : 1;
    const drumBoost = f === 'drums' ? 1.35 : f === 'brass' ? 0.7 : 1;
    const hv = (players, base) => base * loud * brassBoost * Math.min(1.6, 0.6 + Math.log2(1 + players) * 0.32);

    // horns
    const tp = n.trumpet || 0, me = n.mello || 0, ba = n.bari || 0, tu = n.tuba || 0;
    const hitsOnly = f === 'drums';
    if (!hitsOnly) {
      for (const N of C.mel) {
        const b = N.bar * bpb + N.beat, dur = N.len * beat * 0.92;
        const wrong = r() < wrongP ? (r() < 0.5 ? -1 : 1) : 0;
        if (tp) hornNote(at(sw(b)) + jit(hornJit), dur, midiOf(N.deg, 0) + 12 + wrong, hv(tp, 0.09), tp, bright);
        if (me) hornNote(at(sw(b)) + jit(hornJit), dur, midiOf(N.deg - 2, 0) + (r() < wrongP ? 1 : 0), hv(me, 0.06), me, bright * 0.8);
      }
    } else if (tp || me) {
      // drum feature: the horns only punch the chords on the downbeats
      for (let bar = 0; bar < C.bars; bar++) {
        if (bar % 2) continue;
        const ch = C.chordOf(bar);
        if (tp) hornNote(at(bar * bpb) + jit(hornJit), beat * 0.8, midiOf(ch + 4, 0) + 12, hv(tp, 0.08), tp, bright);
        if (me) hornNote(at(bar * bpb) + jit(hornJit), beat * 0.8, midiOf(ch + 2, 0), hv(me, 0.06), me, bright);
      }
    }
    for (let bar = 0; bar < C.bars; bar++) {
      const ch = C.chordOf(bar), b0 = bar * bpb;
      if (ba) { // baritones hold the chord's third and fifth, two notes a bar (one in 3/4)
        const step = bpb === 3 ? 3 : 2;
        for (let b = 0; b < bpb; b += step) hornNote(at(b0 + b) + jit(hornJit), step * beat * 0.95, midiOf(ch + (b ? 4 : 2), -1), hv(ba, 0.06) * (hitsOnly ? 0.7 : 1), ba, bright * 0.7);
      }
      if (tu) { // tubas: the root, on the strong beats (every beat when it's driving)
        const beats = P.groove === 'drive' || P.groove === 'drumline' ? [0, 1, 2, 3] : bpb === 3 ? [0] : P.energy <= 2 ? [0] : [0, 2];
        for (const b of beats) hornNote(at(b0 + b) + jit(hornJit), beat * (beats.length === 1 ? bpb * 0.95 : beats.length === 4 ? 0.7 : 1.8), midiOf(ch, -2) + (b === 2 && P.groove === 'march' ? 7 : 0), hv(tu, 0.1), tu, 3.5, 'sawtooth');
      }
    }

    // drums
    const G = GROOVES[f === 'drums' && P.groove !== 'waltz' ? 'drumline' : P.groove] || GROOVES.march;
    const per = bpb === 3 ? 12 : 16, sub = bpb / per;
    const sn = n.snare || 0, te = n.tenor || 0, bd = n.bass || 0, cy = n.cymbal || 0;
    const dv = (players, base) => base * loud * drumBoost * Math.min(1.5, 0.65 + Math.log2(1 + players) * 0.3);
    const smear = (count, fn) => { const k = Math.min(3, count); for (let i = 0; i < k; i++) fn(jit(drumJit) + (i ? jit(drumJit * 0.6 + 0.002) : 0)); };
    for (let bar = 0; bar < C.bars; bar++) {
      const b0 = bar * bpb, last = bar === C.bars - 1;
      for (let i = 0; i < per; i++) {
        const b = sw(b0 + i * sub), t = at(b);
        const sc = G.snare[i], bc = G.bass[i], cc = G.cym[i], tc = G.tenor[i];
        if (sn && sc && sc !== '.' && !(last && i > per / 2)) smear(sn, d => snare(t + d, dv(sn, sc === 'x' ? 0.5 : 0.22)));
        if (bd && bc === 'x') smear(bd, d => bassDrum(t + d, dv(bd, 0.55), 1 + 0.12 * ((bar + i) % Math.min(bd, 3))));
        if (cy && cc === 'x') crash(t + jit(drumJit), dv(cy, 0.45), false);
        if (te && tc && tc !== '.') smear(te, d => tenorDrum(t + d, dv(te, 0.5), (i + bar) % 4));
      }
      // fills at the end of each phrase
      if ((bar % 4 === 3 || last) && P.groove !== 'ballad') {
        const fill = per / 4;
        for (let i = 0; i < fill; i++) {
          const t = at(b0 + (bpb - 1) + i * sub);
          if (last && i > 0) break;
          if (te) smear(te, d => tenorDrum(t + d, dv(te, 0.55), i));
          else if (sn) smear(sn, d => snare(t + d, dv(sn, 0.3 + i * 0.06)));
        }
      }
      if (cy && (bar % 4 === 0)) crash(at(b0) + jit(drumJit), dv(cy, P.groove === 'ballad' ? 0.25 : 0.6), true);
    }
    // the big last hit
    const endT = at(C.bars * bpb);
    if (P.groove !== 'ballad') {
      if (sn) smear(sn, d => snare(endT + d, dv(sn, 0.6)));
      if (bd) bassDrum(endT, dv(bd, 0.7), 1);
      if (cy) crash(endT, dv(cy, 0.7), true);
      if (tp) hornNote(endT + jit(hornJit), beat * 1.5, midiOf(7, 0) + 12, hv(tp, 0.09), tp, bright);
      if (me) hornNote(endT + jit(hornJit), beat * 1.5, midiOf(4, 0), hv(me, 0.06), me, bright);
      if (ba) hornNote(endT + jit(hornJit), beat * 1.5, midiOf(2, -1), hv(ba, 0.06), ba, bright);
      if (tu) hornNote(endT + jit(hornJit), beat * 1.5, midiOf(0, -2), hv(tu, 0.1), tu, 3.5);
    }

    // the front: marimbas ripple the chord, timpani mark the bars
    const ma = n.marimba || 0, ti = n.timpani || 0;
    for (let bar = 0; bar < C.bars; bar++) {
      const ch = C.chordOf(bar), b0 = bar * bpb;
      if (ma) {
        const stepB = P.energy <= 2 ? 1 : 0.5;
        const notes = [ch, ch + 2, ch + 4, ch + 7];
        let k = 0;
        for (let b = 0; b < bpb - 0.01; b += stepB, k++) marimba(at(sw(b0 + b)) + jit(drumJit), midiOf(notes[k % 4], 1), Math.min(1.4, 0.7 + ma * 0.2) * loud);
      }
      if (ti && (bar % 2 === 0 || P.energy >= 4)) timp(at(b0) + jit(drumJit), midiOf(ch, -2), Math.min(1.3, 0.8 + ti * 0.25) * loud);
    }
    if (ti && P.groove !== 'ballad') timp(endT, midiOf(0, -2), 1.2 * loud);

    cut = 0;
    return duration(id, P);
  }
  // how long a song takes, with its last held note
  function duration(id, P) { const C = compose(id, P); return C.bars * C.bpb * C.beat + (P.groove === 'ballad' ? 0.6 : C.beat * 1.5); }

  // A practice: a short burst from one section.
  function practice(track, o) {
    if (!ensure()) return;
    const t = ctx.currentTime + 0.05, beat = 0.25;
    if (track === 'drums' || track === 'march') {
      const sn = Math.max(1, o.owned.snare || 0);
      for (let i = 0; i < 8; i++) snare(t + i * beat * 0.5, (i % 4 === 0 ? 0.5 : 0.25) * (track === 'march' ? 0.6 : 1));
      if (o.owned.bass) bassDrum(t, 0.5, 1);
      if (track === 'drums' && o.owned.tenor) for (let i = 0; i < 4; i++) tenorDrum(t + 4 * beat * 0.5 + i * beat * 0.5, 0.5, i);
      void sn;
    } else if (track === 'brass' || track === 'run') {
      [60, 64, 67, 72].forEach((m, i) => hornNote(t + i * beat, beat * (i === 3 ? 2 : 0.9), m + 7, 0.08, Math.max(1, o.owned.trumpet || 1), 4));
    } else if (track === 'guard') {
      noiseHit(t, 0.15, 'bandpass', 900, 0.6, 0.35);
      noiseHit(t + 0.3, 0.15, 'bandpass', 1100, 0.6, 0.35);
    }
  }

  // The crowd: louder for a better score.
  function cheer(level) {
    if (!ensure()) return;
    const t = ctx.currentTime, v = 0.15 + 0.35 * level;
    const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.6);
    g.gain.setTargetAtTime(v * 0.7, t + 1, 0.8);
    g.gain.setTargetAtTime(0.0001, t + 2.6 + level * 1.5, 0.7);
    s.connect(f); f.connect(g); g.connect(bus);
    s.start(t); s.stop(t + 7);
    const claps = 20 + level * 60;
    for (let i = 0; i < claps; i++) noiseHit(t + 0.2 + Math.random() * (2.5 + level * 1.5), 0.05 + Math.random() * 0.1, 'bandpass', 1500 + Math.random() * 1500, 1.2, 0.05);
  }
  function chime(up) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    (up ? [72, 76, 79] : [79, 74]).forEach((m, i) => tone(t + i * 0.08, 0.12, mtof(m), mtof(m), 0.3));
  }

  window.CorpsMusic = { ensure, stop, play, length, duration, practice, cheer, chime, setMuted, now: () => (ctx ? ctx.currentTime : performance.now() / 1000), compose };
})();
