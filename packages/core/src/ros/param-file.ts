/**
 * ROS 2 parameter files, as ros2cli and rclpy read and write them:
 * - dumpParameterFile: `ros2 param dump`'s YAML (yaml.dump of the parameters, keys sorted,
 *   dotted names nested, block style);
 * - parametersFromFile: the parameters a file holds for one node, chosen and typed as
 *   rclpy's parameter_dict_from_yaml_file does (`/**` wildcard, `/node`, `node`,
 *   `/ns/node`, `/ns: node:`, `/*`, `/**\/node`).
 */
import { parse } from 'yaml';
import { type Message, pyFloat, yamlString } from './messages';
import { decodeParam, ParamType } from './params';

export class ParamFileError extends Error {
  override name = 'ParamFileError';
}

type Tree = { [key: string]: Tree | unknown };

/** PyYAML's float: Python's repr, lower case, with ".0" before an exponent that has no point. */
function yamlFloat(n: number): string {
  if (Number.isNaN(n)) return '.nan';
  if (n === Infinity) return '.inf';
  if (n === -Infinity) return '-.inf';
  const text = pyFloat(n).toLowerCase();
  return !text.includes('.') && text.includes('e') ? text.replace('e', '.0e') : text;
}

function yamlScalar(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isInteger(v) && !Object.is(v, -0) ? String(v) : yamlFloat(v);
  return yamlString(String(v));
}

/** A ParameterValue as Python sees it after parameter_value_to_python. */
function pythonValue(pv: Message): unknown {
  const v = decodeParam(pv);
  const type = Number(pv.type);
  if (type === ParamType.NOT_SET) return null;
  if (type === ParamType.DOUBLE) return { double: v };
  if (type === ParamType.DOUBLE_ARRAY) return (v as number[]).map((d) => ({ double: d }));
  return v;
}

function emit(tree: Tree, depth: number, out: string[]): void {
  const pad = '  '.repeat(depth);
  for (const key of Object.keys(tree).sort()) {
    const v = tree[key];
    const k = yamlString(key);
    if (Array.isArray(v)) {
      if (v.length === 0) out.push(`${pad}${k}: []`);
      else {
        out.push(`${pad}${k}:`);
        for (const item of v) out.push(`${pad}- ${leaf(item)}`);
      }
    } else if (v !== null && typeof v === 'object' && !('double' in v)) {
      if (Object.keys(v).length === 0) out.push(`${pad}${k}: {}`);
      else {
        out.push(`${pad}${k}:`);
        emit(v as Tree, depth + 1, out);
      }
    } else out.push(`${pad}${k}: ${leaf(v)}`);
  }
}

/** Doubles are tagged so 1.0 prints as 1.0, as Python's float does. */
function leaf(v: unknown): string {
  return v !== null && typeof v === 'object' && 'double' in v ? yamlFloat((v as { double: number }).double) : yamlScalar(v);
}

/** `ros2 param dump <node>`: the lines it prints, ending with the blank line print() adds. */
export function dumpParameterFile(fqn: string, params: Array<[string, Message]>): string[] {
  const root: Tree = {};
  for (const [name, value] of params) {
    // As ros2cli's insert_dict: split at the first dot, recursively.
    let node = root;
    const parts = name.split('.');
    for (const part of parts.slice(0, -1)) {
      if (typeof node[part] !== 'object' || node[part] === null || Array.isArray(node[part])) node[part] = {};
      node = node[part] as Tree;
    }
    node[parts.at(-1)!] = pythonValue(value);
  }
  const out: string[] = [];
  emit({ [fqn]: { ros__parameters: root } }, 0, out);
  out.push('');
  return out;
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The ros__parameters sections a file holds for node `fqn` (absolute), in rclpy's order. */
function sections(doc: Record<string, unknown>, fqn: string, useWildcard: boolean): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const take = (value: unknown, what: string) => {
    if (!isObject(value) || !('ros__parameters' in value)) throw new ParamFileError(`YAML file is not a valid ROS parameter file for ${what}`);
    const params = value.ros__parameters;
    if (isObject(params)) out.push(params);
  };
  if (useWildcard && '/**' in doc) take(doc['/**'], 'wildcard(/**)');
  if (!fqn.slice(1).includes('/')) {
    if (fqn in doc) take(doc[fqn], `node ${fqn}`);
    if (fqn.slice(1) in doc) take(doc[fqn.slice(1)], `node ${fqn}`);
    return out;
  }
  const cut = fqn.lastIndexOf('/');
  const ns = fqn.slice(0, cut);
  const base = fqn.slice(cut + 1);
  if (useWildcard && !ns.slice(1).includes('/') && '/*' in doc) {
    const any = doc['/*'];
    if (!isObject(any)) throw new ParamFileError('YAML file is not a valid ROS parameter file for namespace "/*"');
    if (base in any) take(any[base], `node ${fqn}`);
  }
  if (useWildcard && `/**/${base}` in doc) take(doc[`/**/${base}`], `node ${fqn}`);
  const inNs = doc[ns];
  if (isObject(inNs) && base in inNs) take(inNs[base], `node ${fqn}`);
  if (fqn in doc) take(doc[fqn], `node ${fqn}`);
  return out;
}

