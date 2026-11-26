---
title: "Task 2B: Line following with obstacles"
scene: scene.xml
files:
  scene.xml: ../../../robots/spark/arenas/eyantra_mat_finale/scene.xml
  arena.json: ../../../robots/spark/arenas/eyantra_mat_finale/scene.json
  floor.png: ../../../robots/spark/arenas/eyantra_mat_finale/floor.png
  aruco_4.png: ../../../robots/spark/arenas/eyantra_mat_finale/aruco_4.png
controls:
  units: rad
camera:
  position: [-1.25, -1.45, 0.75]
  target: [-0.92, -0.75, 0.0]
  follow: spark
  inset: top
grid: false
firmware:
  board: spark
  starter: main.ino
  arena: arena.json
  submission: task_2b
---
## Overview

| | |
|---|---|
| **Task** | Task 2B: line following with obstacles (PID + ultrasonic sensor) |
| **Deadline** | **30 December 2026** |
| **Marks** | **100** (Task 2B) + 100 (Task 2A) |
| **Robot** | Spark: line sensors through the TLC1543 ADC, HC-SR04 ultrasonic sensor, TB6612FNG motor driver |
| **Arena** | The e-Yantra square arena mat, 8 ft × 8 ft (2.44 m × 2.44 m), with 8 cm walls and **three red boxes** blocking roads |

### Aim

The same journey as Task 2A, from the **START box** to the **END box** along the white lines,
but **three fixed red boxes block roads**. Detect them with the **ultrasonic sensor** before
you touch them, and find another way.

### What you will learn

| Step | Idea |
|---|---|
| 1 | How an **ultrasonic sensor** measures distance from an echo |
| 2 | Reading it with `pulseIn` **without freezing** your control loop |
| 3 | Combining **two behaviours**: follow the line, and react to an obstacle |
| 4 | Choosing a **route** at junctions when a road is blocked |

### Before you start

- Do the **Start here** guide once per computer: it sets up your folder, Git and your team's
  repository, and explains how to submit.
- Use **Chrome or Edge**. The server runs the same engine, so your score matches what you see; other
  browsers can differ in tiny rounding.
- Open Task 2B from the exercise list, press **Build & Run** once on the starter to check
  that the build works, and keep the serial monitor open. Task 2A's PID line following is the base: 2B adds the ultrasonic sensor.

## Instructions

### The arena

The roads are **black, about 20 cm wide**, with a **2 cm white line** down the middle. Around
them is grey floor, edged with a yellow line. Roads meet at **junctions**; some roads end
at a red striped zone (a dead end). The robot starts in the START box, facing up the left road.

Unlike the Task 2A mat, the Task 2B mat has **all its roads**: at junctions your program must
choose which way to go, and finding another way round a blocked road is part of the task.

Your line sensors see the white line as **high** (about 900–1000), the black road as **low**
(about 100–150) and the grey floor in between (about 550). See Task 1B for how to read them.
**IR1 is the robot's LEFT sensor**, IR5 its right one.

### The red boxes

Three **red boxes, 10 cm tall**, stand on the mat's three **red striped zones** and do not move:

| Box | Where | Size (x × y) |
|---|---|---|
| A | top of the left road (a dead end), centre (−0.92, 0.89) m | 20 × 13 cm |
| B | right end of the top road (a dead end), centre (0.89, 0.92) m | 14 × 20 cm |
| C | on the right-hand road, centre (0.62, −0.04) m | 20 × 13 cm |

