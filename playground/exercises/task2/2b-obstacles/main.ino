/*
 * eLSI-Sprint-2 | Task 2B: Line following with obstacles     (100 marks)
 *
 * Write a program that drives the Spark from the START box (the one with
 * the triangle, bottom left) to the END box (the plain rectangle, bottom
 * right) of the e-Yantra arena, following the white centre line:
 *
 *   1. Read the five line sensors through the TLC1543 ADC (as in Task 1B).
 *   2. Work out where the white line is under the robot.
 *   3. Steer with a PID controller: PWM on the two motors (as in Task 1A).
 *   4. Choose a way through the junctions: any route that follows the roads
 *      to the END box counts. Three fixed red boxes block roads: watch the
 *      ultrasonic sensor, do not run into them, and take another way.
 *   5. Drive into the END box (the run ends when the robot's centre is inside it).
 *      Then stop the motors and keep calling delay:  while (true) delay(100);
 *      (an empty  while (1);  freezes the simulator: "not responding").
 *
 * Faster runs and runs that stay closer to the white line score higher:
 * the Instructions tab has the grading.
 *
 * IR1 is the robot's LEFT sensor, IR5 the right one.
 * TLC1543:  CS = D10, DATA OUT = D11, ADDRESS = D12, I/O CLOCK = D13; IR1..IR5 = channels 0..4
 * HC-SR04:  TRIG = D3, ECHO = D2   (distance cm = pulseIn(ECHO, HIGH, 6000) * 0.0343 / 2;
 *           the 6000 us timeout (about 1 m) stops pulseIn from waiting 1 s when
 *           nothing echoes; 0 means "nothing near". Measure every ~50 ms, not every loop.)
 * Motors:   Left  PWMA = D6, AIN1 = A1, AIN2 = A0
 *           Right PWMB = D5, BIN1 = A2, BIN2 = A3     forward: IN1 LOW, IN2 HIGH
 */

// Pins:
//   Left motor:   PWMA = D6, AIN1 = A1, AIN2 = A0     Right motor:  PWMB = D5, BIN1 = A2, BIN2 = A3
//   Forward: IN1 = LOW, IN2 = HIGH.   Duty 0..255 with analogWrite.
//   TLC1543 ADC:  CS = D10, DATA OUT = D11, ADDRESS = D12, I/O CLOCK = D13   (IR1..IR5 = channels 0..4)
//   HC-SR04:      TRIG = D3 (output), ECHO = D2 (input)

void setup()
{
}

void loop()
{
}
