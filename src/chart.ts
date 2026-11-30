import { ARENA, BEAT, COL, SECTIONS, UNIT, beatTime, mulberry32, sectionAt } from "./config";
import { DIFFICULTY, Difficulty } from "./difficulty";

/**
 * A bullet's position is a pure function of song time (except aimed bullets, whose
 * direction is locked in the first frame they exist). Coordinates are screen space:
 * +x is right, bullets mostly enter from the right edge.
 * Velocities are in "speed units": 1 = UNIT world units per beat.
 */
export interface Bullet {
  t: number; // spawn time, seconds
  x: number;
  y: number;
  vx: number;
  vy: number;
  acc: number; // speed growth per beat (k = u + acc*u^2/2)
  curve: number; // velocity rotation, radians per beat
  waveAmp: number; // perpendicular sine offset, world units
  waveFreq: number; // cycles per beat
  wavePhase: number;
  // orbit: the bullet circles a centre that itself moves with (vx, vy) — spinning formations
  orbR: number; // start radius, world units
  orbA0: number;
  orbW: number; // radians per beat
  orbGrow: number; // radius growth, speed units
  aim: boolean;
  aimOff: number;
  life: number; // beats
  color: number;
  pattern: number; // wrapping paper pattern 0..3
  spinX: number;
  spinY: number;
  // derived / runtime
  entryU: number; // age in beats at which it first becomes visible
  rvx: number;
  rvy: number;
  aimed: boolean;
  grazed: boolean;
}

export const DEFAULT_LIFE = 40;
const TAU = Math.PI * 2;

export function bulletPos(b: Bullet, u: number, out: { x: number; y: number }, avx = b.rvx, avy = b.rvy) {
  const vx = b.aim ? avx : b.vx;
  const vy = b.aim ? avy : b.vy;
  let dx: number, dy: number;
  if (b.orbR !== 0 || b.orbGrow !== 0) {
    const a = b.orbA0 + b.orbW * u;
    const r = b.orbR + b.orbGrow * u * UNIT;
    out.x = b.x + vx * u * UNIT + Math.cos(a) * r;
    out.y = b.y + vy * u * UNIT + Math.sin(a) * r;
    return;
  }
  if (b.curve !== 0) {
    const w = b.curve;
    const s = Math.sin(w * u);
    const c = 1 - Math.cos(w * u);
    dx = (s * vx - c * vy) / w;
    dy = (c * vx + s * vy) / w;
  } else {
    const k = u + 0.5 * b.acc * u * u;
    dx = vx * k;
    dy = vy * k;
  }
  let px = b.x + dx * UNIT;
  let py = b.y + dy * UNIT;
  if (b.waveAmp !== 0) {
    const sp = Math.hypot(vx, vy) || 1;
    const off = b.waveAmp * Math.sin(TAU * b.waveFreq * u + b.wavePhase);
    px += (-vy / sp) * off;
    py += (vx / sp) * off;
  }
  out.x = px;
  out.y = py;
}

export function aimVelocity(b: Bullet, px: number, py: number): [number, number] {
  const a = Math.atan2(py - b.y, px - b.x) + b.aimOff;
  const s = Math.hypot(b.vx, b.vy);
  return [Math.cos(a) * s, Math.sin(a) * s];
}

export function resolveAim(b: Bullet, px: number, py: number) {
  [b.rvx, b.rvy] = aimVelocity(b, px, py);
  b.aimed = true;
}

const easeOutBack = (x: number) => 1 + 2.4 * Math.pow(x - 1, 3) + 1.4 * Math.pow(x - 1, 2);

/** Visual scale of a present at age u (beats): pops in when spawned on-screen, folds away before expiring. */
export function presentScale(b: Bullet, u: number) {
  let s = b.entryU < 0.05 ? easeOutBack(Math.min(1, u / 0.18)) : 1;
  if (b.life < DEFAULT_LIFE) s *= Math.min(1, (b.life - u) / 0.35);
  return s;
}
/** Below this scale a present doesn't count as a hit. */
export const HITTABLE_SCALE = 0.35;
export const HIT_R = 1.5;

export const inArena = (x: number, y: number, m = 0) =>
  x > ARENA.minX - m && x < ARENA.maxX + m && y > ARENA.minY - m && y < ARENA.maxY + m;

// ---------------------------------------------------------------------------
// Builder

type Opts = Partial<
  Pick<
    Bullet,
    "acc" | "curve" | "waveAmp" | "waveFreq" | "wavePhase" | "orbR" | "orbA0" | "orbW" | "orbGrow" | "life" | "color" | "pattern" | "aim" | "aimOff"
  >
