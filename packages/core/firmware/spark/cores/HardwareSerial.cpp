/* HardwareSerial.cpp - Serial on the emulated USART0 (src/arduino.c). */
#include "Arduino.h"
#include "HardwareSerial.h"

extern "C" {
void sim_serial_begin(unsigned long baud);
void sim_serial_end(void);
int sim_serial_available(void);
int sim_serial_read(void);
int sim_serial_peek(void);
void sim_serial_flush(void);
size_t sim_serial_write(uint8_t b);
}

void HardwareSerial::begin(unsigned long baud, uint8_t config)
{
    (void)config;
    sim_serial_begin(baud);
}
void HardwareSerial::end() { sim_serial_end(); }
int HardwareSerial::available(void) { return sim_serial_available(); }
int HardwareSerial::peek(void) { return sim_serial_peek(); }
int HardwareSerial::read(void) { return sim_serial_read(); }
void HardwareSerial::flush(void) { sim_serial_flush(); }
size_t HardwareSerial::write(uint8_t c) { return sim_serial_write(c); }

HardwareSerial Serial;
