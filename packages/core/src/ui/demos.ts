/**
 * Built-in animated demos for exercise instructions. An exercise asks for one with a fenced
 * code block whose language is `demo` and whose text is the demo's name:
 *
 *     ```demo
 *     pwm
 *     ```
 *
 * The Markdown renderer turns only the names in DEMO_NAMES into a placeholder
 * (<div class="sim-demo" data-demo="pwm">); mountDemos() fills each with this module's code.
 * Exercises cannot bring scripts of their own: they can only pick one of these.
 *
 *   pwm         duty cycle: the square wave, its average, an LED and a wheel
 *   adc         sampling, quantisation and encoding of an analog signal (resolution selectable)
 *   sar         a successive-approximation ADC deciding its bits one by one (4 or 8 bits)
 *   weighted    five line sensors and the weighted average that says where the line is
 *   controller  the closed loop of a line follower: setpoint, error, PID, motors, robot, sensors
 *   tlc1543     one TLC1543 transfer, clock by clock (CS, ADDRESS, CLOCK, DATA OUT)
 *   ultrasonic  HC-SR04: trigger, 40 kHz burst, echo, distance = time x speed of sound / 2
 *   pid         step response for Kp, Ki, Kd (the Khoj-o-Drone theme's demo, same toy model)
 */
export const DEMO_NAMES = ['pwm', 'adc', 'sar', 'tlc1543', 'weighted', 'controller', 'ultrasonic', 'pid'] as const;
export type DemoName = (typeof DEMO_NAMES)[number];

const SVG = 'http://www.w3.org/2000/svg';

type Attrs = Record<string, string | number>;
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, parent?: Element): SVGElementTagNameMap[K] {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  parent?.append(n);
  return n;
}
function html<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, text?: string, parent?: Element): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  parent?.append(n);
  return n;
}
function text(parent: Element, x: number, y: number, s: string, attrs: Attrs = {}): SVGTextElement {
  const t = svg('text', { x, y, class: 'demo-text', ...attrs }, parent);
  t.textContent = s;
  return t;
}

/** A slider with its label and value. */
function slider(parent: Element, label: string, min: number, max: number, step: number, value: number, format: (v: number) => string, onInput: (v: number) => void): HTMLInputElement {
  const wrap = html('label', { class: 'demo-slider' }, undefined, parent);
  const head = html('span', { class: 'demo-slider-head' }, undefined, wrap);
  html('span', {}, label, head);
  const out = html('output', {}, format(value), head);
  const input = html('input', { type: 'range', min, max, step, value }, undefined, wrap);
  input.addEventListener('input', () => {
    out.textContent = format(Number(input.value));
    onInput(Number(input.value));
  });
  return input;
}

/** Calls draw(seconds) every animation frame while the demo is on the page. */
function animate(root: HTMLElement, draw: (t: number) => void): () => void {
  let id = 0;
  const start = performance.now();
  const frame = (now: number) => {
    if (!root.isConnected) return;
    draw((now - start) / 1000);
    id = requestAnimationFrame(frame);
  };
  id = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(id);
}

function frame(root: HTMLElement, title: string, caption: string): { body: HTMLElement; controls: HTMLElement } {
  root.classList.add('sim-demo-ready');
  root.replaceChildren();
  html('div', { class: 'demo-title' }, title, root);
  const body = html('div', { class: 'demo-body' }, undefined, root);
  const controls = html('div', { class: 'demo-controls' }, undefined, root);
  html('p', { class: 'demo-caption' }, caption, root);
  return { body, controls };
}

