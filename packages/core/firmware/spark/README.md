# Spark board runtime

The emulated ATmega328P and the Spark's chips (in C), with the Arduino
core and the kit's libraries (in C++), compiled together with every
participant sketch by the in-browser compiler. The folder is laid out like an
Arduino installation; `build.json` lists what is compiled and the include
folders a sketch sees.

- `src/avr_core.c`: the MCU's registers, timers, interrupts, ADC, TWI and USART
  on a virtual 16 MHz clock (with the pins' internal pull-ups, which the
  TB6612 reads as high: Waveshare's demos rely on that for BIN1/BIN2).
- `src/board.c`: the board's chips (TB6612, TLC1543, PCF8574, SSD1306, HC-SR04,
  NEC IR receiver, WS2812B).
- `src/arduino.c`: the Arduino core's C functions (pinMode, digitalWrite,
  analogWrite, pulseIn, millis, ...) on the emulated registers, and the C side
  of Serial and Wire.
- `src/net.c`: the 1 ms lock-step link to the physics, and the power-on reset
  (run before C++ constructors, as on the chip). In the browser (`__wasm__`) it
  calls `host_exchange`, which `src/firmware/fw-worker.ts` provides; the wire
  format is `src/firmware/protocol.ts`.
- `cores/`: the Arduino core's C++ API, written for the simulator with the
  AVR core's names and behaviour: `Arduino.h`, `Print`, `Stream`,
  `HardwareSerial` (`Serial`), `WString` (`String`), `main.cpp` (setup/loop),
  plus avr-libc's `avr/io.h`, `avr/interrupt.h`, `avr/pgmspace.h`,
  `util/delay.h`.
- `libraries/`: what the kit's demos include.

| Library | Source | Licence | Changes |
|---|---|---|---|
| `Wire`, `SPI` | written for the simulator (Arduino's API) | as this repository | SPI is API only: nothing on the Spark uses it |
| `ssd1306` (`Adafruit_SSD1306`, `Adafruit_GFX`, `glcdfont.c`) | Waveshare's AlphaBot2 demo package (Adafruit) | BSD (`ssd1306/NOTICE.md`, `license-*.txt`) | none |
| `Adafruit_NeoPixel` | written for the simulator with Adafruit's API (the original's `show()` is AVR assembly; none of its LGPL code is used) | as this repository | |

Waveshare's demo package is <https://files.waveshare.com/upload/6/6c/AlphaBot2-Demo.zip>.
Each vendored library's licence text and notice is packed with its sources
(`npm run index`), so they reach the browser together.
Its `aJSON` library is left out: it declares `int flush()` on a `Print`,
which current Arduino cores (1.8: `virtual void flush()`) reject too, so its
Bluetooth-JSON demo does not build in today's Arduino IDE either.

**Not installed: Waveshare's `TRSensors` line-sensor library.** In the
eLSI-Sprint tasks teams read the five line sensors by driving the TLC1543 ADC
themselves (CS = D10, DATA OUT = D11, ADDRESS = D12, CLOCK = D13), so the
library that does it for them is left out.

**The one difference from the chip:** the sketch is compiled for WebAssembly,
where `int` is 32 bits (16 on the ATmega328P), so `long` is no wider than
`unsigned int`.

The line sensors read as on the real ITR20001/T: more reflected light reads
higher (white high, black low, lifted off the floor low).

**Board kinds.** The same runtime also runs a bare Arduino Uno on a breadboard
(`firmware.board: uno`, eLSI-Sprint Task 0): the host sends board kind 1 in
each snapshot, none of the Spark's chips answer, and the host's push
buttons drive D4..D7 (`ext_drive`/`ext_level`).

This runtime came from the desktop simulator (`alphabot_mujoco/platform/firmware`,
commit `e50e84f18a155d2e93064d6765393ffde3d3b7b3`). Since moving to C++ (the
Arduino core and real libraries in place of the C API `spark.h`), the
pull-up model and the sensor polarity, it has diverged from that copy.

## The compiler

`npm install` downloads binji's wasm-clang (clang 8 and lld built for
WebAssembly, <https://github.com/binji/wasm-clang>, Apache License 2.0 with
LLVM exceptions; its sysroot is wasi-libc) into `public/vendor/wasm-clang/`
(`scripts/sync-clang.mjs`). The files are unversioned upstream, so each is
pinned by its SHA-256. About 60 MB, downloaded by a participant's browser the
first time they open a C exercise and kept by the offline cache after that.
