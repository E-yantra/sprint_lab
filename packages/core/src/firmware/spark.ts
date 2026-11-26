/**
 * The Spark's physical side in the simulation: the TB6612FNG + N20
 * motor model driven by the firmware's pins, and the sensors it reads (5 line
 * sensors under the front edge, 2 ST188 obstacle sensors, the HC-SR04).
 * A port of the desktop simulator's platform/sim/robot.py, so a program
 * behaves the same in the browser and on the desktop.
 *
 * The scene must be a Spark arena (playground/robots/spark/arenas/):
 * a free body `spark`, wheel joints `left_wheel`/`right_wheel`, torque
 * motors `left_motor`/`right_motor`, and sites ir1..ir5, obst_left,
 * obst_right and sonar.
 */
import { readName, type MainModule } from '../engine/mujoco';
import type { Sim } from '../engine/sim';
import type { BoardInputs, FirmwareBoard } from './board';
import { BOARD_KIND } from './protocol';

const LINE_SENSOR_Z = 0.021;
/** N m at the wheel. */
const STALL_TORQUE = 0.03;
/** rad/s. */
const NO_LOAD_SPEED = 65;
/** The right motor is 2 % weaker, like real kits: "straight" drifts. */
const MISMATCH = 0.02;
/**
 * ADC counts over white paper and black tape. As on the real ITR20001/T
 * sensors, more reflected light reads higher: white is high, black tape low,
 * and a sensor lifted off the floor (no reflection) reads low like black.
 * Waveshare's TRSensors::readLine() inverts calibrated values so the line
 * reads high (Waveshare Tracker Sensor wiki: 0 = over the black line).
 */
const LINE_WHITE = 940;
const LINE_BLACK = 60;
const IR_RANGE = 0.12;
const SONAR_MAX = 4;
/** Wheel radius (m): the tyre ellipsoid in the arenas' robot model. */
const WHEEL_RADIUS = 0.021;
/** Arduino pins of the TB6612: PWM, IN1, IN2 per side (A = left, B = right). IN2 high = forward. */
const MOTOR_PINS = [{ pwm: 6, in1: 15, in2: 14 }, { pwm: 5, in1: 16, in2: 17 }] as const;

/** An arena description (arena.json, written by the desktop simulator's scene exporter). */
export interface ArenaInfo {
  name?: string;
  description?: string;
  /** Floor size in metres (x, y). */
  floorSize: [number, number];
  /** The floor image the line sensors see (file name next to arena.json), or null for a plain floor. */
  floorImage: string | null;
  /** Reflectance of a plain floor, 0 (black) to 1 (white). */
  floorValue: number;
}

export interface Floor {
  size: [number, number];
  width: number;
  height: number;
  /** Reflectance 0..1; row 0 at +y. */
  pixels: Float32Array;
}

export interface Readings {
  /** Raw ADC values of IR1..IR5 (0..1023, high = white, low = black tape). */
  line: number[];
  obstacle: [boolean, boolean];
  /** Metres, or -1 when nothing is in range. */
  sonar: number;
}

export function parseArena(json: unknown): ArenaInfo {
  const a = json as Partial<ArenaInfo> | null;
  const size = a?.floorSize;
  if (!a || !Array.isArray(size) || size.length !== 2 || !size.every((v) => typeof v === 'number' && v > 0)) {
    throw new Error('arena.json needs floorSize: [x, y] in metres');
  }
  return {
    ...a,
    floorSize: [size[0], size[1]],
    floorImage: typeof a.floorImage === 'string' && a.floorImage ? a.floorImage : null,
    floorValue: typeof a.floorValue === 'number' ? a.floorValue : 0.9,
  };
}

/** The floor's reflectance map from the arena's image (red channel), or a plain floor. */
export async function decodeFloor(arena: ArenaInfo, png: Uint8Array | null): Promise<Floor> {
  if (!png) return { size: arena.floorSize, width: 1, height: 1, pixels: new Float32Array([arena.floorValue]) };
  const bitmap = await createImageBitmap(new Blob([png.slice()], { type: 'image/png' }));
  const { width, height } = bitmap; // read before close(), which zeroes them
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  const rgba = g.getImageData(0, 0, width, height).data;
  const pixels = new Float32Array(width * height);
  for (let i = 0; i < pixels.length; i += 1) pixels[i] = rgba[i * 4] / 255;
  return { size: arena.floorSize, width, height, pixels };
}

