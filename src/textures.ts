import * as THREE from "three";
import { mulberry32 } from "./config";

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

/** Tileable value noise. */
function valueNoise(size: number, cells: number, rand: () => number) {
  const grid = new Float32Array(cells * cells).map(() => rand());
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cells;
      const gy = (y / size) * cells;
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const fx = gx - x0;
      const fy = gy - y0;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const g = (i: number, j: number) => grid[((j % cells) * cells + (i % cells)) | 0];
      const a = g(x0, y0) + (g(x0 + 1, y0) - g(x0, y0)) * sx;
      const b = g(x0, y0 + 1) + (g(x0 + 1, y0 + 1) - g(x0, y0 + 1)) * sx;
      out[y * size + x] = a + (b - a) * sy;
    }
  return out;
}

/** Light paper grain with fibres; multiply it into colours. Tileable. */
export function paperGrain(size = 512) {
  const rand = mulberry32(7);
  const [c, ctx] = canvas(size, size);
  const n1 = valueNoise(size, 8, rand);
  const n2 = valueNoise(size, 32, rand);
  const n3 = valueNoise(size, 128, rand);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = 0.9 + 0.035 * n1[i] + 0.04 * n2[i] + 0.04 * n3[i] + (rand() - 0.5) * 0.03;
    const b = Math.min(255, v * 255);
    img.data[i * 4] = b;
    img.data[i * 4 + 1] = b;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // fibres, drawn wrapped so the texture still tiles
  for (let i = 0; i < 500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const a = rand() * Math.PI * 2;
    const len = 4 + rand() * 14;
    ctx.strokeStyle = rand() < 0.5 ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.06)";
    ctx.lineWidth = 0.6 + rand() * 0.8;
    for (const ox of [-size, 0, size])
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.quadraticCurveTo(
          x + ox + Math.cos(a + 0.5) * len * 0.5,
          y + oy + Math.sin(a + 0.5) * len * 0.5,
          x + ox + Math.cos(a) * len,
          y + oy + Math.sin(a) * len
        );
        ctx.stroke();
      }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Dry-brush stroke: bristles run along u. Alpha = coverage, red = bristle brightness. */
export function brushTexture() {
  const W = 1024;
  const H = 128;
  const rand = mulberry32(42);
  const [c, ctx] = canvas(W, H);
  ctx.clearRect(0, 0, W, H);
  // solid core with ragged ends
  for (let y = 18; y < H - 18; y += 2) {
    const edge = Math.abs(y - H / 2) / (H / 2 - 18);
    const start = 10 + rand() * 30 + edge * edge * 60;
    const end = W - 30 - rand() * 60 - edge * edge * 200;
    const shade = 170 + rand() * 60;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${0.85 - edge * 0.25})`;
    ctx.fillRect(start, y, end - start, 2.2);
  }
  // bristle streaks
  for (let i = 0; i < 140; i++) {
    const y0 = 6 + rand() * (H - 12);
    const edge = Math.abs(y0 - H / 2) / (H / 2);
    const start = rand() * 50 * (1 + edge * 2);
    const end = W - rand() * (80 + edge * 380);
    const shade = rand() < 0.5 ? 255 : 120 + rand() * 60;
    const alpha = (0.3 + rand() * 0.7) * (1 - edge * 0.55);
    ctx.strokeStyle = `rgba(${shade},${shade},${shade},${alpha})`;
    ctx.lineWidth = 0.8 + rand() * 2.4;
    ctx.beginPath();
    let y = y0;
    let drawing = true;
    ctx.moveTo(start, y);
    for (let x = start; x < end; x += 8) {
      y += (rand() - 0.5) * 0.8;
      // dry-brush breaks, more frequent towards the end of the stroke
      const breakChance = 0.01 + Math.pow(x / W, 3) * 0.25;
      if (drawing && rand() < breakChance) {
        ctx.stroke();
        drawing = false;
      } else if (!drawing && rand() < 0.4) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        drawing = true;
      }
      if (drawing) ctx.lineTo(x, y);
    }
    if (drawing) ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** 2x2 atlas of wrapping-paper patterns (white on black): dots, stripes, stars, zigzag. */
export function wrapAtlas() {
  const S = 256;
  const [c, ctx] = canvas(S * 2, S * 2);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, S * 2, S * 2);
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#fff";

  // 0: polka dots (top-left in canvas = v high; flipY makes canvas top = uv.y 1)
  const cell = (qx: number, qy: number, fn: () => void) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(qx * S, qy * S, S, S);
    ctx.clip();
    ctx.translate(qx * S, qy * S);
    fn();
    ctx.restore();
  };
  // atlas index p -> uv offset (p%2, floor(p/2)) * 0.5 with uv.y up; canvas row 1 = uv.y 0
  const at = (p: number) => [p % 2, 1 - Math.floor(p / 2)] as const;

  cell(...at(0), () => {
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        ctx.beginPath();
        ctx.arc(32 + x * 64 + (y % 2) * 32, 32 + y * 64, 13, 0, Math.PI * 2);
        ctx.fill();
      }
  });
  cell(...at(1), () => {
    ctx.lineWidth = 22;
    for (let i = -4; i < 8; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 64, 0);
      ctx.lineTo(i * 64 + S, S);
      ctx.stroke();
    }
  });
  cell(...at(2), () => {
    const star = (cx: number, cy: number, r: number) => {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const rr = i % 2 ? r * 0.45 : r;
        ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fill();
    };
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) star(42 + x * 86 + (y % 2) * 20, 42 + y * 86, 26);
  });
  cell(...at(3), () => {
    ctx.lineWidth = 16;
    ctx.lineJoin = "miter";
    for (let row = 0; row < 5; row++) {
      ctx.beginPath();
      for (let x = 0; x <= 8; x++) ctx.lineTo(x * 32, row * 56 + 20 + (x % 2) * 26);
      ctx.stroke();
    }
  });

  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return t;
}