>;

let rng = mulberry32(1225);
let out: Bullet[] = [];
let diffTable: Record<number, Difficulty> = DIFFICULTY;
let raw = false; // true while emitting the hand-made intro patterns, which are never scaled

const diffAt = (beat: number) => diffTable[sectionAt(beat).section.beat]?.density ?? 1;
/** Scale a present count by the section's difficulty. */
const cnt = (beat: number, n: number) => Math.max(1, Math.round(n * diffAt(beat)));
const speedAt = (beat: number) => 1 + (diffAt(beat) - 1) * 0.3;
let style = { color: COL.mint, pattern: 0 };

function setStyle(color: number, pattern: number) {
  style = { color, pattern };
}

/** beat: spawn beat; x/y: screen position; vx/vy: speed units. */
function shot(beat: number, x: number, y: number, vx: number, vy: number, o: Opts = {}): Bullet {
  if (!raw) {
    const k = speedAt(beat);
    vx *= k;
    vy *= k;
    if (o.orbGrow) o = { ...o, orbGrow: o.orbGrow * k };
  }
  const b: Bullet = {
    t: beatTime(beat),
    x,
    y,
    vx,
    vy,
    acc: o.acc ?? 0,
    curve: o.curve ?? 0,
    waveAmp: o.waveAmp ?? 0,
    waveFreq: o.waveFreq ?? 0,
    wavePhase: o.wavePhase ?? 0,
    orbR: o.orbR ?? 0,
    orbA0: o.orbA0 ?? 0,
    orbW: o.orbW ?? 0,
    orbGrow: o.orbGrow ?? 0,
    aim: o.aim ?? false,
    aimOff: o.aimOff ?? 0,
    // curving bullets would orbit forever; let them sweep ~140 degrees then fold away
    life: o.life ?? (o.curve ? Math.min(DEFAULT_LIFE, 2.4 / Math.abs(o.curve)) : DEFAULT_LIFE),
    color: o.color ?? style.color,
    pattern: o.pattern ?? style.pattern,
    spinX: (rng() - 0.5) * 1.2,
    spinY: (rng() - 0.5) * 1.6,
    entryU: 0,
    rvx: 0,
    rvy: 0,
    aimed: false,
    grazed: false,
  };
  out.push(b);
  return b;
}

/** The original coordinate system: posX -50 is the right edge and +speedX moves left. */
function L(beat: number, posX: number, posY: number, speedX: number, speedY: number, o?: Opts) {
  raw = true;
  const b = shot(beat, -posX, posY, -speedX, speedY, o);
  raw = false;
  return b;
}

const dir = (a: number, s: number): [number, number] => [Math.cos(a) * s, Math.sin(a) * s];
const LEFT = Math.PI;
const RIGHT_EDGE = 54;

function ring(beat: number, cx: number, cy: number, n: number, speed: number, o: Opts & { phase?: number } = {}) {
  n = cnt(beat, n);
  for (let i = 0; i < n; i++) {
    const [vx, vy] = dir((o.phase ?? 0) + (i / n) * TAU, speed);
    shot(beat, cx, cy, vx, vy, o);
  }
}

function fan(beat: number, cx: number, cy: number, angle: number, spread: number, n: number, speed: number, o: Opts = {}) {
  // denser fans get wider, not tighter, so they never close into a wall
  if (n > 1) {
    const m = cnt(beat, n);
    spread *= (m - 1) / (n - 1);
    n = m;
  }
  for (let i = 0; i < n; i++) {
    const a = angle + (n === 1 ? 0 : (i / (n - 1) - 0.5) * spread);
    const [vx, vy] = dir(a, speed);
    shot(beat, cx, cy, vx, vy, o);
  }
}

function aimFan(beat: number, cx: number, cy: number, n: number, spread: number, speed: number, o: Opts = {}) {
  if (n > 1 && spread > 0) {
    const m = cnt(beat, n);
    spread *= (m - 1) / (n - 1);
    n = m;
  }
  for (let i = 0; i < n; i++) {
    const off = n === 1 ? 0 : (i / (n - 1) - 0.5) * spread;
    shot(beat, cx, cy, -speed, 0, { ...o, aim: true, aimOff: off });
  }
}

