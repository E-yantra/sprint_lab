import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { compileScene, loadMujocoOnce, type MainModule, type MjData, type MjModel } from '../../../src/engine/mujoco';
import { Sim } from '../../../src/engine/sim';
import { DECOR_LAYERS, LABEL_KINDS, Overlay } from '../../../src/render/overlay';
import { duckFiles, enc } from '../../helpers';

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

const SCENE = `<mujoco><worldbody>
  <geom type="plane" size="2 2 0.1"/>
  <body name="box" pos="1 2 0.5"><freejoint/><geom type="box" size="0.1 0.1 0.1" mass="1"/></body>
  <body name="arm" pos="0 0 1"><joint name="hinge" axis="0 1 0"/>
    <geom type="capsule" fromto="0 0 0 0.3 0 0" size="0.02"/><site name="tip" pos="0.3 0 0" zaxis="0 0 -1"/></body>
</worldbody>
<actuator><position joint="hinge" kp="10"/></actuator><sensor><rangefinder site="tip"/></sensor></mujoco>`;

let model: MjModel | undefined;
let data: MjData | undefined;
let overlay: Overlay | undefined;

/** The scene after 2 s: the box rests on the floor, the arm holds level. */
function settled(): { data: MjData; overlay: Overlay } {
  const m = compileScene(mj, new Map([['scene.xml', enc(SCENE)]]), 'scene.xml');
  const d = new mj.MjData(m);
  for (let i = 0; i < 1000; i += 1) mj.mj_step(m, d);
  [model, data, overlay] = [m, d, new Overlay(mj, m)];
  return { data: d, overlay: overlay };
}

afterEach(() => {
  overlay?.dispose();
  data?.delete();
  model?.delete();
  [model, data, overlay] = [undefined, undefined, undefined];
});

/** World position, local z axis and colour of every drawn instance of one shape. */
function instances(overlay: Overlay, shape: string): Array<{ pos: number[]; z: number[]; color: number[] }> {
  const out: Array<{ pos: number[]; z: number[]; color: number[] }> = [];
  overlay.root.traverse((o) => {
    if (!(o instanceof THREE.InstancedMesh) || o.name !== shape) return;
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    for (let k = 0; k < o.count; k += 1) {
      o.getMatrixAt(k, m);
      o.getColorAt(k, c);
      const e = m.elements;
      const z = new THREE.Vector3(e[8], e[9], e[10]).normalize();
      out.push({ pos: [e[12], e[13], e[14]].map(round), z: z.toArray().map(round), color: c.convertLinearToSRGB().toArray().map(round) });
    }
  });
  return out;
}
const round = (v: number) => +v.toFixed(2) + 0;

