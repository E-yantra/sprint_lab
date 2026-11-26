/**
 * three.js renderer, lights, ground grid and orbit camera around a GeomMirror.
 * The scene is z-up like MuJoCo, so world coordinates need no conversion.
 * The view can also look through one of the scene's MuJoCo cameras, show one
 * as a corner inset, and keep the orbit camera centred on a moving body.
 * MuJoCo's overlays (overlay.ts) show in the orbit view only, not in camera images.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { GridSettings, Vec3 } from '../exercise/manifest';
import { insetRect, type MjCameras, type Rect } from './cameras';
import type { GeomMirror } from './geoms';
import { gridLines } from './grid';
import type { Overlay } from './overlay';

/** In MuJoCo world coordinates (z-up). */
export interface CameraSpec {
  position: Vec3;
  target: Vec3;
}

export function hasWebGL(doc: Pick<Document, 'createElement'> = document): boolean {
  try {
    const canvas = doc.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Front-left, slightly above, far enough to see the whole model. */
export function defaultCamera(center: ArrayLike<number>, extent: number): CameraSpec {
  const e = extent > 0 ? extent : 1;
  const target: Vec3 = [center[0], center[1], center[2]];
  return { target, position: [target[0] + 1.1 * e, target[1] + 0.8 * e, target[2] + 0.6 * e] };
}

export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.01, 50);
  private readonly controls: OrbitControls;
  private mirror: GeomMirror | null = null;
  private overlay: Overlay | null = null;
  private grid: THREE.LineSegments | null = null;
  private cameras: MjCameras | null = null;
  /** MuJoCo camera the main view looks through, or null for the orbit camera. */
  private viewIndex: number | null = null;
  private insetIndex: number | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene.background = new THREE.Color(0x15171c);
    const sky = new THREE.HemisphereLight(0xffffff, 0x334455, 1.2);
    sky.position.set(0, 0, 1); // its position is its "up"; three.js defaults to +y
    this.scene.add(sky);
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(1, 1.5, 2);
    this.scene.add(sun);
    this.setGrid(undefined);
    // OrbitControls reads camera.up when it is created, so set z-up first.
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.resize();
  }

  /** The floor grid: the usual 4 m one (undefined), one laid on the scene's own cells, or none (false). */
  setGrid(settings: GridSettings | false | undefined, floorZ = 0): void {
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
      (this.grid.material as THREE.Material).dispose();
      this.grid = null;
    }
    if (settings === false) return;
    if (settings === undefined) {
      const helper = new THREE.GridHelper(4, 40, 0x3a3d46, 0x262930);
      helper.rotation.x = Math.PI / 2; // GridHelper lies in x-z; the floor is x-y
      helper.position.z = floorZ + 0.0005; // just above the scene's floor plane
      this.grid = helper;
    } else {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(gridLines(settings, floorZ), 3));
      this.grid = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x3a3d46 }));
    }
    this.scene.add(this.grid);
  }

  /** Replace the drawn model; the previous mirror is disposed. */
  setMirror(mirror: GeomMirror | null): void {
    if (this.mirror) {
      this.scene.remove(this.mirror.root);
      this.mirror.dispose();
    }
    this.mirror = mirror;
    if (mirror) this.scene.add(mirror.root);
  }

  /** Replace the overlays; the previous ones are disposed. */
  setOverlay(overlay: Overlay | null): void {
    if (this.overlay) {
      this.scene.remove(this.overlay.root);
      this.overlay.dispose();
    }
    this.overlay = overlay;
    if (overlay) this.scene.add(overlay.root);
  }

  /** The scene's MuJoCo cameras; clears any camera view and inset. */
  setCameras(cameras: MjCameras | null): void {
    this.cameras = cameras;
    this.setView(null);
    this.setInset(null);
  }

  setCamera(spec: CameraSpec): void {
    this.camera.position.set(...spec.position);
    this.controls.target.set(...spec.target);
    this.controls.update();
  }

  /** Look through MuJoCo camera `index`, or null for the orbit camera. */
  setView(index: number | null): void {
    if (index !== null) this.cameras?.get(index);
    this.viewIndex = this.cameras ? index : null;
    this.controls.enabled = this.viewIndex === null;
  }

  get view(): number | null {
    return this.viewIndex;
  }

  /** Show MuJoCo camera `index` in a corner inset, or null for none. */
  setInset(index: number | null): void {
    if (index !== null) this.cameras?.get(index);
    this.insetIndex = this.cameras ? index : null;
  }

  get inset(): number | null {
    return this.insetIndex;
  }

  /** The inset's place in the canvas (CSS pixels, from the top left), or null when there is none. */
  insetRect(): Rect | null {
    if (this.insetIndex === null || !this.cameras) return null;
    return insetRect(this.canvas.clientWidth, this.canvas.clientHeight, this.cameras.aspect(this.insetIndex));
  }

  /**
   * Keep the orbit camera centred on a moving point: the target jumps to it and
   * the camera moves by the same amount, so orbiting and zooming still work.
   */
  follow(point: Vec3): void {
    const shift = new THREE.Vector3(...point).sub(this.controls.target);
    this.controls.target.add(shift);
    this.camera.position.add(shift);
  }

  resize(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w < 2 || h < 2) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** The canvas moved to another window (pop-out): match that screen's pixel density and size. */
  useWindow(win: Window): void {
    this.renderer.setPixelRatio(Math.min(win.devicePixelRatio, 2));
    this.resize();
  }

  render(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (this.viewIndex !== null && this.cameras) {
      this.renderThroughCamera(this.aimed(this.viewIndex, w / h));
    } else {
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    }
    const rect = this.insetRect();
    if (rect && this.insetIndex !== null) {
      // three.js viewports count from the bottom left.
      const bottom = h - rect.top - rect.height;
      this.renderer.setScissorTest(true);
      this.renderer.setScissor(rect.left, bottom, rect.width, rect.height);
      this.renderer.setViewport(rect.left, bottom, rect.width, rect.height);
      this.renderThroughCamera(this.aimed(this.insetIndex, rect.width / rect.height));
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
    }
  }

  /**
   * A MuJoCo <camera>'s image: without mesh back faces, as MuJoCo renders it (see
   * GeomMirror.setBackFaces), and without the overlays, as a real camera would see it.
   */
  private renderThroughCamera(camera: THREE.PerspectiveCamera): void {
    const overlayRoot = this.overlay?.root;
    const overlayShown = overlayRoot?.visible ?? false;
    if (overlayRoot) overlayRoot.visible = false;
    this.mirror?.setBackFaces(false);
    this.renderer.render(this.scene, camera);
    this.mirror?.setBackFaces(true);
    if (overlayRoot) overlayRoot.visible = overlayShown;
  }

  /** MuJoCo camera `index`, with its projection set for an image of this aspect. */
  private aimed(index: number, aspect: number): THREE.PerspectiveCamera {
    const cam = this.cameras!.get(index);
    if (cam.aspect !== aspect) {
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
    }
    return cam;
  }

  dispose(): void {
    this.setOverlay(null);
    this.setMirror(null);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
