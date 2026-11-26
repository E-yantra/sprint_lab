/*
 * arduino.c - Arduino core functions implemented on top of the emulated
 * ATmega328P registers (the same way the real Arduino core does it), so that
 * Arduino-style and register-style code see one consistent chip.
 *
 * Timing costs are taken from measurements of the real Arduino core on a
 * 16 MHz UNO (digitalWrite ~3.5 us, analogRead ~104 us, ...).
 */
#include "sim_internal.h"
#include "Arduino.h"

#define COST_PINMODE      60
#define COST_DIGITALWRITE 56
#define COST_DIGITALREAD  50
#define COST_ANALOGWRITE  80
#define COST_TIME         20

/* register addresses (see avr_core.c) */
#define R_PINB 0x23
#define R_PINC 0x26
#define R_PIND 0x29
#define R_EIFR 0x3C
#define R_EIMSK 0x3D
#define R_TCCR0A 0x44
#define R_TCCR0B 0x45
#define R_OCR0A 0x47
#define R_OCR0B 0x48
#define R_EICRA 0x69
#define R_ADCSRA 0x7A
#define R_ADMUX 0x7C
#define R_ADCL 0x78
#define R_ADCH 0x79
#define R_TCCR1A 0x80
#define R_TCCR1B 0x81
#define R_OCR1AL 0x88
#define R_OCR1AH 0x89
#define R_OCR1BL 0x8A
#define R_OCR1BH 0x8B
#define R_TCCR2A 0xB0
#define R_TCCR2B 0xB1
#define R_OCR2A 0xB3
#define R_OCR2B 0xB4
#define R_TWBR 0xB8
#define R_TWSR 0xB9
#define R_TWCR 0xBC
#define R_UCSR0B 0xC1

static uint16_t pin_reg(uint8_t pin) { return pin < 8 ? R_PIND : (pin < 14 ? R_PINB : R_PINC); }
static uint8_t pin_mask(uint8_t pin) { return (uint8_t)(1u << (pin < 8 ? pin : (pin < 14 ? pin - 8 : pin - 14))); }

static void setbits(uint16_t a, uint8_t m) { core_io_write(a, core_io_read(a) | m); }
static void clrbits(uint16_t a, uint8_t m) { core_io_write(a, core_io_read(a) & (uint8_t)~m); }

static void check_pin(uint8_t pin, const char *fn)
{
    if (pin >= NUM_PINS) core_warn_once(200 + pin, "%s(%u): not a digital pin on the Arduino UNO", fn, pin);
}

/* ------------------------------------------------------------ init */
void init(void)
{
    sim_cost(10);
    setbits(R_TCCR0A, (1 << WGM01) | (1 << WGM00));     /* timer0 fast PWM, /64 */
    setbits(R_TCCR0B, (1 << CS01) | (1 << CS00));
    core_io_write(R_TCCR1B, (1 << CS11) | (1 << CS10)); /* timer1 phase-correct 8-bit, /64 */
    setbits(R_TCCR1A, 1 << WGM10);
    setbits(R_TCCR2B, 1 << CS22);                       /* timer2 phase-correct, /64 */
    setbits(R_TCCR2A, 1 << WGM20);
    core_io_write(R_ADCSRA, (1 << ADPS2) | (1 << ADPS1) | (1 << ADPS0) | (1 << ADEN));
    core_io_write(R_UCSR0B, 0);
    sei();
}

/* ------------------------------------------------------------ digital */
static void turn_off_pwm(uint8_t pin)
{
    switch (pin) {
    case 6:  clrbits(R_TCCR0A, 1 << COM0A1); break;
    case 5:  clrbits(R_TCCR0A, 1 << COM0B1); break;
    case 9:  clrbits(R_TCCR1A, 1 << COM1A1); break;
    case 10: clrbits(R_TCCR1A, 1 << COM1B1); break;
    case 11: clrbits(R_TCCR2A, 1 << COM2A1); break;
    case 3:  clrbits(R_TCCR2A, 1 << COM2B1); break;
    default: break;
    }
}

