---
title: "Task 2A: Line following with PID"
scene: scene.xml
files:
  scene.xml: ../../../robots/spark/arenas/eyantra_mat/scene.xml
  arena.json: ../../../robots/spark/arenas/eyantra_mat/scene.json
  floor.png: ../../../robots/spark/arenas/eyantra_mat/floor.png
  aruco_4.png: ../../../robots/spark/arenas/eyantra_mat/aruco_4.png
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
  submission: task_2a
---
## Overview

| | |
|---|---|
| **Task** | Task 2A: closed-loop control (PID line following) |
| **Deadline** | **30 December 2026** |
| **Marks** | **100** (Task 2A) + 100 (Task 2B) |
| **Robot** | Spark: line sensors through the TLC1543 ADC, TB6612FNG motor driver |
| **Arena** | The e-Yantra square arena mat, 8 ft × 8 ft (2.44 m × 2.44 m), with 8 cm walls |

### Aim

Follow the arena's **white centre line** with a **PID controller**, from the **START box**
(bottom left, with the white triangle) to the **END box** (the plain rectangle, bottom right),
as fast and as smoothly as you can.

### What you will learn

| Step | Idea |
|---|---|
| 1 | What a **controller** is: setpoint, measured value, error, correction |
| 2 | Why simple **bang-bang** steering zig-zags |
| 3 | Turning five sensor readings into **one position number** (a weighted average) |
| 4 | **P**, **PD** and **PID** control, and how to **tune** them |
| 5 | How the grader measures smoothness with the **RMS** distance |

### Before you start

- Do the **Start here** guide once per computer: it sets up your folder, Git and your team's
  repository, and explains how to submit.
- Use **Chrome or Edge**. The server runs the same engine, so your score matches what you see; other
  browsers can differ in tiny rounding.
- Open Task 2A from the exercise list, press **Build & Run** once on the starter to check
  that the build works, and keep the serial monitor open. Task 1B's weighted average is the starting point for the error.

## Instructions

### The arena

The roads are **black, about 20 cm wide**, with a **2 cm white line** down the middle. Around
them is grey floor, edged with a yellow line.

On the Task 2A mat there is **only one route**: every other branch has been removed from the
floor. The road goes:

1. from the **START box** straight **up the left road**,
2. **right** at the T-junction,
3. **along the top road**,
4. **right and down** the right-hand road,
5. **left into the END box**.

The road is not a gentle curve all the way: it has **sharp turns and corners**, where the
white line bends by about 90°. A controller tuned only for gentle curves will overshoot them
and lose the line, so test your corners.

### Reading the floor

Your line sensors see the white line as **high** (about 900–1000), the black road as **low**
(about 100–150) and the grey floor in between (about 550). See Task 1B for how to read them
with your own TLC1543 code.

| Sensor | Where on the robot | TLC1543 channel |
|---|---|---|
| IR1 | **left** end of the bar | 0 |
| IR2 | left of centre | 1 |
| IR3 | **centre** | 2 |
| IR4 | right of centre | 3 |
| IR5 | **right** end of the bar | 4 |

The sensors are **14 mm apart**. **IR1 is the robot's LEFT sensor**: keep this in mind when you
decide which way to steer.

### What is a controller?

A **controller** is the decision maker in a loop. Again and again (hundreds of times a
second) it measures what is happening, compares it with what should happen, and adjusts
the motors.

| Word | Meaning | For line following |
|---|---|---|
| **Setpoint** | What you want | The white line exactly under the **middle sensor** |
| **Measured value** | What you have | Where the line really is under the sensor bar |
| **Error** | measured − setpoint | How far, and to which side, the line is off centre |
| **Correction** | What the controller does about it | A **speed difference** between the left and right wheels |

This is **closed-loop control**: the correction moves the robot, which changes what the
sensors see, which changes the next error. In Task 1A you drove "blind" (open loop): the
robot could not notice if it drifted. Now it can. Follow the dots around the loop:

```demo
controller
```

### Bang-bang control, and why it zig-zags

The simplest controller only knows **on** or **off**. Threshold each sensor (for example
"white if the reading is above 500") and steer by rules:

| Sensors (IR1 … IR5) | Line is | Action |
|---|---|---|
| 0 0 1 0 0 | in the middle | go straight |
| 0 1 0 0 0 or 1 0 0 0 0 | on the left | turn left |
| 0 0 0 1 0 or 0 0 0 0 1 | on the right | turn right |

