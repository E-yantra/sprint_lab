/**
 * Tiny ONNX models for tests, written as protobuf by hand (field numbers from onnx.proto3):
 * actions = obs · W, optionally divided by zero (non-finite output), with optional metadata.
 */
const te = new TextEncoder();

function varint(n: number): number[] {
  const out: number[] = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
  return out;
}

function cat(parts: Array<Uint8Array | number[]>): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.length;
  }
  return out;
}

const bytesField = (num: number, payload: Uint8Array) => cat([varint(num * 8 + 2), varint(payload.length), payload]);
const str = (num: number, s: string) => bytesField(num, te.encode(s));
const int = (num: number, n: number) => cat([varint(num * 8), varint(n)]);
const msg = (num: number, ...parts: Uint8Array[]) => bytesField(num, cat(parts));

function valueInfo(num: number, name: string, dims: number[]): Uint8Array {
  const shape = cat(dims.map((d) => msg(1, int(1, d))));
  return msg(num, str(1, name), msg(2, msg(1, int(1, 1), bytesField(2, shape))));
}

function tensor(name: string, dims: number[], values: Float32Array): Uint8Array {
  return msg(5, ...dims.map((d) => int(1, d)), int(2, 1), str(8, name), bytesField(9, new Uint8Array(values.buffer.slice(0))));
}

function node(inputs: string[], output: string, op: string): Uint8Array {
  return msg(1, ...inputs.map((i) => str(1, i)), str(2, output), str(4, op));
}

export interface TinyModel { inputs: number; outputs: number; weights?: 'ramp' | 'zeros'; divideByZero?: boolean; metadata?: Record<string, string> }

export function tinyModel({ inputs, outputs, weights = 'ramp', divideByZero = false, metadata = {} }: TinyModel): Uint8Array {
  const w = new Float32Array(inputs * outputs);
  if (weights === 'ramp') for (let i = 0; i < inputs; i += 1) w[i * outputs + (i % outputs)] = 1 + i / inputs;
  const nodes = [node(['obs', 'W'], divideByZero ? 'y' : 'actions', 'MatMul')];
  const inits = [tensor('W', [inputs, outputs], w)];
  if (divideByZero) {
    nodes.push(node(['y', 'Z'], 'actions', 'Div'));
    inits.push(tensor('Z', [1, outputs], new Float32Array(outputs)));
  }
  const graph = msg(7, ...nodes, str(2, 'tiny'), ...inits, valueInfo(11, 'obs', [1, inputs]), valueInfo(12, 'actions', [1, outputs]));
  const meta = Object.entries(metadata).map(([k, v]) => msg(14, str(1, k), str(2, v)));
  return cat([int(1, 8), msg(8, str(1, ''), int(2, 17)), graph, ...meta]);
}