function spiral(
  b0: number,
  beats: number,
  rate: number,
  cx: number,
  cy: number,
  arms: number,
  a0: number,
  rot: number,
  speed: number,
  o: Opts = {}
) {
  const steps = Math.round(beats * rate);
  arms = cnt(b0, arms);
  for (let s = 0; s < steps; s++) {
    const u = s / rate;
    for (let k = 0; k < arms; k++) {
      const [vx, vy] = dir(a0 + rot * u + (k / arms) * TAU, speed);
      shot(b0 + u, cx, cy, vx, vy, o);
    }
  }
}

/** Row entering from the top (vy < 0) or bottom (vy > 0). */
function curtain(beat: number, fromTop: boolean, spacing: number, shift: number, vy: number, o: Opts = {}) {
  const y = fromTop ? ARENA.maxY + 3 : ARENA.minY - 3;
  spacing /= diffAt(beat);
  for (let x = ARENA.minX + 2 + shift; x < ARENA.maxX; x += spacing) {
    shot(beat, x, y, 0, fromTop ? -vy : vy, o);
  }
}

/** Ring that bursts into smaller rings after `split` beats. */
function bloom(
  beat: number,
  cx: number,
  cy: number,
  n: number,
  speed: number,
  split: number,
  childN: number,
  childSpeed: number,
  o: Opts = {},
  childColor?: number
) {
  const p = { x: 0, y: 0 };
  n = cnt(beat, n);
  for (let i = 0; i < n; i++) {
    const [vx, vy] = dir((i / n) * TAU, speed);
    const parent = shot(beat, cx, cy, vx, vy, { ...o, life: split });
    bulletPos(parent, split, p);
    ring(beat + split, p.x, p.y, childN, childSpeed, { ...o, color: childColor ?? o.color, phase: i * 0.7 });
  }
}

/** Spinning formation: `arms` spokes of `per` presents, rotating at w rad/beat while drifting with (vx, vy). */
function pinwheel(beat: number, cx: number, cy: number, arms: number, per: number, spacing: number, w: number, vx: number, vy: number, o: Opts = {}) {
  // formations keep their shape at every difficulty (more spokes would close them into discs)
  for (let a = 0; a < arms; a++)
    for (let j = 1; j <= per; j++) shot(beat, cx, cy, vx, vy, { ...o, orbR: spacing * j, orbA0: (a / arms) * TAU, orbW: w });
}

/** Expanding outline of a shape (heart or star). */
function shapeBurst(beat: number, cx: number, cy: number, kind: "heart" | "star", n: number, speed: number, rot: number, o: Opts = {}) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  n = cnt(beat, n);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    let x: number, y: number;
    if (kind === "heart") {
      const a = t * TAU;
      x = (16 * Math.pow(Math.sin(a), 3)) / 17;
      y = (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 17;
    } else {
      const seg = t * 10;
      const k = Math.floor(seg);
      const f = seg - k;
      const vert = (j: number) => {
        const a = Math.PI / 2 + (j / 10) * TAU;
        const r = j % 2 ? 0.45 : 1;
        return [Math.cos(a) * r, Math.sin(a) * r];
      };
      const [x0, y0] = vert(k);
      const [x1, y1] = vert(k + 1);
      x = x0 + (x1 - x0) * f;
      y = y0 + (y1 - y0) * f;
    }
    shot(beat, cx, cy, (x * c - y * s) * speed, (x * s + y * c) * speed, o);
  }
}

// ---------------------------------------------------------------------------
// Original intro patterns (ported to beats; original coordinate system via L()).

const up = 10;
const D = -25;
const E = D + up;
const F = E + up;
const G = F + up;
const A = G + up;

