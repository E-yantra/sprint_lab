/*
 * sim_internal.h - shared state of the simulator runtime (not for students).
 */
#ifndef SIM_INTERNAL_H
#define SIM_INTERNAL_H

#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#include "sim_hal.h"

#define NUM_PINS        20          /* D0..D13, A0..A5 (A6/A7 are ADC only) */
#define SYNC_CYCLES     (SIM_CYCLES_PER_MS)   /* lock-step with physics every 1 ms */
#define NEVER           UINT64_MAX

/* ------------------------------------------------------------ core (avr_core.c) */
extern uint64_t g_now;              /* current CPU cycle */

void     core_reset(void);
void     core_io_write(uint16_t addr, uint8_t value);   /* write as if by CPU  */
uint8_t  core_io_read(uint16_t addr);                    /* read as if by CPU   */
void     core_hal_enter(uint32_t cost);                  /* commit + advance     */
uint64_t core_next_sync(void);
int      core_pin_input(int pin);                        /* digital level seen on pin */
float    core_pin_average(int pin);                      /* avg output level last ms  */
void     core_warn_once(int id, const char *fmt, ...);

/* UART side used by both Serial API and UDR0 register */
void     uart_begin(uint32_t baud);
void     uart_tx(uint8_t b);
void     uart_flush(void);
int      uart_rx_available(void);
int      uart_rx_peek(void);
int      uart_rx_read(void);
void     uart_rx_push(const uint8_t *data, int n);

/* ------------------------------------------------------------ board (board.c) */
typedef struct {
    double   sim_time;
    uint16_t tlc[11];       /* TLC1543 analog inputs (0..1023): ch0..4 = IR1..IR5 */
    uint8_t  obst_left;     /* 1 = obstacle detected by left ST188  */
    uint8_t  obst_right;    /* 1 = obstacle detected by right ST188 */
    float    us_distance;   /* metres to nearest echo, <0 = no echo */
    uint8_t  joystick;      /* bit0 up, bit1 right, bit2 left, bit3 down, bit4 centre (1 = pressed) */
    uint8_t  ir_kind;       /* 0 none, 1 new key press, 2 repeat code */
    uint8_t  ir_addr;
    uint8_t  ir_cmd;
    float    battery_v;
    uint8_t  board_kind;    /* BOARD_SPARK or BOARD_UNO (bare Uno on a breadboard: none of the Spark's chips) */
    uint32_t ext_drive;     /* bit n: something outside the MCU drives pin n (Arduino numbering D0..D13, A0..A5) */
    uint32_t ext_level;     /* bit n: the level it drives (e.g. a push button to GND = 0) */
} board_snapshot_t;

#define BOARD_SPARK 0
#define BOARD_UNO       1

extern board_snapshot_t g_snap;

void     board_reset(void);
void     board_on_snapshot(void);                    /* called after every sync */
int      board_pin_drive(int pin, uint64_t t);       /* -1 not driven, else 0/1 */
uint64_t board_next_edge(int pin, uint64_t t);       /* next time a driven input may change */
uint64_t board_next_edge_any(uint64_t t);
void     board_output_edge(int pin, int level, uint64_t t);
uint16_t board_adc(int channel);                     /* internal ADC 0..1023 */

/* I2C bus (devices: PCF8574 @0x20, SSD1306 @0x3C) */
bool     i2c_start(uint8_t addr7, bool read);
bool     i2c_write(uint8_t b);
uint8_t  i2c_read(bool ack);
void     i2c_stop(void);

/* WS2812 chain on D7 (driven through the RGB_* API) */
void     board_rgb_set(int i, uint8_t r, uint8_t g, uint8_t b);
void     board_rgb_show(void);

/* data sent to the simulator on each sync */
void     board_fill_outputs(uint8_t rgb[12], uint8_t *buzzer, uint8_t *pcf_latch);
bool     board_oled_take(uint8_t fb[1024], uint8_t flags[4]);

/* ------------------------------------------------------------ threads (sim_thread.c) */
extern volatile uint32_t g_main_activity;
extern volatile uint32_t g_isr_count;
extern volatile bool g_ticker_running;
void     sim_threads_init(void);
void     sim_start_ticker(void);
void     sim_lock(void);
void     sim_unlock(void);

/* ------------------------------------------------------------ net (net.c) */
void     net_connect(const char *host, int port);
void     net_sync(void);                              /* exchange state, 1 ms step */
void     net_serial_out(uint8_t b);

#endif