// ------------------------------------------------------------------ PWM
function pwmDemo(root: HTMLElement): () => void {
  const { body, controls } = frame(root, 'PWM: duty cycle', 'The pin is only ever 0 V or 5 V. The share of each period it stays HIGH (the duty cycle) sets the AVERAGE voltage, and so how bright an LED glows or how fast a motor turns. analogWrite(pin, value) sets it: value 0-255 = duty 0-100 %.');
  const W = 560;
  const H = 170;
  const g = svg('svg', { viewBox: `0 0 ${W + 150} ${H}`, class: 'demo-svg', role: 'img', 'aria-label': 'PWM waveform' }, body);
  const x0 = 40;
  const top = 30;
  const low = 120;
  svg('line', { x1: x0, y1: low, x2: x0 + W - 40, y2: low, class: 'demo-axis' }, g);
  text(g, 4, top + 4, '5 V');
  text(g, 4, low + 4, '0 V');
  const wave = svg('polyline', { class: 'demo-wave', fill: 'none' }, g);
  const avg = svg('line', { class: 'demo-avg' }, g);
  const avgLabel = text(g, x0 + W - 36, 0, '', { class: 'demo-text demo-accent' });
  const ton = text(g, x0, 150, '');
  const led = svg('circle', { cx: x0 + W + 30, cy: 52, r: 18, class: 'demo-led' }, g);
  text(g, x0 + W + 12, 90, 'LED');
  const wheel = svg('g', {}, g);
  svg('circle', { cx: 0, cy: 0, r: 22, class: 'demo-wheel' }, wheel);
  svg('line', { x1: 0, y1: -22, x2: 0, y2: 22, class: 'demo-spoke' }, wheel);
  svg('line', { x1: -22, y1: 0, x2: 22, y2: 0, class: 'demo-spoke' }, wheel);
  text(g, x0 + W + 4, 166, 'motor');
  const cursor = svg('line', { y1: top - 8, y2: low + 8, class: 'demo-cursor' }, g);
  let duty = 0.6;
  const periods = 4;
  const period = (W - 40) / periods;
  let angle = 0;
  let lastT = 0;
  const value = html('div', { class: 'demo-readout' }, '', controls);
  slider(controls, 'Duty cycle', 0, 100, 1, 60, (v) => `${v} %`, (v) => {
    duty = v / 100;
  });
  return animate(root, (t) => {
    const pts: string[] = [];
    for (let p = 0; p < periods; p += 1) {
      const a = x0 + p * period;
      const b = a + duty * period;
      pts.push(`${a},${low}`, `${a},${duty > 0 ? top : low}`, `${b},${duty > 0 ? top : low}`, `${b},${low}`, `${a + period},${low}`);
    }
    wave.setAttribute('points', pts.join(' '));
    const ya = low - duty * (low - top);
    avg.setAttribute('x1', String(x0));
    avg.setAttribute('x2', String(x0 + W - 40));
    avg.setAttribute('y1', String(ya));
    avg.setAttribute('y2', String(ya));
    avgLabel.setAttribute('y', String(ya - 6));
    avgLabel.textContent = `avg ${(5 * duty).toFixed(2)} V`;
    ton.textContent = `Ton = ${(duty * 100).toFixed(0)} % of the period, Toff = ${(100 - duty * 100).toFixed(0)} %`;
    led.style.setProperty('--glow', String(duty));
    // The motor: no turn below ~12 % (gear friction), then faster with the duty.
    const speed = Math.max(0, duty - 0.12) * 14;
    angle += speed * (t - lastT) * 57.3;
    lastT = t;
    wheel.setAttribute('transform', `translate(${x0 + W + 30},125) rotate(${angle % 360})`);
    const cx = x0 + ((t * 120) % (W - 40));
    cursor.setAttribute('x1', String(cx));
    cursor.setAttribute('x2', String(cx));
    value.textContent = `analogWrite(pin, ${Math.round(duty * 255)});   // duty ${(duty * 100).toFixed(0)} %`;
  });
}

// ------------------------------------------------------------------ ADC
function adcDemo(root: HTMLElement): () => void {
  const { body, controls } = frame(root, 'ADC: from a voltage to a number', 'An ADC (analog-to-digital converter) turns a voltage into a number in three steps: SAMPLING (take the voltage at regular instants), QUANTISATION (round it to the nearest of 2ⁿ levels) and ENCODING (write that level as n bits). A 10-bit ADC like the TLC1543 has 1024 levels: 0 V reads 0 and 5 V reads 1023, one step is 5 V / 1024 ≈ 4.9 mV.');
  const W = 600;
  const H = 210;
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'demo-svg', role: 'img', 'aria-label': 'ADC sampling and quantisation' }, body);
  const x0 = 46;
  const x1 = W - 10;
  const yTop = 14;
  const yBot = 170;
  svg('line', { x1: x0, y1: yBot, x2: x1, y2: yBot, class: 'demo-axis' }, g);
  svg('line', { x1: x0, y1: yTop, x2: x0, y2: yBot, class: 'demo-axis' }, g);
  text(g, 4, yTop + 4, '5 V');
  text(g, 4, yBot + 4, '0 V');
  const levelsG = svg('g', { class: 'demo-levels' }, g);
  const analog = svg('polyline', { class: 'demo-wave', fill: 'none' }, g);
  const stairs = svg('polyline', { class: 'demo-stairs', fill: 'none' }, g);
  const dots = svg('g', {}, g);
  const readout = html('div', { class: 'demo-readout' }, '', controls);
  let bits = 3;
  const res = html('div', { class: 'demo-buttons', role: 'group', 'aria-label': 'Resolution' }, undefined, controls);
  for (const b of [2, 3, 4, 10]) {
    const btn = html('button', { type: 'button', 'aria-pressed': String(b === bits) }, `${b}-bit`, res);
    btn.addEventListener('click', () => {
      bits = b;
      for (const other of res.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === btn));
    });
  }
  const volts = (s: number) => 2.5 + 1.6 * Math.sin(s * 1.3) + 0.6 * Math.sin(s * 3.1 + 1);
  const toY = (v: number) => yBot - (v / 5) * (yBot - yTop);
  return animate(root, (t) => {
    const levels = 2 ** bits;
    if (levelsG.dataset.bits !== String(bits)) {
      levelsG.replaceChildren();
      if (bits <= 4) for (let k = 1; k < levels; k += 1) svg('line', { x1: x0, x2: x1, y1: toY((5 * k) / levels), y2: toY((5 * k) / levels), class: 'demo-grid' }, levelsG);
      levelsG.dataset.bits = String(bits);
    }
    const span = 5;
    const pts: string[] = [];
    for (let i = 0; i <= 120; i += 1) {
      const s = t - span + (span * i) / 120;
      pts.push(`${x0 + ((x1 - x0) * i) / 120},${toY(volts(s))}`);
    }
    analog.setAttribute('points', pts.join(' '));
    const samples = 20;
    const st: string[] = [];
    dots.replaceChildren();
    let last = { v: 0, code: 0 };
    for (let k = 0; k <= samples; k += 1) {
      const s = t - span + (span * k) / samples;
      const sTick = Math.floor(s * (samples / span)) / (samples / span);
      const v = volts(sTick);
      const code = Math.min(levels - 1, Math.floor((v / 5) * levels));
      const q = ((code + 0.5) * 5) / levels;
      const x = x0 + ((x1 - x0) * k) / samples;
      st.push(`${x},${toY(q)}`, `${x + (x1 - x0) / samples},${toY(q)}`);
      svg('circle', { cx: x, cy: toY(v), r: 3, class: 'demo-sample' }, dots);
      last = { v, code };
    }
    stairs.setAttribute('points', st.join(' '));
    readout.textContent = `${bits}-bit: ${levels} levels · now ${last.v.toFixed(3)} V → level ${last.code} → binary ${last.code.toString(2).padStart(bits, '0')}`;
  });
}