function topBottom(x: number) {
  for (let i = 0; i < 20; i++)
    L(x, -50 + Math.cos((i / 20) * TAU) * 12.5, -25 / 2 - Math.sin((i / 20) * TAU) * 12.5, 2, 0);
  for (let i = 0; i < 4; i++) L(x, -50 + Math.cos((i / 4) * TAU) * 6, -25 / 2 - Math.sin((i / 4) * TAU) * 6, 1, 0);
  for (let i = 0; i < 20; i++)
    L(x + 1, -50 + Math.cos((i / 20) * TAU) * 12.5, 25 / 2 - Math.sin((i / 20) * TAU) * 12.5, 2, 0);
  for (let i = 0; i < 4; i++) L(x + 1, -50 + Math.cos((i / 4) * TAU) * 6, 25 / 2 - Math.sin((i / 4) * TAU) * 6, 1, 0);
}
function topBottom2(x: number) {
  for (let i = 0; i <= 10; i++) {
    L(x, -50 - i * 2.5, -25 / 2 + (i * 5) / 4, 2, 0);
    L(x, -50 - i * 2.5, -25 / 2 - (i * 5) / 4, 2, 0);
  }
  for (let i = 0; i <= 10; i++) {
    L(x + 1, -50 - i * 2.5, 25 / 2 - (i * 5) / 4, 2, 0);
    L(x + 1, -50 - i * 2.5, 25 / 2 + (i * 5) / 4, 2, 0);
  }
}
function sweep(x: number) {
  const range = 5;
  L(x, -50, 0, 1, 0);
  for (let i = 1; i < range; i++) {
    L(x + i / range, -50, 0, 1, i / range / 2);
    L(x + i / range, -50, 0, 1, -i / range / 2);
  }
}
function trill(x: number) {
  // Fixed: the inner loop variable used to shadow the beat argument, so this fired at the song start.
  for (let i = 0; i < 20; i++) {
    const sy = Math.sin((i / 20) * TAU);
    const sx = Math.cos((i / 20) * TAU);
    L(x, -60 + sx * 10, sy * 10, sx, sy);
  }
}
function trill2(x: number) {
  for (let i = 0; i < 20; i++) {
    L(x, -50 + Math.sin((i / 19 - 0.5) * Math.PI) * 10, -25 + Math.cos((i / 19 - 0.5) * Math.PI) * 10, 1, 1);
    L(x, -50 + Math.sin((i / 19 - 0.5) * Math.PI) * 10, 25 - Math.cos((i / 19 - 0.5) * Math.PI) * 10, 1, -1);
  }
}
function doubleAttempt(x: number) {
  for (let i = 0; i < 5; i++) {
    L(x + (i / 5) * 0.25, -50, D + (i / 4) * 7.5, 1, 0);
    L(x + (i / 5) * 0.25, -50, -D - (i / 4) * 7.5, 1, 0);
  }
  for (let i = 0; i < 10; i++) {
    L(x + 0.75 + (i / 10) * 0.5, -50, D + (i / 8) * 15, 1, 0);
    L(x + 0.75 + (i / 10) * 0.5, -50, -D - (i / 8) * 15, 1, 0);
  }
}
/** A present is ~2.8 units across; gaps get widened by this much. */
const BOX = 2.8;

function fullSweep(x: number, flip = 1) {
  for (let i = 0; i < 30; i++) {
    if (i == 10 || i == 11 || i == 20 || i == 21) continue;
    // nudge the presents either side of each gap apart so the gap is one box wider
    const nudge = i == 9 || i == 19 ? -BOX / 2 : i == 12 || i == 22 ? BOX / 2 : 0;
    L(x + (i / 30) * 2.5, -50, flip * (-25 + (i / 29) * 50 + nudge), 1, 0);
  }
}
function diamond(x: number) {
  // Getting out of the X means crossing a leading half and then a trailing half, so each diagonal
  // has two gaps a box wider (between presents 2|3 and 7|8). The middle stays put, so the crossing
  // still lands on its beat; presents 1-2 and 8-9 slide a box outward along the line
  // (the very first and last stay put so the pattern still starts and ends on the beat).
  const stepT = 0.225 * UNIT; // spacing along x between consecutive presents
  const stepY = 5;
  const len = Math.hypot(stepT, stepY);
  for (let i = 0; i <= 10; i++) {
    const nudge = i === 1 || i === 2 ? -BOX : i === 8 || i === 9 ? BOX : 0; // ends stay on their beats
    const dt = (nudge * (stepT / len)) / UNIT; // beats
    const dy = nudge * (stepY / len);
    L(x + (i / 10) * 2.25 + dt, -50, -25 + (i / 10) * 50 + dy, 1, 0);
    L(x + (i / 10) * 2.25 + dt, -50, 25 - (i / 10) * 50 - dy, 1, 0);
  }
}
function pair(beat: number, y: number) {
  L(beat, -50, y, 1, 0);
  L(beat, -50, -y, 1, 0);
}

// ---------------------------------------------------------------------------
// The chart

