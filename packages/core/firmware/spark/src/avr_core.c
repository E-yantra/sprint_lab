/*
 * avr_core.c - ATmega328P peripheral emulation on a virtual 16 MHz clock.
 *
 * How register access works
 * -------------------------
 * Every register macro (PORTB, TCCR1B, ...) expands to *avr_io8(addr).  That
 * call
 *   1. "commits" the previous access: any register whose value differs from
 *      the shadow copy was written by the program, so its side effect runs
 *      (pin change, timer reconfiguration, start ADC conversion, ...);
 *   2. advances the virtual clock by a few cycles (IO8_CYCLES), running timers,
 *      external waveforms, the 1 ms lock-step with the physics engine and any
 *      pending interrupt service routines;
 *   3. refreshes hardware-owned values (PINx, TCNTx, flags) and returns a
 *      pointer to the register storage.
 *
 * Known approximations (documented for students in docs/REGISTERS.md):
 *   - Plain C computation takes no simulated time; HAL calls and register
 *     accesses advance the clock.  If main() spins without touching hardware
 *     (e.g. waiting for a volatile flag), the ticker thread in sim_thread.c
 *     keeps time and interrupts running.
 *   - Reading TIFRx / EIFR / PCIFR clears the flags that were read (a real AVR
 *     needs a write of 1).  Writing 1 also clears them, so both idioms work.
 *   - PWM output is modelled by duty cycle, not individual edges.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>
#include "sim_internal.h"
#include "avr/io.h"

/* Register addresses (the io.h macros expand to function calls, so the core
 * uses plain numbers). */
enum {
    A_PINB = 0x23, A_DDRB, A_PORTB, A_PINC, A_DDRC, A_PORTC, A_PIND, A_DDRD, A_PORTD,
    A_TIFR0 = 0x35, A_TIFR1 = 0x36, A_TIFR2 = 0x37, A_PCIFR = 0x3B, A_EIFR = 0x3C, A_EIMSK = 0x3D,
    A_TCCR0A = 0x44, A_TCCR0B = 0x45, A_TCNT0 = 0x46, A_OCR0A = 0x47, A_OCR0B = 0x48,
    A_SREG = 0x5F, A_PCICR = 0x68, A_EICRA = 0x69, A_PCMSK0 = 0x6B, A_PCMSK1 = 0x6C, A_PCMSK2 = 0x6D,
    A_TIMSK0 = 0x6E, A_TIMSK1 = 0x6F, A_TIMSK2 = 0x70,
    A_ADCL = 0x78, A_ADCH = 0x79, A_ADCSRA = 0x7A, A_ADCSRB = 0x7B, A_ADMUX = 0x7C,
    A_TCCR1A = 0x80, A_TCCR1B = 0x81, A_TCCR1C = 0x82, A_TCNT1L = 0x84, A_TCNT1H = 0x85,
    A_ICR1L = 0x86, A_ICR1H = 0x87, A_OCR1AL = 0x88, A_OCR1AH = 0x89, A_OCR1BL = 0x8A, A_OCR1BH = 0x8B,
    A_TCCR2A = 0xB0, A_TCCR2B = 0xB1, A_TCNT2 = 0xB2, A_OCR2A = 0xB3, A_OCR2B = 0xB4,
    A_TWBR = 0xB8, A_TWSR = 0xB9, A_TWAR = 0xBA, A_TWDR = 0xBB, A_TWCR = 0xBC,
    A_UCSR0A = 0xC0, A_UCSR0B = 0xC1, A_UCSR0C = 0xC2, A_UBRR0L = 0xC4, A_UBRR0H = 0xC5, A_UDR0 = 0xC6
};

#define FLAG_CANARY 0x80    /* unused bit 7 of TIFRx/EIFR/PCIFR: detects direct writes */
#define TWCR_CANARY 0x02    /* unused bit 1 of TWCR */

uint64_t g_now;
static uint64_t next_sync;
static union { uint8_t b[256]; uint16_t w[128]; } io;
static uint8_t shadow[256];
static int last_access = -1;
static int isr_depth;
static void (*isr_table[_VECTORS_SIZE])(void);
static bool pins_dirty;
static bool in_sync;

static inline void hw_set(uint16_t a, uint8_t v) { io.b[a] = v; shadow[a] = v; }
static inline uint16_t rd16(uint16_t a) { return (uint16_t)(io.b[a] | (io.b[a + 1] << 8)); }

static void advance(uint64_t cost);
static void dispatch(void);

/* ======================================================= warnings */
static uint8_t warned[64];
void core_warn_once(int id, const char *fmt, ...)
{
    if (id < 0 || id >= 512) id = 511;
    if (warned[id >> 3] & (1 << (id & 7))) return;
    warned[id >> 3] |= (uint8_t)(1 << (id & 7));
    va_list ap;
    va_start(ap, fmt);
    fprintf(stderr, "[sim warning] ");
    vfprintf(stderr, fmt, ap);
    fprintf(stderr, "\n");
    va_end(ap);
}

