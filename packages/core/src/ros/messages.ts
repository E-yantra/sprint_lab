/**
 * ROS 2 message definitions (the registry generated from the vendored Lyrical
 * .msg/.srv/.action files by scripts/gen-interfaces.mjs) and what the sim, the
 * ros2 terminal and the Python bridge need from them: defaults, checking and
 * completing a message, and printing it the way the ros2 CLI does.
 */

export type Kind = 'msg' | 'srv' | 'action';
export type Message = Record<string, unknown>;

export interface FieldType {
  base: string;
  array?: { kind: 'dynamic' | 'fixed' | 'bounded'; size?: number; max?: number };
  stringMax?: number;
}
export interface FieldDef { name: string; type: FieldType; default?: unknown }
export interface ConstantDef { name: string; type: string; value: number | string | boolean }
export interface MessageDef { fields: FieldDef[]; constants: ConstantDef[]; text: string }
export interface ServiceDef { request: string; response: string; text: string }
export interface ActionDef {
  goal: string; result: string; feedback: string;
  sendGoal: string; getResult: string; feedbackMessage: string; text: string;
}
export interface Registry {
  messages: Record<string, MessageDef>;
  services: Record<string, ServiceDef>;
  actions: Record<string, ActionDef>;
}

export class MessageError extends Error {
  override name = 'MessageError';
}

const INT_RANGES: Record<string, [number, number]> = {
  byte: [0, 255], char: [0, 255], int8: [-128, 127], uint8: [0, 255],
  int16: [-32768, 32767], uint16: [0, 65535], int32: [-2147483648, 2147483647], uint32: [0, 4294967295],
  int64: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER], uint64: [0, Number.MAX_SAFE_INTEGER],
};
const FLOATS = new Set(['float32', 'float64']);
const STRINGS = new Set(['string', 'wstring']);
const KIND_WORD: Record<Kind, string> = { msg: 'message', srv: 'service', action: 'action' };
const YAML_RESERVED = /^(true|false|yes|no|on|off|null|~|y|n)$/i;

/** A --field path that does not fit the message; the text is Python's error, as ros2cli reports it. */
export class FieldPathError extends Error {
  override name = 'FieldPathError';
}

/** array.array type codes rosidl uses for number sequences. */
const TYPECODE: Record<string, string> = {
  float32: 'f', float64: 'd', int8: 'b', uint8: 'B', char: 'b', int16: 'h', uint16: 'H',
  int32: 'i', uint32: 'I', int64: 'q', uint64: 'Q',
};

/** numpy's str() of a 1-D array: elements padded to one width, wrapped at 75 columns. */
function numpyStr(items: string[]): string {
  const lines: string[] = [];
  let line = '[';
  items.forEach((word, i) => {
    const end = i === items.length - 1 ? ']' : ' ';
    if (line.length > 1 && line.length + word.length > 74) {
      lines.push(line.trimEnd());
      line = ' ';
    }
    line += word + end;
  });
  if (items.length === 0) line = '[]';
  lines.push(line);
  return lines.join('\n');
}

/** numpy's float formatting (maxprec, precision 8): fixed unless values need an exponent. */
function numpyFloats(values: number[]): string {
  const finite = values.filter(Number.isFinite).map(Math.abs);
  const nonzero = finite.filter((v) => v !== 0);
  const scientific = nonzero.length > 0 && (Math.max(...nonzero) >= 1e8 || Math.min(...nonzero) < 1e-4);
  const trim = (m: string) => m.replace(/0+$/, '');
  const parts = values.map((v) => {
    if (Number.isNaN(v)) return ['nan', '', ''];
    if (!Number.isFinite(v)) return [v > 0 ? 'inf' : '-inf', '', ''];
    if (scientific) {
      const [m, e] = v.toExponential(8).split('e');
      const [int, frac] = trim(m).split('.');
      const exp = Number(e);
      return [int, frac, `e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`];
    }
    const [int, frac] = trim(v.toFixed(8)).split('.');
    return [int, frac, ''];
  });
  const intWidth = Math.max(...parts.map((p) => p[0].length));
  const fracWidth = Math.max(...parts.map((p) => p[1].length));
  return numpyStr(parts.map(([int, frac, exp]) => (frac === '' && exp === '' && !/\d/.test(int)
    ? int.padStart(intWidth + 1 + fracWidth)
    : `${int.padStart(intWidth)}.${frac.padEnd(fracWidth)}${exp}`)));
}

