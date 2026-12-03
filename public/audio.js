let context;
let effectsBus;
let texture;
let rolling;
let santaLaughLoad;
let santaLaughBuffer;
const tracks = { base: '/ritmo-del-pratello.mp3', bonus: '/turbo-santa.mp3' };
let music;
let musicTrack;
let musicStarted = false;
let duckTimer;
let musicScene = 'base';
let soundEnabled = true;
let musicEnabled = true;
const volume = { effects: .82, music: .54 };

function initialize() {
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Audio) return;
  context = new Audio();
  const compressor = context.createDynamicsCompressor();
  effectsBus = context.createGain();
  effectsBus.gain.value = soundEnabled ? volume.effects : 0;
  effectsBus.connect(compressor);
  compressor.connect(context.destination);

  texture = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const channel = texture.getChannelData(0);
  for (let i = 0; i < channel.length; i++) channel[i] = Math.random() * 2 - 1;
}

export function audioEnabled(sound, music) {
  soundEnabled = sound;
  musicEnabled = music;
  if (!music) return;
  if (!musicEnabled) music.pause();
}

export function unlockAudio() {
  // Start native playback directly in the gesture, independently of Web Audio.
  const playing = playMusic();
  if (soundEnabled) {
    try {
      if (!context) initialize();
      if (context && !santaLaughLoad) {
        // SantaClaus_HoHoHo by Bollenator (CC0), https://freesound.org/s/325180/
        santaLaughLoad = fetch('/babbo-natale-oh-oh-oh.mp3?v=merry')
          .then(response => {
            if (!response.ok) throw new Error('Audio del Bonus non disponibile.');
            return response.arrayBuffer();
          })
          .then(bytes => context.decodeAudioData(bytes))
          .then(buffer => { santaLaughBuffer = buffer; })
          .catch(() => { santaLaughLoad = undefined; });
      }
      if (context && context.state !== 'running') void context.resume().catch(() => {});
    } catch { /* The slot stays playable without effects. */ }
  }
  return playing;
}

export function setMusicScene(scene) {
  if (scene === musicScene) return;
  musicScene = scene;
  if (musicStarted) void playMusic();
}

async function playMusic() {
  if (!musicEnabled) return false;
  try {
    if (!music) {
      music = new Audio();
      music.preload = 'auto';
      music.loop = true;
      music.volume = volume.music;
    }
    if (musicTrack !== musicScene) {
      musicTrack = musicScene;
      music.src = tracks[musicScene];
    }
    await music.play();
    musicStarted = true;
    return true;
  } catch {
    return false;
  }
}

function duck(seconds) {
  if (!soundEnabled || !musicEnabled || !music || music.paused) return;
  clearTimeout(duckTimer);
  music.volume = volume.music * .36;
  duckTimer = setTimeout(() => { music.volume = volume.music; }, seconds * 1000);
}

function tone(frequency, delay, duration, level, type = 'sine', ending = frequency) {
  if (!soundEnabled || context?.state !== 'running') return;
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
  oscillator.start(time);
  oscillator.stop(time + duration);
}

function noise(delay, duration, level, frequency, width = 1) {
  if (!soundEnabled || context?.state !== 'running') return;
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
  source.start(time, Math.random());
  source.stop(time + duration);
}