/** Python's str() of a YAML value, for the list case rclpy falls back to a string. */
function pyStr(v: unknown): string {
  if (typeof v === 'bigint') return String(v);
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (typeof v === 'number') return pyFloat(v);
  if (typeof v === 'string') return `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  if (Array.isArray(v)) return `[${v.map(pyStr).join(', ')}]`;
  return v === null ? 'None' : String(v);
}

/**
 * One value from a file, typed as rclpy's get_parameter_value(str(value)) types it: a string is read
 * again as YAML (so "5" becomes an integer), lists of one kind become arrays, mixed lists a string.
 */
function typed(v: unknown, reparse: (text: string) => Message): Message {
  if (typeof v === 'boolean') return { type: ParamType.BOOL, bool_value: v };
  if (typeof v === 'bigint') return { type: ParamType.INTEGER, integer_value: Number(v) };
  if (typeof v === 'number') return { type: ParamType.DOUBLE, double_value: v };
  if (typeof v === 'string') return reparse(v);
  if (v === null) return { type: ParamType.STRING, string_value: 'None' };
  if (Array.isArray(v)) {
    if (v.every((i) => typeof i === 'boolean')) return { type: ParamType.BOOL_ARRAY, bool_array_value: v };
    if (v.every((i) => typeof i === 'bigint')) return { type: ParamType.INTEGER_ARRAY, integer_array_value: v.map(Number) };
    if (v.every((i) => typeof i === 'number')) return { type: ParamType.DOUBLE_ARRAY, double_array_value: v };
    if (v.every((i) => typeof i === 'string')) return { type: ParamType.STRING_ARRAY, string_array_value: v };
    return { type: ParamType.STRING, string_value: pyStr(v) };
  }
  return { type: ParamType.STRING, string_value: String(v) };
}

/**
 * The parameters file `text` holds for node `fqn`, in the order rclpy sends them. `reparse` types
 * a string value the way `ros2 param set` types its argument.
 */
export function parametersFromFile(
  text: string, fqn: string, useWildcard: boolean, reparse: (text: string) => Message,
): Array<{ name: string; value: Message }> {
  let doc: unknown;
  try {
    doc = parse(text, { intAsBigInt: true });
  } catch (err) {
    throw new ParamFileError(`Could not read the parameter file: ${(err as Error).message.split('\n')[0]}`);
  }
  if (!isObject(doc)) throw new ParamFileError('YAML file is not a valid ROS parameter file');
  // As Python's dict.update: a later section replaces a key's value but keeps its place.
  const merged = new Map<string, unknown>();
  for (const section of sections(doc, fqn, useWildcard)) for (const [k, v] of Object.entries(section)) merged.set(k, v);
  const out: Array<{ name: string; value: Message }> = [];
  const unpack = (prefix: string, entries: Iterable<[string, unknown]>) => {
    for (const [k, v] of entries) {
      if (isObject(v)) unpack(`${prefix}${k}.`, Object.entries(v));
      else out.push({ name: `${prefix}${k}`, value: typed(v, reparse) });
    }
  };
  unpack('', merged);
  return out;
}
