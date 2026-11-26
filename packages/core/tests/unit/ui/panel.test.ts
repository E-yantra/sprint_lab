// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { ActuatorInfo } from '../../../src/engine/sim';
import { formatAngle, Panel, type PanelContent } from '../../../src/ui/panel';

const ACTUATORS: ActuatorInfo[] = [
  { name: 'shoulder_pan', joint: 'shoulder_pan', ctrlMin: -0.8, ctrlMax: 0.8 },
  { name: 'gripper', joint: 'gripper', ctrlMin: 0, ctrlMax: 1.5 },
];

const content = (over: Partial<PanelContent> = {}): PanelContent => ({
  actuators: ACTUATORS,
  units: 'deg',
  hide: [],
  labels: {},
  ctrl: { shoulder_pan: 0.5, gripper: 0 },
  input: 'both',
  ...over,
});

let root: HTMLElement;
let handlers: { onCtrl: Mock<(name: string, rad: number) => void>; onReset: Mock<() => void>; onPauseToggle: Mock<() => void> };
let panel: Panel;

beforeEach(() => {
  document.body.innerHTML = '<aside id="panel"></aside>';
  root = document.getElementById('panel')!;
  handlers = {
    onCtrl: vi.fn<(name: string, rad: number) => void>(),
    onReset: vi.fn<() => void>(),
    onPauseToggle: vi.fn<() => void>(),
  };
  panel = new Panel(root, handlers);
});

const slider = (name: string) => root.querySelector<HTMLInputElement>(`input[data-actuator="${name}"]`)!;
const box = (name: string) => root.querySelector<HTMLInputElement>(`input[data-angle="${name}"]`)!;
const commit = (name: string, value: string) => {
  box(name).value = value;
  box(name).dispatchEvent(new Event('change'));
};

describe('Panel', () => {


  it('builds one slider per actuator with its range and value in degrees', () => {
    panel.show(content());
    expect(root.querySelectorAll('input[data-actuator]')).toHaveLength(2);
    expect(Number(slider('shoulder_pan').min)).toBeCloseTo(-45.84, 1);
    expect(Number(slider('shoulder_pan').max)).toBeCloseTo(45.84, 1);
    expect(Number(slider('shoulder_pan').value)).toBeCloseTo(28.65, 1);
  });

  it('applies labels and hides actuators', () => {
    panel.show(content({ labels: { shoulder_pan: 'Base (pan)' }, hide: ['gripper'] }));
    expect(root.querySelectorAll('input[data-actuator]')).toHaveLength(1);
    expect(root.querySelector('label')!.textContent).toBe('Base (pan)');
  });

  it('sends slider moves to onCtrl in radians', () => {
    panel.show(content());
    slider('shoulder_pan').value = '45';
    slider('shoulder_pan').dispatchEvent(new Event('input'));
    expect(handlers.onCtrl).toHaveBeenCalledWith('shoulder_pan', expect.closeTo(Math.PI / 4, 3));
  });

  it('shows live joint readouts', () => {
    panel.show(content());
    panel.setJoints({ shoulder_pan: 0.5, gripper: 0 });
    expect(root.querySelector('[data-readout="shoulder_pan"]')!.textContent).toBe('28.6°');
  });

  it('uses radians when the exercise asks for them', () => {
    panel.show(content({ units: 'rad' }));
    panel.setJoints({ shoulder_pan: 0.5 });
    expect(root.querySelector('[data-readout="shoulder_pan"]')!.textContent).toBe('0.500 rad');
    expect(Number(slider('shoulder_pan').max)).toBeCloseTo(0.8);
  });

  it('moves sliders when ctrl changes from outside (Reset)', () => {
    panel.show(content());
    panel.setCtrl({ shoulder_pan: 0, gripper: 1 });
    expect(Number(slider('shoulder_pan').value)).toBeCloseTo(0);
    expect(Number(slider('gripper').value)).toBeCloseTo(57.3, 1);
  });

  it('says so when the scene has nothing to control', () => {
    panel.show(content({ actuators: [] }));
    expect(root.textContent).toContain('This scene has no actuators to control.');
  });

  it('wires Reset and Pause, and relabels Pause while paused', () => {
    panel.show(content());
    root.querySelector<HTMLButtonElement>('#reset')!.click();
    root.querySelector<HTMLButtonElement>('#pause')!.click();
    expect(handlers.onReset).toHaveBeenCalledOnce();
    expect(handlers.onPauseToggle).toHaveBeenCalledOnce();
    panel.setPaused(true);
    expect(root.querySelector('#pause')!.textContent).toBe('Resume');
    expect(root.querySelector('#reset')!.textContent).toBe('Restart');
  });

  it('rebuilds cleanly when a new exercise is shown', () => {
    panel.show(content());
    panel.show(content({ actuators: [ACTUATORS[1]] }));
    expect(root.querySelectorAll('input[data-actuator]')).toHaveLength(1);
  });

  it('becomes a read-only readout while Python drives the arm, and stays so across exercises', () => {
    panel.show(content());
    panel.setDriven(true);
    const inputs = [...root.querySelectorAll<HTMLInputElement>('input')];
    expect(inputs.length).toBeGreaterThan(0);
    expect(inputs.every((i) => i.disabled)).toBe(true);
    expect([...root.querySelectorAll<HTMLButtonElement>('.sliders button')].every((b) => b.disabled)).toBe(true);
    expect(root.querySelector<HTMLElement>('.driven-note')!.hidden).toBe(false);
    expect(root.querySelector('.driven-note')!.textContent).toBe('Python is driving the robot');
    panel.show(content());
    expect([...root.querySelectorAll<HTMLInputElement>('input')].every((i) => i.disabled)).toBe(true);
    panel.setDriven(false);
    expect([...root.querySelectorAll<HTMLInputElement>('input')].some((i) => i.disabled)).toBe(false);
    expect(root.querySelector<HTMLElement>('.driven-note')!.hidden).toBe(true);
  });
});

