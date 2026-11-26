/**
 * A scene's optional presentation look: extra visual-only scenery (instanced
 * meshes), a sky, haze and warm light, switched on from the Overlays menu.
 * It is pure three.js: MuJoCo's model, physics and the robots never see it.
 * The look is described by a JSON spec (an exercise's `presentation:` file)
 * plus the textures it names, fetched only when first shown.
 */
import * as THREE from 'three';

/** x, y, z (m), yaw about +z (rad), then scale x, y, z. */
export type Placement = [number, number, number, number, number, number, number];

export interface PresentationSpec {
  version: 1;
  sky: { top: string; horizon: string; fog: { color: string; near: number; far: number } };
  sun: { color: string; intensity: number; direction: [number, number, number]; shadows?: boolean };
  hemisphere: { sky: string; ground: string; intensity: number };
  exposure: number;
  textures: Record<string, { file: string; repeat?: [number, number] }>;
  materials: Record<string, {
    color: string; texture?: string; roughness?: number; metalness?: number;
    opacity?: number; emissive?: string; emissiveIntensity?: number; flat?: boolean; doubleSided?: boolean;
  }>;
  meshes: Record<string, { positions: number[]; normals: number[]; uvs?: number[]; indices: number[] }>;
  objects: Array<{
    name: string; mesh: string; material: string; transforms: Placement[];
    colors?: string[]; castShadow?: boolean; receiveShadow?: boolean;
  }>;
}

/** The parts of a three.js renderer the look changes. */
export interface LookTarget {
  scene: THREE.Scene;
  renderer: { toneMapping: THREE.ToneMapping; toneMappingExposure: number; shadowMap: { enabled: boolean } };
}

const Z = new THREE.Vector3(0, 0, 1);

export function buildPresentation(spec: PresentationSpec, textures: Map<string, THREE.Texture>): THREE.Group {
  const group = new THREE.Group();
  group.name = 'presentation';
  const geometries = new Map<string, THREE.BufferGeometry>();
  for (const [name, m] of Object.entries(spec.meshes)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(m.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(m.normals, 3));
    if (m.uvs) g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uvs, 2));
    g.setIndex(m.indices);
    geometries.set(name, g);
  }
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  for (const [name, m] of Object.entries(spec.materials)) {
    const map = m.texture ? textures.get(m.texture) ?? null : null;
    if (m.texture && !map) throw new Error(`presentation material ${name}: no texture "${m.texture}"`);
    materials.set(name, new THREE.MeshStandardMaterial({
      color: m.color, map, roughness: m.roughness ?? 0.85, metalness: m.metalness ?? 0,
      transparent: m.opacity !== undefined, opacity: m.opacity ?? 1,
      emissive: m.emissive ?? '#000000', emissiveIntensity: m.emissiveIntensity ?? 1,
      flatShading: m.flat ?? false, side: m.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      // Coplanar with MuJoCo's own floor: always win the depth test.
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }));
  }
  const matrix = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  for (const o of spec.objects) {
    const geometry = geometries.get(o.mesh);
    if (!geometry) throw new Error(`presentation object ${o.name}: no mesh "${o.mesh}"`);
    const material = materials.get(o.material);
    if (!material) throw new Error(`presentation object ${o.name}: no material "${o.material}"`);
    const mesh = new THREE.InstancedMesh(geometry, material, o.transforms.length);
    mesh.name = o.name;
    o.transforms.forEach(([x, y, z, yaw, sx, sy, sz], i) => {
      mesh.setMatrixAt(i, matrix.compose(p.set(x, y, z), q.setFromAxisAngle(Z, yaw), s.set(sx, sy, sz)));
      if (o.colors) mesh.setColorAt(i, new THREE.Color(o.colors[i % o.colors.length]));
    });
    mesh.castShadow = o.castShadow ?? false;
    mesh.receiveShadow = o.receiveShadow ?? true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

/** A vertical gradient for the sky, horizon colour at the bottom. */
function skyTexture(top: string, horizon: string): THREE.Texture {
  const [a, b] = [new THREE.Color(horizon), new THREE.Color(top)];
  const h = 64, data = new Uint8Array(4 * h);
  for (let y = 0; y < h; y++) {
    const c = a.clone().lerp(b, Math.pow(y / (h - 1), 0.7));
    data.set([c.r * 255, c.g * 255, c.b * 255, 255], 4 * y);
  }
  const t = new THREE.DataTexture(data, 1, h);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/**
 * Show the look: add the scenery, swap in its sky, haze and light, and let every
 * mesh cast shadows. Returns a function that puts the scene back exactly as it was.
 */
export function attachPresentation(target: LookTarget, group: THREE.Group, spec: PresentationSpec): () => void {
  const { scene, renderer } = target;
  const before = {
    background: scene.background, fog: scene.fog,
    toneMapping: renderer.toneMapping, exposure: renderer.toneMappingExposure, shadows: renderer.shadowMap.enabled,
  };
  const casters: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !o.castShadow) {
      o.castShadow = true;
      casters.push(o as THREE.Mesh);
    }
  });
  const dimmed: Array<[THREE.Light, number]> = [];
  for (const o of scene.children) {
    if ((o as THREE.Light).isLight) {
      const light = o as THREE.Light;
      dimmed.push([light, light.intensity]);
      light.intensity *= 0.25;
    }
  }
  const sky = skyTexture(spec.sky.top, spec.sky.horizon);
  scene.background = sky;
  scene.fog = new THREE.Fog(spec.sky.fog.color, spec.sky.fog.near, spec.sky.fog.far);
  const hemi = new THREE.HemisphereLight(spec.hemisphere.sky, spec.hemisphere.ground, spec.hemisphere.intensity);
  hemi.position.copy(Z);
  const sun = new THREE.DirectionalLight(spec.sun.color, spec.sun.intensity);
  sun.position.set(...spec.sun.direction).normalize().multiplyScalar(10);
  if (spec.sun.shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 1, far: 25 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.01;
  }
  const lights = new THREE.Group();
  lights.name = 'presentation-lights';
  lights.add(hemi, sun);
  scene.add(group, lights);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = spec.exposure;
  renderer.shadowMap.enabled = Boolean(spec.sun.shadows);
  return () => {
    scene.remove(group, lights);
    sun.shadow.map?.dispose();
    sky.dispose();
    scene.background = before.background;
    scene.fog = before.fog;
    renderer.toneMapping = before.toneMapping;
    renderer.toneMappingExposure = before.exposure;
    renderer.shadowMap.enabled = before.shadows;
    for (const m of casters) m.castShadow = false;
    for (const [light, intensity] of dimmed) light.intensity = intensity;
  };
}

/** Fetch a spec and its textures, relative to the spec's URL. */
export async function loadPresentation(url: string): Promise<{ spec: PresentationSpec; group: THREE.Group }> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`presentation ${url}: HTTP ${response.status}`);
  const spec = (await response.json()) as PresentationSpec;
  const loader = new THREE.TextureLoader();
  const textures = new Map<string, THREE.Texture>();
  await Promise.all(Object.entries(spec.textures).map(async ([name, t]) => {
    const texture = await loader.loadAsync(new URL(t.file, new URL(url, location.href)).href);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    if (t.repeat) texture.repeat.set(...t.repeat);
    texture.anisotropy = 8;
    textures.set(name, texture);
  }));
  return { spec, group: buildPresentation(spec, textures) };
}
