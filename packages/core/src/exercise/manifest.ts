/**
 * exercise.md = YAML front matter (settings) + Markdown body (instructions).
 * Errors carry the line number in exercise.md so authors can find them.
 */
import { isMap, isScalar, LineCounter, parseDocument } from 'yaml';
import { normalizePath } from './paths';
import { CHECK_KINDS, type CheckKind } from '../firmware/checks';

export type Units = 'deg' | 'rad';
/** Which joint controls the panel shows. */
export type ControlInput = 'sliders' | 'boxes' | 'both';
/** Manual control from the keyboard and the on-screen pad (src/pad): a vehicle, or key pairs on the arm's joints. */
export interface PadSettings { kind: 'drive' | 'omni' | 'quad' | 'car' | 'joints' | 'duck'; speed?: number }
const PAD_KINDS = ['drive', 'omni', 'quad', 'car', 'joints', 'duck'] as const;
export type Vec3 = [number, number, number];
/** A controller the simulated robot offers over ROS (see src/ros/config.ts). */
export type ControllerSpec = { kind: 'trajectory'; joints: string[] } | { kind: 'gripper'; joint: string };
export interface RosConfig { controllers: Record<string, ControllerSpec> }
/** The exercise's Python: the file opened in the editor plus modules it may import. */
export interface PythonConfig { starter: string; files: string[] }
/** Boards whose firmware runs in the browser (src/firmware). */
export const BOARDS = ['spark', 'uno'] as const;
export type Board = (typeof BOARDS)[number];
/**
 * The exercise's C program: compiled in the browser for an emulated board and run in lock-step
 * with the physics. The starter opens in the editor; files are more .c/.h files compiled with it (read-only).
 */
export interface FirmwareConfig {
  board: Board;
  starter: string;
  files: string[];
  /** The arena description the board's sensors read (floor size and line image), e.g. arena.json. */
  arena?: string;
  /** Automatic checks under the serial monitor (src/firmware/checks.ts), e.g. blink-api. */
  checks?: CheckKind;
  /** A graded task: its runs are logged and can be submitted, e.g. task_1a (src/firmware/submission.ts). */
  submission?: string;
  /** The simulator drives the robot straight itself (the program only reads sensors): m/s for seconds. */
  autodrive?: { speed: number; seconds: number };
  /** Draw the robot's path on the floor during a run (src/render/trail.ts). */
  trail?: boolean;
}
/** How the 3D view starts. Names are checked against the scene by validateNames. */
export interface CameraSettings {
  /** Where the orbit camera starts, in MuJoCo world coordinates (z-up); both or neither. */
  position?: Vec3;
  target?: Vec3;
  /** Body the orbit camera stays centred on. */
  follow?: string;
  /** MuJoCo <camera> the view looks through. */
  view?: string;
  /** MuJoCo <camera> shown in a corner inset. */
  inset?: string;
}

/** A robot brain that drives the robot with trained policies (src/brains). */
export interface BrainConfig {
  type: 'microduck';
  /** Slot -> policy file (VFS path), e.g. walk: policies/velstand.onnx. */
  policies: { walk: string } & Partial<Record<'stand' | 'sitstand' | 'ground_pick', string>>;
}
export const BRAIN_SLOTS = ['walk', 'stand', 'sitstand', 'ground_pick'] as const;

/** A floor grid laid on the scene's own cells, e.g. a maze's: lines every `cell` metres from one corner to the other. */
export interface GridSettings { cell: number; from: [number, number]; to: [number, number] }

export interface Manifest {
  title: string;
  scene: string;
  /** VFS path -> URL relative to the exercise folder. Keys ending in '/' mount a folder. */
  files: Record<string, string>;
  controls: { units: Units; hide: string[]; labels: Record<string, string>; input: ControlInput; pad?: PadSettings };
  /** Joint name -> value in controls.units. */
  initial: Record<string, number>;
  /** Name of a <key> in the scene: every reset starts from it (qpos including free bodies, and ctrl); initial applies on top. */
  keyframe?: string;
  camera?: CameraSettings;
  /** Left out: the view's usual floor grid. false: no grid. */
  grid?: GridSettings | false;
  ros?: RosConfig;
  python?: PythonConfig;
  firmware?: FirmwareConfig;
  brain?: BrainConfig;
  /** A presentation look (src/render/presentation.ts), relative to the exercise; fetched only when shown. */
  presentation?: string;
}

