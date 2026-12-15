// Sound effects, made in the browser with WebAudio (no audio files, nothing copied).
// The game page is the Chrome window LIVE Studio captures, so whatever plays here is what
// the stream hears (LIVE Studio "App Audio" source on Chrome).
// Chrome only plays sound after one click or key on the page: unlock() is called on the start key.

export function createSound() {
  const AC = typeof AudioContext !== 'undefined' ? AudioContext : null;
  let ac = null;
  let master = null;
  let enabled = true;
  let giftOn = true; // gift sounds only (control page '🌹 Gift sounds')
  let noiseBuf = null;
  const lastAt = new Map(); // throttle per sound
  const log = [];

  function ctx() {
    if (!AC) return null;
    if (!ac) {
      ac = new AC();
      master = ac.createGain();
      master.gain.value = 0.55;
      const comp = ac.createDynamicsCompressor();
      master.connect(comp).connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return ac;
  }

  // ---------- building blocks ----------
  function tone(type, freq, t0, dur, vol = 0.3, { to = null, attack = 0.005, out = master } = {}) {
    const o = ac.createOscillator();
    const gn = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    gn.gain.setValueAtTime(0.0001, t0);
    gn.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(gn).connect(out);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
    return o;
  }
  function noise(t0, dur, vol = 0.3, { type = 'bandpass', freq = 1200, to = null, q = 1 } = {}) {
    const s = ac.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t0);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    f.Q.value = q;
    const gn = ac.createGain();
    gn.gain.setValueAtTime(0.0001, t0);
    gn.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f).connect(gn).connect(master);
    s.start(t0);
    s.stop(t0 + dur + 0.05);
  }
  const thump = (t0, f = 140, vol = 0.7) => tone('sine', f, t0, 0.25, vol, { to: 45 });

  // ---------- the sounds ----------
  const SOUNDS = {
    coin(t) { tone('square', 988, t, 0.08, 0.12); tone('square', 1319, t + 0.07, 0.22, 0.12); },
    chime(t) { [784, 988, 1175, 1568].forEach((f, i) => tone('triangle', f, t + i * 0.07, 0.4, 0.22)); },
    airhorn(t) {
      for (let k = 0; k < 3; k++) {
        const s = t + k * 0.32;
        for (const f of [311, 466, 622]) for (const d of [-4, 4]) tone('sawtooth', f + d, s, k === 2 ? 0.75 : 0.26, 0.07, { attack: 0.02 });
      }
    },
    thunder(t) {
      // A sharp crack right away, then a long rolling rumble (the startle, then the weight).
      noise(t, 0.12, 0.9, { type: 'highpass', freq: 1800 });
      noise(t + 0.02, 0.35, 0.8, { type: 'lowpass', freq: 5000, to: 600 });
      thump(t, 70, 1);
      noise(t + 0.08, 2.6, 0.75, { type: 'lowpass', freq: 700, to: 60, q: 0.5 });
      noise(t + 0.6, 1.8, 0.45, { type: 'lowpass', freq: 300, to: 50, q: 0.5 });
      thump(t + 0.5, 50, 0.7);
    },
    fanfare(t) {
      const notes = [[523, 0], [523, 0.12], [523, 0.24], [659, 0.36], [784, 0.62], [1047, 0.9]];
      notes.forEach(([f, d], i) => {
        const dur = i === notes.length - 1 ? 0.9 : 0.2;
        tone('sawtooth', f, t + d, dur, 0.11, { attack: 0.02 });
        tone('square', f / 2, t + d, dur, 0.06, { attack: 0.02 });
      });
      thump(t + 0.9, 120, 0.8);
      noise(t + 0.9, 0.8, 0.15, { type: 'highpass', freq: 6000 });
    },
    buzzer(t) { tone('square', 110, t, 0.7, 0.2); tone('sawtooth', 116, t, 0.7, 0.12); },
    ding(t) { tone('sine', 1760, t, 0.9, 0.3); tone('sine', 2640, t, 0.5, 0.08); },
    drumroll(t) {
      for (let i = 0; i < 28; i++) noise(t + i * 0.055, 0.06, 0.12 + i * 0.006, { freq: 900, q: 0.7 });
      thump(t + 1.6, 110, 0.9);
      noise(t + 1.6, 0.9, 0.2, { type: 'highpass', freq: 5000 });
    },
    rimshot(t) {
      thump(t, 220, 0.6); thump(t + 0.18, 160, 0.6);
      noise(t + 0.42, 0.7, 0.22, { type: 'highpass', freq: 7000 });
    },
    whoosh(t) { noise(t, 0.6, 0.35, { freq: 300, to: 4000, q: 2 }); },
    womp(t) { [392, 370, 349, 262].forEach((f, i) => tone('triangle', f, t + i * 0.42, i === 3 ? 1.2 : 0.4, 0.25, { to: i === 3 ? 220 : null })); },
    boom(t) { thump(t, 90, 1); noise(t, 1.2, 0.4, { type: 'lowpass', freq: 900, to: 80 }); },
    tick(t) { tone('square', 1500, t, 0.04, 0.1); },
    crash(t) { noise(t, 0.5, 0.5, { type: 'lowpass', freq: 3000, to: 200 }); thump(t, 80, 0.8); tone('square', 180, t, 0.2, 0.08, { to: 60 }); },
    skid(t) { noise(t, 0.5, 0.18, { freq: 2600, to: 1800, q: 8 }); },
    zap(t) { tone('sawtooth', 1200, t, 0.18, 0.15, { to: 200 }); },
    honk(t) { tone('square', 415, t, 0.32, 0.12); tone('square', 523, t, 0.32, 0.1); },
  };

  function play(id, { throttleMs = 0 } = {}) {
    if (!enabled || !SOUNDS[id] || !ctx() || ac.state !== 'running') return false;
    const now = performance.now();
    if (throttleMs && now - (lastAt.get(id) || 0) < throttleMs) return false;
    lastAt.set(id, now);
    try {
      SOUNDS[id](ac.currentTime + 0.01);
    } catch (err) {
      console.error('[sound]', id, err);
      return false;
    }
    log.push(id);
    if (log.length > 30) log.shift();
    return true;
  }

  return {
    play,
    ids: Object.keys(SOUNDS),
    /** A gift came in: louder sound for a bigger moment. */
    gift(reached) {
      if (!giftOn) return false;
      if (reached === 'hype20' || reached === 'hype50' || reached === 'hype100') return play('fanfare');
      if (reached === 'break') return play('thunder');
      if (reached === 'big') return play('airhorn');
      if (reached === 'medium') return play('chime', { throttleMs: 300 });
      return play('coin', { throttleMs: 120 });
    },
    setGiftEnabled(on) {
      giftOn = !!on;
    },
    unlock() {
      if (ctx() && ac.state !== 'running') ac.resume().catch(() => {});
    },
    setEnabled(on) {
      enabled = !!on;
    },
    get enabled() {
      return enabled;
    },
    get running() {
      return !!ac && ac.state === 'running';
    },
    played: () => [...log],
  };
}
