import type { Units } from './manifest';

export function toRadians(value: number, units: Units): number {
  return units === 'deg' ? (value * Math.PI) / 180 : value;
}

export function fromRadians(rad: number, units: Units): number {
  return units === 'deg' ? (rad * 180) / Math.PI : rad;
}
