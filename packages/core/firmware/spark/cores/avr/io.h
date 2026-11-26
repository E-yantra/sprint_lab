/*
 * avr/io.h - ATmega328P register map for the Spark simulator.
 *
 * Register names, addresses and bit names match avr-libc's <avr/iom328p.h>, so
 * register-level code written here also compiles with avr-gcc for the real
 * Arduino UNO on the Spark.
 *
 * Emulated peripherals: GPIO ports B/C/D, Timer0/1/2 (normal, CTC, fast PWM,
 * phase-correct PWM, overflow/compare interrupts, PWM on OC pins), external
 * interrupts INT0/INT1, pin-change interrupts, ADC, TWI (I2C master) and
 * USART0.
 */
#ifndef SIM_AVR_IO_H
#define SIM_AVR_IO_H

#include <stdint.h>
#include "../sim_hal.h"

#define _SFR_MEM8(a)  (*avr_io8(a))
#define _SFR_MEM16(a) (*avr_io16(a))
#define _SFR_IO8(a)   _SFR_MEM8((a) + 0x20)
#define _SFR_IO16(a)  _SFR_MEM16((a) + 0x20)
#define _BV(bit) (1U << (bit))
#define _SFR_BYTE(sfr) (sfr)

#define bit_is_set(sfr, bit)   ((sfr) & _BV(bit))
#define bit_is_clear(sfr, bit) (!((sfr) & _BV(bit)))
#define loop_until_bit_is_set(sfr, bit)   do { } while (bit_is_clear(sfr, bit))
#define loop_until_bit_is_clear(sfr, bit) do { } while (bit_is_set(sfr, bit))

/* ---------------------------------------------------------------- GPIO */
#define PINB   _SFR_MEM8(0x23)
#define DDRB   _SFR_MEM8(0x24)
#define PORTB  _SFR_MEM8(0x25)
#define PINC   _SFR_MEM8(0x26)
#define DDRC   _SFR_MEM8(0x27)
#define PORTC  _SFR_MEM8(0x28)
#define PIND   _SFR_MEM8(0x29)
#define DDRD   _SFR_MEM8(0x2A)
#define PORTD  _SFR_MEM8(0x2B)

#define PB0 0
#define PB1 1
#define PB2 2
#define PB3 3
#define PB4 4
#define PB5 5
#define PB6 6
#define PB7 7
#define PC0 0
#define PC1 1
#define PC2 2
#define PC3 3
#define PC4 4
#define PC5 5
#define PC6 6
#define PD0 0
#define PD1 1
#define PD2 2
#define PD3 3
#define PD4 4
#define PD5 5
#define PD6 6
#define PD7 7

#define PINB0 0
#define PINB1 1
#define PINB2 2
#define PINB3 3
#define PINB4 4
#define PINB5 5
#define PINB6 6
#define PINB7 7
#define DDB0 0
#define DDB1 1
#define DDB2 2
#define DDB3 3
#define DDB4 4
#define DDB5 5
#define DDB6 6
#define DDB7 7
#define PORTB0 0
#define PORTB1 1
#define PORTB2 2
#define PORTB3 3
#define PORTB4 4
#define PORTB5 5
#define PORTB6 6
#define PORTB7 7

#define PINC0 0
#define PINC1 1
#define PINC2 2
#define PINC3 3
#define PINC4 4
#define PINC5 5
#define PINC6 6
#define DDC0 0
#define DDC1 1
#define DDC2 2
#define DDC3 3
#define DDC4 4
#define DDC5 5
#define DDC6 6
#define PORTC0 0
#define PORTC1 1
#define PORTC2 2
#define PORTC3 3
#define PORTC4 4
#define PORTC5 5
#define PORTC6 6

#define PIND0 0
#define PIND1 1
#define PIND2 2
#define PIND3 3
#define PIND4 4
#define PIND5 5
#define PIND6 6
#define PIND7 7
#define DDD0 0
#define DDD1 1
#define DDD2 2
#define DDD3 3
#define DDD4 4
#define DDD5 5
#define DDD6 6
#define DDD7 7
#define PORTD0 0
#define PORTD1 1
#define PORTD2 2
#define PORTD3 3
#define PORTD4 4
#define PORTD5 5
#define PORTD6 6
#define PORTD7 7

/* ------------------------------------------------------- interrupt flags */
#define TIFR0  _SFR_MEM8(0x35)
#define TOV0   0
#define OCF0A  1
#define OCF0B  2
#define TIFR1  _SFR_MEM8(0x36)
#define TOV1   0
#define OCF1A  1
#define OCF1B  2
#define ICF1   5
#define TIFR2  _SFR_MEM8(0x37)
#define TOV2   0
#define OCF2A  1
#define OCF2B  2
#define PCIFR  _SFR_MEM8(0x3B)
#define PCIF0  0
#define PCIF1  1
#define PCIF2  2
#define EIFR   _SFR_MEM8(0x3C)
#define INTF0  0
#define INTF1  1
#define EIMSK  _SFR_MEM8(0x3D)
#define INT0   0
#define INT1   1
#define GPIOR0 _SFR_MEM8(0x3E)
#define GPIOR1 _SFR_MEM8(0x4A)
#define GPIOR2 _SFR_MEM8(0x4B)