/* ======================================================= pins */
static int pin_base(int pin) { return pin < 8 ? A_PIND : (pin < 14 ? A_PINB : A_PINC); }
static int pin_bit(int pin)  { return pin < 8 ? pin : (pin < 14 ? pin - 8 : pin - 14); }

static float    out_frac[NUM_PINS];   /* level a load sees 0..1 (PWM duty; 1 for an input with its pull-up on), -1 = floating input */
static int      out_level[NUM_PINS];  /* digital output level, -1 = input */
static int      last_level[NUM_PINS]; /* level seen at last scan (edge detection) */
static double   acc_high[NUM_PINS];
static uint64_t acc_t0[NUM_PINS];
static uint64_t acc_start;
static float    pin_avg[NUM_PINS];

/* ======================================================= timers */
enum { T_NORMAL, T_CTC, T_FAST, T_PC };

typedef struct {
    int id;
    uint16_t a_tccra, a_tccrb, a_tcnt, a_ocra, a_ocrb, a_timsk, a_tifr;
    bool wide;
    uint32_t prescale;
    int type;
    uint32_t top, period, s;
    uint64_t last;
} avr_timer;

static avr_timer T[3] = {
    {0, A_TCCR0A, A_TCCR0B, A_TCNT0, A_OCR0A, A_OCR0B, A_TIMSK0, A_TIFR0, false, 0, 0, 0, 0, 0, 0},
    {1, A_TCCR1A, A_TCCR1B, A_TCNT1L, A_OCR1AL, A_OCR1BL, A_TIMSK1, A_TIFR1, true, 0, 0, 0, 0, 0, 0},
    {2, A_TCCR2A, A_TCCR2B, A_TCNT2, A_OCR2A, A_OCR2B, A_TIMSK2, A_TIFR2, false, 0, 0, 0, 0, 0, 0},
};

static uint32_t t_ocr(const avr_timer *t, uint16_t a) { return t->wide ? rd16(a) : io.b[a]; }

static uint32_t t_value(const avr_timer *t)
{
    if (t->type == T_PC && t->s > t->top) return t->period - t->s;
    return t->s;
}

static uint64_t t_dist(const avr_timer *t, uint32_t pos)
{
    if (t->period == 0) return NEVER;
    uint32_t d = (pos + t->period - t->s) % t->period;
    return d ? d : t->period;
}

/* ticks until the counter next takes value v */
static uint64_t t_dist_value(const avr_timer *t, uint32_t v)
{
    if (v > t->top) return NEVER;
    if (t->type != T_PC || v == 0 || v == t->top) return t_dist(t, v);
    uint64_t a = t_dist(t, v), b = t_dist(t, t->period - v);
    return a < b ? a : b;
}

static uint64_t t_dist_ovf(const avr_timer *t)
{
    uint32_t max = t->wide ? 0xFFFF : 0xFF;
    switch (t->type) {
    case T_NORMAL: return t_dist(t, 0);
    case T_CTC:    return t->top == max ? t_dist(t, 0) : NEVER;
    case T_FAST:   return t_dist(t, t->top);
    default:       return t_dist(t, 0);
    }
}

static void t_reconfig(avr_timer *t)
{
    static const uint32_t ps01[8] = {0, 1, 8, 64, 256, 1024, 0, 0};
    static const uint32_t ps2[8]  = {0, 1, 8, 32, 64, 128, 256, 1024};
    uint32_t cnt = t_value(t);
    uint8_t a = io.b[t->a_tccra], b = io.b[t->a_tccrb];
    uint32_t ps = (t->id == 2 ? ps2 : ps01)[b & 7];
    if ((b & 7) >= 6 && t->id != 2)
        core_warn_once(10 + t->id, "Timer%d external clock source is not simulated", t->id);
    if (ps != t->prescale) { t->prescale = ps; t->last = g_now; }

    uint32_t max = t->wide ? 0xFFFF : 0xFF;
    if (!t->wide) {
        int wgm = ((b >> 3) & 1) << 2 | (a & 3);
        switch (wgm) {
        case 1: t->type = T_PC;   t->top = 0xFF; break;
        case 2: t->type = T_CTC;  t->top = io.b[t->a_ocra]; break;
        case 3: t->type = T_FAST; t->top = 0xFF; break;
        case 5: t->type = T_PC;   t->top = io.b[t->a_ocra]; break;
        case 7: t->type = T_FAST; t->top = io.b[t->a_ocra]; break;
        default: t->type = T_NORMAL; t->top = 0xFF; break;
        }
    } else {
        int wgm = ((b >> 3) & 3) << 2 | (a & 3);
        uint32_t icr = rd16(A_ICR1L), ocra = rd16(A_OCR1AL);
        switch (wgm) {
        case 1: t->type = T_PC; t->top = 0xFF; break;
        case 2: t->type = T_PC; t->top = 0x1FF; break;
        case 3: t->type = T_PC; t->top = 0x3FF; break;
        case 4: t->type = T_CTC; t->top = ocra; break;
        case 5: t->type = T_FAST; t->top = 0xFF; break;
        case 6: t->type = T_FAST; t->top = 0x1FF; break;
        case 7: t->type = T_FAST; t->top = 0x3FF; break;
        case 8: case 10: t->type = T_PC; t->top = icr; break;
        case 9: case 11: t->type = T_PC; t->top = ocra; break;
        case 12: t->type = T_CTC; t->top = icr; break;
        case 14: t->type = T_FAST; t->top = icr; break;
        case 15: t->type = T_FAST; t->top = ocra; break;
        default: t->type = T_NORMAL; t->top = 0xFFFF; break;
        }
    }
    if (t->top > max) t->top = max;
    if (t->type == T_PC) t->period = t->top ? 2 * t->top : 1;
    else t->period = t->top + 1;
    t->s = cnt <= t->top ? cnt : 0;
}

