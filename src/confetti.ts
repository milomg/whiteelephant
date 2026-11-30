import * as THREE from "three";

interface Bit {
  alive: boolean;
  p: THREE.Vector3;
  v: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  life: number;
  scale: number;
}

/** Scraps of wrapping paper. */
export class Confetti {
  mesh: THREE.InstancedMesh;
  private bits: Bit[] = [];
  private next = 0;
  private dummy = new THREE.Object3D();
  private colors = [0xe63946, 0xffb703, 0x2ec4b6, 0xff70a6, 0x4cc9f0, 0xf4f1de, 0x9b5de5].map((c) => new THREE.Color(c));

  constructor(capacity = 400) {
    const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 0.6), mat, capacity);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < capacity; i++) {
      this.bits.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), rot: new THREE.Euler(), spin: new THREE.Vector3(), life: 0, scale: 1 });
      this.mesh.setColorAt(i, this.colors[i % this.colors.length]);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
  }

  burst(x: number, y: number, n: number, power: number, size = 1) {
    for (let i = 0; i < n; i++) {
      const b = this.bits[this.next];
      this.next = (this.next + 1) % this.bits.length;
      const a = Math.random() * Math.PI * 2;
      const s = power * (0.3 + Math.random() * 0.7);
      b.alive = true;
      b.p.set(x, y, 2 + Math.random() * 2);
      b.v.set(Math.cos(a) * s, Math.sin(a) * s + power * 0.4, (Math.random() - 0.2) * s * 0.5);
      b.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      b.spin.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 8);
      b.life = 2.5 + Math.random() * 1.5;
      b.scale = size * (0.6 + Math.random() * 0.9);
    }
  }

  clear() {
    for (const b of this.bits) b.alive = false;
  }

  update(dt: number) {
    const d = this.dummy;
    for (let i = 0; i < this.bits.length; i++) {
      const b = this.bits[i];
      if (b.alive) {
        b.life -= dt;
        if (b.life <= 0) b.alive = false;
        // flutter: heavy drag, gentle gravity
        b.v.multiplyScalar(Math.exp(-2.2 * dt));
        b.v.y -= 22 * dt;
        b.p.addScaledVector(b.v, dt);
        b.p.x += Math.sin(b.life * 5 + i) * dt * 3;
        b.rot.x += b.spin.x * dt;
        b.rot.y += b.spin.y * dt;
        b.rot.z += b.spin.z * dt;
      }
      d.position.copy(b.p);
      d.rotation.copy(b.rot);
      d.scale.setScalar(b.alive ? b.scale * Math.min(1, b.life) : 0);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