export interface ParsedExercise {
  manifest: Manifest;
  body: string;
  /** Line in exercise.md of a dotted key path such as "initial.elbow". */
  lineOf(path: string): number | undefined;
}

export class ExerciseError extends Error {
  override name = 'ExerciseError';

  constructor(message: string, readonly line?: number) {
    super(line === undefined ? message : `line ${line}: ${message}`);
  }
}

type Fail = (path: string, message: string) => never;

const TOP_KEYS = ['title', 'scene', 'files', 'controls', 'initial', 'keyframe', 'camera', 'grid', 'ros', 'python', 'firmware', 'brain', 'presentation'];
const GRID_KEYS = ['cell', 'from', 'to'];
/** More lines than this is a mistake (a tiny cell), and slow to draw. */
const GRID_MAX_LINES = 2000;
const CONTROL_KEYS = ['units', 'hide', 'labels', 'input', 'pad'];
const CAMERA_KEYS = ['position', 'target', 'follow', 'view', 'inset'];
const CAMERA_NAMES = ['follow', 'view', 'inset'] as const;
/** Node names the simulator itself uses (src/ros/sim-ros.ts). */
const RESERVED_NODES = ['simulator', 'joint_state_broadcaster'];

export function bareSceneManifest(scene: string, title: string): Manifest {
  return { title, scene, files: {}, controls: { units: 'deg', hide: [], labels: {}, input: 'both' }, initial: {} };
}

export function parseExercise(text: string): ParsedExercise {
  const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  if (lines[0].trim() !== '---') {
    throw new ExerciseError('exercise.md must start with a --- front matter block', 1);
  }
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
  if (end === -1) throw new ExerciseError('front matter is not closed with ---', 1);

  // YAML line 1 is file line 2 (after the opening ---).
  const counter = new LineCounter();
  const doc = parseDocument(lines.slice(1, end).join('\n'), { lineCounter: counter, prettyErrors: false });
  const fileLine = (offset: number) => counter.linePos(offset).line + 1;
  if (doc.errors.length > 0) {
    const first = doc.errors[0];
    throw new ExerciseError(first.message.split('\n')[0], fileLine(first.pos[0]));
  }

  const keyLines = new Map<string, number>();
  recordKeyLines(doc.contents, '', keyLines, fileLine);
  const lineOf = (path: string) => keyLines.get(path);
  return { manifest: validate(doc.toJS(), lineOf), body: lines.slice(end + 1).join('\n'), lineOf };
}

function recordKeyLines(
  node: unknown,
  prefix: string,
  out: Map<string, number>,
  fileLine: (offset: number) => number,
): void {
  if (!isMap(node)) return;
  for (const pair of node.items) {
    const key = isScalar(pair.key) ? String(pair.key.value) : String(pair.key);
    const path = prefix ? `${prefix}.${key}` : key;
    const range = (pair.key as { range?: [number, number, number] } | null)?.range;
    if (range) out.set(path, fileLine(range[0]));
    recordKeyLines(pair.value, path, out, fileLine);
  }
}