// ------------------------------------------------------------------ TLC1543
function tlcDemo(root: HTMLElement): () => void {
  const { body, controls } = frame(root, 'One TLC1543 transfer, clock by clock', 'CS low starts a transfer. On each of the first 10 clocks you put the next ADDRESS bit on its pin (only the first 4 count: the channel number, MSB first) and read the next DATA OUT bit (the PREVIOUS conversion, MSB first), then pulse CLOCK high and low. Two more clocks finish it; CS high starts converting the channel you just sent. Here: asking for channel 2 (0010) while reading back 714 (1011001010), the result of the channel asked for last time.');
  const W = 640;
  const H = 230;
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'demo-svg', role: 'img', 'aria-label': 'TLC1543 timing diagram' }, body);
  const x0 = 96;
  const steps = 14; // CS low, 12 clocks, CS high
  const cell = (W - x0 - 10) / steps;
  const rows = [
    { name: 'CS', y: 30 },
    { name: 'CLOCK', y: 80 },
    { name: 'ADDRESS', y: 130 },
    { name: 'DATA OUT', y: 180 },
  ];
  for (const r of rows) text(g, 6, r.y + 4, r.name, { class: 'demo-text demo-strong' });
  const address = [0, 0, 1, 0];
  const result = 714;
  const dataBit = (i: number) => (result >> (9 - i)) & 1;
  const lines = rows.map(() => svg('polyline', { class: 'demo-wave', fill: 'none' }, g));
  const labels = svg('g', {}, g);
  const cursor = svg('rect', { y: 10, height: 190, width: cell, class: 'demo-step' }, g);
  const readout = html('div', { class: 'demo-readout' }, '', controls);
  const hi = (y: number) => y - 14;
  const lo = (y: number) => y + 10;
  // Signals per step (0 = CS falls, 1..12 = clocks, 13 = CS rises): [level at the start, at the middle].
  const cs = (k: number) => (k === 0 ? [1, 0] : k === 13 ? [0, 1] : [0, 0]);
  const clk = (k: number) => (k >= 1 && k <= 12 ? [0, 1] : [0, 0]);
  const addr = (k: number) => (k >= 1 && k <= 4 ? address[k - 1] : 0);
  const dout = (k: number) => (k >= 1 && k <= 10 ? dataBit(k - 1) : 0);
  const pts = [cs, clk, (k: number) => [addr(k), addr(k)], (k: number) => [dout(k), dout(k)]];
  pts.forEach((fn, r) => {
    const y = rows[r].y;
    const p: string[] = [];
    for (let k = 0; k < steps; k += 1) {
      const [a, b] = fn(k);
      const xa = x0 + k * cell;
      p.push(`${xa},${a ? hi(y) : lo(y)}`, `${xa + cell / 2},${a ? hi(y) : lo(y)}`, `${xa + cell / 2},${b ? hi(y) : lo(y)}`, `${xa + cell},${b ? hi(y) : lo(y)}`);
    }
    lines[r].setAttribute('points', p.join(' '));
  });
  for (let k = 1; k <= 12; k += 1) {
    text(labels, x0 + (k + 0.3) * cell, 216, String(k), { class: 'demo-text demo-small' });
    if (k <= 4) text(labels, x0 + (k + 0.35) * cell, 126, String(address[k - 1]), { class: 'demo-text demo-accent' });
    if (k <= 10) text(labels, x0 + (k + 0.35) * cell, 176, String(dataBit(k - 1)), { class: 'demo-text demo-accent' });
  }
  let playing = true;
  let step = 0;
  let acc = 0;
  let lastT = 0;
  const btns = html('div', { class: 'demo-buttons' }, undefined, controls);
  const play = html('button', { type: 'button' }, 'Pause', btns);
  const next = html('button', { type: 'button' }, 'Next step', btns);
  play.addEventListener('click', () => {
    playing = !playing;
    play.textContent = playing ? 'Pause' : 'Play';
  });
  next.addEventListener('click', () => {
    playing = false;
    play.textContent = 'Play';
    step = (step + 1) % steps;
  });
  const words = (k: number): string => {
    if (k === 0) return 'CS goes LOW: the chip is selected. DATA OUT already shows bit 9 (MSB) of the previous result.';
    if (k === 13) return 'CS goes HIGH: the chip now converts channel 2 (the address you sent). Your 10 bits: 1011001010 = 714.';
    const parts = [`Clock ${k}`];
    parts.push(k <= 4 ? `ADDRESS = ${address[k - 1]} (channel bit ${4 - k})` : 'ADDRESS = 0 (ignored)');
    parts.push(k <= 10 ? `read DATA OUT = ${dataBit(k - 1)} (result bit ${10 - k})` : 'nothing to read (the chip finishes the conversion)');
    parts.push('then CLOCK high, low');
    return parts.join(' · ');
  };
  return animate(root, (t) => {
    if (playing) {
      acc += t - lastT;
      if (acc > 1.1) {
        acc = 0;
        step = (step + 1) % steps;
      }
    }
    lastT = t;
    cursor.setAttribute('x', String(x0 + step * cell));
    readout.textContent = words(step);
  });
}