describe('Panel angle boxes', () => {
  it('shows a number box per actuator with the commanded angle and the joint range', () => {
    panel.show(content());
    expect(root.querySelectorAll('input[data-angle]')).toHaveLength(2);
    expect(box('shoulder_pan').type).toBe('number');
    expect(box('shoulder_pan').value).toBe('28.6');
    expect(Number(box('shoulder_pan').min)).toBeCloseTo(-45.84, 1);
    expect(Number(box('shoulder_pan').max)).toBeCloseTo(45.84, 1);
    expect(box('shoulder_pan').step).toBe('0.1');
  });

  it('moves the joint to a typed angle (sent in radians) and moves the slider to match', () => {
    panel.show(content());
    commit('shoulder_pan', '30');
    expect(handlers.onCtrl).toHaveBeenLastCalledWith('shoulder_pan', expect.closeTo(Math.PI / 6, 6));
    expect(Number(slider('shoulder_pan').value)).toBeCloseTo(30);
    expect(box('shoulder_pan').value).toBe('30.0');
  });

  it('clamps an out-of-range angle to the joint limit and shows the value actually used', () => {
    panel.show(content());
    commit('shoulder_pan', '999');
    expect(handlers.onCtrl).toHaveBeenLastCalledWith('shoulder_pan', 0.8);
    expect(box('shoulder_pan').value).toBe('45.8');
  });

  it('reverts empty or non-numeric input without moving the joint', () => {
    panel.show(content());
    commit('shoulder_pan', '');
    commit('shoulder_pan', 'abc');
    expect(handlers.onCtrl).not.toHaveBeenCalled();
    expect(box('shoulder_pan').value).toBe('28.6');
  });

  it('updates the box while the slider is dragged', () => {
    panel.show(content());
    slider('shoulder_pan').value = '-20';
    slider('shoulder_pan').dispatchEvent(new Event('input'));
    expect(box('shoulder_pan').value).toBe('-20.0');
  });

  it('moves the boxes back on Reset', () => {
    panel.show(content());
    commit('shoulder_pan', '30');
    panel.setCtrl({ shoulder_pan: 0, gripper: 1 });
    expect(box('shoulder_pan').value).toBe('0.0');
    expect(box('gripper').value).toBe('57.3');
  });

  it('uses radians with 0.01 steps when the exercise asks for them', () => {
    panel.show(content({ units: 'rad' }));
    expect(box('shoulder_pan').value).toBe('0.500');
    expect(box('shoulder_pan').step).toBe('0.01');
    commit('shoulder_pan', '0.25');
    expect(handlers.onCtrl).toHaveBeenLastCalledWith('shoulder_pan', 0.25);
  });

  it('input: boxes shows only the boxes', () => {
    panel.show(content({ input: 'boxes' }));
    expect(root.querySelectorAll('input[data-actuator]')).toHaveLength(0);
    expect(root.querySelectorAll('input[data-angle]')).toHaveLength(2);
  });

  it('input: sliders shows only the sliders, with their value label', () => {
    panel.show(content({ input: 'sliders' }));
    expect(root.querySelectorAll('input[data-angle]')).toHaveLength(0);
    expect(root.querySelectorAll('input[data-actuator]')).toHaveLength(2);
    expect(root.querySelector('[data-value="shoulder_pan"]')!.textContent).toBe('28.6°');
  });

  it('labels each box for screen readers', () => {
    panel.show(content({ labels: { shoulder_pan: 'Base (pan)' } }));
    expect(box('shoulder_pan').getAttribute('aria-label')).toBe('Base (pan) angle in degrees');
  });
});

