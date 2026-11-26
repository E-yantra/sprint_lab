/**
 * MuJoCo's own visual overlays (the desktop viewer's frames, contacts, forces,
 * centres of mass, joint axes, ...), drawn over the three.js scene. MuJoCo
 * computes them (mjv_addGeoms); this draws its decor geoms as instanced
 * shapes, a few draw calls in all. While no layer is on, nothing is computed
 * and no MuJoCo memory is held: allocating at every exercise open would split
 * the heap that the 512 MB Hola scenes need in one piece.
 *
 * Body frames and inertia boxes are only emitted when the bodies' own geoms are
 * asked for too, so every category is asked for and only the decor is kept.
 * MuJoCo shows one kind of frame at a time; each further kind ticked is one
 * more pass. Labels (names, force values) are text sprites at their geoms.
 */
import * as THREE from 'three';
import type { MainModule, MjData, MjModel } from '../engine/mujoco';

type MjvOption = InstanceType<MainModule['MjvOption']>;
type Mj = { option: MjvOption; frameOption: MjvOption; perturb: InstanceType<MainModule['MjvPerturb']>; scene: InstanceType<MainModule['MjvScene']> };

/** The overlays MuJoCo computes, in menu order. */
export const DECOR_LAYERS = [
  'bodyFrames', 'siteFrames', 'geomFrames', 'cameraFrames', 'lightFrames', 'contactFrames', 'worldFrame',
  'contacts', 'forces', 'splitForces', 'islands',
  'com', 'inertia', 'scaledInertia', 'skeleton', 'bodyBounds', 'meshBounds',
  'joints', 'actuators', 'activation', 'equality',
  'cameras', 'lights', 'rangefinders', 'fixedBodies',
] as const;
export type OverlayLayer = (typeof DECOR_LAYERS)[number];

/** mjtFrame values of the frame layers. */
const FRAME_OF: Partial<Record<OverlayLayer, number>> = {
  bodyFrames: 1, geomFrames: 2, siteFrames: 3, cameraFrames: 4, lightFrames: 5, contactFrames: 6, worldFrame: 7,
};
/** mjtVisFlag values of the other layers; a layer that changes another (split forces) turns that one on too. */
const FLAGS_OF: Partial<Record<OverlayLayer, number[]>> = {
  contacts: [14], // mjVIS_CONTACTPOINT
  forces: [16], // mjVIS_CONTACTFORCE
  splitForces: [16, 17], // + mjVIS_CONTACTSPLIT
  islands: [15], // mjVIS_ISLAND: colours the bodies' own geoms (islandColors)
  com: [20], // mjVIS_COM
  inertia: [10], // mjVIS_INERTIA
  scaledInertia: [10, 11], // + mjVIS_SCLINERTIA: boxes at water density, so their size shows mass
  skeleton: [19], // mjVIS_AUTOCONNECT
  bodyBounds: [28], // mjVIS_BODYBVH
  meshBounds: [29], // mjVIS_MESHBVH
  joints: [2], // mjVIS_JOINT
  actuators: [4], // mjVIS_ACTUATOR
  activation: [4, 5], // + mjVIS_ACTIVATION
  equality: [9], // mjVIS_CONSTRAINT
  cameras: [3], // mjVIS_CAMERA
  lights: [6], // mjVIS_LIGHT
  rangefinders: [8], // mjVIS_RANGEFINDER
  fixedBodies: [22], // mjVIS_STATIC
};

/** MuJoCo's label kinds offered (tendon, flex, skin and selection labels have nothing to show yet). */
export const LABEL_KINDS = [
  'none', 'bodies', 'joints', 'geoms', 'sites', 'cameras', 'lights', 'actuators', 'equality', 'contactPoints', 'contactForces', 'islands',
] as const;
export type LabelKind = (typeof LABEL_KINDS)[number];
/** mjtLabel value, and the flag of the decor the label is written on (none for model geoms). */
const LABEL_OF: Record<LabelKind, [number, number?]> = {
  none: [0], bodies: [1], joints: [2, 2], geoms: [3], sites: [4], cameras: [5, 3], lights: [6, 6], actuators: [8, 4],
  equality: [9, 9], contactPoints: [14, 14], contactForces: [15, 16], islands: [16],
};