export const isPrimitive = (base: string): boolean =>
  base === 'bool' || STRINGS.has(base) || FLOATS.has(base) || base in INT_RANGES;

function describe(v: unknown): string {
  if (typeof v === 'string') return `the text "${v}"`;
  if (typeof v === 'number') return `the number ${v}`;
  if (typeof v === 'boolean') return `${v}`;
  if (Array.isArray(v)) return 'a list';
  if (v === null || v === undefined) return 'nothing';
  return 'a mapping';
}

/**
 * Python repr of a float: 1 -> 1.0, 1e-5 -> 1e-05. The shortest digits that round-trip (as
 * JavaScript's), written with an exponent when it is below -4 or from 16, as Python does.
 */
export function pyFloat(n: number): string {
  if (Number.isNaN(n)) return 'nan';
  if (!Number.isFinite(n)) return n > 0 ? 'inf' : '-inf';
  if (Object.is(n, -0)) return '-0.0';
  const [digits, power] = n.toExponential().split('e');
  const exp = Number(power);
  if (exp < -4 || exp >= 16) return `${digits}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  return Number.isInteger(n) ? `${n}.0` : String(n);
}

export function yamlString(s: string): string {
  const plain = /^[A-Za-z_/][\w ./-]*$/.test(s) && !s.endsWith(' ') && !YAML_RESERVED.test(s);
  return plain ? s : `'${s.replace(/'/g, "''")}'`;
}

function pyString(s: string): string {
  const quote = s.includes("'") && !s.includes('"') ? '"' : "'";
  const body = s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(new RegExp(quote, 'g'), `\\${quote}`);
  return `${quote}${body}${quote}`;
}

const KINDS: Kind[] = ['msg', 'srv', 'action'];
const PRIMITIVES = new Set([
  'bool', 'byte', 'char', 'float32', 'float64', 'int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'int64', 'uint64', 'string', 'wstring',
]);

/** A definition line without its trailing comment (a # outside quotes). */
function withoutComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#') return line.slice(0, i).trimEnd();
  }
  return line;
}