It works, but the robot always turns with the **same strength** however small the error is.
It overshoots, the line appears on the other side, it turns back hard, overshoots again:
a **zig-zag**. You can add more levels ("slight left", "hard left") but you are just
approximating something better: a correction that grows **smoothly with the error**.
For that you need one number that says exactly where the line is.

### The error from a weighted average

You met the **weighted average** in Task 1B: it turns the five readings into one number, where
the line is. Here it becomes the controller's **error**. A quick recap: give each sensor a
**weight** equal to its position along the bar:

| Sensor | IR1 | IR2 | IR3 | IR4 | IR5 |
|---|---|---|---|---|---|
| Weight | 0 | 1000 | 2000 | 3000 | 4000 |

Then the line's **position** is the average of the weights, each counted as much as that
sensor sees white:

```text
position = (0·v1 + 1000·v2 + 2000·v3 + 3000·v4 + 4000·v5) / (v1 + v2 + v3 + v4 + v5)
error    = position − 2000
```

| position | error | The line is … |
|---|---|---|
| 0 | −2000 | under IR1 (far **left**) |
| 2000 | 0 | under IR3 (**centred**) |
| 4000 | +2000 | under IR5 (far **right**) |

**Worked example.** After calibration (below), black reads 0 and white reads 1000. Suppose:

| | IR1 | IR2 | IR3 | IR4 | IR5 | Sum |
|---|---|---|---|---|---|---|
| Value v | 0 | 50 | 800 | 500 | 0 | **1350** |
| Weight × v | 0 | 50 000 | 1 600 000 | 1 500 000 | 0 | **3 150 000** |

position = 3 150 000 / 1350 ≈ **2333**, so error = 2333 − 2000 = **+333**. The line is a
little to the **right** of centre (a third of the way from IR3 to IR4, about 5 mm, since
1000 units = 14 mm). The robot should steer gently right.

```cpp
// v[0..4] are calibrated readings (0 = black, 1000 = white), v[0] = IR1 (left)
long position = 0, total = 0;
for (int i = 0; i < 5; i++) {
  position += (long)v[i] * (i * 1000L);
  total    += v[i];
}
if (total > 300) {                  // the line is seen
  lastPosition = position / total;  // 0 .. 4000
}                                   // else: keep the last value (see "Losing the line")
long error = lastPosition - 2000;   // negative: line on the left
```

Use `long` for the sums: 4000 × 1000 is already bigger than an Arduino `int` (max 32 767).

### Calibration

No two sensors read exactly the same, and the floor is never perfectly black or white. One
sensor may read black as 90 and another as 160. Calibrate each sensor by finding its
**minimum** (darkest) and **maximum** (brightest) reading, for example by turning the robot
slowly on the spot over the line for a second at the start, and then scale each reading to
0–1000:

```cpp
calibrated = (long)(raw - minV[i]) * 1000 / (maxV[i] - minV[i]);
calibrated = constrain(calibrated, 0, 1000);
```

Now black is close to 0 for every sensor, so the black road no longer pulls the weighted
average towards the middle. (A robot following a **black** line on white would use `1000 − calibrated`. Here the
line is **white**, so use the calibrated value as it is.)

### P: proportional control

Make the correction **proportional** to the error:

```text
P correction = Kp × error
```

Big error, big correction; small error, small correction. **Kp** is a number you choose (with
error in −2000…+2000, try Kp around 0.03–0.1 to start). Too small: the robot reacts too
slowly and runs off at corners. Too large: it **overshoots** and oscillates, like the
bang-bang controller.

### PD: adding the derivative

The P term only looks at **where** the line is, not **where it is going**. When the robot
swings back towards the line it is still turning hard as it crosses it, so it overshoots.
The **derivative** is the change of the error since the last loop:

```text
derivative    = error − previousError
PD correction = Kp × error + Kd × derivative
```

If the error is shrinking fast (the robot is swinging back towards the line), the derivative
has the opposite sign to the error and **brakes the turn** before the robot crosses the
line. It acts like a damper: **Kd stops the wobble**. Kd is usually several times bigger
than Kp, because the change per loop is small.

### PID: adding the integral

If something makes the robot always sit a little to one side (one motor slightly weaker, a
long gentle curve), P and D may settle with a small, steady error. The **integral** adds up
the error over time:

```text
integral       = integral + error
PID correction = Kp × error + Ki × integral + Kd × derivative
```

A small error that lasts keeps growing the integral until the correction removes it. Ki is
very small (the integral grows fast) and you often need little or none for line following.
Limit the integral (for example to ±10 000) so it cannot "wind up" while the robot is far
off the line.

| Term | Looks at | Line-following meaning | Too much of it |
|---|---|---|---|
| **P** | the error now | steer towards the line, harder when further away | oscillation, zig-zag |
| **I** | the error added up over the past | remove a steady drift to one side | slow swaying, overshoot |
| **D** | how fast the error changes | damp the swing; brake the turn before crossing the line | jittery, nervous steering |

### Try it: the PID demo

This demo (from the e-Yantra Khoj-o-Drone theme) shows a system trying to reach a
**setpoint** (the dashed line). Try:

1. Press **1. P only**, then **▶ Play**: it rises fast, overshoots and wobbles, and settles a
   little short of the setpoint (a steady offset).
2. Press **2. + D**, then **▶ Play**: the wobble is damped and it settles quickly.
3. Press **3. + I**, then **▶ Play**: the steady offset to the setpoint disappears.
4. Move the **Kp**, **Ki** and **Kd** sliders yourself and press **▶ Play** (or **↻ Replay**):
   make Kp huge, or Kd huge, and watch what goes wrong.

```demo
pid
```

For your robot, the "setpoint" is the line under the middle sensor and the curve is how
the line's position under the robot settles after a turn.

### Applying the correction to the motors

The correction is a **speed difference** between the wheels. Drive both wheels at a
**base** speed and add/subtract the correction:

```text
left  = base + correction
right = base − correction      (each clamped to 0 … 255)
```

The line is on the **right** (error > 0) → correction > 0 → left wheel faster than right →
the robot turns **right**, towards the line. If your robot turns away from the line, flip
the sign of the correction.

```cpp
const int BASE = 120;          // start slow, raise it later
float Kp = 0.05, Ki = 0.0, Kd = 0.5;
long previousError = 0, integral = 0;

void loop() {
  long error = readError();                  // weighted average − 2000
  integral = constrain(integral + error, -10000, 10000);
  long derivative = error - previousError;
  previousError = error;

  int correction = Kp * error + Ki * integral + Kd * derivative;
  int left  = constrain(BASE + correction, 0, 255);
  int right = constrain(BASE - correction, 0, 255);
  setMotors(left, right);                    // PWM on D6 (left) and D5 (right), as in Task 1A
  delay(5);                                  // keep the loop time steady
}
```

The D and I terms are "per loop", so keep every loop about the same length. A variant from the
workshop (**velocity control**) keeps the outer wheel at the maximum speed and only slows the
inner one: `left = max, right = max − correction` when the correction is positive, and the
other way round when it is negative.

### Tuning procedure

Tune one gain at a time, with the robot on the line and a **slow base speed** (about 100):

1. **Kp first.** Ki = Kd = 0. Raise Kp from small until the robot follows the line but
   **wobbles** around it. Then back off a little.
2. **Then Kd.** Raise Kd until the wobble dies out and the robot runs smoothly through the
   corners. If the steering becomes jittery, Kd is too big.
3. **Ki last, and only if needed.** Add a very small Ki only if the robot sits on one side
   of the line on long stretches.
4. **Speed up.** Raise the base speed step by step, re-tuning Kp and Kd each time: faster
   driving needs more damping.

Print the error with `Serial.println(error)` while you tune: the serial monitor shows how big
the swings are.

### Losing the line at corners

At a sharp corner the line can leave all five sensors at once (all read close to black).
Then the weighted average means nothing (and dividing by a total near 0 gives nonsense).
Remember **on which side** the line was last seen (the sign of the last error) and turn on
the spot that way until a sensor finds the line again. This one rule gets most robots
round 90° corners.

### What your program must do

1. The robot starts in the **START box** (it is placed there for you). The clock starts when
   you press **Build & Run**.
2. Follow the white line along the one road to the END box, through its corners.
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

- The robot stays on the white line, with small corrections, and slows into the corners.
- **"✓ END box reached at … s"** appears under the 3D view when the robot's centre enters the END box.
  That is the finish time the grader uses (rounded up to the next second).
- The trail hugs the line. A wide zig-zag means the gains are too high; drifting off at corners
  means they are too low or the line was lost.

