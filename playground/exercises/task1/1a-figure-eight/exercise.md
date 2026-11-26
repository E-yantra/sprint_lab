---
title: "Task 1A: Figure of eight with PWM"
scene: scene.xml
files:
  scene.xml: ../../../robots/spark/arenas/open_floor/scene.xml
  arena.json: ../../../robots/spark/arenas/open_floor/scene.json
  aruco_4.png: ../../../robots/spark/arenas/open_floor/aruco_4.png
controls:
  units: rad
camera:
  position: [-0.75, -1.05, 1.0]
  target: [0.0, 0.0, 0.0]
  inset: top
grid: false
firmware:
  board: spark
  starter: main.ino
  arena: arena.json
  submission: task_1a
  trail: true
---
## Overview

| | |
|---|---|
| **Task** | Task 1A: motion control with PWM |
| **Deadline** | **21 December 2026** |
| **Marks** | **50** (Task 1A) + 50 (Task 1B) = 100 for Task 1 |
| **Robot** | Spark: Arduino Uno (ATmega328P) + TB6612FNG motor driver + two N20 gear motors |
| **Arena** | Open floor with a see-through green **figure of eight** to drive along |

### Aim

Drive the robot around the **green figure of eight** using **only the motors' PWM and timing**.
The 8 is not painted on the floor: your line sensors cannot see it, so this is **open-loop**
driving: you work out the speeds and the times, and the robot simply does what you told it.

### On this page

1. **PWM and duty cycle**: how a digital pin sets a motor's speed
2. **The TB6612FNG motor driver**: direction pins and speed pins
3. **The figure of eight** and **turning**: what to drive
4. **Grading**, with **RMS** explained
5. **Submission**

### Before you start

- Do the **Start here** guide once per computer: it sets up your folder, Git and your team's
  repository, and explains how to submit.
- Use **Chrome or Edge**. The server runs the same engine, so your score matches what you see; other
  browsers can differ in tiny rounding.
- Open Task 1A from the exercise list, press **Build & Run** once on the starter to check
  that the build works, and keep the serial monitor open.

## Instructions

### 1. PWM: speed control with a digital pin

A pin of the microcontroller is **digital**: it is either **HIGH (5 V)** or **LOW (0 V)**, nothing
in between. A motor, though, needs to run at *any* speed, not just "stopped" or "flat out".

**PWM (pulse width modulation)** solves this. The pin is switched **on and off very fast, at a
fixed rate**, and we change **how long it stays on** in each cycle. The motor is too slow
(it has mass and inertia) to follow every pulse, so it responds to the **average** voltage.

Why PWM and not a "half voltage"? The switch is either fully on or fully off, so almost no energy
is wasted as heat, and it needs nothing more than a digital pin.

| Term | Meaning |
|---|---|
| **T_on** | the time the output stays **HIGH** in one cycle |
| **T_off** | the time the output stays **LOW** in one cycle |
| **Period T** | one whole cycle: T = T_on + T_off (fixed) |
| **Frequency f** | cycles per second: f = 1 / T |
| **Duty cycle** | the share of the period that is HIGH: **duty = T_on / (T_on + T_off) × 100 %** |

**Example.** T_on = 1.5 ms and T_off = 0.5 ms: the period is 2 ms and the
duty cycle is 1.5 / 2 × 100 % = **75 %**. With a 5 V signal the **average** is
0.75 × 5 V = **3.75 V**. T_on = T_off would give 50 %; always LOW is 0 %; always HIGH is 100 %.

Try it in the demo below: drag the **Duty cycle** slider to **25 %**, then **50 %**, then **75 %**.
Watch the pulses get wider, the average voltage line rise, the LED glow brighter and the wheel
spin faster. Note the `analogWrite` value that matches each duty.

```demo
pwm
```

**On the Arduino Uno** you do not switch the pin yourself: the ATmega328P's **timers** generate the
PWM in hardware, in the background, while your program does other things.

```cpp
analogWrite(pin, value);   // value 0..255:  0 = always LOW (0 %), 255 = always HIGH (100 %)
```

| `analogWrite` value | Duty cycle | Average of a 5 V signal |
|---|---|---|
| 0 | 0 % | 0 V |
| 64 | ≈ 25 % | ≈ 1.25 V |
| 128 | ≈ 50 % | ≈ 2.5 V |
| 191 | ≈ 75 % | ≈ 3.75 V |
| 255 | 100 % | 5 V |

So the duty in percent is `value / 255 × 100 %`. Only pins **3, 5, 6, 9, 10 and 11** can do PWM.
Their frequency is fixed by the Arduino: about **980 Hz on pins 5 and 6** (Timer0, fast PWM) and
about **490 Hz on pins 3, 9, 10, 11** (phase-correct PWM). The robot's motors use pins **5 and 6**,
so each PWM cycle lasts about 1 ms.