/** The message type a field line names, as rosidl resolves it (Header, pkg/Type, Type), or null for primitives and constants. */
function nestedType(code: string, pkg: string): string | null {
  const tokens = code.trim().split(/\s+/);
  if (tokens.length < 2 || tokens[1].includes('=') || tokens[2]?.startsWith('=')) return null;
  const base = tokens[0].replace(/\[.*$/, '').replace(/<=\d+$/, '');
  if (PRIMITIVES.has(base)) return null;
  if (base === 'Header') return 'std_msgs/msg/Header';
  const parts = base.split('/');
  return parts.length === 2 ? `${parts[0]}/msg/${parts[1]}` : `${pkg}/msg/${base}`;
}

/** The Python type rclpy holds a field in, as its errors name it. */
function pyTypeName(t: FieldType): string {
  if (t.array) {
    if (t.array.kind === 'fixed' && (t.base in TYPECODE || t.base === 'bool' || FLOATS.has(t.base))) return 'numpy.ndarray';
    return t.base in TYPECODE ? 'array.array' : 'list';
  }
  if (t.base === 'bool') return 'bool';
  if (FLOATS.has(t.base)) return 'float';
  if (STRINGS.has(t.base)) return 'str';
  return 'int';
}

export class Interfaces {
  constructor(private readonly reg: Registry) {}

  resolve(type: string, kind: Kind): string {
    const parts = type.split('/');
    const full = parts.length === 2 ? `${parts[0]}/${kind}/${parts[1]}` : type;
    if (!(full in this.table(kind))) {
      throw new MessageError(`Unknown ${KIND_WORD[kind]} type "${type}"${this.suggest(type, kind)}`);
    }
    return full;
  }

  message(name: string): MessageDef {
    const def = this.reg.messages[name];
    if (!def) throw new MessageError(`Unknown message type "${name}"`);
    return def;
  }

  service(name: string): ServiceDef {
    const def = this.reg.services[name];
    if (!def) throw new MessageError(`Unknown service type "${name}"`);
    return def;
  }

  action(name: string): ActionDef {
    const def = this.reg.actions[name];
    if (!def) throw new MessageError(`Unknown action type "${name}"`);
    return def;
  }

  types(kind: Kind): string[] {
    return Object.keys(this.table(kind)).filter((t) => t.split('/')[1] === kind && !t.split('/')[2].includes('_')).sort();
  }

  defaults(name: string): Message {
    const out: Message = {};
    for (const f of this.message(name).fields) out[f.name] = this.fieldDefault(f);
    return out;
  }

  fill(name: string, value: unknown, path = ''): Message {
    const def = this.message(name);
    if (value === undefined || value === null) return this.defaults(name);
    if (typeof value !== 'object' || Array.isArray(value)) {
      throw new MessageError(`${path || 'message'}: expected a ${name} (a mapping of fields), got ${describe(value)}`);
    }
    const known = def.fields.map((f) => f.name);
    for (const key of Object.keys(value)) {
      if (!known.includes(key)) {
        throw new MessageError(`${path ? `${path}.` : ''}${key}: ${name} has no field "${key}" (fields: ${known.join(', ') || 'none'})`);
      }
    }
    const out: Message = {};
    for (const f of def.fields) {
      const v = (value as Message)[f.name];
      out[f.name] = v === undefined ? this.fieldDefault(f) : this.fillField(f.type, v, path ? `${path}.${f.name}` : f.name);
    }
    return out;
  }

  toYaml(name: string, msg: Message): string {
    const lines = this.yamlLines(name, msg, '');
    return lines.length === 0 ? '{}' : lines.join('\n');
  }

  toPython(name: string, msg: Message): string {
    const def = this.message(name);
    const args = def.fields.map((f) => `${f.name}=${this.pyValue(f.type, msg[f.name], true)}`);
    return `${name.replace(/\//g, '.')}(${args.join(', ')})`;
  }

  /**
   * `ros2 interface show`, line for line as ros2cli prints it: the definition's own text, each
   * nested message expanded under its field one tab deeper. Top-level comments and blank lines
   * show unless `comments` is off; the nested ones only with `nestedComments`.
   */
  showLines(type: string, comments = true, nestedComments = false): string[] {
    if (type.split('/').length !== 3) throw new MessageError(`Invalid name '${type}'. Expected three parts separated by '/'`);
    const out: string[] = [];
    this.showInto(out, type, comments, nestedComments, 0);
    return out;
  }

  private showInto(out: string[], type: string, comments: boolean, nestedComments: boolean, level: number): void {
    const [pkg, kind, name] = type.split('/');
    if (!this.packages().includes(pkg)) throw new MessageError(`Unknown package '${pkg}'`);
    const entry = (KINDS.includes(kind as Kind) ? this.table(kind as Kind)[type] : undefined) as { text: string } | undefined;
    if (!entry || name.includes('_')) throw new MessageError(`Interface '${kind}/${name}' not found in package '${pkg}'`);
    for (const raw of entry.text.replace(/\n+$/, '').split('\n')) {
      let text = raw.trimEnd();
      const comment = text.trimStart().startsWith('#');
      const code = comment ? '' : withoutComment(text);
      if (!comments) {
        if (!text || comment) continue;
        text = code.trim();
      }
      out.push(text ? `${'\t'.repeat(level)}${text}` : '');
      const nested = code && code !== '---' ? nestedType(code, pkg) : null;
      if (nested) this.showInto(out, nested, nestedComments, nestedComments, level + 1);
    }
  }

  /** Packages with interfaces of these kinds (all kinds by default), sorted. */
  packages(kinds: Kind[] = KINDS): string[] {
    return [...new Set(kinds.flatMap((k) => this.types(k).map((t) => t.split('/')[0])))].sort();
  }

  /** `ros2 interface package`: a package's interfaces, messages first, then services, then actions. */
  packageTypes(pkg: string, kinds: Kind[] = KINDS): string[] {
    if (!this.packages().includes(pkg)) throw new MessageError(`Unknown package '${pkg}'`);
    return kinds.flatMap((k) => this.types(k).filter((t) => t.split('/')[0] === pkg));
  }

  private table(kind: Kind): Record<string, unknown> {
    return kind === 'msg' ? this.reg.messages : kind === 'srv' ? this.reg.services : this.reg.actions;
  }

  private suggest(type: string, kind: Kind): string {
    const last = type.split('/').at(-1)!.toLowerCase();
    const hit = this.types(kind).find((t) => t.split('/')[2].toLowerCase() === last);
    return hit ? ` (did you mean ${hit}?)` : '';
  }

  private fieldDefault(f: FieldDef): unknown {
    if (f.default !== undefined) return structuredClone(f.default);
    if (!f.type.array) return this.scalarDefault(f.type.base);
    if (f.type.array.kind === 'fixed') return Array.from({ length: f.type.array.size! }, () => this.scalarDefault(f.type.base));
    return [];
  }

  private scalarDefault(base: string): unknown {
    if (base === 'bool') return false;
    if (STRINGS.has(base)) return '';
    if (FLOATS.has(base) || base in INT_RANGES) return 0;
    return this.defaults(base);
  }

  private fillField(t: FieldType, v: unknown, p: string): unknown {
    if (!t.array) return this.fillScalar(t, v, p);
    if (!Array.isArray(v)) throw new MessageError(`${p}: expected a list, got ${describe(v)}`);
    const { kind, size, max } = t.array;
    if (kind === 'fixed' && v.length !== size) throw new MessageError(`${p}: expected exactly ${size} items, got ${v.length}`);
    if (kind === 'bounded' && v.length > max!) throw new MessageError(`${p}: at most ${max} items allowed, got ${v.length}`);
    return v.map((item, i) => this.fillScalar(t, item, `${p}[${i}]`));
  }

  private fillScalar(t: FieldType, v: unknown, p: string): unknown {
    const b = t.base;
    if (b === 'bool') {
      if (typeof v !== 'boolean') throw new MessageError(`${p}: expected true or false, got ${describe(v)}`);
      return v;
    }
    if (STRINGS.has(b)) {
      if (typeof v !== 'string') throw new MessageError(`${p}: expected text, got ${describe(v)}`);
      if (t.stringMax !== undefined && v.length > t.stringMax) throw new MessageError(`${p}: at most ${t.stringMax} characters allowed`);
      return v;
    }
    if (FLOATS.has(b)) {
      if (typeof v !== 'number') throw new MessageError(`${p}: expected a number, got ${describe(v)}`);
      return v;
    }
    if (b in INT_RANGES) {
      if (typeof v !== 'number') throw new MessageError(`${p}: expected a number, got ${describe(v)}`);
      if (!Number.isInteger(v)) throw new MessageError(`${p}: expected a whole number (${b}), got ${v}`);
      const [lo, hi] = INT_RANGES[b];
      if (v < lo || v > hi) throw new MessageError(`${p}: ${v} is out of range for ${b} (${lo}..${hi})`);
      return v;
    }
    return this.fill(b, v, p);
  }

  /**
   * `ros2 topic echo --field`: what the path picks from a message, printed as ros2cli prints it
   * (a message as YAML, anything else as Python's str()). `path` is the field split at dots;
   * "[n]" picks an element. Throws FieldPathError with Python's message for a path that does not fit.
   */
  fieldLines(type: string, msg: Message, path: string[]): string[] {
    type Here = { msg: string; value: Message } | { field: FieldType; value: unknown };
    let here: Here = { msg: type, value: msg };
    for (const step of path) {
      const index = /^\[(\d+)\]$/.exec(step);
      if ('msg' in here) {
        const typeName = here.msg.split('/').at(-1)!;
        if (index) throw new FieldPathError(`'${typeName}' object is not subscriptable`);
        const def: FieldDef | undefined = this.message(here.msg).fields.find((f) => f.name === step);
        if (!def) throw new FieldPathError(`'${typeName}' object has no attribute '${step}'`);
        const picked: unknown = here.value[step];
        here = !def.type.array && !isPrimitive(def.type.base)
          ? { msg: def.type.base, value: picked as Message }
          : { field: def.type, value: picked };
        continue;
      }
      const { field, value }: { field: FieldType; value: unknown } = here;
      if (!index) throw new FieldPathError(`'${pyTypeName(field)}' object has no attribute '${step}'`);
      const i = Number(index[1]);
      if (field.array) {
        const items = (value ?? []) as unknown[];
        if (i >= items.length) {
          const kind = pyTypeName(field);
          throw new FieldPathError(kind === 'numpy.ndarray' ? `index ${i} is out of bounds for axis 0 with size ${items.length}`
            : `${kind === 'array.array' ? 'array' : 'list'} index out of range`);
        }
        const element: FieldType = { base: field.base, stringMax: field.stringMax };
        here = isPrimitive(field.base) ? { field: element, value: items[i] } : { msg: field.base, value: items[i] as Message };
      } else if (STRINGS.has(field.base)) {
        const text = String(value ?? '');
        if (i >= text.length) throw new FieldPathError('string index out of range');
        here = { field, value: text[i] };
      } else throw new FieldPathError(`'${pyTypeName(field)}' object is not subscriptable`);
    }
    if ('msg' in here) {
      const lines = this.yamlLines(here.msg, here.value, '');
      return lines.length ? lines : ['{}'];
    }
    return this.pyStr(here.field, here.value).split('\n');
  }

  /** Python's str() of a field value as rclpy holds it. */
  private pyStr(t: FieldType, v: unknown): string {
    const b = t.base;
    if (t.array) {
      const items = (v ?? []) as unknown[];
      if (t.array.kind === 'fixed' && FLOATS.has(b)) return numpyFloats(items.map(Number));
      if (t.array.kind === 'fixed' && b in TYPECODE) {
        const words = items.map(String);
        const width = Math.max(0, ...words.map((w) => w.length));
        return numpyStr(words.map((w) => w.padStart(width)));
      }
      if (t.array.kind === 'fixed' && b === 'bool') return numpyStr(items.map((x) => (x ? 'True' : 'False').padStart(5)));
      if (b in TYPECODE) {
        const code = TYPECODE[b];
        if (items.length === 0) return `array('${code}')`;
        return `array('${code}', [${items.map((x) => (FLOATS.has(b) ? pyFloat(Number(x)) : String(x))).join(', ')}])`;
      }
      return `[${items.map((item) => this.pyValue({ base: b, stringMax: t.stringMax }, item, false)).join(', ')}]`;
    }
    if (b === 'bool') return v ? 'True' : 'False';
    if (STRINGS.has(b)) return String(v ?? '');
    if (FLOATS.has(b)) return pyFloat(Number(v ?? 0));
    return String(v ?? 0);
  }

  private scalarYaml(v: unknown, base: string): string {
    if (base === 'bool') return v ? 'true' : 'false';
    if (STRINGS.has(base)) return yamlString(String(v));
    if (FLOATS.has(base)) return pyFloat(Number(v));
    return String(v);
  }

  private yamlLines(name: string, msg: Message, indent: string): string[] {
    const lines: string[] = [];
    for (const f of this.message(name).fields) {
      const v = msg[f.name];
      const nested = !isPrimitive(f.type.base);
      if (f.type.array) {
        const items = (v ?? []) as unknown[];
        if (items.length === 0) {
          lines.push(`${indent}${f.name}: []`);
          continue;
        }
        lines.push(`${indent}${f.name}:`);
        for (const item of items) {
          if (!nested) {
            lines.push(`${indent}- ${this.scalarYaml(item, f.type.base)}`);
            continue;
          }
          const sub = this.yamlLines(f.type.base, item as Message, `${indent}  `);
          if (sub.length === 0) lines.push(`${indent}- {}`);
          else lines.push(`${indent}- ${sub[0].slice(indent.length + 2)}`, ...sub.slice(1));
        }
      } else if (nested) {
        const sub = this.yamlLines(f.type.base, v as Message, `${indent}  `);
        if (sub.length === 0) lines.push(`${indent}${f.name}: {}`);
        else lines.push(`${indent}${f.name}:`, ...sub);
      } else {
        lines.push(`${indent}${f.name}: ${this.scalarYaml(v, f.type.base)}`);
      }
    }
    return lines;
  }

  private pyValue(t: FieldType, v: unknown, top: boolean): string {
    if (t.array && top) return `[${((v ?? []) as unknown[]).map((item) => this.pyValue(t, item, false)).join(', ')}]`;
    const b = t.base;
    if (b === 'bool') return v ? 'True' : 'False';
    if (STRINGS.has(b)) return pyString(String(v ?? ''));
    if (FLOATS.has(b)) return pyFloat(Number(v ?? 0));
    if (b in INT_RANGES) return String(v ?? 0);
    return this.toPython(b, (v ?? this.defaults(b)) as Message);
  }
}
