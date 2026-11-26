/* util/delay.h - busy-wait delays on the virtual 16 MHz clock. */
#ifndef SIM_UTIL_DELAY_H
#define SIM_UTIL_DELAY_H

#include "../sim_hal.h"

static inline void _delay_ms(double ms) { sim_delay_cycles((uint64_t)(ms * (F_CPU / 1000.0))); }
static inline void _delay_us(double us) { sim_delay_cycles((uint64_t)(us * (F_CPU / 1000000.0))); }
static inline void _delay_loop_1(uint8_t n) { sim_delay_cycles(3ULL * (n ? n : 256)); }
static inline void _delay_loop_2(uint16_t n) { sim_delay_cycles(4ULL * (n ? n : 65536)); }

#endif