void pinMode(uint8_t pin, uint8_t mode)
{
    sim_cost(COST_PINMODE);
    check_pin(pin, "pinMode");
    if (pin >= NUM_PINS) return;
    uint16_t r = pin_reg(pin);
    uint8_t m = pin_mask(pin);
    if (mode == OUTPUT) {
        setbits(r + 1, m);
    } else {
        clrbits(r + 1, m);
        if (mode == INPUT_PULLUP) setbits(r + 2, m);
        else clrbits(r + 2, m);
    }
}

void digitalWrite(uint8_t pin, uint8_t val)
{
    sim_cost(COST_DIGITALWRITE);
    check_pin(pin, "digitalWrite");
    if (pin >= NUM_PINS) return;
    turn_off_pwm(pin);
    if (val) setbits(pin_reg(pin) + 2, pin_mask(pin));
    else clrbits(pin_reg(pin) + 2, pin_mask(pin));
}

int digitalRead(uint8_t pin)
{
    sim_cost(COST_DIGITALREAD);
    check_pin(pin, "digitalRead");
    if (pin >= NUM_PINS) return LOW;
    turn_off_pwm(pin);
    return (core_io_read(pin_reg(pin)) & pin_mask(pin)) ? HIGH : LOW;
}

/* ------------------------------------------------------------ analog */
void analogReference(uint8_t mode) { (void)mode; }

int analogRead(uint8_t pin)
{
    sim_cost(20);
    uint8_t ch = pin >= 14 ? pin - 14 : pin;
    core_io_write(R_ADMUX, (uint8_t)((1 << REFS0) | (ch & 7)));
    core_io_write(R_ADCSRA, core_io_read(R_ADCSRA) | (1 << ADSC));
    while (core_io_read(R_ADCSRA) & (1 << ADSC)) sim_cost(8);
    uint8_t lo = core_io_read(R_ADCL), hi = core_io_read(R_ADCH);
    return (hi << 8) | lo;
}

void analogWrite(uint8_t pin, int val)
{
    pinMode(pin, OUTPUT);
    sim_cost(COST_ANALOGWRITE);
    if (val <= 0) { digitalWrite(pin, LOW); return; }
    if (val >= 255) { digitalWrite(pin, HIGH); return; }
    switch (pin) {
    case 6:  setbits(R_TCCR0A, 1 << COM0A1); core_io_write(R_OCR0A, (uint8_t)val); break;
    case 5:  setbits(R_TCCR0A, 1 << COM0B1); core_io_write(R_OCR0B, (uint8_t)val); break;
    case 9:  setbits(R_TCCR1A, 1 << COM1A1); core_io_write(R_OCR1AH, 0); core_io_write(R_OCR1AL, (uint8_t)val); break;
    case 10: setbits(R_TCCR1A, 1 << COM1B1); core_io_write(R_OCR1BH, 0); core_io_write(R_OCR1BL, (uint8_t)val); break;
    case 11: setbits(R_TCCR2A, 1 << COM2A1); core_io_write(R_OCR2A, (uint8_t)val); break;
    case 3:  setbits(R_TCCR2A, 1 << COM2B1); core_io_write(R_OCR2B, (uint8_t)val); break;
    default:
        core_warn_once(300 + pin, "analogWrite(%u): pin has no PWM (UNO PWM pins: 3,5,6,9,10,11)", pin);
        digitalWrite(pin, val < 128 ? LOW : HIGH);
        break;
    }
}

/* ------------------------------------------------------------ time */
unsigned long millis(void) { sim_cost(COST_TIME); return (unsigned long)(g_now / SIM_CYCLES_PER_MS); }
unsigned long micros(void) { sim_cost(COST_TIME); return (unsigned long)((g_now / 64) * 4); }
void delay(unsigned long ms) { sim_delay_cycles((uint64_t)ms * SIM_CYCLES_PER_MS); }
void delayMicroseconds(unsigned int us) { sim_delay_cycles((uint64_t)us * SIM_CYCLES_PER_US); }
double sim_time(void) { return g_snap.sim_time; }

