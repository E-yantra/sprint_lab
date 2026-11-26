// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { LabelKind } from '../../../src/render/overlay';
import { ViewControls, type OverlayChoice, type ViewChoice } from '../../../src/ui/view-controls';

let host: HTMLElement;
let onView: Mock<(choice: ViewChoice) => void>;
let onInset: Mock<(index: number | null) => void>;
let onOverlays: Mock<(choices: OverlayChoice[]) => void>;
let onLabels: Mock<(kind: LabelKind) => void>;
let controls: ViewControls;

beforeEach(() => {
  document.body.innerHTML = '<div id="view-host"><canvas></canvas></div>';
  host = document.getElementById('view-host')!;
  onView = vi.fn<(choice: ViewChoice) => void>();
  onInset = vi.fn<(index: number | null) => void>();
  onOverlays = vi.fn<(choices: OverlayChoice[]) => void>();
  onLabels = vi.fn<(kind: LabelKind) => void>();
  controls = new ViewControls(host, { onView, onInset, onOverlays, onLabels });
});

const viewSelect = () => host.querySelector<HTMLSelectElement>('select[data-view]')!;
const insetSelect = () => host.querySelector<HTMLSelectElement>('select[data-inset]')!;
const overlayMenu = () => host.querySelector<HTMLDetailsElement>('details[data-overlays]')!;
const labelSelect = () => overlayMenu().querySelector<HTMLSelectElement>('select[data-labels]')!;
const overlayBoxes = () => Array.from(overlayMenu().querySelectorAll<HTMLInputElement>('input[type=checkbox]'));
const tick = (value: string) => overlayBoxes().find((b) => b.value === value)!.click();
const options = (select: HTMLSelectElement) => Array.from(select.options).map((o) => o.textContent);
const pick = (select: HTMLSelectElement, value: string) => {
  select.value = value;
  select.dispatchEvent(new Event('change'));
};

