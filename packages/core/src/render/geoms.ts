/**
 * Mirrors MuJoCo geoms into three.js meshes. The three.js scene is z-up like
 * MuJoCo (see viewer.ts), so positions, rotation matrices and mesh vertices
 * carry over unchanged; only three.js primitives built along y (cylinder,
 * capsule) are turned onto MuJoCo's local z.
 *
 * Textured materials are drawn on meshes that carry texture coordinates
 * (e.g. Hola's arena atlas) and on finite planes (e.g. Hola's task-2 floor
 * graphic, Pacbot's checker ground); everything else keeps its plain RGBA
 * colour.
 */
import * as THREE from 'three';
import type { MjData, MjModel } from '../engine/mujoco';

const GEOM_PLANE = 0;
const GEOM_SPHERE = 2;
const GEOM_CAPSULE = 3;
const GEOM_ELLIPSOID = 4;
const GEOM_CYLINDER = 5;
const GEOM_BOX = 6;
const GEOM_MESH = 7;
/** MuJoCo shows geom groups 0-2 by default; Menagerie puts collision copies in 3. */
const MAX_VISIBLE_GROUP = 2;
/** Geom groups 3-5: shown by setCollision. */
const MAX_GROUP = 5;
/** Size used for infinite planes (size 0). */
const PLANE_SIZE = 10;
/** mat_texid is [nmat x mjNTEXROLE]; the RGB role holds the colour map. */
const NTEXROLE = 10;
const TEXROLE_RGB = 1;
const TEX_2D = 0;

const rotation = new THREE.Matrix4();

/** Row-major 3x3 MuJoCo rotation at m[offset..offset+8] -> three.js quaternion. */
export function mjMatToQuaternion(m: ArrayLike<number>, offset: number, out = new THREE.Quaternion()): THREE.Quaternion {
  const o = offset;
  rotation.set(
    m[o], m[o + 1], m[o + 2], 0,
    m[o + 3], m[o + 4], m[o + 5], 0,
    m[o + 6], m[o + 7], m[o + 8], 0,
    0, 0, 0, 1,
  );
  return out.setFromRotationMatrix(rotation);
}

/** RGBA as MuJoCo's renderer picks it: the material's, unless the geom sets its own. */
export function geomColor(model: MjModel, i: number): [number, number, number, number] {
  const g = model.geom_rgba;
  const own: [number, number, number, number] = [g[i * 4], g[i * 4 + 1], g[i * 4 + 2], g[i * 4 + 3]];
  const mat = model.geom_matid[i];
  const isDefault = Math.abs(own[0] - 0.5) < 1e-6 && Math.abs(own[1] - 0.5) < 1e-6
    && Math.abs(own[2] - 0.5) < 1e-6 && own[3] === 1;
  if (mat < 0 || !isDefault) return own;
  const m = model.mat_rgba;
  return [m[mat * 4], m[mat * 4 + 1], m[mat * 4 + 2], m[mat * 4 + 3]];
}

