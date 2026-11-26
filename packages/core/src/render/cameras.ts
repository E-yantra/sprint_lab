/**
 * The scene's MuJoCo <camera>s as three.js cameras, for looking through one
 * (full view) or showing its feed in a corner inset. A MuJoCo camera looks
 * along -z of its frame with +y up, as a three.js camera does, and the scene
 * is z-up like MuJoCo, so its world pose carries over unchanged.
 */
import * as THREE from 'three';
import type { MjData, MjModel } from '../engine/mujoco';
import { mjMatToQuaternion } from './geoms';

/** Aspect of a camera with no resolution set (MuJoCo's default is 1x1). */
const DEFAULT_ASPECT = 4 / 3;
const MARGIN = 8;
const MAX_WIDTH = 360;

export class MjCameras {
  private readonly cameras: THREE.PerspectiveCamera[] = [];
  private readonly aspects: number[] = [];

  constructor(model: MjModel) {
    for (let c = 0; c < model.ncam; c += 1) {
      this.cameras.push(new THREE.PerspectiveCamera(model.cam_fovy[c], DEFAULT_ASPECT, 0.005, 100));
      const w = model.cam_resolution[2 * c];
      const h = model.cam_resolution[2 * c + 1];
      this.aspects.push(w > 1 && h > 1 ? w / h : DEFAULT_ASPECT);
    }
  }

  get count(): number {
    return this.cameras.length;
  }

  get(index: number): THREE.PerspectiveCamera {
    const cam = this.cameras[index];
    if (!cam) throw new Error(`No camera ${index} (this scene has ${this.cameras.length})`);
    return cam;
  }

  /** Width / height of the camera's image. */
  aspect(index: number): number {
    return this.aspects[index];
  }

  /** Copy camera world poses from MuJoCo. Call after every physics advance. */
  sync(data: MjData): void {
    const xpos = data.cam_xpos;
    const xmat = data.cam_xmat;
    this.cameras.forEach((cam, c) => {
      cam.position.set(xpos[3 * c], xpos[3 * c + 1], xpos[3 * c + 2]);
      mjMatToQuaternion(xmat, 9 * c, cam.quaternion);
    });
  }
}

export interface Rect { left: number; top: number; width: number; height: number }

/** Where the inset goes in a view of the given CSS size: bottom-right, about a third wide. */
export function insetRect(viewWidth: number, viewHeight: number, aspect: number): Rect {
  let width = Math.min(MAX_WIDTH, viewWidth / 3);
  let height = width / aspect;
  const maxHeight = viewHeight * 0.45;
  if (height > maxHeight) {
    height = maxHeight;
    width = height * aspect;
  }
  width = Math.round(width);
  height = Math.round(height);
  return { left: viewWidth - width - MARGIN, top: viewHeight - height - MARGIN, width, height };
}