function intro() {
  setStyle(COL.mint, 0);
  L(0, -50, 0, 1, 0);
  topBottom(0);
  setStyle(COL.gold, 1);
  sweep(2);
  pair(3, F);
  setStyle(COL.red, 2);
  doubleAttempt(3.75);
  pair(5.5, D);
  pair(6.0, F);
  pair(6.5, G);
  setStyle(COL.pink, 3);
  trill(7);
  setStyle(COL.mint, 0);
  topBottom(8);
  setStyle(COL.gold, 1);
  sweep(10);
  pair(11, F);
  setStyle(COL.red, 2);
  doubleAttempt(11.75);
  pair(13.0, D);
  pair(13.5, E);
  setStyle(COL.sky, 3);
  trill2(14);
  L(15, -50, D, 1, 0);
  setStyle(COL.violet, 0);
  topBottom2(16);
  setStyle(COL.gold, 1);
  sweep(18);
  setStyle(COL.red, 2);
  pair(19.0, D);
  pair(19.5, A);
  pair(19.75, D);
  pair(20.0, F);
  setStyle(COL.orange, 0);
  fullSweep(20.5);
  setStyle(COL.pink, 3);
  trill(23);
  setStyle(COL.mint, 0);
  topBottom(24);
  setStyle(COL.gold, 1);
  sweep(26);
  pair(27, F);
  setStyle(COL.violet, 2);
  diamond(28);
  setStyle(COL.pink, 0);
  pair(31, E);
}

function firstDrop() {
  for (let b = 32; b < 48; b++) {
    const y = b % 2 === 0 ? 13 : -13;
    fan(b, RIGHT_EDGE, y, LEFT, 0.55, 5, 0.9, { color: COL.red, pattern: 2 });
    if (b % 4 === 0) ring(b, 38, 0, 18, 0.5, { color: COL.gold, pattern: 1, phase: b * 0.3 });
  }
  // stepped spiral: a burst on every beat, a smaller one on every off-beat
  for (let b = 48; b < 56; b++) {
    const ph = (b - 48) * 0.35;
    ring(b, 44, 0, 8, 0.55, { color: COL.mint, pattern: 0, phase: ph });
    ring(b + 0.5, 44, 0, 4, 0.55, { color: COL.sky, pattern: 3, phase: ph + 0.4 });
  }
  // these roll through quickly so they're gone before the beat-60 fill
  pinwheel(56, 58, 12, 8, 1, 6, 2, -0.7, 0, { color: COL.violet, pattern: 3 });
  pinwheel(57, 58, -12, 8, 1, 6, -2, -0.7, 0, { color: COL.violet, pattern: 3 });
  shapeBurst(58, 36, 0, "heart", 22, 0.45, 0, { color: COL.pink, pattern: 0 });
  aimFan(59, RIGHT_EDGE, 0, 3, 0.4, 0.8, { color: COL.red, pattern: 2 });
}

function fill60() {
  setStyle(COL.orange, 1);
  for (let i = 0; i < 15; i++) {
    const tri = Math.abs(((i / 8) % 2) - 1); // 1..0..1
    const y = -22 + 44 * tri;
    L(60 + i / 4, -50, y, 1, 0);
    L(60 + i / 4, -50, -y, 1, 0);
  }
}

function petals() {
  for (let b = 64; b < 92; b += 2) {
    const c = (b / 2) % 2 === 0 ? 0.35 : -0.35;
    fan(b, RIGHT_EDGE, 0, LEFT, 1.3, 7, 0.55, { color: COL.pink, pattern: 3, curve: c });
  }
  // gentle snowflakes drifting through on the off-beats
  for (let b = 65; b < 76; b += 2) {
    const up = (b - 65) % 4 === 0;
    pinwheel(b, 58, up ? 11 : -11, 6, 2, 4.2, up ? 1 : -1, -0.4, 0, { color: COL.sky, pattern: 0 });
  }
  // syncopated aimed shots on the bar accents (0, 1.5, 3), corner sparks on beat 1
  for (let bar = 76; bar < 92; bar += 4) {
    for (const off of [0, 1.5, 3]) {
      const y = (bar / 4 + off) % 2 < 1 ? 18 : -18;
      aimFan(bar + off, RIGHT_EDGE, y, 3, 0.3, 0.9, { color: COL.lime, pattern: 1 });
    }
    const top = (bar / 4) % 2 === 0;
    fan(bar + 1, RIGHT_EDGE, top ? 24 : -24, top ? LEFT + 0.45 : LEFT - 0.45, 0.6, 4, 0.6, { color: COL.sky, pattern: 0 });
  }
}

function blossom() {
  for (let b = 92; b < 112; b++) {
    const y = b % 2 === 0 ? 14 : -14;
    ring(b, 40, y, 12, 0.55, { color: b % 4 < 2 ? COL.gold : COL.orange, pattern: 0, phase: b * 0.4 });
  }
  for (let b = 112; b < 124; b++) {
    const c = Math.floor(b / 4) % 2 === 0 ? 0.5 : -0.5;
    ring(b, 36, 0, 14, 0.5, { color: COL.pink, pattern: 2, curve: c, phase: b * 0.25 });
  }
}

