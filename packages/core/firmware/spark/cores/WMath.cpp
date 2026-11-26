/* WMath.cpp - the core's small C++ helpers. */
#include "Arduino.h"

extern "C" {
void core_warn_once(int id, const char *fmt, ...);
}

uint16_t makeWord(uint16_t w) { return w; }
uint16_t makeWord(byte h, byte l) { return (uint16_t)((h << 8) | l); }

/* The Spark's buzzer is on the PCF8574 (I2C), not a pin tone() can drive. */
void tone(uint8_t pin, unsigned int frequency, unsigned long duration)
{
    (void)frequency;
    (void)duration;
    core_warn_once(600 + pin, "tone(%u, ...): no speaker on that pin; the Spark's buzzer is PCF8574 bit 5 (I2C 0x20)", pin);
}

void noTone(uint8_t pin) { (void)pin; }