// ------------------------------------------------------------------ Ultrasonic
function ultrasonicDemo(root: HTMLElement): () => void {
  const { body, controls } = frame(root, 'HC-SR04: distance from an echo', 'TRIG HIGH for 10 µs makes the sensor send 8 pulses of 40 kHz sound. ECHO then goes HIGH until the sound comes back from the obstacle: pulseIn(ECHO, HIGH) measures that time in µs. Sound travels about 0.0343 cm per µs, and the time covers the way there AND back, so distance = time × 0.0343 / 2.');
  const W = 620;
  const H = 210;
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'demo-svg', role: 'img', 'aria-label': 'Ultrasonic echo timing' }, body);
  const sensorX = 60;
  svg('rect', { x: 20, y: 40, width: 40, height: 50, rx: 6, class: 'demo-robot' }, g);
  svg('circle', { cx: 50, cy: 54, r: 9, class: 'demo-eye' }, g);
  svg('circle', { cx: 50, cy: 76, r: 9, class: 'demo-eye' }, g);
  text(g, 14, 110, 'HC-SR04');
  const box = svg('rect', { y: 30, width: 34, height: 70, class: 'demo-box' }, g);
  const waves = svg('g', {}, g);
  const trig = svg('polyline', { class: 'demo-wave', fill: 'none' }, g);
  const echo = svg('polyline', { class: 'demo-wave demo-echo', fill: 'none' }, g);
  text(g, 10, 154, 'TRIG', { class: 'demo-text demo-strong' });
  text(g, 10, 194, 'ECHO', { class: 'demo-text demo-strong' });
  const readout = html('div', { class: 'demo-readout' }, '', controls);
  let cm = 40;
  slider(controls, 'Obstacle distance', 5, 100, 1, 40, (v) => `${v} cm`, (v) => {
    cm = v;
  });
  return animate(root, (t) => {
    const boxX = sensorX + 20 + cm * 4.6;
    box.setAttribute('x', String(boxX));
    const echoUs = (2 * cm) / 0.0343;
    // One cycle: 0.4 s burst + flight there and back (shown 2000x slower), then a pause.
    const flight = echoUs / 1e6 * 2000;
    const cycle = 0.3 + flight + 0.8;
    const c = t % cycle;
    waves.replaceChildren();
    const travel = c - 0.3;
    if (travel > 0 && travel < flight) {
      const frac = travel / flight;
      const dist = (frac < 0.5 ? frac * 2 : (1 - frac) * 2) * (boxX - sensorX);
      for (let i = 0; i < 3; i += 1) {
        const r = Math.max(2, dist - i * 10);
        svg('path', { d: `M ${sensorX + r} 40 A ${r} ${r} 0 0 ${frac < 0.5 ? 1 : 0} ${sensorX + r} 90`, class: frac < 0.5 ? 'demo-ping' : 'demo-ping demo-back', transform: frac < 0.5 ? '' : `translate(0,0)` }, waves);
      }
    }
    const x0 = 60;
    const x1 = W - 20;
    const scale = (x1 - x0) / cycle;
    const tx = x0 + 0.05 * scale;
    trig.setAttribute('points', `${x0},160 ${tx},160 ${tx},140 ${tx + 0.1 * scale},140 ${tx + 0.1 * scale},160 ${x1},160`);
    const e0 = x0 + 0.3 * scale;
    const e1 = e0 + flight * scale;
    echo.setAttribute('points', `${x0},200 ${e0},200 ${e0},180 ${e1},180 ${e1},200 ${x1},200`);
    readout.textContent = `ECHO HIGH for ${echoUs.toFixed(0)} µs → distance = ${echoUs.toFixed(0)} × 0.0343 / 2 = ${(echoUs * 0.0343 / 2).toFixed(1)} cm`;
  });
}