describe('ViewControls', () => {
  it('offers the orbit camera, following each body and looking through each camera', () => {
    controls.show({ follows: ['drone'], cameras: ['overhead', 'belly'], initial: {} });
    expect(options(viewSelect())).toEqual(['Orbit camera', 'Follow drone', 'Camera: overhead', 'Camera: belly']);
    expect(options(insetSelect())).toEqual(['No inset', 'Inset: overhead', 'Inset: belly']);
    expect(insetSelect().hidden).toBe(false);
  });

  it('hides the view and inset pickers when there is nothing to pick; the overlays stay on offer', () => {
    controls.show({ follows: ['cube'], cameras: [], initial: {} });
    expect(insetSelect().hidden).toBe(true);
    expect(viewSelect().hidden).toBe(false);
    controls.show({ follows: [], cameras: [], initial: {} });
    expect(viewSelect().hidden).toBe(true);
    expect(controls.element.hidden).toBe(false);
    expect(overlayMenu().hidden).toBe(false);
  });

  it('reports the picked view and inset', () => {
    controls.show({ follows: ['drone'], cameras: ['overhead', 'belly'], initial: {} });
    onView.mockClear();
    onInset.mockClear();
    pick(viewSelect(), 'follow:drone');
    pick(viewSelect(), 'camera:1');
    pick(viewSelect(), 'orbit');
    expect(onView.mock.calls.map((c) => c[0])).toEqual([
      { kind: 'follow', body: 'drone' }, { kind: 'camera', index: 1 }, { kind: 'orbit' },
    ]);
    pick(insetSelect(), '0');
    pick(insetSelect(), '');
    expect(onInset.mock.calls.map((c) => c[0])).toEqual([0, null]);
  });

  it('starts from the exercise settings and reports them once', () => {
    controls.show({ follows: [], cameras: ['overhead', 'belly'], initial: { follow: 'drone', view: 'belly', inset: 'overhead' } });
    // A follow body that is not free (e.g. a link) is still offered when the exercise names it.
    expect(options(viewSelect())).toContain('Follow drone');
    expect(viewSelect().value).toBe('camera:1');
    expect(insetSelect().value).toBe('0');
    expect(onView).toHaveBeenLastCalledWith({ kind: 'camera', index: 1 });
    expect(onInset).toHaveBeenLastCalledWith(0);
  });

  it('follows the named body when no camera view is set', () => {
    controls.show({ follows: ['drone'], cameras: [], initial: { follow: 'drone' } });
    expect(viewSelect().value).toBe('follow:drone');
    expect(onView).toHaveBeenLastCalledWith({ kind: 'follow', body: 'drone' });
  });

  it('offers MuJoCo\'s overlays in groups, all off, and its labels, none picked', () => {
    controls.show({ follows: [], cameras: [], initial: {} });
    const groups = Array.from(overlayMenu().querySelectorAll('fieldset')).map((f) => [
      f.querySelector('legend')!.textContent,
      Array.from(f.querySelectorAll('label')).map((l) => l.textContent),
    ]);
    expect(groups).toEqual([
      ['Frames', ['Body frames', 'Site frames', 'Geom frames', 'Camera frames', 'Light frames', 'Contact frames', 'World frame']],
      ['Contacts', ['Contact points', 'Contact forces', 'Forces split into normal and friction', 'Constraint islands']],
      ['Mass and inertia', ['Centres of mass', 'Inertia boxes', 'Inertia boxes sized by mass', 'Body skeleton', 'Body bounding boxes', 'Mesh bounding boxes']],
      ['Joints and actuators', ['Joint axes', 'Actuators', 'Actuator activation', 'Equality constraints']],
      ['Sensors and scene', ['Cameras', 'Lights', 'Rangefinder rays', 'Include fixed bodies']],
      ['Robot', ['See-through robot', 'Collision shapes', 'Convex hulls']],
      ['Labels', []],
    ]);
    expect(overlayBoxes().every((b) => !b.checked)).toBe(true);
    expect(options(labelSelect())).toEqual([
      'None', 'Body names', 'Joint names', 'Geom names', 'Site names', 'Camera names', 'Light names', 'Actuator names',
      'Equality constraints', 'Contact points (geom pairs)', 'Contact forces (values)', 'Island numbers',
    ]);
    expect(labelSelect().value).toBe('none');
    expect(overlayMenu().querySelector('summary')!.textContent).toBe('Overlays');
    expect(onOverlays).not.toHaveBeenCalled();
  });

  it('reports the ticked overlays and counts them on the menu', () => {
    controls.show({ follows: [], cameras: [], initial: {} });
    tick('contacts');
    tick('seeThrough');
    expect(onOverlays).toHaveBeenLastCalledWith(['contacts', 'seeThrough']);
    expect(overlayMenu().querySelector('summary')!.textContent).toBe('Overlays (2)');
    pick(labelSelect(), 'bodies');
    expect(onLabels).toHaveBeenLastCalledWith('bodies');
    expect(controls.labels).toBe('bodies');
    expect(overlayMenu().querySelector('summary')!.textContent).toBe('Overlays (3)');
    pick(labelSelect(), 'none');
    tick('contacts');
    tick('seeThrough');
    expect(onOverlays).toHaveBeenLastCalledWith([]);
    expect(overlayMenu().querySelector('summary')!.textContent).toBe('Overlays');
    expect(controls.overlays).toEqual([]);
  });

  it('keeps the ticked overlays when the next exercise opens', () => {
    controls.show({ follows: [], cameras: [], initial: {} });
    tick('bodyFrames');
    pick(labelSelect(), 'joints');
    controls.show({ follows: ['duck'], cameras: ['head'], initial: {} });
    expect(controls.overlays).toEqual(['bodyFrames']);
    expect(overlayBoxes().find((b) => b.value === 'bodyFrames')!.checked).toBe(true);
    expect(controls.labels).toBe('joints');
  });

  it('frames the inset with its camera name, or hides the frame', () => {
    const frame = () => host.querySelector<HTMLElement>('.inset-frame')!;
    controls.placeInset({ left: 10, top: 20, width: 300, height: 225 }, 'overhead');
    expect(frame().hidden).toBe(false);
    expect([frame().style.left, frame().style.top, frame().style.width, frame().style.height]).toEqual(['10px', '20px', '300px', '225px']);
    expect(frame().textContent).toBe('overhead');
    controls.placeInset(null);
    expect(frame().hidden).toBe(true);
  });
});

describe('presentation view', () => {
  const box = () => host.querySelector<HTMLInputElement>('input[value="presentation"]')!;
  const show = (presentation?: boolean) => controls.show({ follows: [], cameras: [], initial: {}, ...(presentation === undefined ? {} : { presentation }) });

  it('is offered only by scenes that have one', () => {
    show();
    expect(box()).toBeNull();
    show(true);
    expect(box()).not.toBeNull();
    show(false);
    expect(box()).toBeNull();
  });

  it('reports the ticked box like any overlay', () => {
    show(true);
    box().click();
    expect(onOverlays).toHaveBeenLastCalledWith(['presentation']);
  });
});
