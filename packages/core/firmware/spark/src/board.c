/*
 * board.c - the chips on the Spark that sit between the ATmega328P and
 * the physical world.  The physics simulator provides raw sensor readings
 * every millisecond (g_snap); this file turns them into the signals the MCU
 * actually sees on its pins, with correct protocols and timing:
 *
 *   D2  ECHO   HC-SR04 ultrasonic echo pulse   (width = 58 us per cm)
 *   D3  TRIG   HC-SR04 trigger input           (>= 10 us high pulse)
 *   D4  IR     IR receiver output, NEC protocol, active low
 *   D7  RGB    WS2812B chain (4 LEDs) - use the RGB_* API
 *   D9  OLED reset
 *   D10 CS, D11 DOUT, D12 ADDR, D13 CLK   TLC1543 10-bit ADC (line sensors)
 *   A4/A5 I2C: PCF8574 @0x20 (joystick, buzzer, IR obstacle), SSD1306 @0x3C
 *
 * With g_snap.board_kind == BOARD_UNO the MCU is a bare Arduino Uno on a
 * breadboard instead: none of these chips exist, and the only things driving
 * its pins are what the host reports in g_snap.ext_drive/ext_level (push
 * buttons), plus the USB-serial chip holding RX high.
 */
#include <string.h>
#include "sim_internal.h"

board_snapshot_t g_snap;

/* ------------------------------------------------------------ HC-SR04 */
static uint64_t trig_rise = NEVER;
static uint64_t echo_rise = NEVER, echo_fall = 0;

static void sr04_trigger(uint64_t t)
{
    if (trig_rise == NEVER || t - trig_rise < 8 * SIM_CYCLES_PER_US) return;  /* pulse too short */
    if (t < echo_fall) return;                         /* still measuring */
    double d = g_snap.us_distance;
    double us;
    if (d < 0 || d > 4.0) us = 38000.0;                /* no echo: module times out */
    else {
        if (d < 0.02) d = 0.02;
        us = 2.0 * d / 343.0 * 1e6;
    }
    echo_rise = t + 460 * SIM_CYCLES_PER_US;           /* 8 x 40 kHz burst + processing */
    echo_fall = echo_rise + (uint64_t)(us * SIM_CYCLES_PER_US);
}

/* ------------------------------------------------------------ IR receiver */
#define IR_MAX 200
static uint64_t ir_t[IR_MAX];
static uint8_t ir_lv[IR_MAX];
static int ir_n, ir_i, ir_level = 1;
static uint64_t ir_end;

static int ir_at(uint64_t t)
{
    while (ir_i < ir_n && ir_t[ir_i] <= t) ir_level = ir_lv[ir_i++];
    return ir_level;
}

static void ir_add(uint64_t t, int lvl)
{
    if (ir_n < IR_MAX) { ir_t[ir_n] = t; ir_lv[ir_n] = (uint8_t)lvl; ir_n++; }
}

static void ir_schedule(int kind, uint8_t addr, uint8_t cmd)
{
    const uint64_t US = SIM_CYCLES_PER_US;
    if (ir_i >= ir_n) ir_n = ir_i = 0;
    if (ir_n + 70 > IR_MAX) return;
    uint64_t t = g_now + 100 * US;
    if (t < ir_end) t = ir_end + 1000 * US;
    ir_add(t, 0);
    if (kind == 1) {
        t += 9000 * US; ir_add(t, 1);
        t += 4500 * US;
        uint32_t frame = (uint32_t)addr | ((uint32_t)(uint8_t)~addr << 8) |
                         ((uint32_t)cmd << 16) | ((uint32_t)(uint8_t)~cmd << 24);
        for (int i = 0; i < 32; i++) {
            ir_add(t, 0); t += 560 * US;
            ir_add(t, 1); t += ((frame >> i) & 1 ? 1690 : 560) * US;
        }
        ir_add(t, 0); t += 560 * US; ir_add(t, 1);
    } else {
        t += 9000 * US; ir_add(t, 1);
        t += 2250 * US; ir_add(t, 0);
        t += 560 * US; ir_add(t, 1);
    }
    ir_end = t;
}

/* ------------------------------------------------------------ TLC1543 */
static int tlc_cs = 1, tlc_clocks, tlc_dout;
static uint16_t tlc_addr, tlc_out, tlc_prev;

static uint16_t tlc_convert(int ch)
{
    if (ch <= 10) return g_snap.tlc[ch] > 1023 ? 1023 : g_snap.tlc[ch];
    if (ch == 11) return 512;   /* (Vref+ - Vref-) / 2 */
    if (ch == 12) return 0;     /* Vref- */
    if (ch == 13) return 1023;  /* Vref+ */
    return 0;
}

/* ------------------------------------------------------------ PCF8574 */
static uint8_t pcf_latch = 0xFF;

static uint8_t pcf_read(void)
{
    uint8_t ext = 0xFF;
    ext &= (uint8_t)~(g_snap.joystick & 0x1F);   /* buttons pull P0..P4 low */
    if (g_snap.obst_right) ext &= (uint8_t)~0x40; /* DR on P6 */
    if (g_snap.obst_left)  ext &= (uint8_t)~0x80; /* DL on P7 */
    return pcf_latch & ext;
}

