export const soundIds = ["zen", "chime", "crystal", "wood", "alarm", "digital", "silent"] as const;
export type Sound = (typeof soundIds)[number];
export type SoundPreferences = {
  focus: Sound;
  short: Sound;
  long: Sound;
  ticking: boolean;
  muted: boolean;
  volume: number;
};

export const quiet: SoundPreferences = {
  focus: "silent", short: "silent", long: "silent", ticking: false, muted: false, volume: 60,
};

// Original non-musical sound effects. Frequencies are simultaneous resonances,
// or identical pulses for the alarm. Every voice decays and stops on its own.
type Voice = [hz: number, seconds: number, level: number, delay?: number, wave?: OscillatorType];
const voices: Record<Sound | "tick", Voice[]> = {
  zen: [[442, 2.3, 0.22], [1165, 1.45, 0.09], [1840, 0.54, 0.04]],
  chime: [[710, 1.25, 0.18], [714, 1.05, 0.12], [1435, 0.62, 0.045]],
  crystal: [[1221, 1.4, 0.17], [1857, 0.93, 0.075], [3091, 0.6, 0.04]],
  wood: [[516, 0.14, 0.26, 0, "triangle"], [1083, 0.07, 0.1], [2170, 0.032, 0.06]],
  alarm: [0, 0.23, 0.46, 0.69].map((delay) => [834, 0.18, 0.14, delay, "square"]),
  digital: [[960, 0.17, 0.18, 0, "triangle"], [960, 0.17, 0.18, 0.2, "triangle"]],
  tick: [[1460, 0.032, 0.055], [780, 0.04, 0.04]],
  silent: [],
};

export function synthesize(output: AudioNode, sound: Sound | "tick") {
  const ctx = output.context;
  const start = ctx.currentTime;
  for (const [hz, length, peak, delay = 0, wave = "sine"] of voices[sound]) {
    const oscillator = ctx.createOscillator();
    const envelope = ctx.createGain();
    const at = start + delay;
    oscillator.type = wave;
    oscillator.frequency.value = hz;
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(peak, at + 0.004);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + length);
    oscillator.connect(envelope).connect(output);
    oscillator.start(at);
    oscillator.stop(at + length + 0.01);
  }
}

let context: AudioContext | undefined;
let master: GainNode | undefined;
const listeners = new Set<() => void>();
function changed() {
  listeners.forEach((listener) => listener());
}
export function observeSound(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const soundReady = () => context?.state === "running";
export const audible = (audio: SoundPreferences) => !audio.muted && audio.volume > 0;
export function setVolume(audio: SoundPreferences) {
  if (master) master.gain.value = audible(audio) ? audio.volume / 100 : 0;
}

// Only call from an actual gesture. Never queue a past cue for the next unlock.
export async function unlockSound(audio: SoundPreferences) {
  if (!audible(audio) || !window.AudioContext) return false;
  try {
    if (!context || context.state === "closed") {
      context = new AudioContext();
      context.onstatechange = changed;
      master = context.createGain();
      master.connect(context.destination);
    }
    setVolume(audio);
    if (!soundReady()) {
      await Promise.race([
        context.resume(),
        new Promise<void>((resolve) => window.setTimeout(resolve, 600)),
      ]);
    }
    return soundReady();
  } catch {
    return false;
  }
}

export function playSound(sound: Sound | "tick") {
  if (master && soundReady()) synthesize(master, sound);
}

export function closeSound() {
  if (context) {
    context.onstatechange = null;
    void context.close().catch(() => {});
  }
  context = undefined;
  master = undefined;
}

export function playAmbient(sound: "brown" | "rain") {
  if (!master || !context || !soundReady()) return;
  const buffer = context.createBuffer(1, context.sampleRate * 4, context.sampleRate);
  const samples = buffer.getChannelData(0);
  let previous = 0;
  for (let i = 0; i < samples.length; i++) {
    const noise = Math.random() * 2 - 1;
    previous = (previous + 0.02 * noise) / 1.02;
    samples[i] = sound === "brown" ? previous * 0.5 : noise * 0.045;
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(master);
  source.start();
  return () => source.stop();
}