static void t_set_count(avr_timer *t, uint32_t v)
{
    t->s = v <= t->top ? v : 0;
    t->last = g_now;
}

static void t_process(avr_timer *t, uint64_t now)
{
    if (!t->prescale) { t->last = now; return; }
    if (now <= t->last) return;
    uint64_t ticks = (now - t->last) / t->prescale;
    if (!ticks) return;
    t->last += ticks * t->prescale;
    uint8_t fl = 0;
    if (ticks >= t_dist_ovf(t)) fl |= 1;
    if (ticks >= t_dist_value(t, t_ocr(t, t->a_ocra))) fl |= 2;
    if (ticks >= t_dist_value(t, t_ocr(t, t->a_ocrb))) fl |= 4;
    t->s = (uint32_t)((t->s + ticks % t->period) % t->period);
    if (fl) hw_set(t->a_tifr, io.b[t->a_tifr] | fl);
}

static uint64_t t_next_event(const avr_timer *t)
{
    if (!t->prescale) return NEVER;
    uint8_t m = io.b[t->a_timsk];
    uint64_t d = NEVER, x;
    if ((m & 1) && (x = t_dist_ovf(t)) < d) d = x;
    if ((m & 2) && (x = t_dist_value(t, t_ocr(t, t->a_ocra))) < d) d = x;
    if ((m & 4) && (x = t_dist_value(t, t_ocr(t, t->a_ocrb))) < d) d = x;
    if (d == NEVER) return NEVER;
    return t->last + d * t->prescale;
}

/* duty cycle forced onto an OC pin by the timer, or -1 if the pin is a plain port pin */
static float pwm_frac(int pin)
{
    int tn, ch;
    switch (pin) {
    case 6:  tn = 0; ch = 0; break;
    case 5:  tn = 0; ch = 1; break;
    case 9:  tn = 1; ch = 0; break;
    case 10: tn = 1; ch = 1; break;
    case 11: tn = 2; ch = 0; break;
    case 3:  tn = 2; ch = 1; break;
    default: return -1;
    }
    const avr_timer *t = &T[tn];
    int com = (io.b[t->a_tccra] >> (ch ? 4 : 6)) & 3;
    if (!com) return -1;
    uint32_t ocr = t_ocr(t, ch ? t->a_ocrb : t->a_ocra);
    bool top_is_ocra = (!t->wide && (io.b[t->a_tccrb] & 0x08)) ||
                       (t->wide && ((io.b[t->a_tccrb] >> 3) & 3) == 3 && (io.b[t->a_tccra] & 3) == 3) ||
                       (t->wide && ((io.b[t->a_tccrb] >> 3) & 3) == 2 && (io.b[t->a_tccra] & 3) == 3);
    if (!t->prescale) return com == 3 ? 1.0f : 0.0f;
    float f;
    switch (t->type) {
    case T_NORMAL:
    case T_CTC:
        return com == 1 ? 0.5f : (com == 2 ? 0.0f : 1.0f);
    case T_FAST:
        if (com == 1) return (ch == 0 && top_is_ocra) ? 0.5f : -1;
        f = ocr >= t->top ? 1.0f : (float)(ocr + 1) / (float)(t->top + 1);
        return com == 2 ? f : 1.0f - f;
    default: /* phase correct */
        if (com == 1) return (ch == 0 && top_is_ocra) ? 0.5f : -1;
        f = t->top ? (float)(ocr > t->top ? t->top : ocr) / (float)t->top : 0.0f;
        return com == 2 ? f : 1.0f - f;
    }
}

/* ======================================================= pin logic */
int core_pin_input(int pin)
{
    if (pin < 0 || pin >= NUM_PINS) return 0;
    if (out_level[pin] >= 0) return out_level[pin];
    int d = board_pin_drive(pin, g_now);
    if (d >= 0) return d;
    int base = pin_base(pin), bit = pin_bit(pin);
    if (io.b[base + 2] & (1 << bit)) return 1;          /* internal pull-up */
    if (pin == 18 || pin == 19) return 1;               /* I2C lines have external pull-ups */
    return 0;                                           /* floating reads low */
}

