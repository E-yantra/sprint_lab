import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { compileScene, loadMujocoOnce, type MainModule, type MjModel } from '../../../src/engine/mujoco';
import { GeomMirror, geomColor } from '../../../src/render/geoms';
import { readFileSync } from 'node:fs';
import { enc, exercisePath, openExercise, robotPath, so101Files } from '../../helpers';

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

const compile = (xml: string): MjModel => compileScene(mj, new Map([['scene.xml', enc(xml)]]), 'scene.xml');
const world = (body: string, assets = '') =>
  `<mujoco><compiler angle="radian"/><asset>${assets}</asset><worldbody>${body}</worldbody></mujoco>`;

function synced(model: MjModel): GeomMirror {
  const data = new mj.MjData(model);
  mj.mj_forward(model, data);
  const mirror = new GeomMirror(model);
  mirror.sync(data);
  data.delete();
  return mirror;
}

/** World-space size of a mesh along x, y, z. */
function extents(mesh: THREE.Mesh): number[] {
  mesh.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3());
  return size.toArray().map((v) => +v.toFixed(6));
}

describe('GeomMirror', () => {
  // The three.js scene is z-up like MuJoCo, so world coordinates carry over
  // unchanged. (Swapping y and z instead would mirror the whole view.)
  it('places a box at its MuJoCo position with its MuJoCo extents', () => {
    const mirror = synced(compile(world('<geom type="box" pos="1 2 3" size="0.1 0.2 0.3"/>')));
    expect(mirror.meshCount).toBe(1);
    const mesh = mirror.root.children[0] as THREE.Mesh;
    expect(mesh.position.toArray().map((v) => +v.toFixed(6))).toEqual([1, 2, 3]);
    expect(extents(mesh)).toEqual([0.2, 0.4, 0.6]);
  });

  it('keeps a right-handed rotation: a box turned 90° about z swaps its x and y extents', () => {
    const mirror = synced(compile(world('<geom type="box" size="0.1 0.2 0.3" euler="0 0 1.5707963"/>')));
    const mesh = mirror.root.children[0] as THREE.Mesh;
    expect(mesh.matrixWorld.determinant()).toBeCloseTo(1, 6);
    expect(extents(mesh)).toEqual([0.4, 0.2, 0.6]);
  });

  it('lays a capsule along MuJoCo x when its fromto runs along x', () => {
    const mirror = synced(compile(world('<geom type="capsule" size="0.02" fromto="0 0 0 0.4 0 0"/>')));
    const [x, y, z] = extents(mirror.root.children[0] as THREE.Mesh);
    expect(x).toBeCloseTo(0.44, 3);
    expect(y).toBeCloseTo(0.04, 3);
    expect(z).toBeCloseTo(0.04, 3);
  });

  it('stands a cylinder and an ellipsoid on their MuJoCo axes', () => {
    const mirror = synced(compile(world(
      '<geom type="cylinder" size="0.05 0.2"/><geom type="ellipsoid" size="0.1 0.2 0.3" pos="1 0 0"/>',
    )));
    const [cylinder, ellipsoid] = mirror.root.children as THREE.Mesh[];
    expect(extents(cylinder)[2]).toBeCloseTo(0.4, 3);
    expect(extents(ellipsoid)).toEqual([0.2, 0.4, 0.6]);
  });

  it('faces a plane up (+z)', () => {
    const mirror = synced(compile(world('<geom type="plane" size="1 2 0.1"/>')));
    const plane = mirror.root.children[0] as THREE.Mesh;
    expect(extents(plane)).toEqual([2, 4, 0]);
    const normal = plane.geometry.getAttribute('normal');
    expect([normal.getX(0), normal.getY(0), normal.getZ(0)]).toEqual([0, 0, 1]);
  });

  it('skips collision-only geoms (group 3) and fully transparent geoms', () => {
    const mirror = synced(compile(world(
      '<geom type="sphere" size="0.1"/><geom type="sphere" size="0.1" group="3"/><geom type="sphere" size="0.1" rgba="1 0 0 0"/>',
    )));
    expect(mirror.meshCount).toBe(1);
  });

  it('builds mesh geoms straight from MuJoCo mesh data (same vertices, same winding)', () => {
    const model = compile(world(
      '<geom type="mesh" mesh="tet"/>',
      '<mesh name="tet" vertex="0 0 0  1 0 0  0 1 0  0 0 1"/>',
    ));
    const mirror = synced(model);
    const geo = (mirror.root.children[0] as THREE.Mesh).geometry;
    const pos = geo.getAttribute('position');
    expect(pos.count).toBe(model.mesh_vertnum[0]);
    const v = model.mesh_vertadr[0] * 3;
    expect([pos.getX(0), pos.getY(0), pos.getZ(0)]).toEqual([
      model.mesh_vert[v], model.mesh_vert[v + 1], model.mesh_vert[v + 2],
    ]);
    const f = model.mesh_faceadr[0] * 3;
    expect(Array.from(geo.getIndex()!.array.slice(0, 3))).toEqual([
      model.mesh_face[f], model.mesh_face[f + 1], model.mesh_face[f + 2],
    ]);
  });

  it('shares one geometry between geoms that use the same mesh', () => {
    const mirror = synced(compile(world(
      '<geom type="mesh" mesh="tet"/><geom type="mesh" mesh="tet" pos="1 0 0"/>',
      '<mesh name="tet" vertex="0 0 0  1 0 0  0 1 0  0 0 1"/>',
    )));
    const [a, b] = mirror.root.children as THREE.Mesh[];
    expect(a.geometry).toBe(b.geometry);
  });

  it('takes the colour from the material unless the geom sets its own rgba', () => {
    const model = compile(world(
      '<geom type="sphere" size="0.1" material="red"/><geom type="sphere" size="0.1" material="red" rgba="0 0 1 1"/>',
      '<material name="red" rgba="1 0 0 1"/>',
    ));
    expect(geomColor(model, 0)).toEqual([1, 0, 0, 1]);
    expect(geomColor(model, 1)).toEqual([0, 0, 1, 1]);
  });

  it('renders the SO-101 visual meshes and none of its collision geoms', () => {
    const files = so101Files();
    files.set('scene.xml', enc('<mujoco><include file="so101.xml"/></mujoco>'));
    const model = compileScene(mj, files, 'scene.xml');
    let visual = 0;
    for (let i = 0; i < model.ngeom; i += 1) {
      if (model.geom_group[i] <= 2 && model.geom_rgba[i * 4 + 3] > 0) visual += 1;
    }
    const mirror = synced(model);
    expect(mirror.meshCount).toBe(visual);
    expect(mirror.meshCount).toBeGreaterThanOrEqual(19); // 19 class="visual" geoms in so101.xml
  });

  // A textured quad (like Hola's marker_quad) twice, plus a mesh with no texture coordinates.
  const TEXTURED = world(
    `<geom type="mesh" mesh="quad" material="tiles" contype="0" conaffinity="0"/>
     <geom type="mesh" mesh="quad" material="tiles" pos="2 0 0" contype="0" conaffinity="0"/>
     <geom type="mesh" mesh="bare" material="tiles" pos="4 0 0"/>`,
    `<texture name="checker" type="2d" builtin="checker" rgb1="1 0 0" rgb2="0 0 1" width="8" height="8"/>
     <material name="tiles" texture="checker"/>
     <mesh name="quad" inertia="shell" vertex="0 0 0  1 0 0  1 1 0  0 1 0" texcoord="0 0  1 0  1 1  0 1" face="0 1 2  0 2 3"/>
     <mesh name="bare" vertex="0 0 0  1 0 0  0 1 0  0 0 1"/>`,
  );
  const mapOf = (mesh: THREE.Object3D) => ((mesh as THREE.Mesh).material as THREE.MeshStandardMaterial).map;

  it('maps a textured material onto mesh geoms through their texture coordinates', () => {
    const model = compile(TEXTURED);
    const mirror = synced(model);
    const quad = mirror.root.children[0] as THREE.Mesh;
    const uv = quad.geometry.getAttribute('uv');
    const meshId = model.geom_dataid[0];
    expect(uv.count).toBe(model.mesh_vertnum[meshId]);
    const adr = model.mesh_texcoordadr[meshId] * 2;
    expect(Array.from(uv.array)).toEqual(Array.from(model.mesh_texcoord.slice(adr, adr + uv.count * 2)));
    const map = mapOf(quad) as THREE.DataTexture;
    expect(map).toBeInstanceOf(THREE.DataTexture);
    expect([map.image.width, map.image.height]).toEqual([8, 8]);
    expect(map.colorSpace).toBe(THREE.SRGBColorSpace);
  });

  it("expands MuJoCo's 3-channel pixels to RGBA (three.js has no RGB format)", () => {
    const model = compile(TEXTURED);
    const map = mapOf(synced(model).root.children[0]) as THREE.DataTexture;
    const texid = model.mat_texid[model.geom_matid[0] * 10 + 1];
    expect(model.tex_nchannel[texid]).toBe(3);
    const src = model.tex_adr[texid];
    expect(map.image.data!.length).toBe(8 * 8 * 4);
    expect(Array.from(map.image.data!.slice(0, 4))).toEqual([...Array.from(model.tex_data.slice(src, src + 3)), 255]);
  });

  it('shares one texture between geoms that use the same material', () => {
    const mirror = synced(compile(TEXTURED));
    expect(mapOf(mirror.root.children[1])).toBe(mapOf(mirror.root.children[0]));
  });

  it('keeps the plain colour on a mesh without texture coordinates, even if its material is textured', () => {
    const bare = synced(compile(TEXTURED)).root.children[2] as THREE.Mesh;
    expect(mapOf(bare)).toBeNull();
    expect(bare.geometry.getAttribute('uv')).toBeUndefined();
  });

  // A finite textured plane (like Hola's task-2 floor) and an infinite groundplane.
  const PLANES = world(
    `<geom type="plane" size="1 2 0.1" material="tiles"/>
     <geom type="plane" size="0 0 0.1" material="tiles" pos="10 0 0"/>`,
    `<texture name="checker" type="2d" builtin="checker" rgb1="1 0 0" rgb2="0 0 1" width="8" height="8"/>
     <material name="tiles" texture="checker" texrepeat="2 3"/>`,
  );

  /**
   * MuJoCo's texture coordinates for a plane (render_gl3.c, 2D texgen): from the
   * plane's centre, s = 0.5*scale*x/sx - 0.5 and t = -0.5*scale*y/sy - 0.5, where
   * scale is texrepeat, times the plane's size when the material is texuniform.
   */
  const texgen = (x: number, y: number, sx: number, sy: number, su: number, sv: number) => [0.5 * su * (x / sx) - 0.5, -0.5 * sv * (y / sy) - 0.5];
  function expectTexgen(plane: THREE.Mesh, sx: number, sy: number, su: number, sv: number): void {
    const pos = plane.geometry.getAttribute('position');
    const uv = plane.geometry.getAttribute('uv');
    for (let k = 0; k < uv.count; k += 1) {
      const [u, v] = texgen(pos.getX(k), pos.getY(k), sx, sy, su, sv);
      expect(uv.getX(k)).toBeCloseTo(u, 6);
      expect(uv.getY(k)).toBeCloseTo(v, 6);
    }
  }

  it('maps a textured material onto a finite plane with MuJoCo\'s texture coordinates', () => {
    const plane = synced(compile(PLANES)).root.children[0] as THREE.Mesh;
    expect(mapOf(plane)).not.toBeNull();
    expectTexgen(plane, 1, 2, 2, 3);
    // The corner at (-1, +2): the image's first row (v = 0, mod 1) is toward +y, and the centre samples mid-tile.
    const pos = plane.geometry.getAttribute('position');
    const uv = plane.geometry.getAttribute('uv');
    expect([pos.getX(0), pos.getY(0)]).toEqual([-1, 2]);
    expect([uv.getX(0), uv.getY(0)]).toEqual([-1.5, -2]);
  });

  it('scales a texuniform plane texture by the plane size', () => {
    const model = compile(world(
      '<geom type="plane" size="0.5 2 0.1" material="tiles"/>',
      `<texture name="checker" type="2d" builtin="checker" rgb1="1 0 0" rgb2="0 0 1" width="8" height="8"/>
       <material name="tiles" texture="checker" texrepeat="2 3" texuniform="true"/>`,
    ));
    // texuniform: 2*0.5 = 1 repeat along x, 3*2 = 6 along y.
    expectTexgen(synced(model).root.children[0] as THREE.Mesh, 0.5, 2, 1, 6);
  });

  it('PacBot 2A\'s checker ground tiles as on the desktop: texuniform 8 8 on a 4.2 m half-size plane', async () => {
    const sim = await openExercise(mj, 'pacbot/2a-maze-navigation');
    try {
      const mirror = synced(sim.model);
      const floor = mirror.root.children.find((c) => (c as THREE.Mesh).geometry?.type === 'PlaneGeometry') as THREE.Mesh;
      expect(mapOf(floor)).not.toBeNull();
      expectTexgen(floor, 4.2, 4.2, 8 * 4.2, 8 * 4.2);
    } finally {
      sim.dispose();
    }
  });

  it('leaves an infinite plane (size 0) untextured', () => {
    const ground = synced(compile(PLANES)).root.children[1] as THREE.Mesh;
    expect(mapOf(ground)).toBeNull();
  });

  it('leaves the SO-101 exactly as before: no texture coordinates, no texture maps', () => {
    const files = so101Files();
    files.set('so101_tabletop.xml', new Uint8Array(readFileSync(robotPath('tabletop/so101_tabletop.xml'))));
    files.set('textures/wood.png', new Uint8Array(readFileSync(robotPath('tabletop/textures/wood.png'))));
    files.set('scene.xml', new Uint8Array(readFileSync(exercisePath('lerobot-so101/01-meet-your-tidy-bot/scene.xml'))));
    const mirror = synced(compileScene(mj, files, 'scene.xml'));
    try {
      const children = mirror.root.children as THREE.Mesh[];
      for (const child of children) expect(mapOf(child)).toBeNull();
      // Arm meshes (built from MuJoCo mesh data, not three.js primitives) carry no texture coordinates.
      const armMeshes = children.filter((c) => c.geometry.type === 'BufferGeometry');
      expect(armMeshes.length).toBeGreaterThanOrEqual(18); // so101.xml has 18 meshes
      for (const mesh of armMeshes) expect(mesh.geometry.getAttribute('uv')).toBeUndefined();
    } finally {
      mirror.dispose();
    }
  });

  it('disposes textures with the mirror', () => {
    const mirror = synced(compile(TEXTURED));
    const map = mapOf(mirror.root.children[0])!;
    let disposed = false;
    map.addEventListener('dispose', () => {
      disposed = true;
    });
    mirror.dispose();
    expect(disposed).toBe(true);
  });

  it('dispose empties the scene graph', () => {
    const mirror = synced(compile(world('<geom type="sphere" size="0.1"/>')));
    mirror.dispose();
    expect(mirror.root.children).toHaveLength(0);
  });
});

