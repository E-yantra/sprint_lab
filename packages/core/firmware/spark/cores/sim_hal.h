/*
 * sim_hal.h - low-level hooks of the Spark simulator runtime.
 *
 * Student code never needs to include this file directly; it is pulled in by
 * <avr/io.h> and <Arduino.h>.  It declares the functions the register macros
 * expand to, plus the virtual clock that replaces the 16 MHz crystal.
 */
#ifndef SIM_HAL_H
#define SIM_HAL_H

#include <stdint.h>
#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

#ifndef F_CPU
#define F_CPU 16000000UL
#endif

#define SIM_CYCLES_PER_US  (F_CPU / 1000000UL)
#define SIM_CYCLES_PER_MS  (F_CPU / 1000UL)

/* Every access to an I/O register goes through one of these.  They let the
 * simulator see the previous write, advance the virtual clock by a couple of
 * CPU cycles, refresh inputs (PINx, TCNTx, flags) and hand back a pointer to
 * the register's storage. */
volatile uint8_t  *avr_io8(uint16_t addr);
volatile uint16_t *avr_io16(uint16_t addr);

/* Interrupt plumbing used by ISR(), sei(), cli() */
void avr_attach_isr(int vector, void (*handler)(void));
void avr_sei(void);
void avr_cli(void);

/* Virtual clock */
uint64_t sim_cycles(void);                 /* CPU cycles since reset          */
void     sim_delay_cycles(uint64_t cycles); /* busy-wait, interrupts still run */
void     sim_cost(uint32_t cycles);         /* charge the cost of a HAL call   */
double   sim_time_seconds(void);            /* simulated time of the physics   */

#if defined(__GNUC__) || defined(__clang__)
#define SIM_CONSTRUCTOR(fn) static void fn(void) __attribute__((constructor)); static void fn(void)
#else
#error "Please use gcc or clang (MinGW-w64 / LLVM on Windows)."
#endif

/* The program's main() (renamed by the build) or the core's, called by the
 * runtime with C linkage. Declared here so a C++ main() gets C linkage too. */
int firmware_main(void);

#ifdef __cplusplus
}
#endif

#endif