static void update_outputs(void)
{
    pins_dirty = false;
    for (int p = 0; p < NUM_PINS; p++) {
        int base = pin_base(p), bit = pin_bit(p);
        float f;
        int lvl;
        if (io.b[base + 1] & (1 << bit)) {
            float pf = pwm_frac(p);
            if (pf >= 0) { f = pf; lvl = pf >= 0.5f; }
            else { lvl = (io.b[base + 2] >> bit) & 1; f = (float)lvl; }
        } else if (io.b[base + 2] & (1 << bit)) {
            /* An input with its internal pull-up on (digitalWrite(pin, HIGH) on
             * an input): a high-impedance load such as the TB6612's direction
             * inputs reads it as high, as on the real board. Waveshare's demos
             * never set BIN1/BIN2 as outputs and still drive the right motor
             * this way. It is still an input: nothing here drives the pin. */
            f = 1.0f;
            lvl = -1;
        } else {
            f = -1;
            lvl = -1;
        }
        if (f != out_frac[p]) {
            if (out_frac[p] > 0) acc_high[p] += out_frac[p] * (double)(g_now - acc_t0[p]);
            acc_t0[p] = g_now;
            out_frac[p] = f;
        }
        out_level[p] = lvl;
    }
}

static void pin_edge_flags(int pin, int lvl)
{
    if (pin == 2 || pin == 3) {
        int n = pin - 2;
        int mode = (io.b[A_EICRA] >> (2 * n)) & 3;
        if (mode == 1 || (mode == 2 && !lvl) || (mode == 3 && lvl))
            hw_set(A_EIFR, io.b[A_EIFR] | (1 << n));
    }
    int g = pin < 8 ? 2 : (pin < 14 ? 0 : 1);
    int bit = pin_bit(pin);
    if (io.b[A_PCMSK0 + g] & (1 << bit))
        hw_set(A_PCIFR, io.b[A_PCIFR] | (1 << g));
}

static void scan_pins(void)
{
    for (int pass = 0; pass < 2; pass++) {
        bool changed = false;
        for (int p = 0; p < NUM_PINS; p++) {
            int lvl = core_pin_input(p);
            if (lvl != last_level[p]) {
                last_level[p] = lvl;
                changed = true;
                pin_edge_flags(p, lvl);
                if (out_level[p] >= 0) board_output_edge(p, lvl, g_now);
            }
        }
        if (!changed) break;
    }
}

static void settle(void)
{
    if (pins_dirty) update_outputs();
    scan_pins();
}

float core_pin_average(int pin) { return (pin >= 0 && pin < NUM_PINS) ? pin_avg[pin] : 0.0f; }

static void finalize_averages(void)
{
    double span = (double)(g_now - acc_start);
    for (int p = 0; p < NUM_PINS; p++) {
        if (out_frac[p] > 0) acc_high[p] += out_frac[p] * (double)(g_now - acc_t0[p]);
        pin_avg[p] = span > 0 ? (float)(acc_high[p] / span) : (out_frac[p] > 0 ? out_frac[p] : 0);
        acc_high[p] = 0;
        acc_t0[p] = g_now;
    }
    acc_start = g_now;
}

/* ======================================================= ADC */
static uint64_t adc_done_at = NEVER;
static bool adc_first = true;

static uint16_t adc_value(int ch)
{
    if (ch <= 5) {
        int pin = 14 + ch;
        if (out_level[pin] >= 0) return out_level[pin] ? 1023 : 0;
        return core_pin_input(pin) ? 1023 : 0;
    }
    if (ch <= 7) return board_adc(ch);
    if (ch == 8) return 352;        /* temperature sensor ~25 C */
    if (ch == 14) return 225;       /* 1.1 V bandgap */
    return 0;
}

static void adc_start(void)
{
    static const uint32_t ps[8] = {2, 2, 4, 8, 16, 32, 64, 128};
    uint32_t p = ps[io.b[A_ADCSRA] & 7];
    adc_done_at = g_now + (uint64_t)(adc_first ? 25 : 13) * p;
    adc_first = false;
}

static void adc_process(void)
{
    if (g_now < adc_done_at) return;
    adc_done_at = NEVER;
    uint16_t v = adc_value(io.b[A_ADMUX] & 0x0F);
    if (io.b[A_ADMUX] & (1 << ADLAR)) v <<= 6;
    hw_set(A_ADCL, v & 0xFF);
    hw_set(A_ADCH, v >> 8);
    uint8_t s = io.b[A_ADCSRA];
    s = (uint8_t)((s & ~(1 << ADSC)) | (1 << ADIF));
    hw_set(A_ADCSRA, s);
    if ((s & (1 << ADATE)) && (io.b[A_ADCSRB] & 7) == 0 && (s & (1 << ADEN))) {
        hw_set(A_ADCSRA, s | (1 << ADSC));
        adc_start();
    }
}

/* ======================================================= TWI (I2C master) */
enum { TW_IDLE, TW_ADDR, TW_MT, TW_MR, TW_NACK };
static uint64_t twi_done_at = NEVER;
static uint8_t twi_status = 0xF8, twi_rx;
static bool twi_rx_has, twi_bus;
static int twi_phase = TW_IDLE;

static uint64_t twi_bit_cycles(void)
{
    uint32_t presc = 1u << (2 * (io.b[A_TWSR] & 3));
    return 16 + 2ull * io.b[A_TWBR] * presc;
}