function validate(data: unknown, lineOf: (path: string) => number | undefined): Manifest {
  const fail: Fail = (path, message) => {
    throw new ExerciseError(`${path} ${message}`, lineOf(path));
  };
  if (!isRecord(data)) throw new ExerciseError('front matter must be a set of key: value settings', 2);
  checkKeys(data, '', TOP_KEYS, fail);

  const title = data.title;
  if (typeof title !== 'string' || !title.trim()) fail('title', 'is required and must be text');
  const sceneRaw = data.scene;
  if (typeof sceneRaw !== 'string' || !sceneRaw.trim()) fail('scene', 'is required and must be a file name');
  const scene = normalizePath(sceneRaw.trim());
  if (scene === null) fail('scene', 'must be a relative file path inside the exercise');

  const files = record(data.files, 'files', fail, (v, path) =>
    typeof v === 'string' ? v : fail(path, 'must be a file path'));

  const controls = data.controls ?? {};
  if (!isRecord(controls)) fail('controls', 'must be a set of settings');
  checkKeys(controls, 'controls.', CONTROL_KEYS, fail);
  const units = controls.units ?? 'deg';
  if (units !== 'deg' && units !== 'rad') fail('controls.units', 'must be deg or rad');
  const hide = controls.hide ?? [];
  if (!Array.isArray(hide) || !hide.every((h) => typeof h === 'string')) {
    fail('controls.hide', 'must be a list of actuator names');
  }
  const input = controls.input ?? 'both';
  if (input !== 'sliders' && input !== 'boxes' && input !== 'both') {
    fail('controls.input', 'must be sliders, boxes or both');
  }
  const labels = record(controls.labels, 'controls.labels', fail, (v, path) =>
    typeof v === 'string' ? v : fail(path, 'must be text'));
  const pad = padSettings(controls.pad, fail);

  const initial = record(data.initial, 'initial', fail, (v, path) =>
    typeof v === 'number' && Number.isFinite(v) ? v : fail(path, 'must be a number'));

  let keyframe: string | undefined;
  if (data.keyframe !== undefined && data.keyframe !== null) {
    if (typeof data.keyframe !== 'string' || !data.keyframe.trim()) fail('keyframe', 'must be the name of a <key> in the scene');
    keyframe = data.keyframe.trim();
  }

  let camera: CameraSettings | undefined;
  if (data.camera !== undefined && data.camera !== null) {
    const c = data.camera;
    if (!isRecord(c)) fail('camera', `must be a set of settings (${CAMERA_KEYS.join(', ')})`);
    checkKeys(c, 'camera.', CAMERA_KEYS, fail);
    camera = {};
    if (c.position !== undefined || c.target !== undefined) {
      if (c.target === undefined) fail('camera.position', 'needs camera.target too (both or neither)');
      if (c.position === undefined) fail('camera.target', 'needs camera.position too (both or neither)');
      camera.position = vec3(c.position, 'camera.position', fail);
      camera.target = vec3(c.target, 'camera.target', fail);
    }
    for (const key of CAMERA_NAMES) {
      const v = c[key];
      if (v === undefined || v === null) continue;
      if (typeof v !== 'string' || !v.trim()) fail(`camera.${key}`, 'must be a name from the scene');
      camera[key] = v.trim();
    }
  }

  let grid: GridSettings | false | undefined;
  if (data.grid === false) grid = false;
  else if (data.grid !== undefined && data.grid !== null) {
    const g = data.grid;
    if (!isRecord(g)) fail('grid', 'must be false or { cell, from, to }, e.g. { cell: 0.22, from: [-0.11, -0.11], to: [3.19, 3.19] }');
    checkKeys(g, 'grid.', GRID_KEYS, fail);
    if (typeof g.cell !== 'number' || !Number.isFinite(g.cell) || g.cell <= 0) fail('grid.cell', 'must be a positive number (metres)');
    const from = vec2(g.from, 'grid.from', fail);
    const to = vec2(g.to, 'grid.to', fail);
    if (!(to[0] > from[0] && to[1] > from[1])) fail('grid.to', 'must be above and to the right of grid.from');
    if (Math.max(to[0] - from[0], to[1] - from[1]) / g.cell > GRID_MAX_LINES) fail('grid', `has more than ${GRID_MAX_LINES} lines a side; use a bigger cell`);
    grid = { cell: g.cell, from, to };
  }

  let ros: RosConfig | undefined;
  if (data.ros !== undefined && data.ros !== null) {
    const r = data.ros;
    if (!isRecord(r)) fail('ros', 'must be a set of settings');
    checkKeys(r, 'ros.', ['controllers'], fail);
    const controllers = record(r.controllers, 'ros.controllers', fail, (v, path): ControllerSpec => {
      if (Array.isArray(v) && v.length > 0 && v.every((j) => typeof j === 'string')) return { kind: 'trajectory', joints: v as string[] };
      if (isRecord(v) && Object.keys(v).length === 1 && typeof v.gripper === 'string') return { kind: 'gripper', joint: v.gripper };
      return fail(path, 'must be a list of joints (a trajectory controller) or { gripper: <joint> }');
    });
    for (const name of Object.keys(controllers)) {
      const path = `ros.controllers.${name}`;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) fail(path, 'must be a valid ROS node name (letters, digits and _)');
      if (name.startsWith('_')) fail(path, 'must not start with _ (such names are hidden in ROS)');
      if (RESERVED_NODES.includes(name)) fail(path, `is a name the simulator already uses (${RESERVED_NODES.join(', ')}); pick another`);
    }
    ros = { controllers };
  }

  let python: PythonConfig | undefined;
  if (data.python !== undefined && data.python !== null) {
    const py = data.python;
    if (!isRecord(py)) fail('python', 'must be a set of settings (starter, files)');
    checkKeys(py, 'python.', ['starter', 'files'], fail);
    if (py.starter === undefined || py.starter === null || py.starter === '') {
      // There is no starter line to point at, so point at the python: line.
      throw new ExerciseError('python.starter is required: the .py file opened in the editor', lineOf('python'));
    }
    const starter = typeof py.starter === 'string' ? normalizePath(py.starter.trim()) : null;
    if (starter === null || !starter.endsWith('.py')) fail('python.starter', 'must be a .py file inside the exercise, e.g. main.py');
    const extra = py.files ?? [];
    if (!Array.isArray(extra)) fail('python.files', 'must be a list of .py files');
    const files = (extra as unknown[]).map((f) => {
      const normal = typeof f === 'string' ? normalizePath(f.trim()) : null;
      if (normal === null || !normal.endsWith('.py')) return fail('python.files', `"${String(f)}" must be a .py file inside the exercise`);
      return normal;
    });
    python = { starter, files };
  }

  let firmware: FirmwareConfig | undefined;
  if (data.firmware !== undefined && data.firmware !== null) {
    const fw = data.firmware;
    if (!isRecord(fw)) fail('firmware', 'must be a set of settings (board, starter, files, arena)');
    checkKeys(fw, 'firmware.', ['board', 'starter', 'files', 'arena', 'checks', 'submission', 'autodrive', 'trail'], fail);
    if (!(BOARDS as readonly unknown[]).includes(fw.board)) fail('firmware.board', `must be one of: ${BOARDS.join(', ')}`);
    if (fw.starter === undefined || fw.starter === null || fw.starter === '') {
      throw new ExerciseError('firmware.starter is required: the sketch (.ino) opened in the editor', lineOf('firmware'));
    }
    const starter = typeof fw.starter === 'string' ? normalizePath(fw.starter.trim()) : null;
    if (starter === null || !/\.(ino|cpp)$/.test(starter)) fail('firmware.starter', 'must be a sketch (.ino) or .cpp file inside the exercise, e.g. main.ino');
    const extra = fw.files ?? [];
    if (!Array.isArray(extra)) fail('firmware.files', 'must be a list of .cpp, .c and .h files');
    const files = (extra as unknown[]).map((f) => {
      const normal = typeof f === 'string' ? normalizePath(f.trim()) : null;
      if (normal === null || !/\.(cpp|c|h|hpp)$/.test(normal)) return fail('firmware.files', `"${String(f)}" must be a .cpp, .c or .h file inside the exercise`);
      return normal;
    });
    let arena: string | undefined;
    if (fw.arena !== undefined && fw.arena !== null) {
      const a = typeof fw.arena === 'string' ? normalizePath(fw.arena.trim()) : null;
      if (a === null || !a.endsWith('.json')) fail('firmware.arena', 'must be a .json file inside the exercise, e.g. arena.json');
      arena = a;
    }
    let checks: CheckKind | undefined;
    if (fw.checks !== undefined && fw.checks !== null) {
      if (!(CHECK_KINDS as readonly unknown[]).includes(fw.checks)) fail('firmware.checks', `must be one of: ${CHECK_KINDS.join(', ')}`);
      checks = fw.checks as CheckKind;
    }
    let submission: string | undefined;
    if (fw.submission !== undefined && fw.submission !== null) {
      if (typeof fw.submission !== 'string' || !/^task_[0-9a-z_]+$/.test(fw.submission)) fail('firmware.submission', 'must be a task name such as task_1a');
      if (fw.board !== 'spark') fail('firmware.submission', 'is for Spark runs (the run log records the robot)');
      submission = fw.submission as string;
    }
    let autodrive: FirmwareConfig['autodrive'];
    if (fw.autodrive !== undefined && fw.autodrive !== null) {
      const a = fw.autodrive;
      if (!isRecord(a) || typeof a.speed !== 'number' || typeof a.seconds !== 'number' || a.speed <= 0 || a.speed > 1 || a.seconds <= 0) {
        fail('firmware.autodrive', 'must be { speed: m/s (0-1], seconds: > 0 }');
      }
      if (fw.board !== 'spark') fail('firmware.autodrive', 'is for the Spark');
      autodrive = { speed: (a as { speed: number }).speed, seconds: (a as { seconds: number }).seconds };
    }
    if (fw.trail !== undefined && fw.trail !== null && typeof fw.trail !== 'boolean') fail('firmware.trail', 'must be true or false');
    if (data.python !== undefined && data.python !== null) fail('firmware', 'cannot be used with python: (one program per exercise)');
    firmware = { board: fw.board as Board, starter, files, ...(arena ? { arena } : {}), ...(checks ? { checks } : {}), ...(submission ? { submission } : {}), ...(autodrive ? { autodrive } : {}), ...(fw.trail === true ? { trail: true } : {}) };
  }

  let brain: BrainConfig | undefined;
  if (data.brain !== undefined && data.brain !== null) {
    const b = data.brain;
    if (!isRecord(b)) fail('brain', 'must be a set of settings (type, policies)');
    checkKeys(b, 'brain.', ['type', 'policies'], fail);
    if (b.type !== 'microduck') fail('brain.type', 'must be microduck (the only brain so far)');
    const policies = record(b.policies, 'brain.policies', fail, (v, path) => {
      const p = typeof v === 'string' ? normalizePath(v.trim()) : null;
      return p ?? fail(path, 'must be a policy file inside the exercise, e.g. policies/velstand.onnx');
    });
    for (const slot of Object.keys(policies)) {
      if (!(BRAIN_SLOTS as readonly string[]).includes(slot)) fail(`brain.policies.${slot}`, `is not a microduck policy slot (slots: ${BRAIN_SLOTS.join(', ')})`);
    }
    if (!policies.walk) fail('brain.policies', 'needs a walk policy, e.g. walk: policies/velstand.onnx');
    if (keyframe === undefined) fail('brain', 'needs keyframe: naming the pose its policies call home (STAND for the Microduck)');
    brain = { type: 'microduck', policies: policies as BrainConfig['policies'] };
  }
  if (firmware && brain) fail('firmware', 'cannot be used with a brain: (both would drive the robot)');
  if (pad?.kind === 'duck' && !brain) fail('controls.pad', 'duck needs a brain: of type microduck');

  const presentation = data.presentation ?? undefined;
  if (presentation !== undefined && (typeof presentation !== 'string' || presentation.trim() === '')) {
    fail('presentation', 'must be a path to a presentation file (scene.json)');
  }
  return {
    title: title.trim(),
    scene,
    files,
    controls: { units, hide: hide as string[], labels, input, ...(pad ? { pad } : {}) },
    initial,
    keyframe,
    camera,
    grid,
    ros,
    python,
    ...(firmware ? { firmware } : {}),
    brain,
    ...(presentation ? { presentation } : {}),
  };
}

