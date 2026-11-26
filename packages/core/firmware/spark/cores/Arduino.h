/*
 * Arduino.h - the Arduino core for the simulated Spark (Arduino UNO,
 * ATmega328P), with the same names as the Arduino IDE's AVR core:
 *
 *     void setup() { Serial.begin(115200); pinMode(13, OUTPUT); }
 *     void loop()  { Serial.println(analogRead(A0)); delay(100); }
 *
 * Sketches (.ino) get this header automatically, as in the Arduino IDE. The
 * functions run on the emulated ATmega328P's registers (src/arduino.c), so
 * Arduino-style and register-style code see one chip; every register of
 * <avr/io.h> is available too.
 *
 * One difference stays: the program is compiled for WebAssembly, where int is
 * 32 bits (16 on the ATmega328P). Use int16_t/uint16_t where overflow matters.
 */
#ifndef Arduino_h
#define Arduino_h

#include <stdint.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <math.h>
#include <ctype.h>

#include "avr/pgmspace.h"
#include "avr/io.h"
#include "avr/interrupt.h"
#include "util/delay.h"

#ifdef __cplusplus
extern "C" {
#endif

#define HIGH 0x1
#define LOW  0x0

#define INPUT        0x0
#define OUTPUT       0x1
#define INPUT_PULLUP 0x2

#define PI         3.1415926535897932384626433832795
#define HALF_PI    1.5707963267948966192313216916398
#define TWO_PI     6.283185307179586476925286766559
#define DEG_TO_RAD 0.017453292519943295769236907684886
#define RAD_TO_DEG 57.295779513082320876798154814105
#define EULER      2.718281828459045235360287471352

#define SERIAL  0x0
#define DISPLAY 0x1

#define LSBFIRST 0
#define MSBFIRST 1

#define CHANGE  1
#define FALLING 2
#define RISING  3

#define DEFAULT  1
#define EXTERNAL 0
#define INTERNAL 3

#ifdef abs
#undef abs
#endif
#define min(a, b) ((a) < (b) ? (a) : (b))
#define max(a, b) ((a) > (b) ? (a) : (b))
#define abs(x) ((x) > 0 ? (x) : -(x))
#define constrain(amt, low, high) ((amt) < (low) ? (low) : ((amt) > (high) ? (high) : (amt)))
#define round(x) ((x) >= 0 ? (long)((x) + 0.5) : (long)((x) - 0.5))
#define radians(deg) ((deg) * DEG_TO_RAD)
#define degrees(rad) ((rad) * RAD_TO_DEG)
#define sq(x) ((x) * (x))

#define interrupts()   sei()
#define noInterrupts() cli()

#define clockCyclesPerMicrosecond() (F_CPU / 1000000L)
#define clockCyclesToMicroseconds(a) ((a) / clockCyclesPerMicrosecond())
#define microsecondsToClockCycles(a) ((a) * clockCyclesPerMicrosecond())

#define lowByte(w)  ((uint8_t)((w) & 0xff))
#define highByte(w) ((uint8_t)((w) >> 8))

#define bitRead(value, bit)  (((value) >> (bit)) & 0x01)
#define bitSet(value, bit)   ((value) |= (1UL << (bit)))
#define bitClear(value, bit) ((value) &= ~(1UL << (bit)))
#define bitToggle(value, bit) ((value) ^= (1UL << (bit)))
#define bitWrite(value, bit, bitvalue) ((bitvalue) ? bitSet(value, bit) : bitClear(value, bit))
#define bit(b) (1UL << (b))

/* On the ATmega328P `word` and `unsigned int` are 16 bits. */
typedef uint16_t word;
typedef bool boolean;
typedef uint8_t byte;

void init(void);
void initVariant(void);

void pinMode(uint8_t pin, uint8_t mode);
void digitalWrite(uint8_t pin, uint8_t val);
int digitalRead(uint8_t pin);
int analogRead(uint8_t pin);
void analogReference(uint8_t mode);
void analogWrite(uint8_t pin, int val);

unsigned long millis(void);
unsigned long micros(void);
void delay(unsigned long ms);
void delayMicroseconds(unsigned int us);
unsigned long pulseIn(uint8_t pin, uint8_t state, unsigned long timeout);
unsigned long pulseInLong(uint8_t pin, uint8_t state, unsigned long timeout);

void shiftOut(uint8_t dataPin, uint8_t clockPin, uint8_t bitOrder, uint8_t val);
uint8_t shiftIn(uint8_t dataPin, uint8_t clockPin, uint8_t bitOrder);

void attachInterrupt(uint8_t interruptNum, void (*userFunc)(void), int mode);
void detachInterrupt(uint8_t interruptNum);

void yield(void);

long map(long x, long in_min, long in_max, long out_min, long out_max);
void randomSeed(unsigned long seed);
long random_max(long howbig);               /* random(howbig) */
long random_range(long howsmall, long howbig); /* random(howsmall, howbig) */

/* The sketch's two functions. */
void setup(void);
void loop(void);

/* Simulator extra: physics time in seconds (same as millis()/1000 +- 1 ms). */
double sim_time(void);

/* Pins of the Arduino UNO. */
#define NUM_DIGITAL_PINS 20
#define NUM_ANALOG_INPUTS 6
#define A0 14
#define A1 15
#define A2 16
#define A3 17
#define A4 18
#define A5 19
#define A6 20
#define A7 21
#define SDA 18
#define SCL 19
#define SS   10
#define MOSI 11
#define MISO 12
#define SCK  13
#define LED_BUILTIN 13

#define NOT_A_PIN 0
#define NOT_A_PORT 0
#define NOT_AN_INTERRUPT -1
#define PB 2
#define PC 3
#define PD 4
#define digitalPinToInterrupt(p) ((p) == 2 ? 0 : ((p) == 3 ? 1 : NOT_AN_INTERRUPT))
#define analogInputToDigitalPin(p) ((p) < 6 ? (p) + 14 : -1)
#define digitalPinToPort(p) ((p) < 8 ? PD : ((p) < 14 ? PB : ((p) < 20 ? PC : NOT_A_PORT)))
#define digitalPinToBitMask(p) ((uint8_t)(1u << ((p) < 8 ? (p) : ((p) < 14 ? (p) - 8 : (p) - 14))))
#define portOutputRegister(P) ((P) == PB ? &PORTB : ((P) == PC ? &PORTC : &PORTD))
#define portInputRegister(P)  ((P) == PB ? &PINB : ((P) == PC ? &PINC : &PIND))
#define portModeRegister(P)   ((P) == PB ? &DDRB : ((P) == PC ? &DDRC : &DDRD))

#ifdef __cplusplus
} /* extern "C" */

#include "WCharacter.h"
#include "WString.h"
#include "HardwareSerial.h"

uint16_t makeWord(uint16_t w);
uint16_t makeWord(byte h, byte l);
#define word(...) makeWord(__VA_ARGS__)

unsigned long pulseIn(uint8_t pin, uint8_t state, unsigned long timeout = 1000000L);
unsigned long pulseInLong(uint8_t pin, uint8_t state, unsigned long timeout = 1000000L);

void tone(uint8_t pin, unsigned int frequency, unsigned long duration = 0);
void noTone(uint8_t pin);

inline long random(long howbig) { return random_max(howbig); }
inline long random(long howsmall, long howbig) { return random_range(howsmall, howbig); }
#endif

#endif