> A motor is not a light bulb: its gearbox has friction, so a small duty may not turn the wheel at
> all, and the speed does **not** grow exactly in proportion to the duty. That is why you will tune
> your values by experiment.

### 2. The TB6612FNG motor driver

A microcontroller pin can give only a few milliamps; a motor needs far more. The **TB6612FNG**
sits in between: the Uno sends it small **control signals**, and it switches the **battery's**
power to the motors. It drives two motors, **A** (left) and **B** (right). Each motor has three
control pins:

| Control pin | Job |
|---|---|
| **IN1**, **IN2** | **direction**: which way the current flows through the motor (set with `digitalWrite`) |
| **PWM** | **speed**: the duty cycle (set with `analogWrite`) |

On the Spark they are wired like this:

| Motor | Speed (PWM) | Direction pins |
|---|---|---|
| Left (A) | `PWMA` = D6 | `AIN1` = A1, `AIN2` = A0 |
| Right (B) | `PWMB` = D5 | `BIN1` = A2, `BIN2` = A3 |

| IN1 | IN2 | PWM | The motor |
|---|---|---|---|
| LOW | HIGH | duty | turns **forward**, speed ∝ duty |
| HIGH | LOW | duty | turns **backward** |
| LOW | LOW | – | coasts (free) |
| HIGH | HIGH | – | brakes |

`analogWrite(pin, duty)` sets the PWM duty: `0` = stopped, `255` = full speed.

For example, the left motor forward at about half speed:

```cpp
pinMode(A1, OUTPUT);  pinMode(A0, OUTPUT);  pinMode(6, OUTPUT);   // in setup()

digitalWrite(A1, LOW);     // AIN1
digitalWrite(A0, HIGH);    // AIN2  -> forward
analogWrite(6, 128);       // PWMA  -> duty ≈ 50 %
```

### 3. The figure of eight

| | |
|---|---|
| Shape | two circles, each **radius 25 cm** (50 cm across), touching at the start |
| Band | **15 cm** wide (7.5 cm either side of the centre line) |
| Start | the robot's centre is where the two circles touch, facing along the circles (+x) |
| Order | **first the left loop** (curving left, anticlockwise, the circle on the robot's left), **then the right loop** (curving right, clockwise) |

The two green dots mark the circles' centres. The robot's centre should follow the middle
of the green band.

**Turning.** The robot has no steering wheel: it turns by running its two wheels at **different
speeds**, and it **curves toward the slower wheel**. Equal speeds drive straight; a slower left
wheel curves left; the bigger the difference, the tighter the curve. To draw a circle, keep both
duties constant for the time one loop takes.

There is no formula to copy here: **find the duties and the times by experiment**. Start with a
guess, run it, look at the trail, and change **one thing at a time** (one duty, or one time).

> **The orange trail** shows where the robot's centre went in this run (it starts again at every
> Build & Run). In the **Camera: top** view (the camera menu over the 3D view) the 8 is seen from
> above: **+x** to the right, **+y** up, the left loop at the top.

### What your program must do

1. Drive the left loop, then the right loop, staying inside the green band.
2. Then **stop the motors**.

**Build & Run** always starts the robot at the centre of the 8, at t = 0.

A simple plan is a sequence of timed steps: set both duties, wait (`delay`, or check `millis()`),
set new duties, wait, stop.

> Tip: print `millis()` and your PWM values to the serial monitor while you tune, and write down
> what each change did.

### What a good run looks like

- **Build output** ends with `✓ Built main.ino`, then the serial monitor shows `▶ Running main.ino`.
- The robot drives the left loop, then the right loop, and stops at the end. The **orange trail**
  stays inside the green band all the way round (use **Camera: top** to check).
- The **RUN** panel shows the run's length; it should be well under **20 s** (later is penalised).

### If something goes wrong

| What you see | Likely cause and fix |
|---|---|
| The robot does not move | `setMotors` is never reached, a PWM pin is wrong (check the pin list in the starter), or both direction pins are LOW. Print a line before and after the motor calls. |
| It spins on the spot or goes backwards | One motor's direction pins are swapped. Test each wheel on its own with a short `delay`. |
| It drives a circle instead of an 8 | The two loops need opposite turning: swap which wheel is faster for the second loop. |
| It keeps driving after the 8 | Finish with `setMotors(0, 0)` as the last step. |
| The score is 0 | The robot's centre never came within 7.5 cm of some part of the 8. Look at the trail for the gap. |
| "not responding" | An empty loop such as `while (1);` stops simulated time. Use `while (true) delay(100);`. |
| Build failed | Read the red lines in **Build output**; the first one is usually the real error. |

