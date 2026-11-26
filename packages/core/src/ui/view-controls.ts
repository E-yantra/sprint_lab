/**
 * View toolbar over the 3D view: orbit freely, keep a body centred (follow),
 * or look through one of the scene's MuJoCo cameras; plus a corner inset
 * showing a camera's feed, outlined and labelled by a frame drawn here; plus
 * MuJoCo's visual overlays (frames, contacts, ...), all off until ticked.
 */
import type { Rect } from '../render/cameras';
import type { LabelKind, OverlayLayer } from '../render/overlay';

/** An overlay MuJoCo computes, or a change to how the robot itself is drawn. */
export type OverlayChoice = OverlayLayer | 'seeThrough' | 'collision' | 'hulls' | 'presentation';

const OVERLAY_GROUPS: Array<[string, Array<[OverlayChoice, string]>]> = [
  ['Frames', [
    ['bodyFrames', 'Body frames'], ['siteFrames', 'Site frames'], ['geomFrames', 'Geom frames'], ['cameraFrames', 'Camera frames'],
    ['lightFrames', 'Light frames'], ['contactFrames', 'Contact frames'], ['worldFrame', 'World frame'],
  ]],
  ['Contacts', [
    ['contacts', 'Contact points'], ['forces', 'Contact forces'], ['splitForces', 'Forces split into normal and friction'],
    ['islands', 'Constraint islands'],
  ]],
  ['Mass and inertia', [
    ['com', 'Centres of mass'], ['inertia', 'Inertia boxes'], ['scaledInertia', 'Inertia boxes sized by mass'],
    ['skeleton', 'Body skeleton'], ['bodyBounds', 'Body bounding boxes'], ['meshBounds', 'Mesh bounding boxes'],
  ]],
  ['Joints and actuators', [
    ['joints', 'Joint axes'], ['actuators', 'Actuators'], ['activation', 'Actuator activation'], ['equality', 'Equality constraints'],
  ]],
  ['Sensors and scene', [
    ['cameras', 'Cameras'], ['lights', 'Lights'], ['rangefinders', 'Rangefinder rays'], ['fixedBodies', 'Include fixed bodies'],
  ]],
  ['Robot', [['seeThrough', 'See-through robot'], ['collision', 'Collision shapes'], ['hulls', 'Convex hulls']]],
  /** Shown only for scenes with a presentation look (manifest `presentation`). */
  ['Presentation', [['presentation', 'Presentation view']]],
];

const LABEL_NAMES: Array<[LabelKind, string]> = [
  ['none', 'None'], ['bodies', 'Body names'], ['joints', 'Joint names'], ['geoms', 'Geom names'], ['sites', 'Site names'],
  ['cameras', 'Camera names'], ['lights', 'Light names'], ['actuators', 'Actuator names'], ['equality', 'Equality constraints'],
  ['contactPoints', 'Contact points (geom pairs)'], ['contactForces', 'Contact forces (values)'], ['islands', 'Island numbers'],
];

export type ViewChoice = { kind: 'orbit' } | { kind: 'follow'; body: string } | { kind: 'camera'; index: number };

export interface ViewOptions {
  /** Bodies offered for follow (the free bodies). */
  follows: string[];
  /** The scene's MuJoCo cameras, by id. */
  cameras: string[];
  /** From the exercise's camera settings (names already checked against the scene). */
  initial: { follow?: string; view?: string; inset?: string };
  /** The scene has a presentation look to offer. */
  presentation?: boolean;
}

export interface ViewHandlers {
  onView(choice: ViewChoice): void;
  onInset(index: number | null): void;
  /** The ticked overlays, in menu order. */
  onOverlays(choices: OverlayChoice[]): void;
  /** The labels picked (MuJoCo writes one kind at a time). */
  onLabels(kind: LabelKind): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

function parseView(value: string): ViewChoice {
  if (value.startsWith('follow:')) return { kind: 'follow', body: value.slice('follow:'.length) };
  if (value.startsWith('camera:')) return { kind: 'camera', index: Number(value.slice('camera:'.length)) };
  return { kind: 'orbit' };
}

export class ViewControls {
  readonly element = el('div', { class: 'view-controls' });
  private readonly viewSelect = el('select', { 'data-view': '', 'aria-label': 'View' });
  private readonly insetSelect = el('select', { 'data-inset': '', 'aria-label': 'Camera inset' });
  private readonly frame = el('div', { class: 'inset-frame', 'aria-hidden': 'true' });
  private readonly overlayMenu = el('details', { class: 'overlay-menu', 'data-overlays': '' });
  private readonly overlaySummary = el('summary', {}, 'Overlays');
  private readonly overlayBoxes = OVERLAY_GROUPS.flatMap(([, items]) => items.map(([value]) => el('input', { type: 'checkbox', value })));
  private readonly labelSelect = el('select', { 'data-labels': '', 'aria-label': 'Labels' });
  private presentationGroup: HTMLFieldSetElement | null = null;
  private overlayList: HTMLElement | null = null;

