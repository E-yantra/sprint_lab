/**
 * Parameters for the simulated nodes (controllers), served through the
 * standard rcl_interfaces services so `ros2 param` works the real way.
 */
import { type Graph, type GraphNode, type ServiceServer } from './graph';
import { type Message } from './messages';

export type ParamValue = boolean | number | string | boolean[] | number[] | string[];

export const ParamType = {
  NOT_SET: 0, BOOL: 1, INTEGER: 2, DOUBLE: 3, STRING: 4, BYTE_ARRAY: 5,
  BOOL_ARRAY: 6, INTEGER_ARRAY: 7, DOUBLE_ARRAY: 8, STRING_ARRAY: 9,
} as const;

const FIELD: Record<number, string> = {
  1: 'bool_value', 2: 'integer_value', 3: 'double_value', 4: 'string_value', 5: 'byte_array_value',
  6: 'bool_array_value', 7: 'integer_array_value', 8: 'double_array_value', 9: 'string_array_value',
};
const TYPE_WORD: Record<number, string> = {
  0: 'not set', 1: 'bool', 2: 'integer', 3: 'double', 4: 'string', 5: 'byte_array',
  6: 'bool_array', 7: 'integer_array', 8: 'double_array', 9: 'string_array',
};

export const PARAM_SERVICES = [
  'describe_parameters', 'get_parameter_types', 'get_parameters', 'list_parameters', 'set_parameters', 'set_parameters_atomically',
];

export function encodeParam(value: ParamValue, type: number): Message {
  return type === ParamType.NOT_SET ? { type } : { type, [FIELD[type]]: value };
}

export function decodeParam(pv: Message): ParamValue | undefined {
  const type = Number(pv.type ?? 0);
  return type === ParamType.NOT_SET ? undefined : (pv[FIELD[type]] as ParamValue);
}

interface Entry { value: ParamValue; type: number; readOnly: boolean; description: string }

export class ParameterHost {
  private readonly params = new Map<string, Entry>();
  private readonly listeners = new Set<(name: string, value: ParamValue) => void>();
  private readonly servers: ServiceServer[];

  constructor(graph: Graph, node: GraphNode) {
    const serve = (name: string, type: string, fn: (req: Message) => Message) =>
      graph.createService(node, `~/${name}`, `rcl_interfaces/srv/${type}`, fn);
    const names = (req: Message) => req.names as string[];
    this.servers = [
      serve('describe_parameters', 'DescribeParameters', (req) => ({
        descriptors: names(req).map((n) => {
          const e = this.params.get(n);
          return { name: n, type: e?.type ?? 0, description: e?.description ?? '', read_only: e?.readOnly ?? false };
        }),
      })),
      serve('get_parameter_types', 'GetParameterTypes', (req) => ({
        types: names(req).map((n) => this.params.get(n)?.type ?? 0),
      })),
      serve('get_parameters', 'GetParameters', (req) => ({
        values: names(req).map((n) => {
          const e = this.params.get(n);
          return e ? encodeParam(e.value, e.type) : { type: 0 };
        }),
      })),
      serve('list_parameters', 'ListParameters', (req) => ({
        result: { names: this.list(req.prefixes as string[]), prefixes: [] },
      })),
      serve('set_parameters', 'SetParameters', (req) => ({
        results: (req.parameters as Message[]).map((p) => this.setFromMessage(p)),
      })),
      serve('set_parameters_atomically', 'SetParametersAtomically', (req) => {
        const params = req.parameters as Message[];
        const failed = params.map((p) => this.check(p)).find((r) => !r.successful);
        if (failed) return { result: failed };
        params.forEach((p) => this.setFromMessage(p));
        return { result: { successful: true, reason: '' } };
      }),
    ];
  }

  declare(name: string, value: ParamValue, opts: { readOnly?: boolean; integer?: boolean; description?: string } = {}): void {
    this.params.set(name, {
      value,
      type: typeOf(value, opts.integer ?? false),
      readOnly: opts.readOnly ?? false,
      description: opts.description ?? '',
    });
  }

  get<T extends ParamValue>(name: string): T {
    const e = this.params.get(name);
    if (!e) throw new Error(`Parameter '${name}' is not declared.`);
    return e.value as T;
  }

  onChange(cb: (name: string, value: ParamValue) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  destroy(): void {
    for (const s of this.servers) s.destroy();
  }

  private list(prefixes: string[]): string[] {
    const all = [...this.params.keys()].sort();
    if (prefixes.length === 0) return all;
    return all.filter((n) => prefixes.some((p) => n === p || n.startsWith(`${p}.`)));
  }

  private check(p: Message): { successful: boolean; reason: string } {
    const name = String(p.name);
    const e = this.params.get(name);
    const type = Number((p.value as Message).type);
    if (!e) return { successful: false, reason: `Parameter '${name}' is not declared.` };
    if (e.readOnly) return { successful: false, reason: `Trying to set a read-only parameter: ${name}.` };
    if (type !== e.type) {
      return {
        successful: false,
        reason: `Wrong parameter type, parameter {${name}} is of type {${TYPE_WORD[e.type]}}, setting it to {${TYPE_WORD[type]}} is not allowed.`,
      };
    }
    return { successful: true, reason: '' };
  }

  private setFromMessage(p: Message): { successful: boolean; reason: string } {
    const result = this.check(p);
    if (!result.successful) return result;
    const name = String(p.name);
    const value = decodeParam(p.value as Message)!;
    this.params.get(name)!.value = value;
    for (const cb of this.listeners) cb(name, value);
    return result;
  }
}

function typeOf(value: ParamValue, integer: boolean): number {
  if (typeof value === 'boolean') return ParamType.BOOL;
  if (typeof value === 'number') return integer ? ParamType.INTEGER : ParamType.DOUBLE;
  if (typeof value === 'string') return ParamType.STRING;
  if (value.length > 0 && typeof value[0] === 'boolean') return ParamType.BOOL_ARRAY;
  if (value.length > 0 && typeof value[0] === 'number') return integer ? ParamType.INTEGER_ARRAY : ParamType.DOUBLE_ARRAY;
  return ParamType.STRING_ARRAY;
}