### If something goes wrong

| What you see | Likely cause and fix |
|---|---|
| It zig-zags and gets worse | `Kp` or `Kd` is too high. Halve it and add `Kd` slowly. |
| It cuts corners or leaves the line | `Kp` is too low or the base speed is too high for the corner. |
| It stops after one corner | Lost the line: remember the side where the line was last seen and turn that way (see *Losing the line at corners*). |
| Weighted average gives nonsense | The total of the readings is near 0. Guard the division. |
| "not responding" | An empty loop such as `while (1);` stops simulated time. |
| "END box not reached" | The robot never got inside the box: check the trail to see where it left the line. |

## Grading (100 marks)

The grader runs your submitted code and reads the robot's position every 50 ms (the
simulator's ground truth, like an overhead camera tracking the robot's ArUco marker).

**Reaching the END box is required.** A run whose robot's centre never gets inside the END box
scores **0**.

A valid run starts at **100** and loses marks:

| Deduction | How it is measured |
|---|---|
| **Time** | **−1 mark per second** after the first **5 s**. The finish time is when the robot's centre is first inside the END box, rounded up to the next second. |
| **Leaving the line** | **−3 marks per cm** of RMS distance beyond **1 cm**: the root-mean-square distance, from the start to the finish, of the centre of the sensor bar (3.9 cm ahead of the robot's centre) from the nearest white line. |

The score never goes below 0. Examples: a 12 s run with 2 cm RMS scores 100 − 7 − 3 = **90**;
a 25 s run with 4 cm RMS scores 100 − 20 − 9 = **71**. Only fast **and** smooth runs score above 90.

### What is the RMS distance?

Every 50 ms the grader measures **d**, the distance from the centre of your sensor bar to the
nearest white line. **RMS** means **root of the mean of the squares**:

```text
RMS = √( (d1² + d2² + … + dN²) / N )
```

1. **Square** each distance (this also makes left and right both count as positive).
2. Take the **mean** (average) of the squares.
3. Take the square **root**, to get back to centimetres.

Example: three samples of 1, 2 and 3 cm. The plain average is 2 cm, but
RMS = √((1 + 4 + 9) / 3) = √4.67 ≈ **2.16 cm**. Squaring makes **big** mistakes count much
more than small ones: one wide swing off the line at a corner costs more than a steady small
wobble. Within 1 cm RMS you lose nothing for this.

The demo shows a path wobbling around a line, the error bars at each sample, and the RMS next
to the plain average.

## Submission

> ⚠️ **Plagiarism check.** All submitted code is checked with plagiarism software.
> **Any plagiarised submission may result in your team's disqualification.**

You submit **only your code**, with **Git**. Your team's private repository `es2_<team_id>` and
the linked folder are set up on the **Start here** page.

### How to submit

1. Save your code in the portal. With the repository folder linked, it is written to
   `e-yugma/task2/2a-line-following/main.ino`.
2. In the portal's **GIT** tab (bottom panel), make a commit whose message **starts with
   `submission_task2a`**, and push it:

   ```bash
   git commit -am "submission_task2a"
   git push
   ```

   You may add words after it, for example `git commit -am "submission_task2a faster corners"`.
   Any branch counts. **Only commits with this message are graded**; your ordinary commits are not.

### Where your score appears

e-Yantra's server compiles that commit's `main.ino`, runs it in **the same simulator, from the
same start**, and grades it with the rules on this page. Within a few minutes the score appears
**on the commit in GitHub**:

- a status next to the commit, for example **Task 2A: 87/100**, with a green tick or a red cross;
- a comment on the commit with the details.

GitHub also sends it to you by e-mail.

### The rules

| | |
|---|---|
| **How often** | As often as you like, to improve: up to **10 graded submissions per day** for Task 2A, per team. |
| **Same code again** | A commit with exactly the same code as an earlier submission gets the same score again, without a new run. The simulator is deterministic: same code, same run, same score. |
| **Each commit once** | Every submission commit (named by its commit ID) is a separate submission, even with the same message. Pushing the same commit again does not count twice. |
| **Submission time** | When GitHub received your push, not the date written in the commit. |
| **Deadline** | **30 December 2026.** Later submissions are still graded, with a flat **20 % penalty** (score × 0.8). |
| **Your mark** | Your team's **highest** score for Task 2A, after any penalty, over all its submissions. |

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
