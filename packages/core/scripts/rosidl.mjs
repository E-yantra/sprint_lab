/**
 * Minimal reader for ROS 2 interface definitions (.msg, .srv, .action): fields,
 * constants, defaults, fixed/bounded/dynamic arrays and bounded strings, which
 * covers the vendored Lyrical packages. The result (a registry) is what the app
 * and the Python runtime use instead of generated code.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const PRIMITIVES = new Set([
  'bool', 'byte', 'char', 'float32', 'float64', 'int8', 'uint8', 'int16', 'uint16',
  'int32', 'uint32', 'int64', 'uint64', 'string', 'wstring',
]);
const INTEGERS = new Set(['byte', 'char', 'int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'int64', 'uint64']);
const TYPE_RE = /^([A-Za-z][A-Za-z0-9_]*(?:\/[A-Za-z][A-Za-z0-9_]*)?)(?:<=(\d+))?(\[(<=)?(\d*)\])?$/;
const FIELD_NAME = /^[a-z][a-z0-9_]*$/;
const CONST_NAME = /^[A-Z][A-Z0-9_]*$/;
const UUID = 'unique_identifier_msgs/msg/UUID';
const TIME = 'builtin_interfaces/msg/Time';

export class IdlError extends Error {}

/** Remove a trailing `# comment` that is not inside quotes. */
function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#') return line.slice(0, i);
  }
  return line;
}

function parseType(token, pkg, at) {
  const m = TYPE_RE.exec(token);
  if (!m) throw new IdlError(`${at}: cannot read type "${token}"`);
  const [, name, strMax, brackets, bounded, size] = m;
  let base;
  if (PRIMITIVES.has(name)) base = name;
  else if (name.includes('/')) base = name.replace('/', '/msg/');
  else base = `${pkg}/msg/${name}`;
  const type = { base };
  if (strMax !== undefined) {
    if (name !== 'string' && name !== 'wstring') throw new IdlError(`${at}: only strings can be bounded with <=`);
    type.stringMax = Number(strMax);
  }
  if (brackets) {
    if (bounded && size === '') throw new IdlError(`${at}: bounded array needs a size: ${token}`);
    if (bounded) type.array = { kind: 'bounded', max: Number(size) };
    else if (size === '') type.array = { kind: 'dynamic' };
    else type.array = { kind: 'fixed', size: Number(size) };
  }
  return type;
}

function unquote(s) {
  if (s.length >= 2 && (s[0] === '"' || s[0] === "'") && s.at(-1) === s[0]) {
    return s.slice(1, -1).replace(/\\(.)/g, '$1');
  }
  return s;
}

function parseScalar(raw, base, at) {
  const s = raw.trim();
  if (base === 'bool') {
    if (/^(true|1)$/i.test(s)) return true;
    if (/^(false|0)$/i.test(s)) return false;
    throw new IdlError(`${at}: not a bool: ${s}`);
  }
  if (base === 'string' || base === 'wstring') return unquote(s);
  const n = Number(s);
  if (s === '' || !Number.isFinite(n) || (INTEGERS.has(base) && !Number.isInteger(n))) {
    throw new IdlError(`${at}: not a valid ${base}: ${s}`);
  }
  return n;
}