static void twi_action(uint8_t v)
{
    uint64_t bit = twi_bit_cycles();
    uint64_t dur = 9 * bit;
    hw_set(A_TWCR, (uint8_t)(v & ~(1 << TWINT)));
    if (!(v & (1 << TWEN))) return;
    if (v & (1 << TWSTA)) {
        twi_status = twi_bus ? 0x10 : 0x08;
        twi_bus = true;
        twi_phase = TW_ADDR;
        dur = 2 * bit;
    } else if (v & (1 << TWSTO)) {
        if (twi_bus) i2c_stop();
        twi_bus = false;
        twi_phase = TW_IDLE;
        hw_set(A_TWCR, (uint8_t)(v & ~((1 << TWINT) | (1 << TWSTO))));
        hw_set(A_TWSR, (io.b[A_TWSR] & 3) | 0xF8);
        return;
    } else {
        switch (twi_phase) {
        case TW_ADDR: {
            uint8_t sla = io.b[A_TWDR];
            bool rd = sla & 1;
            bool ack = i2c_start(sla >> 1, rd);
            twi_status = rd ? (ack ? 0x40 : 0x48) : (ack ? 0x18 : 0x20);
            twi_phase = ack ? (rd ? TW_MR : TW_MT) : TW_NACK;
            break;
        }
        case TW_MT: {
            bool ack = i2c_write(io.b[A_TWDR]);
            twi_status = ack ? 0x28 : 0x30;
            break;
        }
        case TW_MR: {
            bool ack = (v & (1 << TWEA)) != 0;
            twi_rx = i2c_read(ack);
            twi_rx_has = true;
            twi_status = ack ? 0x50 : 0x58;
            break;
        }
        default:
            twi_status = 0xF8;
            dur = bit;
            break;
        }
    }
    twi_done_at = g_now + dur;
}

static void twi_process(void)
{
    if (g_now < twi_done_at) return;
    twi_done_at = NEVER;
    hw_set(A_TWSR, (io.b[A_TWSR] & 3) | twi_status);
    if (twi_rx_has) { hw_set(A_TWDR, twi_rx); twi_rx_has = false; }
    hw_set(A_TWCR, io.b[A_TWCR] | (1 << TWINT));
}

/* ======================================================= USART0 */
static uint32_t uart_baud = 115200;
static uint64_t uart_tx_end;
static bool uart_txc, uart_txc_pending;
static uint8_t rx_buf[256];
static int rx_head, rx_tail;

static uint64_t uart_char_cycles(void) { return (uint64_t)F_CPU * 10 / (uart_baud ? uart_baud : 9600); }

void uart_begin(uint32_t baud) { uart_baud = baud ? baud : 9600; }

void uart_tx(uint8_t b)
{
    uint64_t cc = uart_char_cycles();
    if (uart_tx_end < g_now) uart_tx_end = g_now;
    /* Arduino's HardwareSerial has a 64 byte TX buffer: block only when it is full */
    if (uart_tx_end - g_now > 64 * cc) sim_delay_cycles(uart_tx_end - g_now - 64 * cc);
    uart_tx_end += cc;
    net_serial_out(b);
}

static void uart_reg_tx(uint8_t b)
{
    if (!(io.b[A_UCSR0B] & (1 << TXEN0))) {
        core_warn_once(20, "UDR0 written but transmitter not enabled (set TXEN0 in UCSR0B)");
        return;
    }
    uint64_t cc = uart_char_cycles();
    if (uart_tx_end < g_now) uart_tx_end = g_now;
    uart_tx_end += cc;
    uart_txc_pending = true;
    uart_txc = false;
    net_serial_out(b);
}

static void uart_reg_config(void)
{
    uint16_t ubrr = rd16(A_UBRR0L) & 0x0FFF;
    uint32_t div = (io.b[A_UCSR0A] & (1 << U2X0)) ? 8 : 16;
    uart_baud = (uint32_t)(F_CPU / (div * (ubrr + 1UL)));
}

void uart_flush(void)
{
    if (uart_tx_end > g_now) sim_delay_cycles(uart_tx_end - g_now);
}

int uart_rx_available(void) { return (rx_head - rx_tail) & 255; }
int uart_rx_peek(void) { return uart_rx_available() ? rx_buf[rx_tail] : -1; }
int uart_rx_read(void)
{
    if (!uart_rx_available()) return -1;
    int c = rx_buf[rx_tail];
    rx_tail = (rx_tail + 1) & 255;
    return c;
}
void uart_rx_push(const uint8_t *d, int n)
{
    for (int i = 0; i < n; i++) {
        if (((rx_head + 1) & 255) == rx_tail) break;   /* overflow: drop */
        rx_buf[rx_head] = d[i];
        rx_head = (rx_head + 1) & 255;
    }
}

/* ======================================================= commit / refresh */
static void on_read(int a)
{
    switch (a) {
    case A_TIFR0: case A_TIFR1: case A_TIFR2: case A_EIFR: case A_PCIFR:
        hw_set(a, FLAG_CANARY);
        break;
    case A_UDR0:
        uart_rx_read();
        break;
    default:
        break;
    }
}