/** A small seeded generator (mulberry32): the same program gives the same run. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Spark implements FirmwareBoard {
  readonly kind = BOARD_KIND.spark;
  /** Firmware pin levels (avg over the last ms), or null: motors coast. */
  pins: Float32Array | null = null;
  /** What the motors do now, -1..1 per side (for the panel). */
  readonly duty: [number, number] = [0, 0];
  /**
   * The simulator drives the robot itself (eLSI-Sprint Task 1B, firmware.autodrive): both wheels held
   * at `speed` m/s until `seconds` of simulated time, then braked; the program's motor pins are ignored.
   */
  autodrive: { speed: number; seconds: number } | null = null;
  private readonly body: number;
  private readonly dof: [number, number];
  private readonly act: [number, number];
  private readonly irSites: number[];
  private readonly obstSites: [number, number];
  private readonly sonarSite: number;
  private readonly kernel: Array<[number, number, number]> = [];
  private readonly rayGroups = [1, 0, 0, 0, 0, 0];
  private readonly geomId = new Int32Array(1);
  private random: () => number = Math.random;
  private gain: number[] = [];
  private offset: number[] = [];

  constructor(private readonly mj: MainModule, private readonly sim: Sim, readonly floor: Floor) {
    const m = sim.model;
    const find = (adrs: Int32Array, count: number, name: string, what: string): number => {
      for (let i = 0; i < count; i += 1) if (readName(m, adrs[i]) === name) return i;
      throw new Error(`firmware.board spark: the scene has no ${what} "${name}" (use an arena from robots/spark/arenas/)`);
    };
    const joint = (n: string) => find(m.name_jntadr, m.njnt, n, 'joint');
    const site = (n: string) => find(m.name_siteadr, m.nsite, n, 'site');
    this.body = find(m.name_bodyadr, m.nbody, 'spark', 'body');
    this.dof = [m.jnt_dofadr[joint('left_wheel')], m.jnt_dofadr[joint('right_wheel')]];
    this.act = [find(m.name_actuatoradr, m.nu, 'left_motor', 'actuator'), find(m.name_actuatoradr, m.nu, 'right_motor', 'actuator')];
    this.irSites = [1, 2, 3, 4, 5].map((i) => site(`ir${i}`));
    this.obstSites = [site('obst_left'), site('obst_right')];
    this.sonarSite = site('sonar');
    // One ITR20001 spot (~8 mm radius) as a Gaussian sampling kernel over the floor image.
    const res = floor.size[0] / floor.width;
    const r = 0.008;
    const n = Math.max(1, Math.ceil(r / res));
    let sum = 0;
    for (let dy = -n; dy <= n; dy += 1) {
      for (let dx = -n; dx <= n; dx += 1) {
        const dist = Math.hypot(dx, dy) * res;
        if (dist > r) continue;
        const w = Math.exp(-0.5 * (dist / (r / 2)) ** 2);
        this.kernel.push([dx, dy, w]);
        sum += w;
      }
    }
    for (const k of this.kernel) k[2] /= sum;
    this.seed(1);
  }

  /** Sensor noise and the per-sensor spread (±6 % gain, ±25 counts) for one run. */
  seed(seed: number): void {
    this.random = seededRandom(seed);
    this.gain = Array.from({ length: 5 }, () => 1 + (this.random() * 2 - 1) * 0.06);
    this.offset = Array.from({ length: 5 }, () => (this.random() * 2 - 1) * 25);
  }

  /** TB6612 + N20 motor model (robot.py apply_pins); call before every physics step. */
  applyMotors(): void {
    const { data } = this.sim;
    if (this.autodrive) {
      // Only while a program runs (Build & Run): pins are null before and after, and the world was reset at its start.
      const going = this.pins !== null && this.sim.time < this.autodrive.seconds;
      const target = going ? this.autodrive.speed / WHEEL_RADIUS : 0;
      for (let side = 0; side < 2; side += 1) {
        const omega = data.qvel[this.dof[side]];
        const tau = Math.max(-STALL_TORQUE, Math.min(STALL_TORQUE, 0.004 * (target - omega)));
        data.ctrl[this.act[side]] = tau;
        this.duty[side] = going ? target / NO_LOAD_SPEED : 0;
      }
      return;
    }
    for (let side = 0; side < 2; side += 1) {
      let mode: 'drive' | 'brake' | 'coast' = 'coast';
      let duty = 0;
      if (this.pins) {
        const { pwm, in1, in2 } = MOTOR_PINS[side];
        const level = Math.min(1, Math.max(0, this.pins[pwm]));
        const a = this.pins[in1] > 0.5;
        const b = this.pins[in2] > 0.5;
        if (a === b) mode = a ? 'brake' : 'coast';
        else {
          mode = 'drive';
          duty = b ? level : -level;
        }
      }
      this.duty[side] = duty;
      const omega = data.qvel[this.dof[side]];
      const stall = STALL_TORQUE * (side === 1 ? 1 - MISMATCH : 1);
      let tau = 0;
      if (mode === 'brake') tau = (-stall * omega) / NO_LOAD_SPEED;
      else if (mode === 'drive') tau = stall * (duty - omega / NO_LOAD_SPEED);
      data.ctrl[this.act[side]] = tau;
    }
  }

  /** What the firmware was last handed (inputs()): the run log records these, without drawing new sensor noise. */
  lastReadings: Readings | null = null;

  inputs(): BoardInputs {
    const r = this.read();
    this.lastReadings = r;
    return { adc: [...r.line, 0, 0, 0, 0, 0, 0], obstacleLeft: r.obstacle[0], obstacleRight: r.obstacle[1], sonar: r.sonar, extDrive: 0, extLevel: 0 };
  }

  read(): Readings {
    const obstacle = this.obstSites.map((sid) => {
      const d = this.cone(sid, [-6, 0, 6], [0]);
      return d >= 0 && d < IR_RANGE;
    }) as [boolean, boolean];
    const d = this.cone(this.sonarSite, [-10, -5, 0, 5, 10], [-4, 0, 4]);
    const sonar = d < 0 || d > SONAR_MAX ? -1 : d + this.gauss() * 0.002;
    return { line: this.lineSensors(), obstacle, sonar };
  }

  /** x, y (m) and heading (degrees) of the robot. */
  pose(): { x: number; y: number; yaw: number } {
    const { xpos, xquat } = this.sim.data;
    const b = this.body;
    const [w, x, y, z] = [xquat[b * 4], xquat[b * 4 + 1], xquat[b * 4 + 2], xquat[b * 4 + 3]];
    return { x: xpos[b * 3], y: xpos[b * 3 + 1], yaw: (Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * 180) / Math.PI };
  }

  private gauss(): number {
    return Math.sqrt(-2 * Math.log(1 - this.random())) * Math.cos(2 * Math.PI * this.random());
  }

  private reflectance(x: number, y: number): number {
    const { size, width, height, pixels } = this.floor;
    if (width === 1) return pixels[0];
    const res = size[0] / width;
    const col = (x + size[0] / 2) / res;
    const row = (size[1] / 2 - y) / res;
    if (col < 0 || col >= width || row < 0 || row >= height) return 0; // off the mat
    const c0 = Math.round(col);
    const r0 = Math.round(row);
    let acc = 0;
    for (const [dx, dy, w] of this.kernel) {
      const c = Math.min(width - 1, Math.max(0, c0 + dx));
      const r = Math.min(height - 1, Math.max(0, r0 + dy));
      acc += pixels[r * width + c] * w;
    }
    return acc;
  }

  private lineSensors(): number[] {
    const p = this.sim.data.site_xpos;
    return this.irSites.map((sid, i) => {
      const refl = this.reflectance(p[sid * 3], p[sid * 3 + 1]);
      // Lifted off the floor, the sensor sees less light: it reads dark (low).
      const fall = Math.exp(-Math.max(0, Math.max(p[sid * 3 + 2], 0) - LINE_SENSOR_Z) / 0.008);
      const v = (LINE_BLACK + (LINE_WHITE - LINE_BLACK) * refl * fall) * this.gain[i] + this.offset[i] + this.gauss() * 4;
      return Math.min(1023, Math.max(0, Math.round(v)));
    });
  }

  /** Nearest hit of a fan of rays from a site (azimuth/elevation in degrees, site frame), or -1. */
  private cone(sid: number, azimuths: number[], elevations: number[]): number {
    const { site_xpos: p, site_xmat: x } = this.sim.data;
    const origin = [p[sid * 3], p[sid * 3 + 1], p[sid * 3 + 2]];
    let best = -1;
    for (const az of azimuths) {
      for (const el of elevations) {
        const a = (az * Math.PI) / 180;
        const e = (el * Math.PI) / 180;
        const l = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)];
        const o = sid * 9;
        const dir = [0, 1, 2].map((r) => x[o + r * 3] * l[0] + x[o + r * 3 + 1] * l[1] + x[o + r * 3 + 2] * l[2]);
        const d = this.mj.mj_ray(this.sim.model, this.sim.data, origin, dir, this.rayGroups, true, this.body, this.geomId, null);
        if (d >= 0 && (best < 0 || d < best)) best = d;
      }
    }
    return best;
  }
}