function padSettings(raw: unknown, fail: Fail): PadSettings | undefined {
  if (raw === undefined || raw === null) return undefined;
  const isKind = (v: unknown): v is PadSettings['kind'] => (PAD_KINDS as readonly unknown[]).includes(v);
  const kinds = 'must be drive, omni, quad, car, joints or duck';
  if (typeof raw === 'string') return isKind(raw) ? { kind: raw } : fail('controls.pad', kinds);
  if (!isRecord(raw)) return fail('controls.pad', kinds);
  checkKeys(raw, 'controls.pad.', ['type', 'speed'], fail);
  if (!isKind(raw.type)) return fail('controls.pad.type', kinds);
  if (raw.speed === undefined || raw.speed === null) return { kind: raw.type };
  if (raw.type !== 'drive' && raw.type !== 'omni' && raw.type !== 'car') return fail('controls.pad.speed', 'only applies to drive, omni and car pads');
  if (typeof raw.speed !== 'number' || !(raw.speed > 0)) return fail('controls.pad.speed', 'must be a positive number (wheel speed in the actuators\' units)');
  return { kind: raw.type, speed: raw.speed };
}

function checkKeys(obj: Record<string, unknown>, prefix: string, allowed: string[], fail: Fail): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      fail(`${prefix}${key}`, `is not a known setting (expected one of: ${allowed.join(', ')})`);
    }
  }
}