describe('Overlay', () => {
  it('draws nothing, and asks MuJoCo for nothing, while no layer is on', () => {
    const { data, overlay } = settled();
    const addGeoms = vi.spyOn(mj, 'mjv_addGeoms');
    overlay.sync(data);
    expect(addGeoms).not.toHaveBeenCalled();
    expect(overlay.drawn).toBe(0);
    expect(overlay.root.visible).toBe(false);
    addGeoms.mockRestore();
  });

  it('holds no MuJoCo memory until a layer is on, and frees it when every layer is off again', () => {
    // Allocating at every exercise open would split the heap that the 512 MB Hola scenes need whole.
    const { data, overlay } = settled();
    expect(overlay.holdsMemory).toBe(false);
    overlay.setLayers(['contacts']);
    overlay.sync(data);
    expect(overlay.holdsMemory).toBe(true);
    overlay.setLayers([]);
    expect(overlay.holdsMemory).toBe(false);
  });

  it('contact points: a disc at each corner of the box resting on the floor', () => {
    const { data, overlay } = settled();
    overlay.setLayers(['contacts']);
    overlay.sync(data);
    expect(overlay.drawn).toBe(4);
    expect(instances(overlay, 'cylinder').map((i) => i.pos).sort()).toEqual([[0.9, 1.9, 0], [0.9, 2.1, 0], [1.1, 1.9, 0], [1.1, 2.1, 0]]);
  });

  it('body frames: red, green and blue axes along the body\'s x, y and z, and not the body\'s own geoms', () => {
    const { data, overlay } = settled();
    overlay.setLayers(['bodyFrames']);
    overlay.sync(data);
    const box = instances(overlay, 'cylinder').filter((i) => i.pos[0] > 0.5);
    expect(box.map((i) => i.z)).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
    expect(box.map((i) => i.color)).toEqual([[0.9, 0, 0], [0, 0.9, 0], [0, 0, 0.9]]);
    expect(instances(overlay, 'box')).toEqual([]);
  });

  it('contact forces: arrows pointing up from where the box touches the floor', () => {
    const { data, overlay } = settled();
    overlay.setLayers(['forces']);
    overlay.sync(data);
    const heads = instances(overlay, 'cone');
    expect(heads).toHaveLength(4);
    for (const head of heads) {
      expect(head.z).toEqual([0, 0, 1]);
      expect(head.pos[2]).toBeGreaterThan(0);
    }
  });

  it('rangefinder rays: a line from the sensor\'s site down to the floor it hits', () => {
    const { data, overlay } = settled();
    overlay.setLayers(['rangefinders']);
    overlay.sync(data);
    const ends = overlay.linePoints().map((p) => p.map(round));
    expect(ends).toHaveLength(2);
    expect(ends[0].slice(0, 2)).toEqual([0.3, 0]);
    expect(ends[0][2]).toBeGreaterThan(0.95); // the arm, sagging a little under its servo
    expect(ends[1][2]).toBeCloseTo(0, 1);
  });

  it('inertia boxes are drawn see-through', () => {
    const { data, overlay } = settled();
    overlay.setLayers(['inertia']);
    overlay.sync(data);
    expect(overlay.drawn).toBeGreaterThan(0);
    let seeThrough = 0;
    overlay.root.traverse((o) => {
      if (o instanceof THREE.InstancedMesh && o.count > 0) {
        expect((o.material as THREE.Material).transparent).toBe(true);
        seeThrough += o.count;
      }
    });
    expect(seeThrough).toBeGreaterThan(0);
  });

  it('turning every layer off again clears the drawing', () => {
    const { data, overlay } = settled();
    overlay.setLayers(['contacts', 'bodyFrames']);
    overlay.sync(data);
    expect(overlay.drawn).toBeGreaterThan(0);
    overlay.setLayers([]);
    overlay.sync(data);
    expect(overlay.drawn).toBe(0);
    expect(overlay.root.visible).toBe(false);
  });

  it('site frames and the world frame draw together, though MuJoCo shows one kind of frame at a time', () => {
    const { data, overlay } = settled();
    overlay.setLayers(['siteFrames', 'worldFrame']);
    overlay.sync(data);
    const axes = instances(overlay, 'cylinder');
    expect(axes).toHaveLength(6);
    expect(axes.filter((a) => Math.hypot(...a.pos) < 0.5)).toHaveLength(3); // the world's, at the origin
  });

  it('split contact forces: a normal and a friction arrow at each contact of a sliding box', () => {
    const model = compileScene(mj, new Map([['scene.xml', enc(`<mujoco><worldbody><geom type="plane" size="2 2 0.1"/>
      <body pos="0 0 0.1"><freejoint/><geom type="box" size="0.1 0.1 0.1"/></body></worldbody></mujoco>`)]]), 'scene.xml');
    const data = new mj.MjData(model);
    for (let i = 0; i < 300; i += 1) mj.mj_step(model, data); // land and settle
    data.qvel[0] = 2; // then slide (one step: the sudden push soon tips it off the floor)
    mj.mj_step(model, data);
    expect(data.ncon).toBe(4);
    const sliding = new Overlay(mj, model);
    sliding.setLayers(['forces', 'splitForces']);
    sliding.sync(data);
    expect(instances(sliding, 'cone')).toHaveLength(2 * data.ncon);
    sliding.dispose();
    data.delete();
    model.delete();
  });

  it('body bounding boxes leave out the world\'s, which an infinite floor makes endless', () => {
    const { data, overlay } = settled();
    overlay.setLayers(['bodyBounds']);
    overlay.sync(data);
    const points = overlay.linePoints();
    expect(points.length).toBe(2 * 24); // the box and the arm, 12 edges each
    expect(points.every((p) => p.every((v) => Math.abs(v) < 10))).toBe(true);
  });

  it('islands: MuJoCo\'s colour for each moving body\'s geoms, for the robot to take', () => {
    const { data, overlay } = settled();
    expect(overlay.islandColors).toBeNull();
    overlay.setLayers(['islands']);
    overlay.sync(data);
    const boxGeom = 1;
    expect(overlay.islandColors?.get(boxGeom)).toHaveLength(4);
    overlay.setLayers([]);
    expect(overlay.islandColors).toBeNull();
  });

  it('body labels: each body\'s name at its origin, drawn as text', () => {
    const { data, overlay } = settled();
    overlay.setLabels('bodies');
    overlay.sync(data);
    const labels = overlay.labels().map((l) => ({ text: l.text, pos: l.pos.map(round) }));
    expect(labels).toContainEqual({ text: 'box', pos: [1, 2, 0.1] });
    expect(labels).toContainEqual({ text: 'arm', pos: [0, 0, 1] });
    let sprites = 0;
    overlay.root.traverse((o) => { if (o instanceof THREE.Sprite && o.visible) sprites += 1; });
    expect(sprites).toBe(labels.length);
  });

  it('joint labels turn on the joint axes they name; labels off clears them', () => {
    const { data, overlay } = settled();
    overlay.setLabels('joints');
    overlay.sync(data);
    expect(overlay.labels().map((l) => l.text)).toContain('hinge');
    expect(overlay.drawn).toBeGreaterThan(0);
    overlay.setLabels('none');
    overlay.sync(data);
    expect(overlay.labels()).toEqual([]);
    expect(overlay.holdsMemory).toBe(false);
  });

  it('offers MuJoCo\'s label kinds', () => {
    expect(LABEL_KINDS).toEqual([
      'none', 'bodies', 'joints', 'geoms', 'sites', 'cameras', 'lights', 'actuators', 'equality', 'contactPoints', 'contactForces', 'islands',
    ]);
  });

  it('draws every layer on the Microduck standing on the floor', () => {
    const sim = Sim.load(mj, duckFiles(), 'scene.xml');
    sim.setKeyframe('STAND');
    for (let i = 0; i < 200; i += 1) mj.mj_step(sim.model, sim.data);
    const duck = new Overlay(mj, sim.model);
    duck.setLayers(DECOR_LAYERS);
    duck.setLabels('bodies');
    duck.sync(sim.data);
    expect(duck.labels().length).toBeGreaterThan(5);
    expect(duck.drawn).toBeGreaterThan(50);
    duck.dispose();
    sim.dispose();
  });
});