function splitList(s) {
  const out = [];
  let cur = '';
  let quote = null;
  for (const c of s) {
    if (quote) {
      cur += c;
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
      cur += c;
    } else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

function parseDefault(raw, type, at) {
  if (!type.array) return parseScalar(raw, type.base, at);
  const s = raw.trim();
  if (!s.startsWith('[') || !s.endsWith(']')) throw new IdlError(`${at}: array default must be [a, b, ...]`);
  const inner = s.slice(1, -1).trim();
  return inner ? splitList(inner).map((item) => parseScalar(item, type.base, at)) : [];
}

/** One message body (no --- separators). `where` prefixes error messages. */
export function parseMessage(text, pkg, where) {
  const fields = [];
  const constants = [];
  text.split('\n').forEach((rawLine, i) => {
    const at = `${where}:${i + 1}`;
    const line = stripComment(rawLine).trim();
    if (!line) return;
    const space = line.search(/\s/);
    if (space < 0) throw new IdlError(`${at}: expected "type name"`);
    const typeToken = line.slice(0, space);
    const rest = line.slice(space).trim();
    const constant = /^([A-Za-z][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(rest);
    if (constant) {
      const [, name, value] = constant;
      if (!CONST_NAME.test(name)) throw new IdlError(`${at}: constant names are UPPER_CASE: ${name}`);
      const type = parseType(typeToken, pkg, at);
      if (type.array || !PRIMITIVES.has(type.base)) throw new IdlError(`${at}: constants must have a primitive type`);
      constants.push({ name, type: type.base, value: parseScalar(value, type.base, at) });
      return;
    }
    const field = /^([A-Za-z][A-Za-z0-9_]*)(?:\s+(.*))?$/.exec(rest);
    if (!field) throw new IdlError(`${at}: cannot read field "${rest}"`);
    const [, name, defaultRaw] = field;
    if (!FIELD_NAME.test(name)) throw new IdlError(`${at}: field names are lower_case: ${name}`);
    const type = parseType(typeToken, pkg, at);
    const entry = { name, type };
    if (defaultRaw !== undefined && defaultRaw.trim() !== '') {
      if (!PRIMITIVES.has(type.base)) throw new IdlError(`${at}: only primitive fields can have defaults`);
      entry.default = parseDefault(defaultRaw, type, at);
    }
    fields.push(entry);
  });
  return { fields, constants };
}

function sections(text) {
  const parts = [[]];
  for (const line of text.split('\n')) {
    if (line.trim() === '---') parts.push([]);
    else parts.at(-1).push(line);
  }
  return parts.map((p) => p.join('\n'));
}

const f = (name, base) => ({ name, type: { base } });
const synthetic = (fields) => ({ fields, constants: [], text: '' });

/** Every .msg/.srv/.action under root/<pkg>/{msg,srv,action}/. */
/** The registry of every package in `roots` (folders of interface packages; a package may appear in only one). */
export function buildRegistry(roots) {
  const messages = {};
  const services = {};
  const actions = {};
  const seen = new Map();
  const packages = [roots].flat().filter((root) => existsSync(root))
    .flatMap((root) => readdirSync(root).map((pkg) => [root, pkg]))
    .filter(([root, pkg]) => statSync(join(root, pkg)).isDirectory())
    .sort(([, a], [, b]) => a.localeCompare(b));
  for (const [root, pkg] of packages) {
    if (seen.has(pkg)) throw new IdlError(`interface package ${pkg} is in both ${seen.get(pkg)} and ${root}`);
    seen.set(pkg, root);
    const pkgDir = join(root, pkg);
    for (const kind of ['msg', 'srv', 'action']) {
      const dir = join(pkgDir, kind);
      if (!existsSync(dir)) continue;
      for (const file of readdirSync(dir).sort()) {
        const m = /^([A-Z][A-Za-z0-9]*)\.(msg|srv|action)$/.exec(file);
        if (!m || m[2] !== kind) continue;
        const text = readFileSync(join(dir, file), 'utf8').replace(/\r\n?/g, '\n');
        const full = `${pkg}/${kind}/${m[1]}`;
        const where = `${pkg}/${kind}/${file}`;
        const body = (part, suffix) => ({ ...parseMessage(part, pkg, `${where}${suffix}`), text: part });
        if (kind === 'msg') {
          messages[full] = body(text, '');
          continue;
        }
        const parts = sections(text);
        if (kind === 'srv') {
          if (parts.length !== 2) throw new IdlError(`${where}: a service needs exactly one --- line`);
          messages[`${full}_Request`] = body(parts[0], ' (request)');
          messages[`${full}_Response`] = body(parts[1], ' (response)');
          services[full] = { request: `${full}_Request`, response: `${full}_Response`, text };
          continue;
        }
        if (parts.length !== 3) throw new IdlError(`${where}: an action needs exactly two --- lines`);
        messages[`${full}_Goal`] = body(parts[0], ' (goal)');
        messages[`${full}_Result`] = body(parts[1], ' (result)');
        messages[`${full}_Feedback`] = body(parts[2], ' (feedback)');
        // The wire types rosidl generates for every action.
        messages[`${full}_SendGoal_Request`] = synthetic([f('goal_id', UUID), f('goal', `${full}_Goal`)]);
        messages[`${full}_SendGoal_Response`] = synthetic([f('accepted', 'bool'), f('stamp', TIME)]);
        messages[`${full}_GetResult_Request`] = synthetic([f('goal_id', UUID)]);
        messages[`${full}_GetResult_Response`] = synthetic([f('status', 'int8'), f('result', `${full}_Result`)]);
        messages[`${full}_FeedbackMessage`] = synthetic([f('goal_id', UUID), f('feedback', `${full}_Feedback`)]);
        services[`${full}_SendGoal`] = { request: `${full}_SendGoal_Request`, response: `${full}_SendGoal_Response`, text: '' };
        services[`${full}_GetResult`] = { request: `${full}_GetResult_Request`, response: `${full}_GetResult_Response`, text: '' };
        actions[full] = {
          goal: `${full}_Goal`,
          result: `${full}_Result`,
          feedback: `${full}_Feedback`,
          sendGoal: `${full}_SendGoal`,
          getResult: `${full}_GetResult`,
          feedbackMessage: `${full}_FeedbackMessage`,
          text,
        };
      }
    }
  }
  for (const [name, def] of Object.entries(messages)) {
    for (const field of def.fields) {
      if (!PRIMITIVES.has(field.type.base) && !messages[field.type.base]) {
        throw new IdlError(`${name}.${field.name}: unknown type ${field.type.base}`);
      }
    }
  }
  return { messages, services, actions };
}

export function writeInterfaces(roots, outDir) {
  const registry = buildRegistry(roots);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'interfaces.json'), JSON.stringify(registry));
  return registry;
}