function breath1() {
  ring(124, 30, 0, 24, 0.25, { color: COL.sky, pattern: 3 });
  shapeBurst(125, 40, 0, "heart", 18, 0.3, 0, { color: COL.pink, pattern: 0 });
  aimFan(126, RIGHT_EDGE, 0, 1, 0, 0.7, { color: COL.red, pattern: 2 });
  bloom(127, 40, 0, 8, 0.6, 1, 6, 0.6, { color: COL.gold, pattern: 1 }, COL.red);
}

function secondDrop() {
  setStyle(COL.mint, 0);
  topBottom(128);
  setStyle(COL.gold, 1);
  sweep(130);
  for (let b = 131; b < 136; b++)
    aimFan(b, RIGHT_EDGE, b % 2 ? 20 : -20, 3, 0.35, 0.85, { color: COL.red, pattern: 2 });
  setStyle(COL.violet, 0);
  topBottom2(136);
  setStyle(COL.gold, 1);
  sweep(138);
  for (let b = 139; b < 144; b++)
    curtain(b, b % 2 === 1, 10, b % 2 ? 0 : 5, 0.6, { color: COL.sky, pattern: 3 });
  setStyle(COL.violet, 2);
  diamond(144);
  for (let b = 147; b < 152; b++) ring(b, 40, 0, 14, 0.6, { color: COL.orange, pattern: 0, phase: b * 0.37 });
  setStyle(COL.mint, 0);
  topBottom(152);
  setStyle(COL.gold, 1);
  sweep(154);
  for (let b = 155; b < 160; b++) ring(b, 42, 0, 9, 0.55, { color: COL.pink, pattern: 3, phase: (b - 155) * 0.45 });
}

/** Carousel: spinning rings of gifts roll through, with call-and-response shots. */
function carousel() {
  let k = 0;
  for (let b = 160; b < 176; b += 2, k++) {
    pinwheel(b, 58, k % 2 ? -11 : 11, 10, 1, 7, k % 2 ? -1.6 : 1.6, -0.45, 0, { color: COL.lime, pattern: 1 });
    aimFan(b + 1, RIGHT_EDGE, k % 2 ? 23 : -23, 1, 0, 0.75, { color: COL.red, pattern: 2 });
  }
  for (let bar = 176; bar < 188; bar += 4) {
    const s = (bar / 4) % 2 ? 1 : -1;
    pinwheel(bar, 58, 0, 4, 3, 3.2, s * 1.2, -0.5, 0, { color: COL.lime, pattern: 1 });
    fan(bar + 1, RIGHT_EDGE, s * 24, LEFT - s * 0.45, 0.5, 4, 0.7, { color: COL.sky, pattern: 0 });
    shapeBurst(bar + 2, 38, -s * 12, "star", 20, 0.45, bar * 0.2, { color: COL.gold, pattern: 2 });
    aimFan(bar + 3, RIGHT_EDGE, 0, 3, 0.4, 0.8, { color: COL.red, pattern: 2 });
  }
}

function whirl() {
  spiral(188, 4, 4, 40, 0, 3, 0, 1.2, 0.6, { color: COL.orange, pattern: 0 });
}

/** Snowflakes: six-armed spinning flakes, star bursts, then rolling rings. */
function snowflakes() {
  for (let b = 192; b < 200; b++) {
    if (b % 2 === 0) {
      const up = (b / 2) % 2 === 0;
      pinwheel(b, 58, up ? 12 : -12, 6, 2, 4.2, up ? 0.9 : -0.9, -0.55, 0, { color: up ? COL.mint : COL.sky, pattern: 0 });
    } else fan(b, RIGHT_EDGE, 0, LEFT, 0.9, 3, 0.7, { color: COL.violet, pattern: 3 });
  }
  for (let b = 200; b < 208; b++)
    shapeBurst(b, 40, b % 2 ? 10 : -10, "star", 20, 0.45, b * 0.3, { color: b % 2 ? COL.violet : COL.gold, pattern: 2 });
  const ys = [0, 13, -13];
  for (let b = 208; b < 220; b++) {
    if (b % 2 === 0) {
      const y = ys[((b - 208) / 2) % 3];
      pinwheel(b, 58, y, 12, 1, 8, b % 4 ? 1.4 : -1.4, -0.5, 0, { color: COL.mint, pattern: 0 });
    } else aimFan(b, RIGHT_EDGE, b % 4 === 1 ? 20 : -20, 3, 0.35, 0.8, { color: COL.red, pattern: 2 });
  }
}

