export interface Difficulty {
  /** Multiplies present counts in the generated patterns (speed rises gently with it). */
  density: number;
  /** 0-4: aimed shots added on the beat (see pressure() in chart.ts). */
  pressure: number;
}

export const DIFFICULTY: Record<number, Difficulty> = {
  32: { density: 1.5, pressure: 4 }, // First Drop
  60: { density: 1.5, pressure: 2 }, // Fill
  64: { density: 1.5, pressure: 1 }, // Petals
  92: { density: 1.5, pressure: 2 }, // Blossom
  124: { density: 1.5, pressure: 0 }, // Breath
  128: { density: 1.25, pressure: 0 }, // Second Drop
  160: { density: 1.5, pressure: 1 }, // Carousel
  188: { density: 1.5, pressure: 3 }, // Whirl
  192: { density: 1.5, pressure: 4 }, // Snowflakes
  220: { density: 1.5, pressure: 2 }, // Fill
  224: { density: 1.5, pressure: 4 }, // Storm
  252: { density: 1.5, pressure: 0 }, // Breath
  256: { density: 1.5, pressure: 4 }, // Third Drop
  288: { density: 1.5, pressure: 1 }, // Snowfall
  320: { density: 1.5, pressure: 2 }, // Fireworks
  352: { density: 1.5, pressure: 4 }, // Finale
};
