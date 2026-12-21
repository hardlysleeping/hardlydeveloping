/**
 * Optional synthesized studio sound feedback.
 *
 * The engine is deliberately silent and lazy: constructing it creates nothing,
 * and no AudioContext is requested until the player explicitly opts in through
 * enable()/toggle() from a click gesture. Every cue is built from oscillators
 * and gain envelopes — there are no audio assets, URLs or network requests.
 */

export const SOUND_CUE_NAMES = Object.freeze([
  "stamp_tick",
  "coin_tick",
  "delivery_chime",
  "flop_tone",
] as const);

export type SoundCue = (typeof SOUND_CUE_NAMES)[number];

export type AudioParamLike = {
  value: number;
  setValueAtTime?: (value: number, startTime: number) => unknown;
  linearRampToValueAtTime?: (value: number, endTime: number) => unknown;
  exponentialRampToValueAtTime?: (value: number, endTime: number) => unknown;
};

export type AudioNodeLike = {
  connect?: (destination: unknown) => unknown;
  disconnect?: () => unknown;
};

export type OscillatorLike = AudioNodeLike & {
  type?: string;
  frequency: AudioParamLike;
  start?: (when?: number) => unknown;
  stop?: (when?: number) => unknown;
  onended?: (() => void) | null;
};

export type GainLike = AudioNodeLike & {
  gain: AudioParamLike;
};

export type AudioContextLike = {
  currentTime: number;
  state?: string;
  destination: unknown;
  createOscillator: () => OscillatorLike;
  createGain: () => GainLike;
  resume?: () => unknown;
  suspend?: () => unknown;
  close?: () => unknown;
};

export type AudioContextFactory = () => AudioContextLike | null;

export type SoundOptions = Readonly<{
  /** Test seam; defaults to the browser AudioContext constructor when present. */
  contextFactory?: AudioContextFactory;
}>;

export type FeedbackSound = Readonly<{
  readonly enabled: boolean;
  readonly disposed: boolean;
  readonly contextState: string | null;
  enable(): boolean;
  disable(): void;
  toggle(): boolean;
  play(cue: SoundCue, volume?: number): boolean;
  dispose(): void;
}>;

type FrequencyPoint = Readonly<{
  at: number;
  hz: number;
  ramp: boolean;
}>;

type CueSpec = Readonly<{
  wave: string;
  duration: number;
  peak: number;
  frequency: readonly FrequencyPoint[];
}>;

function point(at: number, hz: number, ramp: boolean): FrequencyPoint {
  return Object.freeze({ at, hz, ramp });
}

const SOUND_SYNTH: Readonly<Record<SoundCue, CueSpec>> = Object.freeze({
  stamp_tick: Object.freeze({
    wave: "square",
    duration: 0.12,
    peak: 0.22,
    frequency: Object.freeze([point(0, 180, false), point(0.12, 90, true)]),
  }),
  coin_tick: Object.freeze({
    wave: "triangle",
    duration: 0.08,
    peak: 0.14,
    frequency: Object.freeze([point(0, 1760, false), point(0.08, 1320, true)]),
  }),
  delivery_chime: Object.freeze({
    wave: "sine",
    duration: 0.45,
    peak: 0.2,
    frequency: Object.freeze([
      point(0, 523.25, false),
      point(0.09, 659.25, false),
      point(0.24, 783.99, true),
    ]),
  }),
  flop_tone: Object.freeze({
    wave: "sawtooth",
    duration: 0.4,
    peak: 0.16,
    frequency: Object.freeze([point(0, 330, false), point(0.4, 165, true)]),
  }),
});

type AudioContextCtor = new () => AudioContextLike;