static void on_write(int a, uint8_t old, uint8_t nw)
{
    switch (a) {
    case A_PINB: case A_PINC: case A_PIND:
        hw_set(a, old);
        hw_set(a + 2, io.b[a + 2] ^ nw);        /* writing 1 to PINxn toggles PORTxn */
        pins_dirty = true;
        break;
    case A_DDRB: case A_PORTB: case A_DDRC: case A_PORTC: case A_DDRD: case A_PORTD:
        pins_dirty = true;
        break;
    case A_TIFR0: case A_TIFR1: case A_TIFR2: case A_EIFR: case A_PCIFR:
        hw_set(a, (uint8_t)((old & ~nw & 0x7F) | FLAG_CANARY));
        break;
    case A_TCCR0A: case A_TCCR0B: case A_OCR0A: case A_OCR0B: case A_TIMSK0:
        t_reconfig(&T[0]); pins_dirty = true; break;
    case A_TCCR1A: case A_TCCR1B: case A_OCR1AL: case A_OCR1AH: case A_OCR1BL: case A_OCR1BH:
    case A_ICR1L: case A_ICR1H: case A_TIMSK1:
        t_reconfig(&T[1]); pins_dirty = true; break;
    case A_TCCR2A: case A_TCCR2B: case A_OCR2A: case A_OCR2B: case A_TIMSK2:
        t_reconfig(&T[2]); pins_dirty = true; break;
    case A_TCNT0: t_set_count(&T[0], nw); break;
    case A_TCNT2: t_set_count(&T[2], nw); break;
    case A_TCNT1L: case A_TCNT1H: t_set_count(&T[1], rd16(A_TCNT1L)); break;
    case A_ADCSRA: {
        uint8_t v = nw;
        v = (uint8_t)((v & ~(1 << ADIF)) | ((nw & (1 << ADIF)) ? 0 : (old & (1 << ADIF))));
        if (!(v & (1 << ADEN))) {
            v &= (uint8_t)~(1 << ADSC);
            adc_done_at = NEVER;
            adc_first = true;
        } else if ((v & (1 << ADSC)) && adc_done_at == NEVER) {
            hw_set(a, v);
            adc_start();
        }
        hw_set(a, v);
        break;
    }
    case A_ADCL: case A_ADCH:
        hw_set(a, old);
        break;
    case A_TWCR: {
        uint8_t v = (uint8_t)(nw & ~TWCR_CANARY);
        if (v & (1 << TWINT)) twi_action(v);
        else hw_set(a, (uint8_t)((v & ~(1 << TWINT)) | (old & (1 << TWINT))));
        break;
    }
    case A_TWSR:
        hw_set(a, (uint8_t)((old & 0xF8) | (nw & 3)));
        break;
    case A_UDR0:
        uart_reg_tx(nw);
        break;
    case A_UCSR0A: {
        uint8_t v = (uint8_t)((old & 0xFC) | (nw & 3));
        if (nw & (1 << TXC0)) uart_txc = false;
        hw_set(a, v);
        uart_reg_config();
        break;
    }
    case A_UCSR0B: case A_UBRR0L: case A_UBRR0H:
        uart_reg_config();
        break;
    default:
        break;
    }
}

static void commit(void)
{
    if (last_access >= 0) {
        int a = last_access;
        last_access = -1;
        if (io.b[a] == shadow[a]) on_read(a);
    }
    if (memcmp(io.b + 0x20, shadow + 0x20, 0xE0) == 0) return;
    for (int a = 0x20; a < 0x100; a++) {
        if (io.b[a] != shadow[a]) {
            uint8_t old = shadow[a], nw = io.b[a];
            shadow[a] = nw;
            on_write(a, old, nw);
        }
    }
}

static void refresh(void)
{
    for (int port = 0; port < 3; port++) {
        static const int first_pin[3] = {8, 14, 0};  /* B, C, D */
        static const int npins[3] = {6, 6, 8};
        uint8_t v = 0;
        for (int i = 0; i < npins[port]; i++)
            if (core_pin_input(first_pin[port] + i)) v |= (uint8_t)(1 << i);
        hw_set((uint16_t)(A_PINB + 3 * port), v);
    }
    hw_set(A_TCNT0, (uint8_t)t_value(&T[0]));
    uint32_t c1 = t_value(&T[1]);
    hw_set(A_TCNT1L, c1 & 0xFF);
    hw_set(A_TCNT1H, (c1 >> 8) & 0xFF);
    hw_set(A_TCNT2, (uint8_t)t_value(&T[2]));
    hw_set(A_TIFR0, io.b[A_TIFR0] | FLAG_CANARY);
    hw_set(A_TIFR1, io.b[A_TIFR1] | FLAG_CANARY);
    hw_set(A_TIFR2, io.b[A_TIFR2] | FLAG_CANARY);
    hw_set(A_EIFR, io.b[A_EIFR] | FLAG_CANARY);
    hw_set(A_PCIFR, io.b[A_PCIFR] | FLAG_CANARY);
    hw_set(A_TWCR, io.b[A_TWCR] | TWCR_CANARY);

    uint64_t cc = uart_char_cycles();
    uint8_t u = io.b[A_UCSR0A] & 0x1F;
    if (uart_tx_end <= g_now + cc) u |= 1 << UDRE0;
    if (uart_txc) u |= 1 << TXC0;
    if (uart_rx_available()) u |= 1 << RXC0;
    hw_set(A_UCSR0A, u);
}

