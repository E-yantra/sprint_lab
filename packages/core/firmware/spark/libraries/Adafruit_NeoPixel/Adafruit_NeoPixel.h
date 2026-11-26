/*
 * Adafruit_NeoPixel.h - the Adafruit NeoPixel library's API for the
 * Spark's four WS2812B LEDs on D7. Written for the simulator (the real
 * library's show() is AVR assembly that bit-bangs the pin); sketches written
 * for the real library compile and behave the same:
 *
 *     Adafruit_NeoPixel RGB = Adafruit_NeoPixel(4, 7, NEO_GRB + NEO_KHZ800);
 *     RGB.begin(); RGB.setPixelColor(0, RGB.Color(255, 0, 0)); RGB.show();
 *
 * As on the robot, the LEDs read the bytes in GRB order: a strip declared with
 * another colour order shows swapped colours, and a strip on another pin
 * lights nothing.
 */
#ifndef ADAFRUIT_NEOPIXEL_H
#define ADAFRUIT_NEOPIXEL_H

#include <Arduino.h>

/* Colour order: offsets of red, green, blue (and white) in each pixel's bytes. */
#define NEO_RGB ((0 << 6) | (0 << 4) | (1 << 2) | (2))
#define NEO_RBG ((0 << 6) | (0 << 4) | (2 << 2) | (1))
#define NEO_GRB ((1 << 6) | (1 << 4) | (0 << 2) | (2))
#define NEO_GBR ((2 << 6) | (2 << 4) | (0 << 2) | (1))
#define NEO_BRG ((1 << 6) | (1 << 4) | (2 << 2) | (0))
#define NEO_BGR ((2 << 6) | (2 << 4) | (1 << 2) | (0))
#define NEO_WRGB ((0 << 6) | (1 << 4) | (2 << 2) | (3))
#define NEO_RGBW ((3 << 6) | (0 << 4) | (1 << 2) | (2))
#define NEO_GRBW ((3 << 6) | (1 << 4) | (0 << 2) | (2))
#define NEO_KHZ800 0x0000
#define NEO_KHZ400 0x0100

typedef uint16_t neoPixelType;

class Adafruit_NeoPixel {
public:
    Adafruit_NeoPixel(uint16_t n, int16_t pin = 6, neoPixelType type = NEO_GRB + NEO_KHZ800);
    Adafruit_NeoPixel(void);
    ~Adafruit_NeoPixel();

    void begin(void);
    void show(void);
    void setPin(int16_t p);
    void setPixelColor(uint16_t n, uint8_t r, uint8_t g, uint8_t b);
    void setPixelColor(uint16_t n, uint8_t r, uint8_t g, uint8_t b, uint8_t w);
    void setPixelColor(uint16_t n, uint32_t c);
    void fill(uint32_t c = 0, uint16_t first = 0, uint16_t count = 0);
    void setBrightness(uint8_t b);
    void clear(void);
    void updateLength(uint16_t n);
    void updateType(neoPixelType t);
    bool canShow(void) { return true; }
    uint8_t *getPixels(void) const { return pixels; }
    uint8_t getBrightness(void) const { return (uint8_t)(brightness - 1); }
    int16_t getPin(void) const { return pin; }
    uint16_t numPixels(void) const { return numLEDs; }
    uint32_t getPixelColor(uint16_t n) const;

    static uint8_t sine8(uint8_t x);
    static uint8_t gamma8(uint8_t x);
    static uint32_t Color(uint8_t r, uint8_t g, uint8_t b) { return ((uint32_t)r << 16) | ((uint32_t)g << 8) | b; }
    static uint32_t Color(uint8_t r, uint8_t g, uint8_t b, uint8_t w) { return ((uint32_t)w << 24) | ((uint32_t)r << 16) | ((uint32_t)g << 8) | b; }
    static uint32_t ColorHSV(uint16_t hue, uint8_t sat = 255, uint8_t val = 255);
    static uint32_t gamma32(uint32_t x);

protected:
    bool begun;
    uint16_t numLEDs;
    uint16_t numBytes;
    int16_t pin;
    uint8_t brightness;   /* 0 = full (as in Adafruit's library: stored + 1) */
    uint8_t *pixels;
    uint8_t rOffset, gOffset, bOffset, wOffset;
};

#endif