function defaultContextFactory(): AudioContextLike | null {
  const scope = globalThis as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  if (typeof Ctor !== "function") return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function ignoreRejection(result: unknown): void {
  if (result && typeof (result as { catch?: unknown }).catch === "function") {
    (result as Promise<unknown>).catch(() => {});
  }
}

function setParam(param: AudioParamLike, value: number, time: number): void {
  if (typeof param.setValueAtTime === "function") {
    param.setValueAtTime(value, time);
  } else {
    param.value = value;
  }
}

function rampParam(
  param: AudioParamLike,
  kind: "linear" | "exponential",
  value: number,
  time: number,
): void {
  if (kind === "linear") {
    if (typeof param.linearRampToValueAtTime === "function") {
      param.linearRampToValueAtTime(value, time);
    } else {
      param.value = value;
    }
    return;
  }
  if (typeof param.exponentialRampToValueAtTime === "function") {
    param.exponentialRampToValueAtTime(value, time);
  } else {
    param.value = value;
  }
}

type Voice = {
  oscillator: OscillatorLike;
  gain: GainLike;
};

export function createFeedbackSound(options: SoundOptions = {}): FeedbackSound {
  const factory = options.contextFactory ?? defaultContextFactory;
  let enabled = false;
  let disposed = false;
  let context: AudioContextLike | null = null;
  let master: GainLike | null = null;
  const voices = new Set<Voice>();

  function stopAllVoices(): void {
    for (const voice of [...voices]) {
      voices.delete(voice);
      try {
        voice.oscillator.onended = null;
      } catch {
        // A partially closed context may refuse handler updates.
      }
      try {
        if (typeof voice.oscillator.stop === "function")
          voice.oscillator.stop();
      } catch {
        // Stopping an already stopped voice is harmless.
      }
      try {
        voice.oscillator.disconnect?.();
      } catch {
        // Disconnect is best-effort cleanup.
      }
      try {
        voice.gain.disconnect?.();
      } catch {
        // Disconnect is best-effort cleanup.
      }
    }
  }

  function ensureContext(): AudioContextLike | null {
    if (context) return context;
    let created: AudioContextLike | null = null;
    try {
      created = factory();
    } catch {
      created = null;
    }
    if (!created) return null;
    let createdMaster: GainLike | null = null;
    try {
      createdMaster = created.createGain();
      createdMaster.gain.value = 1;
      createdMaster.connect?.(created.destination);
      setParam(createdMaster.gain, 1, created.currentTime);
    } catch {
      if (createdMaster) {
        try {
          createdMaster.disconnect?.();
        } catch {
          // Ignore cleanup failures while discarding a half-built graph.
        }
      }
      try {
        ignoreRejection(created.close?.());
      } catch {
        // Ignore close failures; the engine remains silent.
      }
      return null;
    }
    context = created;
    master = createdMaster;
    return context;
  }

  function enable(): boolean {
    if (disposed) return false;
    const ctx = ensureContext();
    if (!ctx || !master) return false;
    try {
      setParam(master.gain, 1, ctx.currentTime);
      if (ctx.state !== "running") ignoreRejection(ctx.resume?.());
      enabled = true;
      return true;
    } catch {
      enabled = false;
      return false;
    }
  }

  function disable(): void {
    enabled = false;
    stopAllVoices();
    if (!context || !master) return;
    try {
      setParam(master.gain, 0, context.currentTime);
    } catch {
      // Muting is best-effort; active voices are already stopped.
    }
    try {
      ignoreRejection(context.suspend?.());
    } catch {
      // A context without suspend still stays muted through the master gain.
    }
  }

  function toggle(): boolean {
    if (disposed) return false;
    if (enabled) {
      disable();
      return false;
    }
    return enable();
  }

  function play(cue: SoundCue, volume = 1): boolean {
    if (disposed || !enabled || !context || !master) return false;
    if (!SOUND_CUE_NAMES.includes(cue)) return false;
    if (typeof volume !== "number" || !Number.isFinite(volume)) return false;
    const level = Math.min(1, Math.max(0, volume));
    if (level <= 0) return false;
    const spec = SOUND_SYNTH[cue];
    const ctx = context;
    const output = master;
    const now = ctx.currentTime;
    const end = now + spec.duration;
    let oscillator: OscillatorLike | null = null;
    let gain: GainLike | null = null;
    try {
      const createdOscillator = ctx.createOscillator();
      oscillator = createdOscillator;
      const createdGain = ctx.createGain();
      gain = createdGain;
      createdOscillator.type = spec.wave;
      const [first, ...rest] = spec.frequency;
      setParam(createdOscillator.frequency, first.hz, now + first.at);
      for (const entry of rest) {
        if (entry.ramp) {
          rampParam(
            createdOscillator.frequency,
            "exponential",
            entry.hz,
            now + entry.at,
          );
        } else {
          setParam(createdOscillator.frequency, entry.hz, now + entry.at);
        }
      }
      setParam(createdGain.gain, 0.0001, now);
      rampParam(createdGain.gain, "linear", spec.peak * level, now + 0.008);
      rampParam(createdGain.gain, "exponential", 0.0001, end);
      createdOscillator.connect?.(createdGain);
      createdGain.connect?.(output);
      const voice: Voice = { oscillator: createdOscillator, gain: createdGain };
      voices.add(voice);
      createdOscillator.onended = () => {
        voices.delete(voice);
        try {
          createdOscillator.disconnect?.();
        } catch {
          // Already disconnected by dispose or mute.
        }
        try {
          createdGain.disconnect?.();
        } catch {
          // Already disconnected by dispose or mute.
        }
      };
      createdOscillator.start?.(now);
      createdOscillator.stop?.(end + 0.01);
      return true;
    } catch {
      if (oscillator) {
        try {
          oscillator.stop?.();
        } catch {
          // Ignore stop failures on a half-created voice.
        }
        try {
          oscillator.disconnect?.();
        } catch {
          // Ignore disconnect failures on a half-created voice.
        }
      }
      if (gain) {
        try {
          gain.disconnect?.();
        } catch {
          // Ignore disconnect failures on a half-created voice.
        }
      }
      return false;
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    enabled = false;
    stopAllVoices();
    const ctx = context;
    const masterNode = master;
    context = null;
    master = null;
    if (masterNode) {
      try {
        masterNode.disconnect?.();
      } catch {
        // Ignore disconnect failures while tearing down.
      }
    }
    if (ctx) {
      try {
        ignoreRejection(ctx.close?.());
      } catch {
        // Ignore close failures while tearing down.
      }
    }
  }

  return Object.freeze({
    get enabled() {
      return enabled;
    },
    get disposed() {
      return disposed;
    },
    get contextState() {
      return context?.state ?? null;
    },
    enable,
    disable,
    toggle,
    play,
    dispose,
  });
}
