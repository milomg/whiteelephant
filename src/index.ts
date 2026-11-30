import * as THREE from "three";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader";
import Stats from "stats.js";
import { ARENA, BEAT, PLAYER_PAD, SECTIONS, beatTime, sectionAt, timeBeat } from "./config";
import { Bullet, HITTABLE_SCALE, HIT_R, MAX_AGE_S, buildChart, bulletPos, inArena, presentScale, resolveAim } from "./chart";
import { paperGrain, brushTexture, wrapAtlas } from "./textures";
import { Scenery } from "./scenery";
import { PresentRenderer } from "./presents";
import { Confetti } from "./confetti";

// ---------------------------------------------------------------------------
// Dev flags: ?beat=120 starts there, ?god disables death, ?stats shows fps.
const params = new URLSearchParams(location.search);
const START_BEAT = params.has("beat") ? Number(params.get("beat")) : 0;
const GOD = params.has("god");

let stats: Stats | undefined;
if (params.has("stats")) {
  stats = new Stats();
  stats.showPanel(0);
  document.body.appendChild(stats.dom);
}

// ---------------------------------------------------------------------------
// Renderer, camera, lights

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x141a3a, 1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.localClippingEnabled = true;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const CAM_Z = 60;
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(0, 0, CAM_Z);

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

scene.add(new THREE.HemisphereLight(0xc7d6ff, 0x4a3b5c, 0.75));
const sun = new THREE.DirectionalLight(0xfff1dc, 0.85);
const LIGHT_DIR = new THREE.Vector3(-0.22, 0.32, 1).normalize();
sun.position.copy(LIGHT_DIR).multiplyScalar(100);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.radius = 4;
sun.shadow.bias = -0.0005;
Object.assign(sun.shadow.camera, { left: -62, right: 62, top: 36, bottom: -36, near: 60, far: 140 });
scene.add(sun);
scene.add(sun.target);

// ---------------------------------------------------------------------------
// Textures and world

const grain = paperGrain();
const brush = brushTexture();
const atlas = wrapAtlas();

const scenery = new Scenery(grain, brush);
scene.add(scenery.group);

// The play area: a sheet of vellum that catches shadows, framed by a kraft paper strip.
{
  const vellum = new THREE.Mesh(
    new THREE.PlaneGeometry(ARENA.maxX - ARENA.minX, ARENA.maxY - ARENA.minY),
    new THREE.MeshBasicMaterial({ color: 0x161a3c, transparent: true, opacity: 0.42, depthWrite: false })
  );
  vellum.position.z = -3.1;
  scene.add(vellum);
  const catcher = new THREE.Mesh(
    new THREE.PlaneGeometry(ARENA.maxX - ARENA.minX, ARENA.maxY - ARENA.minY),
    new THREE.ShadowMaterial({ color: 0x05061a, opacity: 0.45 })
  );
  catcher.position.z = -3;
  catcher.receiveShadow = true;
  scene.add(catcher);
}

