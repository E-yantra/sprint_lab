/**
 * Readouts (under the joint controls): the world pose of every free body (the
 * numbers /sim/<body>/pose carries, with the orientation as roll/pitch/yaw) and
 * every MuJoCo sensor's values. Read-only; refreshed at most 10 times a second
 * so the digits stay readable.
 */
import type { SensorInfo } from '../engine/sim';
import type { Units } from '../exercise/manifest';
import { fromRadians } from '../exercise/units';

export interface ReadoutsContent {
  bodies: string[];
  sensors: SensorInfo[];
  /** Units for the pose angles (the exercise's controls.units). */
  units: Units;
}

/** What the readouts read each refresh (a Sim). */
export interface ReadoutSource {
  getBodyPose(name: string): { position: [number, number, number]; quaternion: [number, number, number, number] };
  getSensors(): Record<string, number[]>;
}

const REFRESH_MS = 100;
const RANGEFINDER = 7;
/** Units of MuJoCo's sensor types (mjtSensor); the values are shown as MuJoCo gives them. */
const SENSOR_UNITS: Record<number, string> = {
  0: 'N', // touch
  1: 'm/s²', // accelerometer
  2: 'm/s', // velocimeter
  3: 'rad/s', // gyro
  4: 'N', // force
  5: 'N·m', // torque
  6: 'T', // magnetometer
  7: 'm', // rangefinder
  26: 'm', // framepos
  31: 'm/s', // framelinvel
  32: 'rad/s', // frameangvel
  33: 'm/s²', // framelinacc
  34: 'rad/s²', // frameangacc
  35: 'm', // subtreecom
  39: 'm', // geomdist
  45: 's', // clock
};

/** Roll, pitch, yaw (rad, ZYX order as in tf2) of a quaternion in MuJoCo order (w, x, y, z). */
export function quatToRpy([w, x, y, z]: readonly [number, number, number, number]): [number, number, number] {
  const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
  const pitch = Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x))));
  const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
  return [roll, pitch, yaw];
}

/** n with `digits` decimals, never "-0.000" for a value that rounds to zero. */
function fixed(n: number, digits: number): string {
  const text = n.toFixed(digits);
  return Number(text) === 0 ? (0).toFixed(digits) : text;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

function headerRow(names: string[]): HTMLTableSectionElement {
  const head = el('thead');
  const row = el('tr');
  for (const name of names) row.append(el('th', { scope: 'col' }, name));
  head.append(row);
  return head;
}

export class Readouts {
  private poseCells: Array<{ body: string; cells: HTMLElement[] }> = [];
  private sensorCells: Array<{ sensor: SensorInfo; cell: HTMLElement }> = [];
  private units: Units = 'deg';
  private last = -Infinity;

  constructor(private readonly root: HTMLElement, private readonly now: () => number = () => performance.now()) {
    root.hidden = true;
  }

  show(c: ReadoutsContent): void {
    this.units = c.units;
    this.poseCells = [];
    this.sensorCells = [];
    this.last = -Infinity;
    this.root.replaceChildren();
    this.root.hidden = c.bodies.length === 0 && c.sensors.length === 0;

    if (c.bodies.length > 0) {
      const angle = c.units === 'deg' ? '°' : 'rad';
      const table = el('table', { class: 'readout-table', 'data-readouts': 'pose' });
      table.append(headerRow(['Body', 'x (m)', 'y (m)', 'z (m)', `roll (${angle})`, `pitch (${angle})`, `yaw (${angle})`]));
      const body = el('tbody');
      for (const name of c.bodies) {
        const row = el('tr', { 'data-body': name, title: `Same numbers as /sim/${name}/pose` });
        row.append(el('th', { scope: 'row' }, name));
        const cells = Array.from({ length: 6 }, () => el('td', {}, '—'));
        row.append(...cells);
        body.append(row);
        this.poseCells.push({ body: name, cells });
      }
      table.append(body);
      this.root.append(el('h2', { class: 'controls-heading' }, 'POSE'), table);
    }

    if (c.sensors.length > 0) {
      const table = el('table', { class: 'readout-table', 'data-readouts': 'sensors' });
      table.append(headerRow(['Sensor', 'Value', 'Unit']));
      const body = el('tbody');
      for (const sensor of c.sensors) {
        const row = el('tr', { 'data-sensor': sensor.name });
        const cell = el('td', { class: 'values' }, '—');
        row.append(el('th', { scope: 'row' }, sensor.name), cell, el('td', { class: 'unit' }, SENSOR_UNITS[sensor.type] ?? ''));
        body.append(row);
        this.sensorCells.push({ sensor, cell });
      }
      table.append(body);
      this.root.append(el('h2', { class: 'controls-heading' }, 'SENSORS'), table);
    }
  }

  /** Read new values from the sim; skipped if the last refresh was under 100 ms ago, unless forced. */
  update(source: ReadoutSource, force = false): void {
    const t = this.now();
    if (!force && t - this.last < REFRESH_MS) return;
    this.last = t;
    const digits = this.units === 'deg' ? 1 : 3;
    for (const { body, cells } of this.poseCells) {
      const { position, quaternion } = source.getBodyPose(body);
      const angles = quatToRpy(quaternion).map((a) => fixed(fromRadians(a, this.units), digits));
      [...position.map((p) => fixed(p, 3)), ...angles].forEach((text, i) => {
        cells[i].textContent = text;
      });
    }
    if (this.sensorCells.length === 0) return;
    const values = source.getSensors();
    for (const { sensor, cell } of this.sensorCells) {
      const v = values[sensor.name] ?? [];
      cell.textContent = sensor.type === RANGEFINDER && v[0] === -1 ? 'no hit' : v.map((n) => fixed(n, 3)).join(', ');
    }
  }
}