export function meshGeometry(model: MjModel, meshId: number): THREE.BufferGeometry | null {
  if (meshId < 0) return null;
  const vadr = model.mesh_vertadr[meshId];
  const vnum = model.mesh_vertnum[meshId];
  const fadr = model.mesh_faceadr[meshId];
  const fnum = model.mesh_facenum[meshId];
  const verts = model.mesh_vert;
  const faces = model.mesh_face;
  const pos = Float32Array.from(verts.subarray(vadr * 3, (vadr + vnum) * 3) as Float32Array);
  const idx = Uint32Array.from(faces.subarray(fadr * 3, (fadr + fnum) * 3) as Int32Array);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const uvs = meshUvs(model, meshId);
  if (uvs) geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Per-vertex texture coordinates of a mesh, or null if it has none. */
function meshUvs(model: MjModel, meshId: number): Float32Array | null {
  const adr = model.mesh_texcoordadr[meshId];
  const n = model.mesh_vertnum[meshId];
  if (adr < 0 || model.mesh_texcoordnum[meshId] !== n) return null;
  return Float32Array.from(model.mesh_texcoord.subarray(adr * 2, (adr + n) * 2));
}

/**
 * three.js texture for a material's 2D colour map, built once per texture from
 * MuJoCo's decoded pixels (tex_data at byte offset tex_adr). three.js has no RGB
 * format, so 1- and 3-channel pixels are expanded to RGBA.
 */
function materialTexture(model: MjModel, matId: number, cache: Map<number, THREE.Texture>): THREE.Texture | null {
  if (matId < 0) return null;
  const texId = model.mat_texid[matId * NTEXROLE + TEXROLE_RGB];
  if (texId < 0 || model.tex_type[texId] !== TEX_2D) return null;
  const cached = cache.get(texId);
  if (cached) return cached;
  const width = model.tex_width[texId];
  const height = model.tex_height[texId];
  const channels = model.tex_nchannel[texId];
  const src = model.tex_data.subarray(model.tex_adr[texId], model.tex_adr[texId] + width * height * channels);
  const rgba = new Uint8Array(width * height * 4);
  for (let p = 0; p < width * height; p += 1) {
    const s = p * channels;
    rgba[p * 4] = src[s];
    rgba[p * 4 + 1] = src[channels >= 3 ? s + 1 : s];
    rgba[p * 4 + 2] = src[channels >= 3 ? s + 2 : s];
    rgba[p * 4 + 3] = channels === 4 ? src[s + 3] : channels === 2 ? src[s + 1] : 255;
  }
  const texture = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  cache.set(texId, texture);
  return texture;
}

/**
 * Whether a material's texture repeats per metre (texuniform). Read through the
 * per-material accessor: the mat_texuniform array is a bool array, which the
 * @mujoco/mujoco 3.14 binding cannot hand out (its getter throws).
 */
function texUniform(model: MjModel, mat: number): boolean {
  const accessor = model.mat(mat);
  try {
    return Boolean(accessor.texuniform);
  } finally {
    accessor.delete();
  }
}

/**
 * A finite plane's texture coordinates as MuJoCo's renderer makes them
 * (render_gl3.c, 2D texgen): from the plane's centre, u = 0.5*su*x/sx - 0.5 and
 * v = -0.5*sv*y/sy - 0.5, where su, sv are the material's texrepeat, times the
 * plane's size when texuniform. So the tiles' phase and the image's orientation
 * (first row toward +y) match the desktop.
 */
function planeTexCoords(model: MjModel, i: number, geometry: THREE.BufferGeometry): void {
  const mat = model.geom_matid[i];
  const [sx, sy] = [model.geom_size[i * 3], model.geom_size[i * 3 + 1]];
  const uniform = texUniform(model, mat);
  const [su, sv] = [0, 1].map((axis) => model.mat_texrepeat[mat * 2 + axis] * (uniform ? [sx, sy][axis] : 1));
  const pos = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  for (let k = 0; k < uv.count; k += 1) uv.setXY(k, 0.5 * su * (pos.getX(k) / sx) - 0.5, -0.5 * sv * (pos.getY(k) / sy) - 0.5);
}

/** Geometry for one geom in its MuJoCo local frame (axis of symmetry along local z). */
export function geomGeometry(model: MjModel, i: number): THREE.BufferGeometry | null {
  const s = model.geom_size;
  const [sx, sy, sz] = [s[i * 3], s[i * 3 + 1], s[i * 3 + 2]];
  switch (model.geom_type[i]) {
    case GEOM_PLANE:
      return new THREE.PlaneGeometry(sx > 0 ? sx * 2 : PLANE_SIZE, sy > 0 ? sy * 2 : PLANE_SIZE);
    case GEOM_SPHERE:
      return new THREE.SphereGeometry(sx, 24, 16);
    case GEOM_ELLIPSOID:
      return new THREE.SphereGeometry(1, 24, 16).scale(sx, sy, sz);
    case GEOM_CAPSULE:
      return new THREE.CapsuleGeometry(sx, sy * 2, 8, 16).rotateX(Math.PI / 2);
    case GEOM_CYLINDER:
      return new THREE.CylinderGeometry(sx, sx, sy * 2, 24).rotateX(Math.PI / 2);
    case GEOM_BOX:
      return new THREE.BoxGeometry(sx * 2, sy * 2, sz * 2);
    case GEOM_MESH:
      return meshGeometry(model, model.geom_dataid[i]);
    default:
      return null; // height fields and SDFs are not drawn in Part 1
  }
}

/**
 * The convex hull MuJoCo collides a mesh with, from mesh_graph (numvert, numface,
 * vert_edgeadr[numvert], vert_globalid[numvert], edge_localid[numvert + 3 numface],
 * face_globalid[3 numface]), flat-shaded; null for a mesh without one.
 */
export function hullGeometry(model: MjModel, meshId: number): THREE.BufferGeometry | null {
  const adr = model.mesh_graphadr[meshId];
  if (adr < 0) return null;
  const graph = model.mesh_graph;
  const numvert = graph[adr];
  const numface = graph[adr + 1];
  const faces = adr + 2 + 3 * numvert + 3 * numface;
  const vadr = model.mesh_vertadr[meshId];
  const verts = model.mesh_vert;
  const pos = new Float32Array(numface * 9);
  for (let k = 0; k < numface * 3; k += 1) {
    const v = vadr + graph[faces + k];
    pos.set([verts[v * 3], verts[v * 3 + 1], verts[v * 3 + 2]], k * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

interface Drawn {
  geomId: number;
  mesh: THREE.Mesh;
  /** The geom's own colour, restored after tint. */
  color: THREE.Color;
  /** For mesh geoms: the mesh id and its own geometry, restored after hulls. */
  meshId?: number;
  original?: THREE.BufferGeometry;
}

export class GeomMirror {
  readonly root = new THREE.Group();
  private readonly meshes: Drawn[] = [];
  /** Materials of mesh geoms, drawn from both sides because STL winding is not always consistent. */
  private readonly twoSided: THREE.Material[] = [];
  /** Materials of geoms on moving bodies, with their own opacity, for setSeeThrough. */
  private readonly moving: Array<{ material: THREE.Material; opacity: number }> = [];
  private readonly seeThroughAlpha: number;
  private readonly meshCache = new Map<number, THREE.BufferGeometry | null>();
  private readonly textureCache = new Map<number, THREE.Texture>();
  private readonly hullCache = new Map<number, THREE.BufferGeometry | null>();
  /** Geoms of groups 3-5, built the first time they are shown. */
  private collision: THREE.Mesh[] | null = null;
  private hulls = false;
  private tinted = false;
  private seeThrough = false;

  constructor(private readonly model: MjModel) {
    this.seeThroughAlpha = model.vis.map.alpha;
    for (let i = 0; i < model.ngeom; i += 1) {
      if (model.geom_group[i] <= MAX_VISIBLE_GROUP) this.addGeom(i);
    }
  }

  private addGeom(i: number): THREE.Mesh | null {
    const model = this.model;
    const [r, g, b, a] = geomColor(model, i);
    if (a <= 0) return null;
    const isMesh = model.geom_type[i] === GEOM_MESH;
    const isFinitePlane =
      model.geom_type[i] === GEOM_PLANE && model.geom_size[i * 3] > 0 && model.geom_size[i * 3 + 1] > 0;
    let geometry: THREE.BufferGeometry | null;
    const meshId = isMesh ? model.geom_dataid[i] : -1;
    if (isMesh) {
      if (!this.meshCache.has(meshId)) this.meshCache.set(meshId, meshGeometry(model, meshId));
      geometry = this.meshCache.get(meshId) ?? null;
    } else {
      geometry = geomGeometry(model, i);
    }
    if (!geometry) return null;
    // MuJoCo multiplies the texture by the colour, as MeshStandardMaterial does.
    const map = (isMesh || isFinitePlane) && geometry.getAttribute('uv')
      ? materialTexture(model, model.geom_matid[i], this.textureCache)
      : null;
    if (map && isFinitePlane) planeTexCoords(model, i, geometry);
    const material = new THREE.MeshStandardMaterial({
      map,
      color: new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace),
      transparent: a < 1,
      opacity: a,
      roughness: 0.6,
      metalness: 0.1,
      // STL winding is not always consistent; draw both sides of meshes.
      side: isMesh ? THREE.DoubleSide : THREE.FrontSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    this.root.add(mesh);
    const drawn: Drawn = { geomId: i, mesh, color: material.color.clone() };
    if (isMesh) Object.assign(drawn, { meshId, original: geometry });
    this.meshes.push(drawn);
    if (isMesh) this.twoSided.push(material);
    if (model.body_weldid[model.geom_bodyid[i]] !== 0) {
      this.moving.push({ material, opacity: a });
      if (this.seeThrough) this.setSeeThrough(true);
    }
    if (this.hulls) this.showHull(drawn, true);
    return mesh;
  }

  /** Show the geoms of groups 3-5 (where Menagerie puts collision copies), or hide them again. */
  setCollision(on: boolean): void {
    if (on && !this.collision) {
      this.collision = [];
      for (let i = 0; i < this.model.ngeom; i += 1) {
        const group = this.model.geom_group[i];
        if (group <= MAX_VISIBLE_GROUP || group > MAX_GROUP) continue;
        const mesh = this.addGeom(i);
        if (mesh) this.collision.push(mesh);
      }
    }
    for (const mesh of this.collision ?? []) mesh.visible = on;
  }

  /** Draw each mesh geom as the convex hull MuJoCo collides with (its Convex Hull flag), or as itself. */
  setHulls(on: boolean): void {
    this.hulls = on;
    for (const drawn of this.meshes) this.showHull(drawn, on);
  }

  private showHull(drawn: Drawn, on: boolean): void {
    if (drawn.meshId === undefined || !drawn.original) return;
    if (!this.hullCache.has(drawn.meshId)) this.hullCache.set(drawn.meshId, on ? hullGeometry(this.model, drawn.meshId) : null);
    const hull = on ? this.hullCache.get(drawn.meshId) ?? null : null;
    drawn.mesh.geometry = hull ?? drawn.original;
  }

  /** Colour geoms by id (RGBA, as MuJoCo's island colours), or give every geom its own colour back. */
  tint(colors: Map<number, ArrayLike<number>> | null): void {
    if (!colors && !this.tinted) return;
    for (const { geomId, mesh, color } of this.meshes) {
      const material = mesh.material as THREE.MeshStandardMaterial;
      const c = colors?.get(geomId);
      if (c) material.color.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
      else material.color.copy(color);
    }
    this.tinted = colors !== null;
  }

  /**
   * Light a geom from inside (an LED): `level` 0 is its own colour, 1 glows in
   * `color` at full strength. A geom that is not drawn is ignored.
   */
  glow(geomId: number, color: ArrayLike<number>, level: number): void {
    const drawn = this.meshes.find((d) => d.geomId === geomId);
    if (!drawn) return;
    const material = drawn.mesh.material as THREE.MeshStandardMaterial;
    const k = Math.min(1, Math.max(0, level));
    material.emissive.setRGB(color[0], color[1], color[2], THREE.SRGBColorSpace);
    material.emissiveIntensity = k * 2.5;
  }

  get meshCount(): number {
    return this.meshes.length;
  }

  /**
   * Draw mesh back faces (the orbit view) or not. A MuJoCo <camera> image is rendered without
   * them, as MuJoCo's own renderer does: a camera mounted inside a lens mesh (the Microduck's
   * head camera) then sees out through it instead of the lens's unlit inside.
   */
  setBackFaces(visible: boolean): void {
    const side = visible ? THREE.DoubleSide : THREE.FrontSide;
    for (const material of this.twoSided) material.side = side;
  }

  /**
   * Fade the moving bodies' geoms to MuJoCo's map alpha (its Transparent flag), so overlays
   * inside the robot (centres of mass, frames) show through. The world's geoms stay solid.
   */
  setSeeThrough(on: boolean): void {
    this.seeThrough = on;
    for (const { material, opacity } of this.moving) {
      material.opacity = on ? opacity * this.seeThroughAlpha : opacity;
      if (material.transparent !== material.opacity < 1) {
        material.transparent = material.opacity < 1;
        material.needsUpdate = true; // three.js builds opaque and transparent shaders differently
      }
    }
  }

  /** Copy geom world poses from MuJoCo. Call after every physics advance. */
  sync(data: MjData): void {
    const xpos = data.geom_xpos;
    const xmat = data.geom_xmat;
    for (const { geomId: i, mesh } of this.meshes) {
      mesh.position.set(xpos[i * 3], xpos[i * 3 + 1], xpos[i * 3 + 2]);
      mjMatToQuaternion(xmat, i * 9, mesh.quaternion);
    }
  }

  dispose(): void {
    const geometries = new Set<THREE.BufferGeometry>();
    const textures = new Set<THREE.Texture>();
    for (const hull of this.hullCache.values()) if (hull) geometries.add(hull);
    for (const { mesh, original } of this.meshes) {
      geometries.add(original ?? mesh.geometry);
      const material = mesh.material as THREE.MeshStandardMaterial;
      if (material.map) textures.add(material.map);
      material.dispose();
    }
    for (const g of geometries) g.dispose();
    for (const t of textures) t.dispose();
    this.meshes.length = 0;
    this.root.clear();
  }
}