const frame = (() => {
  const w = 3.2;
  const jag = (pts: THREE.Vector2[]) => {
    const out: THREE.Vector2[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const n = Math.round(a.distanceTo(b) / 2);
      for (let s = 0; s < n; s++) {
        const t = s / n;
        out.push(new THREE.Vector2(a.x + (b.x - a.x) * t + (Math.random() - 0.5) * 0.35, a.y + (b.y - a.y) * t + (Math.random() - 0.5) * 0.35));
      }
    }
    return out;
  };
  const { minX, maxX, minY, maxY } = ARENA;
  const outer = new THREE.Shape(
    jag([new THREE.Vector2(minX - w, minY - w), new THREE.Vector2(maxX + w, minY - w), new THREE.Vector2(maxX + w, maxY + w), new THREE.Vector2(minX - w, maxY + w)])
  );
  outer.holes.push(new THREE.Path([new THREE.Vector2(minX, minY), new THREE.Vector2(minX, maxY), new THREE.Vector2(maxX, maxY), new THREE.Vector2(maxX, minY)]));
  const g2 = grain.clone();
  g2.needsUpdate = true;
  g2.repeat.set(1 / 20, 1 / 20);
  const mat = new THREE.MeshLambertMaterial({ color: 0xc89f72, map: g2, emissive: 0x000000 });
  const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(outer, { depth: 0.8, bevelEnabled: false }), mat);
  mesh.position.z = 0.6;
  mesh.castShadow = true;
  // stitching
  const m = w / 2;
  const pts = [
    new THREE.Vector3(minX - m, minY - m, 1.45),
    new THREE.Vector3(maxX + m, minY - m, 1.45),
    new THREE.Vector3(maxX + m, maxY + m, 1.45),
    new THREE.Vector3(minX - m, maxY + m, 1.45),
    new THREE.Vector3(minX - m, minY - m, 1.45),
  ];
  const stitch = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0xf8efe0, dashSize: 1.1, gapSize: 0.9 }));
  stitch.computeLineDistances();
  const g = new THREE.Group();
  g.add(mesh, stitch);
  scene.add(g);
  return { group: g, mat };
})();

const clip = [
  new THREE.Plane(new THREE.Vector3(-1, 0, 0), ARENA.maxX),
  new THREE.Plane(new THREE.Vector3(1, 0, 0), -ARENA.minX),
  new THREE.Plane(new THREE.Vector3(0, -1, 0), ARENA.maxY),
  new THREE.Plane(new THREE.Vector3(0, 1, 0), -ARENA.minY),
];
const presents = new PresentRenderer(3000, atlas, grain, clip);
scene.add(presents.mesh, presents.telegraphs);

const confetti = new Confetti(500);
scene.add(confetti.mesh);

const bullets: Bullet[] = buildChart();
console.log(`chart: ${bullets.length} presents`);

// ---------------------------------------------------------------------------
// Player: a folded-paper white elephant with a paper heart for a hitbox.

const player = new THREE.Group();
const GRAZE_R = 4.2;

function heartShape(s: number) {
  const h = new THREE.Shape();
  h.moveTo(0, -0.9 * s);
  h.bezierCurveTo(-0.2 * s, -0.6 * s, -1 * s, -0.25 * s, -1 * s, 0.25 * s);
  h.bezierCurveTo(-1 * s, 0.75 * s, -0.35 * s, 0.95 * s, 0, 0.5 * s);
  h.bezierCurveTo(0.35 * s, 0.95 * s, 1 * s, 0.75 * s, 1 * s, 0.25 * s);
  h.bezierCurveTo(1 * s, -0.25 * s, 0.2 * s, -0.6 * s, 0, -0.9 * s);
  return h;
}
const heart = new THREE.Mesh(
  new THREE.ExtrudeGeometry(heartShape(0.75), { depth: 0.3, bevelEnabled: false }),
  new THREE.MeshLambertMaterial({ color: 0xe63946, emissive: 0x5a0c14 })
);
const heartBack = new THREE.Mesh(new THREE.ShapeGeometry(heartShape(1.05)), new THREE.MeshBasicMaterial({ color: 0xfff6e6 }));
heart.position.z = 2.0;
heartBack.position.z = 1.95;
const focusRing = new THREE.Mesh(new THREE.RingGeometry(HIT_R - 0.15, HIT_R, 40), new THREE.MeshBasicMaterial({ color: 0xfff6e6, transparent: true, opacity: 0.8 }));
focusRing.position.z = 2.2;
player.add(heart, heartBack, focusRing);
scene.add(player);

let elephant: THREE.Object3D | undefined;
const elephantMat = new THREE.MeshPhongMaterial({ color: 0xf7f1e6, flatShading: true, shininess: 0, specular: 0x000000 });

// ---------------------------------------------------------------------------
// Assets