function record<T>(
  raw: unknown,
  path: string,
  fail: Fail,
  item: (value: unknown, path: string) => T,
): Record<string, T> {
  if (raw === undefined || raw === null) return {};
  if (!isRecord(raw)) return fail(path, 'must be a set of name: value pairs');
  const out: Record<string, T> = {};
  for (const [key, value] of Object.entries(raw)) out[key] = item(value, `${path}.${key}`);
  return out;
}

function vec3(v: unknown, path: string, fail: Fail): Vec3 {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    return fail(path, 'must be a list of three numbers, e.g. [0.6, 0.4, 0.5]');
  }
  return [v[0], v[1], v[2]];
}

function vec2(v: unknown, path: string, fail: Fail): [number, number] {
  if (!Array.isArray(v) || v.length !== 2 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    return fail(path, 'must be a list of two numbers (x, y in metres), e.g. [-0.11, -0.11]');
  }
  return [v[0], v[1]];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Names in the front matter that the compiled scene does not have. */
export function validateNames(
  parsed: ParsedExercise,
  names: { joints: string[]; actuators: string[]; servoJoints?: string[]; bodies?: string[]; cameras?: string[]; keyframes?: string[] },
): ExerciseError[] {
  const { manifest, lineOf } = parsed;
  const errors: ExerciseError[] = [];
  for (const joint of Object.keys(manifest.initial)) {
    if (!names.joints.includes(joint)) {
      errors.push(new ExerciseError(
        `initial.${joint} is not a joint in this scene (joints: ${names.joints.join(', ') || 'none'})`,
        lineOf(`initial.${joint}`),
      ));
    }
  }
  for (const actuator of manifest.controls.hide) {
    if (!names.actuators.includes(actuator)) {
      errors.push(new ExerciseError(
        `controls.hide: "${actuator}" is not an actuator in this scene`,
        lineOf('controls.hide'),
      ));
    }
  }
  for (const actuator of Object.keys(manifest.controls.labels)) {
    if (!names.actuators.includes(actuator)) {
      errors.push(new ExerciseError(
        `controls.labels.${actuator} is not an actuator in this scene`,
        lineOf(`controls.labels.${actuator}`),
      ));
    }
  }
  const drivenBy = new Map<string, string>();
  for (const [name, spec] of Object.entries(manifest.ros?.controllers ?? {})) {
    const path = `ros.controllers.${name}`;
    for (const joint of spec.kind === 'trajectory' ? spec.joints : [spec.joint]) {
      let problem: string | null = null;
      if (!names.joints.includes(joint)) problem = `"${joint}" is not a joint in this scene (joints: ${names.joints.join(', ') || 'none'})`;
      else if (drivenBy.has(joint)) problem = `joint "${joint}" is already driven by ${drivenBy.get(joint)}`;
      else if (names.servoJoints && !names.servoJoints.includes(joint)) problem = `joint "${joint}" has no position actuator to drive`;
      if (problem) errors.push(new ExerciseError(`${path}: ${problem}`, lineOf(path)));
      else drivenBy.set(joint, name);
    }
  }
  if (manifest.keyframe !== undefined && names.keyframes && !names.keyframes.includes(manifest.keyframe)) {
    errors.push(new ExerciseError(
      `keyframe: "${manifest.keyframe}" is not a keyframe in this scene (keyframes: ${names.keyframes.join(', ') || 'none'})`,
      lineOf('keyframe'),
    ));
  }
  const { follow, view, inset } = manifest.camera ?? {};
  if (follow !== undefined && names.bodies && !names.bodies.includes(follow)) {
    errors.push(new ExerciseError(
      `camera.follow: "${follow}" is not a body in this scene (bodies: ${names.bodies.join(', ') || 'none'})`,
      lineOf('camera.follow'),
    ));
  }
  for (const [key, camera] of [['view', view], ['inset', inset]] as const) {
    if (camera !== undefined && names.cameras && !names.cameras.includes(camera)) {
      errors.push(new ExerciseError(
        `camera.${key}: "${camera}" is not a camera in this scene (cameras: ${names.cameras.join(', ') || 'none'})`,
        lineOf(`camera.${key}`),
      ));
    }
  }
  return errors;
}
