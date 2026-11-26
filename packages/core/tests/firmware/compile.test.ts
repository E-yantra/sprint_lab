import { describe, expect, it } from 'vitest';
import { clangAvailable, nodeCompiler } from './node-clang';
import { runBoard } from './node-board';

describe.skipIf(!clangAvailable)('sketches build with wasm-clang and run on the emulated board', () => {
  it('builds a sketch with prototypes added, and it prints over Serial on simulated time', async () => {
    const { compiler, log } = await nodeCompiler();
    const built = await compiler.build({
      'main.ino': 'void setup() {\n  Serial.begin(115200);\n  Serial.println(twice(21), HEX);\n  Serial.println(String("pi ") + String(3.14159, 3));\n}\nvoid loop() { delay(100); Serial.println(millis()); }\nint twice(int x) { return x * 2; }\n',
    });
    expect(log().trim()).toBe('');
    expect(built.style).toBe('Arduino setup()/loop()');
    const run = await runBoard(built.wasm, 350);
    expect(run.stalled).toBe(false);
    expect(run.serial).toBe('2A\r\npi 3.142\r\n100\r\n200\r\n300\r\n');
  }, 300_000);

  it('reports an error at the sketch\'s own line', async () => {
    const { compiler, log } = await nodeCompiler();
    await expect(compiler.build({ 'main.ino': '#include <Wire.h>\n\nvoid setup() {\n  int x = undefined_thing;\n}\nvoid loop() {}\n' })).rejects.toThrow('compile errors');
    expect(log()).toMatch(/p1\/main\.ino:4:\d+: error: use of undeclared identifier 'undefined_thing'/);
  }, 300_000);

  it('a constructor\'s pinMode() survives the power-on reset (the kit libraries rely on it)', async () => {
    const { compiler } = await nodeCompiler();
    const built = await compiler.build({
      'main.ino': 'struct Early { Early() { pinMode(13, OUTPUT); } } early;\nvoid setup() { Serial.begin(115200); Serial.println(DDRB & _BV(PB5) ? "out" : "in"); }\nvoid loop() { delay(10); }\n',
    });
    expect((await runBoard(built.wasm, 50)).serial).toBe('out\r\n');
  }, 300_000);
});