const sound = new Audio("roundtablerival.mp3");
sound.volume = 0.3;
sound.preload = "auto";
let loaded = 0;
const need = 2;
const onLoaded = () => {
  loaded++;
  if (loaded === need) ready();
};
sound.addEventListener("canplaythrough", onLoaded, { once: true });
new OBJLoader().load("elephant2.obj", (obj) => {
  obj.traverse((el) => {
    if (el instanceof THREE.Mesh) {
      el.material = elephantMat;
      el.castShadow = true;
    }
  });
  // centre the body on the heart (the model's origin sits at its rump) so what you see is what can be hit
  const ELEPHANT_SCALE = 0.8;
  const c = new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3());
  obj.scale.setScalar(ELEPHANT_SCALE);
  obj.position.set(-c.x * ELEPHANT_SCALE, -c.y * ELEPHANT_SCALE, 0);
  elephant = obj;
  player.add(obj);
  onLoaded();
});

// ---------------------------------------------------------------------------
// Game state

type Mode = "loading" | "title" | "playing" | "paused" | "dead" | "won";
let mode: Mode = "loading";
let deaths = 0;
let grazes = 0;
let best = 0;
let checkpointBeat = START_BEAT;
let invulnUntil = 0;
let deadAt = 0;
const keys: Record<string, boolean> = {};
const START_POS = new THREE.Vector2(-25, 0);

const $ = (id: string) => document.getElementById(id)!;
const overlay = $("overlay");
const fill = $("fill");
const sectionLabel = $("section");
const statsEl = $("stats");

function showOverlay(html: string) {
  overlay.innerHTML = html;
  overlay.classList.remove("hidden");
}
function hideOverlay() {
  overlay.classList.add("hidden");
}

function ready() {
  const dur = sound.duration;
  for (const s of SECTIONS) {
    const t = document.createElement("div");
    t.className = "tick";
    t.style.left = `${(beatTime(s.beat) / dur) * 100}%`;
    $("progress").appendChild(t);
  }
  sound.currentTime = START_BEAT > 0 ? beatTime(START_BEAT) - 2 * BEAT : 0;
  mode = "title";
  showOverlay(
    `<h1>White Elephant</h1><p>Dodge the gifts. Only the heart can be hit.</p>` +
      `<p class="small">WASD / arrows to move · Shift to focus · Space to pause</p>` +
      `<p><b>Space</b> or click to start${START_BEAT ? ` (beat ${START_BEAT})` : ""}</p>`
  );
  if (params.has("autostart")) primary();
}

function resetTo(beat: number) {
  const t = beat > 0 ? Math.max(0, beatTime(beat) - 2 * BEAT) : 0;
  sound.currentTime = t;
  for (const b of bullets) {
    b.aimed = false;
    b.grazed = false;
  }
  player.position.set(START_POS.x, START_POS.y, 0);
  player.rotation.set(0, 0, 0);
  confetti.clear();
  invulnUntil = t + (beat > 0 ? 2 * BEAT + 0.8 : 0);
}

function play() {
  hideOverlay();
  mode = "playing";
  sound.play();
}

function die() {
  if (GOD) return;
  mode = "dead";
  deaths++;
  deadAt = performance.now();
  sound.pause();
  confetti.burst(player.position.x, player.position.y, 140, 45, 1.1);
  const pct = Math.round((sound.currentTime / sound.duration) * 100);
  best = Math.max(best, pct);
  const sec = sectionAt(timeBeat(sound.currentTime));
  checkpointBeat = sec.section.beat;
  setTimeout(() => {
    if (mode !== "dead") return;
    showOverlay(
      `<h1>Unwrapped!</h1><p>${pct}% of the way, in <i>${sec.section.name}</i></p>` +
        `<p><b>Space</b> retry from ${sec.section.name} · <b>R</b> from the top</p>`
    );
  }, 650);
}