/* wait a little, jumping straight to the next known edge of a pin */
static bool wait_step(uint8_t pin, uint64_t deadline)
{
    if (g_now >= deadline) return false;
    uint64_t target = board_next_edge(pin, g_now);
    if (target == NEVER) target = g_now + 16;        /* pins driven by the program: poll at 1 us */
    if (target > deadline) target = deadline;
    uint64_t ns = core_next_sync();
    if (target > ns) target = ns;
    if (target <= g_now) target = g_now + 1;
    sim_delay_cycles(target - g_now);
    return true;
}

unsigned long pulseIn(uint8_t pin, uint8_t state, unsigned long timeout)
{
    sim_cost(40);
    state = state ? 1 : 0;
    uint64_t deadline = g_now + (uint64_t)timeout * SIM_CYCLES_PER_US;
    while (core_pin_input(pin) == state) if (!wait_step(pin, deadline)) return 0;
    while (core_pin_input(pin) != state) if (!wait_step(pin, deadline)) return 0;
    uint64_t t0 = g_now;
    while (core_pin_input(pin) == state) if (!wait_step(pin, deadline)) return 0;
    return (unsigned long)((g_now - t0) / SIM_CYCLES_PER_US);
}

unsigned long pulseInLong(uint8_t pin, uint8_t state, unsigned long timeout) { return pulseIn(pin, state, timeout); }

void yield(void) {}

void shiftOut(uint8_t dataPin, uint8_t clockPin, uint8_t bitOrder, uint8_t val)
{
    for (int i = 0; i < 8; i++) {
        int b = bitOrder == LSBFIRST ? (val >> i) & 1 : (val >> (7 - i)) & 1;
        digitalWrite(dataPin, (uint8_t)b);
        digitalWrite(clockPin, HIGH);
        digitalWrite(clockPin, LOW);
    }
}

uint8_t shiftIn(uint8_t dataPin, uint8_t clockPin, uint8_t bitOrder)
{
    uint8_t v = 0;
    for (int i = 0; i < 8; i++) {
        digitalWrite(clockPin, HIGH);
        if (bitOrder == LSBFIRST) v |= (uint8_t)(digitalRead(dataPin) << i);
        else v |= (uint8_t)(digitalRead(dataPin) << (7 - i));
        digitalWrite(clockPin, LOW);
    }
    return v;
}

/* ------------------------------------------------------------ interrupts */
void attachInterrupt(uint8_t n, void (*fn)(void), int mode)
{
    sim_cost(40);
    if (n > 1) { core_warn_once(400, "attachInterrupt: the UNO only has interrupts 0 (D2) and 1 (D3)"); return; }
    avr_attach_isr(1 + n, fn);
    uint8_t shift = (uint8_t)(2 * n);
    uint8_t e = core_io_read(R_EICRA) & (uint8_t)~(3 << shift);
    core_io_write(R_EICRA, (uint8_t)(e | ((mode & 3) << shift)));
    core_io_write(R_EIFR, (uint8_t)(1 << n));        /* discard a stale flag */
    setbits(R_EIMSK, (uint8_t)(1 << n));
}

void detachInterrupt(uint8_t n)
{
    if (n > 1) return;
    clrbits(R_EIMSK, (uint8_t)(1 << n));
}

/* ------------------------------------------------------------ math */
long map(long x, long in_min, long in_max, long out_min, long out_max)
{
    if (in_max == in_min) return out_min;
    return (x - in_min) * (out_max - out_min) / (in_max - in_min) + out_min;
}

static uint32_t rng_state = 1;
void randomSeed(unsigned long seed) { if (seed) rng_state = (uint32_t)seed; }
long random_max(long howbig)
{
    if (howbig <= 0) return 0;
    rng_state = rng_state * 1103515245u + 12345u;
    return (long)((rng_state >> 1) % (uint32_t)howbig);
}
long random_range(long lo, long hi) { return hi <= lo ? lo : lo + random_max(hi - lo); }

