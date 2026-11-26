/**
 * The path a robot drew on the floor, as an overhead camera tracking it would show it (eLSI-Sprint
 * Task 1A, firmware.trail): a line just above the floor through the robot's centre, from the
 * start of the run. Only for the eyes: the line sensors read the floor image, not this.
 */
import * as THREE from 'three';

const MAX_POINTS = 20_000;
/** A new point once the robot moved this far (m). */
const STEP = 0.004;
const HEIGHT = 0.004;

export class Trail {
  readonly object: THREE.Line;
  private readonly positions = new Float32Array(MAX_POINTS * 3);
  private readonly geometry = new THREE.BufferGeometry();
  private count = 0;

  constructor(color = 0xff5a1f) {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setDrawRange(0, 0);
    this.object = new THREE.Line(this.geometry, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 }));
    this.object.frustumCulled = false;
    this.object.renderOrder = 10;
  }

  /** A new run: forget the old path. */
  reset(): void {
    this.count = 0;
    this.geometry.setDrawRange(0, 0);
  }

  /** The robot's centre now (MuJoCo world coordinates, z up). */
  add(x: number, y: number): void {
    if (this.count >= MAX_POINTS) return;
    if (this.count > 0) {
      const o = (this.count - 1) * 3;
      if (Math.hypot(x - this.positions[o], y - this.positions[o + 1]) < STEP) return;
    }
    this.positions.set([x, y, HEIGHT], this.count * 3);
    this.count += 1;
    this.geometry.setDrawRange(0, this.count);
    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  get points(): number {
    return this.count;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.geometry.dispose();
    (this.object.material as THREE.Material).dispose();
  }
}