function win() {
  mode = "won";
  showOverlay(
    `<h1>Happy Holidays!</h1><p>You made it through every gift.</p>` +
      `<p>${deaths} ${deaths === 1 ? "death" : "deaths"} · ${grazes} grazes</p><p class="small"><b>R</b> to play again</p>`
  );
}
sound.addEventListener("ended", () => {
  if (mode === "playing") win();
});

function primary() {
  if (mode === "title") {
    resetTo(START_BEAT);
    play();
  } else if (mode === "playing") {
    mode = "paused";
    sound.pause();
    showOverlay(`<h1>Paused</h1><p><b>Space</b> to continue</p>`);
  } else if (mode === "paused") play();
  else if (mode === "dead") {
    resetTo(checkpointBeat);
    play();
  } else if (mode === "won") {
    resetTo(0);
    play();
  }
}

window.addEventListener("keydown", (e) => {
  keys[e.key.toLowerCase()] = true;
  if (e.key === "Shift") keys.shift = true;
  if (e.key === " ") {
    e.preventDefault();
    primary();
  }
  if (e.key.toLowerCase() === "r" && mode !== "loading" && mode !== "title") {
    checkpointBeat = 0;
    resetTo(0);
    play();
  }
});
window.addEventListener("keyup", (e) => {
  keys[e.key.toLowerCase()] = false;
  if (e.key === "Shift") keys.shift = false;
});
window.addEventListener("click", primary);
window.addEventListener("blur", () => {
  if (mode === "playing") primary();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && mode === "playing") primary();
});

// ---------------------------------------------------------------------------
// Frame loop

const tmp = { x: 0, y: 0 };
const col = new THREE.Color();
const tcol = new THREE.Color();
const TELEGRAPH_LEAD = 0.75 * BEAT;