describe('Panel step sliders', () => {
  const step = (name: string, dir: 'minus' | 'plus') => root.querySelector<HTMLButtonElement>(`button[data-step="${dir}"][data-for="${name}"]`)!;
  const DEG = Math.PI / 180;

  it('puts each control on one line: label, −, slider, +, angle box, readout', () => {
    panel.show(content());
    const row = slider('shoulder_pan').closest('.slider-row')!;
    expect([...row.children].map((c) => c.className || c.tagName.toLowerCase()))
      .toEqual(['label', 'step', 'input', 'step', 'angle-field', 'readout']);
  });

  it('− and + move one step (a round 1% of the range), within the joint limits', () => {
    panel.show(content());
    step('shoulder_pan', 'plus').click();
    expect(handlers.onCtrl).toHaveBeenLastCalledWith('shoulder_pan', expect.closeTo(0.5 + DEG, 6));
    expect(box('shoulder_pan').value).toBe('29.6');
    panel.setCtrl({ shoulder_pan: -0.8, gripper: 0 });
    step('shoulder_pan', 'minus').click();
    expect(handlers.onCtrl).toHaveBeenLastCalledWith('shoulder_pan', -0.8);
    expect(step('shoulder_pan', 'plus').title).toBe('+1°');
  });

  it('the mouse wheel over a slider nudges it a step', () => {
    panel.show(content());
    const e = new WheelEvent('wheel', { deltaY: -100, cancelable: true });
    slider('shoulder_pan').dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(handlers.onCtrl).toHaveBeenLastCalledWith('shoulder_pan', expect.closeTo(0.5 + DEG, 6));
    slider('shoulder_pan').dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }));
    expect(handlers.onCtrl).toHaveBeenLastCalledWith('shoulder_pan', expect.closeTo(0.5, 6));
  });

  it('double-clicking a slider puts it back where the exercise started it', () => {
    panel.show(content());
    commit('shoulder_pan', '-10');
    slider('shoulder_pan').dispatchEvent(new MouseEvent('dblclick'));
    expect(handlers.onCtrl).toHaveBeenLastCalledWith('shoulder_pan', 0.5);
    expect(box('shoulder_pan').value).toBe('28.6');
  });

  it('nudges a joint from the keyboard, within its limits, and not while Python drives', () => {
    panel.show(content({ keys: { shoulder_pan: 'Q/A' } }));
    expect(slider('shoulder_pan').closest('.slider-row')!.querySelector('.key-hint')!.textContent).toBe('Q/A');
    panel.nudge('shoulder_pan', 0.1);
    expect(handlers.onCtrl).toHaveBeenLastCalledWith('shoulder_pan', expect.closeTo(0.6, 6));
    expect(Number(slider('shoulder_pan').value)).toBeCloseTo(0.6 / DEG, 3);
    panel.nudge('shoulder_pan', 5);
    expect(handlers.onCtrl).toHaveBeenLastCalledWith('shoulder_pan', 0.8);
    handlers.onCtrl.mockClear();
    panel.setDriven(true);
    panel.nudge('shoulder_pan', -0.1);
    expect(handlers.onCtrl).not.toHaveBeenCalled();
  });

  it('holds a pad above the sliders', () => {
    panel.show(content());
    const pad = document.createElement('div');
    pad.className = 'pad';
    panel.setPad(pad);
    expect(root.querySelector('.pad')!.compareDocumentPosition(root.querySelector('.sliders')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    panel.setPad(null);
    expect(root.querySelector('.pad')).toBeNull();
  });
});

describe('formatAngle', () => {
  it('formats degrees and radians', () => {
    expect(formatAngle(Math.PI, 'deg')).toBe('180.0°');
    expect(formatAngle(1, 'rad')).toBe('1.000 rad');
  });
});
