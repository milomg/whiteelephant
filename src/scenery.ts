import * as THREE from "three";
import { SECTIONS, mulberry32 } from "./config";

const V2 = THREE.Vector2;
type P = THREE.Vector2;

/** Subdivide a polyline and jitter it so it looks hand-cut with scissors. */
function scissor(points: P[], rand: () => number, jitter = 0.35, seg = 2.5, closed = true): P[] {
  const out: P[] = [];
  const n = closed ? points.length : points.length - 1;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const len = a.distanceTo(b);
    const steps = Math.max(1, Math.round(len / seg));
    const nx = -(b.y - a.y) / (len || 1);
    const ny = (b.x - a.x) / (len || 1);
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const j = s === 0 ? 0 : (rand() - 0.5) * 2 * jitter;
      out.push(new V2(a.x + (b.x - a.x) * t + nx * j, a.y + (b.y - a.y) * t + ny * j));
    }
  }
  if (!closed) out.push(points[points.length - 1].clone());
  return out;
}

const shapeOf = (pts: P[]) => new THREE.Shape(pts);

function starPoints(cx: number, cy: number, r: number, n = 5, inner = 0.45, rot = -Math.PI / 2): P[] {
  const pts: P[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i / (n * 2)) * Math.PI * 2;
    const rr = i % 2 ? r * inner : r;
    pts.push(new V2(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr));
  }
  return pts;
}