// ------------------------------------------------------------------ PID
function pidDemo(root: HTMLElement): () => void {
  const { body, controls } = frame(root, 'PID: tune the gains', 'A toy model (like the Khoj-o-Drone theme\'s demo): the controller pushes a value toward the setpoint (the dashed line), against drag and a steady push the other way. P alone leaves an offset and wobbles; D damps the wobble; I removes the offset. For your robot: the value is where the line is under the sensors, the setpoint is "under the middle sensor", the output is the steering (left - right PWM).');
  const W = 640;
  const H = 240;
  const DURATION = 12;
  const DT = 0.02;
  const SETPOINT = 1;
  const DAMPING = 0.6;
  const DISTURBANCE = 0.4;
  const Y_MIN = -0.6;
  const Y_MAX = 2.2;
  const toX = (t: number) => (t / DURATION) * W;
  const toY = (v: number) => H - ((Math.min(Y_MAX, Math.max(Y_MIN, v)) - Y_MIN) / (Y_MAX - Y_MIN)) * H;
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'demo-svg', preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Step response for the chosen gains' }, body);
  for (let i = 1; i < 4; i += 1) svg('line', { x1: 0, x2: W, y1: (H / 4) * i, y2: (H / 4) * i, class: 'demo-grid' }, g);
  svg('line', { x1: 0, x2: W, y1: toY(SETPOINT), y2: toY(SETPOINT), class: 'demo-setpoint' }, g);
  const curve = svg('polyline', { class: 'demo-wave', fill: 'none' }, g);
  const dot = svg('circle', { r: 5, class: 'demo-sample' }, g);
  const gains = { kp: 2, ki: 0, kd: 0 };
  const playRow = html('div', { class: 'demo-buttons' }, undefined, controls);
  const play = html('button', { type: 'button', class: 'demo-play', 'data-action': 'play' }, '▶ Play', playRow);
  const buttons = html('div', { class: 'demo-buttons', role: 'group', 'aria-label': 'Gain presets' }, undefined, controls);
  const sliders = html('div', { class: 'demo-sliders' }, undefined, controls);
  const inputs: Record<string, HTMLInputElement> = {};
  /** 'ready': gains changed, press Play; 'playing': drawing; 'done': drawn, press Replay. */
  let state: 'ready' | 'playing' | 'done' = 'ready';
  let startRequested = false;
  const restart = () => {
    state = 'ready';
    play.textContent = '▶ Play';
  };
  play.addEventListener('click', () => {
    startRequested = true;
  });
  const fmt = (k: string) => (v: number) => v.toFixed(k === 'ki' ? 2 : 1);
  inputs.kp = slider(sliders, 'Kp', 0, 10, 0.1, 2, fmt('kp'), (v) => { gains.kp = v; restart(); });
  inputs.ki = slider(sliders, 'Ki', 0, 2, 0.05, 0, fmt('ki'), (v) => { gains.ki = v; restart(); });
  inputs.kd = slider(sliders, 'Kd', 0, 5, 0.1, 0, fmt('kd'), (v) => { gains.kd = v; restart(); });
  const presets: Record<string, [string, number, number, number]> = {
    p: ['1. P only', 3, 0, 0], pd: ['2. + D', 3, 0, 2], pid: ['3. + I', 3, 0.3, 2], reset: ['Reset', 2, 0, 0],
  };
  for (const [key, [label, kp, ki, kd]] of Object.entries(presets)) {
    const b = html('button', { type: 'button' }, label, buttons);
    b.addEventListener('click', () => {
      Object.assign(gains, { kp, ki, kd });
      for (const [k, v] of Object.entries({ kp, ki, kd })) {
        inputs[k].value = String(v);
        inputs[k].dispatchEvent(new Event('input'));
      }
      for (const other of buttons.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === b));
      void key;
    });
  }
  const simulate = (): Array<[number, number]> => {
    let x = 0;
    let v = 0;
    let integral = 0;
    let prev = SETPOINT;
    const out: Array<[number, number]> = [];
    for (let i = 0; i <= Math.round(DURATION / DT); i += 1) {
      const error = SETPOINT - x;
      integral = Math.max(-5, Math.min(5, integral + error * DT));
      const u = gains.kp * error + gains.ki * integral + gains.kd * ((error - prev) / DT);
      v += (u - DAMPING * v - DISTURBANCE) * DT;
      x += v * DT;
      prev = error;
      out.push([toX(i * DT), toY(x)]);
    }
    return out;
  };
  let points = simulate();
  let startT = 0;
  return animate(root, (t) => {
    if (startRequested) {
      startRequested = false;
      points = simulate();
      startT = t;
      state = 'playing';
      play.textContent = '■ Playing…';
    }
    if (state === 'ready') {
      curve.setAttribute('points', '');
      dot.setAttribute('cx', String(points[0][0]));
      dot.setAttribute('cy', String(points[0][1]));
      return;
    }
    // Draw the response over 3 s, as if it happened, then hold it.
    const n = Math.min(points.length, Math.floor(((t - startT) / 3) * points.length));
    if (state === 'playing' && n >= points.length) {
      state = 'done';
      play.textContent = '↻ Replay';
    }
    curve.setAttribute('points', points.slice(0, Math.max(1, n)).map((p) => p.join(',')).join(' '));
    const last = points[Math.max(0, n - 1)];
    dot.setAttribute('cx', String(last[0]));
    dot.setAttribute('cy', String(last[1]));
  });
}