function lowerBound(t: number) {
  let lo = 0;
  let hi = bullets.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bullets[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}


function movePlayer(dt: number) {
  const speed = keys.shift ? 20 : 45;
  let dx = 0;
  let dy = 0;
  if (keys.w || keys.arrowup) dy += 1;
  if (keys.s || keys.arrowdown) dy -= 1;
  if (keys.a || keys.arrowleft) dx -= 1;
  if (keys.d || keys.arrowright) dx += 1;
  const len = Math.hypot(dx, dy) || 1;
  player.position.x += (dx / len) * speed * dt;
  player.position.y += (dy / len) * speed * dt;
  player.position.x = THREE.MathUtils.clamp(player.position.x, ARENA.minX + PLAYER_PAD, ARENA.maxX - PLAYER_PAD);
  player.position.y = THREE.MathUtils.clamp(player.position.y, ARENA.minY + PLAYER_PAD, ARENA.maxY - PLAYER_PAD);
  player.rotation.z += ((dy / len) * 0.18 - player.rotation.z) * Math.min(1, dt * 10);
}

function drawBullets(now: number, playing: boolean) {
  presents.begin();
  const px = player.position.x;
  const py = player.position.y;
  const end = now + TELEGRAPH_LEAD;
  let hit = false;
  for (let i = lowerBound(now - MAX_AGE_S); i < bullets.length; i++) {
    const b = bullets[i];
    if (b.t > end) break;
    const entryT = b.t + b.entryU * BEAT;
    if (now < entryT) {
      if (now >= entryT - TELEGRAPH_LEAD) {
        if (b.aim) {
          tmp.x = b.x;
          tmp.y = b.y;
        } else bulletPos(b, b.entryU, tmp);
        tcol.setHex(b.color).lerp(col.setHex(0xfff6e6), 0.45);
        presents.pushTelegraph(
          THREE.MathUtils.clamp(tmp.x, ARENA.minX + 1.5, ARENA.maxX - 1.5),
          THREE.MathUtils.clamp(tmp.y, ARENA.minY + 1.5, ARENA.maxY - 1.5),
          1 - (entryT - now) / TELEGRAPH_LEAD,
          tcol
        );
      }
      if (now < b.t) continue;
    }
    const u = (now - b.t) / BEAT;
    if (u > b.life) continue;
    if (b.aim && !b.aimed) resolveAim(b, px, py);
    bulletPos(b, u, tmp);
    if (!inArena(tmp.x, tmp.y, 2.5)) continue;
    const pop = presentScale(b, u);
    if (pop < HITTABLE_SCALE) continue;
    presents.push({
      x: tmp.x,
      y: tmp.y,
      rx: 0.45 + b.spinX * u * 0.5,
      ry: 0.6 + b.spinY * u,
      rz: Math.sin(u * 1.3 + b.spinX * 5) * 0.2,
      scale: pop,
      color: col.setHex(b.color),
      pattern: b.pattern,
    });
    if (playing) {
      const d = Math.hypot(tmp.x - px, tmp.y - py);
      if (d < HIT_R && now >= invulnUntil) hit = true;
      else if (d < GRAZE_R && !b.grazed) {
        b.grazed = true;
        grazes++;
        confetti.burst(tmp.x, tmp.y, 2, 10, 0.5);
      }
    }
  }
  presents.end();
  return hit;
}

const lightView = new THREE.Vector3();
let last = performance.now();

function animate() {
  requestAnimationFrame(animate);
  stats?.begin();
  const nowMs = performance.now();
  const dt = Math.min(0.05, (nowMs - last) / 1000);
  last = nowMs;
  const time = nowMs / 1000;

  const songT = sound.currentTime;
  const songBeat = timeBeat(songT);
  const frac = songBeat - Math.floor(songBeat);
  const pulse = songBeat >= 0 ? Math.exp(-frac * 5) : 0;
  const { section } = sectionAt(songBeat);
  const energy = section.energy;

  if (mode === "playing") movePlayer(dt);
  const hit = mode !== "loading" && drawBullets(songT, mode === "playing");
  if (hit) die();
  if (mode === "playing" && songT > 0) best = Math.max(best, Math.round((songT / sound.duration) * 100));

  // player cosmetics
  const blinking = mode === "playing" && songT < invulnUntil;
  if (elephant) elephant.visible = !blinking || Math.floor(time * 12) % 2 === 0;
  focusRing.visible = !!keys.shift && mode === "playing";
  heart.scale.setScalar(1 + pulse * 0.15);
  if (mode === "dead") {
    const k = Math.min(1, (nowMs - deadAt) / 600);
    player.rotation.z = -k * 0.9;
    player.position.y -= dt * 6 * k;
  }

  confetti.update(dt);
  scenery.update(time, dt, songBeat, mode === "playing" ? pulse : pulse * 0.3, energy);
  frame.group.scale.setScalar(1 + pulse * energy * 0.004);
  frame.mat.emissive.setRGB(0.12 * pulse * energy, 0.07 * pulse * energy, 0.02 * pulse * energy);

  // camera: subtle parallax towards the player, little bump on strong beats
  const cx = player.position.x * 0.05;
  const cy = player.position.y * 0.05;
  camera.position.x += (cx - camera.position.x) * Math.min(1, dt * 3);
  camera.position.y += (cy - camera.position.y) * Math.min(1, dt * 3);
  camera.position.z = CAM_Z - (mode === "playing" ? pulse * energy * 0.7 : 0);
  camera.lookAt(camera.position.x * 0.5, camera.position.y * 0.5, 0);
  camera.updateMatrixWorld();
  lightView.copy(LIGHT_DIR).transformDirection(camera.matrixWorldInverse);
  presents.setLight(lightView);

  // HUD
  if (sound.duration) fill.style.width = `calc(${(songT / sound.duration) * 100}% - 6px)`;
  sectionLabel.textContent = mode === "playing" || mode === "paused" ? section.name : "";
  statsEl.textContent = `deaths ${deaths} · grazes ${grazes} · best ${best}%${GOD ? " · god mode" : ""}`;

  renderer.render(scene, camera);
  stats?.end();
}

player.position.set(START_POS.x, START_POS.y, 0);
animate();