(x to the right, y up the mat, origin at the mat's centre; the START box is at (−0.92, −0.88).)
Box C blocks the short way down the right-hand road: there is a longer way round.
A robot that drives into a box is stopped by it.

### The ultrasonic sensor (HC-SR04)

An **ultrasonic sensor** measures distance **without touching** anything, the way a bat or a
ship's sonar does: it sends out a short burst of sound and times the **echo**. The sound is at
**40 kHz**, far above what people can hear (about 20 kHz).

On the Spark it looks **straight ahead** from the front of the robot, 4 cm above the floor,
and sees the boxes and the arena's walls.

| Feature | Value |
|---|---|
| Sound frequency | 40 kHz |
| Range | about **2 cm to 400 cm** |
| Accuracy | about 3 mm |
| Supply | 5 V, about 15 mA |

| HC-SR04 pin | Uno pin | What it does |
|---|---|---|
| VCC / GND | 5 V / GND | power |
| TRIG | **D3** (output) | your pulse here starts a measurement |
| ECHO | **D2** (input) | the sensor's answer: a pulse as long as the echo took |

#### How one measurement works

1. Hold TRIG **LOW** for 2 µs, then **HIGH for at least 10 µs**, then LOW again.
2. The sensor sends a burst of **8 pulses at 40 kHz**.
3. It sets ECHO **HIGH** and waits. The sound travels to the obstacle, bounces off it and
   comes back.
4. When the echo arrives, ECHO goes **LOW**. So the time ECHO was HIGH is the
   **round-trip time**: to the obstacle **and back**.

#### From time to distance

Sound travels about **343 m/s** in air, which is **0.0343 cm per microsecond**. The time
covers the way there and back, so divide by 2:

```text
distance (cm) = time (µs) × 0.0343 / 2
```

**Worked example.** ECHO stays HIGH for **1166 µs**. The sound travelled
1166 × 0.0343 ≈ 40 cm in total, there and back, so the box is **20 cm** away.
(Shortcut: distance ≈ time / 58.)

#### Try it: the ultrasonic demo

The demo shows the TRIG pulse, the 40 kHz burst travelling to a box and back, and how long
ECHO stays HIGH. Move the **Obstacle distance** slider: the further the box, the longer the
ECHO pulse, and the formula gives the distance back.

```demo
ultrasonic
```

#### What it can miss

The sound leaves the sensor as a **cone** (about 15° wide), not a thin ray:

- It sees what is **in front**: something off to the side, or lower than the beam, may not
  be seen until the robot turns towards it.
- A surface **at a slant** can bounce the sound away instead of back, so a box seen at an
  angle may give no echo.
- Under about **2 cm** it cannot measure (the echo comes back before the sensor is ready to
  listen). Stop well before that.
- The walls echo too: a far reading may be the wall, not a box. Decide on a **threshold**,
  for example "a box is less than 15 cm ahead", that is reached before you touch it.

#### Reading it in code, without freezing your robot

`pulseIn(ECHO, HIGH)` waits for ECHO to go HIGH, then measures how long it stays HIGH, in µs.
By default it waits up to **1 second** when nothing echoes. During that second your PID loop
does not run, the motors keep their last speed, and the robot drives off the line. So:

- **Give pulseIn a timeout.** The third argument is the longest pulse to wait for, in µs.
  6000 µs is about 1 m (6000 × 0.0343 / 2 ≈ 103 cm). If nothing echoes in that time it
  returns **0**: treat 0 as "nothing near".
- **Do not measure every loop.** A measurement every 50 ms or so is plenty; the PID loop
  keeps running in between.

```cpp
const int TRIG = 3, ECHO = 2;          // pinMode(TRIG, OUTPUT); pinMode(ECHO, INPUT); in setup()
unsigned long lastPing = 0;
float distanceCm = 999;                // "nothing seen"

void updateDistance() {
  if (millis() - lastPing < 50) return;  // only every 50 ms
  lastPing = millis();
  digitalWrite(TRIG, LOW);  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH); delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  unsigned long t = pulseIn(ECHO, HIGH, 6000);   // wait at most 6 ms (about 1 m)
  distanceCm = (t == 0) ? 999 : t * 0.0343 / 2;
}
```

### PID line following, in short

Task 2A explains each step in detail, with demos.

1. **Position.** Calibrate each sensor to 0 (black) … 1000 (white), then take the weighted
   average with weights 0, 1000, 2000, 3000, 4000 (IR1 … IR5):
   `position = Σ(weightᵢ · vᵢ) / Σ vᵢ`, from 0 (line under IR1, left) to 4000 (under IR5, right).
2. **Error.** `error = position − 2000` (the setpoint is the middle sensor).
3. **PID.** `correction = Kp·error + Ki·integral + Kd·(error − previousError)`.
4. **Motors.** `left = base + correction`, `right = base − correction` (clamped to 0–255).
5. **Tune.** Start with `Ki = Kd = 0`, raise `Kp` until the robot follows but wobbles, add `Kd`
   to damp the wobble, add a little `Ki` only if the robot drifts to one side. Then raise `base`.

### Putting the two together

Think of your program as a small set of **states**, and let each loop do the one that applies:

| State | What the robot does | Leave it when |
|---|---|---|
| **Follow** | PID line following; check the distance every 50 ms | a box is closer than your threshold, or a junction is reached |
| **Junction** | choose a branch and turn onto it | a sensor is back on the new line |
| **Blocked** | stop, turn round (about 180°) until the line is under the middle sensor again | back to Follow, then take another way at the next junction |
| **Done** | stop the motors in the END box | never |

Remember which roads you found blocked, so you do not try them again.

### What your program must do

1. The robot starts in the **START box** (it is placed there for you). The clock starts when
   you press **Build & Run**.
2. Follow the roads to the END box. At junctions your program decides which way to go. Watch
   the ultrasonic distance and do not run into the boxes: turn back and take another road
   when one is blocked.
3. **Reach the END box:** the run is finished the moment the robot's centre is inside it
   (it does not need to stop).
4. Use your own TLC1543 code for the sensors (no sensor library is installed).

**Build & Run** always starts the robot in the START box at t = 0.

### Ending your program

When your robot is done (for example in the END box), stop the motors and keep calling
`delay`:

```cpp
setMotors(0, 0);
while (true) delay(100);   // good: the simulator keeps running
```

Do **not** write an empty loop like `while (1);`. The simulator only advances time inside
Arduino functions (`delay`, `millis`, `digitalRead`, …), so an empty loop freezes it and it is
reported as **"not responding"**.

### What a good run looks like

- The robot follows a road, slows when the ultrasonic distance is short, turns back from a blocked
  road and takes another one to the END box.
- **"✓ END box reached at … s"** appears under the 3D view; the run is over the moment it does.
- The trail never touches a red box.

### If something goes wrong

| What you see | Likely cause and fix |
|---|---|
| It drives into a red box | The distance threshold is too small or you read the sensor too rarely. Read it every loop and brake early. |
| The distance reads 0 or stays huge | The echo pulse timing: check the trigger and echo pins in the starter's pin list and use a timeout on `pulseIn`. |
| It turns back from every road | The threshold is larger than the distance to the boxes on the clear roads. Print the distances while driving. |
| It circles between two junctions | Remember which road you already tried. |
| "not responding" | An empty loop such as `while (1);` stops simulated time. |
| "END box not reached" | Check the trail for where the robot left the line or turned back for good. |

## Grading (100 marks)

The grader runs your submitted code and reads the robot's position every 50 ms (the
simulator's ground truth, like an overhead camera tracking the robot's ArUco marker).

