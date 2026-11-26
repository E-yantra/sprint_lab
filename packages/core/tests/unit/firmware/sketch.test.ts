import { describe, expect, it } from 'vitest';
import { blankNonCode, hasOwnMain, sketchFunctions, sketchToCpp } from '../../../src/firmware/compile';

describe('sketches (.ino) as the Arduino IDE builds them', () => {
  it('finds file-scope functions, not class members, control statements or strings', () => {
    const src = `#include <Wire.h>
#define BEEP(x) do { tone(x); } while (0)
struct P { int f() { return 1; } };
const char *s = "void fake() {";
int n = 0; // void commented() {
void setup() { if (n) { n++; } }
static unsigned int readLine(unsigned int *v,
                             unsigned char white = 0) { return v[0]; }
void loop() { for (;;) {} }
`;
    expect(sketchFunctions(src).map((d) => [d.name, d.line])).toEqual([['setup', 6], ['readLine', 7], ['loop', 9]]);
  });

  it('adds #include <Arduino.h> and prototypes before the first function, keeping line numbers', () => {
    const cpp = sketchToCpp('#define X 1\nint a;\n\nvoid loop() { helper(); }\nvoid setup() {}\nint helper(int k = 2) { return k; }\n', 'p1/main.ino');
    expect(cpp).toBe([
      '#include <Arduino.h>', '#line 1 "p1/main.ino"', '#define X 1', 'int a;', '',
      'void loop();', 'void setup();', 'int helper(int k);',
      '#line 4 "p1/main.ino"', 'void loop() { helper(); }', 'void setup() {}', 'int helper(int k = 2) { return k; }', '',
    ].join('\n'));
  });

  it('writes a prototype even when the sketch declares a different one (it is an overload)', () => {
    const cpp = sketchToCpp('char IR_decode(unsigned char code);\nvoid loop() { unsigned char r; IR_decode(&r); }\nchar IR_decode(unsigned char * code) { return 0; }\n', 'main.ino');
    expect(cpp).toContain('char IR_decode(unsigned char * code);');
  });

  it('a sketch with no functions still gets Arduino.h', () => {
    expect(sketchToCpp('int x;\n', 'main.ino')).toBe('#include <Arduino.h>\n#line 1 "main.ino"\nint x;\n');
  });

  it('a register-level program has its own main(); a commented one does not count', () => {
    expect(hasOwnMain({ 'main.ino': 'int main(void) { for (;;) {} }' })).toBe(true);
    expect(hasOwnMain({ 'main.ino': '/* int main(void) */ void setup() {}\nvoid loop() {}' })).toBe(false);
    expect(hasOwnMain({ 'notes.h': 'int main(void);' })).toBe(false);
  });

  it('blanks comments and strings but keeps offsets and line breaks', () => {
    const src = 'a /* x\ny */ "q{" // z\nb';
    expect(blankNonCode(src)).toHaveLength(src.length);
    expect(blankNonCode(src).split('\n')).toHaveLength(3);
    expect(blankNonCode(src)).not.toMatch(/[xyz{]/);
  });
});