export function startSound() {
  tone(122, 0, .22, .21, 'triangle', 58);
  tone(294, .055, .20, .09, 'triangle', 440);
  noise(0, .17, .17, 1280, .72);
  if (!soundEnabled || context?.state !== 'running') return;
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

function shout() {
  const start = context.currentTime + .06;
  const voice = context.createOscillator();
  const level = context.createGain();
  voice.type = 'sawtooth';
  voice.frequency.setValueAtTime(165, start);
  voice.frequency.exponentialRampToValueAtTime(237, start + .08);
  voice.frequency.exponentialRampToValueAtTime(181, start + .27);
  voice.frequency.exponentialRampToValueAtTime(102, start + .43);
  level.gain.setValueAtTime(.0001, start);
  level.gain.exponentialRampToValueAtTime(.64, start + .04);
  level.gain.setValueAtTime(.46, start + .24);
  level.gain.exponentialRampToValueAtTime(.0001, start + .46);
  for (const [frequency, strength] of [[790, .72], [1220, .48], [2620, .26]]) {
    const formant = context.createBiquadFilter();
    const mix = context.createGain();
    formant.type = 'bandpass';
    formant.frequency.value = frequency;
    formant.Q.value = 3.8;
    mix.gain.value = strength;
    voice.connect(formant).connect(mix).connect(level);
  }
  level.connect(effectsBus);
  noise(0, .105, .19, 3050, 1.15);
  noise(.26, .24, .12, 1180, 1.15);
  voice.start(start);
  voice.stop(start + .46);
}

function trombone() {
  const now = context.currentTime;
  [392, 370, 349, 261.63].forEach((note, index) => {
    const time = now + index * .145;
    const held = index === 3;
    const end = time + (held ? .43 : .128);
    const brass = context.createOscillator();
    const mute = context.createBiquadFilter();
    const level = context.createGain();
    brass.type = 'sawtooth';
    brass.frequency.setValueAtTime(note * 1.05, time);
    brass.frequency.exponentialRampToValueAtTime(note, time + .035);
    brass.frequency.exponentialRampToValueAtTime(note * (held ? .79 : .96), end);
    mute.type = 'lowpass';
    mute.Q.value = 2.4;
    mute.frequency.setValueAtTime(590, time);
    mute.frequency.exponentialRampToValueAtTime(held ? 1380 : 1850, time + .035);
    mute.frequency.exponentialRampToValueAtTime(430, end);
    level.gain.setValueAtTime(.0001, time);
    level.gain.linearRampToValueAtTime(.27, time + .025);
    level.gain.exponentialRampToValueAtTime(.14, end - .05);
    level.gain.exponentialRampToValueAtTime(.0001, end);
    brass.connect(mute).connect(level).connect(effectsBus);
    brass.start(time);
    brass.stop(end);
  });
}

const missEffects = [[shout, 530], [trombone, 880]];
let nextMiss = 0;

export function missSound() {
  const [effect, duration] = missEffects[nextMiss];
  nextMiss = (nextMiss + 1) % missEffects.length;
  if (soundEnabled && context?.state === 'running') {
    duck(duration / 1000);
    effect();
  }
  return duration;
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
  duck(.65);
  [659.25, 880, 1046.5, 1318.51].forEach((hz, index) => {
    const delay = index * .079;
    tone(hz, delay, .27, .16, 'triangle');
    tone(hz * 2, delay, .18, .049);
  });
  noise(.22, .21, .075, 2750, .72);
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

export function playSantaLaugh() {
  if (!soundEnabled || context?.state !== 'running' || !santaLaughBuffer) return;
  duck(santaLaughBuffer.duration);
  const voice = context.createBufferSource();
  voice.buffer = santaLaughBuffer;
  voice.connect(effectsBus);
  voice.start();
}

export function winSound() {
  duck(2);
  noise(0, 1.78, .14, 1040, .62);
  for (const [i, hz] of [392, 392, 523.25, 587.33, 523.25].entries()) {
    const delay = i * .24;
    for (const detune of [.989, 1, 1.014]) {
      tone(hz * detune, delay, .39, .061, 'triangle');
      tone(hz * detune / 2, delay, .35, .036, 'triangle');
    }
    tone(hz * 1.997, delay, .23, .052);
  }
  for (const hz of [130.81, 261.63, 329.63, 392, 523.25]) tone(hz, 1.04, .85, .063);
  for (let i = 0; i < 5; i++) noise(1.34 + i * .066, .078, .08, 2350, .84);
}
