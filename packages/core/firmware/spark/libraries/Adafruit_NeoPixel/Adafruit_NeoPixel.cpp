/* Adafruit_NeoPixel.cpp - see the header. show() hands the bytes on the wire
 * to the board's WS2812B chain (src/board.c) and takes the time the real
 * transfer takes (30 us per LED at 800 kHz, plus the 50 us latch). */
#include "Adafruit_NeoPixel.h"

extern "C" {
#include "sim_internal.h"
}

#define BOARD_PIN 7
#define BOARD_LEDS 4

Adafruit_NeoPixel::Adafruit_NeoPixel(uint16_t n, int16_t p, neoPixelType t)
    : begun(false), numLEDs(0), numBytes(0), pin(-1), brightness(0), pixels(NULL),
      rOffset(1), gOffset(0), bOffset(2), wOffset(1)
{
    updateType(t);
    updateLength(n);
    setPin(p);
}

Adafruit_NeoPixel::Adafruit_NeoPixel()
    : begun(false), numLEDs(0), numBytes(0), pin(-1), brightness(0), pixels(NULL),
      rOffset(1), gOffset(0), bOffset(2), wOffset(1) {}

Adafruit_NeoPixel::~Adafruit_NeoPixel()
{
    free(pixels);
    if (pin >= 0) pinMode(pin, INPUT);
}

void Adafruit_NeoPixel::begin(void)
{
    if (pin >= 0) {
        pinMode(pin, OUTPUT);
        digitalWrite(pin, LOW);
    }
    begun = true;
}

void Adafruit_NeoPixel::updateLength(uint16_t n)
{
    free(pixels);
    numBytes = (uint16_t)(n * (wOffset == rOffset ? 3 : 4));
    pixels = (uint8_t *)calloc(numBytes, 1);
    numLEDs = pixels ? n : 0;
    if (!pixels) numBytes = 0;
}

void Adafruit_NeoPixel::updateType(neoPixelType t)
{
    bool oldThreeBytesPerPixel = wOffset == rOffset;
    wOffset = (t >> 6) & 0b11;
    rOffset = (t >> 4) & 0b11;
    gOffset = (t >> 2) & 0b11;
    bOffset = t & 0b11;
    if (pixels && oldThreeBytesPerPixel != (wOffset == rOffset)) updateLength(numLEDs);
}

void Adafruit_NeoPixel::setPin(int16_t p)
{
    if (begun && pin >= 0) pinMode(pin, INPUT);
    pin = p;
    if (begun) begin();
}

void Adafruit_NeoPixel::show(void)
{
    if (!pixels) return;
    if (pin != BOARD_PIN) {
        core_warn_once(800, "Adafruit_NeoPixel on pin %d: the Spark's four RGB LEDs are on pin 7, so nothing lights", pin);
    } else if (!begun) {
        core_warn_once(801, "Adafruit_NeoPixel::show() before begin(): pin 7 is not an output yet, so nothing lights");
    } else {
        /* The WS2812B reads each LED's first three bytes on the wire as green, red, blue. */
        const int bpp = wOffset == rOffset ? 3 : 4;
        for (int i = 0; i < BOARD_LEDS; i++) {
            uint8_t g = 0, r = 0, b = 0;
            if (i < numLEDs) {
                const uint8_t *p = &pixels[i * bpp];
                g = p[0];
                r = p[1];
                b = p[2];
            }
            board_rgb_set(i, r, g, b);
        }
        board_rgb_show();
    }
    sim_delay_cycles((uint64_t)(numLEDs * 30 + 50) * SIM_CYCLES_PER_US);
}

void Adafruit_NeoPixel::setPixelColor(uint16_t n, uint8_t r, uint8_t g, uint8_t b)
{
    if (n >= numLEDs) return;
    if (brightness) {
        r = (uint8_t)((r * brightness) >> 8);
        g = (uint8_t)((g * brightness) >> 8);
        b = (uint8_t)((b * brightness) >> 8);
    }
    uint8_t *p;
    if (wOffset == rOffset) {
        p = &pixels[n * 3];
    } else {
        p = &pixels[n * 4];
        p[wOffset] = 0;
    }
    p[rOffset] = r;
    p[gOffset] = g;
    p[bOffset] = b;
}

