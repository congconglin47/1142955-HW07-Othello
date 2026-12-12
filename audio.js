// A small original score in 4/4. One step is an eighth note, 0 is a rest.
function createSoundtrack() {
  const harmony = [
    [50, 57, 61, 66], [45, 52, 59, 64], [47, 54, 57, 62], [43, 50, 57, 59],
    [42, 49, 57, 61], [47, 54, 62, 66], [43, 50, 57, 62], [45, 52, 59, 64]
  ];
  const melody = [
    [78,0,0,76,74,0,69,0], [73,0,0,0,71,0,69,0],
    [66,0,69,0,74,0,76,0], [71,0,0,0,0,0,69,71],
    [73,0,0,69,76,0,0,0], [74,0,0,0,69,0,66,0],
    [67,0,69,0,71,0,74,0], [73,0,0,0,0,0,0,0],
    [69,0,74,0,78,0,81,0], [80,0,0,0,76,0,73,0],
    [74,0,78,0,76,0,74,0], [71,0,0,0,0,0,0,0],
    [69,0,0,0,73,0,76,0], [78,0,0,76,74,0,69,0],
    [71,0,74,0,69,0,67,0], [69,0,0,0,0,0,73,0]
  ];
  let ctx, musicBus, fxBus, timer, nextNote, step = 0;
  let music = true, effects = true, active = true;

  function note(bus, midi, start, duration, volume, wave = 'triangle', slide = 0) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    osc.frequency.setValueAtTime(frequency, start);
    if (slide) osc.frequency.exponentialRampToValueAtTime(frequency * slide, start + duration);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + Math.min(duration / 6, .025));
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    osc.connect(gain).connect(bus);
    osc.start(start);
    osc.stop(start + duration + .02);
  }

  function schedule() {
    if (nextNote < ctx.currentTime) nextNote = ctx.currentTime + .03;
    while (nextNote < ctx.currentTime + .18) {
      const bar = Math.floor(step / 8);
      const beat = step % 8;
      const chord = harmony[bar % harmony.length];
      if (!beat) note(musicBus, chord[0] - 12, nextNote, 3, .09, 'sine');
      const arpeggio = [0, 1, 2, 3, 1, 2, 3, 2][beat];
      note(musicBus, chord[arpeggio], nextNote, 1.15, .037);
      const pitch = melody[bar][beat];
      if (pitch) {
        note(musicBus, pitch, nextNote, 1.55, .053);
        note(musicBus, pitch + 12, nextNote, .45, .008, 'sine');
        note(musicBus, pitch, nextNote + .54, 1, .012, 'sine');
      }
      step = (step + 1) % (melody.length * 8);
      nextNote += .36;
    }
  }

  function sync() {
    if (!ctx) return;
    const playing = active && !document.hidden;
    musicBus.gain.setTargetAtTime(playing && music ? 1 : 0, ctx.currentTime, .035);
    fxBus.gain.setTargetAtTime(playing && effects ? 1 : 0, ctx.currentTime, .008);
    if (playing && music && !timer) {
      nextNote = ctx.currentTime + .1;
      schedule();
      timer = setInterval(schedule, 100);
    } else if (!playing || !music) {
      clearInterval(timer);
      timer = null;
    }
  }

  // Browsers require a user action before sound can start.
  function unlock() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    if (!ctx) {
      ctx = new Audio();
      musicBus = ctx.createGain();
      fxBus = ctx.createGain();
      musicBus.connect(ctx.destination);
      fxBus.connect(ctx.destination);
      sync();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function play(name, offset = 0) {
    if (!ctx || !effects || !active || document.hidden) return;
    const when = ctx.currentTime + offset;
    if (name === 'black' || name === 'white') {
      note(fxBus, name === 'black' ? 63 : 70, when, .12, .23, 'triangle', .27);
      note(fxBus, 88, when, .046, .08, 'sine', .3);
    } else if (name === 'flip') {
      note(fxBus, 76, when, .115, .095, 'triangle', 1.45);
    } else {
      const tunes = { win: [74,78,81,86], loss: [74,71,69,62], draw: [69,74,69], new: [69,74], tap: [81] };
      tunes[name].forEach((pitch, i) => note(fxBus, pitch, when + i * .13, .34, .09));
    }
  }

  function setActive(value) {
    active = value;
    if (!value) step = 0;
    sync();
  }

  document.addEventListener('visibilitychange', sync);
  document.addEventListener('click', unlock, { capture: true });
  document.addEventListener('keydown', unlock, { capture: true });
  for (const type of ['music', 'sound']) {
    const button = document.getElementById('toggle-' + type);
    button.addEventListener('click', () => {
      const on = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(on));
      if (type === 'music') music = on;
      else effects = on;
      sync();
      if (type === 'sound' && on) play('tap');
    });
  }
  return { play, setActive };
}
