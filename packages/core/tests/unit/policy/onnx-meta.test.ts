import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { readOnnxMetadata } from '../../../src/policy/onnx-meta';
import { robotPath } from '../../helpers';
import { tinyModel } from '../../onnx-builder';

it('reads the key/value metadata an export embeds', () => {
  expect(readOnnxMetadata(tinyModel({ inputs: 2, outputs: 2, metadata: { a: '1', joint_names: 'x,y' } }))).toEqual({ a: '1', joint_names: 'x,y' });
});

it('reads the official walking policy\'s joint names and observation layout', () => {
  const meta = readOnnxMetadata(new Uint8Array(readFileSync(robotPath('microduck-policies/alpha_walking.onnx'))));
  expect(meta.joint_names.split(',')).toHaveLength(14);
  expect(meta.observation_names).toBe('base_ang_vel,projected_gravity,joint_pos,joint_vel,actions,command,head_command,body_command');
});

it('refuses bytes that are not protobuf', () => {
  expect(() => readOnnxMetadata(new TextEncoder().encode('{"not": "onnx"}'))).toThrow(/not an ONNX model/);
});