function circlePoints(cx: number, cy: number, r: number, n = 40): P[] {
  const pts: P[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push(new V2(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
  }
  return pts;
}

function treePoints(x: number, y: number, h: number, rand: () => number): P[][] {
  const w = h * 0.42;
  const tiers = 3;
  const out: P[][] = [];
  out.push([new V2(x - w * 0.09, y - h * 0.08), new V2(x + w * 0.09, y - h * 0.08), new V2(x + w * 0.09, y + h * 0.1), new V2(x - w * 0.09, y + h * 0.1)]);
  for (let i = 0; i < tiers; i++) {
    const base = y + (i / tiers) * h * 0.62;
    const top = base + h * 0.48;
    const ww = w * (1 - i * 0.24) * (0.9 + rand() * 0.2);
    out.push([new V2(x - ww, base), new V2(x + ww, base), new V2(x + (rand() - 0.5) * 0.4, top)]);
  }
  return out;
}

export class Scenery {
  group = new THREE.Group();
  private strokes: { mat: THREE.ShaderMaterial; start: number; dur: number }[] = [];
  private stars: { mesh: THREE.Object3D; phase: number }[] = [];
  private hoppers: { obj: THREE.Object3D; base: number; amt: number }[] = [];
  private windows: THREE.MeshBasicMaterial[] = [];
  private flags: { obj: THREE.Object3D; phase: number }[] = [];
  private snow!: THREE.InstancedMesh;
  private snowData: { x: number; y: number; z: number; s: number; v: number; r: number; w: number }[] = [];
  private grainWorld: THREE.Texture;
  private rand = mulberry32(99);
  private dummy = new THREE.Object3D();

  constructor(private grain: THREE.Texture, private brush: THREE.Texture) {
    this.grainWorld = grain.clone();
    this.grainWorld.needsUpdate = true;
    this.grainWorld.repeat.set(1 / 28, 1 / 28);
    this.buildSky();
    this.buildStrokes();
    this.buildLayers();
    this.buildSnow();
  }

  /** A cut-paper layer: thin extruded card + soft offset drop shadow. */
  private cutout(shapes: THREE.Shape[], color: number, z: number, opts: { depth?: number; shadow?: number; basic?: boolean } = {}) {
    const g = new THREE.Group();
    const depth = opts.depth ?? 0.6;
    const geo = new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: false, curveSegments: 4 });
    const mat = opts.basic
      ? new THREE.MeshBasicMaterial({ color, map: this.grainWorld })
      : new THREE.MeshLambertMaterial({ color, map: this.grainWorld });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.z = z - depth;
    g.add(mesh);
    const sh = opts.shadow ?? 1;
    if (sh > 0) {
      const sgeo = new THREE.ShapeGeometry(shapes, 4);
      for (let k = 1; k <= 3; k++) {
        const smat = new THREE.MeshBasicMaterial({ color: 0x0b0d1e, transparent: true, opacity: 0.11, depthWrite: false });
        const s = new THREE.Mesh(sgeo, smat);
        s.position.set(0.45 * k * sh, -0.65 * k * sh, z - depth - 0.25 - k * 0.05);
        g.add(s);
      }
    }
    return g;
  }

  private buildSky() {
    const geo = new THREE.PlaneGeometry(800, 460, 1, 12);
    const top = new THREE.Color(0x0e1433);
    const mid = new THREE.Color(0x26285a);
    const low = new THREE.Color(0x5a3f73);
    const colors: number[] = [];
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = (pos.getY(i) + 230) / 460;
      const c = t < 0.45 ? low.clone().lerp(mid, t / 0.45) : mid.clone().lerp(top, (t - 0.45) / 0.55);
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    const g2 = this.grain.clone();
    g2.needsUpdate = true;
    g2.repeat.set(16, 9);
    const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, map: g2 }));
    sky.position.z = -95;
    this.group.add(sky);

    // moon
    const rand = this.rand;
    const moon = this.cutout([shapeOf(scissor(circlePoints(0, 0, 15, 48), rand, 0.25, 2))], 0xf6e7c1, 0, { basic: true, shadow: 1.6 });
    const craters = this.cutout(
      [
        shapeOf(scissor(circlePoints(-4, 3, 3.2, 20), rand, 0.15, 1.5)),
        shapeOf(scissor(circlePoints(5, -4, 2.2, 16), rand, 0.15, 1.5)),
        shapeOf(scissor(circlePoints(2, 6, 1.4, 12), rand, 0.1, 1.5)),
        shapeOf(scissor(circlePoints(-6, -6, 1.8, 12), rand, 0.1, 1.5)),
      ],
      0xe6cf9d,
      0.35,
      { basic: true, depth: 0.2, shadow: 0 }
    );
    moon.add(craters);
    moon.position.set(-125, 70, -82);
    this.group.add(moon);

    // stars
    for (let i = 0; i < 55; i++) {
      const x = (rand() - 0.5) * 440;
      const y = 15 + rand() * 110;
      if (Math.hypot(x + 125, y - 70) < 26) continue;
      const r = 1.1 + rand() * 1.6;
      const star = this.cutout([shapeOf(starPoints(0, 0, r, 5, 0.45, rand()))], rand() < 0.7 ? 0xffd166 : 0xfff1d0, 0, {
        basic: true,
        depth: 0.2,
        shadow: 0.5,
      });
      star.position.set(x, y, -88 + rand() * 6);
      this.group.add(star);
      this.stars.push({ mesh: star, phase: rand() });
    }
  }

  private strokeMaterial(color: number) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uBrush: { value: this.brush },
        uGrain: { value: this.grain },
        uColor: { value: new THREE.Color(color) },
        uProgress: { value: 0 },
        uTime: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying vec2 vGrain;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.z += sin(uTime * 0.6 + p.x * 0.04 + p.y * 0.03) * 1.2;
          p.y += sin(uTime * 0.45 + p.x * 0.03) * 0.6;
          vGrain = p.xy * 0.04;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uBrush;
        uniform sampler2D uGrain;
        uniform vec3 uColor;
        uniform float uProgress;
        varying vec2 vUv;
        varying vec2 vGrain;
        void main() {
          vec4 b = texture2D(uBrush, vUv);
          float jitter = (texture2D(uBrush, vec2(0.35, vUv.y)).r - 0.5) * 0.04;
          float reveal = uProgress * 1.06 - vUv.x + jitter;
          if (reveal < 0.0) discard;
          float a = b.a;
          if (a < 0.03) discard;
          float wet = smoothstep(0.05, 0.0, reveal);
          float g = texture2D(uGrain, vGrain).r;
          vec3 col = uColor * (0.72 + 0.4 * b.r) * (0.86 + 0.16 * g);
          col = mix(col, col * 1.25 + 0.05, wet);
          gl_FragColor = vec4(col, a * 0.92);
        }`,
    });
  }

  /** A ribbon of paint swept along a 3D curve, gently twisting so it catches the light like a real stroke. */
  private stroke(curve: THREE.Curve<THREE.Vector3>, width: number, color: number, start: number, dur: number, seed: number) {
    const segs = 160;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const Z = new THREE.Vector3(0, 0, 1);
    const side = new THREE.Vector3();
    const depthv = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) {
      const s = i / segs;
      const p = curve.getPointAt(s);
      const t = curve.getTangentAt(s);
      side.crossVectors(t, Z);
      if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
      side.normalize();
      depthv.crossVectors(t, side).normalize();
      const tw = 0.55 * Math.sin(s * Math.PI * 2 + seed);
      const dirv = side.clone().multiplyScalar(Math.cos(tw)).addScaledVector(depthv, Math.sin(tw));
      const taper = Math.pow(Math.min(1, s / 0.06), 0.5) * Math.pow(Math.min(1, (1 - s) / 0.18), 0.7);
      const w = width * (0.35 + 0.65 * taper) * (0.85 + 0.15 * Math.sin(s * 11 + seed * 3));
      pos.push(p.x + dirv.x * w * 0.5, p.y + dirv.y * w * 0.5, p.z + dirv.z * w * 0.5);
      pos.push(p.x - dirv.x * w * 0.5, p.y - dirv.y * w * 0.5, p.z - dirv.z * w * 0.5);
      uv.push(s, 1, s, 0);
      if (i < segs) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const mat = this.strokeMaterial(color);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -10 + this.strokes.length * 0.01;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.strokes.push({ mat, start, dur });
  }

  private buildStrokes() {
    const rand = mulberry32(2024);
    const paints = [0xf2cc8f, 0x81b29a, 0xe07a5f, 0xf4f1de, 0x98c1d9, 0xee6c4d, 0xc9ada7, 0xffd6a5, 0xa0c4ff, 0xbdb2ff];
    const V3 = THREE.Vector3;

    const swirl = (cx: number, cy: number, z: number, r0: number, r1: number, turns: number, a0: number) => {
      const pts: THREE.Vector3[] = [];
      const n = 24;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const a = a0 + t * turns * Math.PI * 2;
        const r = r0 + (r1 - r0) * t;
        pts.push(new V3(cx + Math.cos(a) * r * 1.25, cy + Math.sin(a) * r, z + Math.sin(t * 5) * 6));
      }
      return new THREE.CatmullRomCurve3(pts);
    };
    const wave = (y: number, z: number, x0: number, x1: number, amp: number, freq: number, ph: number) => {
      const pts: THREE.Vector3[] = [];
      const n = 16;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        pts.push(new V3(x0 + (x1 - x0) * t, y + Math.sin(t * Math.PI * 2 * freq + ph) * amp, z + Math.cos(t * 7 + ph) * 7));
      }
      return new THREE.CatmullRomCurve3(pts);
    };

    // halo around the moon, painted in during the intro
    const halo: THREE.Vector3[] = [];
    for (let i = 0; i <= 30; i++) {
      const a = (i / 30) * Math.PI * 1.85 + 0.4;
      halo.push(new V3(-125 + Math.cos(a) * 23, 70 + Math.sin(a) * 22, -78 + Math.sin(a * 2) * 2));
    }
    this.stroke(new THREE.CatmullRomCurve3(halo), 5, 0xf2cc8f, 0, 8, 1);

    // one or two strokes per section, so the sky fills with paint as you survive
    let k = 0;
    for (const sec of SECTIONS) {
      if (sec.name === "Silence") continue;
      const count = sec.energy >= 1 ? 2 : 1;
      for (let j = 0; j < count; j++, k++) {
        const color = paints[k % paints.length];
        const z = -84 + rand() * 30;
        const start = sec.beat + j * 2;
        const dur = 4 + rand() * 6;
        const seed = rand() * 10;
        if (k % 3 === 1) {
          // swirls live in the margins beside the arena
          const cx = (rand() < 0.5 ? -1 : 1) * (115 + rand() * 70);
          const cy = -5 + rand() * 85;
          this.stroke(swirl(cx, cy, z, 4 + rand() * 4, 14 + rand() * 12, 1.1 + rand() * 0.6, rand() * 6), 4 + rand() * 4, color, start, dur, seed);
        } else {
          // long waves live in the sky band above the arena
          const y = 58 + rand() * 40;
          const span = 120 + rand() * 200;
          const x0 = (rand() - 0.5) * 300 - span / 2;
          const flip = rand() < 0.5;
          this.stroke(
            wave(y, z, flip ? x0 + span : x0, flip ? x0 : x0 + span, 4 + rand() * 8, 0.6 + rand() * 1.2, rand() * 6),
            6 + rand() * 8,
            color,
            start,
            dur,
            seed
          );
        }
      }
    }
  }

  private buildLayers() {
    const rand = this.rand;

    const hills = (x0: number, x1: number, baseY: number, amp: number, freq: number, ph: number, bottom: number) => {
      const pts: P[] = [];
      const n = 40;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = x0 + (x1 - x0) * t;
        const y = baseY + Math.sin(t * Math.PI * 2 * freq + ph) * amp + Math.sin(t * Math.PI * 2 * freq * 2.7 + ph * 2) * amp * 0.35;
        pts.push(new V2(x, y));
      }
      pts.push(new V2(x1, bottom), new V2(x0, bottom));
      return shapeOf(scissor(pts, rand, 0.3, 3));
    };

    // far mountains
    {
      const pts: P[] = [new V2(-360, -140)];
      let x = -360;
      while (x < 360) {
        pts.push(new V2(x, -38 + rand() * 18));
        x += 18 + rand() * 22;
        pts.push(new V2(x, -6 + rand() * 30));
        x += 18 + rand() * 22;
      }
      pts.push(new V2(360, -140));
      const m = this.cutout([shapeOf(scissor(pts, rand, 0.4, 4))], 0x3a4677, -68, { shadow: 1.6 });
      this.group.add(m);
      // snowcaps
      const caps: THREE.Shape[] = [];
      for (let i = 2; i < pts.length - 1; i += 2) {
        const p = pts[i];
        const l = pts[i - 1];
        const r = pts[i + 1];
        const f = 0.28;
        caps.push(
          shapeOf(
            scissor(
              [
                new V2(p.x + (l.x - p.x) * f, p.y + (l.y - p.y) * f),
                new V2(p.x, p.y),
                new V2(p.x + (r.x - p.x) * f, p.y + (r.y - p.y) * f),
                new V2(p.x + (r.x - p.x) * f * 0.5, p.y + (r.y - p.y) * f * 0.75),
                new V2(p.x, p.y + (l.y - p.y) * f * 0.6),
              ],
              rand,
              0.25,
              2
            )
          )
        );
      }
      this.group.add(this.cutout(caps, 0xc9d1ea, -67.3, { depth: 0.2, shadow: 0.6 }));
    }

    // mid hills with pines
    {
      const g = new THREE.Group();
      const shapes = [hills(-300, 300, -36, 6, 2.5, 0.4, -140)];
      g.add(this.cutout(shapes, 0x235566, -48, { shadow: 1.4 }));
      const trees: THREE.Shape[] = [];
      for (let i = 0; i < 46; i++) {
        const x = -290 + rand() * 580;
        const h = 8 + rand() * 10;
        for (const t of treePoints(x, -40 + rand() * 6, h, rand)) trees.push(shapeOf(scissor(t, rand, 0.2, 1.5)));
      }
      g.add(this.cutout(trees, 0x163b47, -46, { shadow: 1.2 }));
      this.group.add(g);
      this.hoppers.push({ obj: g, base: 0, amt: 0.4 });
    }

    // near snowy hills, pines and houses
    {
      const g = new THREE.Group();
      g.add(this.cutout([hills(-220, 220, -36, 3, 1.6, 2.1, -120)], 0xe9e1cf, -26, { shadow: 1.2 }));
      const trees: THREE.Shape[] = [];
      const trees2: THREE.Shape[] = [];
      for (let i = 0; i < 26; i++) {
        let x = -200 + rand() * 400;
        if (Math.abs(x) < 70) x += Math.sign(x || 1) * 70; // keep the middle calm
        const h = 10 + rand() * 12;
        for (const t of treePoints(x, -40 + rand() * 4, h, rand)) (i % 2 ? trees : trees2).push(shapeOf(scissor(t, rand, 0.2, 1.5)));
      }
      g.add(this.cutout(trees, 0x1f5140, -24, { shadow: 1 }));
      g.add(this.cutout(trees2, 0x2d6a4f, -23.5, { shadow: 1 }));

      for (const [hx, hw, roof] of [
        [84, 12, 0xb23a48],
        [-92, 10, 0x6d597a],
        [104, 9, 0x355070],
      ] as const) {
        const base = -38;
        const house = new THREE.Group();
        house.add(this.cutout([shapeOf(scissor([new V2(-hw / 2, 0), new V2(hw / 2, 0), new V2(hw / 2, hw * 0.75), new V2(-hw / 2, hw * 0.75)], rand, 0.15, 2))], 0xf4e9d8, 0, { shadow: 1 }));
        house.add(
          this.cutout([shapeOf(scissor([new V2(-hw * 0.65, hw * 0.7), new V2(hw * 0.65, hw * 0.7), new V2(0, hw * 1.3)], rand, 0.2, 2))], roof, 0.5, { shadow: 0.8 })
        );
        const winMat = new THREE.MeshBasicMaterial({ color: 0xffc95e });
        this.windows.push(winMat);
        for (const wx of [-hw * 0.22, hw * 0.22]) {
          const w = new THREE.Mesh(new THREE.PlaneGeometry(hw * 0.2, hw * 0.22), winMat);
          w.position.set(wx, hw * 0.38, 0.05);
          house.add(w);
        }
        house.position.set(hx, base, -24.8);
        g.add(house);
      }
      this.group.add(g);
      this.hoppers.push({ obj: g, base: 0, amt: 0.6 });
    }

    // foreground: snowbank, stage-wing pines, bunting
    {
      const g = new THREE.Group();
      g.add(this.cutout([hills(-160, 160, -23.5, 1, 3, 0.9, -80)], 0xe6e6f0, 10, { shadow: 1.5 }));
      const trees: THREE.Shape[] = [];
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const x = side * (47 + i * 10 + rand() * 4);
          const h = 30 + rand() * 14 - i * 4;
          for (const t of treePoints(x, -40, h, rand)) trees.push(shapeOf(scissor(t, rand, 0.3, 2)));
        }
      }
      g.add(this.cutout(trees, 0x1b4332, 11, { shadow: 1.5 }));
      // a lower, bluer drift in front so the snow has some depth
      g.add(this.cutout([hills(-160, 160, -31, 1.6, 2.2, 2.4, -80)], 0xc9cee6, 13, { shadow: 1.2 }));
      g.add(this.cutout([hills(-160, 160, -36, 1.2, 3.1, 0.3, -80)], 0xaab2d6, 15, { shadow: 1 }));

      // piles of cut-paper gifts in the corners
      const giftColors = [0xe63946, 0xffb703, 0x2ec4b6, 0xff70a6, 0x9b5de5, 0x4cc9f0];
      let gi = 0;
      const gift = (x: number, y: number, w: number, h: number, z: number) => {
        const c = giftColors[gi++ % giftColors.length];
        const box = this.cutout([shapeOf(scissor([new V2(-w / 2, 0), new V2(w / 2, 0), new V2(w / 2, h), new V2(-w / 2, h)], rand, 0.12, 1.5))], c, 0, { shadow: 0.8 });
        const rib = this.cutout(
          [
            shapeOf([new V2(-w * 0.08, 0), new V2(w * 0.08, 0), new V2(w * 0.08, h), new V2(-w * 0.08, h)]),
            shapeOf([new V2(-w / 2, h * 0.42), new V2(w / 2, h * 0.42), new V2(w / 2, h * 0.58), new V2(-w / 2, h * 0.58)]),
            shapeOf([new V2(0, h), new V2(-w * 0.32, h + w * 0.22), new V2(-w * 0.3, h + w * 0.02)]),
            shapeOf([new V2(0, h), new V2(w * 0.32, h + w * 0.22), new V2(w * 0.3, h + w * 0.02)]),
          ],
          0xfff4dc,
          0.3,
          { depth: 0.15, shadow: 0 }
        );
        box.add(rib);
        box.position.set(x, y, z);
        box.rotation.z = (rand() - 0.5) * 0.25;
        g.add(box);
      };
      for (const side of [-1, 1]) {
        const bx = side * 52;
        gift(bx - 4, -33, 7, 6, 16);
        gift(bx + 4.5, -33.5, 6, 7.5, 16.2);
        gift(bx + 0.5, -27.4, 5, 4.5, 16.4);
        gift(bx + side * 12, -34, 5.5, 5, 16.1);
      }
      this.group.add(g);
      this.hoppers.push({ obj: g, base: 0, amt: 0.25 });

      // bunting: catenary of paper flags above the arena
      const flagColors = [0xe63946, 0xffb703, 0x2ec4b6, 0xff70a6, 0xf4f1de];
      const strPts: THREE.Vector3[] = [];
      const n = 15;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = -78 + t * 156;
        const y = 42 - Math.sin(t * Math.PI) * 13;
        strPts.push(new THREE.Vector3(x, y, 12));
        if (i > 0 && i < n) {
          const flag = this.cutout(
            [shapeOf(scissor([new V2(-2.6, 0), new V2(2.6, 0), new V2(0, -5.5)], rand, 0.12, 1.5))],
            flagColors[i % flagColors.length],
            0,
            { depth: 0.15, shadow: 0.8 }
          );
          const holder = new THREE.Group();
          holder.position.set(x, y, 12);
          holder.add(flag);
          this.group.add(holder);
          this.flags.push({ obj: holder, phase: i * 0.7 });
        }
      }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(new THREE.CatmullRomCurve3(strPts).getPoints(80)), new THREE.LineBasicMaterial({ color: 0xf4f1de }));
      this.group.add(line);
    }
  }

  private buildSnow() {
    const rand = this.rand;
    const geo = new THREE.ShapeGeometry(shapeOf(starPoints(0, 0, 1, 6, 0.4)));
    const mat = new THREE.MeshBasicMaterial({ color: 0xf4f1ff, transparent: true, opacity: 0.75, depthWrite: false });
    const count = 260;
    this.snow = new THREE.InstancedMesh(geo, mat, count);
    this.snow.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      const z = -72 + rand() * 64;
      const d = 60 - z;
      this.snowData.push({ x: (rand() - 0.5) * d * 3, y: (rand() - 0.5) * d * 1.6, z, s: 0.4 + rand() * 0.8, v: 3 + rand() * 5, r: rand() * 6, w: rand() * 6 });
    }
    this.group.add(this.snow);
  }

  update(time: number, dt: number, songBeat: number, pulse: number, energy: number) {
    for (const s of this.strokes) {
      const p = (songBeat - s.start) / s.dur;
      s.mat.uniforms.uProgress.value = Math.min(1, Math.max(0, p));
      s.mat.uniforms.uTime.value = time;
    }
    const beatIdx = Math.floor(songBeat);
    for (const st of this.stars) {
      const tw = (beatIdx + Math.floor(st.phase * 4)) % 4 === 0 ? pulse : 0;
      const s = 1 + tw * 0.6 * (0.3 + energy);
      st.mesh.scale.set(s, s, 1);
      st.mesh.rotation.z = Math.sin(time * 0.5 + st.phase * 10) * 0.2;
    }
    for (const h of this.hoppers) h.obj.position.y = h.base + pulse * energy * h.amt;
    for (const w of this.windows) w.color.setHSL(0.11, 1, 0.6 + pulse * energy * 0.2);
    for (const f of this.flags) f.obj.rotation.z = Math.sin(time * 1.3 + f.phase) * 0.08 + pulse * energy * 0.12 * Math.sin(f.phase * 3);

    const d = this.dummy;
    for (let i = 0; i < this.snowData.length; i++) {
      const s = this.snowData[i];
      const depth = 60 - s.z;
      s.y -= s.v * dt;
      if (s.y < -depth * 0.8) s.y += depth * 1.6;
      d.position.set(s.x + Math.sin(time * 0.7 + s.w) * 2, s.y, s.z);
      d.rotation.set(0, 0, s.r + time * 0.3);
      d.scale.setScalar(s.s);
      d.updateMatrix();
      this.snow.setMatrixAt(i, d.matrix);
    }
    this.snow.instanceMatrix.needsUpdate = true;
  }
}