const NVISFLAG = 31;
const FRAME_NONE = 0;
const OBJ_GEOM = 5;
/** Bounding boxes bigger than this are an infinite plane's (the world body's): left out. */
const MAX_BOX = 1e3;
const CAT_ALL = 7;
const CAT_DECOR = 4;
/** Room for the overlays on top of the model's own geoms. */
const DECOR_ROOM = 4000;

const GEOM_SPHERE = 2;
const GEOM_CAPSULE = 3;
const GEOM_ELLIPSOID = 4;
const GEOM_CYLINDER = 5;
const GEOM_BOX = 6;
const GEOM_ARROW = 100;
const GEOM_ARROW1 = 101;
const GEOM_ARROW2 = 102;
const GEOM_LINE = 103;
const GEOM_LINEBOX = 104;

/** Unit shapes, along local z: radius 1, half-length 1, centred; the cone's tip is at +1. */
type Shape = 'sphere' | 'cylinder' | 'cone' | 'box';
const SHAPES: Shape[] = ['sphere', 'cylinder', 'cone', 'box'];
function unitGeometry(shape: Shape): THREE.BufferGeometry {
  switch (shape) {
    case 'sphere': return new THREE.SphereGeometry(1, 16, 12);
    case 'cylinder': return new THREE.CylinderGeometry(1, 1, 2, 16).rotateX(Math.PI / 2);
    case 'cone': return new THREE.ConeGeometry(1, 2, 16).rotateX(Math.PI / 2);
    case 'box': return new THREE.BoxGeometry(2, 2, 2);
  }
}
/** A see-through overlay (alpha below 1, e.g. inertia boxes) is drawn at this opacity. */
const SEE_THROUGH_OPACITY = 0.4;

/** One shape's instances, opaque or see-through, grown as needed. */
class Batch {
  mesh: THREE.InstancedMesh;
  count = 0;

  constructor(private readonly geometry: THREE.BufferGeometry, private readonly material: THREE.Material, private readonly name: string) {
    this.mesh = this.make(64);
  }

  private make(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    mesh.name = this.name;
    mesh.frustumCulled = false; // instances move every frame; the bounds would go stale
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, new THREE.Color());
    mesh.count = 0;
    return mesh;
  }

  /** Append one instance; returns the replaced mesh when it had to grow. */
  add(matrix: Float64Array, color: THREE.Color): THREE.InstancedMesh | null {
    let replaced: THREE.InstancedMesh | null = null;
    if (this.count === this.mesh.instanceMatrix.count) {
      const old = this.mesh;
      this.mesh = this.make(old.instanceMatrix.count * 2);
      this.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      this.mesh.instanceColor!.array.set(old.instanceColor!.array);
      old.dispose();
      replaced = old;
    }
    this.mesh.instanceMatrix.array.set(matrix, this.count * 16);
    this.mesh.setColorAt(this.count, color);
    this.count += 1;
    return replaced;
  }

  finish(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.count = 0;
  }
}

/** Lines (rangefinder rays, camera frustum edges, line boxes), one draw call. */
class Lines {
  readonly object: THREE.LineSegments;
  private positions = new Float32Array(0);
  private colors = new Float32Array(0);
  count = 0; // points