describe('back faces', () => {
  it('meshes draw both sides until a camera view hides back faces, as MuJoCo\'s renderer does; other geoms always draw one side', () => {
    const tetra = '<mesh name="t" vertex="0 0 0  1 0 0  0 1 0  0 0 1"/>';
    const mirror = synced(compileScene(mj, new Map([['scene.xml', enc(world('<geom type="mesh" mesh="t"/><geom type="box" size="0.1 0.1 0.1"/>', tetra))]]), 'scene.xml'));
    const sides = () => mirror.root.children.map((m) => ((m as THREE.Mesh).material as THREE.Material).side);
    expect(sides()).toEqual([THREE.DoubleSide, THREE.FrontSide]);
    mirror.setBackFaces(false);
    expect(sides()).toEqual([THREE.FrontSide, THREE.FrontSide]);
    mirror.setBackFaces(true);
    expect(sides()).toEqual([THREE.DoubleSide, THREE.FrontSide]);
  });
});

describe('see-through', () => {
  it('fades the moving bodies\' geoms to MuJoCo\'s map alpha, as its Transparent flag does; the world\'s stay solid', () => {
    const xml = `<mujoco><visual><map alpha="0.25"/></visual><worldbody><geom type="plane" size="1 1 0.1"/>
      <body pos="0 0 1"><freejoint/><geom type="box" size="0.1 0.1 0.1"/><geom type="sphere" size="0.1" rgba="1 0 0 0.5"/></body>
    </worldbody></mujoco>`;
    const mirror = synced(compileScene(mj, new Map([['scene.xml', enc(xml)]]), 'scene.xml'));
    const looks = () => mirror.root.children.map((m) => {
      const material = (m as THREE.Mesh).material as THREE.Material;
      return [material.transparent, +material.opacity.toFixed(3)];
    });
    expect(looks()).toEqual([[false, 1], [false, 1], [true, 0.5]]);
    mirror.setSeeThrough(true);
    expect(looks()).toEqual([[false, 1], [true, 0.25], [true, 0.125]]);
    mirror.setSeeThrough(false);
    expect(looks()).toEqual([[false, 1], [false, 1], [true, 0.5]]);
  });
});

