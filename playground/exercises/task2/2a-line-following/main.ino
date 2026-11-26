/*
 * eLSI-Sprint-2 | Task 2A: Line following with PID          (100 marks)
 *
 * Write a program that drives the Spark from the START box (the one with
 * the triangle, bottom left) to the END box (the plain rectangle, bottom
 * right) of the e-Yantra arena, following the white centre line:
 *
 *   1. Read the five line sensors through the TLC1543 ADC (as in Task 1B).
 *   2. Work out where the white line is under the robot.
 *   3. Steer with a PID controller: PWM on the two motors (as in Task 1A).
 *   4. Get round the sharp turns and corners: there is only one road, from
 *      START up the left road, along the top road, down the right-hand road
 *      and into the END box.
 *   5. Drive into the END box (the run ends when the robot's centre is inside it).
 *      Then stop the motors and keep calling delay:  while (true) delay(100);
 *      (an empty  while (1);  freezes the simulator: "not responding").
 *
 * Faster runs and runs that stay closer to the white line score higher:
 * the Instructions tab has the grading.
 *
 * Line position: weighted average of the calibrated readings with weights
 *   0, 1000, 2000, 3000, 4000 (IR1 = LEFT ... IR5 = right); error = position - 2000.
 *
 * TLC1543:  CS = D10, DATA OUT = D11, ADDRESS = D12, I/O CLOCK = D13; IR1..IR5 = channels 0..4
 * Motors:   Left  PWMA = D6, AIN1 = A1, AIN2 = A0
 *           Right PWMB = D5, BIN1 = A2, BIN2 = A3     forward: IN1 LOW, IN2 HIGH
 */

// Pins:
//   Left motor:   PWMA = D6, AIN1 = A1, AIN2 = A0     Right motor:  PWMB = D5, BIN1 = A2, BIN2 = A3
//   Forward: IN1 = LOW, IN2 = HIGH.   Duty 0..255 with analogWrite.
//   TLC1543 ADC:  CS = D10, DATA OUT = D11, ADDRESS = D12, I/O CLOCK = D13   (IR1..IR5 = channels 0..4)

void setup()
{
}

void loop()
{
}