// ------------------------------------------------------------------ SAR ADC
function sarDemo(root: HTMLElement): () => void {
  const { body, controls } = frame(root, 'SAR ADC: the decision tree', 'A successive-approximation (SAR) ADC plays "higher or lower". It starts in the middle, 1000 (half of the range), turns that guess into a voltage and asks: is the input at least that much? YES: keep the bit, go to the upper branch. NO: clear it, go to the lower branch. Each level of the tree decides one bit, MSB first, so 4 bits take 4 questions and land on one of 16 codes. The example is the workshop\'s: 4 bits, input range 0-4 V (one step = 0.25 V), input 1.7 V.');
  const W = 660;
  const H = 300;
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'demo-svg', role: 'img', 'aria-label': 'SAR ADC decision tree' }, body);
  const BITS = 4;
  const VREF = 4;
  const levelX = [70, 230, 390, 530];
  const leafX = 625;
  // Node at level L (0..3) with index k: its trial code has the decided bits of k, then a 1, then 0s.
  const code = (L: number, k: number) => (k << (BITS - L)) | (1 << (BITS - 1 - L));
  const yOf = (L: number, k: number) => H - 26 - ((k + 0.5) * (H - 44)) / 2 ** L; // higher codes higher up
  const edgesG = svg('g', {}, g);
  const nodesG = svg('g', {}, g);
  const nodes: SVGRectElement[][] = [];
  const edges: Array<Array<[SVGLineElement, SVGLineElement]>> = [];
  for (let L = 0; L < BITS; L += 1) {
    nodes.push([]);
    edges.push([]);
    for (let k = 0; k < 2 ** L; k += 1) {
      const x = levelX[L];
      const y = yOf(L, k);
      const nx = L + 1 < BITS ? levelX[L + 1] : leafX;
      const up = svg('line', { x1: x + 30, y1: y, x2: nx - 30, y2: L + 1 < BITS ? yOf(L + 1, 2 * k + 1) : yOf(BITS, 2 * k + 1), class: 'demo-tree-edge' }, edgesG);
      const down = svg('line', { x1: x + 30, y1: y, x2: nx - 30, y2: L + 1 < BITS ? yOf(L + 1, 2 * k) : yOf(BITS, 2 * k), class: 'demo-tree-edge' }, edgesG);
      edges[L].push([down, up]);
      const r = svg('rect', { x: x - 30, y: y - 11, width: 60, height: 22, rx: 5, class: 'demo-tree-node' }, nodesG);
      nodes[L].push(r);
      text(nodesG, x - 22, y + 4, code(L, k).toString(2).padStart(BITS, '0'), { class: 'demo-text demo-strong' });
    }
  }
  const leaves: SVGRectElement[] = [];
  for (let c = 0; c < 2 ** BITS; c += 1) {
    const y = yOf(BITS, c);
    leaves.push(svg('rect', { x: leafX - 30, y: y - 7, width: 60, height: 14, rx: 3, class: 'demo-tree-leaf' }, nodesG));
    text(nodesG, leafX - 26, y + 4, `${c.toString(2).padStart(BITS, '0')} ${(c * VREF / 2 ** BITS).toFixed(2)}`, { class: 'demo-text demo-small' });
  }
  text(g, levelX[0] - 30, H - 4, 'b3 (MSB)', { class: 'demo-text demo-small' });
  text(g, levelX[1] - 14, H - 4, 'b2', { class: 'demo-text demo-small' });
  text(g, levelX[2] - 14, H - 4, 'b1', { class: 'demo-text demo-small' });
  text(g, levelX[3] - 22, H - 4, 'b0 (LSB)', { class: 'demo-text demo-small' });
  const readout = html('div', { class: 'demo-readout' }, '', controls);
  let vin = 1.7;
  let step = 0;
  let playing = true;
  let acc = 0;
  let lastT = 0;
  const row = html('div', { class: 'demo-buttons' }, undefined, controls);
  const play = html('button', { type: 'button' }, 'Pause', row);
  const next = html('button', { type: 'button' }, 'Next step', row);
  const again = html('button', { type: 'button' }, 'Start again', row);
  slider(controls, 'Input voltage', 0, 3.99, 0.01, vin, (v) => `${v.toFixed(2)} V`, (v) => {
    vin = v;
    step = 0;
  });
  play.addEventListener('click', () => {
    playing = !playing;
    play.textContent = playing ? 'Pause' : 'Play';
  });
  next.addEventListener('click', () => {
    playing = false;
    play.textContent = 'Play';
    step = Math.min(BITS, step + 1);
  });
  again.addEventListener('click', () => {
    step = 0;
  });
  return animate(root, (t) => {
    if (playing) {
      acc += t - lastT;
      if (acc > 1.5) {
        acc = 0;
        step = step >= BITS ? 0 : step + 1;
      }
    }
    lastT = t;
    for (const level of nodes) for (const n of level) n.setAttribute('class', 'demo-tree-node');
    for (const level of edges) for (const [d, u] of level) {
      d.setAttribute('class', 'demo-tree-edge');
      u.setAttribute('class', 'demo-tree-edge');
    }
    for (const l of leaves) l.setAttribute('class', 'demo-tree-leaf');
    // Walk the path for this input: k = the bits decided so far.
    let k = 0;
    const words: string[] = [];
    for (let L = 0; L < BITS; L += 1) {
      const trial = (code(L, k) * VREF) / 2 ** BITS;
      const yes = vin >= trial;
      if (L <= step && L < BITS) nodes[L][k].setAttribute('class', L === step ? 'demo-tree-node demo-tree-now' : 'demo-tree-node demo-tree-done');
      if (L < step) {
        edges[L][k][yes ? 1 : 0].setAttribute('class', `demo-tree-edge ${yes ? 'demo-tree-yes' : 'demo-tree-no'}`);
        words.push(`${code(L, k).toString(2).padStart(BITS, '0')} = ${trial.toFixed(2)} V: ${yes ? 'yes' : 'no'}`);
      }
      if (L === step) {
        readout.textContent = `Step ${step + 1}: guess ${code(L, k).toString(2).padStart(BITS, '0')} = ${trial.toFixed(2)} V. Is ${vin.toFixed(2)} V ≥ ${trial.toFixed(2)} V? ${yes ? 'YES: keep b' + (BITS - 1 - L) + ' = 1' : 'NO: b' + (BITS - 1 - L) + ' back to 0'}.`;
      }
      if (L < step) k = 2 * k + (yes ? 1 : 0);
    }
    if (step >= BITS) {
      leaves[k].setAttribute('class', 'demo-tree-leaf demo-tree-now');
      readout.textContent = `Done in ${BITS} questions (${words.join(' · ')}): code ${k.toString(2).padStart(BITS, '0')} = ${k} → ${(k * VREF / 2 ** BITS).toFixed(2)} V, the step just below ${vin.toFixed(2)} V.`;
    }
  });
}