/* ======================================================= time */
static uint64_t next_event(void)
{
    uint64_t t = NEVER, x;
    for (int i = 0; i < 3; i++) if ((x = t_next_event(&T[i])) < t) t = x;
    if (adc_done_at < t) t = adc_done_at;
    if (twi_done_at < t) t = twi_done_at;
    if (uart_txc_pending && uart_tx_end < t) t = uart_tx_end;
    if ((x = board_next_edge_any(g_now)) < t) t = x;
    return t;
}

static void process_to(uint64_t t)
{
    for (int i = 0; i < 3; i++) t_process(&T[i], t);
    if (t > g_now) g_now = t;
    adc_process();
    twi_process();
    if (uart_txc_pending && g_now >= uart_tx_end) { uart_txc_pending = false; uart_txc = true; }
    scan_pins();
}

static void do_sync(void)
{
    in_sync = true;
    finalize_averages();
    next_sync += SYNC_CYCLES;
    net_sync();
    board_on_snapshot();
    in_sync = false;
    scan_pins();
}

static void advance(uint64_t cost)
{
    uint64_t target = g_now + cost;
    for (;;) {
        uint64_t t = target;
        if (next_sync < t) t = next_sync;
        uint64_t ev = next_event();
        if (ev < t) t = ev;
        if (t < g_now) t = g_now;
        process_to(t);
        if (g_now >= next_sync) do_sync();
        dispatch();
        if (g_now >= target) break;
    }
}

uint64_t core_next_sync(void) { return next_sync; }

/* ======================================================= interrupts */
static int pending_vector(void)
{
    uint8_t eimsk = io.b[A_EIMSK], eifr = io.b[A_EIFR];
    for (int n = 0; n < 2; n++) {
        if (!(eimsk & (1 << n))) continue;
        int mode = (io.b[A_EICRA] >> (2 * n)) & 3;
        if (mode == 0 ? !core_pin_input(2 + n) : (eifr & (1 << n))) return 1 + n;
    }
    uint8_t pc = io.b[A_PCICR] & io.b[A_PCIFR];
    for (int g = 0; g < 3; g++) if (pc & (1 << g)) return 3 + g;
    static const int tvec[3][3] = {{16, 14, 15}, {13, 11, 12}, {9, 7, 8}}; /* ovf, compa, compb */
    int best = 0;
    for (int i = 0; i < 3; i++) {
        uint8_t f = io.b[T[i].a_tifr] & io.b[T[i].a_timsk] & 7;
        for (int k = 0; k < 3; k++)
            if (f & (1 << k)) { int v = tvec[i][k]; if (!best || v < best) best = v; }
    }
    if (best) return best;
    uint8_t ub = io.b[A_UCSR0B];
    if ((ub & (1 << RXCIE0)) && uart_rx_available()) return 18;
    if ((ub & (1 << UDRIE0)) && uart_tx_end <= g_now + uart_char_cycles()) return 19;
    if ((ub & (1 << TXCIE0)) && uart_txc) return 20;
    uint8_t ad = io.b[A_ADCSRA];
    if ((ad & (1 << ADIE)) && (ad & (1 << ADIF))) return 21;
    uint8_t tw = io.b[A_TWCR];
    if ((tw & (1 << TWIE)) && (tw & (1 << TWINT))) return 24;
    return 0;
}

static void clear_vector(int v)
{
    switch (v) {
    case 1: case 2: hw_set(A_EIFR, io.b[A_EIFR] & ~(1 << (v - 1))); break;
    case 3: case 4: case 5: hw_set(A_PCIFR, io.b[A_PCIFR] & ~(1 << (v - 3))); break;
    case 16: hw_set(A_TIFR0, io.b[A_TIFR0] & ~1); break;
    case 14: hw_set(A_TIFR0, io.b[A_TIFR0] & ~2); break;
    case 15: hw_set(A_TIFR0, io.b[A_TIFR0] & ~4); break;
    case 13: hw_set(A_TIFR1, io.b[A_TIFR1] & ~1); break;
    case 11: hw_set(A_TIFR1, io.b[A_TIFR1] & ~2); break;
    case 12: hw_set(A_TIFR1, io.b[A_TIFR1] & ~4); break;
    case 9:  hw_set(A_TIFR2, io.b[A_TIFR2] & ~1); break;
    case 7:  hw_set(A_TIFR2, io.b[A_TIFR2] & ~2); break;
    case 8:  hw_set(A_TIFR2, io.b[A_TIFR2] & ~4); break;
    case 20: uart_txc = false; break;
    case 21: hw_set(A_ADCSRA, io.b[A_ADCSRA] & ~(1 << ADIF)); break;
    default: break;   /* RX, UDRE and TWI flags are cleared by software */
    }
}