function fill220() {
  setStyle(COL.orange, 1);
  fullSweep(220);
  aimFan(222.75, RIGHT_EDGE, 0, 5, 0.8, 0.9, { color: COL.red, pattern: 2 });
  shapeBurst(223, 40, 0, "heart", 18, 0.5, 0, { color: COL.pink, pattern: 0 });
}

function storm() {
  for (let b = 224; b < 240; b++) aimFan(b, RIGHT_EDGE, b % 2 ? 20 : -20, 5, 0.7, 0.8, { color: COL.red, pattern: 2 });
  spiral(232, 16, 2, 44, 0, 4, 0, 0.4, 0.4, { color: COL.sky, pattern: 3 });
  for (let bar = 240; bar < 252; bar += 4) bloom(bar, 38, bar % 8 ? 10 : -10, 6, 0.55, 1, 6, 0.5, { color: COL.gold, pattern: 1 }, COL.orange);
  for (let b = 241; b < 252; b++) if (b % 4) aimFan(b, RIGHT_EDGE, 0, 3, 0.4, 0.8, { color: COL.red, pattern: 2 });
}

function breath2() {
  ring(252, 40, 0, 24, 0.3, { color: COL.sky, pattern: 3 });
  aimFan(253, RIGHT_EDGE, 0, 1, 0, 0.7, { color: COL.red, pattern: 2 });
  shapeBurst(254, 40, 0, "heart", 18, 0.3, 0, { color: COL.pink, pattern: 0 });
  bloom(255, 40, 0, 8, 0.6, 1, 7, 0.6, { color: COL.pink, pattern: 0 }, COL.violet);
}

function thirdDrop() {
  for (let b = 256; b < 272; b++) {
    ring(b, 40, 0, 16, 0.5, { color: b % 2 ? COL.pink : COL.violet, pattern: b % 2 ? 0 : 3, curve: b % 2 ? 0.6 : -0.6, phase: b * 0.2 });
  }
  setStyle(COL.mint, 0);
  topBottom(272);
  setStyle(COL.violet, 0);
  topBottom2(276);
  setStyle(COL.gold, 2);
  diamond(280);
  spiral(272, 12, 2, 46, 0, 2, 0, 0.7, 0.45, { color: COL.sky, pattern: 3 });
  setStyle(COL.red, 2);
  doubleAttempt(283.75);
  pair(285.5, D);
  pair(286, F);
  pair(286.5, G);
  shapeBurst(287, 40, 0, "star", 20, 0.5, 0, { color: COL.gold, pattern: 2 });
}

function snowfall() {
  const shifts = [0, 9, 4.5, 13.5];
  for (let b = 288; b < 320; b++) {
    curtain(b, true, 18, shifts[(b - 288) % 4], 0.35, { color: COL.sky, pattern: 2, waveAmp: 3, waveFreq: 0.25 });
  }
  for (let b = 304; b < 320; b += 2) aimFan(b + 1, RIGHT_EDGE, b % 4 ? 12 : -12, 2, 0.25, 0.8, { color: COL.red, pattern: 2 });
}

function fireworks() {
  for (let b = 320; b < 336; b++) {
    ring(b, 15 + rng() * 27, -18 + rng() * 36, 12, 0.5, { color: [COL.red, COL.gold, COL.mint, COL.pink][b % 4], pattern: b % 4, phase: rng() * TAU });
  }
  for (let b = 336; b < 346; b++) {
    ring(b, 15 + rng() * 27, -18 + rng() * 36, 10, 0.3, { acc: 0.6, color: [COL.orange, COL.violet][b % 2], pattern: 1, phase: rng() * TAU });
  }
  // last two pops are fast so the screen is clear for the silence
  ring(346, 40, 12, 12, 0.9, { color: COL.gold, pattern: 1 });
  ring(347, 40, -12, 12, 0.9, { color: COL.gold, pattern: 1 });
}