describe('collision shapes', () => {
  it('geoms in groups 3-5 (where Menagerie puts collision copies) show only when asked', () => {
    const mirror = synced(compile(world('<geom type="box" size="0.1 0.1 0.1"/><geom type="sphere" size="0.2" group="3"/>')));
    const shown = () => mirror.root.children.filter((m) => m.visible).length;
    expect(shown()).toBe(1);
    mirror.setCollision(true);
    expect(shown()).toBe(2);
    const sphere = mirror.root.children.find((m) => (m as THREE.Mesh).geometry instanceof THREE.SphereGeometry)!;
    expect(sphere.position.toArray()).toEqual([0, 0, 0]);
    mirror.setCollision(false);
    expect(shown()).toBe(1);
  });
});

describe('convex hulls', () => {
  it('draws a mesh as the convex hull MuJoCo collides with, and back', () => {
    // A tetrahedron with a point inside it: the hull leaves the inner point out.
    const mesh = '<mesh name="m" vertex="0 0 0  1 0 0  0 1 0  0 0 1  0.1 0.1 0.1"/>';
    const mirror = synced(compile(world('<geom type="mesh" mesh="m"/>', mesh)));
    const shape = mirror.root.children[0] as THREE.Mesh;
    const original = shape.geometry;
    mirror.setHulls(true);
    expect(shape.geometry).not.toBe(original);
    expect(shape.geometry.getAttribute('position').count).toBe(4 * 3); // four flat faces
    mirror.setHulls(false);
    expect(shape.geometry).toBe(original);
  });
});

describe('island colours', () => {
  it('tints geoms with the colours given, and restores their own', () => {
    const mirror = synced(compile(world('<geom type="box" size="0.1 0.1 0.1" rgba="1 0 0 1"/>')));
    const color = () => ((mirror.root.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString(THREE.SRGBColorSpace);
    expect(color()).toBe('ff0000');
    mirror.tint(new Map([[0, [0, 1, 0, 1]]]));
    expect(color()).toBe('00ff00');
    mirror.tint(null);
    expect(color()).toBe('ff0000');
  });
});
