import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { attachPresentation, buildPresentation, type PresentationSpec } from '../../../src/render/presentation';

const SPEC: PresentationSpec = {
  version: 1,
  sky: { top: '#f0c080', horizon: '#f8e0c0', fog: { color: '#eed8b0', near: 5, far: 40 } },
  sun: { color: '#ffd090', intensity: 2, direction: [-1, 0.5, 0.6], shadows: true },
  hemisphere: { sky: '#ffe0b0', ground: '#405030', intensity: 0.8 },
  exposure: 1.1,
  textures: { roof: { file: 'roof.png', repeat: [2, 1] } },
  materials: {
    roof: { color: '#ffffff', texture: 'roof', roughness: 0.7 },
    leaf: { color: '#ffffff', flat: true },
  },
  meshes: {
    quad: { positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uvs: [0, 0, 1, 0, 1, 1, 0, 1], indices: [0, 1, 2, 0, 2, 3] },
  },
  objects: [
    { name: 'roofs', mesh: 'quad', material: 'roof', castShadow: true, transforms: [[0, 0, 0, 0, 1, 1, 1], [1, 2, 0, Math.PI / 2, 2, 2, 2]] },
    { name: 'trees', mesh: 'quad', material: 'leaf', transforms: [[3, 0, 0, 0, 1, 1, 1]], colors: ['#336622'] },
  ],
};

const textures = () => new Map([['roof', new THREE.Texture()]]);

describe('buildPresentation', () => {
  it('makes one instanced mesh per object, placed and coloured as listed', () => {
    const group = buildPresentation(SPEC, textures());
    expect(group.name).toBe('presentation');
    const roofs = group.getObjectByName('roofs') as THREE.InstancedMesh;
    expect(roofs.count).toBe(2);
    expect(roofs.castShadow).toBe(true);
    const m = new THREE.Matrix4();
    roofs.getMatrixAt(1, m);
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(p, q, s);
    expect(p.toArray()).toEqual([1, 2, 0]);
    expect(s.x).toBeCloseTo(2, 6);
    expect(new THREE.Euler().setFromQuaternion(q).z).toBeCloseTo(Math.PI / 2, 6);
    expect((roofs.material as THREE.MeshStandardMaterial).map).toBeInstanceOf(THREE.Texture);
    const trees = group.getObjectByName('trees') as THREE.InstancedMesh;
    const c = new THREE.Color();
    trees.getColorAt(0, c);
    expect(c.getHexString()).toBe(new THREE.Color('#336622').getHexString());
  });

  it('refuses a spec naming a mesh it does not have', () => {
    expect(() => buildPresentation({ ...SPEC, objects: [{ name: 'x', mesh: 'nope', material: 'roof', transforms: [] }] }, textures())).toThrow('presentation object x: no mesh "nope"');
  });
});

describe('attachPresentation', () => {
  it('adds the look to the scene and puts everything back on detach', () => {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x15171c);
    const robot = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    scene.add(robot);
    const renderer = { toneMapping: THREE.NoToneMapping as THREE.ToneMapping, toneMappingExposure: 1, shadowMap: { enabled: false } };
    const detach = attachPresentation({ scene, renderer }, buildPresentation(SPEC, textures()), SPEC);
    expect(scene.getObjectByName('presentation')).toBeDefined();
    expect(scene.fog).toBeInstanceOf(THREE.Fog);
    expect(renderer.toneMapping).toBe(THREE.ACESFilmicToneMapping);
    expect(renderer.shadowMap.enabled).toBe(true);
    expect(robot.castShadow).toBe(true);
    detach();
    expect(scene.getObjectByName('presentation')).toBeUndefined();
    expect(scene.fog).toBeNull();
    expect((scene.background as THREE.Color).getHex()).toBe(0x15171c);
    expect(renderer.toneMapping).toBe(THREE.NoToneMapping);
    expect(renderer.shadowMap.enabled).toBe(false);
    expect(robot.castShadow).toBe(false);
  });
});