/* ------------------------------------------------------------- Timer 0 */
#define TCCR0A _SFR_MEM8(0x44)
#define WGM00  0
#define WGM01  1
#define COM0B0 4
#define COM0B1 5
#define COM0A0 6
#define COM0A1 7
#define TCCR0B _SFR_MEM8(0x45)
#define CS00   0
#define CS01   1
#define CS02   2
#define WGM02  3
#define FOC0B  6
#define FOC0A  7
#define TCNT0  _SFR_MEM8(0x46)
#define OCR0A  _SFR_MEM8(0x47)
#define OCR0B  _SFR_MEM8(0x48)

/* ----------------------------------------------------------------- SPI */
#define SPCR   _SFR_MEM8(0x4C)
#define SPSR   _SFR_MEM8(0x4D)
#define SPDR   _SFR_MEM8(0x4E)

/* ---------------------------------------------------------- CPU / misc */
#define SMCR   _SFR_MEM8(0x53)
#define MCUSR  _SFR_MEM8(0x54)
#define MCUCR  _SFR_MEM8(0x55)
#define SPL    _SFR_MEM8(0x5D)
#define SPH    _SFR_MEM8(0x5E)
#define SREG   _SFR_MEM8(0x5F)
#define SREG_C 0
#define SREG_Z 1
#define SREG_N 2
#define SREG_V 3
#define SREG_S 4
#define SREG_H 5
#define SREG_T 6
#define SREG_I 7
#define WDTCSR _SFR_MEM8(0x60)
#define CLKPR  _SFR_MEM8(0x61)
#define PRR    _SFR_MEM8(0x64)

#define PCICR  _SFR_MEM8(0x68)
#define PCIE0  0
#define PCIE1  1
#define PCIE2  2
#define EICRA  _SFR_MEM8(0x69)
#define ISC00  0
#define ISC01  1
#define ISC10  2
#define ISC11  3
#define PCMSK0 _SFR_MEM8(0x6B)
#define PCINT0 0
#define PCINT1 1
#define PCINT2 2
#define PCINT3 3
#define PCINT4 4
#define PCINT5 5
#define PCINT6 6
#define PCINT7 7
#define PCMSK1 _SFR_MEM8(0x6C)
#define PCINT8  0
#define PCINT9  1
#define PCINT10 2
#define PCINT11 3
#define PCINT12 4
#define PCINT13 5
#define PCINT14 6
#define PCMSK2 _SFR_MEM8(0x6D)
#define PCINT16 0
#define PCINT17 1
#define PCINT18 2
#define PCINT19 3
#define PCINT20 4
#define PCINT21 5
#define PCINT22 6
#define PCINT23 7

#define TIMSK0 _SFR_MEM8(0x6E)
#define TOIE0  0
#define OCIE0A 1
#define OCIE0B 2
#define TIMSK1 _SFR_MEM8(0x6F)
#define TOIE1  0
#define OCIE1A 1
#define OCIE1B 2
#define ICIE1  5
#define TIMSK2 _SFR_MEM8(0x70)
#define TOIE2  0
#define OCIE2A 1
#define OCIE2B 2

/* ----------------------------------------------------------------- ADC */
#define ADCW   _SFR_MEM16(0x78)
#define ADC    _SFR_MEM16(0x78)
#define ADCL   _SFR_MEM8(0x78)
#define ADCH   _SFR_MEM8(0x79)
#define ADCSRA _SFR_MEM8(0x7A)
#define ADPS0  0
#define ADPS1  1
#define ADPS2  2
#define ADIE   3
#define ADIF   4
#define ADATE  5
#define ADSC   6
#define ADEN   7
#define ADCSRB _SFR_MEM8(0x7B)
#define ADTS0  0
#define ADTS1  1
#define ADTS2  2
#define ACME   6
#define ADMUX  _SFR_MEM8(0x7C)
#define MUX0   0
#define MUX1   1
#define MUX2   2
#define MUX3   3
#define ADLAR  5
#define REFS0  6
#define REFS1  7
#define DIDR0  _SFR_MEM8(0x7E)
#define ADC0D  0
#define ADC1D  1
#define ADC2D  2
#define ADC3D  3
#define ADC4D  4
#define ADC5D  5
#define DIDR1  _SFR_MEM8(0x7F)