**Reaching the END box is required.** A run whose robot's centre never gets inside the END box
scores **0**.

A valid run starts at **100** and loses marks:

| Deduction | How it is measured |
|---|---|
| **Time** | **−1 mark per second** after the first **18 s**. The finish time is when the robot's centre is first inside the END box, rounded up to the next second. |
| **Leaving the line** | **−3 marks per cm** of RMS distance beyond **1 cm**: the root-mean-square distance, from the start to the finish, of the centre of the sensor bar (3.9 cm ahead of the robot's centre) from the nearest white line. |

The score never goes below 0. Examples: a 28 s run with 1.5 cm RMS scores 100 − 10 − 1.5 = **88.5**;
a 45 s run with 4 cm RMS scores 100 − 27 − 9 = **64**. Only fast **and** smooth runs score above 90.

### What is the RMS distance?

Every 50 ms the grader measures **d**, the distance from the centre of your sensor bar to the
nearest white line, and takes the **root of the mean of the squares**:
`RMS = √((d1² + d2² + … + dN²) / N)`. Squaring makes big mistakes count much more than small
ones: a wide swing off the line while you turn round at a box costs more than a steady small
wobble. Task 2A explains it step by step.

## Submission

> ⚠️ **Plagiarism check.** All submitted code is checked with plagiarism software.
> **Any plagiarised submission may result in your team's disqualification.**

You submit **only your code**, with **Git**. Your team's private repository `es2_<team_id>` and
the linked folder are set up on the **Start here** page.

### How to submit

1. Save your code in the portal. With the repository folder linked, it is written to
   `e-yugma/task2/2b-obstacles/main.ino`.
2. In the portal's **GIT** tab (bottom panel), make a commit whose message **starts with
   `submission_task2b`**, and push it:

   ```bash
   git commit -am "submission_task2b"
   git push
   ```

   You may add words after it, for example `git commit -am "submission_task2b new route at the second box"`.
   Any branch counts. **Only commits with this message are graded**; your ordinary commits are not.

### Where your score appears

e-Yantra's server compiles that commit's `main.ino`, runs it in **the same simulator, from the
same start**, and grades it with the rules on this page. Within a few minutes the score appears
**on the commit in GitHub**:

- a status next to the commit, for example **Task 2B: 74/100**, with a green tick or a red cross;
- a comment on the commit with the details.

GitHub also sends it to you by e-mail.

### The rules

| | |
|---|---|
| **How often** | As often as you like, to improve: up to **10 graded submissions per day** for Task 2B, per team. |
| **Same code again** | A commit with exactly the same code as an earlier submission gets the same score again, without a new run. The simulator is deterministic: same code, same run, same score. |
| **Each commit once** | Every submission commit (named by its commit ID) is a separate submission, even with the same message. Pushing the same commit again does not count twice. |
| **Submission time** | When GitHub received your push, not the date written in the commit. |
| **Deadline** | **30 December 2026.** Later submissions are still graded, with a flat **20 % penalty** (score × 0.8). |
| **Your mark** | Your team's **highest** score for Task 2B, after any penalty, over all its submissions. |

### Before you submit

- Press **Build & Run** and let the robot reach the END box.
  The **RUN** panel under the serial monitor shows how long the current run has lasted.
  The server runs the same code in the same way.
- The simulation runs on **simulated time**, so a slow laptop does not change the result. The
  server's run is the one that counts.
- Tune in **Chrome or Edge**: the server uses the same engine. Other browsers can differ in tiny
  rounding.
- Use `millis()` or `micros()` for timing, not `time()` or `clock()`.

## Sources

- e-Yantra Khoj-o-Drone theme: PID tuning demo.
- Waveshare, *AlphaBot2-Ar* wiki: https://www.waveshare.com/wiki/AlphaBot2-Ar
- Elecfreaks, HC-SR04 ultrasonic ranging module datasheet.
- Texas Instruments, TLC1543 10-bit ADC datasheet.
