/*
 * eLSI-Sprint-2 | Task 1B: Reading the line sensors (ADC)     (50 marks)
 *
 * When you press Build & Run, the robot drives itself straight along the road
 * (0.2 m/s for 10 s). Your program does not drive: it only reads the sensors. Write a program that:
 *
 *   1. Sets up the TLC1543 ADC pins and Serial at 115200 baud.
 *   2. Every 50 ms, reads all five line sensors by talking to the TLC1543
 *      yourself (no library), and decides between which two sensors the
 *      white line is.
 *   3. Prints ONE line every 50 ms:
 *
 *          millis,pair        e.g.  1250,3-4
 *
 *      pair = 1-2, 2-3, 3-4 or 4-5   (IR1 is on the robot's left)
 *             0                       when no sensor sees the line
 *
 * TLC1543 wiring:  CS = D10 (PB2)   DATA OUT = D11 (PB3)
 *                  ADDRESS = D12 (PB4)   I/O CLOCK = D13 (PB5)
 *                  IR1..IR5 = channels 0..4
 *
 * The Instructions tab explains the ADC protocol step by step, and the grading.
 */

// Pins (TLC1543 ADC, IR1..IR5 = channels 0..4):
//   CS        = D10 (PB2)  output, active low
//   DATA OUT  = D11 (PB3)  input
//   ADDRESS   = D12 (PB4)  output
//   I/O CLOCK = D13 (PB5)  output
// Serial: 115200 baud. Print one line every 50 ms:  millis,pair   (e.g. 1250,3-4)

void setup()
{
}

void loop()
{
}
