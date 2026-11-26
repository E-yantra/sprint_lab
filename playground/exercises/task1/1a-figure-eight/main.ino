/*
 * eLSI-Sprint-2 | Task 1A: Figure of eight with PWM          (50 marks)
 *
 * Write a program that drives the Spark around the green figure of eight
 * using only PWM and timing (the 8 is not on the floor: no sensors):
 *
 *   1. First the LEFT loop (curve left, anticlockwise), then the RIGHT loop
 *      (curve right, clockwise). Each loop: radius 25 cm. Band: 15 cm wide.
 *   2. Keep the robot's centre in the middle of the green band.
 *   3. Then stop the motors.
 *
 * Motor driver (TB6612FNG):
 *   Left  motor:  PWMA = D6,  AIN1 = A1, AIN2 = A0
 *   Right motor:  PWMB = D5,  BIN1 = A2, BIN2 = A3
 *   Forward: IN1 = LOW, IN2 = HIGH.   Speed: analogWrite(PWMx, 0..255).
 *
 * Turning: the robot curves toward the slower wheel. Find the duties and the
 * times by experiment, changing one thing at a time.
 *
 * The Instructions tab has the full rules and the grading table.
 */

// Pins (TB6612FNG motor driver):
//   Left motor:   PWMA = D6 (speed, analogWrite)   AIN1 = A1, AIN2 = A0 (direction)
//   Right motor:  PWMB = D5 (speed, analogWrite)   BIN1 = A2, BIN2 = A3 (direction)
//   Forward: IN1 = LOW, IN2 = HIGH.   Duty: 0 = stopped ... 255 = full speed.

void setup()
{
}

void loop()
{
}
