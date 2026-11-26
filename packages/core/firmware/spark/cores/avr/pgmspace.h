/* avr/pgmspace.h - flash access helpers.  On the PC flash is ordinary memory. */
#ifndef SIM_AVR_PGMSPACE_H
#define SIM_AVR_PGMSPACE_H

#include <stdint.h>
#include <string.h>
#include <stdio.h>

#define PROGMEM
#define PGM_P const char *
#define PSTR(s) (s)
#define pgm_read_byte(addr)  (*(const uint8_t *)(addr))
#define pgm_read_word(addr)  (*(const uint16_t *)(addr))
#define pgm_read_dword(addr) (*(const uint32_t *)(addr))
#define pgm_read_float(addr) (*(const float *)(addr))
#define pgm_read_ptr(addr)   (*(void *const *)(addr))
#define pgm_read_byte_near(addr) pgm_read_byte(addr)
#define pgm_read_word_near(addr) pgm_read_word(addr)
#define strcpy_P  strcpy
#define strncpy_P strncpy
#define strcmp_P  strcmp
#define strlen_P  strlen
#define memcpy_P  memcpy
#define printf_P  printf
#define sprintf_P sprintf

#endif