  constructor() {
    this.object = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true }));
    this.object.frustumCulled = false;
    this.grow(64);
  }

  private grow(points: number): void {
    const positions = new Float32Array(points * 3);
    const colors = new Float32Array(points * 3);
    positions.set(this.positions);
    colors.set(this.colors);
    this.positions = positions;
    this.colors = colors;
    this.object.geometry.dispose();
    this.object.geometry = new THREE.BufferGeometry();
    this.object.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.object.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
  }

  add(a: THREE.Vector3, b: THREE.Vector3, color: THREE.Color): void {
    if (this.count + 2 > this.positions.length / 3) this.grow(this.positions.length / 3 * 2);
    for (const p of [a, b]) {
      p.toArray(this.positions, this.count * 3);
      color.toArray(this.colors, this.count * 3);
      this.count += 1;
    }
  }

  finish(): number {
    const drawn = this.count;
    const geometry = this.object.geometry;
    geometry.setDrawRange(0, drawn);
    geometry.getAttribute('position').needsUpdate = true;
    geometry.getAttribute('color').needsUpdate = true;
    this.count = 0;
    return drawn;
  }

  points(): number[][] {
    const out: number[][] = [];
    const n = this.object.geometry.drawRange.count;
    for (let k = 0; k < n && k * 3 < this.positions.length; k += 1) out.push(Array.from(this.positions.subarray(k * 3, k * 3 + 3)));
    return out;
  }

  dispose(): void {
    this.object.geometry.dispose();
    (this.object.material as THREE.Material).dispose();
  }
}

/** Label height, as a fraction of the view's height at distance 1 (sprites keep their screen size). */
const LABEL_HEIGHT = 0.028;
const LABEL_CACHE = 512;

/** A label's text as a texture, or null where there is no 2D canvas (tests under Node). */
function labelTexture(text: string): { texture: THREE.Texture; aspect: number } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const px = 32;
  const font = `${px}px system-ui, sans-serif`;
  ctx.font = font;
  const width = Math.ceil(ctx.measureText(text).width) + px / 2;
  canvas.width = width;
  canvas.height = Math.round(px * 1.4);
  ctx.font = font;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, px / 4, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, aspect: canvas.width / canvas.height };
}

/** Text labels: a pool of screen-sized sprites, always on top, with their textures cached by text. */
class Labels {
  readonly group = new THREE.Group();
  private readonly sprites: THREE.Sprite[] = [];
  private readonly textures = new Map<string, { texture: THREE.Texture; aspect: number } | null>();
  private readonly used = new Set<string>();
  private entries: Array<{ text: string; pos: number[] }> = [];
  private next: Array<{ text: string; pos: number[] }> = [];

  add(text: string, pos: ArrayLike<number>): void {
    const k = this.next.length;
    this.next.push({ text, pos: [pos[0], pos[1], pos[2]] });
    if (k === this.sprites.length) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, depthWrite: false, sizeAttenuation: false, transparent: true }));
      sprite.center.set(-0.05, 0.5); // just right of its point, as MuJoCo writes labels
      sprite.renderOrder = 10;
      this.sprites.push(sprite);
      this.group.add(sprite);
    }
    if (!this.textures.has(text)) this.textures.set(text, labelTexture(text));
    this.used.add(text);
    const look = this.textures.get(text) ?? null;
    const sprite = this.sprites[k];
    const material = sprite.material;
    if (material.map !== (look?.texture ?? null)) {
      material.map = look?.texture ?? null;
      material.needsUpdate = true;
    }
    sprite.position.set(pos[0], pos[1], pos[2]);
    sprite.scale.set(LABEL_HEIGHT * (look?.aspect ?? 1), LABEL_HEIGHT, 1);
  }

  finish(): void {
    this.entries = this.next;
    this.next = [];
    this.sprites.forEach((sprite, k) => { sprite.visible = k < this.entries.length; });
    if (this.textures.size > LABEL_CACHE) {
      // Changing labels (force values) would grow the cache: drop the textures not shown now.
      for (const [text, look] of this.textures) {
        if (this.used.has(text)) continue;
        look?.texture.dispose();
        this.textures.delete(text);
      }
    }
    this.used.clear();
  }

  list(): Array<{ text: string; pos: number[] }> {
    return this.entries;
  }

  dispose(): void {
    for (const look of this.textures.values()) look?.texture.dispose();
    for (const sprite of this.sprites) sprite.material.dispose();
    this.group.clear();
  }
}

