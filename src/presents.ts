import * as THREE from "three";
import { mergeBufferGeometries } from "three/examples/jsm/utils/BufferGeometryUtils";

function tagged(geo: THREE.BufferGeometry, ribbon: number) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.setAttribute("aRibbon", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(ribbon), 1));
  return g;
}

/** A folded-paper present: box, two ribbon bands and a bow. ~2.4 units across. */
function presentGeometry() {
  const s = 2.8;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(tagged(new THREE.BoxGeometry(s, s, s), 0));
  parts.push(tagged(new THREE.BoxGeometry(s * 0.2, s * 1.02, s * 1.02), 1));
  parts.push(tagged(new THREE.BoxGeometry(s * 1.02, s * 0.2, s * 1.02), 1));
  for (const side of [-1, 1]) {
    const loop = new THREE.BoxGeometry(s * 0.42, s * 0.16, s * 0.3);
    loop.rotateZ(side * 0.6);
    loop.translate(side * s * 0.17, s * 0.62, 0);
    parts.push(tagged(loop, 1));
  }
  return mergeBufferGeometries(parts)!;
}

export interface PresentInstance {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rz: number;
  scale: number;
  color: THREE.Color;
  pattern: number;
}

export class PresentRenderer {
  mesh: THREE.InstancedMesh;
  telegraphs: THREE.InstancedMesh;
  private patternAttr: THREE.InstancedBufferAttribute;
  private count = 0;
  private tCount = 0;
  private dummy = new THREE.Object3D();
  private material: THREE.ShaderMaterial;

  constructor(capacity: number, atlas: THREE.Texture, grain: THREE.Texture, clip: THREE.Plane[]) {
    const geo = presentGeometry();
    this.patternAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.patternAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aPattern", this.patternAttr);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uAtlas: { value: atlas },
        uGrain: { value: grain },
        uLightDir: { value: new THREE.Vector3(0, 0, 1) },
        uRibbon: { value: new THREE.Color(0xfff4dc) },
      },
      clipping: true,
      vertexShader: /* glsl */ `
        #include <common>
        #include <clipping_planes_pars_vertex>
        attribute float aRibbon;
        attribute float aPattern;
        varying vec2 vUv;
        varying float vRibbon;
        varying float vPattern;
        varying vec3 vColor;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vRibbon = aRibbon;
          vPattern = aPattern;
          vColor = instanceColor;
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vViewPos = mvPosition.xyz;
          gl_Position = projectionMatrix * mvPosition;
          #include <clipping_planes_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <clipping_planes_pars_fragment>
        uniform sampler2D uAtlas;
        uniform sampler2D uGrain;
        uniform vec3 uLightDir;
        uniform vec3 uRibbon;
        varying vec2 vUv;
        varying float vRibbon;
        varying float vPattern;
        varying vec3 vColor;
        varying vec3 vViewPos;
        void main() {
          #include <clipping_planes_fragment>
          vec3 n = normalize(cross(dFdx(vViewPos), dFdy(vViewPos)));
          float diff = max(dot(n, uLightDir), 0.0);
          vec3 base;
          if (vRibbon < 0.5) {
            vec2 q = vec2(mod(vPattern, 2.0), floor(vPattern / 2.0)) * 0.5;
            float m = texture2D(uAtlas, q + 0.01 + fract(vUv) * 0.48).r;
            base = mix(vColor, mix(vColor, vec3(1.0, 0.96, 0.88), 0.6), m);
          } else {
            base = uRibbon;
          }
          float g = texture2D(uGrain, vUv * 0.8).r;
          vec3 col = base * (0.42 + 0.72 * diff) * (0.86 + 0.16 * g);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.material.clippingPlanes = clip;
    this.material.clipShadows = true;

    this.mesh = new THREE.InstancedMesh(geo, this.material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;

    // pencil-sketch outline that warns where a present is about to appear
    const outline = new THREE.Shape([new THREE.Vector2(-1.6, -1.6), new THREE.Vector2(1.6, -1.6), new THREE.Vector2(1.6, 1.6), new THREE.Vector2(-1.6, 1.6)]);
    outline.holes.push(new THREE.Path([new THREE.Vector2(-1.2, -1.2), new THREE.Vector2(-1.2, 1.2), new THREE.Vector2(1.2, 1.2), new THREE.Vector2(1.2, -1.2)]));
    const tmat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, clippingPlanes: clip });
    this.telegraphs = new THREE.InstancedMesh(new THREE.ShapeGeometry(outline), tmat, capacity);
    this.telegraphs.setColorAt(0, new THREE.Color());
    this.telegraphs.frustumCulled = false;
    this.telegraphs.count = 0;
  }

  setLight(viewDir: THREE.Vector3) {
    this.material.uniforms.uLightDir.value.copy(viewDir);
  }

  begin() {
    this.count = 0;
    this.tCount = 0;
  }

  push(p: PresentInstance) {
    if (this.count >= this.mesh.instanceMatrix.count) return;
    const d = this.dummy;
    d.position.set(p.x, p.y, 0);
    d.rotation.set(p.rx, p.ry, p.rz);
    d.scale.setScalar(p.scale);
    d.updateMatrix();
    this.mesh.setMatrixAt(this.count, d.matrix);
    this.mesh.setColorAt(this.count, p.color);
    this.patternAttr.setX(this.count, p.pattern);
    this.count++;
  }

  pushTelegraph(x: number, y: number, progress: number, color: THREE.Color) {
    if (this.tCount >= this.telegraphs.instanceMatrix.count) return;
    const d = this.dummy;
    d.position.set(x, y, -0.5);
    d.rotation.set(0, 0, (1 - progress) * 1.6 + 0.2);
    d.scale.setScalar(0.4 + 0.6 * progress);
    d.updateMatrix();
    this.telegraphs.setMatrixAt(this.tCount, d.matrix);
    this.telegraphs.setColorAt(this.tCount, color);
    this.tCount++;
  }

  end() {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    this.patternAttr.needsUpdate = true;
    this.telegraphs.count = this.tCount;
    this.telegraphs.instanceMatrix.needsUpdate = true;
    this.telegraphs.instanceColor!.needsUpdate = true;
  }
}
