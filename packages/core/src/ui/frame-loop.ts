/**
 * The animation loop (physics + rendering). It runs on requestAnimationFrame
 * of whichever window shows the 3D view: browsers pause animation frames in
 * minimized windows, so a popped-out 3D view must drive its own frames.
 */
export class FrameLoop {
  private handle = 0;
  private last: number;

  constructor(private win: Window, private readonly tick: (dtSeconds: number) => void, private readonly now: () => number = () => performance.now()) {
    this.last = now();
    this.schedule();
  }

  setWindow(win: Window): void {
    try {
      this.win.cancelAnimationFrame(this.handle);
    } catch {
      // The old window may already be gone.
    }
    this.win = win;
    this.schedule();
  }

  private schedule(): void {
    this.handle = this.win.requestAnimationFrame(() => {
      const t = this.now();
      const dt = (t - this.last) / 1000;
      this.last = t;
      try {
        this.tick(dt);
      } finally {
        this.schedule();
      }
    });
  }
}