// ------------------------------------------------------------------ Closed-loop controller
function controllerDemo(root: HTMLElement): () => void {
  const { body } = frame(root, 'A closed-loop controller (your line follower)', 'The loop runs again and again, many times a second: the sensors measure where the line is, the controller compares that with where it should be (the setpoint) to get the error, works out a correction, the motors turn the robot, and the sensors measure again. "Closed loop" because the result is fed back: the robot corrects its own mistakes. Task 1A was open loop: no feedback, so nothing corrects a drift.');
  const W = 640;
  const H = 250;
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'demo-svg', role: 'img', 'aria-label': 'Closed-loop control diagram' }, body);
  const defs = svg('defs', {}, g);
  const marker = svg('marker', { id: `arrow-${Math.random().toString(36).slice(2, 8)}`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs);
  svg('path', { d: 'M0,0 L10,5 L0,10 z', class: 'demo-arrowhead' }, marker);
  const arrow = `url(#${marker.id})`;
  const block = (x: number, y: number, w: number, h: number, title: string, sub: string) => {
    svg('rect', { x, y, width: w, height: h, rx: 8, class: 'demo-block' }, g);
    text(g, x + 10, y + 22, title, { class: 'demo-text demo-strong' });
    text(g, x + 10, y + 40, sub, { class: 'demo-text demo-small' });
  };
  // Setpoint -> (sum) -> PID -> motors -> robot; robot -> sensors -> back to (sum).
  text(g, 6, 58, 'setpoint', { class: 'demo-text demo-accent' });
  text(g, 6, 74, '"line under', { class: 'demo-text demo-small' });
  text(g, 6, 88, ' the middle"', { class: 'demo-text demo-small' });
  svg('circle', { cx: 120, cy: 66, r: 16, class: 'demo-block' }, g);
  text(g, 113, 71, 'Σ', { class: 'demo-text demo-strong' });
  text(g, 100, 98, '−', { class: 'demo-text demo-strong' });
  text(g, 94, 60, '+', { class: 'demo-text demo-strong' });
  block(170, 40, 130, 52, 'PID controller', 'Kp·e + Ki·∫e + Kd·de/dt');
  block(340, 40, 120, 52, 'Motors', 'left / right PWM');
  block(500, 40, 120, 52, 'Robot', 'turns, moves on');
  block(340, 160, 280, 52, 'Line sensors + weighted average', 'measured position of the line');
  const paths: Array<[string, string]> = [
    ['M 84 66 L 102 66', 'setpoint'],
    ['M 136 66 L 168 66', 'error'],
    ['M 300 66 L 338 66', 'correction'],
    ['M 460 66 L 498 66', 'PWM'],
    ['M 560 92 L 560 158', 'position'],
    ['M 340 186 L 120 186 L 120 84', 'measured'],
  ];
  const labelAt: Array<[number, number]> = [[0, 0], [138, 58], [305, 58], [462, 58], [566, 130], [200, 180]];
  const flows: SVGPathElement[] = [];
  paths.forEach(([d, label], i) => {
    const p = svg('path', { d, class: 'demo-flow', 'marker-end': arrow }, g);
    flows.push(p);
    if (i > 0) text(g, labelAt[i][0], labelAt[i][1], label, { class: 'demo-text demo-small' });
  });
  const dots = flows.map(() => svg('circle', { r: 4, class: 'demo-sample' }, g));
  return animate(root, (t) => {
    flows.forEach((p, i) => {
      const len = p.getTotalLength();
      const k = ((t * 0.6 + i * 0.17) % 1);
      const pt = p.getPointAtLength(k * len);
      dots[i].setAttribute('cx', String(pt.x));
      dots[i].setAttribute('cy', String(pt.y));
    });
  });
}

