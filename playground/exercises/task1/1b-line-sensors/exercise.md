---
title: "Task 1B: Reading the line sensors (ADC)"
scene: scene.xml
files:
  scene.xml: ../../../robots/spark/arenas/weave_line/scene.xml
  arena.json: ../../../robots/spark/arenas/weave_line/scene.json
  floor.png: ../../../robots/spark/arenas/weave_line/floor.png
  aruco_4.png: ../../../robots/spark/arenas/weave_line/aruco_4.png
controls:
  units: rad
camera:
  position: [-1.35, -0.35, 0.35]
  target: [-0.95, 0.0, 0.0]
  follow: spark
  inset: top
grid: false
firmware:
  board: spark
  starter: main.ino
  arena: arena.json
  submission: task_1b
  autodrive:
    speed: 0.2
    seconds: 10
---
## Overview

| | |
|---|---|
| **Task** | Task 1B: analog-to-digital conversion |
| **Deadline** | **21 December 2026** |
| **Marks** | **50** (Task 1B) + 50 (Task 1A) = 100 for Task 1 |
| **Robot** | Spark with its 5-channel line sensor (ITR20001/T) and TLC1543 10-bit ADC |
| **Arena** | A 2.3 m black road. Its 2 cm white line slants and curves left and right under the robot. |

### Aim

**The robot drives itself** in this task: when you press **Build & Run**, it drives straight along
the road at **0.2 m/s for 10 s**, then stops. (Before you press Build & Run it does not move.)

Your program does **not** drive. It reads the five line sensors **with your own TLC1543 code** and
reports, every 50 ms, **between which two sensors the white line is**. Because the line slants and
curves while the robot goes straight, the line slides from sensor to sensor during the run.

### On this page

1. **What an ADC is** and how it turns a voltage into a number
2. **The line sensors**: how reflected light becomes a voltage
3. **The TLC1543**: talking to the ADC chip, clock by clock
4. **The weighted average**: one number for where the line is
5. **What to print**, the **grading** and the **submission**

### Before you start

- Do the **Start here** guide once per computer: it sets up your folder, Git and your team's
  repository, and explains how to submit.
- Use **Chrome or Edge**. The server runs the same engine, so your score matches what you see; other
  browsers can differ in tiny rounding.
- Open Task 1B from the exercise list, press **Build & Run** once on the starter to check
  that the build works, and keep the serial monitor open.

## Instructions

### 1. What is an ADC?

The world is **analog**: a voltage, a temperature, a brightness can take **any** value and changes
smoothly. A microcontroller is **digital**: it only works with **numbers** made of bits (0s and 1s).
An **ADC (analog-to-digital converter)** is the bridge: it measures a voltage and gives the program
a number. Every sensor that outputs a voltage (IR sensors, temperature sensors, battery monitors,
line sensors) needs one.

An ADC works in **three steps**:

| Step | What happens | Why |
|---|---|---|
| **1. Sampling** | The voltage is measured at chosen **instants**, not all the time. Each sample is held steady while it is converted. | A changing voltage cannot be converted reliably; a held one can. Sample at least twice as fast as the signal changes. |
| **2. Quantisation** | The sample is placed on the **nearest of a fixed number of levels** (rounded). | A number with n bits can only have 2ⁿ different values. |
| **3. Encoding** | The level's number is written in **binary**, n bits. | That is the form the microcontroller reads. |

**Resolution** is the number of bits n. More bits = more levels = finer steps:

| Resolution | Levels (2ⁿ) | One step at Vref = 5 V |
|---|---|---|
| 2-bit | 4 | 1.25 V |
| 4-bit | 16 | ≈ 0.31 V |
| **10-bit** (TLC1543, and the Uno's own ADC) | **1024** (codes 0 … 1023) | 5 V / 1024 ≈ **4.9 mV** |

**Vref** (reference voltage) is the voltage that reads as full scale; here it is 5 V. A 10-bit ADC
gives 0 for 0 V and 1023 for (almost) 5 V.

**Worked example.** A sensor gives **3.3 V**. With a 10-bit ADC and Vref = 5 V:

```text
code   = Vin × 1024 / Vref = 3.3 × 1024 / 5 = 675.84  →  675   (whole steps only)
binary = 675 = 512 + 128 + 32 + 2 + 1      =  10 1010 0011
back   = 675 × 4.88 mV ≈ 3.296 V           (within one step, 4.9 mV, of 3.3 V)
```

Try the demo: press **2-bit** and see how coarse the staircase is (only 4 levels), then **3-bit**,
**4-bit** and **10-bit**. The dots are the samples, the staircase is the quantised signal, and the line
under the picture shows the latest sample's voltage, its level and its binary code.

```demo
adc
```

**How does the chip find the number? (SAR)** The TLC1543 (and the ATmega328P's own ADC) is a
**successive approximation** ADC. It guesses the answer one bit at a time, from the most significant
bit down, like guessing a number with "higher or lower?". Example, 4-bit, range 0–4 V (step 0.25 V),
input **1.7 V**:

| Try | Guess (bits) | Guess voltage | Is 1.7 V ≥ guess? | Keep bit |
|---|---|---|---|---|
| 1 | **1**000 | 2.00 V | no | 0 |
| 2 | 0**1**00 | 1.00 V | yes | 1 |
| 3 | 01**1**0 | 1.50 V | yes | 1 |
| 4 | 011**1** | 1.75 V | no | 0 |

Result: **0110** = 6, and 6 × 0.25 V = 1.5 V, the level just below 1.7 V. A 10-bit SAR ADC does
the same in 10 tries.

Watch it happen: the bars are the guesses (green = "yes, keep the bit", red = "no, clear it"),
the dashed line is the input, and the register on the right fills in from the left. Use
**Next step** to go one comparison at a time, move the **Input voltage** slider, or switch to
**8-bit** to see that more bits only means more steps.

```demo
sar
```

### 2. The line sensors (ITR20001/T)

Five infrared sensors **IR1 … IR5** sit in a row under the front edge, **14 mm apart**:
IR1 on the robot's **left**, IR3 in the middle, IR5 on the **right**.

Each **ITR20001/T** is a small reflective sensor: an **infrared LED** and a **phototransistor**
side by side, both looking down at the floor. The LED shines invisible IR light; the floor reflects
some of it back into the phototransistor. The more light reaches the phototransistor, the more
current it lets through, and the sensor circuit turns that current into a **voltage**. So:

- **white** surface: reflects a lot of IR → high voltage → **high value**
- **black** surface: absorbs most IR → low voltage → **low value**

**More reflected light reads higher.** The TLC1543 converts each voltage to a 10-bit value:

| Under the sensor | Typical raw value (0–1023) |
|---|---|
| White line | 900 – 1000 |
| Black road | 100 – 150 |
| Partly over the line | in between |

The line is 2 cm wide, wider than the gap between two sensors, so it often lights two
neighbours at once.

### 3. The TLC1543 ADC

The sensors' voltages go to a **TLC1543** 10-bit ADC chip, which the Uno reads over four
pins. There is **no library** for it: you write the protocol.

| TLC1543 pin | Uno pin | Port pin | Direction |
|---|---|---|---|
| CS (chip select, active low) | D10 | PB2 | output |
| DATA OUT | D11 | PB3 | input |
| ADDRESS | D12 | PB4 | output |
| I/O CLOCK | D13 | PB5 | output |

Sensor **IRn** is on ADC channel **n − 1** (IR1 = channel 0 … IR5 = channel 4).

The chip has 11 input channels but only one converter. In each **transfer** you tell it which
channel to convert **next** (4 address bits) and, at the same time, it hands you the **previous**
result (10 data bits). Everything moves one bit per clock pulse that **your program** makes.

One **transfer**:

1. Pull **CS low**. DATA OUT now shows the most significant bit of the **previous** conversion.
2. Repeat **10 times**:
   - put the next bit of the channel number on **ADDRESS** (MSB first; only the first 4
     clocks carry address bits, send 0 after that);
   - read **DATA OUT** (the next bit of the result, MSB first);
   - pulse **CLOCK** high, then low.
3. Pulse **CLOCK** 2 more times (12 in all): the chip needs them to finish the conversion.
4. Pull **CS high**. The chip now converts the channel you just addressed.

In a sketch (A3…A0 = the 4 address bits, D9…D0 = the 10 result bits):

```text
            1    2    3    4    5    6    7    8    9    10   11   12
CS        ‾\___________________________________________________________/‾‾
CLOCK     ___/‾\__/‾\__/‾\__/‾\__/‾\__/‾\__/‾\__/‾\__/‾\__/‾\__/‾\__/‾\___
ADDRESS     | A3 | A2 | A1 | A0 | 0  | 0  | 0  | 0  | 0  | 0  |
DATA OUT    | D9 | D8 | D7 | D6 | D5 | D4 | D3 | D2 | D1 | D0 |
```

The demo plays one transfer clock by clock: it asks for **channel 2** (binary `0010`) while
reading back **714** (binary `1011001010`), the result of the channel asked for in the transfer
before. Press **Pause**, then **Next step** to go one clock at a time, and match each step to the
list above.

```demo
tlc1543
```

So each transfer **returns the result of the channel you asked for in the previous
transfer**. To read channels 0–4 you need **6 transfers**: address 0, 1, 2, 3, 4, then
one more (any address) to collect channel 4's result.

| Transfer | Address sent | Result received |
|---|---|---|
| 1 | 0 | (left over from before: ignore) |
| 2 | 1 | channel 0 = IR1 |
| 3 | 2 | channel 1 = IR2 |
| 4 | 3 | channel 2 = IR3 |
| 5 | 4 | channel 3 = IR4 |
| 6 | any | channel 4 = IR5 |

**Bits, MSB first.** "MSB first" means the most significant (leftmost) bit goes first. Channel 2
is `0010` in 4 bits, so ADDRESS carries 0, 0, 1, 0 on clocks 1–4. For the result, start with 0
and, for each bit you read, shift what you have one place left and add the new bit; after 10 bits
you have the number:

```cpp
value = (value << 1) | bit;   // bit is 0 or 1, read from DATA OUT
```

> On the real chip `int` is 16 bits; in this simulator it is 32 bits. Use `uint16_t` for
> the 10-bit results so your code behaves the same on both.

### 4. Where exactly is the line? The weighted average

Five numbers are hard to use directly. The **weighted average** turns them into **one number:
where the line is** under the sensor bar. Give each sensor a weight for its place:

| Sensor | IR1 (left) | IR2 | IR3 (middle) | IR4 | IR5 (right) |
|---|---|---|---|---|---|
| Weight | 0 | 1000 | 2000 | 3000 | 4000 |

Count each weight as much as that sensor sees **white**: subtract the black road's reading
first (about 120), so a sensor on black counts as 0:

```text
vᵢ        = reading of IRi − black reading   (0 when negative)
position  = (0·v₁ + 1000·v₂ + 2000·v₃ + 3000·v₄ + 4000·v₅) / (v₁ + v₂ + v₃ + v₄ + v₅)
```

**Worked example.** Readings 120, 120, 920, 520, 120 (IR3 fully on the line, IR4 half):
v = 0, 0, 800, 400, 0, so position = (2000·800 + 3000·400) / (800 + 400) = 2 800 000 / 1200 ≈
**2333**: a third of the way from IR3 (2000) towards IR4 (3000), i.e. about 5 mm right of the
middle (1000 = one sensor gap = 14 mm). And it says which two sensors the line is between:

| position | the line is between |
|---|---|
| 0 – 1000 | IR1 and IR2 (`1-2`) |
| 1000 – 2000 | IR2 and IR3 (`2-3`) |
| 2000 – 3000 | IR3 and IR4 (`3-4`) |
| 3000 – 4000 | IR4 and IR5 (`4-5`) |

If all the vᵢ are (almost) 0, no sensor sees the line, and the average means nothing. Move the
line in the demo (or let it **Sway**) and watch the five readings and the position:

```demo
weighted
```

In **Task 2** this same number becomes the error your PID controller steers with
(error = position − 2000).

### 5. What your program must print

`Serial.begin(115200)`, then **every 50 ms**, one line:

```text
millis,pair
```

| `pair` | means |
|---|---|
| `1-2` | the white line is between IR1 and IR2 (left of centre) |
| `2-3` | between IR2 and IR3 |
| `3-4` | between IR3 and IR4 |
| `4-5` | between IR4 and IR5 (right of centre) |
| `0` | no sensor sees the line |

For example `1250,3-4`: at `millis()` = 1250 the line was between IR3 and IR4. Nothing else
on the line; you may print one header line first (`millis,pair`). Keep printing for the
whole 10 s drive.

Hints: find the sensor that reads the highest, then look at its brighter neighbour. Decide
on a threshold for "no sensor sees the line". Print the raw values while you develop, then
take that out before you submit.

### What a good run looks like

- The serial monitor fills with one line every 50 ms, for example `1250,3-4`, for the whole 10 s drive
  (at least 150 lines).
- The pair changes as the robot passes over the line, and `0` appears only where no sensor sees it.
- The **RUN** panel shows how long the run lasted and how many lines were recorded.

### If something goes wrong

| What you see | Likely cause and fix |
|---|---|
| Nothing is printed | The starter is empty: your `loop()` has to print one line every 50 ms. |
| All sensor values are the same, or stuck | The TLC1543 read is shifted by one: the result of a conversion arrives on the *next* read. Discard the first read. |
| Fewer than 150 lines, or the timing is uneven | Printing too much per line or using long `delay`s. Print once every 50 ms with `millis()`. |
| Extra text breaks the score | Anything except `millis,pair` (and one optional header line) is a format error. Remove your debug prints before you submit. |
| The pair is wrong at the edges | Check your threshold for "no sensor sees the line". |
| "not responding" | An empty loop such as `while (1);` stops simulated time. |

## Grading (50 marks)

The grader knows exactly where the line was under the sensor bar at every moment of your run
(the robot's position in the simulator, and the line's shape). It checks each of your lines
printed during the 10 s drive.

**Format first.** Every line (after an optional `millis,pair` header) must be exactly
`millis,pair` with a pair from the table above, there must be at least 150 of them, and
they must be 50 ms apart (± 10 ms). Otherwise the run scores **0**.

A report is **correct** when its pair matches the line's real position. When the line is
centred right under a sensor (within 3 mm), both pairs next to that sensor count as correct;
when the line is just outside IR1 or IR5 (up to 12 mm beyond), both the edge pair and `0` count.

| Correct reports | Marks |
|---|---|
| 95 % or more | **50** |
| 85 % or more | 40 |
| 70 % or more | 30 |
| 50 % or more | 20 |
| less than 50 % | 10 |

## Submission

> ⚠️ **Plagiarism check.** All submitted code is checked with plagiarism software.
> **Any plagiarised submission may result in your team's disqualification.**

You submit **only your code**, with **Git**. Your team's private repository `es2_<team_id>` and
the linked folder are set up on the **Start here** page.

### How to submit

1. Save your code in the portal. With the repository folder linked, it is written to
   `e-yugma/task1/1b-line-sensors/main.ino`.
2. In the portal's **GIT** tab (bottom panel), make a commit whose message **starts with
   `submission_task1b`**, and push it:

   ```bash
   git commit -am "submission_task1b"
   git push
   ```

   You may add words after it, for example `git commit -am "submission_task1b better threshold"`.
   Any branch counts. **Only commits with this message are graded**; your ordinary commits are not.

### Where your score appears

e-Yantra's server compiles that commit's `main.ino`, runs it in **the same simulator, from the
same start**, and grades it with the rules on this page. Within a few minutes the score appears
**on the commit in GitHub**:

- a status next to the commit, for example **Task 1B: 45/50**, with a green tick or a red cross;
- a comment on the commit with the details.

GitHub also sends it to you by e-mail.

### The rules

| | |
|---|---|
| **How often** | As often as you like, to improve: up to **10 graded submissions per day** for Task 1B, per team. |
| **Same code again** | A commit with exactly the same code as an earlier submission gets the same score again, without a new run. The simulator is deterministic: same code, same run, same score. |
| **Each commit once** | Every submission commit (named by its commit ID) is a separate submission, even with the same message. Pushing the same commit again does not count twice. |
| **Submission time** | When GitHub received your push, not the date written in the commit. |
| **Deadline** | **21 December 2026.** Later submissions are still graded, with a flat **20 % penalty** (score × 0.8). |
| **Your mark** | Your team's **highest** score for Task 1B, after any penalty, over all its submissions. |

### Before you submit

- Press **Build & Run** and let the robot drive the whole road (10 s), then check your serial output.
  The **RUN** panel under the serial monitor shows how long the current run has lasted.
  The server runs the same code in the same way.
- The simulation runs on **simulated time**, so a slow laptop does not change the result. The
  server's run is the one that counts.
- Tune in **Chrome or Edge**: the server uses the same engine. Other browsers can differ in tiny
  rounding.
- Use `millis()` or `micros()` for timing, not `time()` or `clock()`.

## Sources

The explanations on this page are based on:

- Texas Instruments, *TLC1543 10-bit analog-to-digital converter* datasheet (pins, transfer timing):
  https://www.ti.com/lit/ds/symlink/tlc1543.pdf
- Waveshare, *AlphaBot2-Ar* wiki (line sensor and ADC wiring): https://www.waveshare.com/wiki/AlphaBot2-Ar
- Microchip, *ATmega328P* datasheet (the on-chip 10-bit SAR ADC, `int` size on AVR).
