---
title: "Task 2: Overview"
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
## Task 2 at a glance

| | |
|---|---|
| **Theme** | eLSI-Sprint-2, by e-Yantra, IIT Bombay |
| **Topic** | **Closed-loop control**: a PID line follower, then obstacles with an ultrasonic sensor |
| **Robot** | Spark: 5 line sensors through the TLC1543 ADC, HC-SR04 ultrasonic sensor, TB6612FNG motor driver |
| **Marks** | **200** (2A: 100 + 2B: 100) |
| **Deadline** | **30 December 2026** |

### What Task 2 is for

In Task 1 you made the robot move (PWM on the motors) and you read its line sensors (your
own TLC1543 code). Task 2 puts the two together into a **closed loop**: the robot **reads**
where the line is, **decides** how to steer, **drives**, and reads again, many times a second.
The decision maker in that loop is a **controller**, and the one you will build is the classic
**PID controller**.

Then you add a second sense: an **ultrasonic sensor** that "hears" obstacles ahead, so the
robot can avoid roads that are blocked.

## The two parts

| Part | Title | What you do | Marks |
|---|---|---|---|
| **2A** | Line following with PID | Follow the white line along a single road, from START to END, fast and smoothly | **100** |
| **2B** | Line following with obstacles | The same journey on the full mat, where three red boxes block roads: detect them with the ultrasonic sensor and find another way | **100** |

Do **2A first**: 2B uses the same line follower, plus the ultrasonic sensor and route choices.

## The arena

Both parts use the **e-Yantra square arena mat**:

| | |
|---|---|
| **Size** | 8 ft × 8 ft (2.44 m × 2.44 m), with **8 cm walls** around it |
| **Roads** | **black, 20 cm wide**, with a **2 cm white centre line** |
| **Off the road** | grey floor, edged with a yellow line |
| **START box** | **bottom left**, the box with the **white triangle**. The robot starts here, facing up the left road |
| **END box** | **bottom right**, the **plain rectangle** |

| Part | The mat |
|---|---|
| 2A | Only **one route**: every other branch has been removed. Up the left road, right along the top road, down the right-hand road, into the END box |
| 2B | **All the roads**, with junctions and dead ends, and **three fixed red boxes** (10 cm tall) blocking roads |

## Scoring in short

| Rule | 2A | 2B |
|---|---|---|
| Reaching the END box (the robot's centre inside it) | **required**, otherwise 0 | **required**, otherwise 0 |
| Start from | 100 | 100 |
| Time: −1 mark per second after the free time | free time **5 s** | free time **18 s** |
| Leaving the line: −3 marks per cm of RMS distance beyond 1 cm | yes | yes |

- The **clock** starts when the run starts (when you press **Build & Run**). The finish time is when the robot's
  centre is first inside the END box, **rounded up** to the next second. The robot does not
  need to stop there.
- The **RMS distance** measures how far the centre of the sensor bar stays from the white line,
  sampled every 50 ms from start to finish. Each page explains it with an animated demo.
- The score never goes below 0. Fast **and** smooth runs score best.

## Submitting

You submit **only your code**, with **Git**, each part on its own. Commit your `main.ino` in
the portal's **GIT** tab with a message that starts with `submission_task2a` (or
`submission_task2b`), then `git push`:

```bash
git commit -am "submission_task2a"
git push
```

e-Yantra's server then runs that code in the same simulator, from the same start, and grades it
with the rules above. Within a few minutes the score appears **on the commit in GitHub**. You may
submit up to **10 times per day** for each part; your mark is your **highest** score. Deadline:
**30 December 2026**; later submissions are still graded, with a 20 % penalty. Each part's page
explains the details.

> ⚠️ **Plagiarism check.** All submitted code is checked with plagiarism software.
> **Any plagiarised submission may result in your team's disqualification.**

## Where to start

1. Open **Task 2A** and read it top to bottom: what a controller is, the weighted-average
   error, P, PD and PID, with a demo to play with.
2. Start from your **Task 1B** TLC1543 code (reading IR1 … IR5) and your **Task 1A** motor code
   (PWM on the two motors).
3. Get the robot to follow the line **slowly** with P only, then add D, then speed up.
4. When 2A is done, open **Task 2B**: add the ultrasonic sensor and the route choices.

The 3D view shows the Spark you will program: drag to look around it.

## Sources

- e-Yantra Khoj-o-Drone theme: PID tuning demo.
- Waveshare, *AlphaBot2-Ar* wiki: https://www.waveshare.com/wiki/AlphaBot2-Ar
- Elecfreaks, HC-SR04 ultrasonic ranging module datasheet.
- Texas Instruments, TLC1543 10-bit ADC datasheet.
