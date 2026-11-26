/** A joystick you drag; it springs back when let go, like a game stick. x right, y up, each -1..1. */
export class Stick {
  readonly element: HTMLElement;
  private readonly knob: HTMLElement;
  private at = { x: 0, y: 0 };
  private disabled = false;

  constructor(doc: Document, title: string) {
    this.element = doc.createElement('div');
    this.element.className = 'stick';
    this.element.title = title;
    this.knob = doc.createElement('div');
    this.knob.className = 'knob';
    this.element.append(this.knob);
    let dragging = false;
    const follow = (e: MouseEvent) => {
      const r = this.element.getBoundingClientRect();
      const radius = r.width / 2 || 1;
      let x = (e.clientX - (r.left + radius)) / radius;
      let y = -(e.clientY - (r.top + r.height / 2)) / radius;
      const len = Math.hypot(x, y);
      if (len > 1) [x, y] = [x / len, y / len];
      this.move(x, y);
    };
    this.element.addEventListener('pointerdown', (e) => {
      if (this.disabled) return;
      dragging = true;
      (this.element as Partial<HTMLElement>).setPointerCapture?.call(this.element, (e as PointerEvent).pointerId);
      this.element.classList.add('dragging');
      follow(e);
    });
    this.element.addEventListener('pointermove', (e) => { if (dragging) follow(e); });
    const end = () => {
      dragging = false;
      this.element.classList.remove('dragging');
      this.move(0, 0);
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.element.addEventListener(type, end);
  }

  get value(): { x: number; y: number } {
    return this.at;
  }

  /** Off while a program drives the robot: back to the centre, and dragging does nothing. */
  setDisabled(on: boolean): void {
    this.disabled = on;
    if (on) this.move(0, 0);
  }

  private move(x: number, y: number): void {
    this.at = { x: x + 0, y: y + 0 };
    // The knob is 40% of the stick, so 75% of its own size reaches the rim.
    this.knob.style.transform = `translate(${(x * 75).toFixed(1)}%, ${(-y * 75).toFixed(1)}%)`;
  }
}
