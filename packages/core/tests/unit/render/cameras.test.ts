import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { compileScene, loadMujocoOnce, type MainModule, type MjModel } from '../../../src/engine/mujoco';
import { insetRect, MjCameras } from '../../../src/render/cameras';
import { enc } from '../../helpers';

let mj: MainModule;
beforeAll(async () => {
  mj = await loadMujocoOnce();
});

// A world camera behind the origin looking along +y (image right = +x, up = +z),
// and a camera under a raised body looking straight down (a MuJoCo camera with
// no rotation looks along world -z), with a set resolution.
const SCENE = `<mujoco>
  <worldbody>
    <camera name="front" pos="0 -2 1" xyaxes="1 0 0 0 0 1" fovy="40"/>
    <body name="bot" pos="0.5 0.2 0.3">
      <freejoint/>
      <geom type="box" size="0.05 0.05 0.02"/>
      <camera name="belly" pos="0 0 -0.03" fovy="70" resolution="640 480"/>
    </body>
  </worldbody>
</mujoco>`;

function synced(): { cams: MjCameras; model: MjModel } {
  const model = compileScene(mj, new Map([['scene.xml', enc(SCENE)]]), 'scene.xml');
  const data = new mj.MjData(model);
  mj.mj_forward(model, data);
  const cams = new MjCameras(model);
  cams.sync(data);
  data.delete();
  return { cams, model };
}

const round = (v: THREE.Vector3) => v.toArray().map((n) => +n.toFixed(6) + 0);

describe('MjCameras', () => {
  it('makes one perspective camera per MuJoCo camera with its vertical field of view', () => {
    const { cams } = synced();
    expect(cams.count).toBe(2);
    expect(cams.get(0).fov).toBeCloseTo(40, 6);
    expect(cams.get(1).fov).toBeCloseTo(70, 6);
  });

  it('places and aims a world camera the way MuJoCo does (looks along -z of its frame, y up)', () => {
    const cam = synced().cams.get(0);
    expect(round(cam.position)).toEqual([0, -2, 1]);
    expect(round(cam.getWorldDirection(new THREE.Vector3()))).toEqual([0, 1, 0]);
    expect(round(new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion))).toEqual([0, 0, 1]);
    expect(round(new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion))).toEqual([1, 0, 0]);
  });

  it('moves a body-mounted camera with its body', () => {
    const cam = synced().cams.get(1);
    expect(round(cam.position)).toEqual([0.5, 0.2, 0.27]);
    expect(round(cam.getWorldDirection(new THREE.Vector3()))).toEqual([0, 0, -1]);
  });

  it("uses the camera's resolution for its aspect, else 4:3", () => {
    const { cams } = synced();
    expect(cams.aspect(0)).toBeCloseTo(4 / 3, 6);
    expect(cams.aspect(1)).toBeCloseTo(640 / 480, 6);
  });
});

describe('insetRect', () => {
  it('sits in the bottom-right corner at about a third of the view width', () => {
    const r = insetRect(900, 600, 4 / 3);
    expect(r.width).toBe(300);
    expect(r.height).toBe(225);
    expect(r.left + r.width).toBe(900 - 8);
    expect(r.top + r.height).toBe(600 - 8);
  });

  it('shrinks to fit a short view, keeping the aspect', () => {
    const r = insetRect(900, 300, 4 / 3);
    expect(r.height).toBe(135); // 45% of the height
    expect(r.width).toBe(180);
  });

  it('never grows past 360 px wide', () => {
    expect(insetRect(2400, 1600, 4 / 3).width).toBe(360);
  });
});
