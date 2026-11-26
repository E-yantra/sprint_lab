---
title: "Task 1: Overview"
scene: scene.xml
files:
  scene.xml: ../../../robots/spark/arenas/showcase/scene.xml
  aruco_4.png: ../../../robots/spark/arenas/showcase/aruco_4.png
controls:
  units: rad
camera:
  position: [0.2, -0.24, 0.18]
  target: [0.0, 0.0, 0.035]
grid: false
---
## Task 1 at a glance

| | |
|---|---|
| **What you learn** | how to **drive the motors with PWM** and how to **read the line sensors through an ADC** |
| **Subtasks** | **1A** Figure of eight with PWM · **1B** Reading the line sensors (ADC) |
| **Marks** | **100** (50 + 50) |
| **Deadline** | **21 December 2026** |
| **Robot** | **Spark**, simulated in your browser |

## Why Task 1?

A line-following robot does two things all the time: it **looks** at the floor and it **steers**
its wheels. Task 2 is line following, so Task 1 teaches you those two skills one at a time.

1. **Moving (1A).** The microcontroller can only switch a pin **on (5 V)** or **off (0 V)**. To run a
   motor at *half* speed it switches the pin on and off very fast: this is **PWM** (pulse width
   modulation). In 1A you drive a figure of eight with nothing but PWM values and timing. Nothing
   tells the robot where it is, so this is called **open-loop** control.
2. **Seeing (1B).** The line sensors give a **voltage** that changes smoothly between dark and
   bright floor. The microcontroller only understands **numbers**, so an **ADC** (analog-to-digital
   converter) turns each voltage into a number from 0 to 1023. In 1B you talk to the ADC chip
   yourself, bit by bit, and work out where the white line is.

In Task 2 you join them together: read the sensors, decide, set the PWM, again and again.

## The two subtasks

| Subtask | What you do | Marks |
|---|---|---|
| **1A** Figure of eight with PWM | Drive around a figure of eight (two 25 cm circles) using only PWM and timing. Graded on how closely the robot follows the 8 and how fast it finishes. | **50** |
| **1B** Reading the line sensors (ADC) | The robot drives itself along a road; your program reads the 5 line sensors through the TLC1543 ADC and reports, every 50 ms, between which two sensors the white line is. | **50** |
| | **Total** | **100** |

Each subtask page has an **Instructions** tab with the concepts (with animated demos), the exact
rules and the grading table. Read it before you start coding.

**Deadline: 21 December 2026.** Submit both subtasks by then.

## How you submit

You submit **only your code**, with **Git**, each subtask on its own. Commit your
`main.ino` in the portal's **GIT** tab with a message that starts with `submission_task1a`
(or `submission_task1b`), then `git push`:

```bash
git commit -am "submission_task1a"
git push
```

e-Yantra's server then runs that code in the same simulator, from the same start, and grades it.
Within a few minutes the score appears **on the commit in GitHub**. You may submit up to
**10 times per day** for each subtask; your mark is your **highest** score. Submissions after
the deadline are still graded, with a 20 % penalty. Each subtask page explains the details,
and the **Start here** page sets up your team's repository. All code is checked for plagiarism.

## The robot: Spark

The robot in the 3D view is a simulated **Spark**. Your sketch runs on a
simulated ATmega328P, the same way it would run on the real board (where the two differ, the
subtask page says so).

| Part | What it is | Used in |
|---|---|---|
| **ATmega328P** | the microcontroller of the Arduino Uno: 8-bit, 16 MHz. Runs your `main.ino`. | 1A, 1B |
| **TB6612FNG** | the motor driver: takes the Uno's direction pins and PWM signals and switches the battery's power to the two motors. | 1A |
| **2 × N20 gear motors** | one for each wheel. The robot turns by running them at different speeds. | 1A |
| **5 × ITR20001/T** | reflective infrared sensors in a row under the front edge (IR1 left … IR5 right). They see the white line. | 1B |
| **TLC1543** | a 10-bit ADC chip with 11 channels. It turns the 5 sensor voltages into numbers 0 – 1023 for the Uno. | 1B |
| **Serial monitor** | under the 3D view: shows what your program prints with `Serial.print`. | 1A, 1B |

Drag in the 3D view to look around the robot.

## Where to start

Open **Task 1A** in the list on the left. Do 1A first, then 1B: they are independent, but 1A is the
gentler start.

Tips that save time:

- Change **one thing at a time**, press Build & Run, and note what changed.
- Print values to the **serial monitor** while you develop (`Serial.begin(115200)` in `setup()`).
- Your code is saved in this browser automatically, separately for each subtask.

## Sources

- Texas Instruments, *TLC1543 10-bit analog-to-digital converter* datasheet:
  https://www.ti.com/lit/ds/symlink/tlc1543.pdf
- Toshiba, *TB6612FNG driver IC for dual DC motor* datasheet.
- Waveshare, *AlphaBot2-Ar* wiki: https://www.waveshare.com/wiki/AlphaBot2-Ar
- Microchip, *ATmega328P* datasheet.