/* ------------------------------------------------------------- Timer 1 */
#define TCCR1A _SFR_MEM8(0x80)
#define WGM10  0
#define WGM11  1
#define COM1B0 4
#define COM1B1 5
#define COM1A0 6
#define COM1A1 7
#define TCCR1B _SFR_MEM8(0x81)
#define CS10   0
#define CS11   1
#define CS12   2
#define WGM12  3
#define WGM13  4
#define ICES1  6
#define ICNC1  7
#define TCCR1C _SFR_MEM8(0x82)
#define FOC1B  6
#define FOC1A  7
#define TCNT1  _SFR_MEM16(0x84)
#define TCNT1L _SFR_MEM8(0x84)
#define TCNT1H _SFR_MEM8(0x85)
#define ICR1   _SFR_MEM16(0x86)
#define ICR1L  _SFR_MEM8(0x86)
#define ICR1H  _SFR_MEM8(0x87)
#define OCR1A  _SFR_MEM16(0x88)
#define OCR1AL _SFR_MEM8(0x88)
#define OCR1AH _SFR_MEM8(0x89)
#define OCR1B  _SFR_MEM16(0x8A)
#define OCR1BL _SFR_MEM8(0x8A)
#define OCR1BH _SFR_MEM8(0x8B)

/* ------------------------------------------------------------- Timer 2 */
#define TCCR2A _SFR_MEM8(0xB0)
#define WGM20  0
#define WGM21  1
#define COM2B0 4
#define COM2B1 5
#define COM2A0 6
#define COM2A1 7
#define TCCR2B _SFR_MEM8(0xB1)
#define CS20   0
#define CS21   1
#define CS22   2
#define WGM22  3
#define FOC2B  6
#define FOC2A  7
#define TCNT2  _SFR_MEM8(0xB2)
#define OCR2A  _SFR_MEM8(0xB3)
#define OCR2B  _SFR_MEM8(0xB4)
#define ASSR   _SFR_MEM8(0xB6)

/* ------------------------------------------------------------ TWI / I2C */
#define TWBR   _SFR_MEM8(0xB8)
#define TWSR   _SFR_MEM8(0xB9)
#define TWPS0  0
#define TWPS1  1
#define TWS3   3
#define TWS4   4
#define TWS5   5
#define TWS6   6
#define TWS7   7
#define TWAR   _SFR_MEM8(0xBA)
#define TWDR   _SFR_MEM8(0xBB)
#define TWCR   _SFR_MEM8(0xBC)
#define TWIE   0
#define TWEN   2
#define TWWC   3
#define TWSTO  4
#define TWSTA  5
#define TWEA   6
#define TWINT  7
#define TWAMR  _SFR_MEM8(0xBD)

/* -------------------------------------------------------------- USART0 */
#define UCSR0A _SFR_MEM8(0xC0)
#define MPCM0  0
#define U2X0   1
#define UPE0   2
#define DOR0   3
#define FE0    4
#define UDRE0  5
#define TXC0   6
#define RXC0   7
#define UCSR0B _SFR_MEM8(0xC1)
#define TXB80  0
#define RXB80  1
#define UCSZ02 2
#define TXEN0  3
#define RXEN0  4
#define UDRIE0 5
#define TXCIE0 6
#define RXCIE0 7
#define UCSR0C _SFR_MEM8(0xC2)
#define UCPOL0 0
#define UCSZ00 1
#define UCSZ01 2
#define USBS0  3
#define UPM00  4
#define UPM01  5
#define UMSEL00 6
#define UMSEL01 7
#define UBRR0  _SFR_MEM16(0xC4)
#define UBRR0L _SFR_MEM8(0xC4)
#define UBRR0H _SFR_MEM8(0xC5)
#define UDR0   _SFR_MEM8(0xC6)

/* ----------------------------------------------------- interrupt vectors
 * Use them with ISR(), e.g. ISR(TIMER1_COMPA_vect) { ... } */
#define INT0_vect_num          1
#define INT1_vect_num          2
#define PCINT0_vect_num        3
#define PCINT1_vect_num        4
#define PCINT2_vect_num        5
#define WDT_vect_num           6
#define TIMER2_COMPA_vect_num  7
#define TIMER2_COMPB_vect_num  8
#define TIMER2_OVF_vect_num    9
#define TIMER1_CAPT_vect_num   10
#define TIMER1_COMPA_vect_num  11
#define TIMER1_COMPB_vect_num  12
#define TIMER1_OVF_vect_num    13
#define TIMER0_COMPA_vect_num  14
#define TIMER0_COMPB_vect_num  15
#define TIMER0_OVF_vect_num    16
#define SPI_STC_vect_num       17
#define USART_RX_vect_num      18
#define USART_UDRE_vect_num    19
#define USART_TX_vect_num      20
#define ADC_vect_num           21
#define EE_READY_vect_num      22
#define ANALOG_COMP_vect_num   23
#define TWI_vect_num           24
#define SPM_READY_vect_num     25
#define _VECTORS_SIZE          26

#define RAMEND 0x8FF

#endif
