/**
 * A trained policy (an ONNX network) run with onnxruntime-web. Before it can drive anything it is
 * checked against what the robot's brain expects: one float input and one float output of the
 * right sizes, the observation layout its metadata names, and a smoke run like Pollen's publish
 * check (zeros and two noisy inputs must give finite actions that change with the input).
 */
import type * as OrtModule from 'onnxruntime-web';
import { readOnnxMetadata } from './onnx-meta';

export type Ort = typeof OrtModule;
type Session = OrtModule.InferenceSession;

export class PolicyError extends Error {}

/** onnxruntime itself could not start (its wasm did not download, or an earlier start failed): not the policy's fault. */
export class PolicyRuntimeError extends Error {}

/** How onnxruntime-web reports a backend that failed to start, as opposed to a model it cannot open. */
const RUNTIME_FAILURE = /no available backend|initializeWebAssembly|fetching of the wasm|failed to fetch/i;

export interface PolicyExpect { obs: number; act: number; observationNames?: readonly string[] }

export interface PolicyLike { run(obs: Float32Array): Promise<Float32Array> }

/** Uniform -1..1, seeded: the smoke run's noisy inputs are the same every time. */
function noise(seed: number, n: number): Float32Array {
  let s = seed >>> 0;
  return new Float32Array(n).map(() => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1);
}

/** The last dimension of a tensor's declared shape, or null when it is symbolic or not a tensor. */
function width(meta: OrtModule.InferenceSession.ValueMetadata): number | null {
  if (!meta.isTensor) return null;
  const last = meta.shape[meta.shape.length - 1];
  return typeof last === 'number' ? last : null;
}

export class Policy implements PolicyLike {
  readonly jointNames: string[] | null;
  readonly defaultJointPos: number[] | null;

  private constructor(
    private readonly ort: Ort,
    private readonly session: Session,
    readonly metadata: Record<string, string>,
    private readonly obsLen: number,
  ) {
    this.jointNames = metadata.joint_names ? metadata.joint_names.split(',').map((s) => s.trim()) : null;
    this.defaultJointPos = metadata.default_joint_pos ? metadata.default_joint_pos.split(',').map(Number) : null;
  }

  static async load(ort: Ort, bytes: Uint8Array, expect: PolicyExpect): Promise<Policy> {
    let metadata: Record<string, string>;
    try {
      metadata = readOnnxMetadata(bytes);
    } catch {
      throw new PolicyError('is not an ONNX model');
    }
    let session: Session;
    try {
      session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (RUNTIME_FAILURE.test(message)) throw new PolicyRuntimeError(`The policy runtime (onnxruntime-web) could not start: ${message}`);
      throw new PolicyError(`could not be opened by onnxruntime: ${message}`);
    }
    try {
      if (session.inputNames.length !== 1 || session.outputNames.length !== 1) {
        throw new PolicyError(`must have one input and one output (inputs: ${session.inputNames.join(', ')}; outputs: ${session.outputNames.join(', ')})`);
      }
      const inWidth = width(session.inputMetadata[0]);
      if (inWidth !== null && inWidth !== expect.obs) throw new PolicyError(`takes ${inWidth} numbers in, the brain gives ${expect.obs}`);
      const outWidth = width(session.outputMetadata[0]);
      if (outWidth !== null && outWidth !== expect.act) throw new PolicyError(`gives ${outWidth} actions, the robot has ${expect.act} joints`);
      const names = expect.observationNames?.join(',');
      if (names && metadata.observation_names !== undefined && metadata.observation_names !== names) {
        throw new PolicyError(`observes ${metadata.observation_names}, not ${names}`);
      }
      const policy = new Policy(ort, session, metadata, expect.obs);
      await policy.smokeTest(expect.act);
      return policy;
    } catch (err) {
      await session.release();
      throw err;
    }
  }

  async run(obs: Float32Array): Promise<Float32Array> {
    const feeds = { [this.session.inputNames[0]]: new this.ort.Tensor('float32', obs, [1, this.obsLen]) };
    const out = await this.session.run(feeds);
    return out[this.session.outputNames[0]].data as Float32Array;
  }

  release(): Promise<void> {
    return this.session.release();
  }

  private async smokeTest(act: number): Promise<void> {
    const outputs: Float32Array[] = [];
    for (const x of [new Float32Array(this.obsLen), noise(1, this.obsLen), noise(2, this.obsLen)]) {
      const y = await this.run(x);
      if (y.length !== act) throw new PolicyError(`gives ${y.length} actions, the robot has ${act} joints`);
      if (!y.every(Number.isFinite)) throw new PolicyError('gives non-finite actions on test inputs');
      outputs.push(Float32Array.from(y));
    }
    const same = (a: Float32Array, b: Float32Array) => a.every((v, i) => v === b[i]);
    if (same(outputs[0], outputs[1]) && same(outputs[1], outputs[2])) throw new PolicyError('gives the same actions whatever it observes');
  }
}