/** A geom's label: MuJoCo's NUL-terminated char array. */
function labelText(raw: ArrayLike<number>): string {
  let text = '';
  for (let i = 0; i < raw.length && raw[i]; i += 1) text += String.fromCharCode(raw[i]);
  return text;
}

const BOX_EDGES: Array<[number, number]> = [
  [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
];

export class Overlay {
  readonly root = new THREE.Group();
  /** MuJoCo's option, perturbation and scene, only while a layer is on. */
  private held: Mj | null = null;
  private readonly geometries = new Map<Shape, THREE.BufferGeometry>();
  private readonly materials: THREE.Material[] = [];
  private readonly batches = new Map<string, Batch>();
  private readonly lines = new Lines();
  private readonly text = new Labels();
  private layers = new Set<OverlayLayer>();
  private labelKind: LabelKind = 'none';
  private islands: Map<number, number[]> | null = null;
  private shapes = 0;
  private disposed = false;

  // Per-geom scratch.
  private readonly matrix = new Float64Array(16);
  private readonly color = new THREE.Color();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();

  constructor(private readonly mj: MainModule, private readonly model: MjModel) {
    const opaque = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0 });
    const seeThrough = new THREE.MeshStandardMaterial({
      roughness: 0.5, metalness: 0, transparent: true, opacity: SEE_THROUGH_OPACITY, depthWrite: false,
    });
    this.materials.push(opaque, seeThrough);
    for (const shape of SHAPES) {
      const geometry = unitGeometry(shape);
      this.geometries.set(shape, geometry);
      for (const [material, suffix] of [[opaque, ''], [seeThrough, ':see-through']] as const) {
        const batch = new Batch(geometry, material, shape);
        this.batches.set(shape + suffix, batch);
        this.root.add(batch.mesh);
      }
    }
    this.root.add(this.lines.object, this.text.group);
    this.root.visible = false;
  }

  /** Which overlays to draw; none (and no labels) turns the overlay off, and its computing. */
  setLayers(layers: Iterable<OverlayLayer>): void {
    this.layers = new Set(layers);
    this.applyLayers();
  }

  /** Which labels to write; MuJoCo writes one kind at a time. */
  setLabels(kind: LabelKind): void {
    this.labelKind = kind;
    this.applyLayers();
  }

  get active(): boolean {
    return this.layers.size > 0 || this.labelKind !== 'none';
  }

  /** With the islands layer on: MuJoCo's colour (RGBA) for each moving geom, by geom id, for the robot to take. */
  get islandColors(): Map<number, number[]> | null {
    return this.islands;
  }

  /** The labels written by the last sync (for tests). */
  labels(): Array<{ text: string; pos: number[] }> {
    return this.text.list();
  }

  /** Shapes and lines drawn by the last sync. */
  get drawn(): number {
    return this.shapes;
  }

  /** Whether MuJoCo memory is allocated (for tests). */
  get holdsMemory(): boolean {
    return this.held !== null;
  }

  /** The drawn lines' end points, in pairs (for tests). */
  linePoints(): number[][] {
    return this.lines.points();
  }

  private applyLayers(): void {
    if (!this.active) {
      this.release();
      this.clear();
      return;
    }
    const { option, frameOption } = this.hold();
    for (const o of [option, frameOption]) {
      for (let k = 0; k < NVISFLAG; k += 1) o.flags[k] = 0;
      o.frame = FRAME_NONE;
      o.label = 0;
    }
    for (const layer of this.layers) for (const flag of FLAGS_OF[layer] ?? []) option.flags[flag] = 1;
    const [label, labelFlag] = LABEL_OF[this.labelKind];
    option.label = label;
    if (labelFlag !== undefined) option.flags[labelFlag] = 1;
    option.frame = this.frames()[0] ?? FRAME_NONE;
    if (!this.layers.has('islands')) this.islands = null;
  }

  /** The mjtFrame of each frame layer ticked. */
  private frames(): number[] {
    return DECOR_LAYERS.filter((l) => this.layers.has(l) && FRAME_OF[l] !== undefined).map((l) => FRAME_OF[l]!);
  }

  private hold(): Mj {
    if (!this.held) {
      const option = new this.mj.MjvOption();
      this.mj.mjv_defaultOption(option);
      const frameOption = new this.mj.MjvOption();
      this.mj.mjv_defaultOption(frameOption);
      const perturb = new this.mj.MjvPerturb();
      this.mj.mjv_defaultPerturb(perturb);
      const scene = new this.mj.MjvScene(this.model, this.model.ngeom + DECOR_ROOM);
      this.held = { option, frameOption, perturb, scene };
    }
    return this.held;
  }

  private release(): void {
    if (!this.held) return;
    this.held.scene.delete();
    this.held.option.delete();
    this.held.frameOption.delete();
    this.held.perturb.delete();
    this.held = null;
  }

  private clear(): void {
    for (const batch of this.batches.values()) batch.finish();
    this.lines.finish();
    this.text.finish();
    this.shapes = 0;
    this.islands = null;
    this.root.visible = false;
  }

  /** Recompute the overlays from the sim's current state. Cheap no-op while no layer is on. */
  sync(data: MjData): void {
    if (this.disposed || !this.held) return;
    const { option, frameOption } = this.held;
    const islands = this.layers.has('islands') ? new Map<number, number[]>() : null;
    let shapes = this.pass(data, option, this.labelKind !== 'none', islands);
    // MuJoCo shows one kind of frame at a time: one more pass per further kind ticked.
    for (const frame of this.frames().slice(1)) {
      frameOption.frame = frame;
      shapes += this.pass(data, frameOption, false, null);
    }
    for (const batch of this.batches.values()) batch.finish();
    this.lines.finish();
    this.text.finish();
    this.shapes = shapes;
    this.islands = islands;
    this.root.visible = true;
  }

  /** One mjv_addGeoms pass: draw its decor, write its labels, note its island colours. Returns shapes drawn. */
  private pass(data: MjData, option: MjvOption, labels: boolean, islands: Map<number, number[]> | null): number {
    const { perturb, scene } = this.held!;
    scene.ngeom = 0;
    this.mj.mjv_addGeoms(this.model, data, option, perturb, CAT_ALL, scene);
    const geoms = scene.geoms;
    let shapes = 0;
    try {
      for (let k = 0; k < scene.ngeom; k += 1) {
        const g = geoms.get(k);
        if (!g) continue;
        try {
          const decor = g.category === CAT_DECOR;
          if (decor && this.draw(g.type, g.size, g.pos, g.mat, g.rgba)) shapes += 1;
          if (labels) {
            const text = labelText(g.label);
            if (text) this.text.add(text, g.pos);
          }
          if (islands && !decor && g.objtype === OBJ_GEOM) islands.set(g.objid, Array.from(g.rgba as ArrayLike<number>));
        } finally {
          g.delete();
        }
      }
    } finally {
      geoms.delete();
    }
    return shapes;
  }

  /** Draw one decor geom; false for kinds not drawn (labels, flex, skin, triangles). */
  private draw(type: number, size: ArrayLike<number>, pos: ArrayLike<number>, mat: ArrayLike<number>, rgba: ArrayLike<number>): boolean {
    const [sx, sy, sz] = [size[0], size[1], size[2]];
    this.color.setRGB(rgba[0], rgba[1], rgba[2], THREE.SRGBColorSpace);
    const see = rgba[3] < 1;
    switch (type) {
      case GEOM_SPHERE:
      case GEOM_ELLIPSOID:
        this.part('sphere', see, pos, mat, 0, sx, type === GEOM_SPHERE ? sx : sy, type === GEOM_SPHERE ? sx : sz);
        return true;
      case GEOM_CYLINDER:
        this.part('cylinder', see, pos, mat, 0, sx, sy, sz);
        return true;
      case GEOM_BOX:
        this.part('box', see, pos, mat, 0, sx, sy, sz);
        return true;
      case GEOM_CAPSULE:
        this.part('cylinder', see, pos, mat, 0, sx, sx, sz);
        this.part('sphere', see, pos, mat, sz, sx, sx, sx);
        this.part('sphere', see, pos, mat, -sz, sx, sx, sx);
        return true;
      case GEOM_ARROW:
      case GEOM_ARROW1:
      case GEOM_ARROW2: {
        // From pos along local z, length sz, shaft radius sx.
        if (!(sz > 1e-9)) return false; // e.g. a contact's friction part with no friction
        const head = Math.min(sz * 0.4, sx * 3);
        const headRadius = sx * 1.8;
        const double = type === GEOM_ARROW2;
        const shaftStart = double ? head : 0;
        const shaft = sz - head - shaftStart;
        if (shaft > 0) this.part('cylinder', see, pos, mat, shaftStart + shaft / 2, sx, sy, shaft / 2);
        this.part('cone', see, pos, mat, sz - head / 2, headRadius, headRadius, head / 2);
        // Turned half a turn about x (y and z negated), so it points back along -z.
        if (double) this.part('cone', see, pos, mat, head / 2, headRadius, -headRadius, -head / 2);
        return true;
      }
      case GEOM_LINE:
        // From pos along local z, length sz.
        this.a.set(pos[0], pos[1], pos[2]);
        this.b.set(pos[0] + mat[2] * sz, pos[1] + mat[5] * sz, pos[2] + mat[8] * sz);
        this.lines.add(this.a, this.b, this.color);
        return true;
      case GEOM_LINEBOX: {
        if (!(Math.max(sx, sy, sz) < MAX_BOX)) return false;
        const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => {
          const l = [c & 1 ? sx : -sx, c & 2 ? sy : -sy, c & 4 ? sz : -sz];
          return new THREE.Vector3(
            pos[0] + mat[0] * l[0] + mat[1] * l[1] + mat[2] * l[2],
            pos[1] + mat[3] * l[0] + mat[4] * l[1] + mat[5] * l[2],
            pos[2] + mat[6] * l[0] + mat[7] * l[1] + mat[8] * l[2],
          );
        });
        for (const [i, j] of BOX_EDGES) this.lines.add(corners[i], corners[j], this.color);
        return true;
      }
      default:
        return false;
    }
  }

  /**
   * One unit shape: MuJoCo's row-major rotation `mat`, scaled by (x, y, z), centred `along`
   * metres from `pos` on the local z axis.
   */
  private part(shape: Shape, see: boolean, pos: ArrayLike<number>, mat: ArrayLike<number>, along: number, x: number, y: number, z: number): void {
    const e = this.matrix;
    // three.js matrices are column-major; column c of the rotation is (mat[c], mat[3 + c], mat[6 + c]).
    e[0] = mat[0] * x; e[1] = mat[3] * x; e[2] = mat[6] * x; e[3] = 0;
    e[4] = mat[1] * y; e[5] = mat[4] * y; e[6] = mat[7] * y; e[7] = 0;
    e[8] = mat[2] * z; e[9] = mat[5] * z; e[10] = mat[8] * z; e[11] = 0;
    e[12] = pos[0] + mat[2] * along; e[13] = pos[1] + mat[5] * along; e[14] = pos[2] + mat[8] * along; e[15] = 1;
    const batch = this.batches.get(see ? `${shape}:see-through` : shape)!;
    const replaced = batch.add(e, this.color);
    if (replaced) {
      this.root.remove(replaced);
      this.root.add(batch.mesh);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.release();
    for (const batch of this.batches.values()) batch.mesh.dispose();
    for (const geometry of this.geometries.values()) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.lines.dispose();
    this.text.dispose();
    this.root.clear();
  }
}
