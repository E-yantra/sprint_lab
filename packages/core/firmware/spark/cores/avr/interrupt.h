/*
 * avr/interrupt.h - ISR(), sei(), cli() for the simulator.
 *
 *   ISR(TIMER1_COMPA_vect) { ... }
 *
 * works exactly like avr-libc: the handler runs with interrupts disabled and
 * the flag is cleared by "hardware" on entry.
 */
#ifndef SIM_AVR_INTERRUPT_H
#define SIM_AVR_INTERRUPT_H

#include "io.h"

#define sei() avr_sei()
#define cli() avr_cli()
#define reti() return

#define ISR_BLOCK
#define ISR_NOBLOCK
#define ISR_NAKED

#define ISR(vector, ...)                                          \
    static void vector##_handler(void);                           \
    SIM_CONSTRUCTOR(vector##_register) {                          \
        avr_attach_isr(vector##_num, vector##_handler);           \
    }                                                             \
    static void vector##_handler(void)

#define EMPTY_INTERRUPT(vector) ISR(vector) {}

#endif