  constructor(host: HTMLElement, private readonly handlers: ViewHandlers) {
    this.viewSelect.addEventListener('change', () => handlers.onView(parseView(this.viewSelect.value)));
    this.insetSelect.addEventListener('change', () => {
      handlers.onInset(this.insetSelect.value === '' ? null : Number(this.insetSelect.value));
    });
    const list = el('div', { class: 'overlay-list' });
    this.overlayList = list;
    let box = 0;
    for (const [heading, items] of OVERLAY_GROUPS) {
      const group = el('fieldset');
      group.append(el('legend', {}, heading));
      for (const [, label] of items) {
        const input = this.overlayBoxes[box];
        box += 1;
        input.addEventListener('change', () => this.overlaysChanged());
        const row = el('label');
        row.append(input, label);
        group.append(row);
      }
      // The Presentation group joins the menu only for scenes that have a look (see show).
      if (heading === 'Presentation') this.presentationGroup = group;
      else list.append(group);
    }
    this.labelSelect.append(...LABEL_NAMES.map(([value, name]) => el('option', { value }, name)));
    this.labelSelect.addEventListener('change', () => {
      this.countOverlays();
      handlers.onLabels(this.labels);
    });
    const labels = el('fieldset');
    labels.append(el('legend', {}, 'Labels'), this.labelSelect);
    list.append(labels);
    this.overlayMenu.append(this.overlaySummary, list);
    // Fit the open menu in the view: two columns when it is wide enough, scrolling within its height.
    this.overlayMenu.addEventListener('toggle', () => {
      if (!this.overlayMenu.open) return;
      list.classList.toggle('wide', host.clientWidth >= 560);
      const view = host.getBoundingClientRect();
      const menuLeft = this.overlayMenu.getBoundingClientRect().left;
      list.style.left = '0px';
      list.style.maxWidth = `${view.width - 16}px`;
      // Opened near the view's right edge, the list shifts left to fit.
      const left = Math.max(view.left + 8, Math.min(menuLeft, view.right - 8 - list.offsetWidth));
      list.style.left = `${left - menuLeft}px`;
      list.style.maxHeight = `${Math.max(160, view.bottom - list.getBoundingClientRect().top - 12)}px`;
    });
    this.element.append(this.viewSelect, this.insetSelect, this.overlayMenu);
    this.frame.hidden = true;
    host.append(this.element, this.frame);
  }

  /** New scene: rebuild the choices and apply the exercise's starting view and inset. */
  show(o: ViewOptions): void {
    const follows = o.initial.follow && !o.follows.includes(o.initial.follow) ? [o.initial.follow, ...o.follows] : o.follows;
    this.viewSelect.replaceChildren(
      el('option', { value: 'orbit' }, 'Orbit camera'),
      ...follows.map((body) => el('option', { value: `follow:${body}` }, `Follow ${body}`)),
      ...o.cameras.map((name, i) => el('option', { value: `camera:${i}` }, `Camera: ${name}`)),
    );
    this.insetSelect.replaceChildren(
      el('option', { value: '' }, 'No inset'),
      ...o.cameras.map((name, i) => el('option', { value: String(i) }, `Inset: ${name}`)),
    );
    this.insetSelect.hidden = o.cameras.length === 0;
    if (this.presentationGroup && this.overlayList) {
      if (o.presentation) this.overlayList.append(this.presentationGroup);
      else this.presentationGroup.remove();
    }
    this.viewSelect.hidden = follows.length === 0 && o.cameras.length === 0;

    const view = o.initial.view === undefined ? -1 : o.cameras.indexOf(o.initial.view);
    if (view >= 0) this.viewSelect.value = `camera:${view}`;
    else if (o.initial.follow) this.viewSelect.value = `follow:${o.initial.follow}`;
    else this.viewSelect.value = 'orbit';
    const inset = o.initial.inset === undefined ? -1 : o.cameras.indexOf(o.initial.inset);
    this.insetSelect.value = inset >= 0 ? String(inset) : '';
    this.handlers.onView(parseView(this.viewSelect.value));
    this.handlers.onInset(inset >= 0 ? inset : null);
  }

  /** The ticked overlays, in menu order; they stay ticked from one exercise to the next. */
  get overlays(): OverlayChoice[] {
    return this.overlayBoxes.filter((b) => b.checked).map((b) => b.value as OverlayChoice);
  }

  /** The labels picked; they stay picked from one exercise to the next. */
  get labels(): LabelKind {
    return this.labelSelect.value as LabelKind;
  }

  private overlaysChanged(): void {
    this.countOverlays();
    this.handlers.onOverlays(this.overlays);
  }

  private countOverlays(): void {
    const n = this.overlays.length + (this.labels === 'none' ? 0 : 1);
    this.overlaySummary.textContent = n ? `Overlays (${n})` : 'Overlays';
  }

  /** Outline the inset (CSS pixels within the view) and label it, or hide the outline. */
  placeInset(rect: Rect | null, label = ''): void {
    this.frame.hidden = rect === null;
    if (!rect) return;
    Object.assign(this.frame.style, {
      left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
    });
    this.frame.replaceChildren(el('span', { class: 'inset-label' }, label));
  }
}