static void disable_vector(int v)
{
    switch (v) {
    case 1: case 2: hw_set(A_EIMSK, io.b[A_EIMSK] & ~(1 << (v - 1))); break;
    case 3: case 4: case 5: hw_set(A_PCICR, io.b[A_PCICR] & ~(1 << (v - 3))); break;
    case 16: case 14: case 15: hw_set(A_TIMSK0, 0); break;
    case 13: case 11: case 12: hw_set(A_TIMSK1, 0); break;
    case 9: case 7: case 8: hw_set(A_TIMSK2, 0); break;
    case 18: case 19: case 20: hw_set(A_UCSR0B, io.b[A_UCSR0B] & 0x1F); break;
    case 21: hw_set(A_ADCSRA, io.b[A_ADCSRA] & ~(1 << ADIE)); break;
    case 24: hw_set(A_TWCR, io.b[A_TWCR] & ~(1 << TWIE)); break;
    default: break;
    }
}

static void dispatch(void)
{
    if (isr_depth || in_sync) return;
    int guard = 0;
    while ((io.b[A_SREG] & 0x80) && guard++ < 64) {
        int v = pending_vector();
        if (!v) break;
        clear_vector(v);
        void (*fn)(void) = isr_table[v];
        if (!fn) {
            core_warn_once(100 + v, "interrupt vector %d is enabled but has no ISR(); "
                           "on a real AVR this resets the chip. Disabling it.", v);
            disable_vector(v);
            continue;
        }
        hw_set(A_SREG, io.b[A_SREG] & 0x7F);
        isr_depth++;
        g_isr_count++;
        advance(4);                 /* interrupt entry latency */
        fn();
        core_hal_enter(4);          /* commit the ISR's last register write; reti */
        isr_depth--;
        hw_set(A_SREG, io.b[A_SREG] | 0x80);
    }
}

void avr_attach_isr(int vector, void (*handler)(void))
{
    if (vector > 0 && vector < _VECTORS_SIZE) isr_table[vector] = handler;
}

void avr_sei(void)
{
    sim_lock();
    core_hal_enter(1);
    hw_set(A_SREG, io.b[A_SREG] | 0x80);
    dispatch();
    sim_unlock();
}

void avr_cli(void)
{
    sim_lock();
    core_hal_enter(1);
    hw_set(A_SREG, io.b[A_SREG] & 0x7F);
    sim_unlock();
}

/* ======================================================= public entry points */
void core_hal_enter(uint32_t cost)
{
    sim_lock();
    if (!g_ticker_running) g_main_activity++;
    commit();
    settle();
    advance(cost);
    refresh();
    sim_unlock();
}

/*
 * Cycles charged per register access. Plain C costs no simulated time, so a
 * register access also pays for the few instructions compiled C runs around
 * it (load, mask, shift, branch): a polling loop then runs about as many times
 * per millisecond as on the chip (~10-20 per register touched), instead of
 * several times more, which also kept such loops far slower than real time.
 */
#define IO8_CYCLES  8
#define IO16_CYCLES 12

volatile uint8_t *avr_io8(uint16_t addr)
{
    static uint8_t dummy;
    if (addr < 0x20 || addr > 0xFF) return &dummy;
    sim_lock();
    core_hal_enter(IO8_CYCLES);
    if (addr == A_UDR0) {
        int c = uart_rx_peek();
        hw_set(A_UDR0, c < 0 ? 0 : (uint8_t)c);
    }
    last_access = addr;
    sim_unlock();
    return &io.b[addr];
}

volatile uint16_t *avr_io16(uint16_t addr)
{
    static uint16_t dummy;
    if (addr < 0x20 || addr > 0xFE || (addr & 1)) return &dummy;
    sim_lock();
    core_hal_enter(IO16_CYCLES);
    last_access = addr;
    sim_unlock();
    return &io.w[addr >> 1];
}

void core_io_write(uint16_t a, uint8_t v)
{
    sim_lock();
    io.b[a] = v;
    commit();
    settle();
    refresh();
    sim_unlock();
}

uint8_t core_io_read(uint16_t a) { return io.b[a]; }

uint64_t sim_cycles(void) { return g_now; }
void sim_delay_cycles(uint64_t c)
{
    do {
        uint32_t step = c > 0x40000000ull ? 0x40000000u : (uint32_t)c;
        core_hal_enter(step);
        c -= step;
    } while (c);
}
void sim_cost(uint32_t c) { core_hal_enter(c); }
double sim_time_seconds(void) { return g_snap.sim_time; }

void core_reset(void)
{
    memset(&io, 0, sizeof io);
    io.b[A_TWSR] = 0xF8;
    io.b[A_UCSR0A] = 1 << UDRE0;
    io.b[A_UCSR0C] = 0x06;
    memcpy(shadow, io.b, sizeof shadow);
    g_now = 0;
    next_sync = SYNC_CYCLES;
    acc_start = 0;
    for (int p = 0; p < NUM_PINS; p++) {
        out_frac[p] = -1;
        out_level[p] = -1;
        acc_high[p] = 0;
        acc_t0[p] = 0;
        pin_avg[p] = 0;
    }
    for (int i = 0; i < 3; i++) { T[i].prescale = 0; T[i].s = 0; T[i].last = 0; t_reconfig(&T[i]); }
    for (int p = 0; p < NUM_PINS; p++) last_level[p] = core_pin_input(p);
    refresh();
}