function finale() {
  setStyle(COL.mint, 0);
  topBottom(352);
  setStyle(COL.gold, 1);
  sweep(354);
  aimFan(355, RIGHT_EDGE, 0, 3, 0.4, 0.85, { color: COL.lime, pattern: 1 });
  setStyle(COL.red, 2);
  doubleAttempt(355.75);
  shapeBurst(358, 40, 0, "heart", 22, 0.45, 0, { color: COL.pink, pattern: 0 });
  aimFan(359, RIGHT_EDGE, 0, 3, 0.4, 0.85, { color: COL.lime, pattern: 1 });
  setStyle(COL.violet, 0);
  topBottom2(360);
  setStyle(COL.gold, 1);
  sweep(362);
  setStyle(COL.pink, 3);
  trill(363);
  for (let b = 364; b < 368; b++) {
    const up = b % 2 === 0;
    pinwheel(b, 58, up ? 12 : -12, 6, 2, 4.2, up ? 1 : -1, -0.55, 0, { color: COL.sky, pattern: 0 });
  }

  spiral(368, 16, 2, 42, 0, 3, 0, 0.7, 0.55, { color: COL.sky, pattern: 3 });
  spiral(368, 16, 2, 42, 0, 3, 0.5, -0.7, 0.55, { color: COL.pink, pattern: 0 });

  const ys = [0, 12, -12];
  for (let b = 384; b < 400; b++) {
    if (b % 2 === 0) pinwheel(b, 58, ys[((b - 384) / 2) % 3], 4, 3, 3.2, b % 4 ? 1.3 : -1.3, -0.55, 0, { color: COL.lime, pattern: 1 });
    else aimFan(b, RIGHT_EDGE, b % 4 === 1 ? 23 : -23, 3, 0.35, 0.8, { color: COL.red, pattern: 2 });
  }

  for (let b = 400; b < 412; b++) {
    ring(b, 40, b % 2 ? 8 : -8, 18, 0.5, { color: b % 2 ? COL.gold : COL.mint, pattern: b % 2 ? 1 : 0, curve: b % 2 ? 0.5 : -0.5, phase: b * 0.3 });
  }
  for (let b = 412; b < 416; b++) {
    if (b % 2 === 0) bloom(b, 38, b === 412 ? 8 : -8, 6, 0.6, 1, 6, 0.55, { color: COL.red, pattern: 2 }, COL.gold);
    else shapeBurst(b, 40, 0, "heart", 22, 0.45, 0, { color: COL.pink, pattern: 0 });
  }
}

function outro() {
  ring(416, 30, 0, 24, 0.3, { color: COL.sky, pattern: 3 });
}

/** Sample the trajectory to find when it first becomes visible; drop bullets that never do. */
function finalize(bullets: Bullet[]) {
  const p = { x: 0, y: 0 };
  const kept: Bullet[] = [];
  for (const b of bullets) {
    if (b.aim) {
      b.entryU = 0;
      kept.push(b);
      continue;
    }
    let found = -1;
    for (let u = 0; u <= b.life; u += 0.05) {
      bulletPos(b, u, p);
      if (inArena(p.x, p.y, 1)) {
        found = u;
        break;
      }
    }
    if (found < 0) continue;
    b.entryU = found;
    kept.push(b);
  }
  kept.sort((a, b) => a.t - b.t);
  return kept;
}

function pressure() {
  for (let i = 0; i < SECTIONS.length; i++) {
    const sec = SECTIONS[i];
    const level = diffTable[sec.beat]?.pressure ?? 0;
    if (!level) continue;
    const end = i + 1 < SECTIONS.length ? SECTIONS[i + 1].beat : 416;
    for (let b = sec.beat; b < end; b++) {
      const y = b % 2 ? 18 : -18;
      const o = { color: COL.red, pattern: 2 };
      if (level === 1) aimFan(b, RIGHT_EDGE, y, 1, 0, 0.8, o);
      else aimFan(b, RIGHT_EDGE, y, level >= 4 ? 5 : 3, level >= 4 ? 0.7 : 0.4, 0.8, o);
      if (level >= 3 && b + 0.5 < end) aimFan(b + 0.5, RIGHT_EDGE, 0, 1, 0, 0.8, o);
    }
  }
}

export function buildChart(difficulty: Record<number, Difficulty> = DIFFICULTY): Bullet[] {
  out = [];
  rng = mulberry32(1225);
  diffTable = difficulty;
  intro();
  firstDrop();
  fill60();
  petals();
  blossom();
  breath1();
  secondDrop();
  carousel();
  whirl();
  snowflakes();
  fill220();
  storm();
  breath2();
  thirdDrop();
  snowfall();
  fireworks();
  finale();
  outro();
  pressure();
  return finalize(out);
}

export const MAX_AGE_S = DEFAULT_LIFE * BEAT;
