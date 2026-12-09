let context;
let effectsBus;
let texture;
let rolling;
const activeEffects = new Map();
const santaGreeting = { path: new URL('./babbo-natale-oh-oh-oh.mp3?v=merry', import.meta.url) };
let music;
let resumeMusic = false;
let duckTimer;
let musicDuck = 1;
let santaSource;
let muted = false;
const volume = { effects: .74, music: .67 };

function initialize() {
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Audio) return;
  context = new Audio();
  const compressor = context.createDynamicsCompressor();
  effectsBus = context.createGain();
  effectsBus.gain.value = muted ? 0 : volume.effects;
  effectsBus.connect(compressor);
  compressor.connect(context.destination);

  texture = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const channel = texture.getChannelData(0);
  for (let i = 0; i < channel.length; i++) channel[i] = Math.random() * 2 - 1;
}

export function setAudioMuted(value) {
  muted = value;
  if (effectsBus) effectsBus.gain.value = muted ? 0 : volume.effects;
  if (muted) {
    resumeMusic = false;
    music?.pause();
  }
}

export function unlockAudio() {
  // Start native playback directly in the gesture, independently of Web Audio.
  const playing = playMusic();
  if (!muted) {
    try {
      if (!context) initialize();
      if (context) {
        preloadEffect(santaGreeting);
      }
      if (context && context.state !== 'running') void context.resume().catch(() => {});
    } catch { /* The slot stays playable without effects. */ }
  }
  return playing;
}

function preloadEffect(effect) {
  if (effect.loading) return effect.loading;
  effect.loading = fetch(effect.path, { signal: AbortSignal.timeout?.(3000) })
    .then(response => {
      if (!response.ok) throw new Error('Effetto audio non disponibile.');
      return response.arrayBuffer();
    })
    .then(bytes => context.decodeAudioData(bytes))
    .then(buffer => { effect.buffer = buffer; })
    .catch(() => { effect.loading = undefined; });
  return effect.loading;
}