/* ------------------------------------------------------------ Serial
 * The C side of HardwareSerial (cores/HardwareSerial.cpp). */
static bool serial_begun;

void sim_serial_begin(unsigned long baud)
{
    sim_cost(100);
    uart_begin((uint32_t)baud);
    core_io_write(R_UCSR0B, (1 << TXEN0) | (1 << RXEN0));
    serial_begun = true;
}
void sim_serial_end(void) { serial_begun = false; core_io_write(R_UCSR0B, 0); }
int sim_serial_available(void) { sim_cost(10); return uart_rx_available(); }
int sim_serial_read(void) { sim_cost(10); return uart_rx_read(); }
int sim_serial_peek(void) { sim_cost(10); return uart_rx_peek(); }
void sim_serial_flush(void) { uart_flush(); }
size_t sim_serial_write(uint8_t b)
{
    if (!serial_begun) core_warn_once(500, "Serial used before Serial.begin() - nothing would appear on a real board");
    sim_cost(30);
    uart_tx(b);
    return 1;
}

/* ------------------------------------------------------------ Wire
 * The C side of TwoWire (libraries/Wire/Wire.cpp): the TWI master, with the
 * real Wire library's 32-byte buffers and bus timing. */
static uint8_t w_addr, w_tx[32], w_txlen, w_rx[32], w_rxlen, w_rxi;

static uint64_t w_bit(void)
{
    uint32_t presc = 1u << (2 * (core_io_read(R_TWSR) & 3));
    return 16 + 2ull * core_io_read(R_TWBR) * presc;
}

void sim_wire_begin(void)
{
    sim_cost(50);
    setbits(0x28, 0x30);                       /* PORTC4/5 pull-ups, like twi_init() */
    core_io_write(R_TWSR, 0);
    core_io_write(R_TWBR, (uint8_t)(((F_CPU / 100000UL) - 16) / 2));
    core_io_write(R_TWCR, (1 << TWEN) | (1 << TWEA));
}
void sim_wire_end(void) { core_io_write(R_TWCR, 0); }
void sim_wire_set_clock(uint32_t hz)
{
    if (!hz) return;
    core_io_write(R_TWBR, (uint8_t)(((F_CPU / hz) - 16) / 2));
}
void sim_wire_begin_transmission(uint8_t a) { sim_cost(10); w_addr = a; w_txlen = 0; }
size_t sim_wire_write(uint8_t b)
{
    sim_cost(10);
    if (w_txlen >= sizeof w_tx) return 0;      /* Arduino's Wire buffer is 32 bytes */
    w_tx[w_txlen++] = b;
    return 1;
}
uint8_t sim_wire_end_transmission(void)
{
    uint64_t bit = w_bit();
    uint8_t result = 0;
    int bytes = 1;
    if (!i2c_start(w_addr, false)) {
        result = 2;
    } else {
        for (int i = 0; i < w_txlen; i++) {
            bytes++;
            if (!i2c_write(w_tx[i])) { result = 3; break; }
        }
    }
    i2c_stop();
    w_txlen = 0;
    sim_delay_cycles(bit * (2 + 9ull * (uint64_t)bytes) + 100);
    return result;
}
uint8_t sim_wire_request_from(uint8_t a, uint8_t n)
{
    uint64_t bit = w_bit();
    if (n > sizeof w_rx) n = sizeof w_rx;
    w_rxlen = w_rxi = 0;
    if (i2c_start(a, true)) {
        for (uint8_t i = 0; i < n; i++) w_rx[i] = i2c_read(i + 1 < n);
        w_rxlen = n;
    }
    i2c_stop();
    sim_delay_cycles(bit * (2 + 9ull * (1 + (uint64_t)n)) + 100);
    return w_rxlen;
}
int sim_wire_available(void) { return w_rxlen - w_rxi; }
int sim_wire_read(void) { return w_rxi < w_rxlen ? w_rx[w_rxi++] : -1; }
int sim_wire_peek(void) { return w_rxi < w_rxlen ? w_rx[w_rxi] : -1; }