void Adafruit_NeoPixel::setPixelColor(uint16_t n, uint8_t r, uint8_t g, uint8_t b, uint8_t w)
{
    if (n >= numLEDs) return;
    if (brightness) {
        r = (uint8_t)((r * brightness) >> 8);
        g = (uint8_t)((g * brightness) >> 8);
        b = (uint8_t)((b * brightness) >> 8);
        w = (uint8_t)((w * brightness) >> 8);
    }
    uint8_t *p;
    if (wOffset == rOffset) {
        p = &pixels[n * 3];
    } else {
        p = &pixels[n * 4];
        p[wOffset] = w;
    }
    p[rOffset] = r;
    p[gOffset] = g;
    p[bOffset] = b;
}

void Adafruit_NeoPixel::setPixelColor(uint16_t n, uint32_t c)
{
    setPixelColor(n, (uint8_t)(c >> 16), (uint8_t)(c >> 8), (uint8_t)c, (uint8_t)(c >> 24));
}

void Adafruit_NeoPixel::fill(uint32_t c, uint16_t first, uint16_t count)
{
    if (first >= numLEDs) return;
    uint16_t end = count == 0 ? numLEDs : (uint16_t)(first + count);
    if (end > numLEDs) end = numLEDs;
    for (uint16_t i = first; i < end; i++) setPixelColor(i, c);
}

uint32_t Adafruit_NeoPixel::getPixelColor(uint16_t n) const
{
    if (n >= numLEDs) return 0;
    const uint8_t *p = wOffset == rOffset ? &pixels[n * 3] : &pixels[n * 4];
    uint32_t w = wOffset == rOffset ? 0 : p[wOffset];
    uint32_t r = p[rOffset], g = p[gOffset], b = p[bOffset];
    if (brightness) {   /* undo the scaling, as the real library does (lossy) */
        r = (r << 8) / brightness;
        g = (g << 8) / brightness;
        b = (b << 8) / brightness;
        w = (w << 8) / brightness;
    }
    return (w << 24) | (r << 16) | (g << 8) | b;
}

void Adafruit_NeoPixel::setBrightness(uint8_t b)
{
    uint8_t newBrightness = (uint8_t)(b + 1);
    if (newBrightness == brightness) return;
    uint8_t oldBrightness = (uint8_t)(brightness - 1);
    uint16_t scale;
    if (oldBrightness == 0) scale = 0;
    else if (b == 255) scale = (uint16_t)(65535 / oldBrightness);
    else scale = (uint16_t)((((uint16_t)newBrightness << 8) - 1) / oldBrightness);
    for (uint16_t i = 0; i < numBytes; i++) pixels[i] = (uint8_t)((pixels[i] * scale) >> 8);
    brightness = newBrightness;
}

void Adafruit_NeoPixel::clear(void)
{
    if (pixels) memset(pixels, 0, numBytes);
}

uint8_t Adafruit_NeoPixel::sine8(uint8_t x)
{
    return (uint8_t)(127.5 + 127.5 * sin(x * (2 * PI / 256.0)) + 0.5);
}

uint8_t Adafruit_NeoPixel::gamma8(uint8_t x)
{
    return (uint8_t)(pow(x / 255.0, 2.6) * 255.0 + 0.5);
}

uint32_t Adafruit_NeoPixel::gamma32(uint32_t x)
{
    uint8_t *y = (uint8_t *)&x;
    for (uint8_t i = 0; i < 4; i++) y[i] = gamma8(y[i]);
    return x;
}

uint32_t Adafruit_NeoPixel::ColorHSV(uint16_t hue, uint8_t sat, uint8_t val)
{
    uint8_t r, g, b;
    hue = (uint16_t)((hue * 1530L + 32768) / 65536);
    if (hue < 510) {
        b = 0;
        if (hue < 255) { r = 255; g = (uint8_t)hue; }
        else { r = (uint8_t)(510 - hue); g = 255; }
    } else if (hue < 1020) {
        r = 0;
        if (hue < 765) { g = 255; b = (uint8_t)(hue - 510); }
        else { g = (uint8_t)(1020 - hue); b = 255; }
    } else if (hue < 1530) {
        g = 0;
        if (hue < 1275) { r = (uint8_t)(hue - 1020); b = 255; }
        else { r = 255; b = (uint8_t)(1530 - hue); }
    } else {
        r = 255; g = b = 0;
    }
    uint32_t v1 = 1 + val;
    uint16_t s1 = (uint16_t)(1 + sat);
    uint8_t s2 = (uint8_t)(255 - sat);
    return ((((((r * s1) >> 8) + s2) * v1) & 0xff00) << 8) | (((((g * s1) >> 8) + s2) * v1) & 0xff00) | (((((b * s1) >> 8) + s2) * v1) >> 8);
}