/* ------------------------------------------------------------ SSD1306 */
static struct {
    uint8_t ram[8][128];
    int mode;                 /* 0 horizontal, 1 vertical, 2 page */
    int col, page, col_start, col_end, page_start, page_end, pm_col;
    int on, invert, all_on, segremap, comscan, contrast;
    int cmd, need, got;
    uint8_t par[8];
    bool ctrl_expected, co, dc;
    bool dirty;
} oled;

static void oled_reset(void)
{
    memset(&oled, 0, sizeof oled);
    oled.mode = 2;
    oled.col_end = 127;
    oled.page_end = 7;
    oled.contrast = 0x7F;
    oled.dirty = true;
}

static void oled_data(uint8_t b)
{
    if (oled.page < 8 && oled.col < 128) oled.ram[oled.page][oled.col] = b;
    oled.dirty = true;
    switch (oled.mode) {
    case 0:
        if (++oled.col > oled.col_end) {
            oled.col = oled.col_start;
            if (++oled.page > oled.page_end) oled.page = oled.page_start;
        }
        break;
    case 1:
        if (++oled.page > oled.page_end) {
            oled.page = oled.page_start;
            if (++oled.col > oled.col_end) oled.col = oled.col_start;
        }
        break;
    default:
        if (++oled.col > 127) oled.col = oled.pm_col;
        break;
    }
}

static void oled_exec(void)
{
    switch (oled.cmd) {
    case 0x20: oled.mode = oled.par[0] & 3; if (oled.mode == 3) oled.mode = 2; break;
    case 0x21:
        oled.col_start = oled.par[0] & 127; oled.col_end = oled.par[1] & 127;
        oled.col = oled.col_start; break;
    case 0x22:
        oled.page_start = oled.par[0] & 7; oled.page_end = oled.par[1] & 7;
        oled.page = oled.page_start; break;
    case 0x81: oled.contrast = oled.par[0]; oled.dirty = true; break;
    default: break;
    }
}

static void oled_command(uint8_t b)
{
    if (oled.need) {
        oled.par[oled.got++] = b;
        if (oled.got >= oled.need) { oled.need = 0; oled_exec(); }
        return;
    }
    oled.cmd = b;
    oled.got = 0;
    if (b <= 0x0F) { oled.col = (oled.col & 0xF0) | b; oled.pm_col = oled.col; return; }
    if (b >= 0x10 && b <= 0x1F) { oled.col = (oled.col & 0x0F) | ((b & 0x0F) << 4); oled.pm_col = oled.col; return; }
    if (b >= 0xB0 && b <= 0xB7) { oled.page = b & 7; return; }
    if (b >= 0x40 && b <= 0x7F) return;          /* display start line */
    switch (b) {
    case 0x20: case 0x81: case 0x8D: case 0xA8: case 0xD3: case 0xD5:
    case 0xD9: case 0xDA: case 0xDB: case 0xD6:
        oled.need = 1; break;
    case 0x21: case 0x22: case 0xA3:
        oled.need = 2; break;
    case 0x26: case 0x27:
        oled.need = 6; break;
    case 0x29: case 0x2A:
        oled.need = 5; break;
    case 0xAE: oled.on = 0; oled.dirty = true; break;
    case 0xAF: oled.on = 1; oled.dirty = true; break;
    case 0xA6: oled.invert = 0; oled.dirty = true; break;
    case 0xA7: oled.invert = 1; oled.dirty = true; break;
    case 0xA4: oled.all_on = 0; oled.dirty = true; break;
    case 0xA5: oled.all_on = 1; oled.dirty = true; break;
    case 0xA0: oled.segremap = 0; oled.dirty = true; break;
    case 0xA1: oled.segremap = 1; oled.dirty = true; break;
    case 0xC0: oled.comscan = 0; oled.dirty = true; break;
    case 0xC8: oled.comscan = 1; oled.dirty = true; break;
    default: break;                              /* scroll on/off, nop, ... */
    }
}

static void oled_byte(uint8_t b)
{
    if (oled.ctrl_expected) {
        oled.co = (b & 0x80) != 0;
        oled.dc = (b & 0x40) != 0;
        oled.ctrl_expected = false;
        return;
    }
    if (oled.dc) oled_data(b);
    else oled_command(b);
    if (oled.co) oled.ctrl_expected = true;
}

bool board_oled_take(uint8_t fb[1024], uint8_t flags[4])
{
    if (!oled.dirty) return false;
    oled.dirty = false;
    memcpy(fb, oled.ram, 1024);
    flags[0] = (uint8_t)(oled.on | (oled.invert << 1) | (oled.all_on << 2));
    flags[1] = (uint8_t)(oled.segremap ? 0 : 1);   /* 1 = mirror X */
    flags[2] = (uint8_t)(oled.comscan ? 0 : 1);    /* 1 = mirror Y */
    flags[3] = (uint8_t)oled.contrast;
    return true;
}

/* ------------------------------------------------------------ I2C bus */
static int i2c_dev;

