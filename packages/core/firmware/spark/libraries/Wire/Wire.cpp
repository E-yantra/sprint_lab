/* Wire.cpp - TwoWire on the emulated TWI master (src/arduino.c). */
#include "Arduino.h"
#include "Wire.h"

extern "C" {
void sim_wire_begin(void);
void sim_wire_end(void);
void sim_wire_set_clock(uint32_t hz);
void sim_wire_begin_transmission(uint8_t a);
size_t sim_wire_write(uint8_t b);
uint8_t sim_wire_end_transmission(void);
uint8_t sim_wire_request_from(uint8_t a, uint8_t n);
int sim_wire_available(void);
int sim_wire_read(void);
int sim_wire_peek(void);
void core_warn_once(int id, const char *fmt, ...);
}

void TwoWire::begin() { sim_wire_begin(); }
void TwoWire::begin(uint8_t address)
{
    core_warn_once(700, "Wire.begin(0x%02X): I2C slave mode is not simulated; the board is the bus master", address);
    sim_wire_begin();
}
void TwoWire::end() { sim_wire_end(); }
void TwoWire::setClock(uint32_t clock) { sim_wire_set_clock(clock); }
void TwoWire::beginTransmission(uint8_t address) { sim_wire_begin_transmission(address); }
uint8_t TwoWire::endTransmission(uint8_t sendStop)
{
    (void)sendStop;   /* a repeated start reads like stop + start to the board's chips */
    return sim_wire_end_transmission();
}
uint8_t TwoWire::requestFrom(uint8_t address, uint8_t quantity, uint8_t sendStop)
{
    (void)sendStop;
    return sim_wire_request_from(address, quantity);
}
uint8_t TwoWire::requestFrom(uint8_t address, uint8_t quantity, uint32_t iaddress, uint8_t isize, uint8_t sendStop)
{
    if (isize > 0) {
        beginTransmission(address);
        if (isize > 3) isize = 3;
        while (isize-- > 0) write((uint8_t)(iaddress >> (isize * 8)));
        endTransmission(false);
    }
    return requestFrom(address, quantity, sendStop);
}
size_t TwoWire::write(uint8_t data) { return sim_wire_write(data); }
size_t TwoWire::write(const uint8_t *data, size_t quantity)
{
    size_t n = 0;
    for (size_t i = 0; i < quantity; i++) n += sim_wire_write(data[i]);
    return n;
}
int TwoWire::available(void) { return sim_wire_available(); }
int TwoWire::read(void) { return sim_wire_read(); }
int TwoWire::peek(void) { return sim_wire_peek(); }

TwoWire Wire;
