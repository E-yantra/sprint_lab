/* SPI.h - the Arduino SPI library's API. Nothing on the Spark uses SPI
 * (the OLED is on I2C), so transfers return 0; it is here so sketches and
 * libraries that include it (Adafruit_SSD1306's demo) compile unchanged. */
#ifndef _SPI_H_INCLUDED
#define _SPI_H_INCLUDED

#include <Arduino.h>

#define SPI_CLOCK_DIV4 0x00
#define SPI_CLOCK_DIV16 0x01
#define SPI_CLOCK_DIV64 0x02
#define SPI_CLOCK_DIV128 0x03
#define SPI_CLOCK_DIV2 0x04
#define SPI_CLOCK_DIV8 0x05
#define SPI_CLOCK_DIV32 0x06
#define SPI_MODE0 0x00
#define SPI_MODE1 0x04
#define SPI_MODE2 0x08
#define SPI_MODE3 0x0C

class SPISettings {
public:
    SPISettings() {}
    SPISettings(uint32_t clock, uint8_t bitOrder, uint8_t dataMode) { (void)clock; (void)bitOrder; (void)dataMode; }
};

class SPIClass {
public:
    static void begin() {}
    static void end() {}
    static void beginTransaction(SPISettings) {}
    static void endTransaction(void) {}
    static uint8_t transfer(uint8_t) { return 0; }
    static uint16_t transfer16(uint16_t) { return 0; }
    static void transfer(void *buf, size_t count) { memset(buf, 0, count); }
    static void setBitOrder(uint8_t) {}
    static void setDataMode(uint8_t) {}
    static void setClockDivider(uint8_t) {}
    static void usingInterrupt(uint8_t) {}
};

extern SPIClass SPI;

#endif