// ------------------------------------------------------------------ Weighted average
function weightedDemo(root: HTMLElement): () => void {
  const { body, controls } = frame(root, 'Where is the line? The weighted average', 'Each sensor gets a weight for where it sits: IR1 = 0, IR2 = 1000, IR3 = 2000, IR4 = 3000, IR5 = 4000. Multiply each reading by its weight, add them up, and divide by the sum of the readings: position = Σ(vᵢ·wᵢ) / Σvᵢ. 2000 means "under the middle sensor"; below 2000 the line is to the left, above it to the right. Readings are first made "how white" (black road subtracted), so the road itself does not pull the average.');
  const W = 620;
  const H = 230;
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'demo-svg', role: 'img', 'aria-label': 'Weighted average of five line sensors' }, body);
  svg('rect', { x: 20, y: 150, width: W - 40, height: 50, class: 'demo-road' }, g);
  const line = svg('rect', { y: 150, width: 34, height: 50, class: 'demo-whiteline' }, g);
  const pitch = 100; // px per 14 mm
  const cx = W / 2;
  const sensorX = (i: number) => cx + (i - 2) * pitch;
  const bars = [0, 1, 2, 3, 4].map((i) => {
    svg('circle', { cx: sensorX(i), cy: 140, r: 7, class: 'demo-eye' }, g);
    text(g, sensorX(i) - 12, 222, `IR${i + 1}`, { class: 'demo-text demo-small' });
    return { bar: svg('rect', { x: sensorX(i) - 16, width: 32, class: 'demo-keep' }, g), val: text(g, sensorX(i) - 14, 0, '', { class: 'demo-text demo-small' }) };
  });
  const marker = svg('path', { class: 'demo-pointer' }, g);
  const readout = html('div', { class: 'demo-readout' }, '', controls);
  let mm = 6;
  let auto = true;
  const input = slider(controls, 'Line position (left − / right +)', -40, 40, 1, mm, (v) => `${v} mm`, (v) => {
    mm = v;
    auto = false;
  });
  const row = html('div', { class: 'demo-buttons' }, undefined, controls);
  const sway = html('button', { type: 'button', 'aria-pressed': 'true' }, 'Sway', row);
  sway.addEventListener('click', () => {
    auto = !auto;
    sway.setAttribute('aria-pressed', String(auto));
  });
  return animate(root, (t) => {
    if (auto) {
      mm = Math.round(28 * Math.sin(t * 0.8));
      input.value = String(mm);
    }
    line.setAttribute('x', String(cx + (mm / 14) * pitch - 17));
    // How white each sensor sees: a 2 cm line under an ~8 mm spot.
    const v = [0, 1, 2, 3, 4].map((i) => {
      const d = Math.abs((i - 2) * 14 - mm);
      return Math.round(1000 * Math.max(0, Math.min(1, (10 + 4 - d) / 8)));
    });
    v.forEach((val, i) => {
      const h = (val / 1000) * 100;
      bars[i].bar.setAttribute('y', String(130 - h));
      bars[i].bar.setAttribute('height', String(h));
      bars[i].val.setAttribute('y', String(124 - h));
      bars[i].val.textContent = String(val);
    });
    const sum = v.reduce((a, b) => a + b, 0);
    if (sum === 0) {
      readout.textContent = 'No sensor sees the line (all readings 0): the weighted average is undefined: remember on which side you saw it last.';
      marker.setAttribute('d', '');
      return;
    }
    const num = v.reduce((a, b, i) => a + b * i * 1000, 0);
    const pos = Math.round(num / sum);
    const px = cx + ((pos - 2000) / 1000) * pitch;
    marker.setAttribute('d', `M ${px - 8} 8 L ${px + 8} 8 L ${px} 22 z`);
    const terms = v.map((x, i) => `${x}×${i * 1000}`).join(' + ');
    readout.textContent = `position = (${terms}) / ${sum} = ${pos}   →   error = ${pos} − 2000 = ${pos - 2000}`;
  });
}

const DEMOS: Record<DemoName, (root: HTMLElement) => () => void> = {
  pwm: pwmDemo, adc: adcDemo, sar: sarDemo, tlc1543: tlcDemo, weighted: weightedDemo, controller: controllerDemo, ultrasonic: ultrasonicDemo, pid: pidDemo,
};

export function isDemoName(name: string): name is DemoName {
  return (DEMO_NAMES as readonly string[]).includes(name);
}

/** Fill every demo placeholder under `root`; returns a function that stops them. */
export function mountDemos(root: ParentNode): () => void {
  const stops: Array<() => void> = [];
  for (const el of root.querySelectorAll<HTMLElement>('.sim-demo[data-demo]')) {
    const name = el.dataset.demo ?? '';
    if (!isDemoName(name)) continue;
    try {
      stops.push(DEMOS[name](el));
    } catch (err) {
      el.textContent = `(the ${name} demo could not start: ${err instanceof Error ? err.message : String(err)})`;
    }
  }
  return () => {
    for (const stop of stops.splice(0)) stop();
  };
}
