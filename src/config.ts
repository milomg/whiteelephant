export const BPM = 128;
export const BEAT = 60 / BPM;
export const OFFSET = 1.982;
/** World units travelled per beat by a bullet with speed 1 (matches the original 100 / (5 * beat) per second). */
export const UNIT = 20;

export const ARENA = { minX: -50, maxX: 50, minY: -25, maxY: 25 };
export const PLAYER_PAD = 3;

export const beatTime = (b: number) => OFFSET + b * BEAT;
export const timeBeat = (t: number) => (t - OFFSET) / BEAT;

/** Wrapping-paper colours for presents. */
export const COL = {
  red: 0xe63946,
  gold: 0xffb703,
  mint: 0x2ec4b6,
  pink: 0xff70a6,
  sky: 0x4cc9f0,
  violet: 0x9b5de5,
  orange: 0xfb8500,
  lime: 0x8ac926,
};

export interface Section {
  beat: number;
  name: string;
  /** 0..1, drives how hard the scenery reacts to the beat. */
  energy: number;
}

// Derived from per-bar RMS + onset analysis of roundtablerival.mp3.
export const SECTIONS: Section[] = [
  { beat: 0, name: "Intro", energy: 0.55 },
  { beat: 32, name: "First Drop", energy: 1 },
  { beat: 60, name: "Fill", energy: 0.7 },
  { beat: 64, name: "Petals", energy: 0.35 },
  { beat: 92, name: "Blossom", energy: 0.6 },
  { beat: 124, name: "Breath", energy: 0.2 },
  { beat: 128, name: "Second Drop", energy: 1 },
  { beat: 160, name: "Carousel", energy: 0.45 },
  { beat: 188, name: "Whirl", energy: 0.8 },
  { beat: 192, name: "Snowflakes", energy: 1 },
  { beat: 220, name: "Fill", energy: 0.7 },
  { beat: 224, name: "Storm", energy: 1 },
  { beat: 252, name: "Breath", energy: 0.2 },
  { beat: 256, name: "Third Drop", energy: 1 },
  { beat: 288, name: "Snowfall", energy: 0.3 },
  { beat: 320, name: "Fireworks", energy: 0.7 },
  { beat: 348, name: "Silence", energy: 0 },
  { beat: 352, name: "Finale", energy: 1 },
  { beat: 416, name: "Outro", energy: 0.2 },
];

export function sectionAt(beat: number): { index: number; section: Section } {
  let index = 0;
  for (let i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].beat <= beat) index = i;
  return { index, section: SECTIONS[index] };
}

export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