## Grading (50 marks)

The grader runs your submitted code and reads the robot's position every 50 ms.

**Completing the 8 is required.** The robot's centre must pass within **7.5 cm** of **every
point** of the 8's centre line (both loops, the whole way round). Otherwise the run scores **0**.
The **finish time** is when the last point of the 8 is passed.

Marks for a completed run, by the **RMS distance** of the robot's centre from the 8's centre
line, from the start to the finish time:

| RMS distance | Marks |
|---|---|
| 3 cm or less | **50** |
| 5 cm or less | 45 |
| 7.5 cm or less | 40 |
| 10 cm or less | 30 |
| more than 10 cm | 20 |

Then **−0.5 marks per second** if the finish time is later than **20 s**.

### What is RMS?

Every 50 ms the grader measures **e**, the distance of the robot's centre from the 8's centre line
(always positive, in cm). That gives a long list of distances e₁, e₂, …, eₙ. **RMS** (root mean
square) turns the list into one number, in three steps, read backwards from its name:

1. **Square** each distance: e₁², e₂², …
2. Take the **mean** (average) of the squares.
3. Take the square **root** of that mean.

**RMS = √( (e₁² + e₂² + … + eₙ²) / n )**

**Why square?** Squaring makes **big errors count much more** than small ones. A robot that wobbles
a little all the way scores better than one that is perfect most of the time but swerves far off
once. Example with five samples:

| Run | Distances (cm) | Plain average | RMS |
|---|---|---|---|
| A: small steady wobble | 2, 2, 2, 2, 2 | 2 cm | √((4+4+4+4+4)/5) = √4 = **2.0 cm** |
| B: good, then one swerve | 1, 1, 1, 1, 6 | 2 cm | √((1+1+1+1+36)/5) = √8 ≈ **2.8 cm** |

Both have the same plain average, but RMS shows that B's swerve was worse. The square root at the
end brings the answer back to centimetres, so you can compare it with the bands in the table.


So: **a smooth path close to the centre line** gets the marks, and a single wide swing costs a lot.

## Submission

> ⚠️ **Plagiarism check.** All submitted code is checked with plagiarism software.
> **Any plagiarised submission may result in your team's disqualification.**

You submit **only your code**, with **Git**. Your team's private repository `es2_<team_id>` and
the linked folder are set up on the **Start here** page.

### How to submit

1. Save your code in the portal. With the repository folder linked, it is written to
   `e-yugma/task1/1a-figure-eight/main.ino`.
2. In the portal's **GIT** tab (bottom panel), make a commit whose message **starts with
   `submission_task1a`**, and push it:

   ```bash
   git commit -am "submission_task1a"
   git push
   ```

   You may add words after it, for example `git commit -am "submission_task1a smoother loops"`.
   Any branch counts. **Only commits with this message are graded**; your ordinary commits are not.

### Where your score appears

e-Yantra's server compiles that commit's `main.ino`, runs it in **the same simulator, from the
same start**, and grades it with the rules on this page. Within a few minutes the score appears
**on the commit in GitHub**:

- a status next to the commit, for example **Task 1A: 42/50**, with a green tick or a red cross;
- a comment on the commit with the details.

GitHub also sends it to you by e-mail.

### The rules

| | |
|---|---|
| **How often** | As often as you like, to improve: up to **10 graded submissions per day** for Task 1A, per team. |
| **Same code again** | A commit with exactly the same code as an earlier submission gets the same score again, without a new run. The simulator is deterministic: same code, same run, same score. |
| **Each commit once** | Every submission commit (named by its commit ID) is a separate submission, even with the same message. Pushing the same commit again does not count twice. |
| **Submission time** | When GitHub received your push, not the date written in the commit. |
| **Deadline** | **21 December 2026.** Later submissions are still graded, with a flat **20 % penalty** (score × 0.8). |
| **Your mark** | Your team's **highest** score for Task 1A, after any penalty, over all its submissions. |

### Before you submit

- Press **Build & Run** and let the robot finish the 8.
  The **RUN** panel under the serial monitor shows how long the current run has lasted.
  The server runs the same code in the same way.
- The simulation runs on **simulated time**, so a slow laptop does not change the result. The
  server's run is the one that counts.
- Tune in **Chrome or Edge**: the server uses the same engine. Other browsers can differ in tiny
  rounding.
- Use `millis()` or `micros()` for timing, not `time()` or `clock()`.

## Sources

The explanations on this page are based on:

- Toshiba, *TB6612FNG driver IC for dual DC motor* datasheet (control truth table).
- Waveshare, *AlphaBot2-Ar* wiki (pin connections): https://www.waveshare.com/wiki/AlphaBot2-Ar
- Microchip, *ATmega328P* datasheet (Timer/Counter PWM modes).