bool i2c_start(uint8_t addr7, bool read)
{
    (void)read;
    if (g_snap.board_kind == BOARD_UNO) { i2c_dev = 0; return false; }   /* nothing on the bus */
    i2c_dev = addr7 == 0x20 ? 1 : (addr7 == 0x3C ? 2 : 0);
    if (i2c_dev == 2) oled.ctrl_expected = true;
    return i2c_dev != 0;
}

bool i2c_write(uint8_t b)
{
    if (i2c_dev == 1) { pcf_latch = b; return true; }
    if (i2c_dev == 2) { oled_byte(b); return true; }
    return false;
}

uint8_t i2c_read(bool ack)
{
    (void)ack;
    if (i2c_dev == 1) return pcf_read();
    if (i2c_dev == 2) return oled.on ? 0x00 : 0x40;  /* status byte */
    return 0xFF;
}

void i2c_stop(void) { i2c_dev = 0; }

/* ------------------------------------------------------------ WS2812B */
static uint8_t rgb_pending[12], rgb_shown[12];

void board_rgb_set(int i, uint8_t r, uint8_t g, uint8_t b)
{
    if (i < 0 || i > 3) return;
    rgb_pending[i * 3] = r;
    rgb_pending[i * 3 + 1] = g;
    rgb_pending[i * 3 + 2] = b;
}

void board_rgb_show(void) { memcpy(rgb_shown, rgb_pending, 12); }

void board_fill_outputs(uint8_t rgb[12], uint8_t *buzzer, uint8_t *pcf)
{
    memcpy(rgb, rgb_shown, 12);
    *buzzer = (pcf_latch & 0x20) ? 0 : 1;   /* P5 low = buzzer on */
    *pcf = pcf_latch;
}

/* ------------------------------------------------------------ pins */
int board_pin_drive(int pin, uint64_t t)
{
    if (pin >= 0 && pin < 32 && ((g_snap.ext_drive >> pin) & 1)) return (int)((g_snap.ext_level >> pin) & 1);
    if (g_snap.board_kind == BOARD_UNO) return pin == 0 ? 1 : -1;
    switch (pin) {
    case 0:  return 1;                                   /* RX idles high */
    case 2:  return (t >= echo_rise && t < echo_fall) ? 1 : 0;
    case 4:  return ir_at(t);
    case 11: return tlc_cs ? -1 : tlc_dout;
    default: return -1;
    }
}

uint64_t board_next_edge(int pin, uint64_t t)
{
    if (g_snap.board_kind == BOARD_UNO) return NEVER;   /* inputs change only between milliseconds */
    if (pin == 2) {
        if (echo_rise != NEVER && echo_rise > t) return echo_rise;
        if (echo_fall > t) return echo_fall;
        return NEVER;
    }
    if (pin == 4) {
        ir_at(t);
        return ir_i < ir_n ? ir_t[ir_i] : NEVER;
    }
    return NEVER;
}

uint64_t board_next_edge_any(uint64_t t)
{
    uint64_t a = board_next_edge(2, t), b = board_next_edge(4, t);
    return a < b ? a : b;
}

void board_output_edge(int pin, int level, uint64_t t)
{
    if (g_snap.board_kind == BOARD_UNO) return;   /* LEDs: the host reads the pin levels */
    switch (pin) {
    case 3:
        if (level) trig_rise = t;
        else { sr04_trigger(t); trig_rise = NEVER; }
        break;
    case 10:
        if (!level) {
            tlc_cs = 0;
            tlc_clocks = 0;
            tlc_addr = 0;
            tlc_out = tlc_prev;
            tlc_dout = (tlc_out >> 9) & 1;
        } else {
            if (!tlc_cs && tlc_clocks >= 10) tlc_prev = tlc_convert(tlc_addr & 0x0F);
            tlc_cs = 1;
        }
        break;
    case 13:
        if (tlc_cs) break;
        if (level) {
            if (tlc_clocks < 4) tlc_addr = (uint16_t)((tlc_addr << 1) | (core_pin_input(12) & 1));
        } else {
            tlc_clocks++;
            tlc_dout = tlc_clocks < 10 ? (tlc_out >> (9 - tlc_clocks)) & 1 : 0;
        }
        break;
    case 9:
        if (!level) oled_reset();
        break;
    default:
        break;
    }
}

uint16_t board_adc(int channel)
{
    (void)channel;   /* A6/A7 are not connected on the Spark */
    return 0;
}

void board_on_snapshot(void)
{
    if (g_snap.ir_kind) ir_schedule(g_snap.ir_kind, g_snap.ir_addr, g_snap.ir_cmd);
    g_snap.ir_kind = 0;
}

void board_reset(void)
{
    trig_rise = NEVER;
    echo_rise = NEVER;
    echo_fall = 0;
    ir_n = ir_i = 0;
    ir_level = 1;
    ir_end = 0;
    tlc_cs = 1;
    tlc_clocks = 0;
    tlc_prev = 0;
    pcf_latch = 0xFF;
    oled_reset();
    oled.dirty = false;
    memset(rgb_pending, 0, sizeof rgb_pending);
    memset(rgb_shown, 0, sizeof rgb_shown);
}