export async function playMusic() {
  if (muted || document.hidden) return false;
  try {
    if (!music) {
      music = new Audio();
      music.preload = 'auto';
      music.loop = true;
      updateMusicVolume();
      music.src = new URL('./caro-babbo-freestyle.mp3', import.meta.url).href;
    } else if (!music.paused) {
      return true;
    }
    await music.play();
    if (document.hidden) {
      pauseBackgroundMusic();
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function pauseBackgroundMusic() {
  if (!music || music.paused) return;
  resumeMusic = !muted;
  music.pause();
}

function resumeForegroundMusic() {
  if (document.hidden || !resumeMusic) return;
  resumeMusic = false;
  void playMusic();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseBackgroundMusic();
  else resumeForegroundMusic();
});
window.addEventListener('pagehide', pauseBackgroundMusic);
window.addEventListener('pageshow', resumeForegroundMusic);

function duck(seconds, factor = .60) {
  if (muted || !music || music.paused) return;
  clearTimeout(duckTimer);
  musicDuck = factor;
  updateMusicVolume();
  duckTimer = setTimeout(() => {
    musicDuck = 1;
    updateMusicVolume();
  }, seconds * 1000);
}

function updateMusicVolume() {
  if (music) music.volume = volume.music * Math.min(musicDuck, santaSource ? .51 : 1);
}

function trackEffect(source, gain) {
  activeEffects.set(source, gain.gain);
  source.addEventListener('ended', () => activeEffects.delete(source), { once: true });
}

export function interruptEffects() {
  clearTimeout(duckTimer);
  musicDuck = 1;
  updateMusicVolume();
  if (!context) return;
  const time = context.currentTime;
  for (const [source, gain] of activeEffects) {
    try {
      if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(time);
      else gain.cancelScheduledValues(time);
      gain.setTargetAtTime(0, time, .006);
      source.stop(time + .03);
    } catch {
      source.disconnect();
    }
  }
  activeEffects.clear();
  rolling = null;
}

function tone(frequency, delay, duration, level, type = 'sine', ending = frequency) {
  if (muted || context?.state !== 'running') return;
  const time = context.currentTime + delay;
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, time);
  oscillator.frequency.exponentialRampToValueAtTime(ending, time + duration);
  envelope.gain.setValueAtTime(.0001, time);
  envelope.gain.exponentialRampToValueAtTime(level, time + .009);
  envelope.gain.exponentialRampToValueAtTime(.0001, time + duration);
  oscillator.connect(envelope).connect(effectsBus);
  trackEffect(oscillator, envelope);
  oscillator.start(time);
  oscillator.stop(time + duration);
}

function noise(delay, duration, level, frequency, width = 1) {
  if (muted || context?.state !== 'running') return;
  const time = context.currentTime + delay;
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const envelope = context.createGain();
  source.buffer = texture;
  source.loop = true;
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  filter.Q.value = width;
  envelope.gain.setValueAtTime(.0001, time);
  envelope.gain.exponentialRampToValueAtTime(level, time + Math.min(.035, duration / 3));
  envelope.gain.exponentialRampToValueAtTime(.0001, time + duration);
  source.connect(filter).connect(envelope).connect(effectsBus);
  trackEffect(source, envelope);
  source.start(time, Math.random());
  source.stop(time + duration);
}

export function startSound() {
  tone(122, 0, .22, .21, 'triangle', 58);
  tone(294, .055, .20, .09, 'triangle', 440);
  noise(0, .17, .17, 1280, .72);
  if (muted || context?.state !== 'running') return;
  if (rolling) endSpinSound();
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  const time = context.currentTime;
  source.buffer = texture;
  source.loop = true;
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(360, time);
  filter.frequency.exponentialRampToValueAtTime(900, time + .45);
  filter.Q.value = .63;
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(.095, time + .38);
  source.connect(filter).connect(gain).connect(effectsBus);
  trackEffect(source, gain);
  source.start();
  rolling = { source, gain };
}

export function endSpinSound() {
  if (!rolling) return;
  const time = context.currentTime;
  rolling.gain.gain.cancelScheduledValues(time);
  rolling.gain.gain.setTargetAtTime(0, time, .048);
  rolling.source.stop(time + .22);
  rolling = null;
}

export function tickSound() {
  noise(0, .032, .046, 1400, 1.5);
}

export function stopSound(index) {
  const note = [136, 155, 174, 195, 220][index];
  tone(note, 0, .15, .16, 'triangle', note * .61);
  tone(note * 4.1, .008, .076, .075);
  noise(0, .075, .14, 2330, .62);
}

export function bonusChime() {
  duck(1.25);
  tone(155, 0, .34, .18, 'triangle', 65);
  noise(0, .5, .15, 1600, .52);
  [523.25, 659.25, 783.99, 1046.5].forEach((hz, index) => {
    const delay = .04 + index * .095;
    for (const [ratio, duration, level] of [[1, .85, .23], [2.002, .58, .098], [2.73, .37, .064], [4.08, .19, .031]]) {
      tone(hz * ratio, delay, duration, level);
    }
    noise(delay, .07, .068, 3300, 1.6);
  });
}

export function missSound() {
  duck(.34, .68);
  [659.25, 523.25, 392].forEach((hz, index) => {
    const delay = index * .07;
    tone(hz, delay, .19, .15, 'triangle');
    tone(hz * 2, delay, .11, .035);
  });
}

export function bonusSuspenseSound() {
  duck(.95);
  tone(98, 0, .44, .17, 'triangle', 65);
  [392, 494, 587].forEach((note, index) => {
    tone(note, .17 + index * .2, .37, .1, 'sine', note * 1.04);
  });
  noise(.25, .6, .058, 1520, 1.2);
}

export function payoutSound() {
  duck(.56, .48);
  [659.25, 880, 1046.5, 1318.51].forEach((hz, index) => {
    const delay = index * .079;
    tone(hz, delay, .27, .22, 'triangle');
    tone(hz * 2, delay, .18, .06);
  });
  noise(.22, .21, .075, 2750, .72);
}

export function giftVictorySound(impact) {
  if (muted || context?.state !== 'running') return;
  duck(impact + .78, .54);
  if (impact) {
    [392, 493.88, 587.33].forEach((note, index) => {
      const time = Math.max(0, impact - (3 - index) * .077);
      tone(note, time, .28, .12);
      tone(note * 2.76, time, .12, .028);
    });
  }
  [392, 493.88, 587.33, 783.99].forEach((note, index) => {
    tone(note, impact + index * .014, .58, index === 3 ? .13 : .067);
  });
  tone(196, impact, .43, .14);
  tone(102, impact, .19, .15, 'sine', 51);
  tone(783.99 * 2.76, impact + .042, .18, .031);
  tone(1174.66, impact + .19, .43, .05);
}

export function bonusOpeningSound(beats) {
  duck(beats.at(-1) / 1000 - .06);
  noise(.015, .65, .086, 970, .66);
  const notes = [262, 392, 523];
  beats.forEach((beat, column) => {
    const time = beat / 1000;
    tone(112, time, .15, .16, 'triangle', 49);
    tone(notes[column], time, .26, .13);
    tone(notes[column] * 2, time, .22, .066);
    noise(time, .075, .13, 1750, .9);
  });
}

export function slotEntrySound() {
  duck(.46);
  tone(152, 0, .13, .14, 'triangle', 82);
  noise(.045, .34, .071, 1530, .75);
  [523.25, 659.25, 783.99].forEach((note, index) => {
    const time = .16 + index * .085;
    tone(note, time, .34, .12);
    tone(note * 2.01, time, .22, .038);
  });
}

export async function playSantaLaugh() {
  if (muted || santaSource || context?.state !== 'running') return;
  await preloadEffect(santaGreeting);
  if (muted || santaSource || context.state !== 'running' || !santaGreeting.buffer) return;
  const source = context.createBufferSource();
  source.buffer = santaGreeting.buffer;
  source.connect(effectsBus);
  source.addEventListener('ended', () => {
    santaSource = undefined;
    updateMusicVolume();
  }, { once: true });
  source.start();
  santaSource = source;
  updateMusicVolume();
}
